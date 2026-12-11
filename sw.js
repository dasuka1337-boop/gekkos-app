/* Service Worker: Network-first (neueste Version sofort), Cache als Offline-Fallback. Bei Änderungen CACHE hochzählen. */
const CACHE = 'gekkos-v11';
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
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(hit => hit ||
    (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
