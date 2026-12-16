import { SongManifestItem } from "../../domain/manifest";
import { parseLyricsVerses, SlideVerse } from "../../domain/lyricsSlides";
import { loadSongs, ManifestRepositoryPort } from "../songs/loadSongs";

export type SlideSong = {
  song: SongManifestItem;
  verses: SlideVerse[];
};

type FetchText = (url: string) => Promise<string>;

const defaultFetchText: FetchText = async (url) => {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.text();
};

/** "m45,m40" → ["m45", "m40"] (empty items dropped). */
export function parseSlideSongIds(value: string | string[] | undefined): string[] {
  const raw = Array.isArray(value) ? value.join(",") : (value ?? "");
  return raw
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id.length > 0);
}

/**
 * The songs to show as slides, in the given order, each with its lyrics split into verses.
 * Unknown ids are skipped; a song whose lyrics fail to load keeps its title slide only.
 */
export async function loadSlideSongs(
  repo: ManifestRepositoryPort,
  songIds: string[],
  fetchText: FetchText = defaultFetchText,
): Promise<SlideSong[]> {
  const { songs } = await loadSongs(repo);
  const byId = new Map(songs.map((song) => [song.id, song] as const));
  const picked = songIds.map((id) => byId.get(id)).filter((song): song is SongManifestItem => Boolean(song));
  return Promise.all(
    picked.map(async (song) => {
      try {
        return { song, verses: parseLyricsVerses(await fetchText(song.lyrics.htmlUrl)) };
      } catch {
        return { song, verses: [] };
      }
    }),
  );
}
