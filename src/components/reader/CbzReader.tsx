'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type JSZip from 'jszip';
import type { Book, TableOfContentsItem } from '@/types/book';
import { updateBookProgress } from '@/lib/db';
import {
  buildCbzToc,
  loadCbzArchive,
  readCbzPageBlob,
  type CbzEntry,
} from '@/lib/parsers/cbzParser';
import type { BookSearchRunner } from '@/lib/reader/search';
import { isEditableTarget } from '@/lib/reader/shortcuts';
import { useReaderStore } from '@/lib/store/useReaderStore';
import { goeyToast } from 'goey-toast';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';

interface CbzReaderProps {
  book: Book;
  onTocLoaded?: (toc: TableOfContentsItem[]) => void;
  onPageChange?: (current: number, total: number) => void;
  onRegisterSearch?: (runner: BookSearchRunner | null) => void;
}

export default function CbzReader({
  book,
  onTocLoaded,
  onPageChange,
  onRegisterSearch,
}: CbzReaderProps) {
  const initialPage =
    typeof book.currentLocation === 'number' && book.currentLocation > 0
      ? book.currentLocation
      : 1;

  const [entries, setEntries] = useState<CbzEntry[]>([]);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const zipRef = useRef<JSZip | null>(null);
  const onTocLoadedRef = useRef(onTocLoaded);
  const onPageChangeRef = useRef(onPageChange);
  useEffect(() => {
    onTocLoadedRef.current = onTocLoaded;
  }, [onTocLoaded]);
  useEffect(() => {
    onPageChangeRef.current = onPageChange;
  }, [onPageChange]);

  const {
    currentPage: storeCurrentPage,
    setTotalPages,
    setCurrentPage: setStoreCurrentPage,
    navigationRequest,
    clearNavigationRequest,
    recordPositionHistory,
  } = useReaderStore();

  const currentPage = storeCurrentPage > 0 ? storeCurrentPage : initialPage;

  // Load CBZ archive once
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const { zip, entries: sortedEntries } = await loadCbzArchive(book.fileData);
        if (cancelled) return;
        zipRef.current = zip;
        setEntries(sortedEntries);
        setTotalPages(sortedEntries.length);

        const safeInitial = Math.min(Math.max(1, initialPage), sortedEntries.length);
        setStoreCurrentPage(safeInitial);
        onTocLoadedRef.current?.(buildCbzToc(sortedEntries));
      } catch (err) {
        console.error('Failed to load CBZ:', err);
        goeyToast.error((err as Error).message || 'Gagal memuat komik CBZ');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
      zipRef.current = null;
    };
  }, [book.fileData, initialPage, setTotalPages, setStoreCurrentPage]);

  // Render active page image ObjectURL and revoke previous URL
  useEffect(() => {
    if (!zipRef.current || entries.length === 0) return;
    const idx = Math.min(Math.max(0, currentPage - 1), entries.length - 1);
    const entry = entries[idx];
    if (!entry) return;

    let cancelled = false;
    let createdUrl: string | null = null;

    readCbzPageBlob(zipRef.current, entry)
      .then((blob) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setImageUrl(createdUrl);
      })
      .catch(() => {
        if (!cancelled) setImageUrl(null);
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [entries, currentPage]);

  // Register image-only search explanation (no text layer without OCR)
  useEffect(() => {
    if (!onRegisterSearch) return;
    const runner: BookSearchRunner = async () => ({
      results: [],
      hasSelectableText: false,
      cancelled: false,
    });
    onRegisterSearch(runner);
    return () => onRegisterSearch(null);
  }, [onRegisterSearch]);

  const goToPage = useCallback(
    (targetPage: number) => {
      const total = Math.max(1, entries.length);
      const clamped = Math.min(Math.max(1, targetPage), total);
      setStoreCurrentPage(clamped);
      const progress = Math.round((clamped / total) * 100);
      updateBookProgress(book.id, progress, clamped).catch(() => {});
      onPageChangeRef.current?.(clamped, total);
      recordPositionHistory({
        location: clamped,
        label: `Halaman ${clamped}`,
        progress,
      });
    },
    [entries.length, book.id, setStoreCurrentPage, recordPositionHistory]
  );

  // Consume navigation requests
  useEffect(() => {
    if (!navigationRequest || entries.length === 0) return;
    if (navigationRequest.target.format === 'cbz') {
      goToPage(navigationRequest.target.page);
      clearNavigationRequest(navigationRequest.id);
    }
  }, [navigationRequest, entries.length, goToPage, clearNavigationRequest]);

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

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <div
          className="w-9 h-9 border-3 border-t-transparent rounded-full animate-spin"
          style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }}
        />
        <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
          Membuka arsip komik CBZ...
        </p>
      </div>
    );
  }

  const totalPages = Math.max(1, entries.length);
  const currentEntry = entries[currentPage - 1];

  return (
    <div className="w-full h-full flex flex-col items-center overflow-auto py-2 px-2">
      {/* Comic Zoom & Page Header */}
      <div
        className="flex flex-wrap items-center justify-center gap-2 mb-2 px-3 py-1.5 rounded-xl border text-xs"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-color)',
        }}
      >
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
          aria-label="Perkecil komik"
          className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <span className="font-mono font-semibold min-w-[44px] text-center">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
          aria-label="Perbesar komik"
          className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setZoom(1)}
          aria-label="Reset zoom komik"
          className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          title="Reset Zoom"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
        <span className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
          {currentEntry?.name}
        </span>
      </div>

      {/* Comic Image Stage */}
      <div className="flex-1 w-full flex items-center justify-center overflow-auto">
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageUrl}
            alt={`${book.title} - Halaman ${currentPage}`}
            className="rounded-lg shadow-lg select-none transition-transform duration-150 max-h-[76dvh] w-auto object-contain"
            style={{
              transform: zoom !== 1 ? `scale(${zoom})` : undefined,
              transformOrigin: 'center center',
            }}
          />
        ) : (
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Memuat gambar halaman {currentPage}...
          </p>
        )}
      </div>

      {/* Bottom Pagination Bar */}
      <div className="flex items-center gap-3 mt-3 mb-2">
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
    </div>
  );
}
