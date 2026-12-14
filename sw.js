/**
 * Service Worker für Visual Timer (PWA & Offline-Fähigkeit auf GitHub Pages).
 * Verwendet strikt relative Pfade, damit Projekt-Subpfade (username.github.io/repo/) funktionieren.
 */

const CACHE_NAME = 'visual-timer-v3';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './datenschutz.html',
  './style.css',
  './manifest.webmanifest',
  './js/app.js',
  './js/auth.js',
  './js/audio.js',
  './js/candle.js',
  './js/hourglass.js',
  './js/timer-engine.js',
  './js/timers-registry.js',
  './js/wake-fullscreen.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Network-First mit Offline-Cache-Fallback:
  // Online immer aktuelle GitHub-Pages-Version, offline sofort startbar.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(req);
        if (cached) return cached;
        if (req.mode === 'navigate') {
          const fallback = await caches.match('./index.html');
          if (fallback) return fallback;
        }
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      })
  );
});
