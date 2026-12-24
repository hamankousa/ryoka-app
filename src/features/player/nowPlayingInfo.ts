/** The song that plays: what the lock screen and the playback notification show, and its year. */
export type NowPlayingInfo = {
  title: string;
  artist?: string;
  /** When the song was written, if known: the chords worked out for it are chosen to suit it. */
  year?: number;
};
