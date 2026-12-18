import { z } from "zod";

import { PLAYLIST_MAX_SONGS, PLAYLIST_NAME_MAX_LENGTH } from "./playlist";

export const PLAYLIST_SHARE_SCHEMA_V1 = "ryoka-playlist/v1" as const;

/** Longest share text accepted; a real one with the most songs is far shorter. */
export const PLAYLIST_SHARE_MAX_TEXT_LENGTH = 50_000;

const PlaylistShareV1Schema = z.object({
  schema: z.literal(PLAYLIST_SHARE_SCHEMA_V1),
  name: z
    .string()
    .min(1)
    .max(PLAYLIST_NAME_MAX_LENGTH)
    .transform((value) => value.trim())
    .refine((value) => value.length > 0, { message: "name must not be blank" }),
  songIds: z.array(z.string().trim().min(1)).min(1).max(PLAYLIST_MAX_SONGS),
  exportedAt: z.preprocess((value) => {
    if (value instanceof Date) {
      return value.toISOString();
    }
    return value;
  }, z.string().min(1)),
});

export type PlaylistShareV1 = z.infer<typeof PlaylistShareV1Schema>;

export function parsePlaylistShareV1(input: unknown): PlaylistShareV1 {
  return PlaylistShareV1Schema.parse(input);
}

export function safeParsePlaylistShareV1(input: unknown) {
  return PlaylistShareV1Schema.safeParse(input);
}
