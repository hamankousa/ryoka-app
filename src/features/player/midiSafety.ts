import { parseMidi } from "midi-file";

/**
 * Limits for the song files. The real songs are tiny (under 10 KB, under 1,000 notes, a few
 * minutes); the limits only stop a broken or hostile file from hanging or crashing the app.
 */
export const MAX_MIDI_FILE_BYTES = 1024 * 1024;
export const MAX_MIDI_TRACKS = 256;
export const MAX_MIDI_EVENTS = 200_000;
export const MAX_MIDI_NOTES = 50_000;
export const MAX_MIDI_TEMPO_CHANGES = 5_000;
export const MAX_MIDI_DURATION_SEC = 60 * 60;
/** The largest number a variable-length quantity of the format (4 bytes) can hold. */
export const MAX_MIDI_VARIABLE_LENGTH = 0x0fffffff;

export const MIDI_BROKEN_MESSAGE = "ピアノの音源ファイルが壊れているため、再生できません。";
export const MIDI_TOO_LARGE_MESSAGE = "ピアノの音源ファイルが大きすぎるため、再生できません。";
export const MIDI_TOO_LONG_MESSAGE = "ピアノの曲が長すぎるため、再生できません。";
export const MIDI_UNSUPPORTED_MESSAGE = "この形式のピアノの音源ファイルには対応していません。";

/** A song file that cannot be played safely; the message is written for the reader. */
export class MidiFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MidiFileError";
  }
}

export type MidiFileStats = {
  tracks: number;
  events: number;
  notes: number;
  tempoChanges: number;
};

/** Data bytes that follow the status byte of each channel message (by its upper 4 bits). */
const CHANNEL_DATA_BYTES: Record<number, number> = {
  0x8: 2,
  0x9: 2,
  0xa: 2,
  0xb: 2,
  0xc: 1,
  0xd: 1,
  0xe: 2,
};

function broken(): never {
  throw new MidiFileError(MIDI_BROKEN_MESSAGE);
}

function tooLarge(): never {
  throw new MidiFileError(MIDI_TOO_LARGE_MESSAGE);
}

/**
 * Walks the whole file the way the parser (midi-file) will, before the parser sees it. The
 * parser trusts every length in the file: a variable-length number of 5 bytes or more
 * overflows into a negative length that moves its reading position backwards, and it never
 * finishes. Here every number is at most 4 bytes and every length has to stay inside its chunk.
 */
export function inspectMidiBytes(bytes: Uint8Array): MidiFileStats {
  if (bytes.length > MAX_MIDI_FILE_BYTES) {
    tooLarge();
  }

  let pos = 0;
  const readChunkHeader = () => {
    if (pos + 8 > bytes.length) {
      broken();
    }
    const id = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
    // unsigned on purpose: the parser's own reading turns a length of 2 GB or more negative
    const length = bytes[pos + 4] * 0x1000000 + bytes[pos + 5] * 0x10000 + bytes[pos + 6] * 0x100 + bytes[pos + 7];
    const start = pos + 8;
    const end = start + length;
    if (end > bytes.length) {
      broken();
    }
    pos = end;
    return { id, start, end };
  };

  const header = readChunkHeader();
  if (header.id !== "MThd" || header.end - header.start < 6) {
    broken();
  }
  const declaredTracks = bytes[header.start + 2] * 0x100 + bytes[header.start + 3];
  if (declaredTracks > MAX_MIDI_TRACKS) {
    tooLarge();
  }

  const stats: MidiFileStats = { tracks: 0, events: 0, notes: 0, tempoChanges: 0 };
  // the parser reads as many track chunks as the header announces, or up to the end of the file
  for (let index = 0; index < declaredTracks && pos < bytes.length; index += 1) {
    const chunk = readChunkHeader();
    if (chunk.id !== "MTrk") {
      broken();
    }
    inspectTrack(bytes, chunk.start, chunk.end, stats);
    stats.tracks += 1;
  }
  return stats;
}

function inspectTrack(bytes: Uint8Array, start: number, end: number, stats: MidiFileStats) {
  let pos = start;
  let runningStatus: number | null = null;

  const readByte = () => {
    if (pos >= end) {
      broken();
    }
    const value = bytes[pos];
    pos += 1;
    return value;
  };

  const readVariableLength = () => {
    let value = 0;
    for (let count = 0; count < 4; count += 1) {
      const byte = readByte();
      value = value * 0x80 + (byte & 0x7f);
      if ((byte & 0x80) === 0) {
        return value;
      }
    }
    // a fifth byte: longer than the format allows
    return broken();
  };

  const skip = (length: number) => {
    if (pos + length > end) {
      broken();
    }
    pos += length;
  };

  while (pos < end) {
    readVariableLength(); // the time since the previous event
    const status = readByte();
    stats.events += 1;
    if (stats.events > MAX_MIDI_EVENTS) {
      tooLarge();
    }

    if (status === 0xff) {
      const metaType = readByte();
      const length = readVariableLength();
      skip(length);
      if (metaType === 0x51) {
        stats.tempoChanges += 1;
        if (stats.tempoChanges > MAX_MIDI_TEMPO_CHANGES) {
          tooLarge();
        }
      }
      continue;
    }
    if (status === 0xf0 || status === 0xf7) {
      skip(readVariableLength());
      continue;
    }
    if ((status & 0xf0) === 0xf0) {
      broken();
    }

    let dataBytes: number[];
    if (status & 0x80) {
      runningStatus = status;
      dataBytes = [];
    } else {
      // running status: this byte is already the first data byte
      if (runningStatus === null) {
        broken();
      }
      dataBytes = [status];
    }
    const kind = (runningStatus as number) >> 4;
    while (dataBytes.length < CHANNEL_DATA_BYTES[kind]) {
      dataBytes.push(readByte());
    }
    if (kind === 0x9 && dataBytes[1] > 0) {
      stats.notes += 1;
      if (stats.notes > MAX_MIDI_NOTES) {
        tooLarge();
      }
    }
  }
}

type ParsedMidi = ReturnType<typeof parseMidi>;

/**
 * Checks a song file and parses it. Every problem becomes a MidiFileError with a message
 * for the reader (the parser itself throws plain English strings).
 */
export function parseMidiSafely(bytes: Uint8Array): ParsedMidi {
  inspectMidiBytes(bytes);
  try {
    return parseMidi(bytes);
  } catch {
    return broken();
  }
}

/** Refuses a download that announces more bytes than a song file may have, before reading it. */
export function assertMidiResponseSize(response: { headers?: { get(name: string): string | null } | null }) {
  const declared = Number(response.headers?.get?.("content-length") ?? NaN);
  if (Number.isFinite(declared) && declared > MAX_MIDI_FILE_BYTES) {
    tooLarge();
  }
}
