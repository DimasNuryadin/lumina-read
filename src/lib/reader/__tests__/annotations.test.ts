import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import {
  annotationToNavigationTarget,
  clientRectsToRelativePdfRects,
  filterAnnotations,
  getAnnotationChapters,
} from '@/lib/reader/annotations';
import {
  LuminaDatabase,
  getAllBooks,
  getAnnotationsByBookId,
  getBookmarksByBookId,
  saveAnnotation,
  updateAnnotation,
  removeAnnotation,
} from '@/lib/db';
import type { Annotation, Book, Bookmark } from '@/types/book';

describe('P2 Annotation Helpers', () => {
  it('converts client rects into clamped page-relative PDF coordinates (0..1)', () => {
    const container = { left: 100, top: 50, width: 400, height: 600 };
    const rects = [
      { left: 140, top: 110, width: 200, height: 24 },
      { left: 80, top: 40, width: 50, height: 20 }, // partially outside left/top -> clamped
    ];

    const normalized = clientRectsToRelativePdfRects(rects, container);
    expect(normalized).toHaveLength(2);
    expect(normalized[0]).toEqual({
      x: 0.1,
      y: 0.1,
      width: 0.5,
      height: 0.04,
    });
    expect(normalized[1].x).toBe(0);
    expect(normalized[1].y).toBe(0);
    expect(normalized[1].width).toBeCloseTo(0.125, 4);
  });

  it('filters annotations by chapter/page and color', () => {
    const items: Annotation[] = [
      {
        id: 'a1',
        bookId: 'b1',
        format: 'epub',
        color: 'amber',
        quote: 'Kutipan satu',
        note: 'Catatan satu',
        chapterLabel: 'Bab 1',
        cfiRange: 'epubcfi(/6/4!/4/2,/1:0,/1:10)',
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'a2',
        bookId: 'b1',
        format: 'epub',
        color: 'emerald',
        quote: 'Kutipan dua',
        chapterLabel: 'Bab 2',
        cfiRange: 'epubcfi(/6/6!/4/2,/1:0,/1:10)',
        createdAt: 2,
        updatedAt: 2,
      },
      {
        id: 'a3',
        bookId: 'b1',
        format: 'pdf',
        color: 'amber',
        quote: 'Kutipan PDF',
        pageNumber: 3,
        rects: [{ x: 0.1, y: 0.2, width: 0.3, height: 0.04 }],
        createdAt: 3,
        updatedAt: 3,
      },
    ];

    expect(getAnnotationChapters(items)).toEqual(['Bab 1', 'Bab 2', 'Halaman 3']);
    expect(filterAnnotations(items, { color: 'amber' }).map((a) => a.id)).toEqual(['a1', 'a3']);
    expect(filterAnnotations(items, { chapter: 'Bab 2' }).map((a) => a.id)).toEqual(['a2']);
    expect(filterAnnotations(items, { chapter: 'Bab 1', color: 'emerald' })).toEqual([]);
  });

  it('maps annotations to unified P1 NavigationTarget', () => {
    expect(
      annotationToNavigationTarget({
        id: 'p1',
        bookId: 'b1',
        format: 'pdf',
        color: 'sky',
        quote: 'Text',
        pageNumber: 4,
        createdAt: 1,
        updatedAt: 1,
      })
    ).toEqual({ format: 'pdf', page: 4 });

    expect(
      annotationToNavigationTarget({
        id: 'e1',
        bookId: 'b2',
        format: 'epub',
        color: 'rose',
        quote: 'Text',
        cfiRange: 'epubcfi(/6/4!/4/2,/1:0,/1:8)',
        createdAt: 1,
        updatedAt: 1,
      })
    ).toEqual({ format: 'epub', target: 'epubcfi(/6/4!/4/2,/1:0,/1:8)' });
  });
});

describe('P2 Dexie v1 -> v2 Migration', () => {
  it('preserves existing books, progress, and bookmarks while enabling annotations CRUD', async () => {
    // 1. Seed a v1 database
    const legacyDb = new Dexie('LuminaReadDB');
    legacyDb.version(1).stores({
      books: 'id, title, author, format, readingProgress, lastReadAt, createdAt',
      bookmarks: 'id, bookId, location, createdAt',
    });
    await legacyDb.open();

    const legacyBook: Book = {
      id: 'legacy-book-1',
      title: 'Buku Lama',
      author: 'Penulis Lama',
      format: 'epub',
      fileData: new Blob(['legacy-epub']),
      fileSize: 11,
      totalLocations: 10,
      currentLocation: 'epubcfi(/6/4!/4/2:0)',
      readingProgress: 45,
      createdAt: 1000,
      lastReadAt: 2000,
    };
    const legacyBookmark: Bookmark = {
      id: 'legacy-bm-1',
      bookId: 'legacy-book-1',
      location: 'epubcfi(/6/4!/4/2:0)',
      title: 'Bab 1',
      createdAt: 1500,
    };

    await legacyDb.table('books').put(legacyBook);
    await legacyDb.table('bookmarks').put(legacyBookmark);
    legacyDb.close();

    // 2. Open v2 LuminaDatabase
    const v2Db = new LuminaDatabase();
    await v2Db.open();

    const books = await getAllBooks();
    expect(books).toHaveLength(1);
    expect(books[0].id).toBe('legacy-book-1');
    expect(books[0].readingProgress).toBe(45);
    expect(books[0].currentLocation).toBe('epubcfi(/6/4!/4/2:0)');

    const bookmarks = await getBookmarksByBookId('legacy-book-1');
    expect(bookmarks).toHaveLength(1);
    expect(bookmarks[0].id).toBe('legacy-bm-1');

    // 3. Verify annotations CRUD in v2
    const ann: Annotation = {
      id: 'ann-1',
      bookId: 'legacy-book-1',
      format: 'epub',
      color: 'amber',
      quote: 'Kalimat penting',
      note: 'Catatan awal',
      chapterLabel: 'Bab 1',
      cfiRange: 'epubcfi(/6/4!/4/2,/1:0,/1:15)',
      createdAt: 3000,
      updatedAt: 3000,
    };
    await saveAnnotation(ann);
    let loaded = await getAnnotationsByBookId('legacy-book-1');
    expect(loaded).toHaveLength(1);
    expect(loaded[0].note).toBe('Catatan awal');

    await updateAnnotation('ann-1', { note: 'Catatan diubah', color: 'emerald' });
    loaded = await getAnnotationsByBookId('legacy-book-1');
    expect(loaded[0].note).toBe('Catatan diubah');
    expect(loaded[0].color).toBe('emerald');

    await removeAnnotation('ann-1');
    loaded = await getAnnotationsByBookId('legacy-book-1');
    expect(loaded).toHaveLength(0);

    v2Db.close();
  });
});
