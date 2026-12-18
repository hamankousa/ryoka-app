const MAX_ROUTE_HISTORY = 64;
/** How long a "戻る" waits for its screen to show before another "戻る" is accepted. */
const BACK_SETTLE_MS = 800;

const routeHistory: string[] = [];
/** Entries left by the browser's back button, newest last: the browser's forward button returns to them. */
const forwardHistory: string[] = [];
/**
 * Paths that only send the person on to another page (app/index.tsx, app/songs.tsx). They are
 * replaced by the page they lead to, so "戻る" never lands on them and bounces straight back.
 */
const REDIRECT_ONLY_PATHS = new Set(["/", "/songs"]);

let pendingBack: { target: string; until: number } | null = null;

type RouteParamValue = string | number | boolean | Array<string | number | boolean> | null | undefined;

const DYNAMIC_SEGMENT_PATTERN = /\[(?:\.\.\.)?([^\]]+)\]/g;
/** Params that are always part of the path (app/(tabs)/song/[songId] etc.), never a query. */
const PATH_PARAM_KEYS = new Set(["songId", "playlistId"]);

function normalizePath(path: string) {
  const trimmed = path.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function normalizeParamValue(value: RouteParamValue) {
  if (value === null || value === undefined) {
    return null;
  }
  if (Array.isArray(value)) {
    const normalized = value
      .map((item) => String(item).trim())
      .filter((item) => item.length > 0);
    return normalized.length > 0 ? normalized : null;
  }
  const normalized = String(value).trim();
  return normalized.length > 0 ? normalized : null;
}

export function buildRoutePath(pathname: string, params: Record<string, RouteParamValue> = {}) {
  const normalizedPath = normalizePath(pathname) ?? "/home";
  const usedParamKeys = new Set<string>();

  const resolvedPath = normalizedPath.replace(DYNAMIC_SEGMENT_PATTERN, (match, key: string) => {
    usedParamKeys.add(key);
    const value = normalizeParamValue(params[key]);
    if (value === null) {
      return match;
    }
    if (Array.isArray(value)) {
      return value.map((part) => encodeURIComponent(part)).join("/");
    }
    return encodeURIComponent(value);
  });

  const queryPairs: string[] = [];
  for (const key of Object.keys(params).sort()) {
    if (usedParamKeys.has(key) || PATH_PARAM_KEYS.has(key)) {
      continue;
    }
    const value = normalizeParamValue(params[key]);
    if (value === null) {
      continue;
    }
    if (Array.isArray(value)) {
      for (const part of value) {
        queryPairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(part)}`);
      }
      continue;
    }
    queryPairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  }

  if (queryPairs.length === 0) {
    return resolvedPath;
  }
  return `${resolvedPath}?${queryPairs.join("&")}`;
}

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The browser's address (path and query) in the same form as the recorded paths. */
export function routePathFromLocation(pathname: string, search: string) {
  const params: Record<string, string | string[]> = {};
  const query = search.startsWith("?") ? search.slice(1) : search;
  for (const pair of query.split("&")) {
    if (!pair) {
      continue;
    }
    const [rawKey, ...rest] = pair.split("=");
    const key = safeDecode(rawKey.replace(/\+/g, " "));
    const value = safeDecode(rest.join("=").replace(/\+/g, " "));
    const existing = params[key];
    params[key] = existing === undefined ? value : [...(Array.isArray(existing) ? existing : [existing]), value];
  }
  const trimmed = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return buildRoutePath(safeDecode(trimmed), params);
}

export function recordRoutePath(path: string, now: number = Date.now()) {
  const normalized = normalizePath(path);
  if (!normalized) {
    return;
  }
  settlePendingBack(normalized, now);

  const last = routeHistory[routeHistory.length - 1];
  if (last === normalized) {
    return;
  }
  // Same screen, only the query changed (or params arrived a moment after the path):
  // update the entry instead of adding one, so "戻る" never lands on the same screen.
  if (last && (stripQuery(last) === stripQuery(normalized) || REDIRECT_ONLY_PATHS.has(stripQuery(last)))) {
    routeHistory[routeHistory.length - 1] = normalized;
    // a redirect back to the page it was opened from (/list → /songs → /list) must not leave the
    // same page twice in a row: "戻る" would then lead to the page already on view and do nothing
    const before = routeHistory[routeHistory.length - 2];
    if (before !== undefined && stripQuery(before) === stripQuery(normalized)) {
      routeHistory.pop();
      routeHistory[routeHistory.length - 1] = normalized;
    }
    return;
  }

  routeHistory.push(normalized);
  // a new page drops the pages the browser's forward button could have returned to
  forwardHistory.length = 0;
  if (routeHistory.length > MAX_ROUTE_HISTORY) {
    routeHistory.splice(0, routeHistory.length - MAX_ROUTE_HISTORY);
  }
}

/**
 * The browser's own back / forward buttons (web): the page they show is already in our record,
 * so the record moves to it instead of growing. Otherwise the app's "戻る" would then lead
 * forward, to the page the person just left with the browser.
 */
export function recordBrowserHistoryMove(path: string) {
  const normalized = normalizePath(path);
  if (!normalized) {
    return;
  }
  const last = routeHistory[routeHistory.length - 1];
  if (last === normalized) {
    // our own "戻る" already moved the record there
    return;
  }
  const target = stripQuery(normalized);
  // browser back (one or more pages): the page is earlier in the record
  for (let index = routeHistory.length - 2; index >= 0; index -= 1) {
    if (stripQuery(routeHistory[index]) === target) {
      const left = routeHistory.splice(index + 1);
      forwardHistory.push(...left.reverse());
      routeHistory[index] = normalized;
      return;
    }
  }
  // browser forward: the page is one the browser's back button left
  const forward = forwardHistory[forwardHistory.length - 1];
  if (forward && stripQuery(forward) === target) {
    forwardHistory.pop();
    routeHistory.push(normalized);
    return;
  }
  // A page we know nothing about (e.g. from before a reload): which way it went is unknown,
  // so start the record over there; "戻る" then goes up to its parent screen, never forward.
  routeHistory.length = 0;
  forwardHistory.length = 0;
  routeHistory.push(normalized);
}

function stripQuery(path: string) {
  const index = path.indexOf("?");
  return index >= 0 ? path.slice(0, index) : path;
}

export function getCurrentRoutePath() {
  return routeHistory[routeHistory.length - 1] ?? null;
}

/** Where "戻る" leads when there is no history (the page was opened directly). */
export function parentRoutePath(path: string): string | null {
  const [pathname] = path.split("?");
  const parts = pathname.split("/").filter(Boolean);
  const [first, id] = parts;
  if ((first === "lyrics" || first === "score") && id) {
    return `/song/${id}`;
  }
  switch (first) {
    case "song":
      return "/list";
    case "playlist":
      return "/playlists";
    case "playlists":
      return "/library";
    case "legal":
      return "/settings";
    case "settings":
      return "/home";
    default:
      return null;
  }
}

/** Swap the current entry (used when "戻る" goes up to a parent instead of back). */
export function replaceCurrentRoutePath(path: string) {
  const normalized = normalizePath(path);
  if (!normalized) {
    return;
  }
  if (routeHistory.length === 0) {
    routeHistory.push(normalized);
    return;
  }
  routeHistory[routeHistory.length - 1] = normalized;
}

export function getPreviousRoutePath() {
  if (routeHistory.length < 2) {
    return null;
  }
  return routeHistory[routeHistory.length - 2] ?? null;
}

export function consumePreviousRoutePath() {
  if (routeHistory.length < 2) {
    return null;
  }
  routeHistory.pop();
  return routeHistory[routeHistory.length - 1] ?? null;
}

/** Notes that "戻る" is on its way to `target`, so a quick second press does not go back twice. */
export function markBackNavigationPending(target: string, now: number = Date.now()) {
  pendingBack = { target: stripQuery(normalizePath(target) ?? target), until: now + BACK_SETTLE_MS };
}

/** True while an earlier "戻る" has not reached its screen yet. */
export function isBackNavigationPending(now: number = Date.now()) {
  if (pendingBack && now > pendingBack.until) {
    pendingBack = null;
  }
  return pendingBack !== null;
}

function settlePendingBack(path: string, now: number) {
  if (pendingBack && (stripQuery(path) === pendingBack.target || now > pendingBack.until)) {
    pendingBack = null;
  }
}

export function resetRouteHistoryForTest() {
  routeHistory.length = 0;
  forwardHistory.length = 0;
  pendingBack = null;
}
