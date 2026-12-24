/** What the players need to know of the browser and of the page they run in. Harmless off the web. */

type BrowserPage = {
  document?: {
    visibilityState?: string;
    addEventListener?: (type: string, listener: () => void) => void;
    removeEventListener?: (type: string, listener: () => void) => void;
  };
  navigator?: { userAgent?: string; userActivation?: { isActive?: boolean } };
};

const page = () => globalThis as unknown as BrowserPage;

/** Safari, and every browser on iPhone and iPad (all of them are Safari inside). */
export function isWebKit() {
  const userAgent = page().navigator?.userAgent ?? "";
  return /AppleWebKit\//.test(userAgent) && !/Chrome\/|Chromium\/|Android/.test(userAgent);
}

/** The listener has just tapped something: only then may a browser start a new audio device. */
export function hasUserGesture() {
  // browsers too old to tell: taken as yes, as nearly every start of a sound is a tap
  return page().navigator?.userActivation?.isActive ?? true;
}

/** Another tab, another app or the lock screen is in front. */
export function isPageHidden() {
  return page().document?.visibilityState === "hidden";
}

/** Tells when the page goes out of sight (another tab, another app, the screen off) and comes back. */
export function watchPage(onHidden: () => void, onVisible: () => void) {
  const { document } = page();
  if (typeof document?.addEventListener !== "function") {
    return () => undefined;
  }
  const listener = () => (isPageHidden() ? onHidden() : onVisible());
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener?.("visibilitychange", listener);
}

/**
 * Whether the browser answered in time. On iPhone, resume() of an audio device that another app
 * took over may never answer at all; whoever waits for it would be stuck until the page is reloaded.
 */
export function answersWithin(answer: Promise<unknown>, limitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), limitMs);
    const settle = (answered: boolean) => {
      clearTimeout(timer);
      resolve(answered);
    };
    answer.then(
      () => settle(true),
      () => settle(false),
    );
  });
}
