import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_POSITION_HISTORY,
  positionEntryToNavigationTarget,
  pushPositionHistory,
} from '@/lib/reader/positionHistory';
import { db, getBookById, saveBook } from '@/lib/db';
import { exportBackupArchive, inspectBackupArchive, restoreBackupArchive } from '@/lib/backup/archive';
import { computeBlobSha256 } from '@/lib/backup/hash';
import { useReaderStore } from '@/lib/store/useReaderStore';
import type { Book, ReadingPositionEntry } from '@/types/book';

describe('L1a Reading Position History (Max 5 per Book)', () => {
  beforeEach(async () => {
    await db.open();
    await db.transaction('rw', db.books, db.bookmarks, db.annotations, async () => {
      await db.annotations.clear();
      await db.bookmarks.clear();
      await db.books.clear();
    });
    useReaderStore.getState().setActiveBook(null);
  });

  it('retains only the 5 most recent positions after 6+ jumps and deduplicates', () => {
    let history: ReadingPositionEntry[] = [];
    for (let page = 1; page <= 6; page++) {
      history = pushPositionHistory(history, {
        location: page,
        label: `Halaman ${page}`,
        progress: page * 10,
        timestamp: page * 1000,
      });
    }

    expect(history).toHaveLength(MAX_POSITION_HISTORY);
    expect(history.map((h) => h.location)).toEqual([6, 5, 4, 3, 2]);

    // Jumping from an existing location moves it to the top without duplicating
    history = pushPositionHistory(history, {
      location: 3,
      label: 'Halaman 3',
      progress: 30,
      timestamp: 7000,
    });
    expect(history).toHaveLength(5);
    expect(history.map((h) => h.location)).toEqual([3, 6, 5, 4, 2]);

    expect(positionEntryToNavigationTarget('pdf', history[0])).toEqual({
      format: 'pdf',
      page: 3,
    });
    expect(
      positionEntryToNavigationTarget('epub', {
        id: 'e1',
        location: 'epubcfi(/6/4!/4/2:0)',
        label: 'Bab 1',
        progress: 25,
        timestamp: 1,
      })
    ).toEqual({
      format: 'epub',
      target: 'epubcfi(/6/4!/4/2:0)',
    });
  });

  it('isolates position history per book and persists across backup/restore', async () => {
    const blobA = new Blob([new Uint8Array([1, 2, 3])], { type: 'application/pdf' });
    const blobB = new Blob([new Uint8Array([4, 5, 6])], { type: 'application/pdf' });
    const bookA: Book = {
      id: 'l1a-book-a',
      title: 'Book A',
      author: 'A',
      format: 'pdf',
      fileData: blobA,
      fileSize: 3,
      contentHash: await computeBlobSha256(blobA),
      totalLocations: 10,
      currentLocation: 1,
      readingProgress: 10,
      createdAt: 1,
      lastReadAt: 1,
    };
    const bookB: Book = {
      id: 'l1a-book-b',
      title: 'Book B',
      author: 'B',
      format: 'pdf',
      fileData: blobB,
      fileSize: 3,
      contentHash: await computeBlobSha256(blobB),
      totalLocations: 10,
      currentLocation: 1,
      readingProgress: 10,
      createdAt: 2,
      lastReadAt: 2,
    };

    await saveBook(bookA);
    await saveBook(bookB);

    useReaderStore.getState().setActiveBook(bookA);
    useReaderStore.getState().setCurrentPage(4);
    useReaderStore.getState().requestNavigation({ format: 'pdf', page: 8 });

    // Wait briefly for async Dexie update
    await new Promise((r) => setTimeout(r, 40));

    expect(useReaderStore.getState().positionHistory.map((h) => h.location)).toEqual([4]);

    // Switching to Book B must not mix Book A's history
    useReaderStore.getState().setActiveBook(bookB);
    expect(useReaderStore.getState().positionHistory).toEqual([]);

    const savedA = await getBookById('l1a-book-a');
    expect(savedA?.positionHistory?.map((h) => h.location)).toEqual([4]);

    // Verify backup & restore preserves positionHistory
    const { blob: archive } = await exportBackupArchive();
    await db.books.clear();
    const inspected = await inspectBackupArchive(archive);
    await restoreBackupArchive(inspected, { mode: 'replace' });

    const restoredA = await getBookById('l1a-book-a');
    expect(restoredA?.positionHistory?.map((h) => h.location)).toEqual([4]);
  });
});
