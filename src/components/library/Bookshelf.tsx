'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import type { Book } from '@/types/book';
import BookCard from './BookCard';
import DropzoneUploader from './DropzoneUploader';
import BackupModal from './BackupModal';
import { createDemoBook } from '@/lib/demo/sampleBook';
import { parseBookFile } from '@/lib/parsers/bookParser';
import {
  saveBook,
  deleteBook,
  updateBookProgress,
  findBookByContentHash,
  StorageFullError,
} from '@/lib/db';
import { formatBytes } from '@/lib/backup/hash';
import {
  STORAGE_FULL_GUIDANCE,
  getStorageStatus,
  hasSpaceForFile,
  isQuotaExceededError,
  type StorageStatus,
} from '@/lib/backup/storageQuota';
import { useReaderStore } from '@/lib/store/useReaderStore';
import { goeyToast } from 'goey-toast';
import {
  BookOpen,
  Search,
  Sparkles,
  Sun,
  Moon,
  Coffee,
  Library,
  SlidersHorizontal,
  Plus,
  Download,
  WifiOff,
  ArrowRight,
  Archive,
  HardDrive,
  AlertTriangle,
} from 'lucide-react';

interface BookshelfProps {
  books: Book[];
  onOpenBook: (book: Book) => void;
  onRefreshBooks: () => void;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export default function Bookshelf({ books, onOpenBook, onRefreshBooks }: BookshelfProps) {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedFilter, setSelectedFilter] = useState<'all' | 'pdf' | 'epub' | 'reading' | 'completed'>('all');
  const [sortBy, setSortBy] = useState<'lastRead' | 'title' | 'progress'>('lastRead');
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [isStandalone, setIsStandalone] = useState<boolean>(false);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState<boolean>(false);
  const [storageStatus, setStorageStatus] = useState<StorageStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    getStorageStatus({ books }).then((status) => {
      if (!cancelled) setStorageStatus(status);
    });
    return () => {
      cancelled = true;
    };
  }, [books]);

  const quickFileInputRef = useRef<HTMLInputElement>(null);
  const { settings, setTheme } = useReaderStore();

  // Track online/offline & PWA installability
  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsOffline(!navigator.onLine);
    setIsStandalone(
      window.matchMedia('(display-mode: standalone)').matches ||
        Boolean((navigator as unknown as { standalone?: boolean }).standalone)
    );

    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
    };
  }, []);

  const handleInstallPwa = async () => {
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setInstallPrompt(null);
        goeyToast.success('LuminaRead Terpasang!', {
          description: 'Sekarang dapat dibuka langsung dari layar utama & bekerja offline.',
        });
      }
      return;
    }

    // Fallback guide for iOS Safari or browsers without beforeinstallprompt
    goeyToast.info('Pasang Aplikasi (PWA)', {
      description: 'Di iOS Safari: ketuk ikon Bagikan lalu pilih "Tambah ke Layar Utama". Di Android/Chrome: buka menu browser lalu pilih "Instal Aplikasi".',
    });
  };

  const handleQuickAddFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext !== 'pdf' && ext !== 'epub') {
      goeyToast.error('Format Tidak Didukung', {
        description: 'Pilih file PDF atau EPUB dari perangkat Anda.',
      });
      return;
    }
    try {
      const spaceCheck = await hasSpaceForFile(file.size);
      if (!spaceCheck.ok) {
        goeyToast.error('Penyimpanan Penuh', {
          description: STORAGE_FULL_GUIDANCE,
        });
        return;
      }
      const parsed = await parseBookFile(file);
      const duplicate = parsed.contentHash
        ? await findBookByContentHash(parsed.contentHash)
        : undefined;
      if (duplicate) {
        onOpenBook(duplicate);
        goeyToast.info('Membuka Buku yang Sudah Ada', {
          description: `"${duplicate.title}" sudah tersimpan dengan isi file identik.`,
        });
        return;
      }
      await saveBook(parsed);
      onRefreshBooks();
      onOpenBook(parsed);
      goeyToast.success('Buku Ditambahkan', {
        description: `"${parsed.title}" siap dibaca.`,
      });
    } catch (err) {
      console.error(err);
      if (err instanceof StorageFullError || isQuotaExceededError(err)) {
        goeyToast.error('Penyimpanan Penuh', {
          description: STORAGE_FULL_GUIDANCE,
        });
        return;
      }
      goeyToast.error('Gagal Membuka File', {
        description: 'Pastikan file PDF/EPUB tidak rusak atau terenkripsi.',
      });
    } finally {
      if (quickFileInputRef.current) quickFileInputRef.current.value = '';
    }
  };

  // Statistics
  const totalBooks = books.length;
  const readingBooks = books.filter((b) => b.readingProgress > 0 && b.readingProgress < 100).length;
  const completedBooks = books.filter((b) => b.readingProgress >= 100).length;

  // Most recent in-progress book for Continue Reading Spotlight
  const latestReadingBook = useMemo(() => {
    const inProgress = books
      .filter((b) => b.readingProgress > 0 && b.readingProgress < 100)
      .sort((a, b) => b.lastReadAt - a.lastReadAt);
    return inProgress[0] || null;
  }, [books]);

  // Filtered and Sorted Books
  const filteredBooks = useMemo(() => {
    return books
      .filter((book) => {
        const matchesQuery =
          book.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
          book.author.toLowerCase().includes(searchQuery.toLowerCase());

        if (!matchesQuery) return false;

        if (selectedFilter === 'pdf') return book.format === 'pdf';
        if (selectedFilter === 'epub') return book.format === 'epub';
        if (selectedFilter === 'reading') return book.readingProgress > 0 && book.readingProgress < 100;
        if (selectedFilter === 'completed') return book.readingProgress >= 100;

        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'title') {
          return a.title.localeCompare(b.title);
        }
        if (sortBy === 'progress') {
          return b.readingProgress - a.readingProgress;
        }
        return b.lastReadAt - a.lastReadAt;
      });
  }, [books, searchQuery, selectedFilter, sortBy]);

  const handleLoadDemo = async () => {
    const demo = createDemoBook();
    await saveBook(demo);
    onRefreshBooks();
    goeyToast.success('Buku Demo Ditambahkan', {
      description: 'Panduan Membaca LuminaRead siap dibuka.',
      showProgress: true,
    });
  };

  const handleDeleteBook = (id: string, title: string) => {
    goeyToast.warning(`Hapus "${title}" dari rak?`, {
      description: 'File buku dan posisi bacaan akan dihapus dari penyimpanan lokal.',
      showProgress: true,
      action: {
        label: 'Hapus Sekarang',
        onClick: async () => {
          await deleteBook(id);
          onRefreshBooks();
          goeyToast.success(`"${title}" berhasil dihapus.`);
        },
      },
    });
  };

  const handleResetProgress = async (id: string, title: string) => {
    await updateBookProgress(id, 0, 1);
    onRefreshBooks();
    goeyToast.info('Progres Direset', {
      description: `"${title}" kembali ke halaman pertama.`,
      showProgress: true,
    });
  };

  return (
    <div
      data-theme={settings.theme}
      className="min-h-screen pb-24 sm:pb-12 transition-colors duration-200"
      style={{
        backgroundColor: 'var(--bg-page)',
        color: 'var(--text-primary)',
      }}
    >
      <input
        ref={quickFileInputRef}
        type="file"
        accept=".pdf,.epub,application/pdf,application/epub+zip,application/x-epub+zip"
        className="hidden"
        onChange={(e) => handleQuickAddFile(e.target.files)}
      />

      {/* Crisp Editorial Header */}
      <header
        className="sticky top-0 z-30 backdrop-blur-md border-b transition-colors"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--bg-surface) 85%, transparent)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          {/* Brand & Compact Collection Status */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 shadow-xs"
              style={{
                backgroundColor: 'var(--accent)',
                color: '#ffffff',
              }}
            >
              <Library className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-editorial text-lg sm:text-xl font-bold tracking-tight truncate">
                  LuminaRead
                </span>
                {isOffline && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold"
                    style={{
                      backgroundColor: 'var(--accent-bg)',
                      color: 'var(--accent-text)',
                    }}
                  >
                    <WifiOff className="w-3 h-3" />
                    Offline
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsBackupModalOpen(true)}
              title="Backup & Pulihkan Lokal"
              aria-label="Backup & Pulihkan Lokal"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all active:scale-95 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <Archive className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              <span className="hidden md:inline">Backup</span>
            </button>

            {!isStandalone && (
              <button
                onClick={handleInstallPwa}
                title="Pasang sebagai Aplikasi Offline (PWA)"
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all active:scale-95"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              >
                <Download className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                <span className="hidden md:inline">Install App</span>
              </button>
            )}

            <button
              onClick={() => handleLoadDemo()}
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all active:scale-95"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-secondary)',
              }}
            >
              <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              <span>Demo</span>
            </button>

            <button
              onClick={() => quickFileInputRef.current?.click()}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white shadow-xs transition-all active:scale-95"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Buku</span>
            </button>

            {/* Segmented Theme Switcher */}
            <div
              className="flex items-center p-0.5 rounded-lg border"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-color)',
              }}
            >
              <button
                onClick={() => setTheme('light')}
                title="Light"
                aria-label="Tema Terang"
                className={`p-1.5 rounded-md transition-all ${
                  settings.theme === 'light' ? 'bg-white shadow-xs text-amber-700' : 'opacity-55 hover:opacity-100'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setTheme('sepia')}
                title="Sepia"
                aria-label="Tema Sepia"
                className={`p-1.5 rounded-md transition-all ${
                  settings.theme === 'sepia' ? 'bg-[#EFE6D0] shadow-xs text-amber-900' : 'opacity-55 hover:opacity-100'
                }`}
              >
                <Coffee className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setTheme('dark')}
                title="Midnight Dark"
                aria-label="Tema Gelap"
                className={`p-1.5 rounded-md transition-all ${
                  settings.theme === 'dark' ? 'bg-zinc-800 shadow-xs text-amber-400' : 'opacity-55 hover:opacity-100'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-7 space-y-6">
        {/* Top Library Summary & Continue Reading Spotlight */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h1 className="font-editorial text-2xl sm:text-3xl font-bold tracking-tight">
                Perpustakaan Pribadi
              </h1>
              <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Tersimpan aman secara offline di memori perangkat Anda.
              </p>
            </div>

            {/* Compact Monospace Stats Strip */}
            <div
              className="flex items-center gap-3 px-3 py-1.5 rounded-lg border text-[11px] font-mono tabular-nums"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-secondary)',
              }}
            >
              <span>
                <strong style={{ color: 'var(--text-primary)' }}>{totalBooks}</strong> Koleksi
              </span>
              <span style={{ color: 'var(--border-color)' }}>|</span>
              <span>
                <strong style={{ color: 'var(--accent)' }}>{readingBooks}</strong> Dibaca
              </span>
              <span style={{ color: 'var(--border-color)' }}>|</span>
              <span>
                <strong className="text-emerald-600 dark:text-emerald-400">{completedBooks}</strong> Tamat
              </span>
            </div>
          </div>

          {/* Local Storage Capacity Indicator & Low-Space Warning (L1b) */}
          {storageStatus && (
            <div
              className="rounded-xl border p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              style={{
                backgroundColor:
                  storageStatus.level === 'critical'
                    ? 'rgba(239, 68, 68, 0.08)'
                    : storageStatus.level === 'warning'
                    ? 'rgba(245, 158, 11, 0.08)'
                    : 'var(--bg-surface)',
                borderColor:
                  storageStatus.level === 'critical'
                    ? 'rgba(239, 68, 68, 0.35)'
                    : storageStatus.level === 'warning'
                    ? 'rgba(245, 158, 11, 0.35)'
                    : 'var(--border-color)',
              }}
            >
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                    {storageStatus.level === 'normal' ? (
                      <HardDrive className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                    ) : (
                      <AlertTriangle
                        className={`w-3.5 h-3.5 shrink-0 ${
                          storageStatus.level === 'critical' ? 'text-red-500' : 'text-amber-500'
                        }`}
                      />
                    )}
                    <span>
                      {storageStatus.level === 'critical'
                        ? 'Penyimpanan Hampir Penuh!'
                        : storageStatus.level === 'warning'
                        ? 'Ruang Penyimpanan Menipis'
                        : 'Kapasitas Penyimpanan Lokal'}
                    </span>
                  </span>
                  <span className="font-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {storageStatus.quotaAvailable && storageStatus.quotaBytes !== null
                      ? `${formatBytes(storageStatus.usedBytes)} / ${formatBytes(storageStatus.quotaBytes)} (${storageStatus.usagePercent}%)`
                      : `Koleksi: ${formatBytes(storageStatus.libraryBytes)}`}
                  </span>
                </div>

                {storageStatus.quotaAvailable && storageStatus.usagePercent !== null && (
                  <div className="h-1.5 w-full rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${storageStatus.usagePercent}%`,
                        backgroundColor:
                          storageStatus.level === 'critical'
                            ? '#EF4444'
                            : storageStatus.level === 'warning'
                            ? '#F59E0B'
                            : 'var(--accent)',
                      }}
                    />
                  </div>
                )}

                {storageStatus.level !== 'normal' && (
                  <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {STORAGE_FULL_GUIDANCE}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setIsBackupModalOpen(true)}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold shrink-0 hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              >
                <Archive className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                <span>Backup & Pulihkan</span>
              </button>
            </div>
          )}

          {/* Continue Reading Spotlight (only when a book is currently in progress) */}
          {latestReadingBook && (
            <div
              onClick={() => onOpenBook(latestReadingBook)}
              className="group cursor-pointer rounded-xl border p-3.5 sm:p-4 flex items-center justify-between gap-4 transition-all hover:shadow-sm active:scale-[0.995]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-color)',
              }}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-16 rounded-md overflow-hidden shrink-0 border border-black/10 dark:border-white/10 shadow-xs bg-zinc-900">
                  {latestReadingBook.coverUrl ? (
                    <img
                      src={latestReadingBook.coverUrl}
                      alt={latestReadingBook.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-[9px] font-mono text-amber-400 uppercase">
                      {latestReadingBook.format}
                    </div>
                  )}
                </div>

                <div className="min-w-0">
                  <span
                    className="text-[10px] font-mono uppercase tracking-wider font-semibold"
                    style={{ color: 'var(--accent)' }}
                  >
                    Lanjutkan Membaca
                  </span>
                  <h2 className="text-sm sm:text-base font-semibold truncate tracking-tight">
                    {latestReadingBook.title}
                  </h2>
                  <div className="flex items-center gap-2.5 mt-1.5">
                    <div
                      className="w-28 sm:w-40 h-1.5 rounded-full overflow-hidden"
                      style={{ backgroundColor: 'var(--bg-subtle)' }}
                    >
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.min(100, Math.round(latestReadingBook.readingProgress))}%`,
                          backgroundColor: 'var(--accent)',
                        }}
                      />
                    </div>
                    <span
                      className="text-[11px] font-mono tabular-nums font-semibold"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {Math.round(latestReadingBook.readingProgress)}%
                    </span>
                  </div>
                </div>
              </div>

              <span
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white shrink-0 transition-transform group-hover:translate-x-0.5"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <span className="hidden sm:inline">Buka</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </div>
          )}

          {/* Compact Uploader */}
          <DropzoneUploader
            compact={books.length > 0}
            onBookAdded={(newBook) => {
              onRefreshBooks();
              onOpenBook(newBook);
            }}
          />
        </section>

        {/* Filter & Search Bar */}
        <section
          className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 pt-4 border-t"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {/* Search Box */}
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari judul atau penulis..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border text-xs sm:text-sm font-medium focus:outline-none transition-all"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          {/* Filter Pills + Sort */}
          <div className="flex flex-wrap items-center justify-between md:justify-end gap-2">
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {[
                { id: 'all', label: 'Semua' },
                { id: 'reading', label: 'Dibaca' },
                { id: 'completed', label: 'Tamat' },
                { id: 'pdf', label: 'PDF' },
                { id: 'epub', label: 'EPUB' },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setSelectedFilter(f.id as 'all' | 'pdf' | 'epub' | 'reading' | 'completed')}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all active:scale-95 shrink-0"
                  style={{
                    backgroundColor:
                      selectedFilter === f.id ? 'var(--accent)' : 'var(--bg-subtle)',
                    color: selectedFilter === f.id ? '#ffffff' : 'var(--text-secondary)',
                    border: '1px solid',
                    borderColor:
                      selectedFilter === f.id ? 'var(--accent)' : 'var(--border-color)',
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'lastRead' | 'title' | 'progress')}
                className="border rounded-lg px-2.5 py-1.5 text-xs font-semibold focus:outline-none cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="lastRead">Terakhir Dibaca</option>
                <option value="title">Judul (A-Z)</option>
                <option value="progress">Progres</option>
              </select>
            </div>
          </div>
        </section>

        {/* Bookshelf Grid */}
        <section>
          {filteredBooks.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5 sm:gap-7 justify-items-center">
              {filteredBooks.map((book) => (
                <BookCard
                  key={book.id}
                  book={book}
                  onOpen={onOpenBook}
                  onDelete={(id) => handleDeleteBook(id, book.title)}
                  onResetProgress={(id) => handleResetProgress(id, book.title)}
                />
              ))}
            </div>
          ) : (
            <div
              className="py-16 px-4 rounded-2xl border flex flex-col items-center justify-center text-center gap-3"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div
                className="w-12 h-12 rounded-xl flex items-center justify-center"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--accent)',
                }}
              >
                <BookOpen className="w-6 h-6" />
              </div>
              <h3 className="font-editorial text-lg font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                {books.length === 0 ? 'Rak Buku Masih Kosong' : 'Tidak Ada Buku yang Cocok'}
              </h3>
              <p className="text-xs max-w-sm" style={{ color: 'var(--text-muted)' }}>
                {books.length === 0
                  ? 'Pilih file PDF atau EPUB dari penyimpanan perangkat Anda, atau muat buku panduan demo untuk langsung mencoba.'
                  : 'Coba ubah kata kunci pencarian atau filter kategori di atas.'}
              </p>
              {books.length === 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2 mt-2">
                  <button
                    onClick={() => quickFileInputRef.current?.click()}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs font-semibold shadow-sm transition-all active:scale-95"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    <Plus className="w-4 h-4" />
                    Pilih File dari Perangkat
                  </button>
                  <button
                    onClick={() => handleLoadDemo()}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg border text-xs font-semibold transition-all active:scale-95"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-color)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                    Muat Buku Demo
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </main>

      {/* Mobile Floating Action Button for instant local storage file picking */}
      <button
        onClick={() => quickFileInputRef.current?.click()}
        aria-label="Tambah Buku dari Penyimpanan Lokal"
        className="sm:hidden fixed right-4 bottom-5 z-40 flex items-center gap-2 px-4 py-3 rounded-full text-white text-xs font-bold shadow-xl transition-transform active:scale-95"
        style={{
          backgroundColor: 'var(--accent)',
          bottom: 'max(1.25rem, env(safe-area-inset-bottom))',
        }}
      >
        <Plus className="w-4 h-4" />
        <span>Buka File</span>
      </button>
      <BackupModal
        isOpen={isBackupModalOpen}
        onClose={() => setIsBackupModalOpen(false)}
        onRestored={onRefreshBooks}
      />
    </div>
  );
}
