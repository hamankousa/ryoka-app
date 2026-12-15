import { pickSongOfTheDay } from "../../src/features/songs/dailyPick";

const songs = ["m40", "m41", "t2", "s21", "h1"].map((id) => ({ id }));

describe("pickSongOfTheDay", () => {
  it("is stable for the same day", () => {
    const day = new Date("2026-12-16T08:00:00+09:00");
    const later = new Date("2026-12-16T23:00:00+09:00");
    expect(pickSongOfTheDay(songs, day)).toBe(pickSongOfTheDay(songs, later));
  });

  it("changes across days and always returns a listed song", () => {
    const picks = new Set<string>();
    for (let d = 1; d <= 20; d += 1) {
      const pick = pickSongOfTheDay(songs, new Date(2026, 0, d, 12));
      expect(songs.map((s) => s.id)).toContain(pick?.id);
      picks.add(pick!.id);
    }
    expect(picks.size).toBeGreaterThan(2);
  });

  it("returns null for an empty list", () => {
    expect(pickSongOfTheDay([], new Date())).toBeNull();
  });
});
