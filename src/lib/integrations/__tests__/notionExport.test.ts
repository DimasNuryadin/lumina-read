import { describe, expect, it, vi } from 'vitest';
import type { Annotation, Book } from '@/types/book';
import type { StorageLike } from '@/lib/stats/readingTracker';
import {
  buildNotionExportPreview,
  disconnectNotionAccess,
  exportNotesToNotion,
  loadNotionConfig,
  saveNotionConfig,
} from '../notionExport';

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

const sampleBook: Book = {
  id: 'b1',
  title: 'Buku Notion Uji',
  author: 'Penulis',
  format: 'epub',
  fileData: new Blob(['dummy']),
  fileSize: 5,
  totalLocations: 10,
  currentLocation: 'epubcfi(/6/2)',
  readingProgress: 50,
  createdAt: 1000,
  lastReadAt: 2000,
};

const sampleAnn: Annotation = {
  id: 'ann-1',
  bookId: 'b1',
  format: 'epub',
  color: 'amber',
  quote: 'Catatan penting untuk Notion.',
  note: 'Ringkas bab 1',
  chapterLabel: 'Bab 1',
  cfiRange: 'epubcfi(/6/2)',
  createdAt: 1000,
  updatedAt: 1000,
};

describe('L7a Notion Export Preview, Deduplication, Cancel & Disconnect', () => {
  it('exports new notes, skips unchanged repeats without silent duplicates, and detects updates', async () => {
    const storage = createMemoryStorage();
    const config = {
      token: 'secret_test_token',
      targetId: 'page-123',
      targetType: 'page' as const,
    };
    saveNotionConfig(config, storage);

    const preview1 = buildNotionExportPreview({
      books: [sampleBook],
      annotations: [sampleAnn],
      storage,
    });
    expect(preview1.newCount).toBe(1);
    expect(preview1.skippedDuplicateCount).toBe(0);

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'notion-page-999' }),
    });

    const res1 = await exportNotesToNotion({
      config,
      preview: preview1,
      storage,
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    expect(res1.exportedCount).toBe(1);
    expect(res1.notionPageIds).toEqual(['notion-page-999']);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Repeat export with unchanged annotation -> skipped, fetch NOT called again
    const preview2 = buildNotionExportPreview({
      books: [sampleBook],
      annotations: [sampleAnn],
      storage,
    });
    expect(preview2.newCount).toBe(0);
    expect(preview2.skippedDuplicateCount).toBe(1);
    expect(preview2.items[0]?.status).toBe('already-exported');

    const res2 = await exportNotesToNotion({
      config,
      preview: preview2,
      storage,
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    expect(res2.exportedCount).toBe(0);
    expect(res2.skippedDuplicateCount).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Editing note marks it 'updated' instead of silent duplicate
    const editedAnn: Annotation = { ...sampleAnn, note: 'Ringkas bab 1 (revisi)' };
    const preview3 = buildNotionExportPreview({
      books: [sampleBook],
      annotations: [editedAnn],
      storage,
    });
    expect(preview3.updatedCount).toBe(1);
  });

  it('supports cancellation via AbortSignal and disconnects without affecting local notes', async () => {
    const storage = createMemoryStorage();
    const config = {
      token: 'secret_abc',
      targetId: 'db-456',
      targetType: 'database' as const,
    };
    saveNotionConfig(config, storage);

    const preview = buildNotionExportPreview({
      books: [sampleBook],
      annotations: [sampleAnn],
      storage,
    });

    const controller = new AbortController();
    controller.abort();
    const fetchSpy = vi.fn();

    const cancelled = await exportNotesToNotion({
      config,
      preview,
      signal: controller.signal,
      storage,
      fetchFn: fetchSpy as unknown as typeof fetch,
    });
    expect(cancelled.cancelled).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Disconnect removes saved credentials, leaving local books & annotations untouched
    disconnectNotionAccess(storage);
    expect(loadNotionConfig(storage)).toBeNull();
    expect(sampleAnn.quote).toBe('Catatan penting untuk Notion.');
  });
});
