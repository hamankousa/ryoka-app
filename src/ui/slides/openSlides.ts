import * as ExpoRouter from "expo-router";

/** Path of the lyrics slides for these songs, in this order. */
export function slidesHref(songIds: string[]) {
  return `/slides?songs=${songIds.map(encodeURIComponent).join(",")}`;
}

/** Open the lyrics slides (reads the router lazily so screens still render in tests that mock expo-router). */
export function openSlides(songIds: string[]) {
  const router = (ExpoRouter as { router?: typeof ExpoRouter.router }).router;
  router?.push(slidesHref(songIds) as never);
}
