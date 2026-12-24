import type {
  BookFormat,
  Bookmark,
  NavigationTarget,
  TableOfContentsItem,
} from '@/types/book';

/**
 * Checks whether a bookmark location can be reliably restored for the given book format.
 * Legacy EPUB bookmarks without a CFI (e.g. numeric page `1` or empty strings) are
 * intentionally treated as unrecoverable rather than guessing a position.
 */
export function isRecoverableBookmarkLocation(
  format: BookFormat,
  location: unknown
): boolean {
  if (format === 'pdf' || format === 'txt' || format === 'cbz' || format === 'mobi') {
    return typeof location === 'number' && Number.isFinite(location) && location >= 1;
  }
  return typeof location === 'string' && location.trim().startsWith('epubcfi(');
}

/**
 * Converts a stored bookmark location into a unified NavigationTarget,
 * or returns null if the location cannot be recovered.
 */
export function bookmarkToNavigationTarget(
  format: BookFormat,
  location: unknown
): NavigationTarget | null {
  if (!isRecoverableBookmarkLocation(format, location)) {
    return null;
  }

  if (format === 'pdf' || format === 'txt' || format === 'cbz' || format === 'mobi') {
    return { format, page: Math.floor(location as number) };
  }

  return { format: 'epub', target: (location as string).trim() };
}

/**
 * Finds the bookmark matching the reader's current visible location.
 */
export function findBookmarkAtCurrentLocation(
  format: BookFormat,
  bookmarks: Bookmark[],
  currentPage: number,
  currentCfi: string | null
): Bookmark | undefined {
  if (format === 'pdf' || format === 'txt' || format === 'cbz' || format === 'mobi') {
    return bookmarks.find(
      (b) => typeof b.location === 'number' && b.location === currentPage
    );
  }

  if (!currentCfi) return undefined;
  return bookmarks.find(
    (b) => typeof b.location === 'string' && b.location === currentCfi
  );
}

export interface PdfSpreadState {
  leftPage: number;
  rightPage: number | null;
  effectiveProgressPage: number;
  isPrevDisabled: boolean;
  isNextDisabled: boolean;
  nextTargetPage: number;
  prevTargetPage: number;
}

/**
 * Computes consistent page pairing, navigation bounds, and effective progress page
 * for both single-page and two-page spread PDF modes (including even total page counts).
 */
export function getPdfSpreadState(
  currentPage: number,
  totalPages: number,
  isTwoPage: boolean
): PdfSpreadState {
  const safeTotal = Math.max(1, totalPages);
  const clampedPage = Math.max(1, Math.min(safeTotal, currentPage));

  if (!isTwoPage) {
    return {
      leftPage: clampedPage,
      rightPage: null,
      effectiveProgressPage: clampedPage,
      isPrevDisabled: clampedPage <= 1,
      isNextDisabled: clampedPage >= safeTotal,
      nextTargetPage: Math.min(safeTotal, clampedPage + 1),
      prevTargetPage: Math.max(1, clampedPage - 1),
    };
  }

  const leftPage = clampedPage % 2 === 0 ? Math.max(1, clampedPage - 1) : clampedPage;
  const rightPage = leftPage + 1 <= safeTotal ? leftPage + 1 : null;
  const effectiveProgressPage = rightPage ?? leftPage;

  return {
    leftPage,
    rightPage,
    effectiveProgressPage,
    isPrevDisabled: leftPage <= 1,
    isNextDisabled: rightPage ? rightPage >= safeTotal : leftPage >= safeTotal,
    nextTargetPage: Math.min(safeTotal, leftPage + 2),
    prevTargetPage: Math.max(1, leftPage - 2),
  };
}

/**
 * Recursively normalizes EPUB navigation items while preserving nested subitems.
 */
export function normalizeTocItems(
  items: Array<{ id?: string; label?: string; href?: string; subitems?: unknown[] }> = []
): TableOfContentsItem[] {
  return items
    .filter((item) => Boolean(item && item.href))
    .map((item, idx) => ({
      id: item.id || item.href || `toc-${idx}`,
      label: item.label?.trim() || 'Bab Tanpa Judul',
      href: item.href as string,
      subitems: Array.isArray(item.subitems)
        ? normalizeTocItems(
            item.subitems as Array<{
              id?: string;
              label?: string;
              href?: string;
              subitems?: unknown[];
            }>
          )
        : undefined,
    }));
}
