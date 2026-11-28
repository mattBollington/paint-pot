// Offline support for the web version. Bump VERSION whenever you ship changes.
const VERSION = 'paintpot-20261128152030';
const ASSETS = [
  './', 'index.html', 'styles.css', 'js/engine.js', 'js/app.js',
  'fonts/fonts.css', 'fonts/bricolage-grotesque.woff2', 'fonts/figtree.woff2',
  'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Serve from cache straight away, refresh the cache in the background.
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== location.origin) return;
  event.respondWith(
    caches.open(VERSION).then(cache =>
      cache.match(event.request, { ignoreSearch: true }).then(hit => {
        const fresh = fetch(event.request)
          .then(res => { if (res.ok) cache.put(event.request, res.clone()); return res; })
          .catch(() => hit);
        return hit || fresh;
      })
    )
  );
});
