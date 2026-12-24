import type {
  BookFormat,
  NavigationTarget,
  ReadingPositionEntry,
} from '@/types/book';

export const MAX_POSITION_HISTORY = 5;

/**
 * Appends a reading position to the front of the history list,
 * deduplicating identical locations and bounding to `maxItems` (default 5).
 */
export function pushPositionHistory(
  history: ReadingPositionEntry[] = [],
  entry: Omit<ReadingPositionEntry, 'id' | 'timestamp'> & {
    id?: string;
    timestamp?: number;
  },
  maxItems = MAX_POSITION_HISTORY
): ReadingPositionEntry[] {
  const now = entry.timestamp ?? Date.now();
  const normalized: ReadingPositionEntry = {
    id: entry.id ?? `pos-${now}-${Math.random().toString(36).slice(2, 6)}`,
    location: entry.location,
    label: entry.label,
    progress: Math.min(100, Math.max(0, Math.round(entry.progress))),
    timestamp: now,
  };

  // Remove any existing entry at the exact same location so the newest jump stays on top
  const filtered = history.filter((item) => item.location !== normalized.location);
  return [normalized, ...filtered].slice(0, Math.max(1, maxItems));
}

/**
 * Converts a stored ReadingPositionEntry into a unified P1 NavigationTarget.
 */
export function positionEntryToNavigationTarget(
  format: BookFormat,
  entry: ReadingPositionEntry
): NavigationTarget | null {
  if (format === 'pdf' || format === 'txt' || format === 'cbz' || format === 'mobi') {
    if (typeof entry.location === 'number' && Number.isFinite(entry.location) && entry.location >= 1) {
      return { format, page: Math.floor(entry.location) };
    }
    return null;
  }

  if (typeof entry.location === 'string' && entry.location.trim().startsWith('epubcfi(')) {
    return { format: 'epub', target: entry.location.trim() };
  }

  return null;
}
