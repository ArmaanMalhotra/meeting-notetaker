// Offline support. Network first (so updates show up immediately), cached copy when offline.
// Only this site's own files are cached. Requests to AI/transcription providers are never touched.
const CACHE = "notetaker-v28";
// The speech library (web/vendor) is big and only changes with its version, so it is cached apart, on first use.
const VENDOR = "notetaker-vendor-4.4.0";
const SHELL = ["./", "index.html", "app.css", "icon.png", "manifest.webmanifest", "icons/apple-touch-icon.png", "icons/icon-192.png", "icons/icon-512.png",
  "lab.html", "lab.css", "js/lab.js", "js/actions.js", "js/app.js", "js/ask.js", "js/ask-weights.js", "js/words.js", "js/corrections.js", "js/data.js", "js/examples.js", "js/ics.js", "js/instant.js", "js/keep.js", "js/rewrite.js", "js/live.js", "js/offline.js", "js/voices.js", "js/voice-worker.js", "js/llm.js", "js/people.js", "js/postprocess.js", "js/search.js", "js/ranker.js", "js/rank-worker.js", "js/share.js", "js/sharelink.js", "js/typed.js", "js/cut.js", "js/shared.js", "shared.html", "js/speech.js", "js/speech-worker.js", "js/store.js", "js/templates.js", "js/transcribe.js", "js/upload.js", "js/vocab.js", "js/watch.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("notetaker-") && k !== CACHE && k !== VENDOR).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.includes("/vendor/")) {
    e.respondWith(caches.open(VENDOR).then(async (c) => (await c.match(e.request)) || fetch(e.request).then((res) => { if (res.ok) c.put(e.request, res.clone()); return res; })));
    return;
  }
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })
    // Only page loads fall back to the app page; a missing script/image must fail, not get HTML.
    .then((r) => r || (e.request.mode === "navigate" ? caches.match("index.html") : Response.error()))));
});
