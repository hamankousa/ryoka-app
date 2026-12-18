// Opened from the home screen: draw under the home indicator as a native app does
// (the app reads the safe-area insets). In a normal browser tab nothing changes.
// Kept as a file of its own (not inline in index.html) so the Content-Security-Policy
// in public/_headers can allow scripts from this site only.
(function () {
  var standalone =
    window.navigator.standalone === true ||
    (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
  if (!standalone) return;
  document.documentElement.setAttribute("data-standalone", "");
  var viewport = document.querySelector('meta[name="viewport"]');
  if (viewport) viewport.setAttribute("content", viewport.getAttribute("content") + ", viewport-fit=cover");
})();
