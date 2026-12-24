export interface ActiveTabLease {
  tabId: string;
  bookId: string;
  expiresAt: number;
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface RemainingTimeEstimate {
  status: 'ok' | 'completed' | 'insufficient-data';
  remainingMinutes: number | null;
  label: string;
}

const LEASE_KEY = 'luminaread_active_reader_lease';
const LEASE_TTL_MS = 10_000;
const IDLE_THRESHOLD_MS = 60_000;

/**
 * Formats a timestamp into YYYY-MM-DD in the user's local timezone.
 */
export function getLocalDateKey(timestamp: number = Date.now()): string {
  const d = new Date(timestamp);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Formats seconds into a readable Indonesian duration (e.g., "12 mnt", "1 j 15 mnt").
 */
export function formatReadingDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  if (safe < 60) {
    return `${safe} dtk`;
  }
  const totalMinutes = Math.floor(safe / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) {
    return `${minutes} mnt`;
  }
  return minutes > 0 ? `${hours} j ${minutes} mnt` : `${hours} j`;
}

/**
 * Estimates remaining reading time from active seconds and current progress percentage.
 * Requires at least 60 active seconds and 2% progress to avoid misleading numbers.
 */
export function estimateRemainingReadingTime(
  activeSeconds: number,
  readingProgress: number
): RemainingTimeEstimate {
  const progress = Math.min(100, Math.max(0, readingProgress));
  if (progress >= 99.5) {
    return {
      status: 'completed',
      remainingMinutes: 0,
      label: 'Selesai dibaca',
    };
  }

  if (activeSeconds < 60 || progress < 2) {
    return {
      status: 'insufficient-data',
      remainingMinutes: null,
      label: 'Data membaca belum cukup untuk memperkirakan sisa waktu.',
    };
  }

  const secondsPerPercent = activeSeconds / progress;
  const remainingSeconds = secondsPerPercent * (100 - progress);
  const remainingMinutes = Math.max(1, Math.round(remainingSeconds / 60));

  return {
    status: 'ok',
    remainingMinutes,
    label:
      remainingMinutes >= 60
        ? `Sekitar ${Math.floor(remainingMinutes / 60)} j ${remainingMinutes % 60} mnt tersisa`
        : `Sekitar ${remainingMinutes} mnt tersisa`,
  };
}

/**
 * Attempts to acquire or renew the single-tab active reading lease.
 * Prevents two open tabs from double-counting reading duration simultaneously.
 */
export function tryAcquireReadingLease(options: {
  tabId: string;
  bookId: string;
  now?: number;
  storage?: StorageLike | null;
}): boolean {
  const now = options.now ?? Date.now();
  const storage =
    options.storage ?? (typeof window !== 'undefined' ? window.localStorage : null);

  if (!storage) return true;

  try {
    const raw = storage.getItem(LEASE_KEY);
    if (raw) {
      const existing = JSON.parse(raw) as Partial<ActiveTabLease>;
      if (
        existing.tabId &&
        existing.tabId !== options.tabId &&
        typeof existing.expiresAt === 'number' &&
        existing.expiresAt > now
      ) {
        return false;
      }
    }

    const nextLease: ActiveTabLease = {
      tabId: options.tabId,
      bookId: options.bookId,
      expiresAt: now + LEASE_TTL_MS,
    };
    storage.setItem(LEASE_KEY, JSON.stringify(nextLease));
    return true;
  } catch {
    return true;
  }
}

export function releaseReadingLease(
  tabId: string,
  storage?: StorageLike | null
): void {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return;
  try {
    const raw = target.getItem(LEASE_KEY);
    if (!raw) return;
    const existing = JSON.parse(raw) as Partial<ActiveTabLease>;
    if (existing.tabId === tabId) {
      target.removeItem(LEASE_KEY);
    }
  } catch {
    // Ignore storage errors on release
  }
}

/**
 * Determines whether a reading tick should accrue active seconds.
 */
export function shouldCountReadingTick(options: {
  isVisible: boolean;
  now: number;
  lastActivityAt: number;
  hasLease: boolean;
}): boolean {
  if (!options.isVisible) return false;
  if (!options.hasLease) return false;
  return options.now - options.lastActivityAt <= IDLE_THRESHOLD_MS;
}
