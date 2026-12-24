'use client';

import React, { useEffect, useState, useCallback } from 'react';
import type { Book, BookStatsSummary, ReadingStatRecord } from '@/types/book';
import {
  getAllBookStatsMap,
  getAllReadingStats,
  resetReadingStats,
} from '@/lib/db';
import { useReaderStore } from '@/lib/store/useReaderStore';
import {
  estimateRemainingReadingTime,
  formatReadingDuration,
} from '@/lib/stats/readingTracker';
import {
  buildDailyReadingSummary,
  computeReadingStreak,
} from '@/lib/stats/readingGoals';
import { goeyToast } from 'goey-toast';
import {
  BarChart3,
  Clock,
  Highlighter,
  MessageSquare,
  Bookmark,
  Flame,
  Target,
  RotateCcw,
  AlertTriangle,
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
  const { settings, setDailyGoalMinutes } = useReaderStore();
  const dailyGoalMinutes = settings.dailyGoalMinutes ?? 20;

  const [statsMap, setStatsMap] = useState<Record<string, BookStatsSummary> | null>(null);
  const [statRows, setStatRows] = useState<ReadingStatRecord[]>([]);
  const [confirmResetOpen, setConfirmResetOpen] = useState<boolean>(false);

  const loadStats = useCallback(async () => {
    try {
      const [map, rows] = await Promise.all([
        getAllBookStatsMap(),
        getAllReadingStats(),
      ]);
      setStatsMap(map);
      setStatRows(rows);
    } catch {
      setStatsMap({});
      setStatRows([]);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    Promise.all([getAllBookStatsMap(), getAllReadingStats()])
      .then(([map, rows]) => {
        if (cancelled) return;
        setStatsMap(map);
        setStatRows(rows);
      })
      .catch(() => {
        if (cancelled) return;
        setStatsMap({});
        setStatRows([]);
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

  const streak = computeReadingStreak(statRows, dailyGoalMinutes);
  const dailySummary = buildDailyReadingSummary(statRows, dailyGoalMinutes, 7);
  const todayPercent = Math.min(
    100,
    Math.round((streak.todaySeconds / (Math.max(1, dailyGoalMinutes) * 60)) * 100)
  );

  const handleConfirmReset = async () => {
    await resetReadingStats();
    setConfirmResetOpen(false);
    await loadStats();
    goeyToast.success('Statistik membaca direset. Buku, catatan, dan bookmark tetap aman.');
  };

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
          className="px-5 py-4 border-b flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <BarChart3 className="w-5 h-5" style={{ color: 'var(--accent)' }} />
            <div>
              <h2 className="text-base font-bold">Statistik & Kebiasaan Membaca</h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Waktu baca aktif, target harian, streak, & estimasi sisa waktu
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setConfirmResetOpen(true)}
              title="Reset Statistik"
              aria-label="Reset Statistik"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold text-red-500 hover:bg-red-500/10 cursor-pointer"
              style={{ borderColor: 'var(--border-color)' }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Reset</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Statistik"
              className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {/* Daily Goal & Streak */}
          <div
            className="p-3.5 rounded-xl border space-y-3"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold">
                <Target className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                <span>Target Harian: {dailyGoalMinutes} mnt</span>
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                <label htmlFor="daily-goal-select" className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Ubah target:
                </label>
                <select
                  id="daily-goal-select"
                  aria-label="Target harian membaca"
                  value={dailyGoalMinutes}
                  onChange={(e) => setDailyGoalMinutes(Number(e.target.value))}
                  className="px-2 py-1 rounded-lg border text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-color)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value={10}>10 mnt</option>
                  <option value={15}>15 mnt</option>
                  <option value={20}>20 mnt</option>
                  <option value={30}>30 mnt</option>
                  <option value={45}>45 mnt</option>
                  <option value={60}>60 mnt</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                <span>Hari ini: {formatReadingDuration(streak.todaySeconds)}</span>
                <span>{todayPercent}% dari target</span>
              </div>
              <div className="w-full h-2 rounded-full overflow-hidden bg-black/10 dark:bg-white/10">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${todayPercent}%`,
                    backgroundColor: streak.todayGoalMet ? '#10b981' : 'var(--accent)',
                  }}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs pt-1">
              <div className="flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-amber-500" />
                <span>
                  Streak saat ini: <strong>{streak.currentStreak} hari</strong>
                </span>
              </div>
              <span style={{ color: 'var(--text-secondary)' }}>
                Rekor terbaik: <strong>{streak.longestStreak} hari</strong>
              </span>
            </div>
          </div>

          {/* 7-day Daily Summary */}
          <div className="space-y-1.5">
            <h3 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              Ringkasan 7 Hari Terakhir
            </h3>
            <div className="grid grid-cols-7 gap-1.5 text-center text-[10px]">
              {dailySummary
                .slice()
                .reverse()
                .map((day) => (
                  <div
                    key={day.dateKey}
                    className="p-2 rounded-lg border flex flex-col items-center gap-1"
                    style={{
                      backgroundColor: day.goalMet ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                      borderColor: day.goalMet ? 'var(--accent)' : 'var(--border-color)',
                    }}
                    title={`${day.dateKey}: ${formatReadingDuration(day.activeSeconds)}`}
                  >
                    <span className="font-mono" style={{ color: 'var(--text-muted)' }}>
                      {day.dateKey.slice(5)}
                    </span>
                    <span className="font-bold">
                      {Math.round(day.activeSeconds / 60)}m
                    </span>
                  </div>
                ))}
            </div>
          </div>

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

      {/* Explicit confirmation dialog for resetting reading stats */}
      {confirmResetOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4"
          onClick={() => setConfirmResetOpen(false)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-label="Konfirmasi Reset Statistik"
            className="w-full max-w-sm rounded-2xl border p-5 shadow-2xl space-y-4"
            style={{
              backgroundColor: 'var(--bg-surface-elevated)',
              borderColor: 'var(--border-color)',
              color: 'var(--text-primary)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-bold">Reset Statistik Membaca?</h3>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Waktu baca aktif, streak, dan ringkasan harian akan dikosongkan. Isi buku, progres halaman, bookmark, sorotan, dan catatan Anda tidak akan dihapus.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="px-3.5 py-2 rounded-xl border text-xs font-bold hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                style={{ borderColor: 'var(--border-color)' }}
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmReset}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-red-600 hover:bg-red-700 cursor-pointer"
              >
                Reset Statistik
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
