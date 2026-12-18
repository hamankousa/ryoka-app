import { Playlist } from "../../src/domain/playlist";
import { PLAYLIST_MAX_SONGS, truncatePlaylistName } from "../../src/domain/playlist";
import {
  decodePlaylistFromYaml,
  encodePlaylistToYaml,
  resolveImportedPlaylistName,
  SHARE_TEXT_UNREADABLE_ERROR,
} from "../../src/features/playlists/playlistShareCodec";

function buildPlaylist(): Playlist {
  return {
    id: "pl-1",
    name: "通学",
    items: [
      { songId: "m45", addedAt: "2026-02-20T00:00:00Z" },
      { songId: "m46", addedAt: "2026-02-20T00:00:01Z" },
    ],
    createdAt: "2026-02-20T00:00:00Z",
    updatedAt: "2026-02-20T00:00:01Z",
  };
}

describe("playlistShareCodec", () => {
  it("encodes and decodes yaml", () => {
    const yamlText = encodePlaylistToYaml(buildPlaylist(), "2026-02-20T10:00:00Z");
    const parsed = decodePlaylistFromYaml(yamlText);

    expect(parsed.schema).toBe("ryoka-playlist/v1");
    expect(parsed.name).toBe("通学");
    expect(parsed.songIds).toEqual(["m45", "m46"]);
    expect(parsed.exportedAt).toBe("2026-02-20T10:00:00Z");
  });

  it("throws when schema is not supported", () => {
    const input = `schema: other\nname: test\nsongIds:\n  - m45\nexportedAt: 2026-02-20T00:00:00Z`;
    expect(() => decodePlaylistFromYaml(input)).toThrow("このアプリのプレイリストを共有した文字ではないようです。");
  });

  it("throws when required field is missing", () => {
    const input = `schema: ryoka-playlist/v1\nname: test\nexportedAt: 2026-02-20T00:00:00Z`;
    expect(() => decodePlaylistFromYaml(input)).toThrow("共有された文字に曲が1つも入っていません。");
  });

  it("explains broken text in Japanese instead of passing on the parser's English", () => {
    expect(() => decodePlaylistFromYaml("schema: [unclosed")).toThrow(SHARE_TEXT_UNREADABLE_ERROR);
    expect(() => decodePlaylistFromYaml("ただの文章")).toThrow(SHARE_TEXT_UNREADABLE_ERROR);
    const longName = `schema: ryoka-playlist/v1\nname: ${"あ".repeat(81)}\nsongIds:\n  - m45\nexportedAt: x`;
    expect(() => decodePlaylistFromYaml(longName)).toThrow("プレイリストの名前が正しくありません（1〜80文字）。");
  });

  it("refuses a share text with too many songs, or one far too long", () => {
    const ids = Array.from({ length: PLAYLIST_MAX_SONGS + 1 }, () => "  - m45").join("\n");
    const input = `schema: ryoka-playlist/v1\nname: 多い\nsongIds:\n${ids}\nexportedAt: x`;
    expect(() => decodePlaylistFromYaml(input)).toThrow(`（1つのプレイリストに${PLAYLIST_MAX_SONGS}曲まで）`);
    expect(() => decodePlaylistFromYaml("a".repeat(60_000))).toThrow("共有された文字が長すぎるため取り込めません。");
  });

  it("resolves duplicate imported names with suffix numbering", () => {
    const existingNames = ["通学", "通学 (2)", "練習"];
    expect(resolveImportedPlaylistName("通学", existingNames)).toBe("通学 (3)");
    expect(resolveImportedPlaylistName("新規", existingNames)).toBe("新規");
  });

  it("keeps a numbered name within 80 characters", () => {
    const name = "あ".repeat(78);
    const numbered = resolveImportedPlaylistName(name, [name]);
    expect(numbered).toBe(`${"あ".repeat(76)} (2)`);
    expect(numbered.length).toBe(80);

    const used = [name, `${"あ".repeat(76)} (2)`];
    expect(resolveImportedPlaylistName(name, used)).toBe(`${"あ".repeat(76)} (3)`);

    // an emoji at the cut is never split in half
    const emojiName = `${"あ".repeat(75)}😀😀`;
    const cut = resolveImportedPlaylistName(emojiName, [emojiName]);
    expect(cut.length).toBeLessThanOrEqual(80);
    expect(cut).toBe(`${"あ".repeat(75)} (2)`);
  });

  it("cuts a huge (damaged) stored name quickly, without splitting an emoji", () => {
    const started = Date.now();
    const cut = truncatePlaylistName("あ".repeat(200_000));
    expect(cut).toBe("あ".repeat(80));
    expect(Date.now() - started).toBeLessThan(500);

    expect(truncatePlaylistName(`${"あ".repeat(79)}😀`)).toBe("あ".repeat(79));
    expect(truncatePlaylistName("通学  ")).toBe("通学");
  });
});
