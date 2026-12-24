'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import type { Book, TableOfContentsItem } from '@/types/book';
import type { BookSearchRunner } from '@/lib/reader/search';
import { stopReaderSpeech } from '@/lib/reader/speech';
import { useReaderStore } from '@/lib/store/useReaderStore';
import ReaderToolbar from './ReaderToolbar';
import confetti from 'canvas-confetti';

const PdfReader = dynamic(() => import('./PdfReader'), {
  ssr: false,
  loading: () => (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
      <div
        className="w-10 h-10 border-3 border-t-transparent rounded-full animate-spin"
        style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }}
      />
      <p className="text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>
        Menyiapkan dokumen PDF...
      </p>
    </div>
  ),
});

const EpubReader = dynamic(() => import('./EpubReader'), {
  ssr: false,
  loading: () => (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
      <div
        className="w-10 h-10 border-3 border-t-transparent rounded-full animate-spin"
        style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }}
      />
      <p className="text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>
        Menyiapkan e-book EPUB...
      </p>
    </div>
  ),
});

interface ReaderScreenProps {
  book: Book;
  onBackToLibrary: () => void;
}

export default function ReaderScreen({ book, onBackToLibrary }: ReaderScreenProps) {
  const { settings, setActiveBook, requestNavigation } = useReaderStore();
  const [toc, setToc] = useState<TableOfContentsItem[]>([]);
  const [hasCelebrated, setHasCelebrated] = useState<boolean>(false);
  const searchRunnerRef = useRef<BookSearchRunner | null>(null);

  const handleRegisterSearch = useCallback((runner: BookSearchRunner | null) => {
    searchRunnerRef.current = runner;
  }, []);

  // Sync active book session in store and clean up speech + session on exit or book switch
  useEffect(() => {
    stopReaderSpeech();
    setActiveBook(book);
    return () => {
      stopReaderSpeech();
      setActiveBook(null);
    };
  }, [book, setActiveBook]);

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
      }
    },
    [book.format, requestNavigation]
  );

  return (
    <div
      data-theme={settings.theme}
      className="fixed inset-0 h-[100dvh] w-screen overflow-hidden flex flex-col select-none"
      style={{
        backgroundColor: 'var(--bg-page)',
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
        {book.format === 'pdf' ? (
          <PdfReader
            book={book}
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
      </main>
    </div>
  );
}
