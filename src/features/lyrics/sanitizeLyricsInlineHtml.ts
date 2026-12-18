import { escapeHtmlText, sanitizeHtmlWithAllowList } from "../../domain/htmlAllowList";

export { escapeHtmlText };

const LOADING_FALLBACK_HTML = "<p>歌詞を読み込み中...</p>";

/**
 * Elements a lyrics page may keep: exactly what the content site's lyrics pages use
 * (article/header/section/h1/h2/p/dl/dt/dd/div and ruby with rb/rt/rp), plus a few inert
 * ones. Every other element is dropped; its text stays unless it is code or a style.
 */
const ALLOWED_TAGS: ReadonlySet<string> = new Set([
  "article",
  "header",
  "section",
  "h1",
  "h2",
  "h3",
  "p",
  "div",
  "span",
  "br",
  "dl",
  "dt",
  "dd",
  "ruby",
  "rb",
  "rt",
  "rp",
  "em",
  "strong",
]);

/** Attributes a kept element may carry. None of them can run code, link or load anything. */
const ALLOWED_ATTRIBUTES: ReadonlySet<string> = new Set([
  "class",
  "lang",
  "data-role",
  "data-verse",
  "data-credit-role",
  "data-format-version",
]);

function readBodyHtml(source: string): string {
  const match = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(source);
  return match?.[1] ?? source;
}

export function sanitizeLyricsInlineHtml(rawHtml: string | null | undefined): string {
  const source = (rawHtml ?? "").trim();
  if (!source) {
    return LOADING_FALLBACK_HTML;
  }

  const bodyHtml = sanitizeHtmlWithAllowList(readBodyHtml(source), {
    tags: ALLOWED_TAGS,
    attributes: ALLOWED_ATTRIBUTES,
  }).trim();
  return bodyHtml || LOADING_FALLBACK_HTML;
}

/** Id of the page's reader style element; the reader updates it in place when settings change. */
export const LYRICS_READER_STYLE_ID = "ryoka-reader-style";

/**
 * A whole page for a WebView holding only the sanitized lyrics: none of the content site's own
 * styles or scripts, and nothing that loads from anywhere. `readerCss` (the app's own) is put in
 * from the start, so the page is styled even before any script could run.
 */
export function buildLyricsDocument(rawHtml: string | null | undefined, readerCss = ""): string {
  // CSS has no use for "<" outside strings; written as a CSS escape it can never end the element
  const style = readerCss ? `<style id="${LYRICS_READER_STYLE_ID}">${readerCss.replace(/</g, "\\3c ")}</style>` : "";
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${style}</head><body>${sanitizeLyricsInlineHtml(
    rawHtml
  )}</body></html>`;
}

type StyledLyricsOptions = {
  textColor?: string;
  subTextColor?: string;
  borderColor?: string;
  lineHeight?: number;
  fontSizePx?: number;
};

function clampLineHeight(lineHeight: number | undefined) {
  if (typeof lineHeight !== "number" || !Number.isFinite(lineHeight)) {
    return 1.42;
  }
  return Math.min(1.8, Math.max(1.2, lineHeight));
}

export function buildStyledLyricsHtml(
  rawHtml: string | null | undefined,
  options?: StyledLyricsOptions
): string {
  const bodyHtml = sanitizeLyricsInlineHtml(rawHtml);
  const textColor = options?.textColor ?? "#1E293B";
  const subTextColor = options?.subTextColor ?? "#64748B";
  const borderColor = options?.borderColor ?? "#E2E8F0";
  const lineHeight = clampLineHeight(options?.lineHeight);
  const fontSizePx = options?.fontSizePx ?? 14;

  const style = `
.lyrics-root { color: ${textColor}; font-size: ${fontSizePx}px; line-height: ${lineHeight}; }
.lyrics-root .song-header { margin: 0 0 10px; }
.lyrics-root .song-year { margin: 0 0 2px; color: ${subTextColor}; font-size: 0.88em; }
.lyrics-root .song-title { margin: 0 0 6px; line-height: 1.26; }
.lyrics-root .song-credits { margin: 0; }
.lyrics-root .song-note { margin: 4px 0 0; color: ${subTextColor}; font-size: 0.88em; }
.lyrics-root .verse { margin-top: 0.7em; padding-top: 0.4em; border-top: 1px solid ${borderColor}; }
.lyrics-root .verse:first-child { margin-top: 0; padding-top: 0; border-top: none; }
.lyrics-root .verse-label { margin: 0 0 0.18em; font-size: 0.82em; }
.lyrics-root p, .lyrics-root .lyric-line { margin: 0 0 0.16em; line-height: ${lineHeight}; }
.lyrics-root dl, .lyrics-root dt, .lyrics-root dd { margin: 0; }
`.trim();

  return `<style>${style}</style><article class="lyrics-root">${bodyHtml}</article>`;
}
