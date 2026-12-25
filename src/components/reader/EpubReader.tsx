'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import type { Annotation, Book, HighlightColor, TableOfContentsItem } from '@/types/book';
import {
  getAnnotationsByBookId,
  removeAnnotation,
  saveAnnotation,
  updateAnnotation,
  updateBookProgress,
} from '@/lib/db';
import { HIGHLIGHT_COLORS } from '@/lib/reader/annotations';
import { normalizeTocItems } from '@/lib/reader/navigation';
import { sanitizeEpubArrayBuffer } from '@/lib/parsers/epubSanitizer';
import {
  searchEpubDocument,
  type BookSearchRunner,
  type EpubSearchableBook,
} from '@/lib/reader/search';
import { useReaderStore } from '@/lib/store/useReaderStore';
import { playPageTurnSound } from '@/lib/audio/soundEffects';
import SelectionPopover from './SelectionPopover';
import { isEditableTarget } from '@/lib/reader/shortcuts';
import RealisticBookStage, { type RealisticBookStageHandle } from './RealisticBookStage';
import { goeyToast } from 'goey-toast';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface EpubLocationEvent {
  start?: {
    cfi?: string;
    href?: string;
    displayed?: {
      page?: number;
      total?: number;
    };
  };
}

interface EpubContents {
  window?: Window;
}

interface EpubRendition {
  display: (target?: string) => Promise<unknown>;
  next: () => Promise<unknown>;
  prev: () => Promise<unknown>;
  spread: (mode: 'always' | 'none') => void;
  destroy: () => void;
  on: {
    (event: 'relocated', cb: (location: EpubLocationEvent) => void): void;
    (event: 'selected', cb: (cfiRange: string, contents: EpubContents) => void): void;
  };
  themes: {
    default: (styles: Record<string, Record<string, string>>) => void;
  };
  annotations: {
    highlight: (
      cfiRange: string,
      data?: Record<string, unknown>,
      cb?: () => void,
      className?: string,
      styles?: Record<string, string>
    ) => void;
    remove: (cfiRange: string, type: string) => void;
  };
}

interface EpubBookInstance extends EpubSearchableBook {
  ready: Promise<unknown>;
  getRange?: (cfiRange: string) => Promise<Range | null>;
  locations: {
    total: number;
    generate: (chars: number) => Promise<unknown>;
    percentageFromCfi: (cfi: string) => number;
    locationFromCfi?: (cfi: string) => number;
    cfiFromLocation?: (loc: number) => string;
  };
  loaded: {
    navigation: Promise<{ toc?: Array<{ id?: string; label?: string; href?: string; subitems?: unknown[] }> }>;
  };
  renderTo: (
    element: HTMLElement,
    options: {
      width: string;
      height: string;
      spread: 'always' | 'none';
      flow: string;
      manager?: 'default' | 'continuous';
    }
  ) => EpubRendition;
  destroy?: () => void;
}

interface EpubReaderProps {
  book: Book;
  onTocLoaded?: (toc: TableOfContentsItem[]) => void;
  onLocationChange?: (progressPercent: number, cfi: string) => void;
  onRegisterSearch?: (runner: BookSearchRunner | null) => void;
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

export default function EpubReader({
  book,
  onTocLoaded,
  onLocationChange,
  onRegisterSearch,
}: EpubReaderProps) {
  const viewerRef = useRef<HTMLDivElement>(null);
  const bookInstanceRef = useRef<EpubBookInstance | null>(null);
  const renditionRef = useRef<EpubRendition | null>(null);
  const bookStageRef = useRef<RealisticBookStageHandle>(null);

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
  const [totalLocations, setTotalLocations] = useState<number>(book.totalLocations || 100);
  const [currentPageNum, setCurrentPageNum] = useState<number | null>(null);
  const [totalPageCount, setTotalPageCount] = useState<number | null>(null);
  const [isJumpOpen, setIsJumpOpen] = useState<boolean>(false);
  const [jumpInput, setJumpInput] = useState<string>('');
  const [selectionDraft, setSelectionDraft] = useState<{
    existingId?: string;
    cfiRange: string;
    quote: string;
    color?: HighlightColor;
    note?: string;
  } | null>(null);
  const appliedHighlightCfisRef = useRef<Set<string>>(new Set());
  const currentChapterRef = useRef<string | null>(null);

  const {
    settings,
    readingMode,
    setCurrentCfi,
    currentChapterTitle,
    setCurrentChapterTitle,
    annotations,
    setAnnotations,
    navigationRequest,
    clearNavigationRequest,
    isControlsVisible,
  } = useReaderStore();

  const initialReadingModeRef = useRef(readingMode);
  const activeFlowRef = useRef<'paginated' | 'scrolled'>(
    readingMode === 'scroll' ? 'scrolled' : 'paginated'
  );
  const [renditionVersion, setRenditionVersion] = useState<number>(0);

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

    let bgColor = '#FFFFFF';
    let textColor = '#18181B';

    if (settings.theme === 'sepia') {
      bgColor = '#F5EEDB';
      textColor = '#261B11';
    } else if (settings.theme === 'dark') {
      bgColor = '#11141A';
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

  const mountRendition = useCallback(
    async (
      epubBook: EpubBookInstance,
      flowMode: 'paginated' | 'scrolled',
      spreadMode: 'always' | 'none',
      isCancelled: () => boolean
    ) => {
      if (!viewerRef.current) return;

      const rendition = epubBook.renderTo(viewerRef.current, {
        width: '100%',
        height: '100%',
        manager: flowMode === 'scrolled' ? 'continuous' : 'default',
        spread: flowMode === 'scrolled' ? 'none' : spreadMode,
        flow: flowMode,
      });

      renditionRef.current = rendition;
      activeFlowRef.current = flowMode;
      appliedHighlightCfisRef.current.clear();

      const startLocation = latestCfiRef.current ?? undefined;

      await rendition.display(startLocation);
      if (isCancelled()) return;

      setIsLoading(false);
      applyStylesRef.current();
      setRenditionVersion((v) => v + 1);

      rendition.on('relocated', (location) => {
        if (isCancelled()) return;
        const cfi = location?.start?.cfi;
        if (!cfi) return;

        latestCfiRef.current = cfi;
        setCurrentCfi(cfi);

        const chapterLabel = findChapterLabelByHref(
          tocItemsRef.current,
          location?.start?.href
        );
        currentChapterRef.current = chapterLabel;
        setCurrentChapterTitle(chapterLabel);

        let progress = latestProgressRef.current;
        if (locationsReadyRef.current && epubBook.locations.total > 0) {
          progress = Math.round(epubBook.locations.percentageFromCfi(cfi) * 100);
          latestProgressRef.current = progress;
          setCurrentProgress(progress);

          if (epubBook.locations.locationFromCfi) {
            const locIdx = epubBook.locations.locationFromCfi(cfi);
            const totalPages = epubBook.locations.total + 1;
            const pageNum = Math.min(totalPages, Math.max(1, (locIdx >= 0 ? locIdx : 0) + 1));
            setCurrentPageNum(pageNum);
            setTotalPageCount(totalPages);
          }
        } else if (location?.start?.displayed?.page && location?.start?.displayed?.total) {
          setCurrentPageNum(location.start.displayed.page);
          setTotalPageCount(location.start.displayed.total);
        }

        onLocationChangeRef.current?.(progress, cfi);
        updateBookProgress(book.id, progress, cfi);
      });

      rendition.on('selected', async (cfiRange, contents) => {
        if (isCancelled() || !cfiRange) return;
        let quote = contents?.window?.getSelection()?.toString().trim() || '';
        if (!quote && epubBook.getRange) {
          try {
            const range = await epubBook.getRange(cfiRange);
            quote = range?.toString().trim() || '';
          } catch {
            // ignore
          }
        }
        if (!quote) return;

        setSelectionDraft({
          cfiRange,
          quote,
        });
      });
    },
    [book.id, setCurrentCfi, setCurrentChapterTitle]
  );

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
        const rawArrayBuffer = await book.fileData.arrayBuffer();
        const arrayBuffer = await sanitizeEpubArrayBuffer(rawArrayBuffer);
        if (!isMounted) return;

        const epubBook = ePub(arrayBuffer) as unknown as EpubBookInstance;
        bookInstanceRef.current = epubBook;

        epubBook.ready
          .then(() => epubBook.locations.generate(1024))
          .then(() => {
            if (!isMounted) return;
            locationsReadyRef.current = true;
            const totalPages = Math.max(1, (epubBook.locations.total || 0) + 1);
            setTotalLocations(epubBook.locations.total || 100);
            setTotalPageCount(totalPages);
            const cfi = latestCfiRef.current;
            if (cfi && epubBook.locations.total > 0) {
              const computed = Math.round(epubBook.locations.percentageFromCfi(cfi) * 100);
              latestProgressRef.current = computed;
              setCurrentProgress(computed);
              if (epubBook.locations.locationFromCfi) {
                const locIdx = epubBook.locations.locationFromCfi(cfi);
                const pageNum = Math.min(totalPages, Math.max(1, (locIdx >= 0 ? locIdx : 0) + 1));
                setCurrentPageNum(pageNum);
              }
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

        const initMode = initialReadingModeRef.current;
        const initFlow: 'paginated' | 'scrolled' =
          initMode === 'scroll' ? 'scrolled' : 'paginated';
        const initSpread: 'always' | 'none' =
          initMode === 'two-page' ? 'always' : 'none';

        await mountRendition(epubBook, initFlow, initSpread, () => !isMounted);
      } catch (err) {
        console.error('Failed to initialize EPUB reader:', err);
        if (isMounted) setIsLoading(false);
      }
    }

    initEpub();

    const appliedCfis = appliedHighlightCfisRef.current;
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
      appliedCfis.clear();
      tocItemsRef.current = [];
    };
  }, [book.id, book.fileData, book.currentLocation, book.readingProgress, mountRendition]);

  // Load saved EPUB annotations from Dexie
  useEffect(() => {
    let cancelled = false;
    getAnnotationsByBookId(book.id).then((list) => {
      if (!cancelled) {
        setAnnotations(list);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [book.id, setAnnotations]);

  // Register in-book EPUB search runner once book is loaded
  useEffect(() => {
    if (!onRegisterSearch) return;
    if (isLoading || !bookInstanceRef.current) {
      onRegisterSearch(null);
      return;
    }

    const epubBook = bookInstanceRef.current;
    onRegisterSearch((query, options) =>
      searchEpubDocument(epubBook, tocItemsRef.current, query, options)
    );
    return () => {
      onRegisterSearch(null);
    };
  }, [isLoading, onRegisterSearch]);

  // Sync EPUB highlights to rendition.annotations
  useEffect(() => {
    const rendition = renditionRef.current;
    if (!rendition || isLoading) return;

    for (const oldCfi of appliedHighlightCfisRef.current) {
      try {
        rendition.annotations.remove(oldCfi, 'highlight');
      } catch {
        // ignore if view detached
      }
    }
    appliedHighlightCfisRef.current.clear();

    for (const ann of annotations) {
      if (ann.format !== 'epub' || !ann.cfiRange) continue;
      try {
        rendition.annotations.highlight(
          ann.cfiRange,
          { id: ann.id },
          () => {
            setSelectionDraft({
              existingId: ann.id,
              cfiRange: ann.cfiRange as string,
              quote: ann.quote,
              color: ann.color,
              note: ann.note,
            });
          },
          `lumina-epub-hl-${ann.color}`,
          {
            fill: HIGHLIGHT_COLORS[ann.color].epubFill,
            'fill-opacity': '0.45',
            'mix-blend-mode': settings.theme === 'dark' ? 'screen' : 'multiply',
          }
        );
        appliedHighlightCfisRef.current.add(ann.cfiRange);
      } catch (e) {
        console.debug('Failed to render EPUB highlight:', e);
      }
    }
  }, [annotations, isLoading, settings.theme, renditionVersion]);

  const handleSaveEpubAnnotation = async (color: HighlightColor, note?: string) => {
    if (!selectionDraft) return;
    const now = Date.now();

    if (selectionDraft.existingId) {
      await updateAnnotation(selectionDraft.existingId, { color, note });
      const updated = await getAnnotationsByBookId(book.id);
      setAnnotations(updated);
      goeyToast.success('Catatan diperbarui');
    } else {
      const newAnnotation: Annotation = {
        id: 'ann-' + now + '-' + Math.random().toString(36).slice(2, 6),
        bookId: book.id,
        format: 'epub',
        color,
        quote: selectionDraft.quote,
        note,
        chapterLabel: currentChapterRef.current || 'Isi Buku',
        cfiRange: selectionDraft.cfiRange,
        createdAt: now,
        updatedAt: now,
      };
      await saveAnnotation(newAnnotation);
      const updated = await getAnnotationsByBookId(book.id);
      setAnnotations(updated);
      goeyToast.success('Sorotan disimpan', {
        description: newAnnotation.chapterLabel,
      });
    }

    setSelectionDraft(null);
  };

  const handleDeleteEpubAnnotation = async () => {
    if (!selectionDraft?.existingId) return;
    await removeAnnotation(selectionDraft.existingId);
    const updated = await getAnnotationsByBookId(book.id);
    setAnnotations(updated);
    setSelectionDraft(null);
    goeyToast.info('Sorotan dihapus');
  };

  // Re-apply visual styles without reloading EPUB
  useEffect(() => {
    applyStyles();
  }, [applyStyles]);

  // Update reading mode (paginated / two-page / continuous scroll) without reloading EPUB file
  useEffect(() => {
    const epubBook = bookInstanceRef.current;
    const rendition = renditionRef.current;
    if (!epubBook || !rendition || isLoading) return;

    const desiredFlow: 'paginated' | 'scrolled' =
      readingMode === 'scroll' ? 'scrolled' : 'paginated';
    const desiredSpread: 'always' | 'none' =
      readingMode === 'two-page' ? 'always' : 'none';

    if (activeFlowRef.current === desiredFlow) {
      try {
        rendition.spread(desiredSpread);
        applyStylesRef.current();
      } catch (e) {
        console.debug('Failed to update EPUB spread mode:', e);
      }
      return;
    }

    let cancelled = false;
    try {
      rendition.destroy();
    } catch {
      // ignore
    }
    renditionRef.current = null;

    mountRendition(epubBook, desiredFlow, desiredSpread, () => cancelled).catch((e) => {
      console.debug('Failed to switch EPUB flow mode:', e);
    });

    return () => {
      cancelled = true;
    };
  }, [readingMode, isLoading, mountRendition]);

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

  const handleCommitTurn = useCallback(
    (dir: 1 | -1) => {
      if (!renditionRef.current) return;
      if (dir === 1) {
        renditionRef.current.next();
      } else {
        renditionRef.current.prev();
      }
    },
    []
  );

  const handleNext = useCallback(() => {
    if (!renditionRef.current) return;
    if (readingMode === 'scroll') {
      renditionRef.current.next();
    } else if (bookStageRef.current) {
      bookStageRef.current.triggerTurn(1);
    } else {
      if (settings.soundEffects) playPageTurnSound();
      renditionRef.current.next();
    }
  }, [readingMode, settings.soundEffects]);

  const handlePrev = useCallback(() => {
    if (!renditionRef.current) return;
    if (readingMode === 'scroll') {
      renditionRef.current.prev();
    } else if (bookStageRef.current) {
      bookStageRef.current.triggerTurn(-1);
    } else {
      if (settings.soundEffects) playPageTurnSound();
      renditionRef.current.prev();
    }
  }, [readingMode, settings.soundEffects]);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;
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
      <div className="relative w-full max-w-5xl mx-auto px-2 sm:px-8 py-3 sm:py-4 flex items-center justify-center">
        {readingMode === 'scroll' ? (
          /* Continuous Vertical Scroll Mode: flat container, no page-turn effects */
          <div className="relative w-full max-w-3xl h-[80dvh] flex items-center justify-center">
            <div
              ref={viewerRef}
              className="relative w-full h-full rounded-md border overflow-hidden transition-all duration-300"
              style={{
                backgroundColor:
                  settings.theme === 'sepia'
                    ? '#F5EEDB'
                    : settings.theme === 'dark'
                    ? '#11141A'
                    : '#FFFFFF',
                borderColor: 'var(--border-color)',
                boxShadow: getPageBoxShadow(),
              }}
            />
          </div>
        ) : (
          <div className="relative inline-flex items-center justify-center">
            <button
              onClick={handlePrev}
              aria-label="Sebelumnya"
              className="hidden md:flex absolute left-[-60px] top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-2xl items-center justify-center border shadow-md transition-all active:scale-95 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface-elevated)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <ChevronLeft className="w-6 h-6" />
            </button>

            <RealisticBookStage
              ref={bookStageRef}
              theme={settings.theme}
              animationMode={settings.pageTurnAnimation}
              soundEnabled={settings.soundEffects}
              progressRatio={currentProgress / 100}
              totalItems={totalLocations}
              canTurnNext={true}
              canTurnPrev={true}
              isInteractionBlocked={Boolean(selectionDraft)}
              onCommitTurn={handleCommitTurn}
            >
              {/* EPUB iframe container: portrait proportion for single page, wide spread for two-page */}
              <div
                ref={viewerRef}
                className={`relative h-[76dvh] sm:h-[78dvh] max-h-[820px] rounded-md border overflow-hidden transition-all duration-300 ${
                  readingMode === 'two-page'
                    ? 'w-[min(92vw,920px)]'
                    : 'w-[min(86vw,calc(76dvh*0.7))] sm:w-[min(80vw,560px,calc(78dvh*0.7))]'
                }`}
                style={{
                  backgroundColor:
                    settings.theme === 'sepia'
                      ? '#F5EEDB'
                      : settings.theme === 'dark'
                      ? '#11141A'
                      : '#FFFFFF',
                  borderColor: 'var(--border-color)',
                }}
              />
            </RealisticBookStage>

            <button
              onClick={handleNext}
              aria-label="Selanjutnya"
              className="hidden md:flex absolute right-[-60px] top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-2xl items-center justify-center border shadow-md transition-all active:scale-95 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface-elevated)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          </div>
        )}
      </div>

      {/* Bottom Progress Indicator + Mobile Nav - Hides in Zen Mode */}
      <div
        className={`fixed bottom-4 z-20 flex items-center gap-2 px-2.5 py-1 rounded-2xl border text-xs font-bold shadow-md backdrop-blur-md transition-all duration-300 ${
          isControlsVisible ? 'translate-y-0 opacity-100' : 'translate-y-16 opacity-0 pointer-events-none'
        }`}
        style={{
          backgroundColor: 'var(--bg-surface-elevated)',
          borderColor: 'var(--border-color)',
          color: 'var(--text-primary)',
          bottom: 'max(0.75rem, env(safe-area-inset-bottom))',
        }}
      >
        <button
          onClick={handlePrev}
          aria-label="Halaman Sebelumnya"
          className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10 active:scale-90"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            if (!locationsReadyRef.current || !totalPageCount) return;
            setJumpInput(String(currentPageNum ?? 1));
            setIsJumpOpen((prev) => !prev);
          }}
          title={
            totalPageCount !== null
              ? 'Klik untuk melompat ke halaman tertentu'
              : 'Menghitung total halaman...'
          }
          className="flex items-center gap-2 px-2.5 py-1 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          {currentPageNum !== null && totalPageCount !== null ? (
            <>
              <span className="font-mono tabular-nums font-bold">
                Hal. {currentPageNum} / {totalPageCount}
              </span>
              <span style={{ color: 'var(--border-color)' }}>·</span>
            </>
          ) : (
            <span style={{ color: 'var(--text-muted)' }}>Progres:</span>
          )}
          <span className="font-mono tabular-nums" style={{ color: 'var(--accent)' }}>
            {currentProgress}%
          </span>
        </button>
        <button
          onClick={handleNext}
          aria-label="Halaman Selanjutnya"
          className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10 active:scale-90"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Quick Jump to Page Popover */}
      {isJumpOpen && totalPageCount && (
        <div
          className="fixed bottom-16 left-1/2 -translate-x-1/2 z-30 p-3 rounded-2xl border shadow-xl backdrop-blur-md flex items-center gap-2"
          style={{
            backgroundColor: 'var(--bg-surface-elevated)',
            borderColor: 'var(--border-color)',
            color: 'var(--text-primary)',
          }}
        >
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = parseInt(jumpInput, 10);
              const epubBook = bookInstanceRef.current;
              const rendition = renditionRef.current;
              if (
                Number.isFinite(parsed) &&
                parsed >= 1 &&
                parsed <= totalPageCount &&
                epubBook?.locations.cfiFromLocation &&
                rendition
              ) {
                const targetCfi = epubBook.locations.cfiFromLocation(parsed - 1);
                if (targetCfi) {
                  rendition.display(targetCfi);
                }
                setIsJumpOpen(false);
              }
            }}
          >
            <label className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              Ke Hal.
            </label>
            <input
              type="number"
              min={1}
              max={totalPageCount}
              value={jumpInput}
              onChange={(e) => setJumpInput(e.target.value)}
              autoFocus
              className="w-20 px-2 py-1 rounded-lg border text-xs font-mono focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-primary)',
              }}
            />
            <span className="text-xs font-mono" style={{ color: 'var(--text-muted)' }}>
              / {totalPageCount}
            </span>
            <button
              type="submit"
              className="px-2.5 py-1 rounded-lg text-xs font-semibold text-white cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              Buka
            </button>
          </form>
        </div>
      )}

      {/* Selection / Annotation Popover */}
      {selectionDraft && (
        <SelectionPopover
          quote={selectionDraft.quote}
          bookTitle={book.title}
          author={book.author}
          locationLabel={currentChapterTitle || undefined}
          initialColor={selectionDraft.color}
          initialNote={selectionDraft.note}
          isEditingExisting={Boolean(selectionDraft.existingId)}
          onCopy={async () => {
            try {
              await navigator.clipboard.writeText(selectionDraft.quote);
              goeyToast.success('Teks disalin');
            } catch {
              goeyToast.error('Gagal menyalin teks');
            }
            setSelectionDraft(null);
          }}
          onSave={handleSaveEpubAnnotation}
          onDelete={selectionDraft.existingId ? handleDeleteEpubAnnotation : undefined}
          onClose={() => setSelectionDraft(null)}
        />
      )}
    </div>
  );
}
