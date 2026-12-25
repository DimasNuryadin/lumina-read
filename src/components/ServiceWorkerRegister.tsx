'use client';

import { useEffect } from 'react';

declare global {
  interface Window {
    __luminaOfflineReady?: boolean;
  }
}

function collectCurrentPageStaticUrls(): string[] {
  const urls = new Set<string>();
  const origin = window.location.origin;

  document.querySelectorAll('script[src], link[rel="stylesheet"][href]').forEach((el) => {
    const raw = el.getAttribute('src') || el.getAttribute('href');
    if (!raw) return;
    try {
      const u = new URL(raw, origin);
      if (u.origin === origin && u.pathname.startsWith('/_next/static/')) {
        urls.add(u.pathname + u.search);
      }
    } catch {
      // ignore invalid URL
    }
  });

  if (typeof performance !== 'undefined' && performance.getEntriesByType) {
    for (const entry of performance.getEntriesByType('resource')) {
      try {
        const u = new URL(entry.name, origin);
        if (u.origin === origin && u.pathname.startsWith('/_next/static/')) {
          urls.add(u.pathname + u.search);
        }
      } catch {
        // ignore
      }
    }
  }

  return Array.from(urls);
}

export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Request persistent storage so mobile OS doesn't evict saved books
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(() => {});
    }

    if (!('serviceWorker' in navigator) || process.env.NODE_ENV !== 'production') {
      return;
    }

    const markOfflineReady = () => {
      window.__luminaOfflineReady = true;
      window.dispatchEvent(new CustomEvent('luminaread:offline-ready'));
    };

    const handleMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === 'OFFLINE_READY') {
        markOfflineReady();
      }
    };
    navigator.serviceWorker.addEventListener('message', handleMessage);

    const registerSW = async () => {
      try {
        await navigator.serviceWorker.register('/sw.js');
        const reg = await navigator.serviceWorker.ready;
        const worker = reg.active || navigator.serviceWorker.controller;
        if (worker) {
          worker.postMessage({
            type: 'CACHE_URLS',
            urls: collectCurrentPageStaticUrls(),
          });
          markOfflineReady();
        }

        // Warm-prefetch dynamic PDF/EPUB reader chunks when idle & online
        // so first-visit offline reading works even before opening a book
        const warmReaderChunks = () => {
          if (!navigator.onLine) return;
          Promise.allSettled([
            import('@/components/reader/PdfReader'),
            import('@/components/reader/EpubReader'),
          ]).then(() => {
            const activeWorker = reg.active || navigator.serviceWorker.controller;
            if (activeWorker) {
              activeWorker.postMessage({
                type: 'CACHE_URLS',
                urls: collectCurrentPageStaticUrls(),
              });
            }
          });
        };

        if ('requestIdleCallback' in window) {
          (
            window as unknown as {
              requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => void;
            }
          ).requestIdleCallback(warmReaderChunks, { timeout: 3000 });
        } else {
          setTimeout(warmReaderChunks, 1200);
        }
      } catch (err) {
        console.debug('Service Worker registration skipped or failed:', err);
      }
    };

    if (document.readyState === 'complete') {
      registerSW();
    } else {
      window.addEventListener('load', registerSW, { once: true });
    }

    return () => {
      navigator.serviceWorker.removeEventListener('message', handleMessage);
    };
  }, []);

  return null;
}
