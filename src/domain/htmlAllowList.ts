/**
 * An allow-list HTML sanitizer for markup from the content site (lyrics), with no dependencies.
 * A browser never sees anything that was not explicitly allowed.
 */

const VOID_TAGS = new Set(["br"]);

/** Elements dropped together with everything inside them (code, styles, embedded documents). */
const DROP_WITH_CONTENT = new Set([
  "script",
  "style",
  "title",
  "template",
  "noscript",
  "textarea",
  "xmp",
  "iframe",
  "noembed",
  "noframes",
  "object",
  "svg",
  "math",
  "select",
  "plaintext",
]);

// Sticky expressions read at a position without copying the rest of the page.
const TAG_NAME_AT = /[A-Za-z][^\s/>]*/y;
const ATTRIBUTE_NAME_AT = /[^\s"'>/=][^\s"'>/=]*/y;
const UNQUOTED_VALUE_AT = /[^\s>]*/y;
const SPACE = /\s/;

function matchAt(pattern: RegExp, source: string, at: number): string | null {
  pattern.lastIndex = at;
  return pattern.exec(source)?.[0] ?? null;
}

/** Escapes plain text for HTML. */
export function escapeHtmlText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeTextKeepingEntities(text: string): string {
  // "&" is left alone so the page's own character references (&amp; &nbsp; ...) still read right;
  // a reference only ever produces text here, never markup.
  return text.replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttributeValue(value: string): string {
  return value
    .replace(/&(?![A-Za-z0-9#]+;)/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

type ParsedTag = { name: string; closing: boolean; attributes: Array<[string, string]>; end: number };

/**
 * Reads the tag starting at `start` (which holds "<") the way a browser would: the name runs to
 * whitespace, "/" or ">" (so "<scr<script>" is one unknown tag), and quoted values may hold ">".
 * Returns null when the input ends inside the tag; a browser drops such a tag as well.
 */
function readTag(source: string, start: number): ParsedTag | null {
  let i = start + 1;
  const closing = source[i] === "/";
  if (closing) {
    i += 1;
  }
  const rawName = matchAt(TAG_NAME_AT, source, i);
  if (!rawName) {
    return null;
  }
  const name = rawName.toLowerCase();
  i += rawName.length;

  const attributes: Array<[string, string]> = [];
  while (i < source.length) {
    const char = source[i];
    if (char === ">") {
      return { name, closing, attributes, end: i + 1 };
    }
    if (SPACE.test(char) || char === "/") {
      i += 1;
      continue;
    }
    // A stray quote or "=" here still starts a (meaningless) attribute name, as in a browser.
    const attrName = matchAt(ATTRIBUTE_NAME_AT, source, i) ?? char;
    i += attrName.length;
    while (i < source.length && SPACE.test(source[i])) {
      i += 1;
    }
    let value = "";
    if (source[i] === "=") {
      i += 1;
      while (i < source.length && SPACE.test(source[i])) {
        i += 1;
      }
      const quote = source[i];
      if (quote === '"' || quote === "'") {
        const close = source.indexOf(quote, i + 1);
        if (close === -1) {
          return null;
        }
        value = source.slice(i + 1, close);
        i = close + 1;
      } else {
        value = matchAt(UNQUOTED_VALUE_AT, source, i) ?? "";
        i += value.length;
      }
    }
    attributes.push([attrName.toLowerCase(), value]);
  }
  return null;
}

/** Index just past the end tag closing a dropped element, or the end of the input. */
function skipPastEndTag(source: string, from: number, name: string): number {
  const endTag = new RegExp(`</${name}[\\s/>]`, "ig");
  endTag.lastIndex = from;
  const found = endTag.exec(source);
  if (!found) {
    return source.length;
  }
  const close = source.indexOf(">", found.index);
  return close === -1 ? source.length : close + 1;
}

export type HtmlAllowList = {
  /** Elements kept (lower case). Others are dropped, their text kept (unless in DROP_WITH_CONTENT). */
  tags: ReadonlySet<string>;
  /** Attributes kept on those elements (lower case); none of them may run code, link or load. */
  attributes: ReadonlySet<string>;
};

/**
 * Rebuilds HTML from an allow-list: only the listed elements and attributes survive, text is
 * re-escaped, and the output is written afresh from what was read (never by cutting pieces out
 * of the input), so removed parts cannot join up into new markup. Elements are closed only when
 * open and all are closed at the end, so the result cannot close the element it is put in.
 */
export function sanitizeHtmlWithAllowList(source: string, allow: HtmlAllowList): string {
  const out: string[] = [];
  const open: string[] = [];
  let i = 0;
  let textStart = 0;

  const flushText = (end: number) => {
    if (end > textStart) {
      out.push(escapeTextKeepingEntities(source.slice(textStart, end)));
    }
  };

  while (i < source.length) {
    const lt = source.indexOf("<", i);
    if (lt === -1) {
      break;
    }
    const next = source[lt + 1] ?? "";

    if (source.startsWith("<!--", lt)) {
      flushText(lt);
      const close = source.indexOf("-->", lt + 4);
      i = close === -1 ? source.length : close + 3;
      textStart = i;
      continue;
    }
    if (next === "!" || next === "?" || (next === "/" && !/[A-Za-z]/.test(source[lt + 2] ?? ""))) {
      // doctype, processing instruction or a bogus end tag: a browser reads it as a comment
      flushText(lt);
      const close = source.indexOf(">", lt + 1);
      i = close === -1 ? source.length : close + 1;
      textStart = i;
      continue;
    }
    if (!/[A-Za-z/]/.test(next)) {
      // a lone "<" is text (escaped with the rest)
      i = lt + 1;
      continue;
    }

    flushText(lt);
    const tag = readTag(source, lt);
    if (!tag) {
      i = source.length;
      textStart = i;
      break;
    }
    i = tag.end;
    textStart = i;

    if (!tag.closing && DROP_WITH_CONTENT.has(tag.name)) {
      i = skipPastEndTag(source, i, tag.name);
      textStart = i;
      continue;
    }
    if (!allow.tags.has(tag.name)) {
      continue;
    }

    if (tag.closing) {
      if (VOID_TAGS.has(tag.name)) {
        continue;
      }
      // Close only what this HTML opened, never the element it is put in.
      const at = open.lastIndexOf(tag.name);
      if (at === -1) {
        continue;
      }
      while (open.length > at) {
        out.push(`</${open.pop()}>`);
      }
      continue;
    }

    const kept = tag.attributes
      .filter(([attrName]) => allow.attributes.has(attrName))
      .map(([attrName, value]) => ` ${attrName}="${escapeAttributeValue(value)}"`)
      .join("");
    out.push(`<${tag.name}${kept}>`);
    if (!VOID_TAGS.has(tag.name)) {
      open.push(tag.name);
    }
  }
  flushText(source.length);
  while (open.length > 0) {
    out.push(`</${open.pop()}>`);
  }
  return out.join("");
}
