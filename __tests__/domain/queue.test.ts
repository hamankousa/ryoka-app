import { upcomingQueue } from "../../src/domain/queue";

describe("upcomingQueue", () => {
  it("lists songs after the current one with their queue position", () => {
    expect(upcomingQueue(["a", "b", "c", "d"], 1)).toEqual([
      { item: "c", index: 2 },
      { item: "d", index: 3 },
    ]);
  });

  it("wraps to the start when repeating everything", () => {
    expect(upcomingQueue(["a", "b", "c"], 1, { wrap: true }).map((entry) => entry.item)).toEqual(["c", "a"]);
  });

  it("is empty with nothing playing and respects the limit", () => {
    expect(upcomingQueue(["a"], -1)).toEqual([]);
    expect(upcomingQueue(["a", "b", "c", "d"], 0, { limit: 2 })).toHaveLength(2);
  });
});
