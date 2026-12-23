import { SongManifestItem } from "../../src/domain/manifest";
import {
  createPlayerStore,
  getPlayableAudioCandidates,
  getPlayableAudioUrl,
  getPreferredAudioUrl,
  resolveAudioSource,
} from "../../src/features/player/playerStore";

function song(id: string): SongManifestItem {
  return {
    id,
    title: id,
    updatedAt: "2026-02-06T00:00:00Z",
    audio: {
      vocalMp3Url: `https://example.com/vocal/${id}.mp3`,
      pianoMp3Url: `https://example.com/piano/${id}.mp3`,
      defaultSource: "vocal",
    },
    lyrics: { htmlUrl: "https://example.com/l.html" },
    score: { pdfUrl: "https://example.com/s.pdf" },
  };
}

describe("getPreferredAudioUrl", () => {
  it("prefers local file when exists", () => {
    const current = song("m45");
    const result = getPreferredAudioUrl(current, {
      songId: "m45",
      vocalPath: "file:///offline/audio/vocal/m45.mp3",
    });
    expect(result).toBe("file:///offline/audio/vocal/m45.mp3");
  });

  it("falls back to remote source", () => {
    const current = song("m46");
    const result = getPreferredAudioUrl(current, undefined, "piano");
    expect(result).toBe("https://example.com/piano/m46.mp3");
  });
});

describe("getPlayableAudioUrl", () => {
  it("keeps midi source on android to allow native midi playback", () => {
    const current: SongManifestItem = {
      ...song("m60"),
      audio: {
        vocalMp3Url: "https://example.com/vocal/m60.mp3",
        pianoMp3Url: "https://example.com/piano/m60.midi",
        defaultSource: "vocal",
      },
    };

    const result = getPlayableAudioUrl(current, undefined, "piano", { platformOs: "android" });
    expect(result).toBe("https://example.com/piano/m60.midi");
  });

  it("keeps midi source on web", () => {
    const current: SongManifestItem = {
      ...song("m61"),
      audio: {
        vocalMp3Url: "https://example.com/vocal/m61.mp3",
        pianoMp3Url: "https://example.com/piano/m61.mid",
        defaultSource: "vocal",
      },
    };

    const result = getPlayableAudioUrl(current, undefined, "piano", { platformOs: "web" });
    expect(result).toBe("https://example.com/piano/m61.mid");
  });
});

describe("getPlayableAudioCandidates", () => {
  it("returns midi and vocal fallback on native when piano source is midi", () => {
    const current: SongManifestItem = {
      ...song("m62"),
      audio: {
        vocalMp3Url: "https://example.com/vocal/m62.mp3",
        pianoMp3Url: "https://example.com/piano/m62.midi",
        defaultSource: "vocal",
      },
    };

    const result = getPlayableAudioCandidates(current, undefined, "piano", { platformOs: "android" });
    expect(result).toEqual([
      "https://example.com/piano/m62.midi",
      "https://example.com/vocal/m62.mp3",
    ]);
  });

  it("returns only midi on web", () => {
    const current: SongManifestItem = {
      ...song("m63"),
      audio: {
        vocalMp3Url: "https://example.com/vocal/m63.mp3",
        pianoMp3Url: "https://example.com/piano/m63.mid",
        defaultSource: "vocal",
      },
    };

    const result = getPlayableAudioCandidates(current, undefined, "piano", { platformOs: "web" });
    expect(result).toEqual(["https://example.com/piano/m63.mid"]);
  });
});

describe("playerStore", () => {
  it("handles play/pause/seek", () => {
    const store = createPlayerStore();
    store.setQueue([song("m1"), song("m2")], 0);

    store.play();
    expect(store.getState().isPlaying).toBe(true);

    store.seek(42);
    expect(store.getState().positionSec).toBe(42);

    store.pause();
    expect(store.getState().isPlaying).toBe(false);
  });

  it("moves next/prev in queue", () => {
    const store = createPlayerStore();
    store.setQueue([song("m1"), song("m2"), song("m3")], 1);

    store.next();
    expect(store.getState().currentSong?.id).toBe("m3");

    store.prev();
    expect(store.getState().currentSong?.id).toBe("m2");
  });
});

describe("songs without a vocal or piano part", () => {
  const pianoOnly: SongManifestItem = {
    ...song("h26"),
    audio: { pianoMp3Url: "https://example.com/piano/h26.midi", defaultSource: "piano" },
  };
  const vocalOnly: SongManifestItem = {
    ...song("x1"),
    audio: { vocalMp3Url: "https://example.com/vocal/x1.mp3", defaultSource: "vocal" },
  };
  const silent: SongManifestItem = { ...song("r03"), audio: { defaultSource: "vocal" } };

  it("picks the source the song has", () => {
    expect(resolveAudioSource(pianoOnly, "vocal")).toBe("piano");
    expect(resolveAudioSource(pianoOnly, "piano")).toBe("piano");
    expect(resolveAudioSource(vocalOnly, "piano")).toBe("vocal");
    expect(resolveAudioSource(song("m45"), "piano")).toBe("piano");
    expect(resolveAudioSource(silent, "vocal")).toBeNull();
  });

  it("offers no URL for a missing source, even with a saved file left for it", () => {
    const leftOver = { songId: "h26", vocalPath: "file:///offline/audio/vocal/h26.mp3" };
    expect(getPreferredAudioUrl(pianoOnly, leftOver, "vocal")).toBeUndefined();
    expect(getPlayableAudioCandidates(pianoOnly, leftOver, "vocal", { platformOs: "android" })).toEqual([]);
    expect(getPlayableAudioCandidates(silent, undefined, "piano", { platformOs: "ios" })).toEqual([]);
  });

  it("does not fall back from the piano part to a vocal the song does not have", () => {
    expect(getPlayableAudioCandidates(pianoOnly, undefined, "piano", { platformOs: "ios" })).toEqual([
      "https://example.com/piano/h26.midi",
    ]);
  });
});

describe("the melody transcribed from the vocal recording", () => {
  const withTranscribed = (id: string): SongManifestItem => ({
    ...song(id),
    audio: {
      vocalMp3Url: `https://example.com/vocal/${id}.mp3`,
      pianoMp3Url: `https://example.com/piano/${id}.midi`,
      transcribedMidiUrl: `https://example.com/transcribed/${id}.midi`,
      defaultSource: "vocal",
    },
  });

  it("plays when the listener chose it and the song has it", () => {
    expect(resolveAudioSource(withTranscribed("m45"), "transcribed")).toBe("transcribed");
  });

  it("gives way to the piano part, then to the vocal, on a song without it", () => {
    expect(resolveAudioSource(song("m46"), "transcribed")).toBe("piano");
    const vocalOnly: SongManifestItem = {
      ...song("s10"),
      audio: { vocalMp3Url: "https://example.com/vocal/s10.mp3", defaultSource: "vocal" },
    };
    expect(resolveAudioSource(vocalOnly, "transcribed")).toBe("vocal");
  });

  it("never stands in for the vocal or the piano part while the song has the other one", () => {
    const noPiano: SongManifestItem = {
      ...withTranscribed("s11"),
      audio: {
        vocalMp3Url: "https://example.com/vocal/s11.mp3",
        transcribedMidiUrl: "https://example.com/transcribed/s11.midi",
        defaultSource: "vocal",
      },
    };
    expect(resolveAudioSource(noPiano, "piano")).toBe("vocal");
  });

  it("is the last stand-in on a song that has neither the vocal nor the piano part", () => {
    const only: SongManifestItem = {
      ...song("x01"),
      audio: { transcribedMidiUrl: "https://example.com/transcribed/x01.midi", defaultSource: "vocal" },
    };
    expect(resolveAudioSource(only, "vocal")).toBe("transcribed");
    expect(resolveAudioSource(only, "piano")).toBe("transcribed");
  });

  it("is always played from the content host (it is not among the saved files)", () => {
    const current = withTranscribed("m45");
    const offline = {
      songId: "m45",
      vocalPath: "file:///offline/audio/vocal/m45.mp3",
      pianoPath: "file:///offline/audio/piano/m45.midi",
    };
    expect(getPreferredAudioUrl(current, offline, "transcribed")).toBe("https://example.com/transcribed/m45.midi");
    expect(getPreferredAudioUrl(song("m46"), offline, "transcribed")).toBeUndefined();
  });

  it("falls back to the vocal on phones when the MIDI player fails, as the piano part does", () => {
    const current = withTranscribed("m45");
    expect(getPlayableAudioCandidates(current, undefined, "transcribed", { platformOs: "android" })).toEqual([
      "https://example.com/transcribed/m45.midi",
      "https://example.com/vocal/m45.mp3",
    ]);
    expect(getPlayableAudioCandidates(current, undefined, "transcribed", { platformOs: "web" })).toEqual([
      "https://example.com/transcribed/m45.midi",
    ]);
  });
});
