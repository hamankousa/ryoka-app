import { act, renderHook } from "@testing-library/react-native";

import { SongManifestItem } from "../../src/domain/manifest";
import { useLyricsHtml } from "../../src/features/lyrics/useLyricsHtml";

const makeSong = (id: string) =>
  ({
    id,
    title: id,
    updatedAt: "2026-02-17T00:00:00Z",
    audio: { vocalMp3Url: `https://example.com/${id}.mp3`, pianoMp3Url: `https://example.com/${id}.midi`, defaultSource: "vocal" },
    lyrics: { htmlUrl: `https://example.com/lyrics/${id}.html` },
    score: { pdfUrl: `https://example.com/score/${id}.pdf` },
  }) as SongManifestItem;

type Pending = { songId: string; signal?: AbortSignal; resolve: (html: string) => void; reject: (e: Error) => void };

function controlledLoad() {
  const calls: Pending[] = [];
  const load = jest.fn(
    (song: SongManifestItem, deps?: { signal?: AbortSignal }) =>
      new Promise<string>((resolve, reject) => {
        calls.push({ songId: song.id, signal: deps?.signal, resolve, reject });
      }),
  );
  return { calls, load: load as unknown as typeof import("../../src/features/lyrics/loadLyricsHtml").loadLyricsHtml };
}

describe("useLyricsHtml", () => {
  it("never shows the previous song's lyrics after switching, even when they arrive late", async () => {
    const { calls, load } = controlledLoad();
    const { result, rerender } = await renderHook(
      ({ song }: { song: SongManifestItem }) => useLyricsHtml(song, undefined, load),
      { initialProps: { song: makeSong("m45") } },
    );
    await act(async () => calls[0].resolve("<p>都ぞ弥生</p>"));
    expect(result.current).toEqual({ status: "ready", html: "<p>都ぞ弥生</p>" });

    // the next song: "loading" straight away, not the previous lyrics
    await rerender({ song: makeSong("s10") });
    expect(result.current).toEqual({ status: "loading" });

    // a slow answer for a song no longer shown is cancelled and ignored
    await rerender({ song: makeSong("t01") });
    expect(calls[1].songId).toBe("s10");
    expect(calls[1].signal?.aborted).toBe(true);
    await act(async () => calls[1].resolve("<p>s10</p>"));
    expect(result.current).toEqual({ status: "loading" });

    await act(async () => calls[2].resolve("<p>t01</p>"));
    expect(result.current).toEqual({ status: "ready", html: "<p>t01</p>" });
  });

  it("does not load again for the same song handed over as a new object", async () => {
    const { calls, load } = controlledLoad();
    const { rerender } = await renderHook(({ song }: { song: SongManifestItem }) => useLyricsHtml(song, undefined, load), {
      initialProps: { song: makeSong("m45") },
    });
    await rerender({ song: makeSong("m45") });
    expect(calls).toHaveLength(1);
  });

  it("keeps the lyrics up while reloading the same song, and shows loading again after an error", async () => {
    const { calls, load } = controlledLoad();
    const song = makeSong("m45");
    const { result, rerender } = await renderHook(({ refresh }: { refresh: number }) => useLyricsHtml(song, refresh, load), {
      initialProps: { refresh: 0 },
    });
    await act(async () => calls[0].reject(new Error("歌詞を読み込めませんでした（404）。")));
    expect(result.current).toEqual({ status: "error", message: "歌詞を読み込めませんでした（404）。" });

    await rerender({ refresh: 1 });
    expect(result.current).toEqual({ status: "loading" });
    await act(async () => calls[1].resolve("<p>都ぞ弥生</p>"));

    // downloaded meanwhile: read again, the lyrics stay on screen until the saved copy is read
    await rerender({ refresh: 2 });
    expect(result.current).toEqual({ status: "ready", html: "<p>都ぞ弥生</p>" });
    await act(async () => calls[2].resolve("<p>saved</p>"));
    expect(result.current).toEqual({ status: "ready", html: "<p>saved</p>" });
  });

  it("has nothing to show without a song", async () => {
    const { load } = controlledLoad();
    const { result } = await renderHook(() => useLyricsHtml(null, undefined, load));
    expect(result.current).toEqual({ status: "none" });
    expect(load).not.toHaveBeenCalled();
  });
});
