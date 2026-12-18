import { Platform } from "react-native";

import { Manifest, parseManifest } from "../domain/manifest";

const MANIFEST_CACHE_KEY = "manifest_cache_v1";
/**
 * The list this app reads first, then the older one (for a content host that has not published
 * manifest.v2.json yet). The older one is kept on the host for app builds already installed.
 */
const MANIFEST_URL_PATHS = ["manifest.v2.json", "manifest.json"] as const;
const LOCAL_MANIFEST_BASE_URL = "http://localhost:8787/ryoka-content/";
const PUBLIC_MANIFEST_BASE_URL = "https://ryoka-content.pages.dev/";
/** How long one refresh of the list may take before the saved list is used instead. */
const MANIFEST_FETCH_TIMEOUT_MS = 10_000;

const LOAD_FAILED_MESSAGE =
  "曲の一覧を読み込めませんでした。電波のよい場所で、もう一度お試しください。";
const TIMEOUT_MESSAGE =
  "曲の一覧の読み込みに時間がかかりすぎたため、中止しました。電波のよい場所で、もう一度お試しください。";
const LOCAL_DEV_HELP =
  "（開発用: EXPO_PUBLIC_MANIFEST_BASE_URL を確かめるか、`npx serve . -l 8787 --cors` で配信してください）";

type FetchLike = typeof fetch;

type ManifestCacheData = {
  manifest: Manifest;
  /** Where the list came from: conditional headers are only sent back to that same URL. */
  url?: string;
  etag?: string;
  lastModified?: string;
};

export interface ManifestCache {
  get(): Promise<ManifestCacheData | null>;
  set(data: ManifestCacheData): Promise<void>;
}

class AsyncStorageManifestCache implements ManifestCache {
  private getStorage() {
    return require("@react-native-async-storage/async-storage")
      .default as {
      getItem: (key: string) => Promise<string | null>;
      setItem: (key: string, value: string) => Promise<void>;
    };
  }

  async get(): Promise<ManifestCacheData | null> {
    const raw = await this.getStorage().getItem(MANIFEST_CACHE_KEY);
    if (!raw) {
      return null;
    }
    return JSON.parse(raw) as ManifestCacheData;
  }

  async set(data: ManifestCacheData): Promise<void> {
    await this.getStorage().setItem(MANIFEST_CACHE_KEY, JSON.stringify(data));
  }
}

export class MemoryManifestCache implements ManifestCache {
  private data: ManifestCacheData | null;

  constructor(manifest?: Manifest, etag?: string, lastModified?: string, url?: string) {
    this.data = manifest ? { manifest, etag, lastModified, url } : null;
  }

  async get(): Promise<ManifestCacheData | null> {
    return this.data;
  }

  async set(data: ManifestCacheData): Promise<void> {
    this.data = data;
  }
}

export function getManifestBaseUrl() {
  // Written out in full so the build puts the value in (EXPO_PUBLIC_ variables are inlined only
  // when read as `process.env.EXPO_PUBLIC_...`).
  const fromEnv = process.env.EXPO_PUBLIC_MANIFEST_BASE_URL;
  if (fromEnv && fromEnv.trim().length > 0) {
    return fromEnv.trim().endsWith("/") ? fromEnv.trim() : `${fromEnv.trim()}/`;
  }

  const withLocation = globalThis as typeof globalThis & {
    location?: { hostname?: string };
  };
  const hostname = withLocation.location?.hostname?.toLowerCase();
  if (hostname) {
    const isLocalWebHost =
      hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
    return isLocalWebHost ? LOCAL_MANIFEST_BASE_URL : PUBLIC_MANIFEST_BASE_URL;
  }

  return PUBLIC_MANIFEST_BASE_URL;
}

function normalizeBaseUrl(baseUrl: string) {
  return baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
}

function getManifestBaseUrlCandidates(baseUrl: string) {
  const primary = normalizeBaseUrl(baseUrl);
  if (primary === PUBLIC_MANIFEST_BASE_URL) {
    return [primary];
  }
  return [primary, PUBLIC_MANIFEST_BASE_URL];
}

function isLocalBaseUrl(baseUrl: string) {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\//i.test(baseUrl);
}

function directoryOf(url: string) {
  return url.slice(0, url.lastIndexOf("/") + 1);
}

class ManifestTimeoutError extends Error {
  constructor() {
    super(TIMEOUT_MESSAGE);
    this.name = "ManifestTimeoutError";
  }
}

/**
 * Checks a saved list again (it may come from an older app or be damaged). Returns null when it
 * cannot be used, so the app goes to the network instead of failing on it.
 */
function revalidateCached(raw: unknown, baseUrlCandidates: string[]): ManifestCacheData | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const data = raw as Partial<ManifestCacheData>;
  const url = typeof data.url === "string" ? data.url : undefined;
  const bases = url ? [directoryOf(url)] : baseUrlCandidates;
  for (const base of bases) {
    try {
      const manifest = parseManifest(data.manifest, base);
      return {
        manifest,
        url,
        etag: typeof data.etag === "string" ? data.etag : undefined,
        lastModified: typeof data.lastModified === "string" ? data.lastModified : undefined,
      };
    } catch {
      // try the next host
    }
  }
  return null;
}

export function createManifestRepository({
  baseUrl = getManifestBaseUrl(),
  cache = new AsyncStorageManifestCache(),
  fetchImpl = fetch,
  isWeb = Platform.OS === "web",
  timeoutMs = MANIFEST_FETCH_TIMEOUT_MS,
}: {
  baseUrl?: string;
  cache?: ManifestCache;
  fetchImpl?: FetchLike;
  /**
   * In the browser, If-None-Match / If-Modified-Since make the request "non-simple": the browser
   * first asks the content host with OPTIONS, which it refuses (405), and the list never updates.
   * There the browser's own HTTP cache revalidates instead.
   */
  isWeb?: boolean;
  timeoutMs?: number;
}) {
  const baseUrlCandidates = getManifestBaseUrlCandidates(baseUrl);
  const cacheKey = `manifest:${baseUrlCandidates.join("|")}`;

  async function readCache() {
    try {
      return revalidateCached(await cache.get(), baseUrlCandidates);
    } catch {
      // A damaged saved list must not stop the app from asking the network.
      return null;
    }
  }

  async function getManifest(): Promise<Manifest> {
    const cached = await readCache();

    const controller = typeof AbortController === "function" ? new AbortController() : null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        controller?.abort();
        reject(new ManifestTimeoutError());
      }, timeoutMs);
    });
    // Nothing waits on it once the list has arrived.
    deadline.catch(() => {});

    let lastError: unknown = null;
    try {
      for (const candidateBaseUrl of baseUrlCandidates) {
        for (const path of MANIFEST_URL_PATHS) {
          if (timedOut) {
            break;
          }
          const manifestUrl = `${candidateBaseUrl}${path}`;
          // Validators only belong to the URL they came from.
          const cachedHere = cached !== null && cached.url === manifestUrl ? cached : null;
          const headers: Record<string, string> = {};
          if (!isWeb && cachedHere) {
            if (cachedHere.etag) {
              headers["If-None-Match"] = cachedHere.etag;
            }
            if (cachedHere.lastModified) {
              headers["If-Modified-Since"] = cachedHere.lastModified;
            }
          }
          const init: RequestInit = { headers };
          if (controller) {
            init.signal = controller.signal;
          }
          if (isWeb) {
            // Always ask the host whether the list changed (the browser sends the validators).
            init.cache = "no-cache";
          }

          try {
            const response = await Promise.race([fetchImpl(manifestUrl, init), deadline]);

            if (response.status === 304 && cachedHere) {
              return cachedHere.manifest;
            }
            if (!response.ok) {
              throw new Error(`Failed to fetch manifest: ${response.status}`);
            }

            const payload = await Promise.race([response.json(), deadline]);
            const manifest = parseManifest(payload, candidateBaseUrl);

            try {
              await cache.set({
                manifest,
                url: manifestUrl,
                etag: response.headers.get("etag") ?? undefined,
                lastModified: response.headers.get("last-modified") ?? undefined,
              });
            } catch {
              // Not saved this time (e.g. storage full): the new list is still the one to show.
            }

            return manifest;
          } catch (error) {
            lastError = timedOut ? new ManifestTimeoutError() : error;
          }
        }
      }
    } finally {
      clearTimeout(timer);
    }

    if (cached) {
      return cached.manifest;
    }
    if (lastError instanceof ManifestTimeoutError) {
      throw lastError;
    }
    throw new Error(isLocalBaseUrl(baseUrlCandidates[0]) ? `${LOAD_FAILED_MESSAGE}${LOCAL_DEV_HELP}` : LOAD_FAILED_MESSAGE);
  }

  return {
    cacheKey,
    getManifest,
  };
}
