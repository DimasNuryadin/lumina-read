'use client';

import React, { useEffect, useState } from 'react';
import type { Book, BookStatsSummary } from '@/types/book';
import { getAllBookStatsMap } from '@/lib/db';
import {
  estimateRemainingReadingTime,
  formatReadingDuration,
} from '@/lib/stats/readingTracker';
import {
  BarChart3,
  Clock,
  Highlighter,
  MessageSquare,
  Bookmark,
  X,
} from 'lucide-react';

interface ReadingStatsModalProps {
  isOpen: boolean;
  books: Book[];
  onClose: () => void;
  onOpenBook?: (book: Book) => void;
}

export default function ReadingStatsModal({
  isOpen,
  books,
  onClose,
  onOpenBook,
}: ReadingStatsModalProps) {
  const [statsMap, setStatsMap] = useState<Record<string, BookStatsSummary> | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    getAllBookStatsMap()
      .then((map) => {
        if (!cancelled) setStatsMap(map);
      })
      .catch(() => {
        if (!cancelled) setStatsMap({});
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const loading = statsMap === null;
  const resolvedMap = statsMap ?? {};
  const totalSeconds = Object.values(resolvedMap).reduce((s, x) => s + x.activeSeconds, 0);
  const totalHighlights = Object.values(resolvedMap).reduce((s, x) => s + x.highlightCount, 0);
  const totalNotes = Object.values(resolvedMap).reduce((s, x) => s + x.noteCount, 0);
  const totalBookmarks = Object.values(resolvedMap).reduce((s, x) => s + x.bookmarkCount, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Statistik Membaca"
        className="w-full max-w-xl max-h-[85dvh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface-elevated)',
          borderColor: 'var(--border-color)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-4 border-b flex items-center justify-between"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <BarChart3 className="w-5 h-5" style={{ color: 'var(--accent)' }} />
            <div>
              <h2 className="text-base font-bold">Statistik Membaca</h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Waktu baca aktif per buku (tab tersembunyi tidak dihitung)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Statistik"
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {/* Summary tiles */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div
              className="p-3 rounded-xl border"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}
            >
              <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <Clock className="w-3.5 h-3.5" />
                <span>Total Aktif</span>
              </div>
              <p className="text-sm font-bold mt-1">{formatReadingDuration(totalSeconds)}</p>
            </div>
            <div
              className="p-3 rounded-xl border"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}
            >
              <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <Highlighter className="w-3.5 h-3.5" />
                <span>Sorotan</span>
              </div>
              <p className="text-sm font-bold mt-1">{totalHighlights}</p>
            </div>
            <div
              className="p-3 rounded-xl border"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}
            >
              <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Catatan</span>
              </div>
              <p className="text-sm font-bold mt-1">{totalNotes}</p>
            </div>
            <div
              className="p-3 rounded-xl border"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}
            >
              <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <Bookmark className="w-3.5 h-3.5" />
                <span>Bookmark</span>
              </div>
              <p className="text-sm font-bold mt-1">{totalBookmarks}</p>
            </div>
          </div>

          {loading ? (
            <p className="text-xs text-center py-6" style={{ color: 'var(--text-muted)' }}>
              Memuat statistik buku...
            </p>
          ) : books.length === 0 ? (
            <p className="text-xs text-center py-6" style={{ color: 'var(--text-muted)' }}>
              Belum ada buku aktif di rak Anda.
            </p>
          ) : (
            <div className="space-y-2.5">
              {books.map((book) => {
                const stat = resolvedMap[book.id] ?? {
                  bookId: book.id,
                  activeSeconds: 0,
                  readingProgress: book.readingProgress || 0,
                  highlightCount: 0,
                  noteCount: 0,
                  bookmarkCount: 0,
                };
                const estimate = estimateRemainingReadingTime(
                  stat.activeSeconds,
                  stat.readingProgress
                );

                return (
                  <div
                    key={book.id}
                    className="p-3.5 rounded-xl border space-y-2"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-color)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold truncate">{book.title}</p>
                        <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                          {book.author}
                        </p>
                      </div>
                      {onOpenBook && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenBook(book);
                          }}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-white shrink-0 cursor-pointer"
                          style={{ backgroundColor: 'var(--accent)' }}
                        >
                          Baca
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                      <span>
                        Waktu aktif: <strong>{formatReadingDuration(stat.activeSeconds)}</strong>
                      </span>
                      <span>
                        Progres: <strong>{Math.round(stat.readingProgress)}%</strong>
                      </span>
                      <span>
                        Sorotan: <strong>{stat.highlightCount}</strong>
                      </span>
                      <span>
                        Catatan: <strong>{stat.noteCount}</strong>
                      </span>
                      <span>
                        Bookmark: <strong>{stat.bookmarkCount}</strong>
                      </span>
                    </div>

                    <p
                      className="text-[11px] italic"
                      style={{
                        color:
                          estimate.status === 'insufficient-data'
                            ? 'var(--text-muted)'
                            : 'var(--accent-text)',
                      }}
                    >
                      {estimate.label}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
