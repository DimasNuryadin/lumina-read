'use client';

import React, { useEffect, useState, useCallback } from 'react';
import type { Book, NavigationTarget } from '@/types/book';
import { getAllBooks, saveBook } from '@/lib/db';
import { parseBookFile } from '@/lib/parsers/bookParser';
import { goeyToast } from 'goey-toast';
import Bookshelf from '@/components/library/Bookshelf';
import ReaderScreen from '@/components/reader/ReaderScreen';
import { useReaderStore } from '@/lib/store/useReaderStore';
import { resolveColorTheme } from '@/lib/theme/colorThemes';

export default function Home() {
  const [books, setBooks] = useState<Book[]>([]);
  const [activeBook, setActiveBook] = useState<Book | null>(null);
  const [initialNavigation, setInitialNavigation] = useState<NavigationTarget | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const theme = useReaderStore((s) => s.settings.theme);
  const colorTheme = useReaderStore((s) => s.settings.colorTheme);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.accent = resolveColorTheme(colorTheme);
  }, [theme, colorTheme]);

  // Load books from IndexedDB
  const refreshBooks = useCallback(async () => {
    try {
      const list = await getAllBooks();
      setBooks(list);
      setLoadError(null);
    } catch (err) {
      console.error('Failed to load books from DB:', err);
      setLoadError('Gagal memuat pustaka lokal dari perangkat.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    getAllBooks()
      .then((list) => {
        if (cancelled) return;
        setBooks(list);
        setLoadError(null);
      })
      .catch((err) => {
        console.error('Failed to load books from DB:', err);
        if (!cancelled) setLoadError('Gagal memuat pustaka lokal dari perangkat.');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // PWA File Handling API: Open PDF/EPUB directly from device file manager
  useEffect(() => {
    if (typeof window === 'undefined' || !('launchQueue' in window)) return;

    const launchQueue = (window as unknown as {
      launchQueue: {
        setConsumer: (cb: (launchParams: { files?: Array<{ getFile: () => Promise<File> }> }) => void) => void;
      };
    }).launchQueue;

    launchQueue.setConsumer(async (launchParams) => {
      if (!launchParams.files || launchParams.files.length === 0) return;
      try {
        const fileHandle = launchParams.files[0];
        const file = await fileHandle.getFile();
        const ext = file.name.split('.').pop()?.toLowerCase();
        if (ext !== 'pdf' && ext !== 'epub') {
          goeyToast.error('Format Tidak Didukung', {
            description: 'Hanya file PDF dan EPUB yang dapat dibuka.',
          });
          return;
        }
        const parsedBook = await parseBookFile(file);
        await saveBook(parsedBook);
        await refreshBooks();
        setActiveBook(parsedBook);
        goeyToast.success('Buku Dibuka dari Penyimpanan', {
          description: `"${parsedBook.title}" berhasil dimuat.`,
        });
      } catch (err) {
        console.error('Failed to open file via launchQueue:', err);
        goeyToast.error('Gagal Membuka File', {
          description: 'Terjadi kesalahan saat membaca file dari perangkat.',
        });
      }
    });
  }, [refreshBooks]);

  if (isLoading) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center gap-3 px-4 text-center"
        style={{ backgroundColor: 'var(--bg-page)', color: 'var(--text-primary)' }}
      >
        <div
          className="w-8 h-8 border-2 border-t-transparent rounded-full animate-spin"
          style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }}
        />
        <p className="text-[11px] font-mono tracking-widest uppercase" style={{ color: 'var(--text-muted)' }}>
          Memuat LuminaRead...
        </p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center gap-3 px-4 text-center"
        style={{ backgroundColor: 'var(--bg-page)', color: 'var(--text-primary)' }}
      >
        <p className="text-sm font-semibold">{loadError}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          Muat Ulang
        </button>
      </div>
    );
  }

  if (activeBook) {
    return (
      <ReaderScreen
        book={activeBook}
        initialNavigation={initialNavigation}
        onBackToLibrary={() => {
          setActiveBook(null);
          setInitialNavigation(null);
          refreshBooks();
        }}
      />
    );
  }

  return (
    <Bookshelf
      books={books}
      onOpenBook={(book, target) => {
        setInitialNavigation(target ?? null);
        setActiveBook(book);
      }}
      onRefreshBooks={refreshBooks}
    />
  );

  return (
    <Bookshelf
      books={books}
      onOpenBook={(book) => setActiveBook(book)}
      onRefreshBooks={refreshBooks}
    />
  );
}
