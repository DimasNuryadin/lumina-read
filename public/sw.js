// LuminaRead Service Worker — True Offline-First PWA
const CACHE_NAME = 'luminaread-v4';

const CORE_ASSETS = [
  '/',
  '/manifest.json',
  '/pdf.worker.min.mjs',
  '/audio/page-turn.mp3',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png',
];

function extractNextStaticAssets(html) {
  const urls = new Set();
  const regex = /["'](\/_next\/static\/[^"'\s<>]+\.(?:js|css)(?:\?[^"'\s<>]*)?)["']/g;
  let match;
  while ((match = regex.exec(html)) !== null) {
    if (match[1]) {
      urls.add(match[1]);
    }
  }
  return Array.from(urls);
}

async function cacheUrlsSafely(cache, urls) {
  const unique = Array.from(new Set(urls)).filter(Boolean);
  await Promise.allSettled(
    unique.map(async (url) => {
      try {
        const existing = await cache.match(url);
        if (existing) return;
        const res = await fetch(url, { cache: 'no-cache' });
        if (res && res.status === 200) {
          await cache.put(url, res);
        }
      } catch {
        // Ignore individual asset failure so install can still succeed
      }
    })
  );
}

async function notifyClientsOfflineReady(cachedCount) {
  const clients = await self.clients.matchAll({ includeUncontrolled: true });
  for (const client of clients) {
    client.postMessage({ type: 'OFFLINE_READY', cachedCount });
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await cache.addAll(CORE_ASSETS);

      try {
        const homeRes = await fetch('/', { cache: 'no-cache' });
        if (homeRes && homeRes.status === 200) {
          const copy = homeRes.clone();
          await cache.put('/', copy);
          const html = await homeRes.text();
          const staticAssets = extractNextStaticAssets(html);
          await cacheUrlsSafely(cache, staticAssets);
        }
      } catch {
        // Fallback to cached '/' if available
      }
    })()
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
      await self.clients.claim();
      const cache = await caches.open(CACHE_NAME);
      const cachedKeys = await cache.keys();
      await notifyClientsOfflineReady(cachedKeys.length);
    })()
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'CACHE_URLS' && Array.isArray(data.urls)) {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        await cacheUrlsSafely(cache, data.urls);
        const cachedKeys = await cache.keys();
        await notifyClientsOfflineReady(cachedKeys.length);
      })()
    );
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Navigation requests: Network-first with fast offline fallback to cached '/'
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/', copy));
          }
          return networkResponse;
        })
        .catch(async () => {
          const cached = await caches.match('/');
          return cached || Response.error();
        })
    );
    return;
  }

  // Immutable Next.js static chunks, cmaps, worker, icons: Cache-first
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/cmaps/') ||
    url.pathname.startsWith('/audio/') ||
    url.pathname === '/pdf.worker.min.mjs' ||
    url.pathname.endsWith('.png')
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return networkResponse;
        });
      })
    );
    return;
  }

  // Other same-origin GET requests: Stale-While-Revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetchPromise = fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return networkResponse;
        })
        .catch(() => cached);

      return cached || fetchPromise;
    })
  );
});
