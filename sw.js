const CACHE_NAME = 'savings-365-v3';
const APP_SHELL = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-512-maskable.png',
  '/icons/apple-touch-icon.png'
];

// Code and markup should be fresh whenever the user is online. Serving these
// cache-first caused returning users to run one deployment behind.
const NETWORK_FIRST_PATHS = new Set([
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/manifest.webmanifest'
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

function cacheSuccessfulResponse(request, response) {
  if (response && response.status === 200) {
    const copy = response.clone();
    caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Navigation requests: network-first with offline fallback to cached index.html
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  if (url.origin === self.location.origin) {
    // App code/markup: network-first, cached copy only as an offline fallback.
    if (NETWORK_FIRST_PATHS.has(url.pathname)) {
      event.respondWith(
        fetch(req)
          .then((res) => cacheSuccessfulResponse(req, res))
          .catch(() => caches.match(req))
      );
      return;
    }

    // Icons and other same-origin assets rarely change: cache-first.
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => cacheSuccessfulResponse(req, res));
      })
    );
    return;
  }

  // External assets (Google Fonts / Tailwind CDN): network-first with cache fallback
  event.respondWith(
    fetch(req)
      .then((res) => cacheSuccessfulResponse(req, res))
      .catch(() => caches.match(req))
  );
});
