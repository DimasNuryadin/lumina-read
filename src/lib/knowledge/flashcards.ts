import type {
  Annotation,
  Book,
  Flashcard,
  FlashcardReviewRating,
  NavigationTarget,
} from '@/types/book';
import { getAnnotationChapterLabel } from '@/lib/reader/annotations';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Creates a new Flashcard from an existing highlight/annotation with initial due timestamp = now.
 */
export function createFlashcardFromAnnotation(options: {
  annotation: Annotation;
  bookTitle: string;
  front?: string;
  back?: string;
  now?: number;
}): Flashcard {
  const now = options.now ?? Date.now();
  const { annotation } = options;
  const sourceLabel = `${options.bookTitle} · ${getAnnotationChapterLabel(annotation)}`;

  return {
    id: `fc-${now}-${Math.random().toString(36).slice(2, 8)}`,
    bookId: annotation.bookId,
    annotationId: annotation.id,
    format: annotation.format,
    front: options.front?.trim() || annotation.quote.trim(),
    back:
      options.back?.trim() ||
      annotation.note?.trim() ||
      `Kutipan dari ${sourceLabel}`,
    sourceLabel,
    cfiRange: annotation.cfiRange,
    pageNumber: annotation.pageNumber,
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    nextReviewAt: now,
    createdAt: now,
  };
}

/**
 * Schedules the next spaced-repetition review using a lightweight SM-2 model.
 */
export function scheduleNextFlashcardReview(
  card: Flashcard,
  rating: FlashcardReviewRating,
  now: number = Date.now()
): Flashcard {
  const qualityMap: Record<FlashcardReviewRating, number> = {
    again: 1,
    hard: 3,
    good: 4,
    easy: 5,
  };
  const q = qualityMap[rating];

  let repetitions = card.repetitions;
  let intervalDays = card.intervalDays;
  let easeFactor = card.easeFactor || 2.5;

  if (q < 3) {
    repetitions = 0;
    intervalDays = 1;
  } else {
    if (repetitions === 0) {
      intervalDays = 1;
    } else if (repetitions === 1) {
      intervalDays = 6;
    } else {
      intervalDays = Math.max(1, Math.round(intervalDays * easeFactor));
    }
    if (rating === 'hard') {
      intervalDays = Math.max(1, Math.round(intervalDays * 0.8));
    } else if (rating === 'easy') {
      intervalDays = Math.max(2, Math.round(intervalDays * 1.3));
    }
    repetitions += 1;
  }

  easeFactor = Math.max(
    1.3,
    Number((easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))).toFixed(2))
  );

  return {
    ...card,
    repetitions,
    intervalDays,
    easeFactor,
    lastReviewedAt: now,
    nextReviewAt: now + intervalDays * DAY_MS,
  };
}

/**
 * Returns flashcards belonging to active (non-trashed) books, sorted by due status.
 */
export function getActiveFlashcards(
  flashcards: Flashcard[],
  books: Book[]
): Flashcard[] {
  const activeIds = new Set(books.filter((b) => !b.deletedAt).map((b) => b.id));
  return flashcards
    .filter((fc) => activeIds.has(fc.bookId))
    .sort((a, b) => a.nextReviewAt - b.nextReviewAt);
}

export function getDueFlashcards(
  flashcards: Flashcard[],
  books: Book[],
  now: number = Date.now()
): Flashcard[] {
  return getActiveFlashcards(flashcards, books).filter((fc) => fc.nextReviewAt <= now);
}

export function flashcardToNavigationTarget(card: Flashcard): NavigationTarget | null {
  if (
    (card.format === 'pdf' || card.format === 'txt' || card.format === 'cbz' || card.format === 'mobi') &&
    typeof card.pageNumber === 'number'
  ) {
    return { format: card.format, page: card.pageNumber };
  }
  if (card.format === 'epub' && card.cfiRange) {
    return { format: 'epub', target: card.cfiRange };
  }
  return null;
}
