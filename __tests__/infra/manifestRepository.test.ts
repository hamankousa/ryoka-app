import { parseManifest } from "../../src/domain/manifest";
import {
  createManifestRepository,
  getManifestBaseUrl,
  MemoryManifestCache,
} from "../../src/infra/manifestRepository";

type FakeResponseInit = {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
};

function fakeResponse({ status = 200, body, headers = {} }: FakeResponseInit = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string) => headers[name.toLowerCase()] ?? null,
    },
    json: async () => body,
  };
}

function songJson(id: string) {
  return {
    id,
    title: `曲${id}`,
    updatedAt: "2026-02-16T00:00:00Z",
    audio: { vocalMp3Url: `audio/vocal/${id}.mp3`, pianoMp3Url: `audio/piano/${id}.midi` },
    lyrics: { htmlUrl: `lyrics/${id}.html` },
    score: { pdfUrl: `score/${id}.pdf` },
  };
}

function cachedManifest(version: string) {
  return parseManifest({ version, songs: [songJson("m40")] }, "https://example.com/content/");
}

describe("manifestRepository", () => {
  const baseUrl = "https://example.com/content/";
  const v2Url = "https://example.com/content/manifest.v2.json";

  it("fetches manifest.v2.json and stores where it came from with its validators", async () => {
    const cache = new MemoryManifestCache();
    const fetchMock = jest.fn().mockResolvedValue(
      fakeResponse({ body: { version: "2026-02-06", songs: [] }, headers: { etag: "abc", "last-modified": "yesterday" } })
    );

    const repo = createManifestRepository({ baseUrl, cache, fetchImpl: fetchMock, isWeb: false });
    const result = await repo.getManifest();

    expect(result.version).toBe("2026-02-06");
    expect(repo.cacheKey).toBe(
      "manifest:https://example.com/content/|https://ryoka-content.pages.dev/"
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(v2Url, expect.objectContaining({ headers: {} }));

    const cached = await cache.get();
    expect(cached?.url).toBe(v2Url);
    expect(cached?.etag).toBe("abc");
    expect(cached?.lastModified).toBe("yesterday");
  });

  it("reads the older manifest.json when the host has no manifest.v2.json yet", async () => {
    const fetchMock = jest.fn().mockImplementation(async (url: string) =>
      url.endsWith("manifest.v2.json")
        ? fakeResponse({ status: 404 })
        : fakeResponse({ body: { version: "legacy", songs: [songJson("m40")] } })
    );
    const repo = createManifestRepository({ baseUrl, cache: new MemoryManifestCache(), fetchImpl: fetchMock, isWeb: false });

    const result = await repo.getManifest();
    expect(result.version).toBe("legacy");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      v2Url,
      "https://example.com/content/manifest.json",
    ]);
  });

  it("returns cached manifest when network fails", async () => {
    const cache = new MemoryManifestCache(cachedManifest("2026-02-05"));

    const repo = createManifestRepository({
      baseUrl,
      cache,
      fetchImpl: jest.fn().mockRejectedValue(new Error("offline")),
      isWeb: false,
    });

    const result = await repo.getManifest();
    expect(result.version).toBe("2026-02-05");
  });

  it("on phones, sends the validators back to the same URL and keeps the cache on 304", async () => {
    const cache = new MemoryManifestCache(cachedManifest("2026-02-04"), "etag-v1", "last-v1", v2Url);
    const fetchMock = jest.fn().mockResolvedValue(fakeResponse({ status: 304 }));

    const repo = createManifestRepository({ baseUrl, cache, fetchImpl: fetchMock, isWeb: false });
    const result = await repo.getManifest();

    expect(result.version).toBe("2026-02-04");
    expect(fetchMock).toHaveBeenCalledWith(
      v2Url,
      expect.objectContaining({
        headers: { "If-None-Match": "etag-v1", "If-Modified-Since": "last-v1" },
      })
    );
  });

  it("does not send validators saved for another URL", async () => {
    // e.g. saved by an older app for manifest.json: a 304 for v2 would keep the older list
    const cache = new MemoryManifestCache(
      cachedManifest("old"),
      "etag-legacy",
      "last-legacy",
      "https://example.com/content/manifest.json"
    );
    const fetchMock = jest.fn().mockResolvedValue(fakeResponse({ body: { version: "new", songs: [] } }));

    const repo = createManifestRepository({ baseUrl, cache, fetchImpl: fetchMock, isWeb: false });
    expect((await repo.getManifest()).version).toBe("new");
    expect(fetchMock).toHaveBeenCalledWith(v2Url, expect.objectContaining({ headers: {} }));
  });

  it("on the web, never sends conditional headers (the content host refuses the preflight)", async () => {
    const cache = new MemoryManifestCache(cachedManifest("old"), "etag-v1", "last-v1", v2Url);
    const fetchMock = jest.fn().mockResolvedValue(
      fakeResponse({ body: { version: "new", songs: [] }, headers: { etag: "etag-v2" } })
    );

    const repo = createManifestRepository({ baseUrl, cache, fetchImpl: fetchMock, isWeb: true });
    const result = await repo.getManifest();

    expect(result.version).toBe("new");
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers).toEqual({});
    // the browser's own cache asks the host whether the list changed
    expect(init.cache).toBe("no-cache");
  });

  it("still asks the network when the saved list cannot be read", async () => {
    const cache = {
      get: jest.fn().mockRejectedValue(new SyntaxError("Unexpected token")),
      set: jest.fn().mockResolvedValue(undefined),
    };
    const fetchMock = jest.fn().mockResolvedValue(fakeResponse({ body: { version: "fresh", songs: [] } }));

    const repo = createManifestRepository({ baseUrl, cache, fetchImpl: fetchMock, isWeb: false });
    expect((await repo.getManifest()).version).toBe("fresh");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("ignores a saved list in a shape it cannot use", async () => {
    const cache = {
      get: jest.fn().mockResolvedValue({ manifest: { songs: "broken" }, etag: "x", url: v2Url }),
      set: jest.fn().mockResolvedValue(undefined),
    };
    const fetchMock = jest.fn().mockRejectedValue(new Error("offline"));

    const repo = createManifestRepository({ baseUrl, cache, fetchImpl: fetchMock, isWeb: false });
    await expect(repo.getManifest()).rejects.toThrow("曲の一覧を読み込めませんでした");
    // not used for a conditional request either
    expect(fetchMock.mock.calls[0][1].headers).toEqual({});
  });

  it("returns the new list even when saving it fails", async () => {
    const cache = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockRejectedValue(new Error("QuotaExceededError")),
    };
    const fetchMock = jest.fn().mockResolvedValue(fakeResponse({ body: { version: "fresh", songs: [] } }));

    const repo = createManifestRepository({ baseUrl, cache, fetchImpl: fetchMock, isWeb: false });
    expect((await repo.getManifest()).version).toBe("fresh");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps the good songs when one song of the list is broken", async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      fakeResponse({ body: { version: "v", songs: [songJson("m40"), { id: "m41" }, songJson("m42")] } })
    );
    const repo = createManifestRepository({ baseUrl, cache: new MemoryManifestCache(), fetchImpl: fetchMock, isWeb: false });
    expect((await repo.getManifest()).songs.map((song) => song.id)).toEqual(["m40", "m42"]);
  });

  describe("time limit", () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it("gives up after the time limit and returns the saved list", async () => {
      const cache = new MemoryManifestCache(cachedManifest("saved"));
      const signals: AbortSignal[] = [];
      const fetchMock = jest.fn().mockImplementation((_url: string, init: RequestInit) => {
        signals.push(init.signal as AbortSignal);
        return new Promise(() => {});
      });

      const repo = createManifestRepository({ baseUrl, cache, fetchImpl: fetchMock, isWeb: false, timeoutMs: 10_000 });
      const pending = repo.getManifest();
      await jest.advanceTimersByTimeAsync(10_000);

      await expect(pending).resolves.toEqual(expect.objectContaining({ version: "saved" }));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(signals[0].aborted).toBe(true);
    });

    it("says so in Japanese when there is no saved list", async () => {
      const fetchMock = jest.fn().mockImplementation(() => new Promise(() => {}));
      const repo = createManifestRepository({
        baseUrl,
        cache: new MemoryManifestCache(),
        fetchImpl: fetchMock,
        isWeb: false,
        timeoutMs: 10_000,
      });
      const pending = repo.getManifest();
      const assertion = expect(pending).rejects.toThrow("時間がかかりすぎた");
      await jest.advanceTimersByTimeAsync(10_000);
      await assertion;
    });

    it("also limits a body that never finishes", async () => {
      const cache = new MemoryManifestCache(cachedManifest("saved"));
      const fetchMock = jest.fn().mockResolvedValue({
        ...fakeResponse(),
        json: () => new Promise(() => {}),
      });
      const repo = createManifestRepository({ baseUrl, cache, fetchImpl: fetchMock, isWeb: false, timeoutMs: 10_000 });
      const pending = repo.getManifest();
      await jest.advanceTimersByTimeAsync(10_000);
      await expect(pending).resolves.toEqual(expect.objectContaining({ version: "saved" }));
    });
  });

  it("throws a Japanese message, with the local server hint in local development", async () => {
    const offline = jest.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const publicRepo = createManifestRepository({
      baseUrl: "https://ryoka-content.pages.dev/",
      cache: new MemoryManifestCache(),
      fetchImpl: offline,
      isWeb: true,
    });
    await expect(publicRepo.getManifest()).rejects.toThrow("曲の一覧を読み込めませんでした。");

    const localRepo = createManifestRepository({
      baseUrl: "http://localhost:8787/ryoka-content/",
      cache: new MemoryManifestCache(),
      fetchImpl: offline,
      isWeb: true,
    });
    await expect(localRepo.getManifest()).rejects.toThrow("npx serve . -l 8787 --cors");
  });

  it("falls back to public content host when primary base url is unreachable", async () => {
    const cache = new MemoryManifestCache();
    const fetchMock = jest.fn().mockImplementation(async (url: string) => {
      if (url.startsWith("http://localhost:8787/ryoka-content/")) {
        throw new TypeError("Network request failed");
      }
      return fakeResponse({ body: { version: "2026-02-17", songs: [songJson("m40")] } });
    });

    const repo = createManifestRepository({
      baseUrl: "http://localhost:8787/ryoka-content/",
      cache,
      fetchImpl: fetchMock,
      isWeb: false,
    });

    const result = await repo.getManifest();

    expect(result.version).toBe("2026-02-17");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "http://localhost:8787/ryoka-content/manifest.v2.json",
      "http://localhost:8787/ryoka-content/manifest.json",
      "https://ryoka-content.pages.dev/manifest.v2.json",
    ]);
    // URLs are resolved against the host the list came from
    expect(result.songs[0].lyrics.htmlUrl).toBe("https://ryoka-content.pages.dev/lyrics/m40.html");
  });
});

describe("getManifestBaseUrl", () => {
  const originalLocation = (globalThis as typeof globalThis & { location?: { hostname?: string } }).location;
  const originalExpoBase = process.env.EXPO_PUBLIC_MANIFEST_BASE_URL;
  const originalManifestBase = process.env.MANIFEST_BASE_URL;
  const originalNodeEnv = process.env.NODE_ENV;

  const setLocationHost = (hostname: string) => {
    Object.defineProperty(globalThis, "location", {
      value: { hostname },
      configurable: true,
    });
  };

  afterEach(() => {
    if (originalLocation) {
      Object.defineProperty(globalThis, "location", {
        value: originalLocation,
        configurable: true,
      });
    } else {
      Reflect.deleteProperty(globalThis, "location");
    }

    if (originalExpoBase === undefined) {
      Reflect.deleteProperty(process.env, "EXPO_PUBLIC_MANIFEST_BASE_URL");
    } else {
      process.env.EXPO_PUBLIC_MANIFEST_BASE_URL = originalExpoBase;
    }

    if (originalManifestBase === undefined) {
      Reflect.deleteProperty(process.env, "MANIFEST_BASE_URL");
    } else {
      process.env.MANIFEST_BASE_URL = originalManifestBase;
    }

    if (originalNodeEnv === undefined) {
      Reflect.deleteProperty(process.env, "NODE_ENV");
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
  });

  it("reads EXPO_PUBLIC_MANIFEST_BASE_URL so that a production build puts the value in", () => {
    const fs = require("fs") as typeof import("fs");
    const path = require("path") as typeof import("path");
    const babel = require("@babel/core") as typeof import("@babel/core");
    const { expoInlineEnvVars } = require("babel-preset-expo/build/plugins/inline-env-vars");
    const file = path.join(__dirname, "../../src/infra/manifestRepository.ts");
    const previous = process.env.EXPO_PUBLIC_MANIFEST_BASE_URL;
    process.env.EXPO_PUBLIC_MANIFEST_BASE_URL = "https://built-in.example.com/content/";
    try {
      const output = babel.transformSync(fs.readFileSync(file, "utf8"), {
        filename: file,
        babelrc: false,
        configFile: false,
        presets: [require.resolve("@babel/preset-typescript")],
        plugins: [expoInlineEnvVars],
        caller: { name: "metro", isDev: false } as never,
      });
      expect(output?.code).toContain('"https://built-in.example.com/content/"');
    } finally {
      if (previous === undefined) {
        Reflect.deleteProperty(process.env, "EXPO_PUBLIC_MANIFEST_BASE_URL");
      } else {
        process.env.EXPO_PUBLIC_MANIFEST_BASE_URL = previous;
      }
    }
  });

  it("prefers EXPO_PUBLIC_MANIFEST_BASE_URL from env", () => {
    process.env.EXPO_PUBLIC_MANIFEST_BASE_URL = "https://example.com/content";
    expect(getManifestBaseUrl()).toBe("https://example.com/content/");
  });

  it("uses public content host on non-local web host", () => {
    Reflect.deleteProperty(process.env, "EXPO_PUBLIC_MANIFEST_BASE_URL");
    Reflect.deleteProperty(process.env, "MANIFEST_BASE_URL");
    process.env.NODE_ENV = "test";
    setLocationHost("ryoka-app.pages.dev");

    expect(getManifestBaseUrl()).toBe("https://ryoka-content.pages.dev/");
  });

  it("uses localhost in local development", () => {
    Reflect.deleteProperty(process.env, "EXPO_PUBLIC_MANIFEST_BASE_URL");
    Reflect.deleteProperty(process.env, "MANIFEST_BASE_URL");
    process.env.NODE_ENV = "test";
    setLocationHost("localhost");

    expect(getManifestBaseUrl()).toBe("http://localhost:8787/ryoka-content/");
  });

  it("uses public content host by default on native runtime", () => {
    Reflect.deleteProperty(process.env, "EXPO_PUBLIC_MANIFEST_BASE_URL");
    Reflect.deleteProperty(process.env, "MANIFEST_BASE_URL");
    process.env.NODE_ENV = "test";
    Reflect.deleteProperty(globalThis, "location");

    expect(getManifestBaseUrl()).toBe("https://ryoka-content.pages.dev/");
  });
});
