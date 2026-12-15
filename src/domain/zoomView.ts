/** Zoom for the score pages: 100% = the page fits the width. */
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;
export const ZOOM_STEPS = [1, 1.5, 2, 3, 4] as const;

export function clampZoom(zoom: number) {
  if (!Number.isFinite(zoom)) {
    return ZOOM_MIN;
  }
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom));
}

/** Next step up or down from the current zoom (buttons). */
export function stepZoom(zoom: number, direction: 1 | -1) {
  if (direction > 0) {
    return ZOOM_STEPS.find((step) => step > zoom + 0.01) ?? ZOOM_MAX;
  }
  return [...ZOOM_STEPS].reverse().find((step) => step < zoom - 0.01) ?? ZOOM_MIN;
}

export function touchDistance(a: { pageX: number; pageY: number }, b: { pageX: number; pageY: number }) {
  return Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
}

/** Two-finger pinch: the zoom follows how far the fingers moved apart. */
export function pinchZoom(startZoom: number, startDistance: number, distance: number) {
  if (startDistance <= 0) {
    return clampZoom(startZoom);
  }
  return clampZoom(startZoom * (distance / startDistance));
}

/**
 * Scroll offset that keeps the point under `focus` (distance from the view's edge) in place
 * when the zoom changes, so zooming in does not jump back to the top-left corner.
 * `oldMargin` / `newMargin`: empty space before the page (a narrow page is centred).
 */
export function offsetKeepingFocus(
  offset: number,
  focus: number,
  oldZoom: number,
  newZoom: number,
  oldMargin = 0,
  newMargin = 0,
) {
  if (oldZoom <= 0) {
    return 0;
  }
  const onPage = offset + focus - oldMargin;
  return Math.max(0, (onPage * newZoom) / oldZoom + newMargin - focus);
}
