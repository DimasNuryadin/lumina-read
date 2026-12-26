'use client';

import React, { Component, Suspense, lazy, useState, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import type { Book, NavigationTarget, TableOfContentsItem } from '@/types/book';
import type { BookSearchRunner } from '@/lib/reader/search';
import { stopReaderSpeech } from '@/lib/reader/speech';
import { addActiveReadingSeconds } from '@/lib/db';
import {
  getLocalDateKey,
  releaseReadingLease,
  shouldCountReadingTick,
  tryAcquireReadingLease,
} from '@/lib/stats/readingTracker';
import { useReaderStore } from '@/lib/store/useReaderStore';
import { resolveColorTheme } from '@/lib/theme/colorThemes';
import ReaderToolbar from './ReaderToolbar';
import confetti from 'canvas-confetti';
import { Minimize2 } from 'lucide-react';

export const loadPdfReader = () => import('./PdfReader');
export const loadEpubReader = () => import('./EpubReader');

const PdfReader = lazy(loadPdfReader);
const EpubReader = lazy(loadEpubReader);

const TxtReader = dynamic(() => import('./TxtReader'), {
  ssr: false,
  loading: () => (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
      <div
        className="w-10 h-10 border-3 border-t-transparent rounded-full animate-spin"
        style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }}
      />
      <p className="text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>
        Menyiapkan berkas teks...
      </p>
    </div>
  ),
});

const CbzReader = dynamic(() => import('./CbzReader'), {
  ssr: false,
  loading: () => (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
      <div
        className="w-10 h-10 border-3 border-t-transparent rounded-full animate-spin"
        style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }}
      />
      <p className="text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>
        Menyiapkan komik CBZ...
      </p>
    </div>
  ),
});

interface ReaderScreenProps {
  book: Book;
  initialNavigation?: NavigationTarget | null;
  onBackToLibrary: () => void;
}

interface ReaderErrorBoundaryProps {
  onBackToLibrary: () => void;
  children: React.ReactNode;
}

class ReaderErrorBoundary extends Component<
  ReaderErrorBoundaryProps,
  { hasError: boolean }
> {
  constructor(props: ReaderErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="max-w-sm mx-auto p-6 rounded-2xl border text-center space-y-3 shadow-lg"
          style={{
            backgroundColor: 'var(--bg-surface-elevated)',
            borderColor: 'var(--border-color)',
            color: 'var(--text-primary)',
          }}
        >
          <p className="text-sm font-bold">Pembaca buku gagal dimuat</p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Sebagian aset pembaca belum tersedia secara offline. Muat ulang saat terhubung internet atau kembali ke rak buku.
          </p>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.props.onBackToLibrary}
              className="px-3.5 py-2 rounded-lg border text-xs font-semibold cursor-pointer"
              style={{ borderColor: 'var(--border-color)' }}
            >
              Kembali ke Rak
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              Coba Lagi
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function ReaderScreen({
  book,
  initialNavigation = null,
  onBackToLibrary,
}: ReaderScreenProps) {
  const { settings, setActiveBook, requestNavigation, isControlsVisible, setZenMode } =
    useReaderStore();
  const [toc, setToc] = useState<TableOfContentsItem[]>([]);
  const [hasCelebrated, setHasCelebrated] = useState<boolean>(false);
  const searchRunnerRef = useRef<BookSearchRunner | null>(null);
  const wasFullscreenRef = useRef<boolean>(false);

  const handleRegisterSearch = useCallback((runner: BookSearchRunner | null) => {
    searchRunnerRef.current = runner;
  }, []);

  // Sync active book session in store and clean up speech + session on exit or book switch
  useEffect(() => {
    stopReaderSpeech();
    setActiveBook(book);
    if (initialNavigation) {
      requestNavigation(initialNavigation);
    }
    return () => {
      stopReaderSpeech();
      setActiveBook(null);
    };
  }, [book, initialNavigation, requestNavigation, setActiveBook]);

  // Active reading time tracker with visibility & anti-double-tab lease lock (L4a)
  useEffect(() => {
    const tabId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    let lastActivityAt = Date.now();
    let pendingSeconds = 0;

    const markActivity = () => {
      lastActivityAt = Date.now();
    };

    const flushSeconds = () => {
      if (pendingSeconds <= 0) return;
      const toFlush = pendingSeconds;
      pendingSeconds = 0;
      addActiveReadingSeconds(book.id, getLocalDateKey(), toFlush).catch(() => {});
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') {
        flushSeconds();
        releaseReadingLease(tabId);
      } else {
        lastActivityAt = Date.now();
      }
    };

    window.addEventListener('pointerdown', markActivity, { passive: true });
    window.addEventListener('keydown', markActivity, { passive: true });
    window.addEventListener('scroll', markActivity, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const intervalId = window.setInterval(() => {
      const now = Date.now();
      const isVisible = document.visibilityState === 'visible';
      const hasLease = isVisible
        ? tryAcquireReadingLease({ tabId, bookId: book.id, now })
        : false;

      if (shouldCountReadingTick({ isVisible, now, lastActivityAt, hasLease })) {
        pendingSeconds += 1;
        if (pendingSeconds >= 5) {
          flushSeconds();
        }
      }
    }, 1000);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('pointerdown', markActivity);
      window.removeEventListener('keydown', markActivity);
      window.removeEventListener('scroll', markActivity);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      flushSeconds();
      releaseReadingLease(tabId);
    };
  }, [book.id]);

  // Sync browser Fullscreen API with Zen Mode (so mobile status bar restores on exit)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!settings.zenMode && document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }, [settings.zenMode]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleFullscreenChange = () => {
      const isFs = Boolean(document.fullscreenElement);
      if (isFs) {
        wasFullscreenRef.current = true;
      } else if (wasFullscreenRef.current) {
        wasFullscreenRef.current = false;
        if (useReaderStore.getState().settings.zenMode) {
          setZenMode(false);
        }
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [setZenMode]);

  // Prevent double scrollbars by locking document and body overflow
  useEffect(() => {
    const originalHtmlOverflow = document.documentElement.style.overflow;
    const originalBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    return () => {
      document.documentElement.style.overflow = originalHtmlOverflow;
      document.body.style.overflow = originalBodyOverflow;
    };
  }, []);

  const handleProgressUpdate = useCallback((current: number, total: number) => {
    if (total > 0 && current >= total && !hasCelebrated) {
      setHasCelebrated(true);
      confetti({
        particleCount: 80,
        spread: 60,
        origin: { y: 0.8 },
      });
    }
  }, [hasCelebrated]);

  const handleEpubLocationChange = useCallback((progress: number) => {
    if (progress >= 99 && !hasCelebrated) {
      setHasCelebrated(true);
      confetti({
        particleCount: 80,
        spread: 60,
        origin: { y: 0.8 },
      });
    }
  }, [hasCelebrated]);

  const handleSelectTocItem = useCallback(
    (href: string) => {
      if (book.format === 'epub') {
        requestNavigation({ format: 'epub', target: href });
      } else if (book.format === 'txt' || book.format === 'cbz' || book.format === 'mobi') {
        const page = parseInt(href, 10);
        if (Number.isFinite(page) && page >= 1) {
          requestNavigation({ format: book.format, page });
        }
      }
    },
    [book.format, requestNavigation]
  );

  const deskBackground =
    settings.theme === 'dark'
      ? 'radial-gradient(ellipse at 50% 25%, #131720, #090B0E 88%)'
      : settings.theme === 'sepia'
      ? 'radial-gradient(ellipse at 50% 25%, #EFE6D0, #DFD3B8 88%)'
      : 'radial-gradient(ellipse at 50% 25%, #F2F0EB, #E4E0D8 88%)';

  return (
    <div
      data-theme={settings.theme}
      data-accent={resolveColorTheme(settings.colorTheme)}
      className="fixed inset-0 h-[100dvh] w-screen overflow-hidden flex flex-col select-none"
      style={{
        background: deskBackground,
        color: 'var(--text-primary)',
      }}
    >
      <ReaderToolbar
        key={book.id}
        book={book}
        onBackToLibrary={onBackToLibrary}
        toc={toc}
        onSelectTocItem={handleSelectTocItem}
        searchRunnerRef={searchRunnerRef}
      />

      <main
        className={`flex-1 w-full h-full overflow-hidden relative flex items-center justify-center transition-all duration-300 ${
          settings.zenMode ? 'px-2 py-3 sm:px-6 sm:py-4' : 'px-3 pt-14 pb-16 sm:px-8 sm:pt-16 sm:pb-16'
        }`}
      >
        <ReaderErrorBoundary onBackToLibrary={onBackToLibrary}>
          <Suspense
            fallback={
              <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
                <div
                  className="w-10 h-10 border-3 border-t-transparent rounded-full animate-spin"
                  style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }}
                />
                <p className="text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Menyiapkan pembaca buku...
                </p>
              </div>
            }
          >
            {book.format === 'pdf' ? (
              <PdfReader
                book={book}
                onPageChange={handleProgressUpdate}
                onRegisterSearch={handleRegisterSearch}
              />
            ) : book.format === 'txt' || book.format === 'mobi' ? (
              <TxtReader
                book={book}
                onTocLoaded={setToc}
                onPageChange={handleProgressUpdate}
                onRegisterSearch={handleRegisterSearch}
              />
            ) : book.format === 'cbz' ? (
              <CbzReader
                book={book}
                onTocLoaded={setToc}
                onPageChange={handleProgressUpdate}
                onRegisterSearch={handleRegisterSearch}
              />
            ) : (
              <EpubReader
                book={book}
                onTocLoaded={setToc}
                onLocationChange={handleEpubLocationChange}
                onRegisterSearch={handleRegisterSearch}
              />
            )}
          </Suspense>
        </ReaderErrorBoundary>
      </main>

      {/* Floating Exit Zen Mode Pill (hidden whenever top controls are revealed) */}
      {settings.zenMode && !isControlsVisible && (
        <button
          type="button"
          onClick={() => setZenMode(false)}
          title="Keluar dari Zen Mode (Esc)"
          aria-label="Keluar dari Zen Mode"
          className="fixed right-4 z-30 flex items-center gap-1.5 px-3 py-1.5 rounded-full border shadow-lg text-xs font-semibold transition-all active:scale-95 cursor-pointer backdrop-blur-md"
          style={{
            bottom: 'max(1rem, env(safe-area-inset-bottom))',
            backgroundColor: 'var(--bg-surface-elevated)',
            borderColor: 'var(--border-color)',
            color: 'var(--text-primary)',
          }}
        >
          <Minimize2 className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
          <span>Keluar Zen</span>
        </button>
      )}
    </div>
  );
}
