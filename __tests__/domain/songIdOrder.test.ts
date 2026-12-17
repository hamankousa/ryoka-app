import { compareSongIds } from "../../src/domain/songIdOrder";

describe("compareSongIds", () => {
  it("orders song ids as localeCompare(…, 'ja') did", () => {
    const ids = ["t02", "m45", "h26", "a001", "m40", "r01b", "r01", "s10"];
    const expected = [...ids].sort((a, b) => a.localeCompare(b, "ja"));
    expect([...ids].sort(compareSongIds)).toEqual(expected);
  });
});
