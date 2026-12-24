import { z } from "zod";

/**
 * The song list (manifest) published by ryoka-content.
 *
 * The app reads manifest.v2.json, which lists only files that exist, each with its size and
 * SHA-256: a song without a vocal recording, a piano (MIDI) part or a score simply leaves that
 * entry out. The older manifest.json (every URL always present, no sizes) parses here too.
 *
 * Every song is checked on its own: one broken song is left out instead of losing the list.
 * URLs must stay on the host the list came from (relative, or absolute on the same origin);
 * an entry pointing elsewhere is left out, and a song without usable lyrics is left out.
 */

const SONG_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const UrlField = z.string().min(1);
const SizeField = z.number().int().positive();
const Sha256Field = z
  .string()
  .regex(/^[0-9a-fA-F]{64}$/)
  .transform((value) => value.toLowerCase());

const AlternateSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  mp3Url: UrlField,
  sizeBytes: SizeField.optional(),
  sha256: Sha256Field.optional(),
});

const AudioSchema = z.object({
  vocalMp3Url: UrlField.optional(),
  vocalSizeBytes: SizeField.optional(),
  vocalSha256: Sha256Field.optional(),
  pianoMp3Url: UrlField.optional(),
  pianoSizeBytes: SizeField.optional(),
  pianoSha256: Sha256Field.optional(),
  vocalAlternates: z.array(AlternateSchema).optional(),
  /** The melody a program wrote down from the vocal recording (a MIDI file; uncertain). */
  // A broken value in one of the melody's own fields only loses the melody (or that number),
  // never the song: it is an extra, and the vocal and the piano part must stay readable.
  transcribedMidiUrl: UrlField.optional().catch(undefined),
  transcribedSizeBytes: SizeField.optional().catch(undefined),
  transcribedSha256: Sha256Field.optional().catch(undefined),
  /** A word this app does not know is read as "not said" (the song is kept). */
  transcribedConfidence: z.enum(["high", "medium", "low"]).optional().catch(undefined),
  /** A source this app does not know is read as "not said" (the song is kept). */
  defaultSource: z.enum(["vocal", "piano"]).optional().catch(undefined),
  /** Oldest format: one recording used for both sources. */
  mp3Url: UrlField.optional(),
  /** Older formats: size and hash of the whole audio, read as the vocal file's. */
  sizeBytes: SizeField.optional(),
  sha256: Sha256Field.optional(),
});

const LyricsSchema = z.object({
  htmlUrl: UrlField,
  sizeBytes: SizeField.optional(),
  sha256: Sha256Field.optional(),
});

const ScoreSchema = z.object({
  pdfUrl: UrlField.optional(),
  sizeBytes: SizeField.optional(),
  sha256: Sha256Field.optional(),
  imageUrls: z.array(UrlField).optional(),
  imageSizeBytes: z.array(SizeField).optional(),
  imageSha256: z.array(Sha256Field).optional(),
});

const ManifestSongSchema = z.object({
  id: z.string().regex(SONG_ID_PATTERN),
  title: z.string().min(1),
  // Only for the search: a broken value loses the readings, never the song.
  titleRuby: z.string().max(300).optional().catch(undefined),
  searchKana: z.array(z.string().max(100)).max(50).optional().catch(undefined),
  yearLabel: z.string().optional(),
  credits: z.array(z.string()).optional(),
  updatedAt: z.string().min(1),
  audio: AudioSchema.optional(),
  lyrics: LyricsSchema,
  score: ScoreSchema.optional(),
  tags: z.array(z.string()).optional(),
  description: z.string().optional(),
  order: z.number().int().optional(),
});

const ManifestEnvelopeSchema = z.object({
  version: z.string().min(1),
  songs: z.array(z.unknown()),
});

export type AudioAsset = {
  /** Missing when the song has no vocal recording. */
  vocalMp3Url?: string;
  vocalSizeBytes?: number;
  vocalSha256?: string;
  /** Missing when the song has no piano (MIDI) part. */
  pianoMp3Url?: string;
  pianoSizeBytes?: number;
  pianoSha256?: string;
  vocalAlternates?: Array<{
    id: string;
    label: string;
    mp3Url: string;
    sizeBytes?: number;
    sha256?: string;
  }>;
  /**
   * The melody a program wrote down from the vocal recording, as a MIDI file. It follows what
   * was sung, not the score, and has mistakes. Missing for most songs without a vocal recording
   * and for recordings too rough to follow.
   */
  transcribedMidiUrl?: string;
  transcribedSizeBytes?: number;
  transcribedSha256?: string;
  /** How much of the singing the program could follow. */
  transcribedConfidence?: TranscribedConfidence;
  /** Always one the song has, when it has any. Never the transcribed melody. */
  defaultSource: "vocal" | "piano";
};

export type TranscribedConfidence = "high" | "medium" | "low";

export type SongManifestItem = {
  id: string;
  title: string;
  /** The title with the reading of each word, for the search: "都[みやこ]ぞ弥生[やよい]". */
  titleRuby?: string;
  /** Other words the song can be found by, in hiragana (year, family names). Never shown. */
  searchKana?: string[];
  yearLabel?: string;
  credits?: string[];
  updatedAt: string;
  audio: AudioAsset;
  lyrics: {
    htmlUrl: string;
    sizeBytes?: number;
    sha256?: string;
  };
  score: {
    /** Missing when the song has no score. */
    pdfUrl?: string;
    sizeBytes?: number;
    sha256?: string;
    /** The score as page images (made from the PDF), used by the Now Playing screen. */
    imageUrls?: string[];
    /** Size and hash of each page image, in the order of imageUrls. */
    imageSizeBytes?: number[];
    imageSha256?: string[];
  };
  tags?: string[];
  description?: string;
  order?: number;
};

export type Manifest = {
  version: string;
  songs: SongManifestItem[];
};

export class ManifestFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ManifestFormatError";
  }
}

const ORIGIN_PATTERN = /^(https?):\/\/([^/?#\\@\s]+)/i;

function splitBaseUrl(baseUrl: string) {
  const match = baseUrl.trim().match(ORIGIN_PATTERN);
  if (!match) {
    return null;
  }
  const origin = `${match[1].toLowerCase()}://${match[2].toLowerCase()}`;
  const rest = baseUrl.trim().slice(match[0].length).split(/[?#]/)[0];
  const path = rest.startsWith("/") ? rest : `/${rest}`;
  const directory = path.slice(0, path.lastIndexOf("/") + 1);
  return { origin, directory };
}

/** Resolves "." and ".." in a path that starts with "/", never going above the root. */
function normalizePath(path: string) {
  const segments: string[] = [];
  const parts = path.split("/").slice(1);
  parts.forEach((part, index) => {
    const isLast = index === parts.length - 1;
    if (part === "." || part === "..") {
      if (part === "..") {
        segments.pop();
      }
      if (isLast) {
        segments.push("");
      }
      return;
    }
    segments.push(part);
  });
  return `/${segments.join("/")}`;
}

/**
 * The absolute URL of a file of the list, or null when it would leave the list's host.
 * Accepted: a path relative to the list, a path from the host root, or an absolute URL with the
 * same scheme and host as the list. Anything else (javascript:, data:, file:, intent:, another
 * host, http on an https list, "//host") is refused.
 *
 * Done by hand on purpose: React Native's URL class does not resolve paths like a browser, and
 * this check has to give the same answer on every platform.
 */
export function resolveContentUrl(baseUrl: string, pathOrUrl: string): string | null {
  const base = splitBaseUrl(baseUrl);
  const raw = pathOrUrl.trim();
  if (!base || raw.length === 0 || /[\s\\\u0000-\u001f\u007f]/.test(raw)) {
    return null;
  }

  let rest: string;
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    const match = raw.match(ORIGIN_PATTERN);
    if (!match || `${match[1].toLowerCase()}://${match[2].toLowerCase()}` !== base.origin) {
      return null;
    }
    rest = raw.slice(match[0].length) || "/";
    if (!/^[/?#]/.test(rest)) {
      return null;
    }
  } else if (raw.startsWith("//")) {
    return null;
  } else if (raw.startsWith("/")) {
    rest = raw;
  } else {
    rest = `${base.directory}${raw}`;
  }

  const suffixIndex = rest.search(/[?#]/);
  const path = suffixIndex < 0 ? rest : rest.slice(0, suffixIndex);
  const suffix = suffixIndex < 0 ? "" : rest.slice(suffixIndex);
  return `${base.origin}${normalizePath(path.startsWith("/") ? path : `/${path}`)}${suffix}`;
}

function compact<T extends object>(record: T): T {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result as T;
}

/** ".mid" or ".midi", before any query or fragment (the same test the player uses). */
function endsLikeMidi(url: string) {
  const clean = url.split("?")[0].split("#")[0].toLowerCase();
  return clean.endsWith(".mid") || clean.endsWith(".midi");
}

function normalizeAudio(audio: z.infer<typeof AudioSchema> | undefined, baseUrl: string): AudioAsset {
  const source = audio ?? {};
  const resolve = (url: string | undefined) => (url === undefined ? null : resolveContentUrl(baseUrl, url));

  let vocalUrl = resolve(source.vocalMp3Url);
  let pianoUrl = resolve(source.pianoMp3Url);
  const vocalSizeBytes = source.vocalSizeBytes ?? source.sizeBytes;
  const vocalSha256 = source.vocalSha256 ?? source.sha256;
  let pianoSizeBytes = source.pianoSizeBytes;
  let pianoSha256 = source.pianoSha256;

  // Oldest format: one recording for both buttons.
  if (source.vocalMp3Url === undefined && source.pianoMp3Url === undefined && source.mp3Url !== undefined) {
    vocalUrl = resolve(source.mp3Url);
    pianoUrl = vocalUrl;
    pianoSizeBytes = source.sizeBytes;
    pianoSha256 = source.sha256;
  }

  const vocalAlternates = (source.vocalAlternates ?? []).flatMap((alternate) => {
    const mp3Url = resolveContentUrl(baseUrl, alternate.mp3Url);
    return mp3Url ? [compact({ ...alternate, mp3Url })] : [];
  });

  // Only as a MIDI file: the player picks its engine by the file's ending, so anything else
  // would be handed to the recording player and fail there.
  const transcribedResolved = resolve(source.transcribedMidiUrl);
  const transcribedUrl = transcribedResolved && endsLikeMidi(transcribedResolved) ? transcribedResolved : null;

  const available = { vocal: Boolean(vocalUrl), piano: Boolean(pianoUrl) };
  const wanted = source.defaultSource ?? "vocal";
  const defaultSource = available[wanted] ? wanted : available.vocal ? "vocal" : available.piano ? "piano" : wanted;

  return compact<AudioAsset>({
    vocalMp3Url: vocalUrl ?? undefined,
    vocalSizeBytes: vocalUrl ? vocalSizeBytes : undefined,
    vocalSha256: vocalUrl ? vocalSha256 : undefined,
    pianoMp3Url: pianoUrl ?? undefined,
    pianoSizeBytes: pianoUrl ? pianoSizeBytes : undefined,
    pianoSha256: pianoUrl ? pianoSha256 : undefined,
    vocalAlternates: vocalAlternates.length > 0 ? vocalAlternates : undefined,
    transcribedMidiUrl: transcribedUrl ?? undefined,
    transcribedSizeBytes: transcribedUrl ? source.transcribedSizeBytes : undefined,
    transcribedSha256: transcribedUrl ? source.transcribedSha256 : undefined,
    transcribedConfidence: transcribedUrl ? source.transcribedConfidence : undefined,
    defaultSource,
  });
}

function normalizeScore(score: z.infer<typeof ScoreSchema> | undefined, baseUrl: string): SongManifestItem["score"] {
  const source = score ?? {};
  const pdfUrl = source.pdfUrl === undefined ? null : resolveContentUrl(baseUrl, source.pdfUrl);

  // The pages only make sense together: one bad page drops the images, not just that page.
  const resolvedImages = (source.imageUrls ?? []).map((url) => resolveContentUrl(baseUrl, url));
  const imageUrls =
    resolvedImages.length > 0 && resolvedImages.every((url): url is string => url !== null)
      ? resolvedImages
      : undefined;
  const matchesImages = (list: unknown[] | undefined) =>
    imageUrls !== undefined && list !== undefined && list.length === imageUrls.length;

  return compact<SongManifestItem["score"]>({
    pdfUrl: pdfUrl ?? undefined,
    sizeBytes: pdfUrl ? source.sizeBytes : undefined,
    sha256: pdfUrl ? source.sha256 : undefined,
    imageUrls,
    imageSizeBytes: matchesImages(source.imageSizeBytes) ? source.imageSizeBytes : undefined,
    imageSha256: matchesImages(source.imageSha256) ? source.imageSha256 : undefined,
  });
}

/** One song of the list, or null when it cannot be used. */
export function parseManifestSong(input: unknown, baseUrl: string): SongManifestItem | null {
  const parsed = ManifestSongSchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }
  const song = parsed.data;
  const htmlUrl = resolveContentUrl(baseUrl, song.lyrics.htmlUrl);
  if (!htmlUrl) {
    return null;
  }

  return compact<SongManifestItem>({
    id: song.id,
    title: song.title,
    titleRuby: song.titleRuby,
    searchKana: song.searchKana,
    yearLabel: song.yearLabel,
    credits: song.credits,
    updatedAt: song.updatedAt,
    audio: normalizeAudio(song.audio, baseUrl),
    lyrics: compact({ htmlUrl, sizeBytes: song.lyrics.sizeBytes, sha256: song.lyrics.sha256 }),
    score: normalizeScore(song.score, baseUrl),
    tags: song.tags,
    description: song.description,
    order: song.order,
  });
}

/**
 * Reads a song list. Songs that cannot be used are left out (and repeated ids after the first);
 * the list as a whole fails only when it is not a list at all, or when it has songs and none of
 * them can be used (most likely a format this app does not know yet).
 */
export function parseManifest(input: unknown, baseUrl: string): Manifest {
  const envelope = ManifestEnvelopeSchema.safeParse(input);
  if (!envelope.success) {
    throw new ManifestFormatError("曲の一覧の形式が正しくありません。");
  }

  const seen = new Set<string>();
  const songs: SongManifestItem[] = [];
  for (const raw of envelope.data.songs) {
    const song = parseManifestSong(raw, baseUrl);
    if (!song || seen.has(song.id)) {
      continue;
    }
    seen.add(song.id);
    songs.push(song);
  }

  if (envelope.data.songs.length > 0 && songs.length === 0) {
    throw new ManifestFormatError("曲の一覧に、使える曲がありません。");
  }

  return { version: envelope.data.version, songs };
}

/**
 * What a song can be played from: the vocal recording, the piano part (the score as a MIDI
 * file), or the melody a program wrote down from the vocal recording (a MIDI file; uncertain).
 */
export type AudioSourceKind = "vocal" | "piano" | "transcribed";

export const AUDIO_SOURCE_KINDS = ["vocal", "piano", "transcribed"] as const;

/** The file of this source, or undefined when the song has none. */
export function getAudioSourceUrl(song: SongManifestItem, source: AudioSourceKind): string | undefined {
  switch (source) {
    case "vocal":
      return song.audio.vocalMp3Url;
    case "piano":
      return song.audio.pianoMp3Url;
    case "transcribed":
      return song.audio.transcribedMidiUrl;
  }
}

/** Whether the song has a recording for this source. */
export function hasAudioSource(song: SongManifestItem, source: AudioSourceKind) {
  return Boolean(getAudioSourceUrl(song, source));
}

/** The sources the song can play, vocal first. Empty when it has no recording at all. */
export function getAvailableAudioSources(song: SongManifestItem): AudioSourceKind[] {
  return AUDIO_SOURCE_KINDS.filter((source) => hasAudioSource(song, source));
}

/** Whether the song has a score to show (the PDF, or its page images). */
export function hasScore(song: SongManifestItem) {
  return Boolean(song.score.pdfUrl) || (song.score.imageUrls?.length ?? 0) > 0;
}
