import type {
  Annotation,
  Book,
  Bookmark,
  BookSearchResult,
  HighlightColor,
  NavigationTarget,
} from '@/types/book';
import {
  annotationToNavigationTarget,
  getAnnotationChapterLabel,
} from '@/lib/reader/annotations';
import { bookmarkToNavigationTarget } from '@/lib/reader/navigation';

export type KnowledgeSourceType = 'annotation' | 'bookmark' | 'content';

export interface CrossBookKnowledgeItem {
  id: string;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  format: Book['format'];
  sourceType: KnowledgeSourceType;
  quoteOrSnippet: string;
  note?: string;
  chapterLabel: string;
  color?: HighlightColor;
  target: NavigationTarget;
  timestamp: number;
}

export interface BookKnowledgeSummary {
  book: Book;
  highlightCount: number;
  noteCount: number;
  bookmarkCount: number;
  chapters: string[];
  recentItems: CrossBookKnowledgeItem[];
}

export interface KnowledgeFilterOptions {
  bookId?: string | 'all';
  chapter?: string | 'all';
  color?: HighlightColor | 'all';
  query?: string;
}

/**
 * Returns only active (non-trashed) books as a lookup map.
 */
export function buildActiveBooksMap(books: Book[]): Map<string, Book> {
  const map = new Map<string, Book>();
  for (const b of books) {
    if (!b.deletedAt) {
      map.set(b.id, b);
    }
  }
  return map;
}

/**
 * Converts annotations and bookmarks belonging to active (non-trashed) books
 * into unified knowledge items with exact navigation targets.
 */
export function collectKnowledgeItems(
  books: Book[],
  annotations: Annotation[],
  bookmarks: Bookmark[]
): CrossBookKnowledgeItem[] {
  const activeBooks = buildActiveBooksMap(books);
  const items: CrossBookKnowledgeItem[] = [];

  for (const ann of annotations) {
    const book = activeBooks.get(ann.bookId);
    if (!book) continue; // Trashed or missing books are excluded
    const target = annotationToNavigationTarget(ann);
    if (!target) continue;
    items.push({
      id: `ann-${ann.id}`,
      bookId: book.id,
      bookTitle: book.title,
      bookAuthor: book.author,
      format: book.format,
      sourceType: 'annotation',
      quoteOrSnippet: ann.quote,
      note: ann.note,
      chapterLabel: getAnnotationChapterLabel(ann),
      color: ann.color,
      target,
      timestamp: ann.updatedAt || ann.createdAt,
    });
  }

  for (const bm of bookmarks) {
    const book = activeBooks.get(bm.bookId);
    if (!book) continue;
    const target = bookmarkToNavigationTarget(book.format, bm.location);
    if (!target) continue;
    items.push({
      id: `bm-${bm.id}`,
      bookId: book.id,
      bookTitle: book.title,
      bookAuthor: book.author,
      format: book.format,
      sourceType: 'bookmark',
      quoteOrSnippet: bm.previewText?.trim() || bm.title,
      chapterLabel: bm.title,
      target,
      timestamp: bm.createdAt,
    });
  }

  return items.sort((a, b) => b.timestamp - a.timestamp);
}

/**
 * Builds per-book knowledge summaries (excluding books in Trash).
 */
export function buildBookKnowledgeSummaries(
  books: Book[],
  annotations: Annotation[],
  bookmarks: Bookmark[]
): BookKnowledgeSummary[] {
  const activeBooks = buildActiveBooksMap(books);
  const allItems = collectKnowledgeItems(books, annotations, bookmarks);

  const summaries: BookKnowledgeSummary[] = [];
  for (const book of activeBooks.values()) {
    const bookAnnotations = annotations.filter((a) => a.bookId === book.id);
    const bookBookmarks = bookmarks.filter((bm) => bm.bookId === book.id);
    const bookItems = allItems.filter((it) => it.bookId === book.id);
    const chapters = Array.from(new Set(bookItems.map((it) => it.chapterLabel))).sort();

    summaries.push({
      book,
      highlightCount: bookAnnotations.length,
      noteCount: bookAnnotations.filter((a) => Boolean(a.note?.trim())).length,
      bookmarkCount: bookBookmarks.length,
      chapters,
      recentItems: bookItems.slice(0, 5),
    });
  }

  return summaries.sort(
    (a, b) =>
      b.highlightCount + b.bookmarkCount - (a.highlightCount + a.bookmarkCount) ||
      b.book.lastReadAt - a.book.lastReadAt
  );
}

/**
 * Filters knowledge items by book, chapter, highlight color, and text query.
 */
export function filterKnowledgeItems(
  items: CrossBookKnowledgeItem[],
  filters: KnowledgeFilterOptions
): CrossBookKnowledgeItem[] {
  const q = filters.query?.trim().toLowerCase() ?? '';

  return items.filter((item) => {
    if (filters.bookId && filters.bookId !== 'all' && item.bookId !== filters.bookId) {
      return false;
    }
    if (filters.chapter && filters.chapter !== 'all' && item.chapterLabel !== filters.chapter) {
      return false;
    }
    if (filters.color && filters.color !== 'all') {
      if (item.color !== filters.color) return false;
    }
    if (q) {
      const hay = [
        item.quoteOrSnippet,
        item.note ?? '',
        item.bookTitle,
        item.chapterLabel,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export type BookContentSearcher = (
  book: Book,
  query: string,
  signal?: AbortSignal
) => Promise<BookSearchResult[]>;

/**
 * Searches across active (non-trashed) books' notes/highlights/bookmarks and optionally full book content.
 */
export async function searchCrossBookKnowledge(options: {
  query: string;
  books: Book[];
  annotations: Annotation[];
  bookmarks: Bookmark[];
  filters?: Omit<KnowledgeFilterOptions, 'query'>;
  searchBookContent?: BookContentSearcher;
  signal?: AbortSignal;
}): Promise<CrossBookKnowledgeItem[]> {
  const trimmed = options.query.trim();
  const baseItems = collectKnowledgeItems(
    options.books,
    options.annotations,
    options.bookmarks
  );

  const matchedNotes = filterKnowledgeItems(baseItems, {
    ...options.filters,
    query: trimmed,
  });

  // If no content searcher or color filter is active (book content has no highlight color), return notes/bookmarks
  if (!trimmed || !options.searchBookContent || (options.filters?.color && options.filters.color !== 'all')) {
    return matchedNotes;
  }

  const activeBooks = Array.from(buildActiveBooksMap(options.books).values()).filter(
    (b) => !options.filters?.bookId || options.filters.bookId === 'all' || b.id === options.filters.bookId
  );

  const contentResults: CrossBookKnowledgeItem[] = [];
  for (const book of activeBooks) {
    if (options.signal?.aborted) break;
    const hits = await options.searchBookContent(book, trimmed, options.signal);
    for (const hit of hits) {
      if (
        options.filters?.chapter &&
        options.filters.chapter !== 'all' &&
        hit.locationLabel !== options.filters.chapter
      ) {
        continue;
      }
      contentResults.push({
        id: `content-${book.id}-${hit.id}`,
        bookId: book.id,
        bookTitle: book.title,
        bookAuthor: book.author,
        format: book.format,
        sourceType: 'content',
        quoteOrSnippet: hit.snippet,
        chapterLabel: hit.locationLabel,
        target: hit.target,
        timestamp: book.lastReadAt,
      });
    }
  }

  return [...matchedNotes, ...contentResults];
}
