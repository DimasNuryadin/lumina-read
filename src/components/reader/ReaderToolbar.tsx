'use client';

import React, { useState, useEffect, useRef } from 'react';
import type {
  Book,
  Bookmark,
  BookSearchResult,
  HighlightColor,
  TableOfContentsItem,
} from '@/types/book';
import type { BookSearchRunner, SearchProgress } from '@/lib/reader/search';
import { useReaderStore } from '@/lib/store/useReaderStore';
import { COLOR_THEMES, resolveColorTheme } from '@/lib/theme/colorThemes';
import {
  addBookmark,
  getAnnotationsByBookId,
  getBookmarksByBookId,
  removeAnnotation,
  removeBookmark,
  updateAnnotation,
} from '@/lib/db';
import {
  HIGHLIGHT_COLORS,
  HIGHLIGHT_COLOR_LIST,
  annotationToNavigationTarget,
  filterAnnotations,
  getAnnotationChapterLabel,
  getAnnotationChapters,
} from '@/lib/reader/annotations';
import {
  bookmarkToNavigationTarget,
  findBookmarkAtCurrentLocation,
} from '@/lib/reader/navigation';
import { positionEntryToNavigationTarget } from '@/lib/reader/positionHistory';
import { READER_SHORTCUTS_LIST, resolveReaderShortcut } from '@/lib/reader/shortcuts';
import AiReaderModal from './AiReaderModal';
import { goeyToast } from 'goey-toast';
import {
  ArrowLeft,
  Settings,
  Bookmark as BookmarkIcon,
  List,
  Sun,
  Moon,
  Coffee,
  Volume2,
  VolumeX,
  Minimize2,
  Maximize2,
  Trash2,
  X,
  Sparkles,
  Lamp,
  BookOpen,
  FileText,
  Highlighter,
  Pencil,
  Search,
  ChevronUp,
  ChevronDown,
  Undo2,
  AlertCircle,
  History,
  Keyboard,
  Bot,
} from 'lucide-react';

interface ReaderToolbarProps {
  book: Book;
  onBackToLibrary: () => void;
  toc?: TableOfContentsItem[];
  onSelectTocItem?: (href: string) => void;
  searchRunnerRef?: React.RefObject<BookSearchRunner | null>;
}

export default function ReaderToolbar({
  book,
  onBackToLibrary,
  toc = [],
  onSelectTocItem,
  searchRunnerRef,
}: ReaderToolbarProps) {
  const {
    settings,
    setTheme,
    setColorTheme,
    setFontSize,
    setFontFamily,
    setPageTurnAnimation,
    setPdfDarkModeStyle,
    toggleSoundEffects,
    toggleZenMode,
    isControlsVisible,
    setIsControlsVisible,
    currentPage,
    currentCfi,
    currentChapterTitle,
    annotations,
    setAnnotations,
    requestNavigation,
    preSearchLocation,
    savePreSearchLocationIfEmpty,
    returnToPreSearchLocation,
    clearPreSearchLocation,
    readingMode,
    setReadingMode,
    pdfFitMode,
    setPdfFitMode,
    pdfCropMode,
    setPdfCropMode,
    manualCropInsets,
    setManualCropInsets,
    resetPdfCrop,
    positionHistory,
    isSidebarOpen,
    setSidebarOpen,
    activeSidebarTab,
    setActiveSidebarTab,
    isPdfReflow,
    togglePdfReflow,
  } = useReaderStore();

  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [isShortcutHelpOpen, setIsShortcutHelpOpen] = useState<boolean>(false);
  const [isAiReaderModalOpen, setIsAiReaderModalOpen] = useState<boolean>(false);
  const [annotationColorFilter, setAnnotationColorFilter] = useState<HighlightColor | 'all'>('all');
  const [annotationChapterFilter, setAnnotationChapterFilter] = useState<string>('all');
  const [editingAnnotationId, setEditingAnnotationId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState<string>('');
  const [editingColor, setEditingColor] = useState<HighlightColor>('amber');

  // In-book search state (P3)
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<BookSearchResult[]>([]);
  const [activeSearchIndex, setActiveSearchIndex] = useState<number>(-1);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [searchProgress, setSearchProgress] = useState<SearchProgress | null>(null);
  const [searchHasText, setSearchHasText] = useState<boolean>(true);
  const [hasSearched, setHasSearched] = useState<boolean>(false);
  const searchAbortRef = useRef<AbortController | null>(null);

  // Update search query and immediately clear results if empty (avoids setState in effect)
  const handleSearchQueryChange = (nextQuery: string) => {
    setSearchQuery(nextQuery);
    if (!nextQuery.trim()) {
      searchAbortRef.current?.abort();
      searchAbortRef.current = null;
      setSearchResults([]);
      setActiveSearchIndex(-1);
      setIsSearching(false);
      setSearchProgress(null);
      setSearchHasText(true);
      setHasSearched(false);
    }
  };

  // Run debounced chunked search and cancel previous search when query changes
  useEffect(() => {
    const trimmed = searchQuery.trim();
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;

    if (!trimmed) return;

    const runner = searchRunnerRef?.current;
    if (!runner) return;

    const controller = new AbortController();
    searchAbortRef.current = controller;

    const timer = setTimeout(async () => {
      if (controller.signal.aborted) return;
      setIsSearching(true);
      setHasSearched(false);
      setSearchProgress(null);
      setSearchResults([]);
      setActiveSearchIndex(-1);

      try {
        const outcome = await runner(trimmed, {
          signal: controller.signal,
          onProgress: (p) => {
            if (!controller.signal.aborted) {
              setSearchProgress(p);
            }
          },
          onPartialResults: (partial) => {
            if (!controller.signal.aborted) {
              setSearchResults(partial);
            }
          },
        });

        if (controller.signal.aborted || outcome.cancelled) return;
        setSearchResults(outcome.results);
        setSearchHasText(outcome.hasSelectableText);
        setActiveSearchIndex(outcome.results.length > 0 ? 0 : -1);
        setHasSearched(true);
      } catch (err) {
        if (!controller.signal.aborted) {
          console.error('Book search error:', err);
          setHasSearched(true);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, searchRunnerRef]);

  const navigateToSearchResult = (index: number) => {
    const targetResult = searchResults[index];
    if (!targetResult) return;
    savePreSearchLocationIfEmpty();
    setActiveSearchIndex(index);
    requestNavigation(targetResult.target);
  };

  const handleNextSearchResult = () => {
    if (searchResults.length === 0) return;
    const nextIdx = activeSearchIndex < 0 ? 0 : (activeSearchIndex + 1) % searchResults.length;
    navigateToSearchResult(nextIdx);
  };

  const handlePrevSearchResult = () => {
    if (searchResults.length === 0) return;
    const prevIdx =
      activeSearchIndex <= 0 ? searchResults.length - 1 : activeSearchIndex - 1;
    navigateToSearchResult(prevIdx);
  };

  // Load Bookmarks for current book
  const refreshBookmarks = React.useCallback(async () => {
    const list = await getBookmarksByBookId(book.id);
    setBookmarks(list);
  }, [book.id]);

  useEffect(() => {
    let cancelled = false;
    getBookmarksByBookId(book.id).then((list) => {
      if (!cancelled) {
        setBookmarks(list);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [book.id]);

  const currentBookmark = findBookmarkAtCurrentLocation(
    book.format,
    bookmarks,
    currentPage,
    currentCfi
  );
  const isBookmarkedCurrent = Boolean(currentBookmark);

  // Handle Add / Remove Bookmark
  const handleToggleBookmark = async () => {
    if (currentBookmark) {
      await removeBookmark(currentBookmark.id);
      goeyToast.info('Bookmark Dihapus', {
        description:
          book.format === 'pdf' || book.format === 'txt' || book.format === 'cbz' || book.format === 'mobi'
            ? `Tanda halaman ${currentPage} telah dihapus.`
            : `Penanda "${currentBookmark.title}" telah dihapus.`,
      });
    } else {
      if (book.format === 'epub' && !currentCfi) {
        goeyToast.info('Lokasi belum siap', {
          description: 'Tunggu sebentar hingga halaman EPUB selesai dimuat.',
        });
        return;
      }

      const location =
        book.format === 'pdf' || book.format === 'txt' || book.format === 'cbz' || book.format === 'mobi'
          ? currentPage
          : (currentCfi as string);
      const title =
        book.format === 'pdf' || book.format === 'txt' || book.format === 'cbz' || book.format === 'mobi'
          ? `Halaman ${currentPage}`
          : currentChapterTitle || 'Penanda EPUB';

      const newBookmark: Bookmark = {
        id: 'bm-' + Date.now(),
        bookId: book.id,
        location,
        title,
        createdAt: Date.now(),
      };
      await addBookmark(newBookmark);
      goeyToast.success('Bookmark Ditambahkan!', {
        description: `${title} tersimpan di penanda buku.`,
        showProgress: true,
      });
    }
    refreshBookmarks();
  };

  const handleToggleZen = () => {
    if (!settings.zenMode) {
      toggleZenMode();
      goeyToast('Zen Mode Diaktifkan', {
        description: 'Layar bebas gangguan. Tekan Esc untuk keluar.',
        showProgress: true,
      });
      if (typeof document !== 'undefined' && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } else {
      toggleZenMode();
      goeyToast.info('Keluar dari Zen Mode');
      if (typeof document !== 'undefined' && document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    }
  };

  // Keep controls hidden in Zen Mode until user explicitly taps center or exits Zen Mode
  useEffect(() => {
    if (!settings.zenMode) {
      setIsControlsVisible(true);
    } else {
      setIsControlsVisible(false);
    }
  }, [settings.zenMode, setIsControlsVisible]);

  // Global keyboard shortcuts for core reader actions (L3c)
  useEffect(() => {
    const handleShortcutKeyDown = (e: KeyboardEvent) => {
      const action = resolveReaderShortcut(e);
      if (!action) return;

      if (action === 'escape') {
        if (isShortcutHelpOpen) {
          e.preventDefault();
          setIsShortcutHelpOpen(false);
          return;
        }
        if (isSidebarOpen) {
          e.preventDefault();
          setSidebarOpen(false);
          return;
        }
        return;
      }

      e.preventDefault();
      if (action === 'search') {
        setActiveSidebarTab('search');
        setSidebarOpen(true);
      } else if (action === 'bookmark') {
        handleToggleBookmark();
      } else if (action === 'toc') {
        setActiveSidebarTab('toc');
        setSidebarOpen(true);
      } else if (action === 'settings') {
        setActiveSidebarTab('settings');
        setSidebarOpen(true);
      } else if (action === 'zen') {
        handleToggleZen();
      } else if (action === 'reflow' && book.format === 'pdf') {
        togglePdfReflow();
      } else if (action === 'help') {
        setIsShortcutHelpOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleShortcutKeyDown);
    return () => window.removeEventListener('keydown', handleShortcutKeyDown);
  });

  return (
    <>
      {/* Top Floating Navigation Header */}
      <header
        className={`fixed top-0 inset-x-0 z-40 border-b backdrop-blur-md transition-all duration-300 ${
          isControlsVisible ? 'translate-y-0 opacity-100' : '-translate-y-full opacity-0 pointer-events-none'
        }`}
        style={{
          backgroundColor: 'color-mix(in srgb, var(--bg-surface) 84%, transparent)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="max-w-6xl mx-auto px-2.5 sm:px-4 py-2 flex items-center justify-between gap-2">
          {/* Back button & Title */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              onClick={onBackToLibrary}
              aria-label="Kembali ke Rak Buku"
              className="flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 px-2.5 sm:px-3 py-1.5 rounded-lg border transition-all active:scale-95 text-xs font-semibold shrink-0 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Perpustakaan</span>
            </button>

            <div className="flex flex-col min-w-0 flex-1">
              <span
                className="text-xs sm:text-sm font-editorial font-bold truncate leading-tight"
                style={{ color: 'var(--text-primary)' }}
              >
                {book.title}
              </span>
              <span
                className="text-[11px] sm:text-xs truncate font-medium"
                style={{ color: 'var(--text-muted)' }}
              >
                {book.author}
              </span>
            </div>
          </div>

          {/* Action Toolbar */}
          <div
            className="flex items-center gap-0.5 sm:gap-1.5 px-1 sm:px-2.5 py-0.5 sm:py-1.5 rounded-2xl border shadow-sm shrink-0"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-color)',
              color: 'var(--text-primary)',
            }}
          >
            {/* Table of contents button */}
            <button
              onClick={() => {
                setActiveSidebarTab('toc');
                setSidebarOpen(true);
              }}
              title="Daftar Isi (T)"
              aria-label="Daftar Isi"
              className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
            >
              <List className="w-4 h-4" />
            </button>

            {/* Bookmark button */}
            <button
              onClick={handleToggleBookmark}
              title={isBookmarkedCurrent ? 'Hapus Bookmark (B)' : 'Tambah Bookmark (B)'}
              aria-label={isBookmarkedCurrent ? 'Hapus Bookmark' : 'Tambah Bookmark'}
              className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-2 rounded-xl transition-all cursor-pointer"
              style={{
                color: isBookmarkedCurrent ? 'var(--accent)' : 'inherit',
                backgroundColor: isBookmarkedCurrent ? 'var(--accent-bg)' : 'transparent',
              }}
            >
              <BookmarkIcon className={`w-4 h-4 ${isBookmarkedCurrent ? 'fill-current' : ''}`} />
            </button>

            {/* Bookmark list badge button */}
            <button
              onClick={() => {
                setActiveSidebarTab('bookmarks');
                setSidebarOpen(true);
              }}
              title="Daftar Bookmark"
              aria-label={`Daftar Bookmark (${bookmarks.length})`}
              className="hidden sm:flex p-1.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors text-xs font-bold items-center gap-1 cursor-pointer"
            >
              <span
                className="px-2 py-0.5 rounded-full text-[11px] font-bold"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                {bookmarks.length}
              </span>
            </button>

            {/* Search in book button (visible on sm+; accessible inside Sidebar on mobile) */}
            <button
              onClick={() => {
                setActiveSidebarTab('search');
                setSidebarOpen(true);
              }}
              title="Cari dalam Buku"
              aria-label="Cari dalam Buku"
              className="hidden sm:flex p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
            >
              <Search className="w-4 h-4" />
            </button>

            {/* Annotations / Highlights button (visible on sm+; accessible inside Sidebar on mobile) */}
            <button
              onClick={() => {
                setActiveSidebarTab('annotations');
                setSidebarOpen(true);
              }}
              title="Sorotan & Catatan"
              aria-label="Sorotan & Catatan"
              className="hidden sm:flex relative p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
            >
              <Highlighter className="w-4 h-4" />
              {annotations.length > 0 && (
                <span
                  className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full text-[10px] font-bold flex items-center justify-center text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  {annotations.length}
                </span>
              )}
            </button>

            {/* Settings button */}
            <button
              onClick={() => {
                setActiveSidebarTab('settings');
                setSidebarOpen(true);
              }}
              title="Pengaturan Tampilan (S)"
              aria-label="Pengaturan Tampilan"
              className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>

            {/* Keyboard Shortcuts Help button */}
            <button
              onClick={() => setIsShortcutHelpOpen(true)}
              title="Pintasan Keyboard (?)"
              aria-label="Pintasan Keyboard"
              className="hidden sm:flex p-1.5 sm:p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
            >
              <Keyboard className="w-4 h-4" />
            </button>

            {/* Optional AI Assistant button (L8b, sm+ in top bar) */}
            <button
              onClick={() => setIsAiReaderModalOpen(true)}
              title="Asisten Baca AI (Opsional)"
              aria-label="Asisten Baca AI"
              className="hidden sm:flex p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
            >
              <Bot className="w-4 h-4" />
            </button>

            {/* Zen Mode / Fullscreen Toggle */}
            <button
              onClick={handleToggleZen}
              title={settings.zenMode ? 'Keluar dari Mode Layar Penuh' : 'Mode Layar Penuh (Zen Mode)'}
              aria-label={settings.zenMode ? 'Keluar dari Mode Layar Penuh' : 'Mode Layar Penuh'}
              className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-2 rounded-xl transition-all cursor-pointer"
              style={{
                color: settings.zenMode ? 'var(--accent)' : 'inherit',
                backgroundColor: settings.zenMode ? 'var(--accent-bg)' : 'transparent',
              }}
            >
              {settings.zenMode ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Slide-out Sidebar Drawer */}
      {isSidebarOpen && (
        <div
          data-theme={settings.theme}
          className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs transition-opacity duration-200"
          onClick={() => setSidebarOpen(false)}
        >
          <div
            className="w-full max-w-sm sm:max-w-md h-full border-l p-6 flex flex-col shadow-2xl transition-all"
            style={{
              backgroundColor: 'var(--bg-surface-elevated)',
              borderColor: 'var(--border-color)',
              color: 'var(--text-primary)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="flex items-center justify-between gap-2 pb-4 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center gap-1 p-1 rounded-xl overflow-x-auto" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                <button
                  onClick={() => setActiveSidebarTab('toc')}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer"
                  style={{
                    backgroundColor: activeSidebarTab === 'toc' ? 'var(--accent)' : 'transparent',
                    color: activeSidebarTab === 'toc' ? '#ffffff' : 'var(--text-secondary)',
                  }}
                >
                  Daftar Isi
                </button>
                <button
                  onClick={() => setActiveSidebarTab('bookmarks')}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer"
                  style={{
                    backgroundColor: activeSidebarTab === 'bookmarks' ? 'var(--accent)' : 'transparent',
                    color: activeSidebarTab === 'bookmarks' ? '#ffffff' : 'var(--text-secondary)',
                  }}
                >
                  Bookmark ({bookmarks.length})
                </button>
                <button
                  onClick={() => setActiveSidebarTab('annotations')}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer"
                  style={{
                    backgroundColor: activeSidebarTab === 'annotations' ? 'var(--accent)' : 'transparent',
                    color: activeSidebarTab === 'annotations' ? '#ffffff' : 'var(--text-secondary)',
                  }}
                >
                  Catatan ({annotations.length})
                </button>
                <button
                  onClick={() => setActiveSidebarTab('search')}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer"
                  style={{
                    backgroundColor: activeSidebarTab === 'search' ? 'var(--accent)' : 'transparent',
                    color: activeSidebarTab === 'search' ? '#ffffff' : 'var(--text-secondary)',
                  }}
                >
                  Cari
                </button>
                <button
                  onClick={() => setActiveSidebarTab('settings')}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer"
                  style={{
                    backgroundColor: activeSidebarTab === 'settings' ? 'var(--accent)' : 'transparent',
                    color: activeSidebarTab === 'settings' ? '#ffffff' : 'var(--text-secondary)',
                  }}
                >
                  Pengaturan
                </button>
              </div>

              <button
                onClick={() => setSidebarOpen(false)}
                className="p-1.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/10"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto py-5">
              {/* TAB 1: Table of Contents */}
              {activeSidebarTab === 'toc' && (
                <div className="space-y-1">
                  {toc.length > 0 ? (
                    (() => {
                      const renderTocItems = (
                        items: TableOfContentsItem[],
                        depth = 0
                      ): React.ReactNode =>
                        items.map((item) => (
                          <React.Fragment key={item.id || item.href}>
                            <button
                              type="button"
                              onClick={() => {
                                if (onSelectTocItem) {
                                  onSelectTocItem(item.href);
                                } else if (book.format === 'epub') {
                                  requestNavigation({ format: 'epub', target: item.href });
                                }
                                setSidebarOpen(false);
                              }}
                              className="w-full text-left py-2.5 pr-3.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 text-sm font-medium transition-colors line-clamp-2 cursor-pointer"
                              style={{
                                color: 'var(--text-primary)',
                                paddingLeft: `${14 + depth * 16}px`,
                              }}
                            >
                              {item.label}
                            </button>
                            {item.subitems && item.subitems.length > 0
                              ? renderTocItems(item.subitems, depth + 1)
                              : null}
                          </React.Fragment>
                        ));
                      return renderTocItems(toc);
                    })()
                  ) : (
                    <div className="text-center py-16 text-sm font-medium" style={{ color: 'var(--text-muted)' }}>
                      Daftar isi tidak tersedia pada dokumen ini.
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: Bookmarks & 5-Position History */}
              {activeSidebarTab === 'bookmarks' && (
                <div className="space-y-4">
                  {/* Riwayat 5 Posisi Terakhir */}
                  <div className="space-y-2 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                    <div className="flex items-center justify-between">
                      <span
                        className="text-xs font-bold tracking-wider uppercase flex items-center gap-1.5"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <History className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                        Riwayat 5 Posisi Terakhir
                      </span>
                      <span className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
                        {positionHistory.length}/5
                      </span>
                    </div>
                    {positionHistory.length > 0 ? (
                      <div className="space-y-1.5">
                        {positionHistory.map((entry) => {
                          const target = positionEntryToNavigationTarget(book.format, entry);
                          return (
                            <button
                              key={entry.id}
                              type="button"
                              disabled={!target}
                              onClick={() => {
                                if (!target) return;
                                requestNavigation(target);
                                setSidebarOpen(false);
                              }}
                              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-xs transition-colors hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer disabled:opacity-50"
                              style={{
                                backgroundColor: 'var(--bg-subtle)',
                                borderColor: 'var(--border-color)',
                              }}
                            >
                              <span className="font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                                {entry.label}
                              </span>
                              <span className="text-[11px] font-mono shrink-0" style={{ color: 'var(--accent)' }}>
                                {entry.progress}%
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        Posisi sebelumnya otomatis tercatat di sini saat Anda melompat halaman atau bab.
                      </p>
                    )}
                  </div>

                  {/* Daftar Bookmark */}
                  <div className="space-y-2">
                  {bookmarks.length > 0 ? (
                    bookmarks.map((bm) => {
                      const target = bookmarkToNavigationTarget(book.format, bm.location);
                      const isRecoverable = target !== null;

                      return (
                        <div
                          key={bm.id}
                          className="flex items-center justify-between gap-2 p-1.5 rounded-xl border transition-colors"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            borderColor: 'var(--border-color)',
                          }}
                        >
                          <button
                            type="button"
                            disabled={!isRecoverable}
                            onClick={() => {
                              if (!target) return;
                              requestNavigation(target);
                              setSidebarOpen(false);
                            }}
                            aria-label={
                              isRecoverable
                                ? `Buka bookmark ${bm.title}`
                                : `Bookmark ${bm.title} (lokasi tidak dapat dipulihkan)`
                            }
                            className={`flex-1 min-w-0 text-left px-2.5 py-2 rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                              isRecoverable
                                ? 'hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer active:scale-[0.99]'
                                : 'opacity-65 cursor-not-allowed'
                            }`}
                          >
                            <p className="text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                              {bm.title}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 mt-0.5">
                              <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                                {new Date(bm.createdAt).toLocaleDateString('id-ID', {
                                  day: 'numeric',
                                  month: 'short',
                                  year: 'numeric',
                                })}
                              </span>
                              {!isRecoverable && (
                                <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                  Lokasi tidak dapat dipulihkan
                                </span>
                              )}
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={async () => {
                              await removeBookmark(bm.id);
                              refreshBookmarks();
                            }}
                            className="p-2 rounded-lg hover:bg-red-500/10 text-red-600 transition-colors shrink-0 cursor-pointer"
                            title="Hapus bookmark"
                            aria-label={`Hapus bookmark ${bm.title}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })
                  ) : (
                    <div className="text-center py-16 text-sm space-y-2" style={{ color: 'var(--text-muted)' }}>
                      <BookmarkIcon className="w-8 h-8 mx-auto opacity-40" />
                      <p className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                        Belum ada bookmark yang disimpan.
                      </p>
                      <p className="text-xs">Klik tombol bookmark di bilah atas untuk menandai halaman.</p>
                    </div>
                  )}
                  </div>
                </div>
              )}

              {/* TAB: Annotations & Notes */}
              {activeSidebarTab === 'annotations' && (() => {
                const chapters = getAnnotationChapters(annotations);
                const filtered = filterAnnotations(annotations, {
                  chapter: annotationChapterFilter,
                  color: annotationColorFilter,
                });

                return (
                  <div className="space-y-4">
                    {/* Filters */}
                    {annotations.length > 0 && (
                      <div className="space-y-2.5 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                        {/* Chapter / Page Filter */}
                        <div>
                          <label
                            htmlFor="annotation-chapter-filter"
                            className="text-[11px] font-bold uppercase tracking-wider block mb-1"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            Filter Bab / Halaman
                          </label>
                          <select
                            id="annotation-chapter-filter"
                            value={annotationChapterFilter}
                            onChange={(e) => setAnnotationChapterFilter(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-xl border text-xs font-semibold focus:outline-none"
                            style={{
                              backgroundColor: 'var(--bg-subtle)',
                              borderColor: 'var(--border-color)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <option value="all">Semua Bab / Halaman ({annotations.length})</option>
                            {chapters.map((ch) => (
                              <option key={ch} value={ch}>
                                {ch}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Color Filter */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setAnnotationColorFilter('all')}
                            className="px-2.5 py-1 rounded-full border text-[11px] font-bold transition-colors cursor-pointer"
                            style={{
                              backgroundColor:
                                annotationColorFilter === 'all' ? 'var(--accent)' : 'var(--bg-subtle)',
                              borderColor:
                                annotationColorFilter === 'all' ? 'var(--accent)' : 'var(--border-color)',
                              color:
                                annotationColorFilter === 'all' ? '#ffffff' : 'var(--text-secondary)',
                            }}
                          >
                            Semua
                          </button>
                          {HIGHLIGHT_COLOR_LIST.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => setAnnotationColorFilter(c.id)}
                              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold transition-colors cursor-pointer"
                              style={{
                                backgroundColor:
                                  annotationColorFilter === c.id ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                                borderColor:
                                  annotationColorFilter === c.id ? 'var(--accent)' : 'var(--border-color)',
                                color:
                                  annotationColorFilter === c.id ? 'var(--accent-text)' : 'var(--text-secondary)',
                              }}
                            >
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: c.swatch }}
                              />
                              {c.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Annotation List */}
                    {filtered.length > 0 ? (
                      <div className="space-y-2.5">
                        {filtered.map((ann) => {
                          const target = annotationToNavigationTarget(ann);
                          const colorMeta = HIGHLIGHT_COLORS[ann.color];
                          const isEditing = editingAnnotationId === ann.id;

                          return (
                            <div
                              key={ann.id}
                              className="p-3 rounded-xl border space-y-2"
                              style={{
                                backgroundColor: 'var(--bg-subtle)',
                                borderColor: 'var(--border-color)',
                              }}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="flex items-center gap-1.5 text-[11px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                                  <span
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: colorMeta.swatch }}
                                  />
                                  {getAnnotationChapterLabel(ann)}
                                </span>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isEditing) {
                                        setEditingAnnotationId(null);
                                      } else {
                                        setEditingAnnotationId(ann.id);
                                        setEditingNoteText(ann.note || '');
                                        setEditingColor(ann.color);
                                      }
                                    }}
                                    className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                                    title="Ubah catatan"
                                    aria-label={`Ubah catatan ${ann.quote.slice(0, 20)}`}
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await removeAnnotation(ann.id);
                                      const updated = await getAnnotationsByBookId(book.id);
                                      setAnnotations(updated);
                                      goeyToast.info('Sorotan dihapus');
                                    }}
                                    className="p-1.5 rounded-lg hover:bg-red-500/10 text-red-600 transition-colors cursor-pointer"
                                    title="Hapus catatan"
                                    aria-label={`Hapus catatan ${ann.quote.slice(0, 20)}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              <button
                                type="button"
                                disabled={!target}
                                onClick={() => {
                                  if (!target) return;
                                  requestNavigation(target);
                                  setSidebarOpen(false);
                                }}
                                className="w-full text-left text-xs italic px-2.5 py-2 rounded-lg border-l-4 hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
                                style={{
                                  borderLeftColor: colorMeta.swatch,
                                  color: 'var(--text-primary)',
                                  backgroundColor: 'var(--bg-surface)',
                                }}
                              >
                                “{ann.quote}”
                              </button>

                              {!isEditing && ann.note && (
                                <p className="text-xs font-medium px-1" style={{ color: 'var(--text-secondary)' }}>
                                  {ann.note}
                                </p>
                              )}

                              {isEditing && (
                                <form
                                  className="space-y-2 pt-1"
                                  onSubmit={async (e) => {
                                    e.preventDefault();
                                    await updateAnnotation(ann.id, {
                                      color: editingColor,
                                      note: editingNoteText.trim() || undefined,
                                    });
                                    const updated = await getAnnotationsByBookId(book.id);
                                    setAnnotations(updated);
                                    setEditingAnnotationId(null);
                                    goeyToast.success('Catatan diperbarui');
                                  }}
                                >
                                  <div className="flex items-center gap-1.5">
                                    {HIGHLIGHT_COLOR_LIST.map((c) => (
                                      <button
                                        key={c.id}
                                        type="button"
                                        onClick={() => setEditingColor(c.id)}
                                        aria-label={`Pilih warna ${c.label}`}
                                        className="w-5 h-5 rounded-full border-2 cursor-pointer"
                                        style={{
                                          backgroundColor: c.swatch,
                                          borderColor:
                                            editingColor === c.id ? 'var(--text-primary)' : 'transparent',
                                        }}
                                      />
                                    ))}
                                  </div>
                                  <textarea
                                    rows={2}
                                    value={editingNoteText}
                                    onChange={(e) => setEditingNoteText(e.target.value)}
                                    placeholder="Tulis catatan..."
                                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs focus:outline-none resize-none"
                                    style={{
                                      backgroundColor: 'var(--bg-surface)',
                                      borderColor: 'var(--border-color)',
                                      color: 'var(--text-primary)',
                                    }}
                                  />
                                  <div className="flex justify-end gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setEditingAnnotationId(null)}
                                      className="px-2.5 py-1 rounded-lg text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                                    >
                                      Batal
                                    </button>
                                    <button
                                      type="submit"
                                      className="px-3 py-1 rounded-lg text-xs font-bold text-white cursor-pointer"
                                      style={{ backgroundColor: 'var(--accent)' }}
                                    >
                                      Simpan
                                    </button>
                                  </div>
                                </form>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-center py-14 text-sm space-y-2" style={{ color: 'var(--text-muted)' }}>
                        <Highlighter className="w-8 h-8 mx-auto opacity-40" />
                        <p className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                          {annotations.length === 0
                            ? 'Belum ada sorotan atau catatan.'
                            : 'Tidak ada sorotan yang cocok dengan filter.'}
                        </p>
                        <p className="text-xs">
                          Pilih teks pada halaman buku untuk menyorot atau menulis catatan.
                        </p>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* TAB: In-Book Search (P3) */}
              {activeSidebarTab === 'search' && (
                <div className="space-y-4">
                  {/* Search Input */}
                  <div className="relative">
                    <Search
                      className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      style={{ color: 'var(--text-muted)' }}
                    />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => handleSearchQueryChange(e.target.value)}
                      placeholder="Cari kata atau frasa dalam buku..."
                      aria-label="Kata kunci pencarian buku"
                      autoFocus
                      className="w-full pl-9 pr-9 py-2.5 rounded-xl border text-xs font-medium focus:outline-none"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        borderColor: 'var(--border-color)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          handleSearchQueryChange('');
                          clearPreSearchLocation();
                        }}
                        aria-label="Bersihkan pencarian"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Return to pre-search position */}
                  {preSearchLocation && (
                    <button
                      type="button"
                      onClick={() => {
                        returnToPreSearchLocation();
                        setSidebarOpen(false);
                      }}
                      className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer hover:bg-black/5 dark:hover:bg-white/5"
                      style={{
                        backgroundColor: 'var(--accent-bg)',
                        borderColor: 'var(--accent)',
                        color: 'var(--accent-text)',
                      }}
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      <span>Kembali ke posisi sebelum pencarian</span>
                    </button>
                  )}

                  {/* Scanning progress */}
                  {isSearching && (
                    <div className="flex items-center justify-between text-xs font-semibold px-1" style={{ color: 'var(--text-secondary)' }}>
                      <span>
                        {searchProgress
                          ? `Memindai ${searchProgress.scanned} / ${searchProgress.total}...`
                          : 'Memindai isi buku...'}
                      </span>
                      {searchResults.length > 0 && (
                        <span style={{ color: 'var(--accent)' }}>{searchResults.length} ditemukan</span>
                      )}
                    </div>
                  )}

                  {/* Result count & Prev / Next controls */}
                  {searchResults.length > 0 && (
                    <div
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        borderColor: 'var(--border-color)',
                      }}
                    >
                      <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                        {activeSearchIndex >= 0
                          ? `Hasil ${activeSearchIndex + 1} dari ${searchResults.length}`
                          : `${searchResults.length} hasil ditemukan`}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={handlePrevSearchResult}
                          title="Hasil sebelumnya"
                          aria-label="Hasil sebelumnya"
                          className="p-1.5 rounded-lg border hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                          style={{ borderColor: 'var(--border-color)' }}
                        >
                          <ChevronUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={handleNextSearchResult}
                          title="Hasil berikutnya"
                          aria-label="Hasil berikutnya"
                          className="p-1.5 rounded-lg border hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                          style={{ borderColor: 'var(--border-color)' }}
                        >
                          <ChevronDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Results List */}
                  {searchResults.length > 0 ? (
                    <div className="space-y-2">
                      {searchResults.map((res, idx) => {
                        const isActive = idx === activeSearchIndex;
                        const before = res.snippet.slice(0, res.matchStart);
                        const match = res.snippet.slice(
                          res.matchStart,
                          res.matchStart + res.matchLength
                        );
                        const after = res.snippet.slice(res.matchStart + res.matchLength);

                        return (
                          <button
                            key={res.id}
                            type="button"
                            onClick={() => navigateToSearchResult(idx)}
                            className="w-full text-left p-3 rounded-xl border transition-all cursor-pointer space-y-1 hover:bg-black/5 dark:hover:bg-white/5"
                            style={{
                              backgroundColor: isActive ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                              borderColor: isActive ? 'var(--accent)' : 'var(--border-color)',
                            }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className="text-[11px] font-bold"
                                style={{ color: isActive ? 'var(--accent-text)' : 'var(--accent)' }}
                              >
                                {res.locationLabel}
                              </span>
                              <span className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
                                #{idx + 1}
                              </span>
                            </div>
                            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                              {before}
                              <mark
                                className="px-0.5 rounded font-bold"
                                style={{
                                  backgroundColor: 'rgba(245, 158, 11, 0.35)',
                                  color: 'inherit',
                                }}
                              >
                                {match}
                              </mark>
                              {after}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  ) : hasSearched && !isSearching ? (
                    !searchHasText && (book.format === 'pdf' || book.format === 'cbz') ? (
                      <div
                        role="status"
                        className="p-4 rounded-xl border text-center space-y-2"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'var(--border-color)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <AlertCircle className="w-6 h-6 mx-auto text-amber-500" />
                        <p className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                          {book.format === 'cbz'
                            ? 'Komik CBZ berbasis gambar tidak memiliki lapisan teks'
                            : 'PDF hasil pindai tidak memiliki lapisan teks'}
                        </p>
                        <p className="text-xs">
                          {book.format === 'cbz'
                            ? 'Pencarian kata kunci tidak tersedia pada halaman gambar komik CBZ tanpa OCR.'
                            : 'Pencarian teks tidak tersedia untuk dokumen hasil pindai tanpa lapisan teks.'}
                        </p>
                      </div>
                    ) : (
                      <div className="text-center py-12 text-xs space-y-1.5" style={{ color: 'var(--text-muted)' }}>
                        <Search className="w-7 h-7 mx-auto opacity-40" />
                        <p className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                          Tidak ada hasil untuk “{searchQuery.trim()}”
                        </p>
                        <p>Coba kata kunci lain atau periksa ejaan.</p>
                      </div>
                    )
                  ) : !searchQuery.trim() ? (
                    <div className="text-center py-12 text-xs space-y-1.5" style={{ color: 'var(--text-muted)' }}>
                      <Search className="w-7 h-7 mx-auto opacity-40" />
                      <p className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                        Cari isi buku secara lokal & offline
                      </p>
                      <p>Ketik kata atau frasa untuk menemukan lokasi kemunculannya di buku ini.</p>
                    </div>
                  ) : null}
                </div>
              )}

              {/* TAB 3: Visual & Reading Settings */}
              {activeSidebarTab === 'settings' && (
                <div className="space-y-6">
                  {/* Theme Mode Selector */}
                  <div>
                    <label
                      className="text-xs font-bold tracking-wider uppercase mb-2.5 block"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Pilihan Tema Membaca
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        onClick={() => setTheme('light')}
                        className="flex flex-col items-center gap-1.5 p-3 rounded-xl border text-xs font-bold transition-all"
                        style={{
                          backgroundColor: settings.theme === 'light' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                          borderColor: settings.theme === 'light' ? 'var(--accent)' : 'var(--border-color)',
                          color: settings.theme === 'light' ? 'var(--accent-text)' : 'var(--text-primary)',
                        }}
                      >
                        <Sun className="w-5 h-5 text-amber-600" />
                        Light
                      </button>

                      <button
                        onClick={() => setTheme('sepia')}
                        className="flex flex-col items-center gap-1.5 p-3 rounded-xl border text-xs font-bold transition-all"
                        style={{
                          backgroundColor: settings.theme === 'sepia' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                          borderColor: settings.theme === 'sepia' ? 'var(--accent)' : 'var(--border-color)',
                          color: settings.theme === 'sepia' ? 'var(--accent-text)' : 'var(--text-primary)',
                        }}
                      >
                        <Coffee className="w-5 h-5 text-amber-800" />
                        Sepia
                      </button>

                      <button
                        onClick={() => setTheme('dark')}
                        className="flex flex-col items-center gap-1.5 p-3 rounded-xl border text-xs font-bold transition-all cursor-pointer"
                        style={{
                          backgroundColor: settings.theme === 'dark' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                          borderColor: settings.theme === 'dark' ? 'var(--accent)' : 'var(--border-color)',
                          color: settings.theme === 'dark' ? 'var(--accent-text)' : 'var(--text-primary)',
                        }}
                      >
                        <Moon className="w-5 h-5 text-indigo-400" />
                        Dark Mode
                      </button>
                    </div>
                  </div>

                  {/* Color Theme Accent Selector */}
                  <div>
                    <label
                      className="text-xs font-bold tracking-wider uppercase mb-2.5 block"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Tema Warna Aksen
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {COLOR_THEMES.map((ct) => {
                        const active = resolveColorTheme(settings.colorTheme) === ct.id;
                        return (
                          <button
                            key={ct.id}
                            type="button"
                            onClick={() => setColorTheme(ct.id)}
                            className="flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs font-semibold transition-all cursor-pointer"
                            style={{
                              backgroundColor: active ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                              borderColor: active ? 'var(--accent)' : 'var(--border-color)',
                              color: active ? 'var(--accent-text)' : 'var(--text-primary)',
                            }}
                          >
                            <span
                              className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/15 dark:border-white/20"
                              style={{ backgroundColor: ct.swatch }}
                            />
                            <span className="truncate">{ct.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Dark Mode Style for PDF documents */}
                  {settings.theme === 'dark' && book.format === 'pdf' && (
                    <div className="pt-1">
                      <label
                        className="text-xs font-bold tracking-wider uppercase mb-2 block"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Gaya Dark Mode (PDF)
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={() => setPdfDarkModeStyle('ambient')}
                          className="flex items-center justify-center gap-2 p-2.5 rounded-xl border text-xs font-bold transition-all"
                          style={{
                            backgroundColor:
                              settings.pdfDarkModeStyle === 'ambient'
                                ? 'var(--accent-bg)'
                                : 'var(--bg-subtle)',
                            borderColor:
                              settings.pdfDarkModeStyle === 'ambient'
                                ? 'var(--accent)'
                                : 'var(--border-color)',
                            color:
                              settings.pdfDarkModeStyle === 'ambient'
                                ? 'var(--accent-text)'
                                : 'var(--text-primary)',
                          }}
                        >
                          <Lamp className="w-4 h-4 text-amber-500" />
                          Lampu Meja
                        </button>

                        <button
                          onClick={() => setPdfDarkModeStyle('invert')}
                          className="flex items-center justify-center gap-2 p-2.5 rounded-xl border text-xs font-bold transition-all"
                          style={{
                            backgroundColor:
                              settings.pdfDarkModeStyle === 'invert'
                                ? 'var(--accent-bg)'
                                : 'var(--bg-subtle)',
                            borderColor:
                              settings.pdfDarkModeStyle === 'invert'
                                ? 'var(--accent)'
                                : 'var(--border-color)',
                            color:
                              settings.pdfDarkModeStyle === 'invert'
                                ? 'var(--accent-text)'
                                : 'var(--text-primary)',
                          }}
                        >
                          <Moon className="w-4 h-4 text-indigo-400" />
                          Invert Halus
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Font Size Selector */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label
                        className="text-xs font-bold tracking-wider uppercase"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Ukuran Huruf
                      </label>
                      <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                        {settings.fontSize}px
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => setFontSize(Math.max(12, settings.fontSize - 2))}
                        className="px-3.5 py-1.5 rounded-lg border text-xs font-bold shadow-xs active:scale-95"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'var(--border-color)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        A-
                      </button>
                      <input
                        type="range"
                        min="12"
                        max="28"
                        value={settings.fontSize}
                        onChange={(e) => setFontSize(Number(e.target.value))}
                        className="w-full accent-amber-600 cursor-pointer"
                      />
                      <button
                        onClick={() => setFontSize(Math.min(28, settings.fontSize + 2))}
                        className="px-3.5 py-1.5 rounded-lg border text-base font-bold shadow-xs active:scale-95"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'var(--border-color)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        A+
                      </button>
                    </div>
                  </div>

                  {/* Font Family Selector */}
                  <div>
                    <label
                      className="text-xs font-bold tracking-wider uppercase mb-2 block"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Keluarga Font
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        onClick={() => setFontFamily('serif')}
                        className="p-2.5 rounded-xl border text-xs font-serif font-bold transition-all"
                        style={{
                          backgroundColor: settings.fontFamily === 'serif' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                          borderColor: settings.fontFamily === 'serif' ? 'var(--accent)' : 'var(--border-color)',
                          color: settings.fontFamily === 'serif' ? 'var(--accent-text)' : 'var(--text-primary)',
                        }}
                      >
                        Serif (Novel)
                      </button>
                      <button
                        onClick={() => setFontFamily('sans')}
                        className="p-2.5 rounded-xl border text-xs font-sans font-bold transition-all"
                        style={{
                          backgroundColor: settings.fontFamily === 'sans' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                          borderColor: settings.fontFamily === 'sans' ? 'var(--accent)' : 'var(--border-color)',
                          color: settings.fontFamily === 'sans' ? 'var(--accent-text)' : 'var(--text-primary)',
                        }}
                      >
                        Sans-Serif
                      </button>
                      <button
                        onClick={() => setFontFamily('mono')}
                        className="p-2.5 rounded-xl border text-xs font-mono font-bold transition-all"
                        style={{
                          backgroundColor: settings.fontFamily === 'mono' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                          borderColor: settings.fontFamily === 'mono' ? 'var(--accent)' : 'var(--border-color)',
                          color: settings.fontFamily === 'mono' ? 'var(--accent-text)' : 'var(--text-primary)',
                        }}
                      >
                        Monospace
                      </button>
                    </div>
                  </div>

                  {/* 4 Mode Membaca (PDF & EPUB) */}
                  <div>
                    <label
                      className="text-xs font-bold tracking-wider uppercase mb-2 block flex items-center gap-1.5"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                      Mode Membaca
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (readingMode === 'scroll') setReadingMode('paginated');
                          setPageTurnAnimation('curl');
                          goeyToast.info('Realistic Book (Page Curl) Aktif');
                        }}
                        className="p-2.5 min-h-[44px] rounded-xl border text-xs font-bold transition-all cursor-pointer text-left"
                        style={{
                          backgroundColor:
                            readingMode !== 'scroll' && settings.pageTurnAnimation === 'curl'
                              ? 'var(--accent-bg)'
                              : 'var(--bg-subtle)',
                          borderColor:
                            readingMode !== 'scroll' && settings.pageTurnAnimation === 'curl'
                              ? 'var(--accent)'
                              : 'var(--border-color)',
                          color:
                            readingMode !== 'scroll' && settings.pageTurnAnimation === 'curl'
                              ? 'var(--accent-text)'
                              : 'var(--text-primary)',
                        }}
                      >
                        <div>Realistic Book</div>
                        <div className="text-[10px] font-normal opacity-75">Page Curl Interaktif</div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setReadingMode('scroll');
                          goeyToast.info('Continuous Vertical Scroll Aktif');
                        }}
                        className="p-2.5 min-h-[44px] rounded-xl border text-xs font-bold transition-all cursor-pointer text-left"
                        style={{
                          backgroundColor:
                            readingMode === 'scroll' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                          borderColor:
                            readingMode === 'scroll' ? 'var(--accent)' : 'var(--border-color)',
                          color:
                            readingMode === 'scroll' ? 'var(--accent-text)' : 'var(--text-primary)',
                        }}
                      >
                        <div>Vertical Scroll</div>
                        <div className="text-[10px] font-normal opacity-75">Gulir Kontinu</div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (readingMode === 'scroll') setReadingMode('paginated');
                          setPageTurnAnimation('slide');
                          goeyToast.info('Horizontal Slide Aktif');
                        }}
                        className="p-2.5 min-h-[44px] rounded-xl border text-xs font-bold transition-all cursor-pointer text-left"
                        style={{
                          backgroundColor:
                            readingMode !== 'scroll' && settings.pageTurnAnimation === 'slide'
                              ? 'var(--accent-bg)'
                              : 'var(--bg-subtle)',
                          borderColor:
                            readingMode !== 'scroll' && settings.pageTurnAnimation === 'slide'
                              ? 'var(--accent)'
                              : 'var(--border-color)',
                          color:
                            readingMode !== 'scroll' && settings.pageTurnAnimation === 'slide'
                              ? 'var(--accent-text)'
                              : 'var(--text-primary)',
                        }}
                      >
                        <div>Horizontal Slide</div>
                        <div className="text-[10px] font-normal opacity-75">Geser Halus</div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (readingMode === 'scroll') setReadingMode('paginated');
                          setPageTurnAnimation('none');
                          goeyToast.info('Instant (No Animation) Aktif');
                        }}
                        className="p-2.5 min-h-[44px] rounded-xl border text-xs font-bold transition-all cursor-pointer text-left"
                        style={{
                          backgroundColor:
                            readingMode !== 'scroll' && settings.pageTurnAnimation === 'none'
                              ? 'var(--accent-bg)'
                              : 'var(--bg-subtle)',
                          borderColor:
                            readingMode !== 'scroll' && settings.pageTurnAnimation === 'none'
                              ? 'var(--accent)'
                              : 'var(--border-color)',
                          color:
                            readingMode !== 'scroll' && settings.pageTurnAnimation === 'none'
                              ? 'var(--accent-text)'
                              : 'var(--text-primary)',
                        }}
                      >
                        <div>Instant</div>
                        <div className="text-[10px] font-normal opacity-75">Tanpa Animasi</div>
                      </button>
                    </div>
                  </div>

                  {/* Mode Baca (1 Halaman / 2 Halaman / Gulir Kontinu) */}
                  <div>
                    <label
                      className="text-xs font-bold tracking-wider uppercase mb-2 block flex items-center gap-1.5"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <BookOpen className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                      Mode Baca (Per Buku)
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setReadingMode('paginated');
                          goeyToast.info('Mode 1 Halaman Aktif');
                        }}
                        className="flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer"
                        style={{
                          backgroundColor: readingMode === 'paginated' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                          borderColor: readingMode === 'paginated' ? 'var(--accent)' : 'var(--border-color)',
                          color: readingMode === 'paginated' ? 'var(--accent-text)' : 'var(--text-primary)',
                        }}
                      >
                        <FileText className="w-4 h-4" />
                        1 Halaman
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReadingMode('two-page');
                          goeyToast.info('Mode 2 Halaman Aktif');
                        }}
                        className="flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer"
                        style={{
                          backgroundColor: readingMode === 'two-page' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                          borderColor: readingMode === 'two-page' ? 'var(--accent)' : 'var(--border-color)',
                          color: readingMode === 'two-page' ? 'var(--accent-text)' : 'var(--text-primary)',
                        }}
                      >
                        <BookOpen className="w-4 h-4" />
                        2 Halaman
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReadingMode('scroll');
                          goeyToast.info('Mode Gulir Kontinu Aktif');
                        }}
                        className="flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer"
                        style={{
                          backgroundColor: readingMode === 'scroll' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                          borderColor: readingMode === 'scroll' ? 'var(--accent)' : 'var(--border-color)',
                          color: readingMode === 'scroll' ? 'var(--accent-text)' : 'var(--text-primary)',
                        }}
                      >
                        <List className="w-4 h-4" />
                        Gulir Kontinu
                      </button>
                    </div>
                  </div>

                  {/* Pengaturan PDF: Fit & Potong Margin (Per Buku) */}
                  {book.format === 'pdf' && (
                    <div className="space-y-4 pt-3 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                      <div>
                        <label
                          className="text-xs font-bold tracking-wider uppercase mb-2 block"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          Penskalaan PDF
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setPdfFitMode('fit-page')}
                            className="p-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer"
                            style={{
                              backgroundColor: pdfFitMode === 'fit-page' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                              borderColor: pdfFitMode === 'fit-page' ? 'var(--accent)' : 'var(--border-color)',
                              color: pdfFitMode === 'fit-page' ? 'var(--accent-text)' : 'var(--text-primary)',
                            }}
                          >
                            Fit Page
                          </button>
                          <button
                            type="button"
                            onClick={() => setPdfFitMode('fit-width')}
                            className="p-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer"
                            style={{
                              backgroundColor: pdfFitMode === 'fit-width' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                              borderColor: pdfFitMode === 'fit-width' ? 'var(--accent)' : 'var(--border-color)',
                              color: pdfFitMode === 'fit-width' ? 'var(--accent-text)' : 'var(--text-primary)',
                            }}
                          >
                            Fit Width
                          </button>
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <label
                            className="text-xs font-bold tracking-wider uppercase"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            Potong Margin PDF
                          </label>
                          {pdfCropMode !== 'off' && (
                            <button
                              type="button"
                              onClick={() => {
                                resetPdfCrop();
                                goeyToast.info('Pemotongan margin direset');
                              }}
                              className="text-[11px] font-bold px-2 py-0.5 rounded-lg border hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                              style={{ borderColor: 'var(--border-color)', color: 'var(--accent)' }}
                            >
                              Reset
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={() => setPdfCropMode('off')}
                            className="p-2 rounded-xl border text-xs font-bold transition-all cursor-pointer"
                            style={{
                              backgroundColor: pdfCropMode === 'off' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                              borderColor: pdfCropMode === 'off' ? 'var(--accent)' : 'var(--border-color)',
                              color: pdfCropMode === 'off' ? 'var(--accent-text)' : 'var(--text-primary)',
                            }}
                          >
                            Mati
                          </button>
                          <button
                            type="button"
                            onClick={() => setPdfCropMode('auto')}
                            className="p-2 rounded-xl border text-xs font-bold transition-all cursor-pointer"
                            style={{
                              backgroundColor: pdfCropMode === 'auto' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                              borderColor: pdfCropMode === 'auto' ? 'var(--accent)' : 'var(--border-color)',
                              color: pdfCropMode === 'auto' ? 'var(--accent-text)' : 'var(--text-primary)',
                            }}
                          >
                            Otomatis
                          </button>
                          <button
                            type="button"
                            onClick={() => setPdfCropMode('manual')}
                            className="p-2 rounded-xl border text-xs font-bold transition-all cursor-pointer"
                            style={{
                              backgroundColor: pdfCropMode === 'manual' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                              borderColor: pdfCropMode === 'manual' ? 'var(--accent)' : 'var(--border-color)',
                              color: pdfCropMode === 'manual' ? 'var(--accent-text)' : 'var(--text-primary)',
                            }}
                          >
                            Manual
                          </button>
                        </div>

                        {pdfCropMode === 'manual' && (
                          <div className="mt-3 space-y-2 p-3 rounded-xl border" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}>
                            {(
                              [
                                ['left', 'Kiri'],
                                ['right', 'Kanan'],
                                ['top', 'Atas'],
                                ['bottom', 'Bawah'],
                              ] as const
                            ).map(([edge, label]) => (
                              <div key={edge} className="flex items-center gap-2 text-xs">
                                <span className="w-12 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                                  {label}
                                </span>
                                <input
                                  type="range"
                                  min={0}
                                  max={35}
                                  value={Math.round((manualCropInsets[edge] || 0) * 100)}
                                  onChange={(e) =>
                                    setManualCropInsets({
                                      ...manualCropInsets,
                                      [edge]: Number(e.target.value) / 100,
                                    })
                                  }
                                  className="flex-1 accent-amber-600 cursor-pointer"
                                />
                                <span className="w-9 text-right font-mono text-[11px]">
                                  {Math.round((manualCropInsets[edge] || 0) * 100)}%
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* PDF Reflow Mode Toggle (L3c) */}
                  {book.format === 'pdf' && (
                    <div className="pt-3 border-t flex items-center justify-between gap-3" style={{ borderColor: 'var(--border-subtle)' }}>
                      <div>
                        <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                          Mode Reflow Teks (PDF)
                        </p>
                        <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                          Susun ulang teks agar nyaman di layar kecil. Pintasan: R
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={togglePdfReflow}
                        aria-pressed={isPdfReflow}
                        aria-label="Aktifkan atau nonaktifkan Mode Reflow Teks PDF"
                        className="px-3 py-2 rounded-xl border text-xs font-bold transition-all shrink-0 cursor-pointer"
                        style={{
                          backgroundColor: isPdfReflow ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                          borderColor: isPdfReflow ? 'var(--accent)' : 'var(--border-color)',
                          color: isPdfReflow ? 'var(--accent-text)' : 'var(--text-primary)',
                        }}
                      >
                        {isPdfReflow ? 'Aktif' : 'Halaman Asli'}
                      </button>
                    </div>
                  )}

                  {/* Sound Effect Toggle */}
                  <div className="pt-3 border-t flex items-center justify-between" style={{ borderColor: 'var(--border-subtle)' }}>
                    <div>
                      <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                        Suara Lembaran Kertas
                      </p>
                      <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                        Efek desiran kertas halus saat membalik halaman
                      </p>
                    </div>
                    <button
                      onClick={toggleSoundEffects}
                      aria-label={settings.soundEffects ? 'Matikan suara lembaran kertas' : 'Aktifkan suara lembaran kertas'}
                      aria-pressed={settings.soundEffects}
                      className="p-2.5 rounded-xl border transition-all"
                      style={{
                        backgroundColor: settings.soundEffects ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                        borderColor: settings.soundEffects ? 'var(--accent)' : 'var(--border-color)',
                        color: settings.soundEffects ? 'var(--accent)' : 'var(--text-muted)',
                      }}
                    >
                      {settings.soundEffects ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Help Dialog (L3c) */}
      {isShortcutHelpOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          onClick={() => setIsShortcutHelpOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Daftar Pintasan Keyboard"
            className="w-full max-w-md rounded-2xl border p-5 shadow-2xl space-y-3"
            style={{
              backgroundColor: 'var(--bg-surface-elevated)',
              borderColor: 'var(--border-color)',
              color: 'var(--text-primary)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold flex items-center gap-2">
                <Keyboard className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                Pintasan Keyboard
              </h2>
              <button
                type="button"
                onClick={() => setIsShortcutHelpOpen(false)}
                aria-label="Tutup daftar pintasan"
                className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ul className="space-y-2 text-xs">
              {READER_SHORTCUTS_LIST.map((item) => (
                <li
                  key={item.keys}
                  className="flex items-center justify-between gap-3 py-1 border-b last:border-b-0"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <span style={{ color: 'var(--text-secondary)' }}>{item.label}</span>
                  <kbd
                    className="px-2 py-0.5 rounded border font-mono text-[11px] font-semibold shrink-0"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-color)',
                    }}
                  >
                    {item.keys}
                  </kbd>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <AiReaderModal
        isOpen={isAiReaderModalOpen}
        book={book}
        annotations={annotations}
        onClose={() => setIsAiReaderModalOpen(false)}
        onNavigateToSource={(target) => requestNavigation(target)}
      />
    </>
  );
}
