type PageDocument = Pick<Document, "querySelectorAll"> & {
  documentElement?: { style: { backgroundColor: string } } | null;
  body?: { style: { backgroundColor: string } } | null;
};

/**
 * Browser only: paint what lies around the app in the app's own background colour —
 * the page behind it (visible while it loads and when a scroll bounces) and the
 * browser chrome / home-screen status bar (`theme-color`, see public/index.html).
 * The page starts with the device's light/dark colours; this follows the theme chosen
 * in the app's settings.
 */
export function applyPageChromeColor(
  color: string,
  doc: PageDocument | undefined = (globalThis as { document?: PageDocument }).document,
) {
  if (!doc) {
    return;
  }
  if (doc.documentElement) {
    doc.documentElement.style.backgroundColor = color;
  }
  if (doc.body) {
    doc.body.style.backgroundColor = color;
  }
  doc.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute("content", color));
}
