import { Redirect } from "expo-router";

/**
 * The old song page (kept so /songs and ryokaapp://songs still open something). It had its own
 * player, separate from the app's, so it now just leads to the song list tab.
 */
export default function SongsRedirect() {
  return <Redirect href="/list" />;
}
