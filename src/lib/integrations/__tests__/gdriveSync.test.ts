import { describe, expect, it, vi } from 'vitest';
import type { Annotation } from '@/types/book';
import type { StorageLike } from '@/lib/stats/readingTracker';
import {
  disconnectDriveSync,
  loadDriveConfig,
  mergeSyncSnapshots,
  resolveAnnotationConflict,
  saveDriveConfig,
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

describe('L7b Google Drive Sync & Two-Device Conflict Resolution', () => {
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

    const local: SyncSnapshot = {
      schemaVersion: 1,
      deviceId: 'device-A',
      exportedAt: 2_000,
      books: [
        {
          id: 'book-1',
          title: 'Buku Uji',
          author: 'Penulis',
          format: 'epub',
          currentLocation: 'epubcfi(/6/2)',
          readingProgress: 20,
          deletedAt: null,
          lastReadAt: 1_500,
          updatedAt: 1_500,
        },
      ],
      bookmarks: [],
      annotations: [{ ...baseAnn, note: 'Edit dari Perangkat A', updatedAt: 1_600 }],
      collections: [],
      flashcards: [],
    };

    const remote: SyncSnapshot = {
      ...local,
      deviceId: 'device-B',
      exportedAt: 2_100,
      annotations: [{ ...baseAnn, note: 'Edit dari Perangkat B', updatedAt: 1_700 }],
    };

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

  it('flags delete vs active-edit conflict on a book so neither device loses data silently', () => {
    const lastSyncAt = 1_000;
    const local: SyncSnapshot = {
      schemaVersion: 1,
      deviceId: 'device-A',
      exportedAt: 2_000,
      books: [
        {
          id: 'book-del',
          title: 'Buku Konflik Hapus',
          author: 'Penulis',
          format: 'pdf',
          currentLocation: 5,
          readingProgress: 50,
          deletedAt: 1_800, // Deleted on Device A
          lastReadAt: 1_500,
          updatedAt: 1_800,
        },
      ],
      bookmarks: [],
      annotations: [],
      collections: [],
      flashcards: [],
    };

    const remote: SyncSnapshot = {
      ...local,
      deviceId: 'device-B',
      exportedAt: 2_100,
      books: [
        {
          ...local.books[0]!,
          deletedAt: null, // Still active & read on Device B after lastSyncAt
          lastReadAt: 1_900,
          updatedAt: 1_900,
        },
      ],
    };

    const merged = mergeSyncSnapshots({ local, remote, lastSyncAt });
    expect(merged.conflicts).toHaveLength(1);
    expect(merged.conflicts[0]?.kind).toBe('book-delete');
    // Active non-deleted copy is preserved until user resolves
    expect(merged.mergedBooks[0]?.deletedAt).toBeNull();
  });

  it('handles offline retry error, mock Drive API sync, and safe disconnect', async () => {
    const storage = createMemoryStorage();
    const config = {
      accessToken: 'ya29.test',
      deviceId: 'dev-1',
      lastSyncAt: 0,
    };
    saveDriveConfig(config, storage);

    const emptySnapshot: SyncSnapshot = {
      schemaVersion: 1,
      deviceId: 'dev-1',
      exportedAt: 1000,
      books: [],
      bookmarks: [],
      annotations: [],
      collections: [],
      flashcards: [],
    };

    await expect(
      syncWithGoogleDriveApi({
        config,
        localSnapshot: emptySnapshot,
        isOnline: false,
      })
    ).rejects.toThrow('offline');

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ files: [] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'drive-file-123' }),
      });

    const synced = await syncWithGoogleDriveApi({
      config,
      localSnapshot: emptySnapshot,
      isOnline: true,
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    expect(synced.fileId).toBe('drive-file-123');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    disconnectDriveSync(storage);
    expect(loadDriveConfig(storage)).toBeNull();
  });
});
