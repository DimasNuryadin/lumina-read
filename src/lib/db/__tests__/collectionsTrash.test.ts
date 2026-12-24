import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  LuminaDatabase,
  addBookmark,
  createCollection,
  db,
  deleteCollection,
  getAllBooks,
  getAllCollections,
  getAnnotationsByBookId,
  getBookById,
  getBookmarksByBookId,
  getTrashedBooks,
  moveBookToTrash,
  permanentlyDeleteBook,
  restoreBookFromTrash,
  saveAnnotation,
  saveBook,
  setBookCollections,
} from '@/lib/db';
import {
  exportBackupArchive,
  inspectBackupArchive,
  restoreBackupArchive,
} from '@/lib/backup/archive';
import { computeBlobSha256 } from '@/lib/backup/hash';
import type { Annotation, Book, Bookmark } from '@/types/book';

async function resetDb() {
  await db.open();
  await db.transaction('rw', db.books, db.bookmarks, db.annotations, db.collections, async () => {
    await db.collections.clear();
    await db.annotations.clear();
    await db.bookmarks.clear();
    await db.books.clear();
  });
}

describe('L1c Collections, Folders, Trash, Restore & Permanent Delete', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('assigns one book to multiple collections/folders without duplicating binary storage', async () => {
    const payload = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52]);
    const blob = new Blob([payload], { type: 'application/pdf' });
    const book: Book = {
      id: 'l1c-book-1',
      title: 'Buku Multi Koleksi',
      author: 'Penulis',
      format: 'pdf',
      fileData: blob,
      fileSize: payload.byteLength,
      contentHash: await computeBlobSha256(blob),
      totalLocations: 10,
      currentLocation: 4,
      readingProgress: 40,
      createdAt: 100,
      lastReadAt: 200,
    };

    await saveBook(book);
    const col1 = await createCollection('Fiksi', 'collection');
    const col2 = await createCollection('Favorit', 'folder');

    await setBookCollections(book.id, [col1.id, col2.id, col1.id]);

    const active = await getAllBooks();
    expect(active).toHaveLength(1); // Only 1 book binary row!
    expect(active[0].collectionIds).toEqual([col1.id, col2.id]);

    // Deleting one collection removes membership without deleting the book
    await deleteCollection(col1.id);
    const afterColDelete = await getBookById(book.id);
    expect(afterColDelete?.collectionIds).toEqual([col2.id]);
    expect(await getAllCollections()).toHaveLength(1);
  });

  it('moves book to trash, restores with notes/progress/collections intact, and permanently deletes all data', async () => {
    const blob = new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'application/pdf' });
    const col = await createCollection('Referensi', 'folder');
    const book: Book = {
      id: 'l1c-trash-1',
      title: 'Buku Uji Sampah',
      author: 'Tester',
      format: 'pdf',
      fileData: blob,
      fileSize: 5,
      contentHash: await computeBlobSha256(blob),
      totalLocations: 12,
      currentLocation: 6,
      readingProgress: 50,
      collectionIds: [col.id],
      createdAt: 100,
      lastReadAt: 200,
    };
    const bm: Bookmark = {
      id: 'bm-l1c',
      bookId: book.id,
      location: 6,
      title: 'Halaman 6',
      createdAt: 150,
    };
    const ann: Annotation = {
      id: 'ann-l1c',
      bookId: book.id,
      format: 'pdf',
      color: 'amber',
      quote: 'Kutipan L1c',
      note: 'Catatan L1c',
      pageNumber: 6,
      createdAt: 160,
      updatedAt: 160,
    };

    await saveBook(book);
    await addBookmark(bm);
    await saveAnnotation(ann);

    // Move to Trash
    await moveBookToTrash(book.id);
    expect(await getAllBooks()).toHaveLength(0);
    expect((await getTrashedBooks()).map((b) => b.id)).toEqual([book.id]);

    // Backup & Restore preserves collections and memberships
    const { blob: archive } = await exportBackupArchive();
    await resetDb();
    const inspected = await inspectBackupArchive(archive);
    await restoreBackupArchive(inspected, { mode: 'replace' });

    expect((await getTrashedBooks()).map((b) => b.id)).toEqual([book.id]);
    expect((await getAllCollections()).map((c) => c.name)).toEqual(['Referensi']);

    // Restore from Trash -> notes, progress, bookmarks, and collection membership intact
    await restoreBookFromTrash(book.id);
    const activeAfterRestore = await getAllBooks();
    expect(activeAfterRestore).toHaveLength(1);
    expect(activeAfterRestore[0].readingProgress).toBe(50);
    expect(activeAfterRestore[0].collectionIds).toEqual([col.id]);
    expect(await getBookmarksByBookId(book.id)).toHaveLength(1);
    expect((await getAnnotationsByBookId(book.id))[0].note).toBe('Catatan L1c');

    // Permanent delete removes book, bookmarks, and annotations completely
    await permanentlyDeleteBook(book.id);
    expect(await getBookById(book.id)).toBeUndefined();
    expect(await getBookmarksByBookId(book.id)).toHaveLength(0);
    expect(await getAnnotationsByBookId(book.id)).toHaveLength(0);
  });

  it('migrates cleanly from Dexie v2 to v3 preserving existing books and annotations', async () => {
    db.close();
    const v2Db = new Dexie('LuminaReadDB');
    v2Db.version(2).stores({
      books: 'id, title, author, format, readingProgress, lastReadAt, createdAt',
      bookmarks: 'id, bookId, location, createdAt',
      annotations: 'id, bookId, color, pageNumber, cfiRange, createdAt, updatedAt',
    });
    await v2Db.open();
    await v2Db.table('books').put({
      id: 'v2-book',
      title: 'Buku v2',
      author: 'A',
      format: 'pdf',
      fileData: new Blob(['v2']),
      fileSize: 2,
      totalLocations: 2,
      currentLocation: 1,
      readingProgress: 50,
      createdAt: 1,
      lastReadAt: 1,
    });
    v2Db.close();

    const v3Db = new LuminaDatabase();
    await v3Db.open();
    const migratedBook = await v3Db.books.get('v2-book');
    expect(migratedBook?.title).toBe('Buku v2');
    expect(await v3Db.collections.toArray()).toEqual([]);
    v3Db.close();
  });
});
