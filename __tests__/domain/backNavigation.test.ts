import { goBackWithFallback } from "../../src/ui/navigation/backNavigation";
import {
  getCurrentRoutePath,
  isBackNavigationPending,
  recordRoutePath,
  resetRouteHistoryForTest,
} from "../../src/ui/navigation/routeHistory";

describe("goBackWithFallback", () => {
  beforeEach(() => {
    resetRouteHistoryForTest();
  });

  it("navigates to the screen the user came from", () => {
    const navigate = jest.fn();
    recordRoutePath("/search");
    recordRoutePath("/song/m45");

    goBackWithFallback({ navigate });

    expect(navigate).toHaveBeenCalledWith("/search");
    expect(getCurrentRoutePath()).toBe("/search");
  });

  it("walks back one screen per press", () => {
    const navigate = jest.fn();
    recordRoutePath("/list");
    recordRoutePath("/song/m45");
    recordRoutePath("/lyrics/m45");

    goBackWithFallback({ navigate });
    recordRoutePath("/song/m45"); // the router reports the screen we went to
    goBackWithFallback({ navigate });

    expect(navigate.mock.calls.map((call) => call[0])).toEqual(["/song/m45", "/list"]);
  });

  it("goes to the parent screen when the page was opened directly", () => {
    const navigate = jest.fn();
    recordRoutePath("/lyrics/m45");

    goBackWithFallback({ navigate });

    expect(navigate).toHaveBeenCalledWith("/song/m45");

    recordRoutePath("/song/m45"); // the router reports the screen we went to
    goBackWithFallback({ navigate });
    expect(navigate).toHaveBeenLastCalledWith("/list");
  });

  it("falls back to /home when nothing else is known", () => {
    const navigate = jest.fn();

    goBackWithFallback({ navigate });

    expect(navigate).toHaveBeenCalledWith("/home");
  });

  it("goes back only one screen when 戻る is pressed twice quickly", () => {
    const navigate = jest.fn();
    recordRoutePath("/home", 0);
    recordRoutePath("/list", 0);
    recordRoutePath("/song/m45", 0);

    goBackWithFallback({ navigate }, { now: 1000 });
    // the second press arrives before /list has been shown
    goBackWithFallback({ navigate }, { now: 1100 });

    expect(navigate.mock.calls.map((call) => call[0])).toEqual(["/list"]);
    expect(getCurrentRoutePath()).toBe("/list");
    expect(isBackNavigationPending(1100)).toBe(true);
  });

  it("accepts the next 戻る as soon as the screen it went to is shown", () => {
    const navigate = jest.fn();
    recordRoutePath("/home", 0);
    recordRoutePath("/list", 0);
    recordRoutePath("/song/m45", 0);

    goBackWithFallback({ navigate }, { now: 1000 });
    recordRoutePath("/list", 1050);
    goBackWithFallback({ navigate }, { now: 1060 });

    expect(navigate.mock.calls.map((call) => call[0])).toEqual(["/list", "/home"]);
  });

  it("does not stay stuck when the screen never reports back", () => {
    const navigate = jest.fn();
    recordRoutePath("/home", 0);
    recordRoutePath("/list", 0);
    recordRoutePath("/song/m45", 0);

    goBackWithFallback({ navigate }, { now: 1000 });
    expect(isBackNavigationPending(1500)).toBe(true);
    goBackWithFallback({ navigate }, { now: 5000 });

    expect(navigate.mock.calls.map((call) => call[0])).toEqual(["/list", "/home"]);
  });
});
