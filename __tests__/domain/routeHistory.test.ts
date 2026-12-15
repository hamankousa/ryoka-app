import {
  buildRoutePath,
  consumePreviousRoutePath,
  getCurrentRoutePath,
  getPreviousRoutePath,
  parentRoutePath,
  recordRoutePath,
  resetRouteHistoryForTest,
} from "../../src/ui/navigation/routeHistory";

describe("routeHistory", () => {
  beforeEach(() => {
    resetRouteHistoryForTest();
  });

  it("builds route path with dynamic segment values", () => {
    expect(buildRoutePath("/song/[songId]", { songId: "m45" })).toBe("/song/m45");
  });

  it("builds route path with query string for extra params", () => {
    expect(buildRoutePath("/lyrics/[songId]", { songId: "m45", from: "search" })).toBe(
      "/lyrics/m45?from=search"
    );
  });

  it("records and returns previous route path", () => {
    recordRoutePath("/search");
    recordRoutePath("/song/m45");
    expect(getPreviousRoutePath()).toBe("/search");
  });

  it("consumes current route and returns previous route", () => {
    recordRoutePath("/search");
    recordRoutePath("/song/m45");
    recordRoutePath("/lyrics/m45");

    expect(consumePreviousRoutePath()).toBe("/song/m45");
    expect(getPreviousRoutePath()).toBe("/search");
  });

  it("does not repeat a path parameter as a query (pathname is already resolved by the router)", () => {
    expect(buildRoutePath("/song/m45", { songId: "m45" })).toBe("/song/m45");
    // stale params while the router switches screens must not create a fake extra entry
    expect(buildRoutePath("/song/t02", { songId: "m45" })).toBe("/song/t02");
    expect(buildRoutePath("/playlist/pl-1", { playlistId: "pl-1" })).toBe("/playlist/pl-1");
    expect(buildRoutePath("/list", { era: "s" })).toBe("/list?era=s");
  });

  it("keeps one entry per screen when only the query changes in between", () => {
    recordRoutePath("/list");
    recordRoutePath("/home?era=s");
    recordRoutePath("/home");
    expect(getCurrentRoutePath()).toBe("/home");
    expect(getPreviousRoutePath()).toBe("/list");
  });

  it("knows the parent screen for opening a page directly", () => {
    expect(parentRoutePath("/lyrics/m45")).toBe("/song/m45");
    expect(parentRoutePath("/score/t02")).toBe("/song/t02");
    expect(parentRoutePath("/song/m45")).toBe("/list");
    expect(parentRoutePath("/playlist/pl-1")).toBe("/playlists");
    expect(parentRoutePath("/playlists")).toBe("/library");
    expect(parentRoutePath("/legal")).toBe("/settings");
    expect(parentRoutePath("/settings")).toBe("/home");
    expect(parentRoutePath("/home")).toBeNull();
  });
});
