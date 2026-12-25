import 'fake-indexeddb/auto';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { Annotation, Book } from '@/types/book';
import type { StorageLike } from '@/lib/stats/readingTracker';
import { LuminaDatabase } from '@/lib/db';
import {
  applyMergedSnapshotToLocalDb,
  commitDriveConflictResolution,
  disconnectDriveSync,
  loadDriveConfig,
  mergeSyncSnapshots,
  resolveAnnotationConflict,
  resolveBookDeleteConflict,
  saveDriveConfig,
  SYNC_FILENAME,
  syncWithGoogleDriveApi,
  type SyncSnapshot,
} from '../gdriveSync';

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

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'Buku Uji',
    author: 'Penulis',
    format: 'pdf',
    fileData: new Blob(['binary-pdf-content'], { type: 'application/pdf' }),
    fileSize: 18,
    contentHash: 'hash-same-book',
    totalLocations: 10,
    currentLocation: 2,
    readingProgress: 20,
    deletedAt: null,
    createdAt: 100,
    lastReadAt: 1_500,
    updatedAt: 1_500,
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<SyncSnapshot> = {}): SyncSnapshot {
  return {
    schemaVersion: 1,
    deviceId: 'device-A',
    exportedAt: 2_000,
    books: [
      {
        id: 'book-1',
        title: 'Buku Uji',
        author: 'Penulis',
        format: 'pdf',
        contentHash: 'hash-same-book',
        currentLocation: 2,
        readingProgress: 20,
        deletedAt: null,
        lastReadAt: 1_500,
        updatedAt: 1_500,
      },
    ],
    bookmarks: [],
    annotations: [],
    collections: [],
    flashcards: [],
    deletedBookIds: [],
    ...overrides,
  };
}

describe('L7b Google Drive Sync & Two-Device Conflict Resolution', () => {
  let testDb: LuminaDatabase;

  beforeEach(async () => {
    testDb = new LuminaDatabase();
    await testDb.books.clear();
    await testDb.bookmarks.clear();
    await testDb.annotations.clear();
    await testDb.collections.clear();
    await testDb.flashcards.clear();
  });

  it('detects concurrent offline edits to the same note and resolves without silent overwrite', () => {
    const lastSyncAt = 1_000;
    const baseAnn: Annotation = {
      id: 'ann-shared',
      bookId: 'book-1',
      format: 'epub',
      color: 'amber',
      quote: 'Kutipan penting',
      note: 'Catatan awal',
      createdAt: 500,
      updatedAt: 1_500,
    };

    const local = makeSnapshot({
      annotations: [{ ...baseAnn, note: 'Edit dari Perangkat A', updatedAt: 1_600 }],
    });

    const remote = makeSnapshot({
      deviceId: 'device-B',
      exportedAt: 2_100,
      annotations: [{ ...baseAnn, note: 'Edit dari Perangkat B', updatedAt: 1_700 }],
    });

    const merged = mergeSyncSnapshots({ local, remote, lastSyncAt });
    expect(merged.conflicts).toHaveLength(1);
    const conflict = merged.conflicts[0]!;
    expect(conflict.kind).toBe('annotation');

    if (conflict.kind === 'annotation') {
      const both = resolveAnnotationConflict(merged.mergedAnnotations, conflict, 'keep-both');
      expect(both).toHaveLength(2);
      expect(both.some((a) => a.note === 'Edit dari Perangkat A')).toBe(true);
      expect(both.some((a) => a.note === 'Edit dari Perangkat B')).toBe(true);

      const remoteOnly = resolveAnnotationConflict(
        merged.mergedAnnotations,
        conflict,
        'keep-remote'
      );
      expect(remoteOnly).toHaveLength(1);
      expect(remoteOnly[0]?.note).toBe('Edit dari Perangkat B');
    }
  });

  it('flags delete vs active-edit conflict on a book and resolves via resolveBookDeleteConflict', () => {
    const lastSyncAt = 1_000;
    const local = makeSnapshot({
      books: [
        {
          id: 'book-del',
          title: 'Buku Konflik Hapus',
          author: 'Penulis',
          format: 'pdf',
          currentLocation: 5,
          readingProgress: 50,
          deletedAt: 1_800,
          lastReadAt: 1_500,
          updatedAt: 1_800,
        },
      ],
    });

    const remote = makeSnapshot({
      deviceId: 'device-B',
      exportedAt: 2_100,
      books: [
        {
          ...local.books[0]!,
          deletedAt: null,
          lastReadAt: 1_900,
          updatedAt: 1_900,
        },
      ],
    });

    const merged = mergeSyncSnapshots({ local, remote, lastSyncAt });
    expect(merged.conflicts).toHaveLength(1);
    expect(merged.conflicts[0]?.kind).toBe('book-delete');
    expect(merged.mergedBooks[0]?.deletedAt).toBeNull();

    const conflict = merged.conflicts[0]!;
    if (conflict.kind === 'book-delete') {
      const trashed = resolveBookDeleteConflict(merged.mergedBooks, conflict, 'delete-book');
      expect(trashed[0]?.deletedAt).toBeTruthy();
      const kept = resolveBookDeleteConflict(merged.mergedBooks, conflict, 'keep-active');
      expect(kept[0]?.deletedAt).toBeNull();
    }
  });

  it('creates new file with consistent filename and appDataFolder parent, and handles offline/disconnect', async () => {
    const storage = createMemoryStorage();
    const config = {
      accessToken: 'ya29.test',
      deviceId: 'dev-1',
      lastSyncAt: 0,
    };
    saveDriveConfig(config, storage);

    const emptySnapshot = makeSnapshot({ books: [] });

    await expect(
      syncWithGoogleDriveApi({
        config,
        localSnapshot: emptySnapshot,
        isOnline: false,
      })
    ).rejects.toThrow('offline');

    const calls: Array<{ url: string; method: string; body?: string }> = [];
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method || 'GET';
      calls.push({ url: String(url), method, body: typeof init?.body === 'string' ? init.body : undefined });
      if (method === 'GET') {
        return Response.json({ files: [] });
      }
      return Response.json({ id: 'drive-file-123' });
    });

    const synced = await syncWithGoogleDriveApi({
      config,
      localSnapshot: emptySnapshot,
      isOnline: true,
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    expect(synced.fileId).toBe('drive-file-123');
    expect(synced.uploaded).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.method).toBe('POST');
    expect(calls[1]?.url).toContain('uploadType=multipart');
    expect(calls[1]?.body).toContain(SYNC_FILENAME);
    expect(calls[1]?.body).toContain('"parents":["appDataFolder"]');

    disconnectDriveSync(storage);
    expect(loadDriveConfig(storage)).toBeNull();
  });

  it.each([401, 403, 404, 429, 500, 503])(
    'aborts without PATCH or POST when remote GET returns HTTP %i',
    async (status) => {
      const methods: string[] = [];
      await expect(
        syncWithGoogleDriveApi({
          config: { accessToken: 'tok', fileId: 'file-1', deviceId: 'dev-A', lastSyncAt: 10 },
          localSnapshot: makeSnapshot(),
          isOnline: true,
          fetchFn: async (_url, init) => {
            const m = init?.method || 'GET';
            methods.push(m);
            return new Response('err', { status });
          },
        })
      ).rejects.toThrow(`HTTP ${status}`);

      expect(methods).toEqual(['GET']);
    }
  );

  it('aborts without PATCH or POST when remote snapshot JSON is invalid or malformed', async () => {
    const methods: string[] = [];
    await expect(
      syncWithGoogleDriveApi({
        config: { accessToken: 'tok', fileId: 'file-1', deviceId: 'dev-A', lastSyncAt: 10 },
        localSnapshot: makeSnapshot(),
        isOnline: true,
        fetchFn: async (_url, init) => {
          methods.push(init?.method || 'GET');
          return Response.json({ schemaVersion: 99, books: 'not-an-array' });
        },
      })
    ).rejects.toThrow('tidak didukung');

    expect(methods).toEqual(['GET']);
  });

  it('aborts safely on network timeout or dropped connection without writing', async () => {
    const methods: string[] = [];
    await expect(
      syncWithGoogleDriveApi({
        config: { accessToken: 'tok', fileId: 'file-1', deviceId: 'dev-A', lastSyncAt: 10 },
        localSnapshot: makeSnapshot(),
        isOnline: true,
        timeoutMs: 25,
        fetchFn: (_url, init) => {
          methods.push(init?.method || 'GET');
          return new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            });
          });
        },
      })
    ).rejects.toThrow('timeout');

    await expect(
      syncWithGoogleDriveApi({
        config: { accessToken: 'tok', fileId: 'file-1', deviceId: 'dev-A', lastSyncAt: 10 },
        localSnapshot: makeSnapshot(),
        isOnline: true,
        fetchFn: async () => {
          throw new TypeError('Failed to fetch');
        },
      })
    ).rejects.toThrow('Failed to fetch');

    expect(methods).toEqual(['GET']);
  });

  it('deduplicates books with identical contentHash and remaps all bookId references while preserving local binary', async () => {
    const localBook = makeBook({ id: 'local-id-1', contentHash: 'sha-abc' });
    await testDb.books.put(localBook);

    const local = makeSnapshot({
      books: [
        {
          id: 'local-id-1',
          title: localBook.title,
          author: localBook.author,
          format: 'pdf',
          contentHash: 'sha-abc',
          currentLocation: 2,
          readingProgress: 20,
          deletedAt: null,
          lastReadAt: 1_500,
          updatedAt: 1_500,
        },
      ],
    });

    const remote = makeSnapshot({
      deviceId: 'device-B',
      exportedAt: 2_500,
      books: [
        {
          id: 'remote-id-99',
          title: localBook.title,
          author: localBook.author,
          format: 'pdf',
          contentHash: 'sha-abc',
          currentLocation: 8,
          readingProgress: 80,
          deletedAt: null,
          lastReadAt: 2_400,
          updatedAt: 2_400,
        },
      ],
      bookmarks: [
        { id: 'bm-1', bookId: 'remote-id-99', location: 8, title: 'Hal 8', createdAt: 2_400 },
      ],
      annotations: [
        {
          id: 'ann-1',
          bookId: 'remote-id-99',
          format: 'pdf',
          color: 'emerald',
          quote: 'Kutipan dari B',
          pageNumber: 8,
          createdAt: 2_400,
          updatedAt: 2_400,
        },
      ],
    });

    const merged = mergeSyncSnapshots({ local, remote, lastSyncAt: 1_000 });
    expect(merged.mergedBooks).toHaveLength(1);
    expect(merged.mergedBooks[0]?.id).toBe('local-id-1');
    expect(merged.mergedBooks[0]?.readingProgress).toBe(80);
    expect(merged.mergedBookmarks[0]?.bookId).toBe('local-id-1');
    expect(merged.mergedAnnotations[0]?.bookId).toBe('local-id-1');

    await applyMergedSnapshotToLocalDb(merged, testDb, createMemoryStorage());

    const storedBooks = await testDb.books.toArray();
    expect(storedBooks).toHaveLength(1);
    expect(storedBooks[0]?.id).toBe('local-id-1');
    expect(storedBooks[0]?.readingProgress).toBe(80);
    expect(storedBooks[0]?.fileSize).toBe(18);
    expect(storedBooks[0]?.fileData).toBeTruthy();

    const storedAnns = await testDb.annotations.toArray();
    expect(storedAnns).toHaveLength(1);
    expect(storedAnns[0]?.bookId).toBe('local-id-1');
  });

  it('prevents permanently deleted books from resurrecting and keeps retry idempotent without duplicates', async () => {
    const tombstoneSnapshot = makeSnapshot({
      books: [],
      deletedBookIds: [{ id: 'book-1', contentHash: 'hash-same-book', deletedAt: 2_000 }],
    });
    const staleRemote = makeSnapshot({
      deviceId: 'device-B',
      exportedAt: 1_500,
      books: [
        {
          id: 'book-1',
          title: 'Buku Lama',
          author: 'Penulis',
          format: 'pdf',
          contentHash: 'hash-same-book',
          currentLocation: 1,
          readingProgress: 10,
          deletedAt: null,
          lastReadAt: 1_200,
          updatedAt: 1_200,
        },
      ],
    });

    const merged = mergeSyncSnapshots({
      local: tombstoneSnapshot,
      remote: staleRemote,
      lastSyncAt: 1_000,
    });
    expect(merged.mergedBooks).toHaveLength(0);

    // Retry twice should produce identical non-duplicated state
    const retry = mergeSyncSnapshots({
      local: { ...tombstoneSnapshot, deletedBookIds: merged.mergedDeletedBookIds },
      remote: staleRemote,
      lastSyncAt: 1_000,
    });
    expect(retry.mergedBooks).toHaveLength(0);
    expect(retry.mergedDeletedBookIds).toHaveLength(1);
  });

  it('re-verifies remote before committing conflict resolution and detects concurrent edits', async () => {
    const baseAnn: Annotation = {
      id: 'ann-c',
      bookId: 'book-1',
      format: 'pdf',
      color: 'amber',
      quote: 'Q',
      note: 'Resolved note',
      createdAt: 100,
      updatedAt: 2_000,
    };

    const resolvedSnapshot = makeSnapshot({ annotations: [baseAnn] });
    const newerRemoteWithConcurrentEdit = makeSnapshot({
      deviceId: 'device-C',
      exportedAt: 3_000,
      annotations: [{ ...baseAnn, note: 'Concurrent edit from Device C', updatedAt: 2_900 }],
    });

    const methods: string[] = [];
    const res = await commitDriveConflictResolution({
      config: { accessToken: 'tok', fileId: 'file-1', deviceId: 'dev-A', lastSyncAt: 1_000 },
      fileId: 'file-1',
      expectedRemoteExportedAt: 2_100,
      resolvedSnapshot,
      isOnline: true,
      fetchFn: async (_url, init) => {
        methods.push(init?.method || 'GET');
        return Response.json(newerRemoteWithConcurrentEdit);
      },
    });

    expect(methods).toEqual(['GET']);
    expect(res.uploaded).toBe(false);
    expect(res.concurrentConflicts).toHaveLength(1);
  });

  it('rolls back IndexedDB transaction atomically on failure without corrupting existing local data', async () => {
    await testDb.books.put(makeBook({ id: 'book-1', readingProgress: 20 }));
    await testDb.annotations.put({
      id: 'ann-existing',
      bookId: 'book-1',
      format: 'pdf',
      color: 'amber',
      quote: 'Original',
      createdAt: 100,
      updatedAt: 100,
    });

    const badMerge = mergeSyncSnapshots({
      local: makeSnapshot(),
      remote: makeSnapshot({
        annotations: [
          // Invalid primary key undefined forces Dexie DataError inside rw transaction
          {
            id: undefined as unknown as string,
            bookId: 'book-1',
            format: 'pdf',
            color: 'amber',
            quote: 'Broken',
            createdAt: 100,
            updatedAt: 200,
          },
        ],
      }),
      lastSyncAt: 100,
    });

    await expect(
      applyMergedSnapshotToLocalDb(badMerge, testDb, createMemoryStorage())
    ).rejects.toThrow();

    // Existing annotation must remain untouched after rollback
    const annsAfter = await testDb.annotations.toArray();
    expect(annsAfter).toHaveLength(1);
    expect(annsAfter[0]?.id).toBe('ann-existing');
  });

  it('converges two independent devices to identical state after sequential sync', async () => {
    let cloudFile: SyncSnapshot | null = null;
    const driveFetch = async (url: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method || 'GET';
      const u = String(url);
      if (method === 'GET' && u.includes('files?spaces=appDataFolder')) {
        return Response.json({ files: cloudFile ? [{ id: 'cloud-1' }] : [] });
      }
      if (method === 'GET') {
        return Response.json(cloudFile);
      }
      if (method === 'POST') {
        const bodyStr = String(init?.body || '');
        const jsonPart = bodyStr.split('\r\n\r\n')[2]?.split('\r\n--')[0] ?? '{}';
        cloudFile = JSON.parse(jsonPart) as SyncSnapshot;
        return Response.json({ id: 'cloud-1' });
      }
      cloudFile = JSON.parse(String(init?.body || '{}')) as SyncSnapshot;
      return Response.json({ id: 'cloud-1' });
    };

    const devASnap = makeSnapshot({
      deviceId: 'dev-A',
      annotations: [
        {
          id: 'ann-A',
          bookId: 'book-1',
          format: 'pdf',
          color: 'amber',
          quote: 'From A',
          createdAt: 100,
          updatedAt: 1_200,
        },
      ],
    });

    const devBSnap = makeSnapshot({
      deviceId: 'dev-B',
      annotations: [
        {
          id: 'ann-B',
          bookId: 'book-1',
          format: 'pdf',
          color: 'emerald',
          quote: 'From B',
          createdAt: 100,
          updatedAt: 1_300,
        },
      ],
    });

    // 1. Device A syncs first
    const resA1 = await syncWithGoogleDriveApi({
      config: { accessToken: 'tok', deviceId: 'dev-A', lastSyncAt: 0 },
      localSnapshot: devASnap,
      isOnline: true,
      fetchFn: driveFetch as unknown as typeof fetch,
    });
    expect(resA1.uploaded).toBe(true);

    // 2. Device B syncs -> gets ann-A + uploads combined
    const resB = await syncWithGoogleDriveApi({
      config: { accessToken: 'tok', deviceId: 'dev-B', lastSyncAt: 0 },
      localSnapshot: devBSnap,
      isOnline: true,
      fetchFn: driveFetch as unknown as typeof fetch,
    });
    expect(resB.mergeResult.mergedAnnotations.map((a) => a.id).sort()).toEqual(['ann-A', 'ann-B']);

    // 3. Device A syncs again -> converges to exact same annotations
    const resA2 = await syncWithGoogleDriveApi({
      config: { accessToken: 'tok', fileId: resA1.fileId, deviceId: 'dev-A', lastSyncAt: 1_200 },
      localSnapshot: { ...devASnap, annotations: resA1.mergeResult.mergedAnnotations },
      isOnline: true,
      fetchFn: driveFetch as unknown as typeof fetch,
    });
    expect(resA2.mergeResult.mergedAnnotations.map((a) => a.id).sort()).toEqual(['ann-A', 'ann-B']);
  });
});
