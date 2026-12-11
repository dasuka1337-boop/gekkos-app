/* Service Worker: Cache-first für alle App-Dateien. Bei Änderungen CACHE hochzählen. */
const CACHE = 'gekkos-v8';
const FILES = ['./', 'index.html', 'app.css', 'store.js', 'sync.js', 'app.js', 'live.js', 'stats.js', 'training.js', 'rink.js', 'import.js', 'gegner.js', 'club.js', 'data/kader-2026.json', 'data/gegner-db.json',
  'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'icon-maskable-512.png', 'logo.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;   // Supabase etc. nie cachen
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).catch(() =>
    e.request.mode === 'navigate' ? caches.match('index.html') : Response.error())));
});
