import type { Annotation, Book, Bookmark, Collection, Flashcard } from '@/types/book';
import type { StorageLike } from '@/lib/stats/readingTracker';
import type { LuminaDatabase } from '@/lib/db';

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

export interface DeletedBookTombstone {
  id: string;
  contentHash?: string;
  deletedAt: number;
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
  deletedBookIds?: DeletedBookTombstone[];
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
  mergedDeletedBookIds: DeletedBookTombstone[];
  bookIdRemap: Record<string, string>;
  conflicts: SyncConflict[];
}

export interface DriveSyncConfig {
  accessToken: string;
  fileId?: string;
  lastSyncAt?: number;
  deviceId: string;
}

export const SYNC_FILENAME = 'luminaread-sync-state.json';

export const SYNC_DATA_DISCLOSURE =
  'Data yang disinkronkan: daftar buku & status hapus/pulih, progres baca, bookmark, sorotan & catatan, koleksi, serta flashcard. File biner buku tidak diunggah otomatis. Putus koneksi tidak menghapus data lokal.';

const GDRIVE_CONFIG_KEY = 'luminaread_gdrive_config';
const TOMBSTONES_KEY = 'luminaread_deleted_book_tombstones';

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

export function loadDeletedBookTombstones(
  storage?: StorageLike | null
): DeletedBookTombstone[] {
  const s = storage ?? getDefaultStorage();
  if (!s) return [];
  try {
    const raw = s.getItem(TOMBSTONES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DeletedBookTombstone[]) : [];
  } catch {
    return [];
  }
}

export function saveDeletedBookTombstones(
  tombstones: DeletedBookTombstone[],
  storage?: StorageLike | null
): void {
  const s = storage ?? getDefaultStorage();
  if (!s) return;
  s.setItem(TOMBSTONES_KEY, JSON.stringify(tombstones.slice(-200)));
}

/**
 * Validates that a remote JSON payload conforms to SyncSnapshot v1.
 */
export function validateSyncSnapshot(raw: unknown): SyncSnapshot {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Data snapshot Google Drive tidak valid (bukan objek JSON).');
  }
  const obj = raw as Partial<SyncSnapshot>;
  if (obj.schemaVersion !== 1) {
    throw new Error('Versi skema snapshot Google Drive tidak didukung.');
  }
  if (
    !Array.isArray(obj.books) ||
    !Array.isArray(obj.bookmarks) ||
    !Array.isArray(obj.annotations) ||
    !Array.isArray(obj.collections) ||
    !Array.isArray(obj.flashcards)
  ) {
    throw new Error('Struktur snapshot Google Drive rusak atau tidak lengkap.');
  }
  for (const b of obj.books) {
    if (!b || typeof b.id !== 'string' || typeof b.title !== 'string') {
      throw new Error('Entri buku pada snapshot Google Drive tidak valid.');
    }
  }
  return {
    schemaVersion: 1,
    deviceId: typeof obj.deviceId === 'string' ? obj.deviceId : 'remote',
    exportedAt: typeof obj.exportedAt === 'number' ? obj.exportedAt : 0,
    books: obj.books,
    bookmarks: obj.bookmarks,
    annotations: obj.annotations,
    collections: obj.collections,
    flashcards: obj.flashcards,
    deletedBookIds: Array.isArray(obj.deletedBookIds) ? obj.deletedBookIds : [],
  };
}

function buildBookIdRemap(
  localBooks: SyncBookMeta[],
  remoteBooks: SyncBookMeta[]
): Record<string, string> {
  const remap: Record<string, string> = {};
  const localByHash = new Map<string, SyncBookMeta>();
  for (const lb of localBooks) {
    if (lb.contentHash) {
      localByHash.set(lb.contentHash, lb);
    }
  }
  for (const rb of remoteBooks) {
    if (rb.contentHash) {
      const localMatch = localByHash.get(rb.contentHash);
      if (localMatch && localMatch.id !== rb.id) {
        remap[rb.id] = localMatch.id;
      }
    }
  }
  return remap;
}

function remapBookRef(bookId: string, remap: Record<string, string>): string {
  return remap[bookId] ?? bookId;
}

/**
 * Merges local and remote sync snapshots without silently overwriting
 * concurrent offline edits, delete/restore actions, or duplicate contentHash books.
 */
export function mergeSyncSnapshots(options: {
  local: SyncSnapshot;
  remote: SyncSnapshot;
  lastSyncAt: number;
}): MergeSnapshotsResult {
  const { local, remote, lastSyncAt } = options;
  const conflicts: SyncConflict[] = [];

  // 0. Deduplicate books with identical contentHash but different IDs
  const bookIdRemap = buildBookIdRemap(local.books, remote.books);

  const normalizedRemoteBooks: SyncBookMeta[] = remote.books.map((rb) => ({
    ...rb,
    id: remapBookRef(rb.id, bookIdRemap),
  }));
  const normalizedRemoteBookmarks: Bookmark[] = remote.bookmarks.map((bm) => ({
    ...bm,
    bookId: remapBookRef(bm.bookId, bookIdRemap),
  }));
  const normalizedRemoteAnnotations: Annotation[] = remote.annotations.map((ann) => ({
    ...ann,
    bookId: remapBookRef(ann.bookId, bookIdRemap),
  }));
  const normalizedRemoteFlashcards: Flashcard[] = remote.flashcards.map((fc) => ({
    ...fc,
    bookId: remapBookRef(fc.bookId, bookIdRemap),
  }));

  // Combine permanent-delete tombstones
  const tombstoneMap = new Map<string, DeletedBookTombstone>();
  for (const t of [
    ...(remote.deletedBookIds ?? []),
    ...(local.deletedBookIds ?? []),
  ]) {
    const mappedId = remapBookRef(t.id, bookIdRemap);
    const prev = tombstoneMap.get(mappedId);
    if (!prev || t.deletedAt >= prev.deletedAt) {
      tombstoneMap.set(mappedId, { ...t, id: mappedId });
    }
  }

  // 1. Merge books (preserving delete/restore conflicts when both changed since lastSyncAt)
  const localBooks = new Map(local.books.map((b) => [b.id, b]));
  const remoteBooks = new Map<string, SyncBookMeta>();
  for (const rb of normalizedRemoteBooks) {
    const prev = remoteBooks.get(rb.id);
    if (!prev || rb.updatedAt >= prev.updatedAt) {
      remoteBooks.set(rb.id, rb);
    }
  }
  const allBookIds = new Set([...localBooks.keys(), ...remoteBooks.keys()]);
  const mergedBooks: SyncBookMeta[] = [];

  for (const id of allBookIds) {
    const l = localBooks.get(id);
    const r = remoteBooks.get(id);
    const tombstone = tombstoneMap.get(id);

    // Handle permanent deletion tombstones so deleted books don't resurrect
    if (tombstone) {
      const surviving = l ?? r;
      if (surviving) {
        const survivingModifiedAfterDelete = surviving.updatedAt > tombstone.deletedAt;
        if (!survivingModifiedAfterDelete) {
          continue;
        }
        // Surviving side was edited after permanent delete -> clear stale tombstone and keep
        tombstoneMap.delete(id);
      }
    }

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
        // Keep active non-deleted copy in memory until user resolves
        mergedBooks.push(localDeleted ? r : l);
      } else if (localDeleted !== remoteDeleted) {
        // Only one side changed delete/restore status since lastSyncAt
        mergedBooks.push(localChanged ? l : r);
      } else if (r.updatedAt > l.updatedAt) {
        mergedBooks.push({
          ...r,
          collectionIds: Array.from(
            new Set([...(l.collectionIds ?? []), ...(r.collectionIds ?? [])])
          ),
        });
      } else {
        mergedBooks.push({
          ...l,
          collectionIds: Array.from(
            new Set([...(l.collectionIds ?? []), ...(r.collectionIds ?? [])])
          ),
        });
      }
    }
  }

  const activeBookIds = new Set(mergedBooks.map((b) => b.id));
  const bookTitleById = new Map(mergedBooks.map((b) => [b.id, b.title]));

  // 2. Merge annotations (detect concurrent offline edits to the same note)
  const localAnns = new Map(local.annotations.map((a) => [a.id, a]));
  const remoteAnns = new Map(normalizedRemoteAnnotations.map((a) => [a.id, a]));
  const allAnnIds = new Set([...localAnns.keys(), ...remoteAnns.keys()]);
  const mergedAnnotations: Annotation[] = [];

  for (const id of allAnnIds) {
    const l = localAnns.get(id);
    const r = remoteAnns.get(id);
    const targetBookId = (l ?? r)!.bookId;
    if (!activeBookIds.has(targetBookId) && tombstoneMap.has(targetBookId)) {
      continue;
    }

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

  // 3. Union bookmarks, collections, flashcards (filtered against permanent tombstones)
  const bookmarkMap = new Map<string, Bookmark>();
  for (const bm of [...normalizedRemoteBookmarks, ...local.bookmarks]) {
    if (!activeBookIds.has(bm.bookId) && tombstoneMap.has(bm.bookId)) continue;
    bookmarkMap.set(bm.id, bm);
  }
  const collectionMap = new Map<string, Collection>();
  for (const col of [...remote.collections, ...local.collections]) {
    const prev = collectionMap.get(col.id);
    if (!prev || col.updatedAt >= prev.updatedAt) collectionMap.set(col.id, col);
  }
  const flashcardMap = new Map<string, Flashcard>();
  for (const fc of [...normalizedRemoteFlashcards, ...local.flashcards]) {
    if (!activeBookIds.has(fc.bookId) && tombstoneMap.has(fc.bookId)) continue;
    const prev = flashcardMap.get(fc.id);
    if (
      !prev ||
      (fc.lastReviewedAt ?? fc.createdAt) >= (prev.lastReviewedAt ?? prev.createdAt)
    ) {
      flashcardMap.set(fc.id, fc);
    }
  }

  return {
    mergedBooks,
    mergedBookmarks: Array.from(bookmarkMap.values()),
    mergedAnnotations,
    mergedCollections: Array.from(collectionMap.values()),
    mergedFlashcards: Array.from(flashcardMap.values()),
    mergedDeletedBookIds: Array.from(tombstoneMap.values()),
    bookIdRemap,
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

export function resolveBookDeleteConflict(
  books: SyncBookMeta[],
  conflict: BookDeleteConflict,
  choice: 'keep-active' | 'delete-book'
): SyncBookMeta[] {
  const activeCopy = conflict.local.deletedAt ? conflict.remote : conflict.local;
  const deletedCopy = conflict.local.deletedAt ? conflict.local : conflict.remote;
  const now = Date.now();
  const chosen: SyncBookMeta =
    choice === 'keep-active'
      ? { ...activeCopy, deletedAt: null, updatedAt: now }
      : { ...deletedCopy, deletedAt: deletedCopy.deletedAt || now, updatedAt: now };

  return [...books.filter((b) => b.id !== conflict.bookId), chosen];
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw new Error('Koneksi Google Drive timeout. Silakan coba lagi.');
    }
    throw new Error(
      `Gagal menghubungi Google Drive: ${(err as Error)?.message || 'Koneksi terputus.'}`
    );
  } finally {
    clearTimeout(timer);
  }
}

function formatDriveHttpError(status: number, context: string): string {
  if (status === 401) {
    return `${context}: Token OAuth kedaluwarsa atau tidak sah (HTTP 401).`;
  }
  if (status === 403) {
    return `${context}: Akses Google Drive ditolak atau izin appDataFolder kurang (HTTP 403).`;
  }
  if (status === 404) {
    return `${context}: File sinkronisasi tidak ditemukan di Google Drive (HTTP 404).`;
  }
  if (status === 429) {
    return `${context}: Terlalu banyak permintaan ke Google Drive (HTTP 429). Coba beberapa saat lagi.`;
  }
  return `${context} (HTTP ${status}).`;
}

function buildMultipartDriveCreatePayload(snapshot: SyncSnapshot): {
  contentType: string;
  body: string;
} {
  const boundary = `luminaread_boundary_${Date.now().toString(36)}`;
  const metadata = JSON.stringify({
    name: SYNC_FILENAME,
    parents: ['appDataFolder'],
    mimeType: 'application/json',
  });
  const media = JSON.stringify(snapshot);
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${media}\r\n` +
    `--${boundary}--`;

  return {
    contentType: `multipart/related; boundary=${boundary}`,
    body,
  };
}

async function readRemoteSnapshotSafely(options: {
  fileId: string;
  headers: Record<string, string>;
  fetchImpl: typeof fetch;
  timeoutMs: number;
}): Promise<SyncSnapshot> {
  const getRes = await fetchWithTimeout(
    options.fetchImpl,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(options.fileId)}?alt=media`,
    { headers: options.headers },
    options.timeoutMs
  );

  if (!getRes.ok) {
    throw new Error(formatDriveHttpError(getRes.status, 'Gagal membaca data sinkronisasi'));
  }

  let parsed: unknown;
  try {
    parsed = await getRes.json();
  } catch {
    throw new Error('Data snapshot Google Drive bukan JSON yang valid. Sinkronisasi dibatalkan.');
  }

  return validateSyncSnapshot(parsed);
}

/**
 * Reads or uploads the appDataFolder sync file via Google Drive v3 API.
 * Never writes if remote read fails or returns invalid data, and defers
 * upload when conflicts are detected.
 */
export async function syncWithGoogleDriveApi(options: {
  config: DriveSyncConfig;
  localSnapshot: SyncSnapshot;
  isOnline?: boolean;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): Promise<{
  remoteSnapshot: SyncSnapshot | null;
  mergeResult: MergeSnapshotsResult;
  fileId: string;
  uploaded: boolean;
  deferredForConflicts: boolean;
}> {
  const isOnline =
    options.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
  if (!isOnline) {
    throw new Error('Perangkat sedang offline. Sambungkan internet lalu klik Coba Lagi.');
  }

  const fetchImpl = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const headers = {
    Authorization: `Bearer ${options.config.accessToken.trim()}`,
  };

  let fileId = options.config.fileId;
  if (!fileId) {
    const listRes = await fetchWithTimeout(
      fetchImpl,
      `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=name='${SYNC_FILENAME}'&fields=files(id,name)`,
      { headers },
      timeoutMs
    );
    if (!listRes.ok) {
      throw new Error(formatDriveHttpError(listRes.status, 'Gagal memverifikasi Google Drive'));
    }
    const listData = (await listRes.json()) as { files?: Array<{ id: string }> };
    fileId = listData.files?.[0]?.id;
  }

  let remoteSnapshot: SyncSnapshot | null = null;
  if (fileId) {
    remoteSnapshot = await readRemoteSnapshotSafely({
      fileId,
      headers,
      fetchImpl,
      timeoutMs,
    });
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
        mergedDeletedBookIds: options.localSnapshot.deletedBookIds ?? [],
        bookIdRemap: {},
        conflicts: [],
      };

  // Defer write when conflicts exist so user choices never overwrite remote blindly
  if (mergeResult.conflicts.length > 0) {
    return {
      remoteSnapshot,
      mergeResult,
      fileId: fileId || '',
      uploaded: false,
      deferredForConflicts: true,
    };
  }

  const nextSnapshot: SyncSnapshot = {
    schemaVersion: 1,
    deviceId: options.config.deviceId,
    exportedAt: Date.now(),
    books: mergeResult.mergedBooks,
    bookmarks: mergeResult.mergedBookmarks,
    annotations: mergeResult.mergedAnnotations,
    collections: mergeResult.mergedCollections,
    flashcards: mergeResult.mergedFlashcards,
    deletedBookIds: mergeResult.mergedDeletedBookIds,
  };

  let uploadRes: Response;
  if (fileId) {
    uploadRes = await fetchWithTimeout(
      fetchImpl,
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media`,
      {
        method: 'PATCH',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(nextSnapshot),
      },
      timeoutMs
    );
  } else {
    const multipart = buildMultipartDriveCreatePayload(nextSnapshot);
    uploadRes = await fetchWithTimeout(
      fetchImpl,
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
      {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': multipart.contentType,
        },
        body: multipart.body,
      },
      timeoutMs
    );
  }

  if (!uploadRes.ok) {
    throw new Error(formatDriveHttpError(uploadRes.status, 'Gagal mengunggah sinkronisasi Google Drive'));
  }
  const uploaded = (await uploadRes.json()) as { id?: string };

  return {
    remoteSnapshot,
    mergeResult,
    fileId: uploaded.id || fileId || 'gdrive-sync-file',
    uploaded: true,
    deferredForConflicts: false,
  };
}

export function buildSnapshotFromMerge(
  deviceId: string,
  mergeResult: MergeSnapshotsResult
): SyncSnapshot {
  return {
    schemaVersion: 1,
    deviceId,
    exportedAt: Date.now(),
    books: mergeResult.mergedBooks,
    bookmarks: mergeResult.mergedBookmarks,
    annotations: mergeResult.mergedAnnotations,
    collections: mergeResult.mergedCollections,
    flashcards: mergeResult.mergedFlashcards,
    deletedBookIds: mergeResult.mergedDeletedBookIds,
  };
}

/**
 * Re-verifies the remote snapshot before uploading resolved conflicts,
 * preventing concurrent edits from another device from being overwritten.
 */
export async function commitDriveConflictResolution(options: {
  config: DriveSyncConfig;
  fileId: string;
  resolvedSnapshot: SyncSnapshot;
  expectedRemoteExportedAt?: number;
  isOnline?: boolean;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): Promise<{
  uploaded: boolean;
  concurrentConflicts: SyncConflict[];
  mergeResult: MergeSnapshotsResult;
  fileId: string;
  remoteExportedAt?: number;
  syncedAt?: number;
}> {
  const isOnline =
    options.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
  if (!isOnline) {
    throw new Error('Perangkat sedang offline. Sambungkan internet lalu klik Coba Lagi.');
  }

  const fetchImpl = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const headers = {
    Authorization: `Bearer ${options.config.accessToken.trim()}`,
  };

  // Re-fetch current remote snapshot to check for concurrent edits
  const latestRemote = await readRemoteSnapshotSafely({
    fileId: options.fileId,
    headers,
    fetchImpl,
    timeoutMs,
  });

  const remoteUnchangedSinceReview =
    options.expectedRemoteExportedAt !== undefined &&
    latestRemote.exportedAt === options.expectedRemoteExportedAt;

  let reMerged: MergeSnapshotsResult;
  if (remoteUnchangedSinceReview) {
    // Remote snapshot is identical to what the user already reviewed and resolved.
    // Honor the user's explicit resolution directly without re-triggering old conflicts.
    reMerged = {
      mergedBooks: options.resolvedSnapshot.books,
      mergedBookmarks: options.resolvedSnapshot.bookmarks,
      mergedAnnotations: options.resolvedSnapshot.annotations,
      mergedCollections: options.resolvedSnapshot.collections,
      mergedFlashcards: options.resolvedSnapshot.flashcards,
      mergedDeletedBookIds: options.resolvedSnapshot.deletedBookIds ?? [],
      bookIdRemap: {},
      conflicts: [],
    };
  } else {
    const baseline = Math.min(
      options.config.lastSyncAt ?? 0,
      options.expectedRemoteExportedAt ?? 0
    );
    reMerged = mergeSyncSnapshots({
      local: options.resolvedSnapshot,
      remote: latestRemote,
      lastSyncAt: baseline,
    });
  }

  if (reMerged.conflicts.length > 0) {
    return {
      uploaded: false,
      concurrentConflicts: reMerged.conflicts,
      mergeResult: reMerged,
      fileId: options.fileId,
      remoteExportedAt: latestRemote.exportedAt,
    };
  }

  const finalSnapshot: SyncSnapshot = {
    schemaVersion: 1,
    deviceId: options.config.deviceId,
    exportedAt: Date.now(),
    books: reMerged.mergedBooks,
    bookmarks: reMerged.mergedBookmarks,
    annotations: reMerged.mergedAnnotations,
    collections: reMerged.mergedCollections,
    flashcards: reMerged.mergedFlashcards,
    deletedBookIds: reMerged.mergedDeletedBookIds,
  };

  const uploadRes = await fetchWithTimeout(
    fetchImpl,
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(options.fileId)}?uploadType=media`,
    {
      method: 'PATCH',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(finalSnapshot),
    },
    timeoutMs
  );

  if (!uploadRes.ok) {
    throw new Error(formatDriveHttpError(uploadRes.status, 'Gagal mengunggah resolusi konflik ke Google Drive'));
  }

  return {
    uploaded: true,
    concurrentConflicts: [],
    mergeResult: reMerged,
    fileId: options.fileId,
    remoteExportedAt: finalSnapshot.exportedAt,
    syncedAt: finalSnapshot.exportedAt,
  };
}

/**
 * Applies a merged Drive snapshot into local IndexedDB inside a single
 * atomic Dexie transaction, preserving existing local binary book blobs.
 */
export async function applyMergedSnapshotToLocalDb(
  mergeResult: MergeSnapshotsResult,
  dbInstance: LuminaDatabase,
  storage?: StorageLike | null
): Promise<void> {
  await dbInstance.transaction(
    'rw',
    [
      dbInstance.books,
      dbInstance.bookmarks,
      dbInstance.annotations,
      dbInstance.collections,
      dbInstance.flashcards,
    ],
    async () => {
      const existingBooks = await dbInstance.books.toArray();
      const existingById = new Map(existingBooks.map((b) => [b.id, b]));
      const existingByHash = new Map(
        existingBooks.filter((b) => b.contentHash).map((b) => [b.contentHash!, b])
      );

      // Delete books permanently removed by tombstones
      for (const t of mergeResult.mergedDeletedBookIds) {
        await dbInstance.books.delete(t.id);
      }

      // Update existing local books while preserving binary fileData and coverUrl
      for (const meta of mergeResult.mergedBooks) {
        const localMatch =
          existingById.get(meta.id) ??
          (meta.contentHash ? existingByHash.get(meta.contentHash) : undefined);

        if (localMatch) {
          await dbInstance.books.update(localMatch.id, {
            currentLocation: meta.currentLocation,
            readingProgress: meta.readingProgress,
            collectionIds: meta.collectionIds,
            deletedAt: meta.deletedAt ?? null,
            lastReadAt: Math.max(localMatch.lastReadAt, meta.lastReadAt),
            updatedAt: meta.updatedAt,
          });
        }
      }

      await dbInstance.bookmarks.clear();
      if (mergeResult.mergedBookmarks.length > 0) {
        await dbInstance.bookmarks.bulkPut(mergeResult.mergedBookmarks);
      }

      await dbInstance.annotations.clear();
      if (mergeResult.mergedAnnotations.length > 0) {
        await dbInstance.annotations.bulkPut(mergeResult.mergedAnnotations);
      }

      await dbInstance.collections.clear();
      if (mergeResult.mergedCollections.length > 0) {
        await dbInstance.collections.bulkPut(mergeResult.mergedCollections);
      }

      await dbInstance.flashcards.clear();
      if (mergeResult.mergedFlashcards.length > 0) {
        await dbInstance.flashcards.bulkPut(mergeResult.mergedFlashcards);
      }
    }
  );

  saveDeletedBookTombstones(mergeResult.mergedDeletedBookIds, storage);
}
