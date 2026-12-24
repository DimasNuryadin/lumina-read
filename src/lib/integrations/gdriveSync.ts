import type { Annotation, Book, Bookmark, Collection, Flashcard } from '@/types/book';
import type { StorageLike } from '@/lib/stats/readingTracker';

export type DriveSyncStatus =
  | 'disconnected'
  | 'idle'
  | 'syncing'
  | 'conflict'
  | 'error'
  | 'offline';

export interface SyncBookMeta {
  id: string;
  title: string;
  author: string;
  format: Book['format'];
  contentHash?: string;
  currentLocation: string | number;
  readingProgress: number;
  collectionIds?: string[];
  deletedAt?: number | null;
  lastReadAt: number;
  updatedAt: number;
}

export interface SyncSnapshot {
  schemaVersion: 1;
  deviceId: string;
  exportedAt: number;
  books: SyncBookMeta[];
  bookmarks: Bookmark[];
  annotations: Annotation[];
  collections: Collection[];
  flashcards: Flashcard[];
}

export interface AnnotationConflict {
  kind: 'annotation';
  id: string;
  bookTitle: string;
  local: Annotation;
  remote: Annotation;
}

export interface BookDeleteConflict {
  kind: 'book-delete';
  bookId: string;
  bookTitle: string;
  local: SyncBookMeta;
  remote: SyncBookMeta;
}

export type SyncConflict = AnnotationConflict | BookDeleteConflict;

export interface MergeSnapshotsResult {
  mergedBooks: SyncBookMeta[];
  mergedBookmarks: Bookmark[];
  mergedAnnotations: Annotation[];
  mergedCollections: Collection[];
  mergedFlashcards: Flashcard[];
  conflicts: SyncConflict[];
}

export interface DriveSyncConfig {
  accessToken: string;
  fileId?: string;
  lastSyncAt?: number;
  deviceId: string;
}

export const SYNC_DATA_DISCLOSURE =
  'Data yang disinkronkan: daftar buku & status hapus/pulih, progres baca, bookmark, sorotan & catatan, koleksi, serta flashcard. File biner buku tidak diunggah otomatis. Putus koneksi tidak menghapus data lokal.';

const GDRIVE_CONFIG_KEY = 'luminaread_gdrive_config';

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage;
}

export function loadDriveConfig(storage?: StorageLike | null): DriveSyncConfig | null {
  const s = storage ?? getDefaultStorage();
  if (!s) return null;
  try {
    const raw = s.getItem(GDRIVE_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DriveSyncConfig>;
    if (!parsed.accessToken) return null;
    return {
      accessToken: parsed.accessToken,
      fileId: parsed.fileId,
      lastSyncAt: parsed.lastSyncAt,
      deviceId: parsed.deviceId || 'device-local',
    };
  } catch {
    return null;
  }
}

export function saveDriveConfig(
  config: DriveSyncConfig,
  storage?: StorageLike | null
): void {
  const s = storage ?? getDefaultStorage();
  if (!s) return;
  s.setItem(GDRIVE_CONFIG_KEY, JSON.stringify(config));
}

/**
 * Disconnects Google Drive sync locally without removing any local books or notes.
 */
export function disconnectDriveSync(storage?: StorageLike | null): void {
  const s = storage ?? getDefaultStorage();
  if (!s) return;
  s.removeItem(GDRIVE_CONFIG_KEY);
}

/**
 * Merges local and remote sync snapshots without silently overwriting
 * concurrent offline edits or delete/restore actions.
 */
export function mergeSyncSnapshots(options: {
  local: SyncSnapshot;
  remote: SyncSnapshot;
  lastSyncAt: number;
}): MergeSnapshotsResult {
  const { local, remote, lastSyncAt } = options;
  const conflicts: SyncConflict[] = [];

  // 1. Merge books (preserving delete/restore conflicts when both changed since lastSyncAt)
  const localBooks = new Map(local.books.map((b) => [b.id, b]));
  const remoteBooks = new Map(remote.books.map((b) => [b.id, b]));
  const allBookIds = new Set([...localBooks.keys(), ...remoteBooks.keys()]);
  const mergedBooks: SyncBookMeta[] = [];

  for (const id of allBookIds) {
    const l = localBooks.get(id);
    const r = remoteBooks.get(id);
    if (l && !r) {
      mergedBooks.push(l);
      continue;
    }
    if (!l && r) {
      mergedBooks.push(r);
      continue;
    }
    if (l && r) {
      const localDeleted = Boolean(l.deletedAt);
      const remoteDeleted = Boolean(r.deletedAt);
      const localChanged = l.updatedAt > lastSyncAt || (l.deletedAt ?? 0) > lastSyncAt;
      const remoteChanged = r.updatedAt > lastSyncAt || (r.deletedAt ?? 0) > lastSyncAt;

      if (localDeleted !== remoteDeleted && localChanged && remoteChanged) {
        conflicts.push({
          kind: 'book-delete',
          bookId: id,
          bookTitle: l.title || r.title,
          local: l,
          remote: r,
        });
        // Keep active non-deleted copy until user resolves so nothing is lost silently
        mergedBooks.push(localDeleted ? r : l);
      } else if (r.updatedAt > l.updatedAt) {
        mergedBooks.push(r);
      } else {
        mergedBooks.push(l);
      }
    }
  }

  const bookTitleById = new Map(mergedBooks.map((b) => [b.id, b.title]));

  // 2. Merge annotations (detect concurrent offline edits to the same note)
  const localAnns = new Map(local.annotations.map((a) => [a.id, a]));
  const remoteAnns = new Map(remote.annotations.map((a) => [a.id, a]));
  const allAnnIds = new Set([...localAnns.keys(), ...remoteAnns.keys()]);
  const mergedAnnotations: Annotation[] = [];

  for (const id of allAnnIds) {
    const l = localAnns.get(id);
    const r = remoteAnns.get(id);
    if (l && !r) {
      mergedAnnotations.push(l);
      continue;
    }
    if (!l && r) {
      mergedAnnotations.push(r);
      continue;
    }
    if (l && r) {
      const differs =
        (l.note ?? '') !== (r.note ?? '') ||
        l.color !== r.color ||
        l.quote !== r.quote;
      const bothChangedOffline =
        l.updatedAt > lastSyncAt && r.updatedAt > lastSyncAt && differs;

      if (bothChangedOffline) {
        conflicts.push({
          kind: 'annotation',
          id,
          bookTitle: bookTitleById.get(l.bookId) || 'Buku',
          local: l,
          remote: r,
        });
        mergedAnnotations.push(l);
      } else if (r.updatedAt > l.updatedAt) {
        mergedAnnotations.push(r);
      } else {
        mergedAnnotations.push(l);
      }
    }
  }

  // 3. Union bookmarks, collections, flashcards
  const bookmarkMap = new Map<string, Bookmark>();
  for (const bm of [...remote.bookmarks, ...local.bookmarks]) {
    bookmarkMap.set(bm.id, bm);
  }
  const collectionMap = new Map<string, Collection>();
  for (const col of [...remote.collections, ...local.collections]) {
    const prev = collectionMap.get(col.id);
    if (!prev || col.updatedAt >= prev.updatedAt) collectionMap.set(col.id, col);
  }
  const flashcardMap = new Map<string, Flashcard>();
  for (const fc of [...remote.flashcards, ...local.flashcards]) {
    const prev = flashcardMap.get(fc.id);
    if (!prev || (fc.lastReviewedAt ?? fc.createdAt) >= (prev.lastReviewedAt ?? prev.createdAt)) {
      flashcardMap.set(fc.id, fc);
    }
  }

  return {
    mergedBooks,
    mergedBookmarks: Array.from(bookmarkMap.values()),
    mergedAnnotations,
    mergedCollections: Array.from(collectionMap.values()),
    mergedFlashcards: Array.from(flashcardMap.values()),
    conflicts,
  };
}

export function resolveAnnotationConflict(
  annotations: Annotation[],
  conflict: AnnotationConflict,
  choice: 'keep-local' | 'keep-remote' | 'keep-both'
): Annotation[] {
  const without = annotations.filter((a) => a.id !== conflict.id);
  if (choice === 'keep-local') {
    return [...without, conflict.local];
  }
  if (choice === 'keep-remote') {
    return [...without, conflict.remote];
  }
  const copyFromRemote: Annotation = {
    ...conflict.remote,
    id: `${conflict.remote.id}-conflict-${Date.now()}`,
    updatedAt: Date.now(),
  };
  return [...without, conflict.local, copyFromRemote];
}

/**
 * Reads or uploads the appDataFolder sync file via Google Drive v3 API.
 */
export async function syncWithGoogleDriveApi(options: {
  config: DriveSyncConfig;
  localSnapshot: SyncSnapshot;
  isOnline?: boolean;
  fetchFn?: typeof fetch;
}): Promise<{
  remoteSnapshot: SyncSnapshot | null;
  mergeResult: MergeSnapshotsResult;
  fileId: string;
}> {
  const isOnline =
    options.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
  if (!isOnline) {
    throw new Error('Perangkat sedang offline. Sambungkan internet lalu klik Coba Lagi.');
  }

  const fetchImpl = options.fetchFn ?? fetch;
  const headers = {
    Authorization: `Bearer ${options.config.accessToken.trim()}`,
  };

  let fileId = options.config.fileId;
  if (!fileId) {
    const listRes = await fetchImpl(
      "https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=name='luminaread-sync-state.json'&fields=files(id,name)",
      { headers }
    );
    if (!listRes.ok) {
      throw new Error(`Gagal mengakses Google Drive (HTTP ${listRes.status}).`);
    }
    const listData = (await listRes.json()) as { files?: Array<{ id: string }> };
    fileId = listData.files?.[0]?.id;
  }

  let remoteSnapshot: SyncSnapshot | null = null;
  if (fileId) {
    const getRes = await fetchImpl(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      { headers }
    );
    if (getRes.ok) {
      remoteSnapshot = (await getRes.json()) as SyncSnapshot;
    }
  }

  const mergeResult = remoteSnapshot
    ? mergeSyncSnapshots({
        local: options.localSnapshot,
        remote: remoteSnapshot,
        lastSyncAt: options.config.lastSyncAt ?? 0,
      })
    : {
        mergedBooks: options.localSnapshot.books,
        mergedBookmarks: options.localSnapshot.bookmarks,
        mergedAnnotations: options.localSnapshot.annotations,
        mergedCollections: options.localSnapshot.collections,
        mergedFlashcards: options.localSnapshot.flashcards,
        conflicts: [],
      };

  const nextSnapshot: SyncSnapshot = {
    schemaVersion: 1,
    deviceId: options.config.deviceId,
    exportedAt: Date.now(),
    books: mergeResult.mergedBooks,
    bookmarks: mergeResult.mergedBookmarks,
    annotations: mergeResult.mergedAnnotations,
    collections: mergeResult.mergedCollections,
    flashcards: mergeResult.mergedFlashcards,
  };

  const uploadUrl = fileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=media';
  const method = fileId ? 'PATCH' : 'POST';

  const uploadRes = await fetchImpl(uploadUrl, {
    method,
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(nextSnapshot),
  });
  if (!uploadRes.ok) {
    throw new Error(`Gagal mengunggah sinkronisasi Google Drive (HTTP ${uploadRes.status}).`);
  }
  const uploaded = (await uploadRes.json()) as { id?: string };

  return {
    remoteSnapshot,
    mergeResult,
    fileId: uploaded.id || fileId || 'gdrive-sync-file',
  };
}
