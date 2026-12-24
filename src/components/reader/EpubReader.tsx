'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import type { Book, TableOfContentsItem } from '@/types/book';
import { updateBookProgress } from '@/lib/db';
import { normalizeTocItems } from '@/lib/reader/navigation';
import { useReaderStore } from '@/lib/store/useReaderStore';
import { playPageTurnSound } from '@/lib/audio/soundEffects';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface EpubLocationEvent {
  start?: {
    cfi?: string;
    href?: string;
  };
}

interface EpubRendition {
  display: (target?: string) => Promise<unknown>;
  next: () => Promise<unknown>;
  prev: () => Promise<unknown>;
  spread: (mode: 'always' | 'none') => void;
  destroy: () => void;
  on: (event: 'relocated', cb: (location: EpubLocationEvent) => void) => void;
  themes: {
    default: (styles: Record<string, Record<string, string>>) => void;
  };
}

interface EpubBookInstance {
  ready: Promise<unknown>;
  locations: {
    total: number;
    generate: (chars: number) => Promise<unknown>;
    percentageFromCfi: (cfi: string) => number;
  };
  loaded: {
    navigation: Promise<{ toc?: Array<{ id?: string; label?: string; href?: string; subitems?: unknown[] }> }>;
  };
  renderTo: (
    element: HTMLElement,
    options: { width: string; height: string; spread: 'always' | 'none'; flow: string }
  ) => EpubRendition;
  destroy?: () => void;
}

interface EpubReaderProps {
  book: Book;
  onTocLoaded?: (toc: TableOfContentsItem[]) => void;
  onLocationChange?: (progressPercent: number, cfi: string) => void;
}

function findChapterLabelByHref(
  items: TableOfContentsItem[],
  href?: string
): string | null {
  if (!href) return null;
  const cleanHref = href.split('#')[0];
  for (const item of items) {
    const itemBase = item.href.split('#')[0];
    if (item.href === href || itemBase === cleanHref || cleanHref.endsWith(itemBase)) {
      return item.label;
    }
    if (item.subitems?.length) {
      const nested = findChapterLabelByHref(item.subitems, href);
      if (nested) return nested;
    }
  }
  return null;
}

export default function EpubReader({ book, onTocLoaded, onLocationChange }: EpubReaderProps) {
  const viewerRef = useRef<HTMLDivElement>(null);
  const bookInstanceRef = useRef<EpubBookInstance | null>(null);
  const renditionRef = useRef<EpubRendition | null>(null);

  const onTocLoadedRef = useRef(onTocLoaded);
  const onLocationChangeRef = useRef(onLocationChange);
  const tocItemsRef = useRef<TableOfContentsItem[]>([]);
  const locationsReadyRef = useRef<boolean>(false);
  const latestCfiRef = useRef<string | null>(
    typeof book.currentLocation === 'string' && book.currentLocation.length > 0
      ? book.currentLocation
      : null
  );
  const latestProgressRef = useRef<number>(book.readingProgress || 0);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [currentProgress, setCurrentProgress] = useState<number>(book.readingProgress || 0);

  const {
    settings,
    setCurrentCfi,
    setCurrentChapterTitle,
    navigationRequest,
    clearNavigationRequest,
    isControlsVisible,
  } = useReaderStore();

  const initialTwoPageSpreadRef = useRef<boolean>(settings.twoPageSpread);

  useEffect(() => {
    onTocLoadedRef.current = onTocLoaded;
  }, [onTocLoaded]);

  useEffect(() => {
    onLocationChangeRef.current = onLocationChange;
  }, [onLocationChange]);

  // Apply Theme & Font Styles with WCAG AAA Contrast
  const applyStyles = useCallback(() => {
    const rendition = renditionRef.current;
    if (!rendition) return;

    let bgColor = '#FAF9F6';
    let textColor = '#1C1917';

    if (settings.theme === 'sepia') {
      bgColor = '#F5EEDB';
      textColor = '#261B11';
    } else if (settings.theme === 'dark') {
      bgColor = '#0C0C0E';
      textColor = '#F4F4F5';
    }

    let fontFamily = '"Charter", "Bitstream Charter", "Iowan Old Style", Georgia, serif';
    if (settings.fontFamily === 'sans') {
      fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    } else if (settings.fontFamily === 'mono') {
      fontFamily = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    }

    rendition.themes.default({
      body: {
        background: `${bgColor} !important`,
        color: `${textColor} !important`,
        'font-family': `${fontFamily} !important`,
        'font-size': `${settings.fontSize}px !important`,
        'line-height': `${settings.lineHeight || 1.75} !important`,
        padding: '0 32px !important',
      },
      p: {
        'font-family': `${fontFamily} !important`,
        'line-height': `${settings.lineHeight || 1.75} !important`,
        'margin-bottom': '1.25em !important',
      },
      'h1, h2, h3, h4': {
        color: `${textColor} !important`,
        'font-family': `${fontFamily} !important`,
        'font-weight': 'bold !important',
      },
      a: {
        color: settings.theme === 'dark' ? '#FBBF24 !important' : '#B45309 !important',
      },
    });
  }, [settings.theme, settings.fontFamily, settings.fontSize, settings.lineHeight]);

  const applyStylesRef = useRef(applyStyles);
  useEffect(() => {
    applyStylesRef.current = applyStyles;
  }, [applyStyles]);

  // Initialize EPUB only when book identity/data changes (never on theme/font/settings changes)
  useEffect(() => {
    let isMounted = true;
    locationsReadyRef.current = false;
    latestCfiRef.current =
      typeof book.currentLocation === 'string' && book.currentLocation.length > 0
        ? book.currentLocation
        : null;
    latestProgressRef.current = book.readingProgress || 0;

    async function initEpub() {
      setIsLoading(true);
      try {
        const ePub = (await import('epubjs')).default;
        const arrayBuffer = await book.fileData.arrayBuffer();
        if (!isMounted) return;

        const epubBook = ePub(arrayBuffer) as unknown as EpubBookInstance;
        bookInstanceRef.current = epubBook;

        epubBook.ready
          .then(() => epubBook.locations.generate(1024))
          .then(() => {
            if (!isMounted) return;
            locationsReadyRef.current = true;
            const cfi = latestCfiRef.current;
            if (cfi && epubBook.locations.total > 0) {
              const computed = Math.round(epubBook.locations.percentageFromCfi(cfi) * 100);
              latestProgressRef.current = computed;
              setCurrentProgress(computed);
              onLocationChangeRef.current?.(computed, cfi);
              updateBookProgress(book.id, computed, cfi);
            }
          })
          .catch((err) => {
            console.debug('EPUB locations generation skipped:', err);
          });

        epubBook.loaded.navigation
          .then((nav) => {
            if (!isMounted) return;
            const formattedToc = normalizeTocItems(nav?.toc ?? []);
            tocItemsRef.current = formattedToc;
            onTocLoadedRef.current?.(formattedToc);
          })
          .catch((err) => {
            console.debug('EPUB TOC loading skipped:', err);
          });

        if (viewerRef.current) {
          const rendition = epubBook.renderTo(viewerRef.current, {
            width: '100%',
            height: '100%',
            spread: initialTwoPageSpreadRef.current ? 'always' : 'none',
            flow: 'paginated',
          });

          renditionRef.current = rendition;

          const startLocation = latestCfiRef.current ?? undefined;

          await rendition.display(startLocation);
          if (isMounted) {
            setIsLoading(false);
            applyStylesRef.current();
          }

          rendition.on('relocated', (location) => {
            if (!isMounted) return;
            const cfi = location?.start?.cfi;
            if (!cfi) return;

            latestCfiRef.current = cfi;
            setCurrentCfi(cfi);

            const chapterLabel = findChapterLabelByHref(
              tocItemsRef.current,
              location?.start?.href
            );
            setCurrentChapterTitle(chapterLabel);

            let progress = latestProgressRef.current;
            if (locationsReadyRef.current && epubBook.locations.total > 0) {
              progress = Math.round(epubBook.locations.percentageFromCfi(cfi) * 100);
              latestProgressRef.current = progress;
              setCurrentProgress(progress);
            }

            onLocationChangeRef.current?.(progress, cfi);
            updateBookProgress(book.id, progress, cfi);
          });
        }
      } catch (err) {
        console.error('Failed to initialize EPUB reader:', err);
        if (isMounted) setIsLoading(false);
      }
    }

    initEpub();

    return () => {
      isMounted = false;
      if (renditionRef.current) {
        try {
          renditionRef.current.destroy();
        } catch (e) {
          console.debug('Error destroying rendition:', e);
        }
        renditionRef.current = null;
      }
      if (bookInstanceRef.current?.destroy) {
        try {
          bookInstanceRef.current.destroy();
        } catch (e) {
          console.debug('Error destroying epubBook:', e);
        }
        bookInstanceRef.current = null;
      }
    };
  }, [book.id, book.fileData, book.currentLocation, book.readingProgress, setCurrentCfi, setCurrentChapterTitle]);

  // Re-apply visual styles without reloading EPUB
  useEffect(() => {
    applyStyles();
  }, [applyStyles]);

  // Update spread mode without reloading EPUB
  useEffect(() => {
    if (renditionRef.current) {
      try {
        renditionRef.current.spread(settings.twoPageSpread ? 'always' : 'none');
        applyStylesRef.current();
      } catch (e) {
        console.debug('Failed to update EPUB spread mode:', e);
      }
    }
  }, [settings.twoPageSpread]);

  // Handle unified navigation requests (TOC, Bookmarks, and future Search)
  useEffect(() => {
    if (!navigationRequest || navigationRequest.target.format !== 'epub') return;
    const rendition = renditionRef.current;
    if (!rendition) return;

    const target = navigationRequest.target.target;
    clearNavigationRequest(navigationRequest.id);

    rendition.display(target).catch((err) => {
      console.error('Failed to navigate EPUB to target:', target, err);
    });
  }, [navigationRequest, clearNavigationRequest]);

  const handleNext = useCallback(() => {
    if (renditionRef.current) {
      if (settings.soundEffects) playPageTurnSound();
      renditionRef.current.next();
    }
  }, [settings.soundEffects]);

  const handlePrev = useCallback(() => {
    if (renditionRef.current) {
      if (settings.soundEffects) playPageTurnSound();
      renditionRef.current.prev();
    }
  }, [settings.soundEffects]);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        handlePrev();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleNext, handlePrev]);

  const getPageBoxShadow = () => {
    if (settings.theme === 'dark') {
      return '0 20px 50px -10px rgba(0, 0, 0, 0.9), 0 0 1px rgba(255, 255, 255, 0.15)';
    }
    if (settings.theme === 'sepia') {
      return '2px 2px 0 #D9CDB0, 4px 4px 0 #CFC3A4, 0 20px 35px -10px rgba(45, 30, 15, 0.15)';
    }
    return '2px 2px 0 #E6E2D8, 4px 4px 0 #DED9CD, 0 20px 35px -10px rgba(0, 0, 0, 0.1)';
  };

  return (
    <div className="relative flex flex-col items-center justify-center w-full min-h-[calc(100vh-80px)] select-none">
      {/* Dark Mode Ambient Spotlight Effect */}
      {settings.theme === 'dark' && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 50% 45%, rgba(245, 158, 11, 0.05) 0%, rgba(12, 12, 14, 0) 70%)',
          }}
        />
      )}

      {isLoading && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-inherit animate-pulse">
          <div
            className="w-10 h-10 border-3 border-t-transparent rounded-full animate-spin"
            style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }}
          />
          <p className="text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Menyiapkan halaman e-book...
          </p>
        </div>
      )}

      {/* Reader Container */}
      <div className="relative w-full max-w-3xl h-[82vh] mx-auto px-4 sm:px-8 py-4 flex items-center justify-center">
        <button
          onClick={handlePrev}
          aria-label="Sebelumnya"
          className="hidden md:flex absolute -left-12 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-2xl items-center justify-center border shadow-md transition-all active:scale-95"
          style={{
            backgroundColor: 'var(--bg-surface-elevated)',
            borderColor: 'var(--border-color)',
            color: 'var(--text-primary)',
          }}
        >
          <ChevronLeft className="w-6 h-6" />
        </button>

        {/* Stacked Pages Edge Depth on the right */}
        <div
          className="absolute right-5 sm:right-9 top-6 bottom-6 w-2.5 rounded-r-sm pointer-events-none transition-colors"
          style={{
            backgroundColor: settings.theme === 'dark' ? '#27272A' : '#EFECE4',
            boxShadow: 'inset -1px 0 2px rgba(0,0,0,0.15)',
          }}
        />

        {/* EPUB iframe container */}
        <div
          ref={viewerRef}
          className="relative w-full h-full rounded-md border overflow-hidden transition-all duration-300"
          style={{
            backgroundColor:
              settings.theme === 'sepia'
                ? '#F5EEDB'
                : settings.theme === 'dark'
                ? '#101012'
                : '#FAF9F6',
            borderColor: 'var(--border-color)',
            boxShadow: getPageBoxShadow(),
          }}
        >
          {/* Ribbon Bookmark Accent */}
          <div
            className="absolute top-0 right-8 w-4 h-8 z-20 pointer-events-none shadow-sm rounded-b-xs"
            style={{
              backgroundColor: 'var(--accent)',
            }}
          />

          {/* Book Spine crease & shadow on left */}
          <div className="absolute inset-y-0 left-0 w-6 pointer-events-none bg-gradient-to-r from-black/20 via-black/5 to-transparent z-10" />
        </div>

        <button
          onClick={handleNext}
          aria-label="Selanjutnya"
          className="hidden md:flex absolute -right-12 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-2xl items-center justify-center border shadow-md transition-all active:scale-95"
          style={{
            backgroundColor: 'var(--bg-surface-elevated)',
            borderColor: 'var(--border-color)',
            color: 'var(--text-primary)',
          }}
        >
          <ChevronRight className="w-6 h-6" />
        </button>
      </div>

      {/* Bottom Progress Indicator + Mobile Nav - Hides in Zen Mode */}
      <div
        className={`fixed bottom-4 z-20 flex items-center gap-3 px-3.5 py-1.5 rounded-2xl border text-xs font-bold shadow-md backdrop-blur-md transition-all duration-300 ${
          isControlsVisible ? 'translate-y-0 opacity-100' : 'translate-y-16 opacity-0 pointer-events-none'
        }`}
        style={{
          backgroundColor: 'var(--bg-surface-elevated)',
          borderColor: 'var(--border-color)',
          color: 'var(--text-primary)',
          bottom: 'max(1rem, env(safe-area-inset-bottom))',
        }}
      >
        <button
          onClick={handlePrev}
          aria-label="Halaman Sebelumnya"
          className="md:hidden p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 active:scale-90"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="flex items-center gap-1.5 px-1">
          <span style={{ color: 'var(--text-muted)' }}>Progres:</span>
          <span className="font-mono tabular-nums" style={{ color: 'var(--accent)' }}>{currentProgress}%</span>
        </div>
        <button
          onClick={handleNext}
          aria-label="Halaman Selanjutnya"
          className="md:hidden p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 active:scale-90"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
