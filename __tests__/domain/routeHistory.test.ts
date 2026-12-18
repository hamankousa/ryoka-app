import {
  buildRoutePath,
  consumePreviousRoutePath,
  getCurrentRoutePath,
  getPreviousRoutePath,
  parentRoutePath,
  recordBrowserHistoryMove,
  recordRoutePath,
  resetRouteHistoryForTest,
  routePathFromLocation,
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

  describe("browser back and forward buttons (web)", () => {
    it("moves the record back with the browser, so the app's 戻る then goes further back, not forward", () => {
      recordRoutePath("/list");
      recordRoutePath("/song/m45");
      recordRoutePath("/lyrics/m45");

      // browser back: the browser shows /song/m45 again
      recordBrowserHistoryMove("/song/m45");
      recordRoutePath("/song/m45"); // the router then reports the same screen

      expect(getCurrentRoutePath()).toBe("/song/m45");
      expect(consumePreviousRoutePath()).toBe("/list");
    });

    it("follows several browser back steps at once", () => {
      recordRoutePath("/home");
      recordRoutePath("/list?era=s");
      recordRoutePath("/song/m45");
      recordRoutePath("/lyrics/m45");

      recordBrowserHistoryMove("/list?era=s");

      expect(getCurrentRoutePath()).toBe("/list?era=s");
      expect(getPreviousRoutePath()).toBe("/home");
    });

    it("follows the browser's forward button back to a page it left", () => {
      recordRoutePath("/list");
      recordRoutePath("/song/m45");
      recordRoutePath("/lyrics/m45");
      recordBrowserHistoryMove("/song/m45");
      recordBrowserHistoryMove("/list");

      recordBrowserHistoryMove("/song/m45");
      recordBrowserHistoryMove("/lyrics/m45");

      expect(getCurrentRoutePath()).toBe("/lyrics/m45");
      expect(consumePreviousRoutePath()).toBe("/song/m45");
      expect(consumePreviousRoutePath()).toBe("/list");
    });

    it("starts over on a page it knows nothing about, so 戻る goes up instead of forward", () => {
      // after a reload only the current page is known; the browser then goes back to an older one
      recordRoutePath("/song/m45");
      recordBrowserHistoryMove("/lyrics/t02");

      expect(getCurrentRoutePath()).toBe("/lyrics/t02");
      expect(getPreviousRoutePath()).toBeNull();
    });

    it("does nothing when the app's own 戻る already moved the record", () => {
      recordRoutePath("/list");
      recordRoutePath("/song/m45");
      consumePreviousRoutePath();

      recordBrowserHistoryMove("/list");

      expect(getCurrentRoutePath()).toBe("/list");
      expect(getPreviousRoutePath()).toBeNull();
    });

    it("forgets the forward pages once a new page is opened", () => {
      recordRoutePath("/list");
      recordRoutePath("/song/m45");
      recordBrowserHistoryMove("/list");
      recordRoutePath("/song/t02");

      recordBrowserHistoryMove("/song/m45");

      // not a forward step any more: unknown, so the record starts over there
      expect(getPreviousRoutePath()).toBeNull();
    });

    it("reads the browser address in the same form as the record", () => {
      expect(routePathFromLocation("/song/m45/", "")).toBe("/song/m45");
      expect(routePathFromLocation("/list", "?era=s&q=%E9%83%BD")).toBe("/list?era=s&q=%E9%83%BD");
      expect(routePathFromLocation("/list", "?q=a&era=s")).toBe("/list?era=s&q=a");
      expect(routePathFromLocation("/", "")).toBe("/");
      expect(routePathFromLocation("/bad%", "?x=%")).toBe("/bad%?x=%25");
    });
  });

  it("replaces a page that only redirects, so 戻る never bounces back through it", () => {
    recordRoutePath("/");
    recordRoutePath("/home");
    expect(getPreviousRoutePath()).toBeNull();

    recordRoutePath("/songs");
    recordRoutePath("/list");
    expect(getCurrentRoutePath()).toBe("/list");
    expect(getPreviousRoutePath()).toBe("/home");
  });

  it("does not keep the same page twice when a redirect leads back to where it was opened", () => {
    recordRoutePath("/home");
    recordRoutePath("/list");
    recordRoutePath("/songs");
    recordRoutePath("/list");
    expect(getCurrentRoutePath()).toBe("/list");
    // 戻る goes to the page before the list, not to the list already on view
    expect(getPreviousRoutePath()).toBe("/home");
  });
});
