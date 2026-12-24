import { fireEvent, render, screen } from "@testing-library/react-native";
import { useEffect } from "react";

jest.mock("../../src/features/settings/SettingsContext", () => ({
  useAppSettings: () => ({
    palette: {
      screenBackground: "#F2F2F7",
      surfaceBackground: "#FFFFFF",
      surfaceStrong: "#EEE",
      border: "#C6C6C8",
      separator: "#C6C6C8",
      textPrimary: "#000",
      textSecondary: "#666",
      textTertiary: "#999",
      accent: "#007AFF",
      danger: "#FF3B30",
      scrim: "rgba(0,0,0,0.4)",
      pressedBackground: "#DDD",
    },
  }),
}));

jest.mock("../../src/ui/songs/SongArtwork", () => ({ SongArtwork: () => null }));

import { SongManifestItem } from "../../src/domain/manifest";
import { AudioSource } from "../../src/features/player/playerStore";
import { songPlayTarget, usePlayChoice } from "../../src/ui/songs/PlayChoice";

function base(id: string): SongManifestItem {
  return {
    id,
    title: `曲${id}`,
    updatedAt: "2026-02-17T00:00:00Z",
    audio: { defaultSource: "vocal" },
    lyrics: { htmlUrl: "l.html" },
    score: {},
  };
}

function Harness({ song, onChoose }: { song: SongManifestItem; onChoose: (source: AudioSource) => void }) {
  const playChoice = usePlayChoice();
  useEffect(() => {
    playChoice.ask(songPlayTarget(song), onChoose);
    // ask once
  }, []);
  return playChoice.sheet;
}

describe("usePlayChoice", () => {
  it("lets the reader choose only the sources the song has", async () => {
    const onChoose = jest.fn();
    const song = { ...base("h26"), audio: { pianoMp3Url: "p.mid", defaultSource: "piano" as const } };
    await render(<Harness song={song} onChoose={onChoose} />);

    expect(screen.getByText("この曲にはありません")).toBeTruthy();
    expect(screen.getByLabelText("歌はありません")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("play-choice-vocal"));
    expect(onChoose).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId("play-choice-piano"));
    expect(onChoose).toHaveBeenCalledWith("piano");
  });

  it("says when the song has no recording at all", async () => {
    const onChoose = jest.fn();
    await render(<Harness song={base("r03")} onChoose={onChoose} />);

    expect(screen.getByText("この曲には音源（歌・ピアノ）がありません。")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("play-choice-vocal"));
    await fireEvent.press(screen.getByTestId("play-choice-piano"));
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("offers both for a song that has both", () => {
    const song = { ...base("m40"), audio: { vocalMp3Url: "v.mp3", pianoMp3Url: "p.mid", defaultSource: "vocal" as const } };
    expect(songPlayTarget(song)).toEqual({ title: "曲m40", songId: "m40", sources: ["vocal", "piano"] });
  });
  it("offers the melody transcribed from the vocal (耳コピ) only for a song that has it", async () => {
    const onChoose = jest.fn();
    const song = {
      ...base("m45"),
      audio: { vocalMp3Url: "v.mp3", pianoMp3Url: "p.mid", transcribedMidiUrl: "t.midi", defaultSource: "vocal" as const },
    };
    await render(<Harness song={song} onChoose={onChoose} />);

    expect(screen.getByText("楽譜と歌の録音から機械が作った旋律（まちがいを含みます）")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("play-choice-transcribed"));
    expect(onChoose).toHaveBeenCalledWith("transcribed");
  });

  it("does not show 耳コピ for a song without it", async () => {
    const song = { ...base("m40"), audio: { vocalMp3Url: "v.mp3", pianoMp3Url: "p.mid", defaultSource: "vocal" as const } };
    await render(<Harness song={song} onChoose={jest.fn()} />);
    expect(screen.queryByTestId("play-choice-transcribed")).toBeNull();
  });
});
