import { SongManifestItem } from "../../src/domain/manifest";
import {
  isLyricsLoadAborted,
  LYRICS_OFFLINE_MESSAGE,
  LYRICS_TIMEOUT_MESSAGE,
  loadLyricsHtml,
} from "../../src/features/lyrics/loadLyricsHtml";

const song = {
  id: "m45",
  title: "都ぞ弥生",
  updatedAt: "2026-02-17T00:00:00Z",
  audio: { vocalMp3Url: "https://example.com/v.mp3", pianoMp3Url: "https://example.com/p.midi", defaultSource: "vocal" },
  lyrics: { htmlUrl: "https://example.com/lyrics/m45.html" },
  score: { pdfUrl: "https://example.com/score/m45.pdf" },
} as SongManifestItem;

const online = (body: string, status = 200) =>
  jest.fn(async () => ({ ok: status >= 200 && status < 300, status, text: async () => body }));

describe("loadLyricsHtml", () => {
  it("reads the saved copy of a downloaded song, without going online", async () => {
    const fetchText = online("online");
    const html = await loadLyricsHtml(song, {
      platformOs: "android",
      getOfflineLyricsPath: async () => "file:///offline/lyrics/m45.html",
      readFile: async () => "<p>saved</p>",
      fetchText,
    });
    expect(html).toBe("<p>saved</p>");
    expect(fetchText).not.toHaveBeenCalled();
  });

  it("goes online when the saved copy is missing or empty", async () => {
    const html = await loadLyricsHtml(song, {
      platformOs: "android",
      getOfflineLyricsPath: async () => "file:///offline/lyrics/m45.html",
      readFile: async () => {
        throw new Error("no such file");
      },
      fetchText: online("<p>online</p>"),
    });
    expect(html).toBe("<p>online</p>");
  });

  it("always goes online on the web", async () => {
    const readFile = jest.fn(async () => "<p>saved</p>");
    const html = await loadLyricsHtml(song, {
      platformOs: "web",
      getOfflineLyricsPath: async () => "file:///x.html",
      readFile,
      fetchText: online("<p>online</p>"),
    });
    expect(html).toBe("<p>online</p>");
    expect(readFile).not.toHaveBeenCalled();
  });

  it("explains the missing connection in Japanese", async () => {
    await expect(
      loadLyricsHtml(song, {
        platformOs: "android",
        getOfflineLyricsPath: async () => undefined,
        readFile: async () => "",
        fetchText: async () => {
          throw new TypeError("Network request failed");
        },
      }),
    ).rejects.toThrow(LYRICS_OFFLINE_MESSAGE);
  });

  it("does not show an error page from the server as lyrics", async () => {
    await expect(
      loadLyricsHtml(song, {
        platformOs: "android",
        getOfflineLyricsPath: async () => undefined,
        readFile: async () => "",
        fetchText: online("Not Found", 404),
      }),
    ).rejects.toThrow("（404）");
  });

  it("gives up on a stalled connection after the time limit, in Japanese", async () => {
    let seenSignal: AbortSignal | undefined;
    const pending = loadLyricsHtml(song, {
      platformOs: "android",
      getOfflineLyricsPath: async () => undefined,
      readFile: async () => "",
      timeoutMs: 20,
      // never answers, and ignores the signal too
      fetchText: (_url, init) => {
        seenSignal = init.signal;
        return new Promise(() => {});
      },
    });
    await expect(pending).rejects.toThrow(LYRICS_TIMEOUT_MESSAGE);
    expect(seenSignal?.aborted).toBe(true);
  });

  it("also gives up when the body never finishes arriving", async () => {
    await expect(
      loadLyricsHtml(song, {
        platformOs: "web",
        timeoutMs: 20,
        fetchText: async () => ({ ok: true, status: 200, text: () => new Promise<string>(() => {}) }),
      }),
    ).rejects.toThrow(LYRICS_TIMEOUT_MESSAGE);
  });

  it("stops when the caller no longer wants the lyrics, and says so as an abort", async () => {
    const controller = new AbortController();
    let seenSignal: AbortSignal | undefined;
    const pending = loadLyricsHtml(song, {
      platformOs: "web",
      signal: controller.signal,
      fetchText: (_url, init) => {
        seenSignal = init.signal;
        return new Promise(() => {});
      },
    });
    await Promise.resolve();
    controller.abort();
    const error = await pending.catch((e: unknown) => e);
    expect(isLyricsLoadAborted(error)).toBe(true);
    expect(seenSignal?.aborted).toBe(true);
  });

  it("does not start when already cancelled", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchText = online("<p>online</p>");
    const error = await loadLyricsHtml(song, { platformOs: "web", signal: controller.signal, fetchText }).catch(
      (e: unknown) => e,
    );
    expect(isLyricsLoadAborted(error)).toBe(true);
    expect(fetchText).not.toHaveBeenCalled();
  });
});
