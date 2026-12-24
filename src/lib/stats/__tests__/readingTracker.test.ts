import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  addActiveReadingSeconds,
  addBookmark,
  db,
  getBookStatsSummary,
  saveAnnotation,
  saveBook,
} from '@/lib/db';
import {
  estimateRemainingReadingTime,
  getLocalDateKey,
  releaseReadingLease,
  shouldCountReadingTick,
  tryAcquireReadingLease,
  type StorageLike,
} from '../readingTracker';

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };
}

describe('L4a Active Reading Stats & Anti-Double-Tab Lease', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('does not count time when tab is hidden or idle, and prevents two tabs from double-counting', () => {
    const storage = createMemoryStorage();
    const t0 = 1_700_000_000_000;

    // Hidden tab never counts
    expect(
      shouldCountReadingTick({
        isVisible: false,
        now: t0,
        lastActivityAt: t0,
        hasLease: true,
      })
    ).toBe(false);

    // Tab 1 acquires lease; Tab 2 cannot acquire while Tab 1 lease is active
    const tab1Lease = tryAcquireReadingLease({
      tabId: 'tab-1',
      bookId: 'book-a',
      now: t0,
      storage,
    });
    const tab2Lease = tryAcquireReadingLease({
      tabId: 'tab-2',
      bookId: 'book-a',
      now: t0 + 1000,
      storage,
    });

    expect(tab1Lease).toBe(true);
    expect(tab2Lease).toBe(false);
    expect(
      shouldCountReadingTick({
        isVisible: true,
        now: t0 + 1000,
        lastActivityAt: t0,
        hasLease: tab2Lease,
      })
    ).toBe(false);

    // Once Tab 1 releases lease, Tab 2 can take over
    releaseReadingLease('tab-1', storage);
    expect(
      tryAcquireReadingLease({
        tabId: 'tab-2',
        bookId: 'book-a',
        now: t0 + 2000,
        storage,
      })
    ).toBe(true);
  });

  it('explains when data is insufficient and computes remaining time once sufficient', () => {
    const tooEarly = estimateRemainingReadingTime(25, 1);
    expect(tooEarly.status).toBe('insufficient-data');
    expect(tooEarly.remainingMinutes).toBeNull();
    expect(tooEarly.label).toContain('belum cukup');

    const ready = estimateRemainingReadingTime(600, 25); // 10 min for 25% -> 30 min left
    expect(ready.status).toBe('ok');
    expect(ready.remainingMinutes).toBe(30);
    expect(ready.label).toContain('30 mnt');
  });

  it('aggregates active reading seconds, highlights, notes, and bookmarks per book in Dexie v4', async () => {
    await saveBook({
      id: 'book-stats-1',
      title: 'Buku Statistik',
      author: 'Penulis Uji',
      format: 'epub',
      fileData: new Blob(['dummy']),
      fileSize: 5,
      totalLocations: 100,
      currentLocation: 'epubcfi(/6/2)',
      readingProgress: 40,
      createdAt: Date.now(),
      lastReadAt: Date.now(),
    });

    const today = getLocalDateKey(Date.now());
    await addActiveReadingSeconds('book-stats-1', today, 120);
    await addActiveReadingSeconds('book-stats-1', today, 60);

    await saveAnnotation({
      id: 'ann-1',
      bookId: 'book-stats-1',
      format: 'epub',
      color: 'amber',
      quote: 'Kutipan 1',
      note: 'Catatan penting',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    await saveAnnotation({
      id: 'ann-2',
      bookId: 'book-stats-1',
      format: 'epub',
      color: 'sky',
      quote: 'Kutipan 2',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    await addBookmark({
      id: 'bm-1',
      bookId: 'book-stats-1',
      location: 'epubcfi(/6/2)',
      title: 'Bab 1',
      createdAt: Date.now(),
    });

    const summary = await getBookStatsSummary('book-stats-1');
    expect(summary).toEqual({
      bookId: 'book-stats-1',
      activeSeconds: 180,
      readingProgress: 40,
      highlightCount: 2,
      noteCount: 1,
      bookmarkCount: 1,
    });
  });
});
