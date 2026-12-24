import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STORAGE_FULL_GUIDANCE,
  getStorageStatus,
  hasSpaceForFile,
  isQuotaExceededError,
} from '@/lib/backup/storageQuota';
import {
  StorageFullError,
  db,
  getBookById,
  saveBook,
  updateBookProgress,
} from '@/lib/db';
import type { Book } from '@/types/book';

describe('L1b Storage Capacity, Low-Space Warning & Quota Protection', () => {
  beforeEach(async () => {
    await db.open();
    await db.books.clear();
  });

  it('computes normal, warning, and critical storage health levels and handles missing quota API', async () => {
    const sampleBook: Book = {
      id: 'q-1',
      title: 'Sample',
      author: 'A',
      format: 'pdf',
      fileData: new Blob([new Uint8Array(1024)]),
      fileSize: 1024,
      totalLocations: 5,
      currentLocation: 1,
      readingProgress: 20,
      createdAt: 1,
      lastReadAt: 1,
    };

    const normal = await getStorageStatus({
      books: [sampleBook],
      estimateStorage: async () => ({ quota: 1_000_000_000, usage: 100_000_000 }),
    });
    expect(normal.quotaAvailable).toBe(true);
    expect(normal.level).toBe('normal');
    expect(normal.usagePercent).toBe(10);

    const warning = await getStorageStatus({
      books: [sampleBook],
      estimateStorage: async () => ({ quota: 1_000_000_000, usage: 820_000_000 }),
    });
    expect(warning.level).toBe('warning');

    const critical = await getStorageStatus({
      books: [sampleBook],
      estimateStorage: async () => ({ quota: 1_000_000_000, usage: 960_000_000 }),
    });
    expect(critical.level).toBe('critical');

    const fallback = await getStorageStatus({
      books: [sampleBook],
      estimateStorage: async () => undefined,
    });
    expect(fallback.quotaAvailable).toBe(false);
    expect(fallback.libraryBytes).toBe(1024);
    expect(fallback.level).toBe('normal');
  });

  it('blocks new file import when storage is full and preserves existing book progress on QuotaExceededError', async () => {
    const existingBook: Book = {
      id: 'existing-l1b',
      title: 'Buku Lama',
      author: 'Tester',
      format: 'pdf',
      fileData: new Blob([new Uint8Array([1, 2, 3, 4])]),
      fileSize: 4,
      totalLocations: 20,
      currentLocation: 11,
      readingProgress: 55,
      createdAt: 1,
      lastReadAt: 100,
    };
    await saveBook(existingBook);

    // Pre-flight check rejects oversized file when free space is tiny
    const spaceCheck = await hasSpaceForFile(50_000_000, {
      estimateStorage: async () => ({ quota: 100_000_000, usage: 95_000_000 }),
    });
    expect(spaceCheck.ok).toBe(false);

    // Simulate QuotaExceededError during saveBook
    const quotaErr = Object.assign(new Error('QuotaExceededError'), {
      name: 'QuotaExceededError',
    });
    expect(isQuotaExceededError(quotaErr)).toBe(true);

    const putSpy = vi.spyOn(db.books, 'put').mockRejectedValueOnce(quotaErr);
    await expect(
      saveBook({
        ...existingBook,
        id: 'new-oversized',
        title: 'Terlalu Besar',
      })
    ).rejects.toThrow(StorageFullError);
    putSpy.mockRestore();

    // Simulate QuotaExceededError during updateBookProgress -> does not crash
    const updateSpy = vi.spyOn(db.books, 'update').mockRejectedValueOnce(quotaErr);
    await expect(updateBookProgress('existing-l1b', 70, 14)).resolves.toBeUndefined();
    updateSpy.mockRestore();

    // Existing progress remains intact
    const intact = await getBookById('existing-l1b');
    expect(intact?.readingProgress).toBe(55);
    expect(intact?.currentLocation).toBe(11);
    expect(STORAGE_FULL_GUIDANCE).toContain('Backup');
  });
});
