import { noteLeaning, songYear } from "../../src/domain/songPeriod";

describe("songYear", () => {
  it("reads the year from the id", () => {
    expect(["m40", "m45", "t05", "s06b", "s64", "h01", "h24", "r02"].map(songYear)).toEqual([
      1907, 1912, 1916, 1931, 1989, 1989, 2012, 2020,
    ]);
  });
  it("knows no year for the songs without one", () => {
    expect(["a000", "x12", "", "s00", "m", "s123"].map(songYear)).toEqual([null, null, null, null, null, null]);
  });
});

describe("noteLeaning", () => {
  it("tells the periods that leave a note out from those that use it", () => {
    // fa in major: rare in 1907-1912, common after the war
    expect(noteLeaning(1910, false, 5, 4.2)).toBeLessThan(-0.2);
    expect(noteLeaning(1955, false, 5, 4.2)).toBeGreaterThan(0.1);
    // the seventh note in minor: hardly there in 1916, used in the 2010s
    expect(noteLeaning(1916, true, 10, 3)).toBeLessThan(-0.2);
    expect(noteLeaning(2015, true, 10, 3)).toBeGreaterThan(0.2);
  });
  it("lets the song itself count as much as its period", () => {
    expect(noteLeaning(1998, false, 5, 0)).toBeLessThan(noteLeaning(1998, false, 5, 8));
    expect(noteLeaning(1998, false, 5, 0)).toBeLessThan(-0.5);
  });
  it("says nothing about the notes every period uses", () => {
    expect(noteLeaning(1910, false, 7, 0)).toBe(0);
  });
});
