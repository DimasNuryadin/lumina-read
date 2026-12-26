// LuminaRead Service Worker — True Offline-First PWA
const CACHE_NAME = 'luminaread-v6';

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

async function cacheUrlsWithReport(cache, urls) {
  const unique = Array.from(new Set(urls)).filter(Boolean);
  const cached = [];
  const failed = [];

  await Promise.all(
    unique.map(async (url) => {
      try {
        const existing = await cache.match(url);
        if (existing) {
          cached.push(url);
          return;
        }
        const res = await fetch(url, { cache: 'no-cache' });
        if (res && res.status === 200) {
          await cache.put(url, res);
          cached.push(url);
        } else {
          failed.push(url);
        }
      } catch {
        failed.push(url);
      }
    })
  );

  return { cached, failed };
}

async function verifyUrlsCached(cache, urls) {
  const unique = Array.from(new Set(urls)).filter(Boolean);
  if (unique.length === 0) return { ok: true, missing: [] };
  const missing = [];
  for (const url of unique) {
    const match = await cache.match(url);
    if (!match) missing.push(url);
  }
  return { ok: missing.length === 0, missing };
}

async function broadcastOfflineStatus(status) {
  const clients = await self.clients.matchAll({ includeUncontrolled: true });
  for (const client of clients) {
    client.postMessage({ type: 'OFFLINE_STATUS', ...status });
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const homeRes = await fetch('/', { cache: 'no-cache' });
        if (!homeRes || homeRes.status !== 200) {
          throw new Error('Failed to fetch / for precache');
        }

        const copy = homeRes.clone();
        const html = await homeRes.text();
        const staticAssets = extractNextStaticAssets(html);

        const cache = await caches.open(CACHE_NAME);
        const coreReport = await cacheUrlsWithReport(cache, CORE_ASSETS);
        const staticReport = await cacheUrlsWithReport(cache, staticAssets);

        if (coreReport.failed.length > 0 || staticReport.failed.length > 0) {
          await caches.delete(CACHE_NAME);
          throw new Error('Failed to precache required assets');
        }

        await cache.put('/', copy);
        await self.skipWaiting();
      } catch (err) {
        await caches.delete(CACHE_NAME);
        throw err;
      }
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.map((key) => {
          if (key.startsWith('luminaread-') && key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'CACHE_AND_VERIFY') {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const coreUrls = Array.isArray(data.coreUrls) ? data.coreUrls : [];
        const pdfUrls = Array.isArray(data.pdfUrls) ? data.pdfUrls : [];
        const epubUrls = Array.isArray(data.epubUrls) ? data.epubUrls : [];

        const allUrls = [...CORE_ASSETS, ...coreUrls, ...pdfUrls, ...epubUrls];
        const report = await cacheUrlsWithReport(cache, allUrls);

        const coreCheck = await verifyUrlsCached(cache, [...CORE_ASSETS, ...coreUrls]);
        const pdfCheck = await verifyUrlsCached(cache, ['/pdf.worker.min.mjs', ...pdfUrls]);
        const epubCheck = await verifyUrlsCached(cache, epubUrls);

        const failedUrls = Array.from(
          new Set([...report.failed, ...coreCheck.missing, ...pdfCheck.missing, ...epubCheck.missing])
        );
        const coreOk = coreCheck.ok;
        const pdfOk = pdfCheck.ok && pdfUrls.length > 0;
        const epubOk = epubCheck.ok && epubUrls.length > 0;
        const ready = coreOk && pdfOk && epubOk && failedUrls.length === 0;
        const keys = await cache.keys();

        const status = {
          ready,
          coreOk,
          pdfOk,
          epubOk,
          failedUrls,
          cachedCount: keys.length,
        };

        if (event.ports && event.ports[0]) {
          event.ports[0].postMessage(status);
        }
        await broadcastOfflineStatus(status);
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
            const htmlPromise = networkResponse.clone().text();
            event.waitUntil(
              (async () => {
                try {
                  const html = await htmlPromise;
                  const staticAssets = extractNextStaticAssets(html);
                  const cache = await caches.open(CACHE_NAME);
                  const report = await cacheUrlsWithReport(cache, staticAssets);
                  if (report.failed.length === 0) {
                    await cache.put('/', copy);
                  }
                } catch {
                  // Keep existing cached '/' intact if asset caching fails
                }
              })()
            );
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
