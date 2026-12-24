import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  addActiveReadingSeconds,
  addBookmark,
  db,
  getAllBooks,
  getAllReadingStats,
  resetReadingStats,
  saveAnnotation,
  saveBook,
} from '@/lib/db';
import {
  exportBackupArchive,
  inspectBackupArchive,
  restoreBackupArchive,
} from '@/lib/backup/archive';
import {
  buildDailyReadingSummary,
  computeReadingStreak,
  shiftLocalDateKey,
} from '../readingGoals';
import { getLocalDateKey } from '../readingTracker';

describe('L4b Daily Goals, Streak, Backup & Safe Stats Reset', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('computes streak across local day boundaries and breaks current streak on missed day', () => {
    const now = new Date(2026, 11, 24, 22, 30, 0).getTime(); // Dec 24, 2026 22:30 local
    const today = getLocalDateKey(now);
    const yesterday = shiftLocalDateKey(today, -1);
    const twoDaysAgo = shiftLocalDateKey(today, -2);
    const threeDaysAgo = shiftLocalDateKey(today, -3);

    // Consecutive 3-day streak ending yesterday (today not met yet) -> currentStreak = 2? Wait: yesterday + twoDaysAgo = 2, plus threeDaysAgo = 3
    const activeStreak = computeReadingStreak(
      [
        { id: `b1::${yesterday}`, bookId: 'b1', dateKey: yesterday, activeSeconds: 1200, updatedAt: now },
        { id: `b1::${twoDaysAgo}`, bookId: 'b1', dateKey: twoDaysAgo, activeSeconds: 1500, updatedAt: now },
        { id: `b1::${threeDaysAgo}`, bookId: 'b1', dateKey: threeDaysAgo, activeSeconds: 1200, updatedAt: now },
      ],
      20,
      now
    );
    expect(activeStreak.currentStreak).toBe(3);
    expect(activeStreak.longestStreak).toBe(3);

    // Missed yesterday -> currentStreak drops to 0, longestStreak stays 2
    const brokenStreak = computeReadingStreak(
      [
        { id: `b1::${twoDaysAgo}`, bookId: 'b1', dateKey: twoDaysAgo, activeSeconds: 1300, updatedAt: now },
        { id: `b1::${threeDaysAgo}`, bookId: 'b1', dateKey: threeDaysAgo, activeSeconds: 1300, updatedAt: now },
      ],
      20,
      now
    );
    expect(brokenStreak.currentStreak).toBe(0);
    expect(brokenStreak.longestStreak).toBe(2);

    const summary = buildDailyReadingSummary(
      [{ id: `b1::${today}`, bookId: 'b1', dateKey: today, activeSeconds: 600, updatedAt: now }],
      20,
      7,
      now
    );
    expect(summary).toHaveLength(7);
    expect(summary[0]?.dateKey).toBe(today);
    expect(summary[0]?.percentOfGoal).toBe(50);
  });

  it('exports & restores reading stats in backup archive and resets stats without deleting books or notes', async () => {
    await saveBook({
      id: 'book-l4b',
      title: 'Buku Kebiasaan Baca',
      author: 'Penulis Uji',
      format: 'epub',
      fileData: new Blob(['epub-binary']),
      fileSize: 11,
      totalLocations: 50,
      currentLocation: 'epubcfi(/6/4)',
      readingProgress: 30,
      createdAt: 1000,
      lastReadAt: 2000,
    });
    await addBookmark({
      id: 'bm-l4b',
      bookId: 'book-l4b',
      location: 'epubcfi(/6/4)',
      title: 'Bab 2',
      createdAt: 1500,
    });
    await saveAnnotation({
      id: 'ann-l4b',
      bookId: 'book-l4b',
      format: 'epub',
      color: 'emerald',
      quote: 'Kutipan uji',
      note: 'Catatan uji',
      createdAt: 1600,
      updatedAt: 1600,
    });
    await addActiveReadingSeconds('book-l4b', '2026-12-23', 1400);
    await addActiveReadingSeconds('book-l4b', '2026-12-24', 900);

    // Export backup
    const exported = await exportBackupArchive();

    // Reset stats ONLY: books, bookmarks, annotations must stay intact
    await resetReadingStats();
    expect(await getAllReadingStats()).toHaveLength(0);
    expect(await getAllBooks()).toHaveLength(1);
    expect(await db.bookmarks.count()).toBe(1);
    expect(await db.annotations.count()).toBe(1);

    // Clear DB completely and restore from backup archive
    await db.delete();
    await db.open();

    const inspected = await inspectBackupArchive(exported.blob, {
      estimateStorage: async () => ({ quota: 1024 * 1024 * 1024, usage: 0 }),
    });
    await restoreBackupArchive(inspected, { mode: 'replace' });

    const restoredStats = await getAllReadingStats();
    expect(restoredStats).toHaveLength(2);
    expect(restoredStats.find((s) => s.dateKey === '2026-12-23')?.activeSeconds).toBe(1400);
    expect(restoredStats.find((s) => s.dateKey === '2026-12-24')?.activeSeconds).toBe(900);
  });
});
