'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  Annotation,
  Book,
  Bookmark,
  Flashcard,
  FlashcardReviewRating,
  HighlightColor,
  NavigationTarget,
} from '@/types/book';
import { db, deleteFlashcard, saveFlashcard } from '@/lib/db';
import {
  createFlashcardFromAnnotation,
  flashcardToNavigationTarget,
  getActiveFlashcards,
  getDueFlashcards,
  scheduleNextFlashcardReview,
} from '@/lib/knowledge/flashcards';
import { HIGHLIGHT_COLOR_LIST } from '@/lib/reader/annotations';
import {
  buildBookKnowledgeSummaries,
  collectKnowledgeItems,
  filterKnowledgeItems,
  searchCrossBookKnowledge,
  type CrossBookKnowledgeItem,
} from '@/lib/knowledge/libraryKnowledge';
import { searchActiveBookFile } from '@/lib/knowledge/bookContentSearch';
import {
  buildObsidianMarkdownForBook,
  exportObsidianVaultZip,
  sanitizeMarkdownFilename,
} from '@/lib/knowledge/markdownExport';
import type { QuoteCardInput } from '@/lib/knowledge/quoteCard';
import QuoteCardModal from './QuoteCardModal';
import NotionExportModal from './NotionExportModal';
import { goeyToast } from 'goey-toast';
import {
  BookOpen,
  Highlighter,
  Bookmark as BookmarkIcon,
  Search,
  Sparkles,
  X,
  ArrowUpRight,
  Loader2,
  FileDown,
  Image as ImageIcon,
  Layers,
  RotateCw,
  Trash2,
} from 'lucide-react';

interface KnowledgeLibraryModalProps {
  isOpen: boolean;
  books: Book[];
  onClose: () => void;
  onOpenBookAtTarget: (book: Book, target?: NavigationTarget) => void;
}

export default function KnowledgeLibraryModal({
  isOpen,
  books,
  onClose,
  onOpenBookAtTarget,
}: KnowledgeLibraryModalProps) {
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [allBooks, setAllBooks] = useState<Book[]>(books);
  const [query, setQuery] = useState<string>('');
  const [bookFilter, setBookFilter] = useState<string>('all');
  const [chapterFilter, setChapterFilter] = useState<string>('all');
  const [colorFilter, setColorFilter] = useState<HighlightColor | 'all'>('all');
  const [includeBookContent, setIncludeBookContent] = useState<boolean>(false);
  const [contentResults, setContentResults] = useState<CrossBookKnowledgeItem[] | null>(null);
  const [isSearchingContent, setIsSearchingContent] = useState<boolean>(false);
  const [activeView, setActiveView] = useState<'items' | 'summaries' | 'flashcards'>('items');
  const [flippedCardIds, setFlippedCardIds] = useState<Record<string, boolean>>({});
  const [quoteCardInput, setQuoteCardInput] = useState<QuoteCardInput | null>(null);
  const [isNotionModalOpen, setIsNotionModalOpen] = useState<boolean>(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    Promise.all([
      db.books.toArray(),
      db.annotations.toArray(),
      db.bookmarks.toArray(),
      db.flashcards.toArray(),
    ]).then(([dbBooks, dbAnns, dbBookmarks, dbFlashcards]) => {
      if (cancelled) return;
      setAllBooks(dbBooks);
      setAnnotations(dbAnns);
      setBookmarks(dbBookmarks);
      setFlashcards(dbFlashcards);
    });
    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
  }, [isOpen]);

  const activeBooks = useMemo(
    () => allBooks.filter((b) => !b.deletedAt),
    [allBooks]
  );

  const bookMap = useMemo(() => {
    const map = new Map<string, Book>();
    for (const b of activeBooks) map.set(b.id, b);
    return map;
  }, [activeBooks]);

  const summaries = useMemo(
    () => buildBookKnowledgeSummaries(activeBooks, annotations, bookmarks),
    [activeBooks, annotations, bookmarks]
  );

  const allKnowledgeItems = useMemo(
    () => collectKnowledgeItems(activeBooks, annotations, bookmarks),
    [activeBooks, annotations, bookmarks]
  );

  const availableChapters = useMemo(() => {
    const subset =
      bookFilter === 'all'
        ? allKnowledgeItems
        : allKnowledgeItems.filter((it) => it.bookId === bookFilter);
    return Array.from(new Set(subset.map((it) => it.chapterLabel))).sort();
  }, [allKnowledgeItems, bookFilter]);

  const filteredItems = useMemo(() => {
    if (contentResults && includeBookContent && query.trim()) {
      return contentResults;
    }
    return filterKnowledgeItems(allKnowledgeItems, {
      bookId: bookFilter,
      chapter: chapterFilter,
      color: colorFilter,
      query,
    });
  }, [
    allKnowledgeItems,
    bookFilter,
    chapterFilter,
    colorFilter,
    query,
    contentResults,
    includeBookContent,
  ]);

  useEffect(() => {
    abortRef.current?.abort();
    if (!isOpen || !includeBookContent || !query.trim()) {
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;

    const timer = setTimeout(async () => {
      setIsSearchingContent(true);
      try {
        const res = await searchCrossBookKnowledge({
          query,
          books: activeBooks,
          annotations,
          bookmarks,
          filters: {
            bookId: bookFilter,
            chapter: chapterFilter,
            color: colorFilter,
          },
          searchBookContent: searchActiveBookFile,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setContentResults(res);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearchingContent(false);
        }
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    isOpen,
    includeBookContent,
    query,
    activeBooks,
    annotations,
    bookmarks,
    bookFilter,
    chapterFilter,
    colorFilter,
  ]);

  const activeFlashcards = useMemo(
    () => getActiveFlashcards(flashcards, activeBooks),
    [flashcards, activeBooks]
  );

  const dueFlashcards = useMemo(
    () => getDueFlashcards(flashcards, activeBooks),
    [flashcards, activeBooks]
  );

  const handleCreateFlashcard = async (annId: string) => {
    const ann = annotations.find((a) => a.id === annId);
    if (!ann) return;
    const book = bookMap.get(ann.bookId);
    if (!book) return;
    const existing = flashcards.find((fc) => fc.annotationId === ann.id);
    if (existing) {
      setActiveView('flashcards');
      goeyToast.info('Flashcard untuk sorotan ini sudah tersedia.');
      return;
    }
    const card = createFlashcardFromAnnotation({
      annotation: ann,
      bookTitle: book.title,
    });
    await saveFlashcard(card);
    setFlashcards((prev) => [card, ...prev]);
    goeyToast.success('Flashcard dibuat dari sorotan.');
  };

  const handleReviewFlashcard = async (
    card: Flashcard,
    rating: FlashcardReviewRating
  ) => {
    const updated = scheduleNextFlashcardReview(card, rating);
    await saveFlashcard(updated);
    setFlashcards((prev) => prev.map((fc) => (fc.id === updated.id ? updated : fc)));
    setFlippedCardIds((prev) => ({ ...prev, [card.id]: false }));
    goeyToast.success(
      `Ulasan disimpan · Jadwal berikutnya ${updated.intervalDays} hari lagi`
    );
  };

  const handleDeleteFlashcard = async (id: string) => {
    await deleteFlashcard(id);
    setFlashcards((prev) => prev.filter((fc) => fc.id !== id));
    goeyToast.info('Flashcard dihapus.');
  };

  if (!isOpen) return null;

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportBookMarkdown = (book: Book) => {
    const md = buildObsidianMarkdownForBook(book, annotations, bookmarks);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    triggerDownload(blob, `${sanitizeMarkdownFilename(book.title)}.md`);
    goeyToast.success(`Markdown Obsidian untuk "${book.title}" diunduh.`);
  };

  const handleExportAllVaultZip = async () => {
    const res = await exportObsidianVaultZip(activeBooks, annotations, bookmarks);
    triggerDownload(res.blob, res.filename);
    goeyToast.success(`Vault Obsidian (${res.fileCount} buku) diunduh.`);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Perpustakaan Pengetahuan Pribadi"
        className="w-full max-w-2xl max-h-[86dvh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden"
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
            <Sparkles className="w-5 h-5" style={{ color: 'var(--accent)' }} />
            <div>
              <h2 className="text-base font-bold">Personal Knowledge Library</h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Ringkasan per buku, pencarian lintas koleksi & catatan (buku di sampah dikecualikan)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Perpustakaan Pengetahuan"
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* View Tabs + Search & Multi-Filters */}
        <div
          className="px-5 py-3 border-b space-y-2.5"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-subtle)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActiveView('items')}
                className="px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer"
                style={{
                  backgroundColor: activeView === 'items' ? 'var(--accent-bg)' : 'var(--bg-surface)',
                  borderColor: activeView === 'items' ? 'var(--accent)' : 'var(--border-color)',
                  color: activeView === 'items' ? 'var(--accent-text)' : 'var(--text-primary)',
                }}
              >
                Catatan & Pencarian ({filteredItems.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveView('summaries')}
                className="px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer"
                style={{
                  backgroundColor: activeView === 'summaries' ? 'var(--accent-bg)' : 'var(--bg-surface)',
                  borderColor: activeView === 'summaries' ? 'var(--accent)' : 'var(--border-color)',
                  color: activeView === 'summaries' ? 'var(--accent-text)' : 'var(--text-primary)',
                }}
              >
                Ringkasan per Buku ({summaries.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveView('flashcards')}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer"
                style={{
                  backgroundColor: activeView === 'flashcards' ? 'var(--accent-bg)' : 'var(--bg-surface)',
                  borderColor: activeView === 'flashcards' ? 'var(--accent)' : 'var(--border-color)',
                  color: activeView === 'flashcards' ? 'var(--accent-text)' : 'var(--text-primary)',
                }}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Flashcard ({dueFlashcards.length}/{activeFlashcards.length})</span>
              </button>
              <button
                type="button"
                onClick={handleExportAllVaultZip}
                aria-label="Ekspor Vault Obsidian (.zip)"
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              >
                <FileDown className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                <span>Ekspor Obsidian (.zip)</span>
              </button>
              <button
                type="button"
                onClick={() => setIsNotionModalOpen(true)}
                aria-label="Ekspor ke Notion"
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              >
                <ArrowUpRight className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                <span>Ekspor Notion</span>
              </button>
            </div>

            <label className="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={includeBookContent}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setIncludeBookContent(checked);
                  if (!checked) setContentResults(null);
                }}
              />
              <span>Sertakan isi teks buku</span>
            </label>
          </div>

          {activeView === 'items' && (
            <>
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2"
                  style={{ color: 'var(--text-muted)' }}
                />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => {
                    const next = e.target.value;
                    setQuery(next);
                    if (!next.trim()) setContentResults(null);
                  }}
                  aria-label="Cari lintas buku, catatan, dan sorotan"
                  placeholder="Cari istilah di seluruh buku aktif, sorotan, & catatan..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl border text-xs"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-color)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <select
                  aria-label="Filter berdasarkan buku"
                  value={bookFilter}
                  onChange={(e) => {
                    setBookFilter(e.target.value);
                    setChapterFilter('all');
                  }}
                  className="px-2.5 py-1.5 rounded-lg border"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-color)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="all">Semua Buku ({activeBooks.length})</option>
                  {activeBooks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter berdasarkan bab atau halaman"
                  value={chapterFilter}
                  onChange={(e) => setChapterFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-color)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="all">Semua Bab / Halaman</option>
                  {availableChapters.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter berdasarkan warna sorotan"
                  value={colorFilter}
                  onChange={(e) => setColorFilter(e.target.value as HighlightColor | 'all')}
                  className="px-2.5 py-1.5 rounded-lg border"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-color)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="all">Semua Warna</option>
                  {HIGHLIGHT_COLOR_LIST.map((c) => (
                    <option key={c.id} value={c.id}>
                      Warna {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-2.5">
          {isSearchingContent && (
            <div className="flex items-center gap-2 text-xs py-2" style={{ color: 'var(--text-secondary)' }}>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Mencari di isi teks seluruh buku aktif...</span>
            </div>
          )}

          {activeView === 'flashcards' ? (
            activeFlashcards.length === 0 ? (
              <p className="text-xs text-center py-8" style={{ color: 'var(--text-muted)' }}>
                Belum ada flashcard. Klik “+ Flashcard” pada sorotan di tab Catatan & Pencarian untuk mulai berlatih ulasan berkala.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold">
                    Jatuh Tempo: {dueFlashcards.length} kartu · Total: {activeFlashcards.length} kartu
                  </span>
                </div>
                {activeFlashcards.map((card) => {
                  const isFlipped = Boolean(flippedCardIds[card.id]);
                  const isDue = dueFlashcards.some((d) => d.id === card.id);
                  const sourceBook = bookMap.get(card.bookId);
                  const navTarget = flashcardToNavigationTarget(card);

                  return (
                    <div
                      key={card.id}
                      className="p-3.5 rounded-xl border space-y-2.5"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        borderColor: isDue ? 'var(--accent)' : 'var(--border-color)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold truncate" style={{ color: 'var(--text-secondary)' }}>
                          {card.sourceLabel}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className="px-2 py-0.5 rounded font-semibold"
                            style={{
                              backgroundColor: isDue ? 'var(--accent-bg)' : 'var(--bg-surface)',
                              color: isDue ? 'var(--accent-text)' : 'var(--text-muted)',
                            }}
                          >
                            {isDue ? 'Jatuh Tempo' : `Ulas ${card.intervalDays}h lagi`}
                          </span>
                          {sourceBook && navTarget && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenBookAtTarget(sourceBook, navTarget);
                              }}
                              className="inline-flex items-center gap-0.5 font-semibold hover:underline cursor-pointer"
                              style={{ color: 'var(--accent-text)' }}
                            >
                              <span>Buka Sumber</span>
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteFlashcard(card.id)}
                            aria-label="Hapus flashcard"
                            className="p-1 rounded text-red-500 hover:bg-red-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div
                        className="p-3 rounded-lg border text-xs leading-relaxed"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-color)',
                        }}
                      >
                        {!isFlipped ? (
                          <p className="font-medium">“{card.front}”</p>
                        ) : (
                          <div className="space-y-1">
                            <p className="text-[11px] font-bold" style={{ color: 'var(--accent-text)' }}>
                              Jawaban / Catatan:
                            </p>
                            <p>{card.back}</p>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setFlippedCardIds((prev) => ({ ...prev, [card.id]: !isFlipped }))
                          }
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                          style={{ borderColor: 'var(--border-color)' }}
                        >
                          <RotateCw className="w-3 h-3" />
                          <span>{isFlipped ? 'Lihat Depan' : 'Balik Kartu'}</span>
                        </button>

                        {isFlipped && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            {(
                              [
                                { id: 'again', label: 'Ulangi' },
                                { id: 'hard', label: 'Sulit' },
                                { id: 'good', label: 'Baik' },
                                { id: 'easy', label: 'Mudah' },
                              ] as const
                            ).map((btn) => (
                              <button
                                key={btn.id}
                                type="button"
                                onClick={() => handleReviewFlashcard(card, btn.id)}
                                className="px-2.5 py-1 rounded-lg border font-bold cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                                style={{
                                  backgroundColor:
                                    btn.id === 'good' || btn.id === 'easy'
                                      ? 'var(--accent-bg)'
                                      : 'var(--bg-surface)',
                                  borderColor: 'var(--border-color)',
                                  color:
                                    btn.id === 'good' || btn.id === 'easy'
                                      ? 'var(--accent-text)'
                                      : 'var(--text-primary)',
                                }}
                              >
                                {btn.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : activeView === 'summaries' ? (
            summaries.length === 0 ? (
              <p className="text-xs text-center py-8" style={{ color: 'var(--text-muted)' }}>
                Belum ada buku aktif di perpustakaan Anda.
              </p>
            ) : (
              summaries.map((s) => (
                <div
                  key={s.book.id}
                  className="p-3.5 rounded-xl border space-y-2"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-color)',
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold truncate">{s.book.title}</p>
                      <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                        {s.book.author} · {s.book.format.toUpperCase()}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleExportBookMarkdown(s.book)}
                        className="px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                        style={{ borderColor: 'var(--border-color)' }}
                      >
                        .md
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenBookAtTarget(s.book);
                        }}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-white cursor-pointer"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        Buka
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-4 text-xs">
                    <span>
                      Sorotan: <strong>{s.highlightCount}</strong>
                    </span>
                    <span>
                      Catatan: <strong>{s.noteCount}</strong>
                    </span>
                    <span>
                      Bookmark: <strong>{s.bookmarkCount}</strong>
                    </span>
                  </div>
                </div>
              ))
            )
          ) : filteredItems.length === 0 ? (
            <p className="text-xs text-center py-8" style={{ color: 'var(--text-muted)' }}>
              Tidak ada sorotan, catatan, atau kecocokan yang ditemukan.
            </p>
          ) : (
            filteredItems.map((item) => {
              const targetBook = bookMap.get(item.bookId);
              const colorMeta = item.color
                ? HIGHLIGHT_COLOR_LIST.find((c) => c.id === item.color)
                : undefined;

              return (
                <div
                  key={item.id}
                  className="w-full p-3.5 rounded-xl border space-y-1.5"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-color)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-1.5 min-w-0 font-bold">
                      {item.sourceType === 'annotation' ? (
                        <Highlighter className="w-3.5 h-3.5 shrink-0" style={{ color: colorMeta?.swatch || 'var(--accent)' }} />
                      ) : item.sourceType === 'bookmark' ? (
                        <BookmarkIcon className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                      ) : (
                        <BookOpen className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                      )}
                      <span className="truncate">{item.bookTitle}</span>
                      <span style={{ color: 'var(--text-muted)' }}>· {item.chapterLabel}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {item.sourceType === 'annotation' && (
                        <button
                          type="button"
                          onClick={() => handleCreateFlashcard(item.id.replace(/^ann-/, ''))}
                          aria-label={`Buat flashcard dari ${item.bookTitle}`}
                          className="inline-flex items-center gap-1 font-semibold hover:underline cursor-pointer"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <Layers className="w-3 h-3" />
                          <span>+ Flashcard</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setQuoteCardInput({
                            quote: item.quoteOrSnippet,
                            note: item.note,
                            bookTitle: item.bookTitle,
                            author: item.bookAuthor,
                            sourceLabel: item.chapterLabel,
                          })
                        }
                        aria-label={`Buat kartu kutipan dari ${item.bookTitle}`}
                        className="inline-flex items-center gap-1 font-semibold hover:underline cursor-pointer"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <ImageIcon className="w-3 h-3" />
                        <span>Kartu</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!targetBook) return;
                          onClose();
                          onOpenBookAtTarget(targetBook, item.target);
                        }}
                        className="inline-flex items-center gap-0.5 font-semibold hover:underline cursor-pointer"
                        style={{ color: 'var(--accent-text)' }}
                      >
                        <span>Buka</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed line-clamp-3">
                    “{item.quoteOrSnippet}”
                  </p>
                  {item.note && (
                    <p
                      className="text-[11px] italic px-2.5 py-1 rounded-lg"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      Catatan: {item.note}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      <QuoteCardModal
        isOpen={Boolean(quoteCardInput)}
        cardInput={quoteCardInput}
        onClose={() => setQuoteCardInput(null)}
      />

      <NotionExportModal
        isOpen={isNotionModalOpen}
        books={activeBooks}
        annotations={annotations}
        onClose={() => setIsNotionModalOpen(false)}
      />
    </div>
  );
}
