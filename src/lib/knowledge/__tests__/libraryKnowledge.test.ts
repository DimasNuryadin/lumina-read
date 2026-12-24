import { describe, expect, it } from 'vitest';
import type { Annotation, Book, Bookmark } from '@/types/book';
import {
  buildBookKnowledgeSummaries,
  collectKnowledgeItems,
  filterKnowledgeItems,
  searchCrossBookKnowledge,
} from '../libraryKnowledge';

const makeBook = (id: string, title: string, format: 'pdf' | 'epub', deletedAt?: number): Book => ({
  id,
  title,
  author: 'Penulis Uji',
  format,
  fileData: new Blob(['dummy']),
  fileSize: 5,
  totalLocations: 20,
  currentLocation: format === 'pdf' ? 1 : 'epubcfi(/6/2)',
  readingProgress: 10,
  deletedAt: deletedAt ?? null,
  createdAt: 1000,
  lastReadAt: 2000,
});

describe('L5a Personal Knowledge Library & Cross-Book Search', () => {
  it('finds matching term across two active books with exact source targets and excludes trashed books', async () => {
    const book1 = makeBook('b1', 'Algoritma Dasar', 'pdf');
    const book2 = makeBook('b2', 'Struktur Data Lanjut', 'epub');
    const trashedBook = makeBook('b3', 'Buku di Sampah', 'pdf', Date.now());

    const annotations: Annotation[] = [
      {
        id: 'a1',
        bookId: 'b1',
        format: 'pdf',
        color: 'amber',
        quote: 'Kompleksitas algoritma diukur dengan notasi Big-O.',
        note: 'Pelajari lagi algoritma pengurutan',
        chapterLabel: 'Halaman 7',
        pageNumber: 7,
        createdAt: 1000,
        updatedAt: 1000,
      },
      {
        id: 'a2',
        bookId: 'b2',
        format: 'epub',
        color: 'emerald',
        quote: 'Setiap algoritma graf membutuhkan struktur antrean.',
        chapterLabel: 'Bab 3: Graf',
        cfiRange: 'epubcfi(/6/8!/4/2/1:0,/4/2/1:20)',
        createdAt: 2000,
        updatedAt: 2000,
      },
      {
        id: 'a3',
        bookId: 'b3',
        format: 'pdf',
        color: 'sky',
        quote: 'Algoritma tersembunyi di tempat sampah.',
        chapterLabel: 'Halaman 2',
        pageNumber: 2,
        createdAt: 3000,
        updatedAt: 3000,
      },
    ];

    const bookmarks: Bookmark[] = [
      {
        id: 'bm-trash',
        bookId: 'b3',
        location: 2,
        title: 'Bookmark Sampah',
        previewText: 'Algoritma di sampah',
        createdAt: 3500,
      },
    ];

    const summaries = buildBookKnowledgeSummaries(
      [book1, book2, trashedBook],
      annotations,
      bookmarks
    );
    expect(summaries.map((s) => s.book.id)).toEqual(['b1', 'b2']);

    const results = await searchCrossBookKnowledge({
      query: 'algoritma',
      books: [book1, book2, trashedBook],
      annotations,
      bookmarks,
      searchBookContent: async (book) => [
        {
          id: `hit-${book.id}`,
          format: book.format,
          snippet: `Isi buku ${book.title} menyebut algoritma.`,
          matchStart: 0,
          matchLength: 9,
          locationLabel: book.format === 'pdf' ? 'Halaman 12' : 'Bab 4',
          target:
            book.format === 'pdf'
              ? { format: 'pdf', page: 12 }
              : { format: 'epub', target: 'epubcfi(/6/10)' },
        },
      ],
    });

    // Trashed book must never appear in results
    expect(results.some((r) => r.bookId === 'b3')).toBe(false);

    // Both active books return annotation + content hits with exact targets
    expect(results.some((r) => r.bookId === 'b1' && r.target.format === 'pdf' && r.target.page === 7)).toBe(true);
    expect(results.some((r) => r.bookId === 'b2' && r.target.format === 'epub' && r.target.target === 'epubcfi(/6/8!/4/2/1:0,/4/2/1:20)')).toBe(true);
    expect(results.some((r) => r.bookId === 'b1' && r.sourceType === 'content' && r.target.format === 'pdf' && r.target.page === 12)).toBe(true);
    expect(results.some((r) => r.bookId === 'b2' && r.sourceType === 'content' && r.target.format === 'epub' && r.target.target === 'epubcfi(/6/10)')).toBe(true);
  });

  it('filters knowledge items by book, chapter, and highlight color', () => {
    const book1 = makeBook('b1', 'Buku Satu', 'pdf');
    const book2 = makeBook('b2', 'Buku Dua', 'epub');
    const annotations: Annotation[] = [
      {
        id: 'a1',
        bookId: 'b1',
        format: 'pdf',
        color: 'amber',
        quote: 'Kutipan A',
        chapterLabel: 'Halaman 4',
        pageNumber: 4,
        createdAt: 1000,
        updatedAt: 1000,
      },
      {
        id: 'a2',
        bookId: 'b2',
        format: 'epub',
        color: 'rose',
        quote: 'Kutipan B',
        chapterLabel: 'Bab 1',
        cfiRange: 'epubcfi(/6/2)',
        createdAt: 2000,
        updatedAt: 2000,
      },
    ];

    const items = collectKnowledgeItems([book1, book2], annotations, []);
    const byColor = filterKnowledgeItems(items, { color: 'rose' });
    expect(byColor).toHaveLength(1);
    expect(byColor[0]?.bookId).toBe('b2');

    const byBookAndChapter = filterKnowledgeItems(items, {
      bookId: 'b1',
      chapter: 'Halaman 4',
    });
    expect(byBookAndChapter).toHaveLength(1);
    expect(byBookAndChapter[0]?.id).toBe('ann-a1');
  });
});
