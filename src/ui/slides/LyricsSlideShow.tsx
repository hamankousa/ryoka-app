/**
 * Lyrics slides for a big screen (web only: uses the DOM, vertical writing, fullscreen and wake lock).
 * One title slide per song, then one slide per verse. Keyboard, click and swipe to move.
 */
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  buildSlideDeck,
  estimateSlideFontSize,
  SLIDE_LINE_PITCH,
  SLIDE_LINE_PITCH_NO_RUBY,
  slideKeyAction,
  SlideMove,
  slideTextLength,
  stepSlide,
  verseSlideIndex,
} from "../../domain/lyricsSlides";
import type { SlideSong } from "../../features/slides/loadSlideSongs";
import { getSongColors } from "../songs/SongArtwork";

type Props = {
  songs: SlideSong[];
  fontStack: string;
  onExit: () => void;
};

const TEXT = "#F4EFE4";
const SUB_TEXT = "rgba(244, 239, 228, 0.62)";
const CONTROLS_HIDE_MS = 2600;
const STORAGE_KEY = "ryoka-slides-view";

type ViewPrefs = { vertical: boolean; ruby: boolean };

function readPrefs(): ViewPrefs {
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? "null");
    return { vertical: saved?.vertical === true, ruby: saved?.ruby !== false };
  } catch {
    return { vertical: false, ruby: true };
  }
}

function savePrefs(prefs: ViewPrefs) {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // private mode etc.: the choice just is not remembered
  }
}

function toggleFullscreen() {
  if (typeof document === "undefined") {
    return;
  }
  if (document.fullscreenElement) {
    void document.exitFullscreen?.().catch(() => undefined);
  } else {
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }
}

/** Keep the screen awake while the slides are open (laptops on a projector dim after a few minutes). */
function useWakeLock() {
  useEffect(() => {
    type Sentinel = { release: () => Promise<void> };
    const wakeLock = (globalThis.navigator as { wakeLock?: { request: (type: "screen") => Promise<Sentinel> } })
      ?.wakeLock;
    if (!wakeLock || typeof document === "undefined") {
      return undefined;
    }
    let sentinel: Sentinel | null = null;
    let active = true;
    const request = () => {
      if (document.visibilityState !== "visible") {
        return;
      }
      wakeLock
        .request("screen")
        .then((lock) => {
          if (active) {
            sentinel = lock;
          } else {
            void lock.release();
          }
        })
        .catch(() => undefined);
    };
    request();
    document.addEventListener("visibilitychange", request);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", request);
      void sentinel?.release().catch(() => undefined);
    };
  }, []);
}

function useViewportSize() {
  const read = () => ({
    width: typeof window === "undefined" ? 1280 : window.innerWidth,
    height: typeof window === "undefined" ? 720 : window.innerHeight,
  });
  const [size, setSize] = useState(read);
  useEffect(() => {
    const onResize = () => setSize(read());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return size;
}

export function LyricsSlideShow({ songs, fontStack, onExit }: Props) {
  const deck = useMemo(() => buildSlideDeck(songs.map((item) => item.verses.length)), [songs]);
  const labels = useMemo(() => songs.map((item) => item.verses.map((verse) => verse.label)), [songs]);
  const [index, setIndex] = useState(0);
  const [prefs, setPrefs] = useState<ViewPrefs>(readPrefs);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fontsReady, setFontsReady] = useState(0);
  const viewport = useViewportSize();
  const stageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerStart = useRef<{ x: number; y: number } | null>(null);

  useWakeLock();

  const slide = deck[index] ?? deck[0];
  const current = slide ? songs[slide.songIndex] : undefined;
  const verse = slide?.kind === "verse" ? current?.verses[slide.verseIndex] : undefined;
  const colors = current ? getSongColors(current.song.id) : null;

  const move = useCallback((step: SlideMove) => setIndex((i) => stepSlide(i, step, deck)), [deck]);

  const updatePrefs = useCallback((change: Partial<ViewPrefs>) => {
    setPrefs((before) => {
      const next = { ...before, ...change };
      savePrefs(next);
      return next;
    });
  }, []);

  const showControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
    }
    hideTimer.current = setTimeout(() => setControlsVisible(false), CONTROLS_HIDE_MS);
  }, []);

  useEffect(() => {
    showControls();
    return () => {
      if (hideTimer.current) {
        clearTimeout(hideTimer.current);
      }
    };
  }, [showControls]);

  // Keyboard (also what presentation clickers send: PageDown / PageUp).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }
      const action = slideKeyAction(event.key);
      if (!action) {
        return;
      }
      event.preventDefault();
      switch (action.type) {
        case "move":
          move(action.move);
          break;
        case "verse":
          setIndex((i) => verseSlideIndex(i, action.verse, deck, labels) ?? i);
          break;
        case "fullscreen":
          toggleFullscreen();
          break;
        case "toggleVertical":
          setPrefs((before) => {
            const next = { ...before, vertical: !before.vertical };
            savePrefs(next);
            return next;
          });
          break;
        case "toggleRuby":
          setPrefs((before) => {
            const next = { ...before, ruby: !before.ruby };
            savePrefs(next);
            return next;
          });
          break;
        case "exit":
          if (!document.fullscreenElement) {
            onExit();
          }
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [deck, labels, move, onExit]);

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // Web fonts change the text width: fit again once they have arrived.
  useEffect(() => {
    let active = true;
    void (document as { fonts?: { ready: Promise<unknown> } }).fonts?.ready.then(() => {
      if (active) {
        setFontsReady((n) => n + 1);
      }
    });
    return () => {
      active = false;
    };
  }, [fontStack]);

  const document_title = current ? `${current.song.title}｜スライド` : "スライド";
  useEffect(() => {
    const before = document.title;
    document.title = document_title;
    return () => {
      document.title = before;
    };
  }, [document_title]);

  // Fit the slide to the screen: start from an estimate, then measure and scale (text size is ~linear).
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const content = contentRef.current;
    if (!stage || !content || !slide) {
      return;
    }
    const style = getComputedStyle(stage);
    const width = stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = stage.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    if (width <= 0 || height <= 0) {
      return;
    }
    const linePitch = prefs.ruby ? SLIDE_LINE_PITCH : SLIDE_LINE_PITCH_NO_RUBY;
    const lengths =
      slide.kind === "verse"
        ? (verse?.lines ?? []).map(slideTextLength)
        : [Array.from(current?.song.title ?? "").length + 1, 6, 6];
    let size = estimateSlideFontSize({ lineLengths: lengths, width, height, vertical: prefs.vertical, linePitch });
    for (let attempt = 0; attempt < 4; attempt += 1) {
      content.style.fontSize = `${size}px`;
      const rect = content.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        break;
      }
      const ratio = Math.min(width / rect.width, height / rect.height);
      if (ratio >= 1 && ratio < 1.06) {
        break;
      }
      const next = Math.max(12, Math.min(240, Math.floor(size * ratio * 0.985)));
      if (next === size) {
        break;
      }
      size = next;
    }
    content.style.fontSize = `${size}px`;
  }, [current, fontsReady, prefs.vertical, prefs.ruby, slide, verse, viewport.height, viewport.width]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointerStart.current = { x: event.clientX, y: event.clientY };
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerStart.current;
    pointerStart.current = null;
    if (!start || event.button > 0) {
      return;
    }
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
      // Swipe: left = next, as on a phone. In vertical writing the text runs right to left,
      // so the next verse comes in from the left: swipe right.
      const forward = prefs.vertical ? dx > 0 : dx < 0;
      move(forward ? "next" : "prev");
      return;
    }
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      const x = event.clientX / Math.max(1, window.innerWidth);
      // Tap the side the previous slide is on to go back (left normally, right in vertical writing).
      const back = prefs.vertical ? x > 0.7 : x < 0.3;
      move(back ? "prev" : "next");
    }
    showControls();
  };

  if (!slide || !current || !colors) {
    return (
      <div style={styles.root}>
        <div style={{ ...styles.empty, fontFamily: fontStack }}>
          <p>映せる曲がありません。</p>
          <button type="button" style={styles.textButton} onClick={onExit}>
            戻る
          </button>
        </div>
      </div>
    );
  }

  const songNumber = songs.length > 1 ? `${slide.songIndex + 1}/${songs.length}曲　` : "";
  const place =
    slide.kind === "title" ? "曲名" : verse?.label ? verse.label.replace(/<rt>[\s\S]*?<\/rt>|<[^>]*>/g, "") : `${slide.verseIndex + 1}つ目`;
  const progress = deck.length > 1 ? index / (deck.length - 1) : 1;
  const writing: CSSProperties = prefs.vertical ? { writingMode: "vertical-rl", textOrientation: "mixed" } : {};

  const background =
    slide.kind === "title"
      ? `radial-gradient(120% 90% at 50% 30%, ${colors.dark} 0%, ${colors.deep} 55%, #050505 100%)`
      : `radial-gradient(140% 100% at 50% 0%, ${colors.deep} 0%, #050505 60%)`;

  return (
    <div
      data-testid="slides-root"
      style={{ ...styles.root, background, cursor: controlsVisible ? "default" : "none" }}
      onPointerMove={showControls}
    >
      <style>{`.ryoka-slide rt { font-size: 0.42em; color: ${SUB_TEXT}; ${prefs.ruby ? "" : "display: none;"} }
.ryoka-slide rp { display: none; }
.ryoka-slide { animation: ryoka-slide-in 280ms ease-out; }
@keyframes ryoka-slide-in { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .ryoka-slide { animation: none; } }
.ryoka-slide-line { white-space: nowrap; }
.ryoka-slide-button { transition: background-color 120ms; }
.ryoka-slide-button:hover { background-color: rgba(255,255,255,0.16) !important; }
.ryoka-slide-button:focus-visible { outline: 2px solid ${TEXT}; outline-offset: 2px; }`}</style>

      <div
        ref={stageRef}
        style={styles.stage}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        data-testid="slides-stage"
      >
        <div
          ref={contentRef}
          key={`${index}-${prefs.vertical}`}
          className="ryoka-slide"
          style={{ ...styles.content, ...writing, fontFamily: fontStack }}
          aria-live="polite"
        >
          {slide.kind === "title" ? (
            <div style={styles.titleBlock}>
              <div style={{ ...styles.titleYear, color: colors.light }}>{current.song.yearLabel}</div>
              <div style={styles.titleText} className="ryoka-slide-line">
                {current.song.title}
              </div>
              {(current.song.credits ?? []).length > 0 ? (
                <div style={styles.titleCredits}>
                  {(current.song.credits ?? []).map((credit) => (
                    <div key={credit} className="ryoka-slide-line">
                      {credit}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <div style={{ lineHeight: prefs.ruby ? SLIDE_LINE_PITCH : SLIDE_LINE_PITCH_NO_RUBY }}>
              {verse?.label ? (
                <div
                  style={{ ...styles.verseLabel, color: colors.light }}
                  className="ryoka-slide-line"
                  dangerouslySetInnerHTML={{ __html: verse.label }}
                />
              ) : null}
              {(verse?.lines ?? []).map((line, lineIndex) => (
                <div key={lineIndex} className="ryoka-slide-line" dangerouslySetInnerHTML={{ __html: line }} />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Top bar: shown while the mouse moves, hidden during the show. */}
      <div style={{ ...styles.topBar, opacity: controlsVisible ? 1 : 0, pointerEvents: controlsVisible ? "auto" : "none" }}>
        <button
          type="button"
          className="ryoka-slide-button"
          style={styles.button}
          onClick={onExit}
          aria-label="スライドを閉じる"
          data-testid="slides-exit"
        >
          ✕ 閉じる
        </button>
        <div style={styles.topTitle}>
          {songNumber}
          {current.song.title}　<span style={{ color: SUB_TEXT }}>{place}</span>
        </div>
        <div style={styles.buttonRow}>
          <button
            type="button"
            className="ryoka-slide-button"
            style={styles.button}
            onClick={() => updatePrefs({ vertical: !prefs.vertical })}
            data-testid="slides-toggle-vertical"
          >
            {prefs.vertical ? "横書きにする" : "縦書きにする"}
          </button>
          <button
            type="button"
            className="ryoka-slide-button"
            style={styles.button}
            onClick={() => updatePrefs({ ruby: !prefs.ruby })}
            data-testid="slides-toggle-ruby"
          >
            {prefs.ruby ? "ふりがなを消す" : "ふりがなを出す"}
          </button>
          <button type="button" className="ryoka-slide-button" style={styles.button} onClick={toggleFullscreen}>
            {isFullscreen ? "全画面をやめる" : "全画面"}
          </button>
        </div>
      </div>

      {/* Bottom: prev / next and how to operate. */}
      <div
        style={{ ...styles.bottomBar, opacity: controlsVisible ? 1 : 0, pointerEvents: controlsVisible ? "auto" : "none" }}
      >
        <button
          type="button"
          className="ryoka-slide-button"
          style={styles.navButton}
          onClick={() => move("prev")}
          disabled={index === 0}
          aria-label="前へ"
          data-testid="slides-prev"
        >
          ‹ 前へ
        </button>
        <div style={styles.hint}>
          → ・スペースで次へ　数字キーでその番へ{songs.length > 1 ? "　N ・ P で次の曲・前の曲" : ""}　F で全画面
        </div>
        <button
          type="button"
          className="ryoka-slide-button"
          style={styles.navButton}
          onClick={() => move("next")}
          disabled={index === deck.length - 1}
          aria-label="次へ"
          data-testid="slides-next"
        >
          次へ ›
        </button>
      </div>

      <div style={styles.progressTrack}>
        <div style={{ ...styles.progressFill, width: `${progress * 100}%`, backgroundColor: colors.light }} />
      </div>
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  root: {
    position: "fixed",
    inset: 0,
    zIndex: 1000,
    backgroundColor: "#050505",
    color: TEXT,
    overflow: "hidden",
    userSelect: "none",
    WebkitUserSelect: "none",
    touchAction: "manipulation",
    fontFamily: "system-ui, sans-serif",
  },
  stage: {
    position: "absolute",
    inset: 0,
    boxSizing: "border-box",
    padding: "7vh 6vw",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    width: "max-content",
    height: "max-content",
    maxWidth: "none",
    maxHeight: "none",
    fontSize: 48,
    letterSpacing: "0.04em",
    fontFeatureSettings: '"palt" 0',
    textShadow: "0 2px 24px rgba(0,0,0,0.45)",
  },
  titleBlock: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    textAlign: "center",
  },
  titleYear: {
    fontSize: "0.32em",
    letterSpacing: "0.2em",
    marginBottom: "0.5em",
  },
  titleText: {
    fontSize: "1em",
    fontWeight: 700,
    lineHeight: 1.25,
    letterSpacing: "0.12em",
  },
  titleCredits: {
    marginTop: "0.9em",
    fontSize: "0.26em",
    lineHeight: 1.8,
    color: SUB_TEXT,
  },
  verseLabel: {
    fontSize: "0.5em",
    letterSpacing: "0.15em",
    marginBottom: "0.2em",
  },
  topBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "12px 16px",
    background: "linear-gradient(rgba(0,0,0,0.65), rgba(0,0,0,0))",
    transition: "opacity 300ms",
    fontSize: 15,
  },
  topTitle: {
    flex: 1,
    textAlign: "center",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  buttonRow: {
    display: "flex",
    gap: 8,
  },
  button: {
    appearance: "none",
    border: "1px solid rgba(255,255,255,0.22)",
    borderRadius: 999,
    background: "rgba(255,255,255,0.08)",
    color: TEXT,
    font: "inherit",
    fontSize: 14,
    padding: "8px 14px",
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
  bottomBar: {
    position: "absolute",
    bottom: 6,
    left: 0,
    right: 0,
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "10px 16px",
    background: "linear-gradient(rgba(0,0,0,0), rgba(0,0,0,0.6))",
    transition: "opacity 300ms",
  },
  navButton: {
    appearance: "none",
    border: "1px solid rgba(255,255,255,0.22)",
    borderRadius: 999,
    background: "rgba(255,255,255,0.08)",
    color: TEXT,
    font: "inherit",
    fontSize: 15,
    padding: "10px 20px",
    cursor: "pointer",
  },
  hint: {
    flex: 1,
    textAlign: "center",
    color: SUB_TEXT,
    fontSize: 13,
  },
  progressTrack: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  progressFill: {
    height: "100%",
    transition: "width 250ms ease-out",
  },
  empty: {
    position: "absolute",
    inset: 0,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
    fontSize: 20,
  },
  textButton: {
    appearance: "none",
    border: "none",
    background: "none",
    color: TEXT,
    fontSize: 18,
    textDecoration: "underline",
    cursor: "pointer",
  },
};
