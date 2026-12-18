import {
  buildLyricsDocument,
  buildStyledLyricsHtml,
  escapeHtmlText,
  sanitizeLyricsInlineHtml,
} from "../../src/features/lyrics/sanitizeLyricsInlineHtml";

describe("sanitizeLyricsInlineHtml", () => {
  it("extracts body content from full html and strips global tags", () => {
    const source = `
<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <style>body { margin: 0; background: #fff; }</style>
  <script>window.hack = true;</script>
</head>
<body>
  <article class="song-lyrics">本文</article>
</body>
</html>`;

    const result = sanitizeLyricsInlineHtml(source);

    expect(result).toContain('<article class="song-lyrics">本文</article>');
    expect(result).not.toMatch(/<style/i);
    expect(result).not.toMatch(/<script/i);
    expect(result).not.toMatch(/<html/i);
    expect(result).not.toMatch(/<head/i);
    expect(result).not.toMatch(/<body/i);
    expect(result).not.toMatch(/<meta/i);
  });

  it("returns fallback when html is empty", () => {
    expect(sanitizeLyricsInlineHtml("")).toBe("<p>歌詞を読み込み中...</p>");
  });

  it("builds styled html with compact line spacing", () => {
    const result = buildStyledLyricsHtml("<p class=\"lyric-line\">都ぞ弥生</p>", {
      textColor: "#E2E8F0",
      subTextColor: "#94A3B8",
      borderColor: "#334155",
      lineHeight: 1.36,
      fontSizePx: 13,
    });

    expect(result).toContain("lyrics-root");
    expect(result).toContain("line-height: 1.36");
    expect(result).toContain("font-size: 13px");
    expect(result).toContain("#E2E8F0");
    expect(result).toContain("<p class=\"lyric-line\">都ぞ弥生</p>");
  });
});

describe("sanitizeLyricsInlineHtml allow-list", () => {
  // The markup the content site's lyrics pages are made of (from lyrics/m45.html).
  const realPage = `<!doctype html>
<html lang="ja">
<head><meta charset="utf-8"><title>北海道大学恵迪寮寮歌</title><style>.song-title { margin: 0 }</style></head>
<body>
    <article class="song-lyrics" data-format-version="2">
        <header class="song-header">
            <p class="song-year" data-role="yearLabel">明治四十五年寮歌</p>
            <h1 class="song-title" data-role="title">都ぞ弥生</h1>
            <dl class="song-credits" data-role="credits">
                <div class="credit-item" data-credit-role="lyrics"><dt>作歌</dt><dd>横山芳介君 作歌</dd></div>
            </dl>
            <p class="song-note" data-role="note">1 了あり</p>
        </header>
        <section class="song-body" data-role="lyricsBody">
            <section class="verse" data-verse="1">
                <h2 class="verse-label">1.</h2>
                <p class="lyric-line"><ruby><rb>都</rb><rp>(</rp><rt>みやこ</rt><rp>)</rp></ruby>ぞ弥生の雲紫に<br></p>
            </section>
        </section>
    </article>
</body>
</html>`;

  it("keeps every element and attribute a real lyrics page uses, unchanged", () => {
    const body = /<body>([\s\S]*)<\/body>/.exec(realPage)![1].trim();
    expect(sanitizeLyricsInlineHtml(realPage)).toBe(body);
  });

  it.each([
    ["an image with an error handler", `<img src="x" onerror="alert(1)">都`, "都"],
    ["an svg with a load handler", `<svg onload="alert(1)"><circle r="1"/></svg>都`, "都"],
    ["a javascript: link", `<a href="javascript:alert(1)">都</a>`, "都"],
    ["a script hidden inside a script", `<scr<script></script>ipt>alert(1)</script>`, "ipt&gt;alert(1)"],
    ["a script in another case", `<SCRIPT>alert(1)</SCRIPT>都`, "都"],
    ["handlers and styles on allowed elements", `<p class="lyric-line" onclick="alert(1)" style="background:url(x)">都</p>`, `<p class="lyric-line">都</p>`],
    ["a quoted > inside an attribute", `<p title='>' onmouseover="alert(1)" class="a">都</p>`, `<p class="a">都</p>`],
    ["an iframe and its document", `<iframe srcdoc="<script>alert(1)</script>">x</iframe>都`, "都"],
    ["a form, a frame and a meta refresh", `<form action="https://evil.example"><button>押す</button></form><meta http-equiv="refresh" content="0;url=https://evil.example">都`, "押す都"],
    ["a comment holding a script", `<!-- <script>alert(1)</script> -->都`, "都"],
    ["a tag the page ends inside", `都<p class="x`, "都"],
  ])("drops %s", (_label, input, expected) => {
    const result = sanitizeLyricsInlineHtml(input);
    expect(result).toBe(expected);
    expect(result).not.toMatch(/<(?:script|img|svg|a|iframe|form|meta|button)\b/i);
    expect(result).not.toMatch(/\son\w+=/i);
    expect(result).not.toMatch(/javascript:/i);
  });

  it("escapes text so it can never become markup", () => {
    expect(sanitizeLyricsInlineHtml("a < b > c &amp; d")).toBe("a &lt; b &gt; c &amp; d");
    expect(sanitizeLyricsInlineHtml(`<p class="a&quot;b">x</p>`)).toBe(`<p class="a&quot;b">x</p>`);
  });

  it("cannot close the wrapper it is put in, and closes what it leaves open", () => {
    expect(sanitizeLyricsInlineHtml("</article></div><p>都")).toBe("<p>都</p>");
    const styled = buildStyledLyricsHtml("</article><p>都</p>");
    expect(styled.endsWith(`<article class="lyrics-root"><p>都</p></article>`)).toBe(true);
  });

  it("builds a WebView page of the sanitized lyrics only", () => {
    const page = buildLyricsDocument(`<html><head><link rel="stylesheet" href="https://evil.example/x.css"><script>alert(1)</script></head><body><p onclick="x">都</p></body></html>`);
    expect(page).toContain("<body><p>都</p></body>");
    expect(page).not.toMatch(/<script|<link|onclick|evil/i);
  });

  it("puts the app's reader CSS in the page from the start, unable to end its own style element", () => {
    const page = buildLyricsDocument("<p>都</p>", "body { color: red } </style><script>alert(1)</script>");
    expect(page).toContain('<style id="ryoka-reader-style">body { color: red }');
    expect(page.match(/<\/style>/g)).toHaveLength(1);
    expect(page).not.toMatch(/<script/i);
  });

  it("escapes a message of our own for HTML", () => {
    expect(escapeHtmlText(`歌詞を読み込めませんでした <b>&`)).toBe("歌詞を読み込めませんでした &lt;b&gt;&amp;");
  });
});
