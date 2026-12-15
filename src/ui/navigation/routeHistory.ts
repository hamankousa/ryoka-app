const MAX_ROUTE_HISTORY = 64;

const routeHistory: string[] = [];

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

export function recordRoutePath(path: string) {
  const normalized = normalizePath(path);
  if (!normalized) {
    return;
  }

  const last = routeHistory[routeHistory.length - 1];
  if (last === normalized) {
    return;
  }
  // Same screen, only the query changed (or params arrived a moment after the path):
  // update the entry instead of adding one, so "戻る" never lands on the same screen.
  if (last && stripQuery(last) === stripQuery(normalized)) {
    routeHistory[routeHistory.length - 1] = normalized;
    return;
  }

  routeHistory.push(normalized);
  if (routeHistory.length > MAX_ROUTE_HISTORY) {
    routeHistory.splice(0, routeHistory.length - MAX_ROUTE_HISTORY);
  }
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

export function resetRouteHistoryForTest() {
  routeHistory.length = 0;
}
