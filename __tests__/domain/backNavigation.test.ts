import { goBackWithFallback } from "../../src/ui/navigation/backNavigation";
import { getCurrentRoutePath, recordRoutePath, resetRouteHistoryForTest } from "../../src/ui/navigation/routeHistory";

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
});
