import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  exportBackupArchive,
  getBackupExportSummary,
  inspectBackupArchive,
  restoreBackupArchive,
} from '@/lib/backup/archive';
import { computeBlobSha256 } from '@/lib/backup/hash';
import {
  db,
  findBookByContentHash,
  getAllBooks,
  getAnnotationsByBookId,
  getBookmarksByBookId,
  saveAnnotation,
  saveBook,
  addBookmark,
} from '@/lib/db';
import type { Annotation, Book, Bookmark } from '@/types/book';

async function clearDatabase() {
  await db.open();
  await db.transaction('rw', db.books, db.bookmarks, db.annotations, async () => {
    await db.annotations.clear();
    await db.bookmarks.clear();
    await db.books.clear();
  });
}

describe('P5 Local Backup & Transactional Restore', () => {
  beforeEach(async () => {
    await clearDatabase();
  });

  it('exports intact binary books, progress, bookmarks, annotations, and preferences, and restores into empty DB without duplicates on second import', async () => {
    const payload = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 1, 2, 3, 4, 5]);
    const originalBlob = new Blob([payload], { type: 'application/pdf' });
    const contentHash = await computeBlobSha256(originalBlob);

    const book: Book = {
      id: 'bk-p5-1',
      title: 'Buku Uji P5',
      author: 'Penulis P5',
      format: 'pdf',
      fileData: originalBlob,
      fileSize: payload.byteLength,
      contentHash,
      totalLocations: 12,
      currentLocation: 7,
      readingProgress: 58,
      preferences: {
        readingMode: 'scroll',
        pdfFitMode: 'fit-width',
        pdfCropMode: 'auto',
      },
      createdAt: 1000,
      lastReadAt: 5000,
    };

    const bm: Bookmark = {
      id: 'bm-p5-1',
      bookId: book.id,
      location: 7,
      title: 'Halaman 7',
      createdAt: 2000,
    };

    const ann: Annotation = {
      id: 'ann-p5-1',
      bookId: book.id,
      format: 'pdf',
      color: 'emerald',
      quote: 'Kutipan penting P5',
      note: 'Catatan P5',
      pageNumber: 7,
      rects: [{ x: 0.1, y: 0.2, width: 0.4, height: 0.05 }],
      createdAt: 3000,
      updatedAt: 3000,
    };

    await saveBook(book);
    await addBookmark(bm);
    await saveAnnotation(ann);

    const summary = await getBackupExportSummary();
    expect(summary.bookCount).toBe(1);
    expect(summary.bookmarkCount).toBe(1);
    expect(summary.annotationCount).toBe(1);
    expect(summary.totalBinaryBytes).toBe(payload.byteLength);

    const { blob: archiveBlob } = await exportBackupArchive();
    expect(archiveBlob.size).toBeGreaterThan(0);

    // Clear DB to simulate empty browser profile
    await clearDatabase();
    expect(await getAllBooks()).toHaveLength(0);

    // 1st restore into empty DB
    const inspected1 = await inspectBackupArchive(archiveBlob);
    expect(inspected1.counts.newBooks).toBe(1);
    expect(inspected1.counts.identicalBooks).toBe(0);

    const res1 = await restoreBackupArchive(inspected1, { mode: 'merge' });
    expect(res1.addedBooks).toBe(1);
    expect(res1.addedBookmarks).toBe(1);
    expect(res1.addedAnnotations).toBe(1);

    const restoredBooks = await getAllBooks();
    expect(restoredBooks).toHaveLength(1);
    expect(restoredBooks[0].currentLocation).toBe(7);
    expect(restoredBooks[0].preferences?.readingMode).toBe('scroll');
    const restoredBytes = new Uint8Array(await restoredBooks[0].fileData.arrayBuffer());
    expect(Array.from(restoredBytes)).toEqual(Array.from(payload));

    const restoredBms = await getBookmarksByBookId('bk-p5-1');
    expect(restoredBms).toHaveLength(1);
    const restoredAnns = await getAnnotationsByBookId('bk-p5-1');
    expect(restoredAnns).toHaveLength(1);
    expect(restoredAnns[0].note).toBe('Catatan P5');

    // 2nd import of same archive: 0 duplicates!
    const inspected2 = await inspectBackupArchive(archiveBlob);
    expect(inspected2.counts.identicalBooks).toBe(1);
    expect(inspected2.counts.newBooks).toBe(0);

    const res2 = await restoreBackupArchive(inspected2, { mode: 'merge' });
    expect(res2.addedBooks).toBe(0);
    expect(res2.skippedIdenticalBooks).toBe(1);
    expect(res2.addedBookmarks).toBe(0);
    expect(res2.addedAnnotations).toBe(0);
    expect(await getAllBooks()).toHaveLength(1);
  });

  it('keeps different editions with the same title separate and identifies identical content on import', async () => {
    const edition1Blob = new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'application/pdf' });
    const edition2Blob = new Blob([new Uint8Array([9, 8, 7, 6, 5, 4])], { type: 'application/pdf' });
    const hash1 = await computeBlobSha256(edition1Blob);
    const hash2 = await computeBlobSha256(edition2Blob);

    await saveBook({
      id: 'ed-1',
      title: 'Sama Judul',
      author: 'A',
      format: 'pdf',
      fileData: edition1Blob,
      fileSize: 5,
      contentHash: hash1,
      totalLocations: 2,
      currentLocation: 1,
      readingProgress: 0,
      createdAt: 1,
      lastReadAt: 1,
    });

    // Export edition 2 from a clean state
    const { blob: ed2Archive } = await (async () => {
      await clearDatabase();
      await saveBook({
        id: 'ed-2',
        title: 'Sama Judul',
        author: 'A (Edisi Revisi)',
        format: 'pdf',
        fileData: edition2Blob,
        fileSize: 6,
        contentHash: hash2,
        totalLocations: 4,
        currentLocation: 2,
        readingProgress: 50,
        createdAt: 2,
        lastReadAt: 2,
      });
      return exportBackupArchive();
    })();

    // Re-seed edition 1
    await clearDatabase();
    await saveBook({
      id: 'ed-1',
      title: 'Sama Judul',
      author: 'A',
      format: 'pdf',
      fileData: edition1Blob,
      fileSize: 5,
      contentHash: hash1,
      totalLocations: 2,
      currentLocation: 1,
      readingProgress: 0,
      createdAt: 1,
      lastReadAt: 1,
    });

    expect((await findBookByContentHash(hash1))?.id).toBe('ed-1');
    expect(await findBookByContentHash(hash2)).toBeUndefined();

    const inspected = await inspectBackupArchive(ed2Archive);
    expect(inspected.counts.differentEditionConflicts).toBe(1);
    expect(inspected.counts.identicalBooks).toBe(0);

    await restoreBackupArchive(inspected, { mode: 'merge' });
    const all = await getAllBooks();
    expect(all).toHaveLength(2);
  });

  it('rejects corrupted archives, insufficient storage, and aborted transactions without modifying existing data', async () => {
    const initialBlob = new Blob([new Uint8Array([10, 20, 30])], { type: 'application/pdf' });
    const initialHash = await computeBlobSha256(initialBlob);
    await saveBook({
      id: 'safe-book',
      title: 'Koleksi Awal Aman',
      author: 'Tester',
      format: 'pdf',
      fileData: initialBlob,
      fileSize: 3,
      contentHash: initialHash,
      totalLocations: 1,
      currentLocation: 1,
      readingProgress: 0,
      createdAt: 1,
      lastReadAt: 1,
    });

    // 1. Corrupted archive
    const corruptBlob = new Blob([new Uint8Array([0, 1, 2, 3, 255])], { type: 'application/zip' });
    await expect(inspectBackupArchive(corruptBlob)).rejects.toThrow();
    expect((await getAllBooks()).map((b) => b.id)).toEqual(['safe-book']);

    // 2. Valid archive exported, then tested with insufficient storage & abort rollback
    const { blob: validArchive } = await exportBackupArchive();
    const lowSpaceInspected = await inspectBackupArchive(validArchive, {
      estimateStorage: async () => ({ quota: 100, usage: 99 }),
    });
    expect(lowSpaceInspected.hasEnoughSpace).toBe(false);
    await expect(
      restoreBackupArchive(lowSpaceInspected, { mode: 'replace' })
    ).rejects.toThrow(/Ruang penyimpanan/);
    expect((await getAllBooks()).map((b) => b.id)).toEqual(['safe-book']);

    // 3. Aborted restore mid-transaction rolls back cleanly even in 'replace' mode
    const okInspected = await inspectBackupArchive(validArchive, {
      estimateStorage: async () => ({ quota: 10_000_000, usage: 0 }),
    });
    const controller = new AbortController();
    await expect(
      restoreBackupArchive(okInspected, {
        mode: 'replace',
        signal: controller.signal,
        onBeforeCommit: () => {
          controller.abort();
        },
      })
    ).rejects.toThrow(/dibatalkan/i);

    const afterRollback = await getAllBooks();
    expect(afterRollback).toHaveLength(1);
    expect(afterRollback[0].id).toBe('safe-book');
  });
});
