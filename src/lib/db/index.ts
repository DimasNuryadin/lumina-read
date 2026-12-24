import Dexie, { type Table } from 'dexie';
import { computeBlobSha256 } from '@/lib/backup/hash';
import {
  STORAGE_FULL_GUIDANCE,
  isQuotaExceededError,
} from '@/lib/backup/storageQuota';
import type {
  Annotation,
  Book,
  Bookmark,
  BookReadingPreferences,
  Collection,
  CollectionKind,
  ReadingPositionEntry,
} from '@/types/book';

export class StorageFullError extends Error {
  constructor(message = STORAGE_FULL_GUIDANCE) {
    super(message);
    this.name = 'StorageFullError';
  }
}

export class LuminaDatabase extends Dexie {
  books!: Table<Book, string>;
  bookmarks!: Table<Bookmark, string>;
  annotations!: Table<Annotation, string>;
  collections!: Table<Collection, string>;

  constructor() {
    super('LuminaReadDB');
    this.version(1).stores({
      books: 'id, title, author, format, readingProgress, lastReadAt, createdAt',
      bookmarks: 'id, bookId, location, createdAt',
    });
    this.version(2).stores({
      books: 'id, title, author, format, readingProgress, lastReadAt, createdAt',
      bookmarks: 'id, bookId, location, createdAt',
      annotations: 'id, bookId, color, pageNumber, cfiRange, createdAt, updatedAt',
    });
    this.version(3).stores({
      books: 'id, title, author, format, readingProgress, lastReadAt, createdAt, deletedAt',
      bookmarks: 'id, bookId, location, createdAt',
      annotations: 'id, bookId, color, pageNumber, cfiRange, createdAt, updatedAt',
      collections: 'id, name, kind, createdAt, updatedAt',
    });
  }
}

// Singleton pattern for client-side usage
export const db = new LuminaDatabase();

export async function getAllBooks(): Promise<Book[]> {
  try {
    const all = await db.books.orderBy('lastReadAt').reverse().toArray();
    return all.filter((b) => !b.deletedAt);
  } catch (error) {
    console.error('Failed to get books from IndexedDB:', error);
    return [];
  }
}

export async function getTrashedBooks(): Promise<Book[]> {
  try {
    const all = await db.books.toArray();
    return all
      .filter((b) => Boolean(b.deletedAt))
      .sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
  } catch (error) {
    console.error('Failed to get trashed books from IndexedDB:', error);
    return [];
  }
}

export async function getBookById(id: string): Promise<Book | undefined> {
  try {
    return await db.books.get(id);
  } catch (error) {
    console.error(`Failed to get book ${id}:`, error);
    return undefined;
  }
}

export async function saveBook(book: Book): Promise<string> {
  try {
    await db.books.put(book);
    return book.id;
  } catch (err) {
    if (isQuotaExceededError(err)) {
      throw new StorageFullError();
    }
    throw err;
  }
}

/**
 * Finds an existing book whose binary payload matches the given SHA-256 contentHash.
 * Lazily computes and caches contentHash for legacy books that lack it.
 */
export async function findBookByContentHash(contentHash: string): Promise<Book | undefined> {
  const all = await db.books.toArray();
  for (const existing of all) {
    let hash = existing.contentHash;
    if (!hash && existing.fileData) {
      hash = await computeBlobSha256(existing.fileData);
      await db.books.update(existing.id, { contentHash: hash });
    }
    if (hash === contentHash) {
      return { ...existing, contentHash: hash };
    }
  }
  return undefined;
}

export async function updateBookProgress(
  id: string,
  progress: number,
  location: string | number
): Promise<void> {
  try {
    await db.books.update(id, {
      readingProgress: Math.min(100, Math.max(0, Math.round(progress))),
      currentLocation: location,
      lastReadAt: Date.now(),
    });
  } catch (err) {
    if (isQuotaExceededError(err)) {
      console.warn('Skipped progress update because local storage quota is full:', err);
      return;
    }
    throw err;
  }
}

export async function updateBookPreferences(
  id: string,
  preferences: BookReadingPreferences
): Promise<void> {
  const existing = await db.books.get(id);
  if (!existing) return;
  await db.books.update(id, {
    preferences: {
      ...existing.preferences,
      ...preferences,
    },
  });
}

export async function updateBookPositionHistory(
  id: string,
  positionHistory: ReadingPositionEntry[]
): Promise<void> {
  await db.books.update(id, { positionHistory });
}

export async function moveBookToTrash(id: string): Promise<void> {
  await db.books.update(id, { deletedAt: Date.now() });
}

export async function restoreBookFromTrash(id: string): Promise<void> {
  await db.books.update(id, { deletedAt: null });
}

export async function permanentlyDeleteBook(id: string): Promise<void> {
  await db.transaction('rw', db.books, db.bookmarks, db.annotations, async () => {
    await db.bookmarks.where('bookId').equals(id).delete();
    await db.annotations.where('bookId').equals(id).delete();
    await db.books.delete(id);
  });
}

export async function deleteBook(id: string): Promise<void> {
  await permanentlyDeleteBook(id);
}

export async function getAllCollections(): Promise<Collection[]> {
  try {
    return await db.collections.orderBy('createdAt').toArray();
  } catch (error) {
    console.error('Failed to get collections:', error);
    return [];
  }
}

export async function createCollection(
  name: string,
  kind: CollectionKind = 'collection'
): Promise<Collection> {
  const cleanName = name.trim();
  if (!cleanName) {
    throw new Error('Nama koleksi/folder tidak boleh kosong.');
  }
  const now = Date.now();
  const item: Collection = {
    id: `col-${now}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    kind,
    createdAt: now,
    updatedAt: now,
  };
  await db.collections.put(item);
  return item;
}

export async function deleteCollection(collectionId: string): Promise<void> {
  await db.transaction('rw', db.collections, db.books, async () => {
    await db.collections.delete(collectionId);
    const affected = await db.books.toArray();
    for (const b of affected) {
      if (b.collectionIds?.includes(collectionId)) {
        await db.books.update(b.id, {
          collectionIds: b.collectionIds.filter((cid) => cid !== collectionId),
        });
      }
    }
  });
}

export async function setBookCollections(
  bookId: string,
  collectionIds: string[]
): Promise<void> {
  const uniqueIds = Array.from(new Set(collectionIds));
  await db.books.update(bookId, { collectionIds: uniqueIds });
}

export async function getBookmarksByBookId(bookId: string): Promise<Bookmark[]> {
  try {
    return await db.bookmarks.where('bookId').equals(bookId).reverse().sortBy('createdAt');
  } catch (error) {
    console.error(`Failed to get bookmarks for ${bookId}:`, error);
    return [];
  }
}

export async function addBookmark(bookmark: Bookmark): Promise<string> {
  await db.bookmarks.put(bookmark);
  return bookmark.id;
}

export async function removeBookmark(id: string): Promise<void> {
  await db.bookmarks.delete(id);
}

export async function getAnnotationsByBookId(bookId: string): Promise<Annotation[]> {
  try {
    return await db.annotations.where('bookId').equals(bookId).reverse().sortBy('createdAt');
  } catch (error) {
    console.error(`Failed to get annotations for ${bookId}:`, error);
    return [];
  }
}

export async function saveAnnotation(annotation: Annotation): Promise<string> {
  await db.annotations.put(annotation);
  return annotation.id;
}

export async function updateAnnotation(
  id: string,
  updates: Partial<Pick<Annotation, 'color' | 'note' | 'chapterLabel'>>
): Promise<void> {
  await db.annotations.update(id, {
    ...updates,
    updatedAt: Date.now(),
  });
}

export async function removeAnnotation(id: string): Promise<void> {
  await db.annotations.delete(id);
}
