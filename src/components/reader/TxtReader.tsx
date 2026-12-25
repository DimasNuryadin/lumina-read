'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Book, HighlightColor, TableOfContentsItem } from '@/types/book';
import {
  getAnnotationsByBookId,
  removeAnnotation,
  saveAnnotation,
  updateAnnotation,
  updateBookProgress,
} from '@/lib/db';
import {
  buildTxtToc,
  decodeTxtBytes,
  paginateTxtContent,
  searchTxtPages,
  type TxtPage,
} from '@/lib/parsers/txtParser';
import { parseMobiBytes } from '@/lib/parsers/mobiParser';
import type { BookSearchRunner } from '@/lib/reader/search';
import { isEditableTarget } from '@/lib/reader/shortcuts';
import { useReaderStore } from '@/lib/store/useReaderStore';
import SelectionPopover from './SelectionPopover';
import { goeyToast } from 'goey-toast';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface TxtReaderProps {
  book: Book;
  onTocLoaded?: (toc: TableOfContentsItem[]) => void;
  onPageChange?: (current: number, total: number) => void;
  onRegisterSearch?: (runner: BookSearchRunner | null) => void;
}

export default function TxtReader({
  book,
  onTocLoaded,
  onPageChange,
  onRegisterSearch,
}: TxtReaderProps) {
  const initialPage =
    typeof book.currentLocation === 'number' && book.currentLocation > 0
      ? book.currentLocation
      : 1;

  const [pages, setPages] = useState<TxtPage[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [selectionDraft, setSelectionDraft] = useState<{
    existingId?: string;
    pageNumber: number;
    quote: string;
    color?: HighlightColor;
    note?: string;
  } | null>(null);

  const onTocLoadedRef = useRef(onTocLoaded);
  const onPageChangeRef = useRef(onPageChange);
  useEffect(() => {
    onTocLoadedRef.current = onTocLoaded;
  }, [onTocLoaded]);
  useEffect(() => {
    onPageChangeRef.current = onPageChange;
  }, [onPageChange]);

  const {
    settings,
    currentPage: storeCurrentPage,
    setTotalPages,
    setCurrentPage: setStoreCurrentPage,
    setAnnotations,
    navigationRequest,
    clearNavigationRequest,
    recordPositionHistory,
  } = useReaderStore();
  const currentPage = storeCurrentPage > 0 ? storeCurrentPage : initialPage;

  // Load TXT Blob & annotations
  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const bytes = new Uint8Array(await book.fileData.arrayBuffer());
        const parsedPages =
          book.format === 'mobi'
            ? parseMobiBytes(bytes, book.title).pages
            : paginateTxtContent(decodeTxtBytes(bytes));
        if (cancelled) return;

        setPages(parsedPages);
        setTotalPages(parsedPages.length);

        const safeInitial = Math.min(Math.max(1, initialPage), parsedPages.length);
        setStoreCurrentPage(safeInitial);

        onTocLoadedRef.current?.(buildTxtToc(parsedPages));

        const savedAnns = await getAnnotationsByBookId(book.id);
        if (!cancelled) setAnnotations(savedAnns);
      } catch (err) {
        console.error('Failed to load TXT:', err);
        goeyToast.error('Gagal memuat berkas TXT');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [book.id, book.fileData, book.format, book.title, initialPage, setTotalPages, setStoreCurrentPage, setAnnotations]);

  // Register incremental TXT search
  useEffect(() => {
    if (!onRegisterSearch) return;
    if (pages.length === 0) {
      onRegisterSearch(null);
      return;
    }
    const runner: BookSearchRunner = (query, opts) =>
      searchTxtPages(pages, query, opts);
    onRegisterSearch(runner);
    return () => onRegisterSearch(null);
  }, [pages, onRegisterSearch]);

  const goToPage = useCallback(
    (targetPage: number, options?: { recordHistory?: boolean }) => {
      const total = Math.max(1, pages.length);
      const clamped = Math.min(Math.max(1, targetPage), total);
      setStoreCurrentPage(clamped);

      const progress = Math.round((clamped / total) * 100);
      updateBookProgress(book.id, progress, clamped).catch(() => {});
      onPageChangeRef.current?.(clamped, total);

      if (options?.recordHistory !== false) {
        recordPositionHistory({
          location: clamped,
          label: `Halaman ${clamped}`,
          progress,
        });
      }
    },
    [pages.length, book.id, setStoreCurrentPage, recordPositionHistory]
  );

  // Consume navigation requests from TOC, Bookmarks, Search, Knowledge Library
  useEffect(() => {
    if (!navigationRequest || pages.length === 0) return;
    if (navigationRequest.target.format === 'txt' || navigationRequest.target.format === 'mobi') {
      goToPage(navigationRequest.target.page);
      clearNavigationRequest(navigationRequest.id);
    }
  }, [navigationRequest, pages.length, goToPage, clearNavigationRequest]);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        goToPage(currentPage + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goToPage(currentPage - 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentPage, goToPage]);

  const handleTextSelection = () => {
    const sel = typeof window !== 'undefined' ? window.getSelection() : null;
    const text = sel?.toString().trim() ?? '';
    if (!text) return;
    setSelectionDraft({
      pageNumber: currentPage,
      quote: text,
    });
  };

  const handleSaveTxtAnnotation = async (color: HighlightColor, note?: string) => {
    if (!selectionDraft) return;
    if (selectionDraft.existingId) {
      await updateAnnotation(selectionDraft.existingId, { color, note });
    } else {
      await saveAnnotation({
        id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        bookId: book.id,
        format: book.format,
        color,
        quote: selectionDraft.quote,
        note,
        chapterLabel: `Halaman ${selectionDraft.pageNumber}`,
        pageNumber: selectionDraft.pageNumber,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    }
    const updated = await getAnnotationsByBookId(book.id);
    setAnnotations(updated);
    goeyToast.success('Sorotan disimpan', {
      description: `Halaman ${selectionDraft.pageNumber}`,
    });
    window.getSelection()?.removeAllRanges();
    setSelectionDraft(null);
  };

  const handleDeleteTxtAnnotation = async () => {
    if (!selectionDraft?.existingId) return;
    await removeAnnotation(selectionDraft.existingId);
    const updated = await getAnnotationsByBookId(book.id);
    setAnnotations(updated);
    setSelectionDraft(null);
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <div
          className="w-9 h-9 border-3 border-t-transparent rounded-full animate-spin"
          style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }}
        />
        <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
          Membuka berkas teks Unicode...
        </p>
      </div>
    );
  }

  const totalPages = Math.max(1, pages.length);
  const activePage = pages[currentPage - 1] ?? pages[0];

  return (
    <div className="w-full h-full flex flex-col items-center overflow-y-auto py-4 px-2 sm:px-6">
      <article
        onMouseUp={handleTextSelection}
        onTouchEnd={handleTextSelection}
        className={`w-full max-w-2xl rounded-2xl border p-5 sm:p-8 shadow-sm space-y-4 select-text ${
          settings.fontFamily === 'serif'
            ? 'font-editorial'
            : settings.fontFamily === 'mono'
            ? 'font-mono'
            : 'font-sans'
        }`}
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-color)',
          color: 'var(--text-primary)',
          fontSize: `${settings.fontSize}px`,
          lineHeight: settings.lineHeight,
        }}
      >
        <div
          className="flex items-center justify-between text-[11px] pb-2 border-b"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
        >
          <span className="truncate font-semibold">{book.title}</span>
          <span className="font-mono shrink-0">
            Halaman {currentPage} / {totalPages}
          </span>
        </div>

        <div className="space-y-4">
          {(activePage?.paragraphs ?? []).map((para, idx) => (
            <p key={idx} className="leading-relaxed break-words">
              {para}
            </p>
          ))}
        </div>
      </article>

      {/* Bottom pagination bar */}
      <div className="flex items-center gap-3 mt-4 mb-6">
        <button
          type="button"
          disabled={currentPage <= 1}
          onClick={() => goToPage(currentPage - 1)}
          aria-label="Halaman Sebelumnya"
          className="flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-bold disabled:opacity-40 cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-color)',
          }}
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Sebelumnya</span>
        </button>

        <span className="text-xs font-mono font-semibold" style={{ color: 'var(--text-secondary)' }}>
          {currentPage} / {totalPages}
        </span>

        <button
          type="button"
          disabled={currentPage >= totalPages}
          onClick={() => goToPage(currentPage + 1)}
          aria-label="Halaman Selanjutnya"
          className="flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-bold disabled:opacity-40 cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-color)',
          }}
        >
          <span>Selanjutnya</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {selectionDraft && (
        <SelectionPopover
          quote={selectionDraft.quote}
          bookTitle={book.title}
          author={book.author}
          locationLabel={`Halaman ${selectionDraft.pageNumber}`}
          initialColor={selectionDraft.color}
          initialNote={selectionDraft.note}
          isEditingExisting={Boolean(selectionDraft.existingId)}
          onCopy={async () => {
            await navigator.clipboard.writeText(selectionDraft.quote);
            goeyToast.success('Teks disalin');
            window.getSelection()?.removeAllRanges();
            setSelectionDraft(null);
          }}
          onSave={handleSaveTxtAnnotation}
          onDelete={selectionDraft.existingId ? handleDeleteTxtAnnotation : undefined}
          onClose={() => {
            window.getSelection()?.removeAllRanges();
            setSelectionDraft(null);
          }}
        />
      )}
    </div>
  );
}
