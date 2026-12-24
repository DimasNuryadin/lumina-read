import type { Book } from '@/types/book';
import type { StorageEstimateProvider } from '@/lib/backup/archive';

export type StorageHealthLevel = 'normal' | 'warning' | 'critical';

export interface StorageStatus {
  quotaAvailable: boolean;
  usedBytes: number;
  quotaBytes: number | null;
  availableBytes: number | null;
  usagePercent: number | null;
  libraryBytes: number;
  level: StorageHealthLevel;
}

const WARNING_RATIO = 0.8;
const CRITICAL_RATIO = 0.95;
const WARNING_FREE_BYTES = 50 * 1024 * 1024; // 50 MB
const CRITICAL_FREE_BYTES = 10 * 1024 * 1024; // 10 MB

export const STORAGE_FULL_GUIDANCE =
  'Penyimpanan lokal hampir penuh atau penuh. Cadangkan koleksi Anda lewat Backup terlebih dahulu, lalu hapus buku yang sudah selesai dibaca untuk mengosongkan ruang.';

export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number; message?: string };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014 ||
    (typeof e.message === 'string' && /quota/i.test(e.message))
  );
}

/**
 * Evaluates local storage usage and health status using navigator.storage.estimate()
 * when available, falling back cleanly to the sum of local book sizes.
 */
export async function getStorageStatus(options?: {
  books?: Book[];
  estimateStorage?: StorageEstimateProvider;
}): Promise<StorageStatus> {
  const libraryBytes = (options?.books ?? []).reduce(
    (sum, b) => sum + (b.fileData?.size || b.fileSize || 0),
    0
  );

  const estimator =
    options?.estimateStorage ??
    (async () => {
      if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
        return navigator.storage.estimate();
      }
      return undefined;
    });

  try {
    const est = await estimator();
    if (
      est &&
      typeof est.quota === 'number' &&
      est.quota > 0 &&
      typeof est.usage === 'number' &&
      est.usage >= 0
    ) {
      const availableBytes = Math.max(0, est.quota - est.usage);
      const ratio = est.usage / est.quota;
      const usagePercent = Math.min(100, Math.round(ratio * 100));

      let level: StorageHealthLevel = 'normal';
      if (ratio >= CRITICAL_RATIO || availableBytes < CRITICAL_FREE_BYTES) {
        level = 'critical';
      } else if (ratio >= WARNING_RATIO || availableBytes < WARNING_FREE_BYTES) {
        level = 'warning';
      }

      return {
        quotaAvailable: true,
        usedBytes: est.usage,
        quotaBytes: est.quota,
        availableBytes,
        usagePercent,
        libraryBytes,
        level,
      };
    }
  } catch {
    // Ignore storage estimate errors
  }

  return {
    quotaAvailable: false,
    usedBytes: libraryBytes,
    quotaBytes: null,
    availableBytes: null,
    usagePercent: null,
    libraryBytes,
    level: 'normal',
  };
}

/**
 * Checks whether there is enough local storage to store a new file safely
 * without risking partial writes or QuotaExceededError.
 */
export async function hasSpaceForFile(
  fileSizeBytes: number,
  options?: { estimateStorage?: StorageEstimateProvider }
): Promise<{ ok: boolean; availableBytes: number | null }> {
  const status = await getStorageStatus({ estimateStorage: options?.estimateStorage });
  if (!status.quotaAvailable || status.availableBytes === null) {
    return { ok: true, availableBytes: null };
  }
  const required = Math.ceil(fileSizeBytes * 1.15);
  return {
    ok: status.availableBytes >= required,
    availableBytes: status.availableBytes,
  };
}
