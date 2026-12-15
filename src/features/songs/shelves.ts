import { SongManifestItem } from "../../domain/manifest";
import { ERA_ORDER, EraKey, getEraKey, getEraLabel } from "./yearFilters";

export type EraShelf = { era: EraKey; title: string; songs: SongManifestItem[] };

/** Songs grouped into one horizontal shelf per era, in era order; empty eras are left out. */
export function buildEraShelves(songs: SongManifestItem[]): EraShelf[] {
  return ERA_ORDER.map((era) => ({
    era,
    title: era === "a" ? "その他の歌" : era === "other" ? getEraLabel(era) : `${getEraLabel(era)}の寮歌`,
    songs: songs.filter((song) => getEraKey(song.id) === era),
  })).filter((shelf) => shelf.songs.length > 0);
}

/** Resolve stored ids (newest first) to songs, skipping ids no longer in the song list. */
export function resolveSongIds(ids: string[], songs: SongManifestItem[]) {
  const byId = new Map(songs.map((song) => [song.id, song]));
  return ids.map((id) => byId.get(id)).filter((song): song is SongManifestItem => Boolean(song));
}

/** Second line under a song card: its year, or (when the year line just repeats the title) its first credit. */
export function songCardSubtitle(song: SongManifestItem) {
  if (song.yearLabel && song.yearLabel !== song.title) {
    return song.yearLabel;
  }
  return song.credits?.[0] ?? getEraLabel(getEraKey(song.id));
}
