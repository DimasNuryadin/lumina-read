import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Annotation, Book } from '@/types/book';
import { db, getAllFlashcards, saveAnnotation, saveBook, saveFlashcard } from '@/lib/db';
import {
  exportBackupArchive,
  inspectBackupArchive,
  restoreBackupArchive,
} from '@/lib/backup/archive';
import {
  createFlashcardFromAnnotation,
  flashcardToNavigationTarget,
  getActiveFlashcards,
  getDueFlashcards,
  scheduleNextFlashcardReview,
} from '../flashcards';

describe('L5c Flashcards & Spaced Repetition Review Backup', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('creates flashcards from highlights, updates SM-2 intervals, and excludes trashed books', () => {
    const t0 = 1_700_000_000_000;
    const activeBook: Book = {
      id: 'b1',
      title: 'Buku Flashcard',
      author: 'Penulis',
      format: 'pdf',
      fileData: new Blob(['pdf']),
      fileSize: 3,
      totalLocations: 10,
      currentLocation: 4,
      readingProgress: 40,
      createdAt: t0,
      lastReadAt: t0,
    };
    const trashedBook: Book = {
      ...activeBook,
      id: 'b-trash',
      deletedAt: t0,
    };

    const ann: Annotation = {
      id: 'ann-1',
      bookId: 'b1',
      format: 'pdf',
      color: 'amber',
      quote: 'Prinsip utama spaced repetition.',
      note: 'Ulangi di interval meningkat.',
      chapterLabel: 'Halaman 4',
      pageNumber: 4,
      createdAt: t0,
      updatedAt: t0,
    };

    const card = createFlashcardFromAnnotation({
      annotation: ann,
      bookTitle: activeBook.title,
      now: t0,
    });
    expect(card.front).toBe('Prinsip utama spaced repetition.');
    expect(card.back).toBe('Ulangi di interval meningkat.');
    expect(flashcardToNavigationTarget(card)).toEqual({ format: 'pdf', page: 4 });

    // Review Good -> 1 day -> Good -> 6 days -> Again -> resets to 1 day
    const r1 = scheduleNextFlashcardReview(card, 'good', t0);
    expect(r1.repetitions).toBe(1);
    expect(r1.intervalDays).toBe(1);

    const r2 = scheduleNextFlashcardReview(r1, 'good', t0 + 86_400_000);
    expect(r2.repetitions).toBe(2);
    expect(r2.intervalDays).toBe(6);

    const r3 = scheduleNextFlashcardReview(r2, 'again', t0 + 7 * 86_400_000);
    expect(r3.repetitions).toBe(0);
    expect(r3.intervalDays).toBe(1);

    const trashedCard = createFlashcardFromAnnotation({
      annotation: { ...ann, id: 'ann-trash', bookId: 'b-trash' },
      bookTitle: 'Sampah',
      now: t0,
    });

    expect(getActiveFlashcards([r2, trashedCard], [activeBook, trashedBook])).toHaveLength(1);
    expect(getDueFlashcards([card, r2], [activeBook], t0)).toHaveLength(1);
  });

  it('persists and restores flashcard review schedules across backup ZIP export/restore', async () => {
    const t0 = 1_700_000_000_000;
    await saveBook({
      id: 'b-fc',
      title: 'Buku Backup Flashcard',
      author: 'Penulis',
      format: 'epub',
      fileData: new Blob(['epub-bytes']),
      fileSize: 10,
      totalLocations: 30,
      currentLocation: 'epubcfi(/6/4)',
      readingProgress: 20,
      createdAt: t0,
      lastReadAt: t0,
    });

    const ann: Annotation = {
      id: 'ann-fc',
      bookId: 'b-fc',
      format: 'epub',
      color: 'emerald',
      quote: 'Kutipan untuk diingat.',
      note: 'Jawaban kartu',
      chapterLabel: 'Bab 2',
      cfiRange: 'epubcfi(/6/4!/4/2/1:0,/4/2/1:10)',
      createdAt: t0,
      updatedAt: t0,
    };
    await saveAnnotation(ann);

    const initialCard = createFlashcardFromAnnotation({
      annotation: ann,
      bookTitle: 'Buku Backup Flashcard',
      now: t0,
    });
    const reviewedCard = scheduleNextFlashcardReview(initialCard, 'good', t0);
    await saveFlashcard(reviewedCard);

    const exported = await exportBackupArchive();

    // Wipe DB and restore
    await db.delete();
    await db.open();
    const inspected = await inspectBackupArchive(exported.blob, {
      estimateStorage: async () => ({ quota: 1024 * 1024 * 1024, usage: 0 }),
    });
    await restoreBackupArchive(inspected, { mode: 'replace' });

    const restoredCards = await getAllFlashcards();
    expect(restoredCards).toHaveLength(1);
    expect(restoredCards[0]?.repetitions).toBe(1);
    expect(restoredCards[0]?.intervalDays).toBe(1);
    expect(restoredCards[0]?.nextReviewAt).toBe(reviewedCard.nextReviewAt);
    expect(flashcardToNavigationTarget(restoredCards[0]!)).toEqual({
      format: 'epub',
      target: 'epubcfi(/6/4!/4/2/1:0,/4/2/1:10)',
    });
  });
});
