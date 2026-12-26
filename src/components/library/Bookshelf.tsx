'use client';

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import Image from 'next/image';
import type { Book, Collection, CollectionKind, NavigationTarget } from '@/types/book';
import BookCard from './BookCard';
import DropzoneUploader from './DropzoneUploader';
import BackupModal from './BackupModal';
import FeedbackModal from './FeedbackModal';
import ReadingStatsModal from './ReadingStatsModal';
import KnowledgeLibraryModal from './KnowledgeLibraryModal';
import GoogleDriveSyncModal from './GoogleDriveSyncModal';
import AiSettingsModal from '@/components/reader/AiSettingsModal';
import { createDemoBook } from '@/lib/demo/sampleBook';
import { parseBookFile } from '@/lib/parsers/bookParser';
import {
  saveBook,
  updateBookProgress,
  findBookByContentHash,
  StorageFullError,
  getAllCollections,
  getTrashedBooks,
  createCollection,
  deleteCollection,
  setBookCollections,
  moveBookToTrash,
  restoreBookFromTrash,
  permanentlyDeleteBook,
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
import { COLOR_THEMES, resolveColorTheme } from '@/lib/theme/colorThemes';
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
  Folder,
  Tag,
  Trash2,
  X,
  MessageSquare,
  BarChart3,
  Cloud,
  Bot,
  ChevronDown,
  Palette,
  Check,
} from 'lucide-react';

interface BookshelfProps {
  books: Book[];
  onOpenBook: (book: Book, target?: NavigationTarget) => void;
  onRefreshBooks: () => void;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export default function Bookshelf({ books, onOpenBook, onRefreshBooks }: BookshelfProps) {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedFilter, setSelectedFilter] = useState<'all' | 'pdf' | 'epub' | 'txt' | 'reading' | 'completed'>('all');
  const [sortBy, setSortBy] = useState<'lastRead' | 'title' | 'progress'>('lastRead');
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [isStandalone] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(display-mode: standalone)').matches ||
        Boolean((navigator as unknown as { standalone?: boolean }).standalone)
      : false
  );
  const [offlineStatus, setOfflineStatus] = useState<{
    ready: boolean;
    coreOk: boolean;
    pdfOk: boolean;
    epubOk: boolean;
    failedCount: number;
  } | null>(() => (typeof window !== 'undefined' ? window.__luminaOfflineStatus ?? null : null));
  const [isBackupModalOpen, setIsBackupModalOpen] = useState<boolean>(false);
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState<boolean>(false);
  const [isStatsModalOpen, setIsStatsModalOpen] = useState<boolean>(false);
  const [isKnowledgeModalOpen, setIsKnowledgeModalOpen] = useState<boolean>(false);
  const [isDriveSyncModalOpen, setIsDriveSyncModalOpen] = useState<boolean>(false);
  const [isAiSettingsOpen, setIsAiSettingsOpen] = useState<boolean>(false);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState<boolean>(false);
  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState<boolean>(false);
  const [storageStatus, setStorageStatus] = useState<StorageStatus | null>(null);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [trashedBooks, setTrashedBooks] = useState<Book[]>([]);
  const [selectedShelfView, setSelectedShelfView] = useState<'all' | 'trash' | string>('all');
  const [isCreatingCollection, setIsCreatingCollection] = useState<boolean>(false);
  const [newCollectionName, setNewCollectionName] = useState<string>('');
  const [newCollectionKind, setNewCollectionKind] = useState<CollectionKind>('collection');
  const [confirmPermanentBook, setConfirmPermanentBook] = useState<Book | null>(null);

  const refreshLibraryMeta = useCallback(async () => {
    const [cols, trashed] = await Promise.all([getAllCollections(), getTrashedBooks()]);
    setCollections(cols);
    setTrashedBooks(trashed);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getStorageStatus({ books }),
      getAllCollections(),
      getTrashedBooks(),
    ]).then(([status, cols, trashed]) => {
      if (cancelled) return;
      setStorageStatus(status);
      setCollections(cols);
      setTrashedBooks(trashed);
    });
    return () => {
      cancelled = true;
    };
  }, [books]);

  const quickFileInputRef = useRef<HTMLInputElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const { settings, setTheme, setColorTheme } = useReaderStore();

  useEffect(() => {
    if (!isMoreMenuOpen && !isThemeMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setIsMoreMenuOpen(false);
      }
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setIsThemeMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMoreMenuOpen(false);
        setIsThemeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMoreMenuOpen, isThemeMenuOpen]);

  // Track online/offline, offline readiness & PWA installability
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    const handleOfflineStatus = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail) setOfflineStatus(detail);
    };
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('luminaread:offline-status', handleOfflineStatus);
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('luminaread:offline-status', handleOfflineStatus);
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
    if (ext !== 'pdf' && ext !== 'epub' && ext !== 'txt' && ext !== 'cbz' && ext !== 'mobi') {
      goeyToast.error('Format Tidak Didukung', {
        description: 'Pilih file PDF, EPUB, TXT, CBZ, atau MOBI dari perangkat Anda.',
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
    const source = selectedShelfView === 'trash' ? trashedBooks : books;
    return source
      .filter((book) => {
        if (
          selectedShelfView !== 'all' &&
          selectedShelfView !== 'trash' &&
          !book.collectionIds?.includes(selectedShelfView)
        ) {
          return false;
        }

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
  }, [books, trashedBooks, selectedShelfView, searchQuery, selectedFilter, sortBy]);

  const handleLoadDemo = async () => {
    const demo = createDemoBook();
    await saveBook(demo);
    onRefreshBooks();
    goeyToast.success('Buku Demo Ditambahkan', {
      description: 'Panduan Membaca LuminaRead siap dibuka.',
      showProgress: true,
    });
  };

  const handleMoveToTrash = async (id: string, title: string) => {
    await moveBookToTrash(id);
    await refreshLibraryMeta();
    onRefreshBooks();
    goeyToast.info(`"${title}" dipindahkan ke Tempat Sampah`, {
      description: 'Anda dapat memulihkannya kapan saja dari tab Tempat Sampah.',
    });
  };

  const handleRestoreFromTrash = async (id: string, title: string) => {
    await restoreBookFromTrash(id);
    await refreshLibraryMeta();
    onRefreshBooks();
    goeyToast.success(`"${title}" dipulihkan ke rak`, {
      description: 'Catatan, progres, dan keanggotaan koleksi tetap utuh.',
    });
  };

  const handlePermanentDeleteConfirmed = async () => {
    if (!confirmPermanentBook) return;
    const { id, title } = confirmPermanentBook;
    await permanentlyDeleteBook(id);
    setConfirmPermanentBook(null);
    await refreshLibraryMeta();
    onRefreshBooks();
    goeyToast.success(`"${title}" dihapus permanen.`);
  };

  const handleToggleBookCollection = async (bookId: string, collectionId: string) => {
    const target = books.find((b) => b.id === bookId);
    if (!target) return;
    const current = target.collectionIds ?? [];
    const next = current.includes(collectionId)
      ? current.filter((id) => id !== collectionId)
      : [...current, collectionId];
    await setBookCollections(bookId, next);
    onRefreshBooks();
  };

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCollectionName.trim()) return;
    try {
      const created = await createCollection(newCollectionName, newCollectionKind);
      setNewCollectionName('');
      setIsCreatingCollection(false);
      await refreshLibraryMeta();
      setSelectedShelfView(created.id);
      goeyToast.success(`${created.kind === 'folder' ? 'Folder' : 'Koleksi'} "${created.name}" dibuat`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat koleksi.';
      goeyToast.error(msg);
    }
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
      data-accent={resolveColorTheme(settings.colorTheme)}
      className="min-h-screen pb-24 sm:pb-12 transition-colors duration-200"
      style={{
        backgroundColor: 'var(--bg-page)',
        color: 'var(--text-primary)',
      }}
    >
      <input
        ref={quickFileInputRef}
        type="file"
        accept=".pdf,.epub,.txt,.cbz,.mobi,application/pdf,application/epub+zip,application/x-epub+zip,text/plain,application/vnd.comicbook+zip,application/x-mobipocket-ebook"
        className="hidden"
        onChange={(e) => handleQuickAddFile(e.target.files)}
      />

      {/* Crisp Minimalist Header */}
      <header
        className="sticky top-0 z-30 backdrop-blur-md border-b transition-colors"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--bg-surface) 88%, transparent)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-4">
          {/* Brand */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 shadow-xs"
              style={{
                backgroundColor: 'var(--accent)',
                color: '#ffffff',
              }}
            >
              <Library className="w-3.5 h-3.5" />
            </div>
            <span className="font-editorial text-lg font-bold tracking-tight whitespace-nowrap">
              LuminaRead
            </span>
            {isOffline ? (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--accent-bg)',
                  color: 'var(--accent-text)',
                }}
              >
                <WifiOff className="w-3 h-3" />
                Offline
              </span>
            ) : offlineStatus?.ready ? (
              <span
                title="Siap Offline — Inti: OK · PDF: OK · EPUB: OK"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono font-medium whitespace-nowrap border"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                <Check className="w-2.5 h-2.5 text-emerald-500" />
                <span className="sm:hidden">Siap</span>
                <span className="hidden sm:inline">Siap Offline</span>
              </span>
            ) : offlineStatus && offlineStatus.failedCount > 0 ? (
              <button
                type="button"
                onClick={() => window.__luminaRetryOfflineCache?.()}
                title={`Aset offline belum lengkap (PDF: ${offlineStatus.pdfOk ? 'Siap' : 'Belum'}, EPUB: ${offlineStatus.epubOk ? 'Siap' : 'Belum'}). Klik untuk coba lagi.`}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono font-medium whitespace-nowrap border cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--accent-text)',
                }}
              >
                <AlertTriangle className="w-2.5 h-2.5 text-amber-500" />
                <span className="sm:hidden">Coba Lagi</span>
                <span className="hidden sm:inline">Offline Sebagian · Coba Lagi</span>
              </button>
            ) : null}
          </div>

          {/* Primary Navigation (Desktop) */}
          <nav aria-label="Navigasi Perpustakaan" className="hidden lg:flex items-center gap-1">
            <button
              type="button"
              onClick={() => setIsKnowledgeModalOpen(true)}
              title="Perpustakaan Pengetahuan & Pencarian Lintas Buku"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Sparkles className="w-3.5 h-3.5 opacity-75" />
              <span>Pengetahuan</span>
            </button>

            <button
              type="button"
              onClick={() => setIsStatsModalOpen(true)}
              title="Statistik Membaca"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <BarChart3 className="w-3.5 h-3.5 opacity-75" />
              <span>Statistik</span>
            </button>

            <button
              type="button"
              onClick={() => setIsBackupModalOpen(true)}
              title="Backup & Pulihkan Lokal"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Archive className="w-3.5 h-3.5 opacity-75" />
              <span>Backup</span>
            </button>
          </nav>

          {/* Right Utility & Primary CTA */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Consolidated Tools Dropdown */}
            <div className="relative" ref={moreMenuRef}>
              <button
                type="button"
                onClick={() => setIsMoreMenuOpen((prev) => !prev)}
                aria-expanded={isMoreMenuOpen}
                aria-haspopup="menu"
                aria-label="Alat dan Pengaturan Lainnya"
                className="inline-flex items-center justify-center gap-1 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 px-2.5 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap transition-colors hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                style={{
                  backgroundColor: isMoreMenuOpen ? 'var(--bg-subtle)' : 'transparent',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 opacity-75" />
                <span className="hidden sm:inline">Alat</span>
                <ChevronDown
                  className={`w-3 h-3 opacity-60 transition-transform ${
                    isMoreMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isMoreMenuOpen && (
                <div
                  role="menu"
                  aria-label="Menu Alat"
                  className="absolute right-0 mt-1.5 w-60 rounded-xl border p-1.5 shadow-lg z-50"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-color)',
                  }}
                >
                  {/* Primary items shown inside menu on < lg screens */}
                  <div className="lg:hidden space-y-0.5 pb-1.5 mb-1.5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsMoreMenuOpen(false);
                        setIsKnowledgeModalOpen(true);
                      }}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-left transition-colors hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <Sparkles className="w-3.5 h-3.5 opacity-75" />
                      <span>Perpustakaan Pengetahuan</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsMoreMenuOpen(false);
                        setIsStatsModalOpen(true);
                      }}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-left transition-colors hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <BarChart3 className="w-3.5 h-3.5 opacity-75" />
                      <span>Statistik Membaca</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsMoreMenuOpen(false);
                        setIsBackupModalOpen(true);
                      }}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-left transition-colors hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <Archive className="w-3.5 h-3.5 opacity-75" />
                      <span>Backup & Pulihkan Lokal</span>
                    </button>
                  </div>

                  {/* Secondary Tools */}
                  <div className="space-y-0.5">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsMoreMenuOpen(false);
                        setIsDriveSyncModalOpen(true);
                      }}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-left transition-colors hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <Cloud className="w-3.5 h-3.5 opacity-75" />
                      <span>Sinkronisasi Google Drive</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsMoreMenuOpen(false);
                        setIsAiSettingsOpen(true);
                      }}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-left transition-colors hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <Bot className="w-3.5 h-3.5 opacity-75" />
                      <span>Pengaturan Asisten AI</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsMoreMenuOpen(false);
                        setIsFeedbackModalOpen(true);
                      }}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-left transition-colors hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <MessageSquare className="w-3.5 h-3.5 opacity-75" />
                      <span>Pusat Masukan & Voting</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsMoreMenuOpen(false);
                        handleLoadDemo();
                      }}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-left transition-colors hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <BookOpen className="w-3.5 h-3.5 opacity-75" />
                      <span>Muat Buku Demo</span>
                    </button>

                    {!isStandalone && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsMoreMenuOpen(false);
                          handleInstallPwa();
                        }}
                        className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-left transition-colors hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <Download className="w-3.5 h-3.5 opacity-75" />
                        <span>Pasang Aplikasi (PWA)</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Single Primary CTA */}
            <button
              type="button"
              onClick={() => quickFileInputRef.current?.click()}
              aria-label="Tambah Buku"
              className="inline-flex items-center justify-center gap-1.5 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold text-white whitespace-nowrap shrink-0 shadow-xs transition-all active:scale-95 cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              <span className="hidden sm:inline">Tambah Buku</span>
            </button>

            {/* Color Theme Picker Popover */}
            <div className="relative" ref={themeMenuRef}>
              <button
                type="button"
                onClick={() => setIsThemeMenuOpen((prev) => !prev)}
                aria-expanded={isThemeMenuOpen}
                aria-haspopup="menu"
                aria-label="Ubah Tema Warna"
                title="Ubah Tema Warna"
                className="inline-flex items-center justify-center gap-1.5 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 px-2 py-1.5 rounded-lg border text-xs font-medium transition-colors hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer shrink-0"
                style={{
                  backgroundColor: isThemeMenuOpen ? 'var(--bg-subtle)' : 'transparent',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <span
                  className="w-3 h-3 rounded-full shrink-0 border border-black/15 dark:border-white/25"
                  style={{
                    backgroundColor:
                      COLOR_THEMES.find((c) => c.id === resolveColorTheme(settings.colorTheme))?.swatch ??
                      'var(--accent)',
                  }}
                />
                <Palette className="w-3.5 h-3.5 opacity-75 hidden sm:block" />
              </button>

              {isThemeMenuOpen && (
                <div
                  role="menu"
                  aria-label="Pilihan Tema Warna"
                  className="absolute right-0 mt-1.5 w-52 rounded-xl border p-2 shadow-lg z-50 space-y-1.5"
                  style={{
                    backgroundColor: 'var(--bg-surface-elevated)',
                    borderColor: 'var(--border-color)',
                  }}
                >
                  <p
                    className="px-1.5 pt-0.5 text-[10px] font-mono font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Tema Warna
                  </p>
                  <div className="grid grid-cols-1 gap-0.5">
                    {COLOR_THEMES.map((ct) => {
                      const active = resolveColorTheme(settings.colorTheme) === ct.id;
                      return (
                        <button
                          key={ct.id}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setColorTheme(ct.id);
                            setIsThemeMenuOpen(false);
                          }}
                          className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--accent-bg)' : 'transparent',
                            color: active ? 'var(--accent-text)' : 'var(--text-primary)',
                          }}
                        >
                          <span className="flex items-center gap-2">
                            <span
                              className="w-3 h-3 rounded-full shrink-0 border border-black/15 dark:border-white/25"
                              style={{ backgroundColor: ct.swatch }}
                            />
                            <span>{ct.label}</span>
                          </span>
                          {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                  {/* Mode Tampilan inside popover on mobile (< sm) */}
                  <div
                    className="sm:hidden pt-1.5 mt-1.5 border-t space-y-1.5"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <p
                      className="px-1.5 text-[10px] font-mono font-semibold uppercase tracking-wider"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Mode Tampilan
                    </p>
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setTheme('light');
                          setIsThemeMenuOpen(false);
                        }}
                        className="flex items-center justify-center gap-1 py-2 rounded-lg border text-[11px] font-semibold cursor-pointer"
                        style={{
                          backgroundColor: settings.theme === 'light' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                          borderColor: settings.theme === 'light' ? 'var(--accent)' : 'var(--border-subtle)',
                          color: settings.theme === 'light' ? 'var(--accent-text)' : 'var(--text-primary)',
                        }}
                      >
                        <Sun className="w-3.5 h-3.5" />
                        <span>Light</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTheme('sepia');
                          setIsThemeMenuOpen(false);
                        }}
                        className="flex items-center justify-center gap-1 py-2 rounded-lg border text-[11px] font-semibold cursor-pointer"
                        style={{
                          backgroundColor: settings.theme === 'sepia' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                          borderColor: settings.theme === 'sepia' ? 'var(--accent)' : 'var(--border-subtle)',
                          color: settings.theme === 'sepia' ? 'var(--accent-text)' : 'var(--text-primary)',
                        }}
                      >
                        <Coffee className="w-3.5 h-3.5" />
                        <span>Sepia</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTheme('dark');
                          setIsThemeMenuOpen(false);
                        }}
                        className="flex items-center justify-center gap-1 py-2 rounded-lg border text-[11px] font-semibold cursor-pointer"
                        style={{
                          backgroundColor: settings.theme === 'dark' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                          borderColor: settings.theme === 'dark' ? 'var(--accent)' : 'var(--border-subtle)',
                          color: settings.theme === 'dark' ? 'var(--accent-text)' : 'var(--text-primary)',
                        }}
                      >
                        <Moon className="w-3.5 h-3.5" />
                        <span>Dark</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Compact Segmented Theme Switcher (desktop/tablet sm+) */}
            <div
              className="hidden sm:flex items-center p-0.5 rounded-lg border shrink-0"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <button
                type="button"
                onClick={() => setTheme('light')}
                title="Light"
                aria-label="Tema Terang"
                className={`p-1.5 rounded-md transition-all cursor-pointer ${
                  settings.theme === 'light' ? 'bg-white shadow-xs text-amber-700' : 'opacity-55 hover:opacity-100'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setTheme('sepia')}
                title="Sepia"
                aria-label="Tema Sepia"
                className={`p-1.5 rounded-md transition-all cursor-pointer ${
                  settings.theme === 'sepia' ? 'bg-[#EFE6D0] shadow-xs text-amber-900' : 'opacity-55 hover:opacity-100'
                }`}
              >
                <Coffee className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                title="Midnight Dark"
                aria-label="Tema Gelap"
                className={`p-1.5 rounded-md transition-all cursor-pointer ${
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
              className="flex flex-wrap items-center gap-2.5 px-3 py-1.5 rounded-lg border text-[11px] font-mono tabular-nums"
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
              {storageStatus && storageStatus.level === 'normal' && (
                <>
                  <span style={{ color: 'var(--border-color)' }}>|</span>
                  <span className="inline-flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                    <HardDrive className="w-3 h-3" style={{ color: 'var(--accent)' }} />
                    {storageStatus.quotaAvailable && storageStatus.usagePercent !== null
                      ? `${formatBytes(storageStatus.usedBytes)} (${storageStatus.usagePercent}%)`
                      : formatBytes(storageStatus.libraryBytes)}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Low-Space Warning Banner (only shown when storage is warning/critical) */}
          {storageStatus && storageStatus.level !== 'normal' && (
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
                    <AlertTriangle
                      className={`w-3.5 h-3.5 shrink-0 ${
                        storageStatus.level === 'critical' ? 'text-red-500' : 'text-amber-500'
                      }`}
                    />
                    <span>
                      {storageStatus.level === 'critical'
                        ? 'Penyimpanan Hampir Penuh!'
                        : 'Ruang Penyimpanan Menipis'}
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
                          storageStatus.level === 'critical' ? '#EF4444' : '#F59E0B',
                      }}
                    />
                  </div>
                )}

                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {STORAGE_FULL_GUIDANCE}
                </p>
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
                <div className="relative w-11 h-16 rounded-md overflow-hidden shrink-0 border border-black/10 dark:border-white/10 shadow-xs bg-zinc-900">
                  {latestReadingBook.coverUrl ? (
                    <Image
                      src={latestReadingBook.coverUrl}
                      alt={latestReadingBook.title}
                      fill
                      unoptimized
                      sizes="44px"
                      className="object-cover"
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

        {/* Collections, Folders & Trash Bar (L1c) */}
        <section className="space-y-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setSelectedShelfView('all')}
              className="px-3 py-1.5 rounded-full border text-xs font-bold transition-colors cursor-pointer"
              style={{
                backgroundColor: selectedShelfView === 'all' ? 'var(--accent)' : 'var(--bg-surface)',
                borderColor: selectedShelfView === 'all' ? 'var(--accent)' : 'var(--border-color)',
                color: selectedShelfView === 'all' ? '#ffffff' : 'var(--text-secondary)',
              }}
            >
              Semua ({books.length})
            </button>

            {collections.map((col) => {
              const isSelected = selectedShelfView === col.id;
              return (
                <div key={col.id} className="inline-flex items-center rounded-full border overflow-hidden" style={{
                  backgroundColor: isSelected ? 'var(--accent)' : 'var(--bg-surface)',
                  borderColor: isSelected ? 'var(--accent)' : 'var(--border-color)',
                  color: isSelected ? '#ffffff' : 'var(--text-secondary)',
                }}>
                  <button
                    type="button"
                    onClick={() => setSelectedShelfView(col.id)}
                    className="flex items-center gap-1.5 pl-3 pr-2 py-1.5 text-xs font-bold cursor-pointer"
                  >
                    {col.kind === 'folder' ? (
                      <Folder className="w-3 h-3" />
                    ) : (
                      <Tag className="w-3 h-3" />
                    )}
                    <span>{col.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteCollection(col.id);
                      if (selectedShelfView === col.id) setSelectedShelfView('all');
                      await refreshLibraryMeta();
                      onRefreshBooks();
                    }}
                    aria-label={`Hapus ${col.name}`}
                    className="pr-2.5 pl-1 py-1.5 opacity-75 hover:opacity-100 cursor-pointer"
                    title={`Hapus ${col.kind === 'folder' ? 'folder' : 'koleksi'}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => setIsCreatingCollection((prev) => !prev)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-full border border-dashed text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              style={{ borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}
            >
              <Plus className="w-3 h-3" />
              <span>Koleksi / Folder</span>
            </button>

            <button
              type="button"
              onClick={() => setSelectedShelfView('trash')}
              className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-bold transition-colors cursor-pointer"
              style={{
                backgroundColor: selectedShelfView === 'trash' ? '#DC2626' : 'var(--bg-surface)',
                borderColor: selectedShelfView === 'trash' ? '#DC2626' : 'var(--border-color)',
                color: selectedShelfView === 'trash' ? '#ffffff' : 'var(--text-secondary)',
              }}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Tempat Sampah ({trashedBooks.length})</span>
            </button>
          </div>

          {isCreatingCollection && (
            <form
              onSubmit={handleCreateCollection}
              className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl border"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-color)',
              }}
            >
              <select
                value={newCollectionKind}
                onChange={(e) => setNewCollectionKind(e.target.value as CollectionKind)}
                className="px-2.5 py-1.5 rounded-lg border text-xs font-semibold focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="collection">Koleksi</option>
                <option value="folder">Folder</option>
              </select>
              <input
                type="text"
                value={newCollectionName}
                onChange={(e) => setNewCollectionName(e.target.value)}
                placeholder="Nama folder atau koleksi baru..."
                autoFocus
                className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border text-xs focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg text-xs font-bold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                Buat
              </button>
              <button
                type="button"
                onClick={() => setIsCreatingCollection(false)}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                Batal
              </button>
            </form>
          )}
        </section>

        {/* Bookshelf Grid */}
        <section>
          {filteredBooks.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5 sm:gap-7 justify-items-center">
              {filteredBooks.map((book) => (
                <BookCard
                  key={book.id}
                  book={book}
                  collections={collections}
                  isTrashed={selectedShelfView === 'trash'}
                  onOpen={onOpenBook}
                  onDelete={(id) => handleMoveToTrash(id, book.title)}
                  onResetProgress={(id) => handleResetProgress(id, book.title)}
                  onToggleCollection={handleToggleBookCollection}
                  onRestoreFromTrash={(id) => handleRestoreFromTrash(id, book.title)}
                  onPermanentDelete={() => setConfirmPermanentBook(book)}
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
                {selectedShelfView === 'trash'
                  ? 'Tempat Sampah Kosong'
                  : books.length === 0
                  ? 'Rak Buku Masih Kosong'
                  : 'Tidak Ada Buku yang Cocok'}
              </h3>
              <p className="text-xs max-w-sm" style={{ color: 'var(--text-muted)' }}>
                {selectedShelfView === 'trash'
                  ? 'Buku yang dihapus dari rak akan muncul di sini sebelum dihapus permanen.'
                  : books.length === 0
                  ? 'Pilih file PDF atau EPUB dari penyimpanan perangkat Anda, atau muat buku panduan demo untuk langsung mencoba.'
                  : 'Coba ubah kata kunci pencarian atau filter kategori di atas.'}
              </p>
              {selectedShelfView !== 'trash' && books.length === 0 && (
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
        onRestored={() => {
          refreshLibraryMeta();
          onRefreshBooks();
        }}
      />

      <FeedbackModal
        isOpen={isFeedbackModalOpen}
        onClose={() => setIsFeedbackModalOpen(false)}
      />

      <ReadingStatsModal
        isOpen={isStatsModalOpen}
        books={books}
        onClose={() => setIsStatsModalOpen(false)}
        onOpenBook={onOpenBook}
      />

      <KnowledgeLibraryModal
        isOpen={isKnowledgeModalOpen}
        books={books}
        onClose={() => setIsKnowledgeModalOpen(false)}
        onOpenBookAtTarget={(book, target) => onOpenBook(book, target)}
      />

      <GoogleDriveSyncModal
        isOpen={isDriveSyncModalOpen}
        onClose={() => setIsDriveSyncModalOpen(false)}
        onSynced={() => {
          refreshLibraryMeta();
          onRefreshBooks();
        }}
      />

      <AiSettingsModal
        isOpen={isAiSettingsOpen}
        onClose={() => setIsAiSettingsOpen(false)}
      />

      {/* Explicit Confirmation Dialog for Permanent Deletion */}
      {confirmPermanentBook && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          onClick={() => setConfirmPermanentBook(null)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-label="Konfirmasi Hapus Permanen"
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
                <h3 className="text-sm font-bold">Hapus Permanen?</h3>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  “{confirmPermanentBook.title}” beserta seluruh bookmark, sorotan, dan catatannya akan dihapus permanen dan tidak dapat dipulihkan.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmPermanentBook(null)}
                className="px-3.5 py-2 rounded-xl border text-xs font-bold hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                style={{ borderColor: 'var(--border-color)' }}
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handlePermanentDeleteConfirmed}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-red-600 hover:bg-red-700 cursor-pointer"
              >
                Hapus Permanen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
