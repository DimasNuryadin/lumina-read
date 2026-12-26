'use client';

import { useEffect } from 'react';
import { loadEpubReader, loadPdfReader } from '@/components/reader/ReaderScreen';

export interface OfflineReadinessStatus {
  ready: boolean;
  coreOk: boolean;
  pdfOk: boolean;
  epubOk: boolean;
  failedCount: number;
}

declare global {
  interface Window {
    __luminaOfflineReady?: boolean;
    __luminaOfflineStatus?: OfflineReadinessStatus;
    __luminaRetryOfflineCache?: () => Promise<void>;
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

function publishOfflineStatus(status: OfflineReadinessStatus) {
  window.__luminaOfflineReady = status.ready;
  window.__luminaOfflineStatus = status;
  window.dispatchEvent(new CustomEvent('luminaread:offline-status', { detail: status }));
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

    const handleMessage = (event: MessageEvent) => {
      const d = event.data;
      if (d && d.type === 'OFFLINE_STATUS') {
        publishOfflineStatus({
          ready: Boolean(d.ready),
          coreOk: Boolean(d.coreOk),
          pdfOk: Boolean(d.pdfOk),
          epubOk: Boolean(d.epubOk),
          failedCount: Array.isArray(d.failedUrls) ? d.failedUrls.length : 0,
        });
      }
    };
    navigator.serviceWorker.addEventListener('message', handleMessage);

    const verifyAndCacheAssets = async () => {
      try {
        await navigator.serviceWorker.register('/sw.js');
        const reg = await navigator.serviceWorker.ready;
        const worker = reg.active || navigator.serviceWorker.controller;
        if (!worker) return;

        const coreUrls = collectCurrentPageStaticUrls();
        const coreSet = new Set(coreUrls);

        let pdfUrls: string[] = [];
        let epubUrls: string[] = [];

        if (navigator.onLine) {
          // Warm-load ONLY core reader chunks + pdfjs-dist / epubjs via the exact shared lazy loaders
          await Promise.allSettled([
            loadPdfReader(),
            import('pdfjs-dist'),
          ]);
          const afterPdf = collectCurrentPageStaticUrls();
          pdfUrls = afterPdf.filter((u) => !coreSet.has(u));
          for (const u of pdfUrls) coreSet.add(u);

          await Promise.allSettled([
            loadEpubReader(),
            import('epubjs'),
          ]);
          const afterEpub = collectCurrentPageStaticUrls();
          epubUrls = afterEpub.filter((u) => !coreSet.has(u));
        }

        const channel = new MessageChannel();
        const ackPromise = new Promise<OfflineReadinessStatus>((resolve) => {
          const timer = setTimeout(() => {
            resolve({
              ready: false,
              coreOk: false,
              pdfOk: false,
              epubOk: false,
              failedCount: 1,
            });
          }, 15_000);
          channel.port1.onmessage = (msg) => {
            clearTimeout(timer);
            const d = msg.data || {};
            resolve({
              ready: Boolean(d.ready),
              coreOk: Boolean(d.coreOk),
              pdfOk: Boolean(d.pdfOk),
              epubOk: Boolean(d.epubOk),
              failedCount: Array.isArray(d.failedUrls) ? d.failedUrls.length : 0,
            });
          };
        });

        worker.postMessage(
          { type: 'CACHE_AND_VERIFY', coreUrls, pdfUrls, epubUrls },
          [channel.port2]
        );

        const status = await ackPromise;
        publishOfflineStatus(status);
      } catch (err) {
        console.debug('Service Worker registration skipped or failed:', err);
        publishOfflineStatus({
          ready: false,
          coreOk: false,
          pdfOk: false,
          epubOk: false,
          failedCount: 1,
        });
      }
    };

    window.__luminaRetryOfflineCache = verifyAndCacheAssets;

    const scheduleWarmup = () => {
      if ('requestIdleCallback' in window) {
        (
          window as unknown as {
            requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => void;
          }
        ).requestIdleCallback(() => {
          void verifyAndCacheAssets();
        }, { timeout: 2000 });
      } else {
        setTimeout(() => {
          void verifyAndCacheAssets();
        }, 300);
      }
    };

    if (document.readyState === 'complete') {
      scheduleWarmup();
    } else {
      window.addEventListener('load', scheduleWarmup, { once: true });
    }

    return () => {
      navigator.serviceWorker.removeEventListener('message', handleMessage);
    };
  }, []);

  return null;
}
