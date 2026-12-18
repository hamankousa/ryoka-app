/**
 * Navigation rules for every WebView showing lyrics.
 *
 * The page is built in the app from sanitized HTML and loaded without a base URL, so its only
 * address is about:blank. Nothing else may load: no link, redirect or frame, neither inside the
 * WebView nor handed on to the phone.
 *
 * react-native-webview does not refuse an address missing from `originWhitelist`: it passes it to
 * the phone to open (Linking.openURL), outside the app. So every address is let through to
 * `onShouldStartLoadWithRequest`, and that is where all but the page itself is refused.
 */
export const LYRICS_WEBVIEW_ORIGIN_WHITELIST = ["*"];

export function allowOnlyLyricsPage(request: { url: string }): boolean {
  return /^about:blank(?:[#?]|$)/.test(request.url);
}

export const lyricsWebViewNavigationProps = {
  originWhitelist: LYRICS_WEBVIEW_ORIGIN_WHITELIST,
  onShouldStartLoadWithRequest: allowOnlyLyricsPage,
  // window.open and target="_blank" never open a second window or the browser
  setSupportMultipleWindows: false,
} as const;
