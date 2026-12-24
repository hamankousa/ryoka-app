import { writeMidi } from "midi-file";

import { AccompanimentNote } from "../../domain/midiHarmony";
import { DrumMode, PERCUSSION_CHANNEL, isPercussionNote } from "../../domain/midiPercussion";
import { MAX_MIDI_VARIABLE_LENGTH, parseMidiSafely } from "./midiSafety";

/**
 * Prepares a song's MIDI file for a player that can only "play this file" (Android's
 * built-in MIDI synth). Tempo, instrument, octave and the drum part are baked into the
 * file, so changing one of them means rendering again and reloading.
 */
export type MidiRenderOptions = {
  /** 1 = as written, 2 = twice as fast. */
  tempoRate: number;
  /** General MIDI program (0-127) for every melody channel. */
  program: number;
  /** Whole octaves to move the melody by. */
  octaveShift: number;
  drumMode: DrumMode;
  /** Notes to add under the melody (the estimated chords). */
  accompaniment?: Array<Pick<AccompanimentNote, "noteNumber" | "velocity" | "startBeat" | "endBeat">>;
  /** General MIDI program for those notes; without it they get the one of the melody. */
  accompanimentProgram?: number;
};

/** General MIDI key for "Bass Drum 1", the only drum the song files use. */
const BASS_DRUM_KEY = 36;
const DEFAULT_MICROSECONDS_PER_BEAT = 500_000;
const MAX_MICROSECONDS_PER_BEAT = 0xffffff;
/** Meta events the synth needs; names, lyrics and other text are dropped. */
const KEPT_META_TYPES = new Set(["setTempo", "timeSignature", "keySignature", "endOfTrack"]);

type MidiEvent = {
  deltaTime: number;
  type: string;
  meta?: boolean;
  running?: boolean;
  channel?: number;
  noteNumber?: number;
  velocity?: number;
  programNumber?: number;
  microsecondsPerBeat?: number;
  [key: string]: unknown;
};

/**
 * Adds an event `deltaTime` ticks after the previous one. A gap longer than the format can
 * hold (dropped events add theirs up) is bridged with empty text events: the writer
 * (midi-file) cannot write larger numbers, and from 2^31 on it never finishes trying.
 */
function pushAfter(track: MidiEvent[], deltaTime: number, event: MidiEvent) {
  let remaining = deltaTime;
  while (remaining > MAX_MIDI_VARIABLE_LENGTH) {
    track.push({ deltaTime: MAX_MIDI_VARIABLE_LENGTH, meta: true, type: "text", text: "" });
    remaining -= MAX_MIDI_VARIABLE_LENGTH;
  }
  track.push({ ...event, deltaTime: remaining });
}

function scaleTempo(microsecondsPerBeat: number, tempoRate: number) {
  const scaled = Math.round(microsecondsPerBeat / tempoRate);
  return Math.min(MAX_MICROSECONDS_PER_BEAT, Math.max(1, scaled));
}

function isNoteEvent(event: MidiEvent) {
  return event.type === "noteOn" || event.type === "noteOff";
}

function isPercussionEvent(event: MidiEvent) {
  return isPercussionNote({ channel: event.channel, noteNumber: event.noteNumber ?? 60 });
}

/** Channels that carry the tune (lowest first). */
function findMelodyChannels(tracks: MidiEvent[][]) {
  const channels = new Set<number>();
  for (const track of tracks) {
    for (const event of track) {
      if (isNoteEvent(event) && !isPercussionEvent(event)) {
        channels.add(event.channel ?? 0);
      }
    }
  }
  return [...channels].sort((a, b) => a - b);
}

function accompanimentTrack(
  notes: NonNullable<MidiRenderOptions["accompaniment"]>,
  channel: number,
  ticksPerBeat: number,
  semitones: number,
) {
  const events = notes
    .map((note) => ({ ...note, noteNumber: note.noteNumber + semitones }))
    .filter((note) => note.noteNumber >= 0 && note.noteNumber <= 127)
    .flatMap(({ noteNumber, velocity, startBeat, endBeat }) => [
      { tick: Math.round(startBeat * ticksPerBeat), type: "noteOn", noteNumber, velocity },
      { tick: Math.round(endBeat * ticksPerBeat), type: "noteOff", noteNumber, velocity: 0 },
    ])
    .sort((a, b) => a.tick - b.tick || (a.type === b.type ? 0 : a.type === "noteOff" ? -1 : 1));
  const track: MidiEvent[] = [];
  let last = 0;
  for (const { tick, ...event } of events) {
    pushAfter(track, tick - last, { deltaTime: 0, channel, ...event });
    last = tick;
  }
  track.push({ deltaTime: 0, meta: true, type: "endOfTrack" });
  return track;
}

export function renderMidiForPlayback(midiBytes: Uint8Array, options: MidiRenderOptions): Uint8Array {
  const midi = parseMidiSafely(midiBytes);
  const sourceTracks = midi.tracks as unknown as MidiEvent[][];
  const tempoRate = Number.isFinite(options.tempoRate) && options.tempoRate > 0 ? options.tempoRate : 1;
  const semitones = Math.round(options.octaveShift) * 12;
  const toProgram = (value: number) => Math.min(127, Math.max(0, Math.round(value)));
  const program = toProgram(options.program);
  let accompanimentChannel: number | undefined;

  const melodyChannels = findMelodyChannels(sourceTracks);
  // "original" plays the drum part as ordinary low notes of the tune's instrument.
  const drumsAsMelodyChannel = melodyChannels[0] ?? 0;
  const programChannels = new Set(melodyChannels);
  let hasTempo = false;

  const convert = (event: MidiEvent): MidiEvent | null => {
    if (event.meta) {
      if (!KEPT_META_TYPES.has(event.type)) {
        return null;
      }
      if (event.type === "setTempo") {
        hasTempo = true;
        return {
          ...event,
          microsecondsPerBeat: scaleTempo(event.microsecondsPerBeat ?? DEFAULT_MICROSECONDS_PER_BEAT, tempoRate),
        };
      }
      return event;
    }
    if (typeof event.channel !== "number") {
      // system exclusive and friends: nothing the songs need
      return null;
    }
    if (event.type === "programChange") {
      // the melody instrument is chosen by the listener; keep only the drum kit choice
      return event.channel === PERCUSSION_CHANNEL ? event : null;
    }
    if (!isNoteEvent(event)) {
      return event;
    }

    let channel = event.channel;
    let noteNumber = event.noteNumber ?? 60;
    if (isPercussionEvent(event)) {
      if (options.drumMode === "off") {
        return null;
      }
      if (options.drumMode === "taiko") {
        return { ...event, channel: PERCUSSION_CHANNEL, noteNumber: BASS_DRUM_KEY };
      }
      channel = drumsAsMelodyChannel;
      programChannels.add(channel);
    }
    noteNumber += semitones;
    if (noteNumber < 0 || noteNumber > 127) {
      return null;
    }
    return { ...event, channel, noteNumber };
  };

  const tracks: MidiEvent[][] = [];
  for (const sourceTrack of sourceTracks) {
    const track: MidiEvent[] = [];
    let tick = 0;
    let lastKeptTick = 0;
    let ended = false;
    for (const sourceEvent of sourceTrack) {
      tick += sourceEvent.deltaTime;
      if (ended) {
        continue;
      }
      const event = convert(sourceEvent);
      if (!event) {
        continue;
      }
      const { running: _running, ...rest } = event;
      pushAfter(track, tick - lastKeptTick, rest as MidiEvent);
      lastKeptTick = tick;
      ended = event.type === "endOfTrack";
    }
    if (!ended) {
      pushAfter(track, tick - lastKeptTick, { deltaTime: 0, meta: true, type: "endOfTrack" });
    }
    // keep the conductor track (first) even when only its end marker is left
    if (track.length > 1 || tracks.length === 0) {
      tracks.push(track);
    }
  }

  if (options.accompaniment?.length) {
    // on a channel of its own, so that it cannot cut off a note of the melody
    const channel = Array.from({ length: 16 }, (_, index) => index).find(
      (index) => index !== PERCUSSION_CHANNEL && !programChannels.has(index),
    );
    if (channel !== undefined) {
      programChannels.add(channel);
      accompanimentChannel = channel;
      tracks.push(accompanimentTrack(options.accompaniment, channel, midi.header.ticksPerBeat || 480, semitones));
    }
  }

  // Start of the first track: the tempo (when the file has none) and the chosen instrument.
  const setup: MidiEvent[] = [];
  if (!hasTempo) {
    setup.push({
      deltaTime: 0,
      meta: true,
      type: "setTempo",
      microsecondsPerBeat: scaleTempo(DEFAULT_MICROSECONDS_PER_BEAT, tempoRate),
    });
  }
  for (const channel of [...programChannels].sort((a, b) => a - b)) {
    const programNumber =
      channel === accompanimentChannel ? toProgram(options.accompanimentProgram ?? options.program) : program;
    setup.push({ deltaTime: 0, type: "programChange", channel, programNumber });
  }
  tracks[0] = [...setup, ...tracks[0]];

  const bytes = writeMidi(
    {
      // a file of format 0 has one track only
      header: { ...midi.header, format: tracks.length > 1 ? midi.header.format || 1 : midi.header.format, numTracks: tracks.length },
      tracks,
    } as unknown as Parameters<typeof writeMidi>[0],
    { running: false },
  );
  return new Uint8Array(bytes);
}

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function bytesToBase64(bytes: Uint8Array) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += BASE64_ALPHABET[a >> 2];
    out += BASE64_ALPHABET[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? BASE64_ALPHABET[((b & 15) << 2) | (c >> 6)] : "=";
    out += i + 2 < bytes.length ? BASE64_ALPHABET[c & 63] : "=";
  }
  return out;
}

export function base64ToBytes(base64: string) {
  const clean = base64.replace(/[^A-Za-z0-9+/]/g, "");
  const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let offset = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = BASE64_ALPHABET.indexOf(clean[i]);
    const b = BASE64_ALPHABET.indexOf(clean[i + 1] ?? "A");
    const c = i + 2 < clean.length ? BASE64_ALPHABET.indexOf(clean[i + 2]) : -1;
    const d = i + 3 < clean.length ? BASE64_ALPHABET.indexOf(clean[i + 3]) : -1;
    bytes[offset++] = (a << 2) | (b >> 4);
    if (c >= 0) {
      bytes[offset++] = ((b & 15) << 4) | (c >> 2);
    }
    if (d >= 0) {
      bytes[offset++] = ((c & 3) << 6) | d;
    }
  }
  return bytes.subarray(0, offset);
}
