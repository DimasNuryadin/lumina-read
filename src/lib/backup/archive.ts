import JSZip from 'jszip';
import { db } from '@/lib/db';
import { computeBlobSha256, formatBytes } from '@/lib/backup/hash';
import { useReaderStore } from '@/lib/store/useReaderStore';
import type {
  Annotation,
  Book,
  BookFormat,
  Bookmark,
  BookReadingPreferences,
  Collection,
  ReaderSettings,
  ReadingPositionEntry,
  ReadingStatRecord,
  Flashcard,
} from '@/types/book';

export const BACKUP_SCHEMA_VERSION = 2;

export interface BackupBookManifestEntry {
  id: string;
  title: string;
  author: string;
  format: BookFormat;
  coverUrl?: string;
  fileSize: number;
  contentHash: string;
  binaryPath: string;
  totalLocations: number;
  currentLocation: string | number;
  readingProgress: number;
  preferences?: BookReadingPreferences;
  positionHistory?: ReadingPositionEntry[];
  collectionIds?: string[];
  deletedAt?: number | null;
  createdAt: number;
  lastReadAt: number;
}

export interface BackupManifest {
  app: 'lumina-read';
  schemaVersion: number;
  dbVersion: number;
  exportedAt: number;
  books: BackupBookManifestEntry[];
  bookmarks: Bookmark[];
  annotations: Annotation[];
  collections?: Collection[];
  readingStats?: ReadingStatRecord[];
  flashcards?: Flashcard[];
  userSettings?: Partial<ReaderSettings>;
}

export interface BackupExportSummary {
  bookCount: number;
  bookmarkCount: number;
  annotationCount: number;
  collectionCount: number;
  totalBinaryBytes: number;
  estimatedArchiveBytes: number;
}

export interface BackupBookPreviewItem {
  entry: BackupBookManifestEntry;
  blob: Blob;
  status: 'new' | 'identical' | 'same-title-different-edition';
  existingBookId?: string;
  existingTitle?: string;
}

export interface InspectedBackupArchive {
  manifest: BackupManifest;
  items: BackupBookPreviewItem[];
  totalBinaryBytes: number;
  requiredStorageBytes: number;
  availableStorageBytes: number | null;
  hasEnoughSpace: boolean;
  counts: {
    newBooks: number;
    identicalBooks: number;
    differentEditionConflicts: number;
    bookmarks: number;
    annotations: number;
  };
}

export type RestoreMode = 'merge' | 'replace';

export interface RestoreResult {
  addedBooks: number;
  skippedIdenticalBooks: number;
  addedBookmarks: number;
  addedAnnotations: number;
  mode: RestoreMode;
}

function getMimeTypeForFormat(format: BookFormat): string {
  return format === 'pdf' ? 'application/pdf' : 'application/epub+zip';
}

/**
 * Computes scope and size summary before exporting a local backup archive.
 */
export async function getBackupExportSummary(): Promise<BackupExportSummary> {
  const [books, bookmarks, annotations, collections, readingStats, flashcards] = await Promise.all([
    db.books.toArray(),
    db.bookmarks.toArray(),
    db.annotations.toArray(),
    db.collections.toArray(),
    db.readingStats.toArray(),
    db.flashcards.toArray(),
  ]);

  const totalBinaryBytes = books.reduce(
    (sum, b) => sum + (b.fileData?.size || b.fileSize || 0),
    0
  );

  return {
    bookCount: books.length,
    bookmarkCount: bookmarks.length,
    annotationCount: annotations.length,
    collectionCount: collections.length,
    totalBinaryBytes,
    estimatedArchiveBytes:
      totalBinaryBytes +
      books.length * 2048 +
      (bookmarks.length + annotations.length + collections.length) * 512,
  };
}

/**
 * Exports all books (intact binary Blobs), reading progress, bookmarks, annotations,
 * per-book preferences, and global reader settings into a versioned ZIP archive.
 */
export async function exportBackupArchive(): Promise<{
  blob: Blob;
  filename: string;
  summary: BackupExportSummary;
}> {
  const [books, bookmarks, annotations, collections, readingStats, flashcards] = await Promise.all([
    db.books.toArray(),
    db.bookmarks.toArray(),
    db.annotations.toArray(),
    db.collections.toArray(),
    db.readingStats.toArray(),
    db.flashcards.toArray(),
  ]);

  const zip = new JSZip();
  const manifestBooks: BackupBookManifestEntry[] = [];
  let totalBinaryBytes = 0;

  for (const book of books) {
    const binaryBuffer = await book.fileData.arrayBuffer();
    const bytes = new Uint8Array(binaryBuffer);
    const contentHash = book.contentHash || (await computeBlobSha256(book.fileData));
    const binaryPath = `books/${book.id}.bin`;

    totalBinaryBytes += bytes.byteLength;
    zip.file(binaryPath, bytes, { binary: true });

    manifestBooks.push({
      id: book.id,
      title: book.title,
      author: book.author,
      format: book.format,
      coverUrl: book.coverUrl,
      fileSize: bytes.byteLength,
      contentHash,
      binaryPath,
      totalLocations: book.totalLocations,
      currentLocation: book.currentLocation,
      readingProgress: book.readingProgress,
      preferences: book.preferences,
      positionHistory: book.positionHistory,
      collectionIds: book.collectionIds,
      deletedAt: book.deletedAt ?? null,
      createdAt: book.createdAt,
      lastReadAt: book.lastReadAt,
    });
  }

  const userSettings = useReaderStore.getState().settings;

  const manifest: BackupManifest = {
    app: 'lumina-read',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    dbVersion: 5,
    exportedAt: Date.now(),
    books: manifestBooks,
    bookmarks,
    annotations,
    collections,
    readingStats,
    flashcards,
    userSettings,
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const dateTag = new Date(manifest.exportedAt).toISOString().slice(0, 10);
  const filename = `luminaread-backup-${dateTag}.zip`;

  return {
    blob,
    filename,
    summary: {
      bookCount: manifestBooks.length,
      bookmarkCount: bookmarks.length,
      annotationCount: annotations.length,
      collectionCount: collections.length,
      totalBinaryBytes,
      estimatedArchiveBytes: blob.size,
    },
  };
}

export interface StorageEstimateProvider {
  (): Promise<{ quota?: number; usage?: number } | undefined>;
}

const defaultStorageEstimator: StorageEstimateProvider = async () => {
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    return navigator.storage.estimate();
  }
  return undefined;
};

/**
 * Validates a backup ZIP archive completely in memory BEFORE touching Dexie,
 * verifies binary integrity (SHA-256), checks available storage quota, and
 * detects identical files (by contentHash) vs same-title different editions.
 */
export async function inspectBackupArchive(
  archiveBlob: Blob,
  options?: { estimateStorage?: StorageEstimateProvider }
): Promise<InspectedBackupArchive> {
  let zip: JSZip;
  try {
    const buf = await archiveBlob.arrayBuffer();
    zip = await JSZip.loadAsync(buf);
  } catch {
    throw new Error('Arsip backup rusak atau bukan file ZIP yang valid.');
  }

  const manifestFile = zip.file('manifest.json');
  if (!manifestFile) {
    throw new Error('Arsip tidak valid: manifest.json tidak ditemukan.');
  }

  let parsedManifest: unknown;
  try {
    const rawJson = await manifestFile.async('string');
    parsedManifest = JSON.parse(rawJson);
  } catch {
    throw new Error('Arsip rusak: manifest.json tidak dapat dibaca.');
  }

  const m = parsedManifest as Partial<BackupManifest>;
  if (
    !m ||
    m.app !== 'lumina-read' ||
    typeof m.schemaVersion !== 'number' ||
    m.schemaVersion > BACKUP_SCHEMA_VERSION ||
    !Array.isArray(m.books) ||
    !Array.isArray(m.bookmarks) ||
    !Array.isArray(m.annotations)
  ) {
    throw new Error('Format atau versi arsip backup tidak kompatibel.');
  }

  const existingBooks = await db.books.toArray();
  const existingByHash = new Map<string, Book>();
  const existingByTitle = new Map<string, Book>();

  for (const b of existingBooks) {
    const hash = b.contentHash || (b.fileData ? await computeBlobSha256(b.fileData) : '');
    if (hash) {
      existingByHash.set(hash, { ...b, contentHash: hash });
    }
    existingByTitle.set(b.title.trim().toLowerCase(), b);
  }

  const items: BackupBookPreviewItem[] = [];
  let totalBinaryBytes = 0;
  let newBooks = 0;
  let identicalBooks = 0;
  let differentEditionConflicts = 0;

  for (const entry of m.books) {
    if (
      !entry ||
      typeof entry.id !== 'string' ||
      typeof entry.title !== 'string' ||
      (entry.format !== 'pdf' &&
        entry.format !== 'epub' &&
        entry.format !== 'txt' &&
        entry.format !== 'cbz' &&
        entry.format !== 'mobi') ||
      typeof entry.binaryPath !== 'string' ||
      typeof entry.contentHash !== 'string'
    ) {
      throw new Error('Data buku di dalam manifest arsip rusak atau tidak lengkap.');
    }

    const binFile = zip.file(entry.binaryPath);
    if (!binFile) {
      throw new Error(`File biner untuk "${entry.title}" hilang dari arsip.`);
    }

    const bytes = await binFile.async('uint8array');
    if (bytes.byteLength === 0) {
      throw new Error(`File biner untuk "${entry.title}" kosong atau rusak.`);
    }

    const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
      type: getMimeTypeForFormat(entry.format),
    });
    const actualHash = await computeBlobSha256(blob);
    if (actualHash !== entry.contentHash) {
      throw new Error(`Integritas file "${entry.title}" gagal diverifikasi (arsip rusak).`);
    }

    totalBinaryBytes += bytes.byteLength;

    const hashMatch = existingByHash.get(actualHash);
    if (hashMatch) {
      identicalBooks++;
      items.push({
        entry,
        blob,
        status: 'identical',
        existingBookId: hashMatch.id,
        existingTitle: hashMatch.title,
      });
    } else {
      const titleMatch = existingByTitle.get(entry.title.trim().toLowerCase());
      if (titleMatch) {
        differentEditionConflicts++;
        items.push({
          entry,
          blob,
          status: 'same-title-different-edition',
          existingBookId: titleMatch.id,
          existingTitle: titleMatch.title,
        });
      } else {
        newBooks++;
        items.push({
          entry,
          blob,
          status: 'new',
        });
      }
    }
  }

  // Estimate storage space (require ~15% safety margin for IndexedDB overhead)
  const estimator = options?.estimateStorage ?? defaultStorageEstimator;
  let availableStorageBytes: number | null = null;
  let hasEnoughSpace = true;
  const requiredStorageBytes = Math.ceil(totalBinaryBytes * 1.15);

  try {
    const est = await estimator();
    if (est && typeof est.quota === 'number' && typeof est.usage === 'number') {
      availableStorageBytes = Math.max(0, est.quota - est.usage);
      hasEnoughSpace = availableStorageBytes >= requiredStorageBytes;
    }
  } catch {
    // Ignore if storage.estimate() is unsupported
  }

  return {
    manifest: m as BackupManifest,
    items,
    totalBinaryBytes,
    requiredStorageBytes,
    availableStorageBytes,
    hasEnoughSpace,
    counts: {
      newBooks,
      identicalBooks,
      differentEditionConflicts,
      bookmarks: m.bookmarks.length,
      annotations: m.annotations.length,
    },
  };
}

/**
 * Restores a validated backup archive inside an atomic Dexie transaction.
 * Supports abort/cancellation and rolls back completely on failure.
 */
export async function restoreBackupArchive(
  inspected: InspectedBackupArchive,
  options: {
    mode: RestoreMode;
    signal?: AbortSignal;
    onBeforeCommit?: () => Promise<void> | void;
  }
): Promise<RestoreResult> {
  if (!inspected.hasEnoughSpace) {
    throw new Error(
      `Ruang penyimpanan tidak mencukupi (butuh ${formatBytes(inspected.requiredStorageBytes)}, tersedia ${formatBytes(inspected.availableStorageBytes ?? 0)}).`
    );
  }

  if (options.signal?.aborted) {
    throw new Error('Pemulihan dibatalkan.');
  }

  let addedBooks = 0;
  let skippedIdenticalBooks = 0;
  let addedBookmarks = 0;
  let addedAnnotations = 0;

  await db.transaction(
    'rw',
    [db.books, db.bookmarks, db.annotations, db.collections, db.readingStats, db.flashcards],
    async () => {
    const bookIdMap = new Map<string, string>();
    const collectionIdMap = new Map<string, string>();

    // Restore collections & folders
    const incomingCollections = Array.isArray(inspected.manifest.collections)
      ? inspected.manifest.collections
      : [];

    if (options.mode === 'replace') {
      await db.collections.clear();
      for (const col of incomingCollections) {
        await db.collections.put(col);
        collectionIdMap.set(col.id, col.id);
      }
    } else {
      const existingCollections = await db.collections.toArray();
      const byKey = new Map<string, Collection>();
      for (const col of existingCollections) {
        byKey.set(`${col.kind}::${col.name.trim().toLowerCase()}`, col);
      }
      for (const col of incomingCollections) {
        const key = `${col.kind}::${col.name.trim().toLowerCase()}`;
        const match = byKey.get(key);
        if (match) {
          collectionIdMap.set(col.id, match.id);
        } else {
          const targetColId = existingCollections.some((c) => c.id === col.id)
            ? `col-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
            : col.id;
          const savedCol = { ...col, id: targetColId };
          await db.collections.put(savedCol);
          byKey.set(key, savedCol);
          collectionIdMap.set(col.id, targetColId);
        }
      }
    }

    const mapCollectionIds = (ids?: string[]): string[] | undefined => {
      if (!Array.isArray(ids) || ids.length === 0) return undefined;
      return Array.from(new Set(ids.map((cid) => collectionIdMap.get(cid) ?? cid)));
    };

    if (options.mode === 'replace') {
      await db.annotations.clear();
      await db.bookmarks.clear();
      await db.books.clear();

      for (const item of inspected.items) {
        if (options.signal?.aborted) {
          throw new Error('Pemulihan dibatalkan.');
        }
        const e = item.entry;
        await db.books.put({
          id: e.id,
          title: e.title,
          author: e.author,
          format: e.format,
          fileData: item.blob,
          coverUrl: e.coverUrl,
          fileSize: item.blob.size,
          contentHash: e.contentHash,
          totalLocations: e.totalLocations,
          currentLocation: e.currentLocation,
          readingProgress: e.readingProgress,
          preferences: e.preferences,
          positionHistory: e.positionHistory,
          collectionIds: mapCollectionIds(e.collectionIds),
          deletedAt: e.deletedAt ?? null,
          createdAt: e.createdAt,
          lastReadAt: e.lastReadAt,
        });
        bookIdMap.set(e.id, e.id);
        addedBooks++;
      }
    } else {
      const existingBooks = await db.books.toArray();
      const existingIdSet = new Set(existingBooks.map((b) => b.id));

      for (const item of inspected.items) {
        if (options.signal?.aborted) {
          throw new Error('Pemulihan dibatalkan.');
        }
        const e = item.entry;

        if (item.status === 'identical' && item.existingBookId) {
          // Identical binary content: do NOT create a duplicate book
          bookIdMap.set(e.id, item.existingBookId);
          skippedIdenticalBooks++;
          const existing = existingBooks.find((b) => b.id === item.existingBookId);
          if (existing) {
            const mergedCollections = Array.from(
              new Set([
                ...(existing.collectionIds ?? []),
                ...(mapCollectionIds(e.collectionIds) ?? []),
              ])
            );
            await db.books.update(existing.id, {
              ...(e.lastReadAt > existing.lastReadAt
                ? {
                    readingProgress: e.readingProgress,
                    currentLocation: e.currentLocation,
                    preferences: e.preferences ?? existing.preferences,
                    positionHistory: e.positionHistory ?? existing.positionHistory,
                    lastReadAt: e.lastReadAt,
                  }
                : {}),
              ...(mergedCollections.length > 0 ? { collectionIds: mergedCollections } : {}),
            });
          }
          continue;
        }

        // New book or same-title different edition: never merge by title
        let targetId = e.id;
        if (existingIdSet.has(targetId)) {
          targetId = `${e.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        }
        existingIdSet.add(targetId);
        bookIdMap.set(e.id, targetId);

        await db.books.put({
          id: targetId,
          title: e.title,
          author: e.author,
          format: e.format,
          fileData: item.blob,
          coverUrl: e.coverUrl,
          fileSize: item.blob.size,
          contentHash: e.contentHash,
          totalLocations: e.totalLocations,
          currentLocation: e.currentLocation,
          readingProgress: e.readingProgress,
          preferences: e.preferences,
          positionHistory: e.positionHistory,
          collectionIds: mapCollectionIds(e.collectionIds),
          deletedAt: e.deletedAt ?? null,
          createdAt: e.createdAt,
          lastReadAt: e.lastReadAt,
        });
        addedBooks++;
      }
    }

    // Restore bookmarks without duplicating identical (bookId, location)
    const existingBookmarks = options.mode === 'replace' ? [] : await db.bookmarks.toArray();
    const bookmarkKeys = new Set(
      existingBookmarks.map((bm) => `${bm.bookId}::${String(bm.location)}`)
    );

    for (const bm of inspected.manifest.bookmarks) {
      if (options.signal?.aborted) {
        throw new Error('Pemulihan dibatalkan.');
      }
      const mappedBookId = bookIdMap.get(bm.bookId);
      if (!mappedBookId) continue;

      const dedupeKey = `${mappedBookId}::${String(bm.location)}`;
      if (bookmarkKeys.has(dedupeKey)) continue;
      bookmarkKeys.add(dedupeKey);

      await db.bookmarks.put({
        ...bm,
        id:
          options.mode === 'merge' && existingBookmarks.some((x) => x.id === bm.id)
            ? `bm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
            : bm.id,
        bookId: mappedBookId,
      });
      addedBookmarks++;
    }

    // Restore annotations without duplicating identical (bookId, format, location, quote)
    const existingAnnotations = options.mode === 'replace' ? [] : await db.annotations.toArray();
    const annotationKeys = new Set(
      existingAnnotations.map(
        (ann) =>
          `${ann.bookId}::${ann.format}::${ann.cfiRange ?? ann.pageNumber ?? ''}::${ann.quote}`
      )
    );

    for (const ann of inspected.manifest.annotations) {
      if (options.signal?.aborted) {
        throw new Error('Pemulihan dibatalkan.');
      }
      const mappedBookId = bookIdMap.get(ann.bookId);
      if (!mappedBookId) continue;

      const dedupeKey = `${mappedBookId}::${ann.format}::${ann.cfiRange ?? ann.pageNumber ?? ''}::${ann.quote}`;
      if (annotationKeys.has(dedupeKey)) continue;
      annotationKeys.add(dedupeKey);

      await db.annotations.put({
        ...ann,
        id:
          options.mode === 'merge' && existingAnnotations.some((x) => x.id === ann.id)
            ? `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
            : ann.id,
        bookId: mappedBookId,
      });
      addedAnnotations++;
    }

    // Restore reading stats (L4b)
    const incomingStats = Array.isArray(inspected.manifest.readingStats)
      ? inspected.manifest.readingStats
      : [];
    if (options.mode === 'replace') {
      await db.readingStats.clear();
    }
    for (const stat of incomingStats) {
      if (options.signal?.aborted) {
        throw new Error('Pemulihan dibatalkan.');
      }
      const mappedBookId = bookIdMap.get(stat.bookId);
      if (!mappedBookId || !stat.dateKey) continue;
      const statId = `${mappedBookId}::${stat.dateKey}`;
      const existingStat =
        options.mode === 'merge' ? await db.readingStats.get(statId) : undefined;
      await db.readingStats.put({
        id: statId,
        bookId: mappedBookId,
        dateKey: stat.dateKey,
        activeSeconds: Math.max(
          existingStat?.activeSeconds ?? 0,
          Math.max(0, stat.activeSeconds || 0)
        ),
        updatedAt: Math.max(existingStat?.updatedAt ?? 0, stat.updatedAt || Date.now()),
      });
    }

    // Restore flashcards & review schedules (L5c)
    const incomingFlashcards = Array.isArray(inspected.manifest.flashcards)
      ? inspected.manifest.flashcards
      : [];
    if (options.mode === 'replace') {
      await db.flashcards.clear();
    }
    const existingFlashcards = options.mode === 'replace' ? [] : await db.flashcards.toArray();
    const flashcardKeys = new Set(
      existingFlashcards.map((fc) => `${fc.bookId}::${fc.front.trim()}::${fc.back.trim()}`)
    );
    for (const fc of incomingFlashcards) {
      if (options.signal?.aborted) {
        throw new Error('Pemulihan dibatalkan.');
      }
      const mappedBookId = bookIdMap.get(fc.bookId);
      if (!mappedBookId) continue;
      const dedupeKey = `${mappedBookId}::${fc.front.trim()}::${fc.back.trim()}`;
      if (flashcardKeys.has(dedupeKey)) continue;
      flashcardKeys.add(dedupeKey);

      await db.flashcards.put({
        ...fc,
        id:
          options.mode === 'merge' && existingFlashcards.some((x) => x.id === fc.id)
            ? `fc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
            : fc.id,
        bookId: mappedBookId,
      });
    }

    if (options.onBeforeCommit) {
      await options.onBeforeCommit();
    }

    if (options.signal?.aborted) {
      throw new Error('Pemulihan dibatalkan.');
    }
  });

  // Restore global reader settings only after Dexie transaction succeeds
  const s = inspected.manifest.userSettings;
  if (s) {
    const store = useReaderStore.getState();
    if (s.theme) store.setTheme(s.theme);
    if (typeof s.fontSize === 'number') store.setFontSize(s.fontSize);
    if (s.fontFamily) store.setFontFamily(s.fontFamily);
    if (typeof s.lineHeight === 'number') store.setLineHeight(s.lineHeight);
    if (s.pageTurnAnimation) store.setPageTurnAnimation(s.pageTurnAnimation);
    if (s.pdfDarkModeStyle) store.setPdfDarkModeStyle(s.pdfDarkModeStyle);
    if (typeof s.dailyGoalMinutes === 'number') {
      store.setDailyGoalMinutes(s.dailyGoalMinutes);
    }
  }

  return {
    addedBooks,
    skippedIdenticalBooks,
    addedBookmarks,
    addedAnnotations,
    mode: options.mode,
  };
}
