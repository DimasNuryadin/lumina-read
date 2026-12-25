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

  it.each([47, 48, 50, 101])(
    'exports %i annotations in complete quote+paragraph pairs across batches without partial slicing',
    async (count) => {
      const storage = createMemoryStorage();
      const config = {
        token: 'secret_batch',
        targetId: 'page-batch',
        targetType: 'page' as const,
      };
      const anns: Annotation[] = Array.from({ length: count }, (_, i) => ({
        ...sampleAnn,
        id: `ann-b-${i}`,
        quote: `Kutipan ${i}`,
        note: `Catatan ${i}`,
        pageNumber: i + 1,
      }));

      const requests: Array<{ method: string; childrenCount: number; quotes: number; notes: number }> = [];
      const res = await exportNotesToNotion({
        config,
        preview: buildNotionExportPreview({
          books: [sampleBook],
          annotations: anns,
          targetId: config.targetId,
          targetType: config.targetType,
          storage,
        }),
        storage,
        fetchFn: async (_url, init) => {
          const parsed = JSON.parse(String(init?.body || '{}')) as {
            children: Array<{ type: string }>;
          };
          requests.push({
            method: init?.method || 'POST',
            childrenCount: parsed.children.length,
            quotes: parsed.children.filter((b) => b.type === 'quote').length,
            notes: parsed.children.filter((b) => b.type === 'paragraph').length,
          });
          return Response.json({ id: 'notion-page-batch' });
        },
      });

      expect(res.exportedCount).toBe(count);
      expect(res.notionPageIds).toEqual(['notion-page-batch']);
      // Every single request must have equal quotes and notes and <= 94 blocks
      for (const req of requests) {
        expect(req.quotes).toBe(req.notes);
        expect(req.childrenCount).toBeLessThanOrEqual(94);
      }
      expect(requests[0]?.method).toBe('POST');
      for (const follow of requests.slice(1)) {
        expect(follow.method).toBe('PATCH');
      }
      const totalSentNotes = requests.reduce((sum, r) => sum + r.notes, 0);
      expect(totalSentNotes).toBe(count);

      // All items are now marked exported in preview
      const after = buildNotionExportPreview({
        books: [sampleBook],
        annotations: anns,
        targetId: config.targetId,
        targetType: config.targetType,
        storage,
      });
      expect(after.newCount).toBe(0);
      expect(after.skippedDuplicateCount).toBe(count);
    }
  );

  it('logs only succeeded batches on mid-export failure so retry resumes cleanly without duplicates', async () => {
    const storage = createMemoryStorage();
    const config = {
      token: 'secret_retry',
      targetId: 'page-retry',
      targetType: 'page' as const,
    };
    const anns: Annotation[] = Array.from({ length: 50 }, (_, i) => ({
      ...sampleAnn,
      id: `ann-r-${i}`,
      quote: `Kutipan ${i}`,
      note: `Catatan ${i}`,
    }));

    let callIdx = 0;
    await expect(
      exportNotesToNotion({
        config,
        preview: buildNotionExportPreview({
          books: [sampleBook],
          annotations: anns,
          targetId: config.targetId,
          targetType: config.targetType,
          storage,
        }),
        storage,
        fetchFn: async () => {
          callIdx += 1;
          if (callIdx === 1) {
            return Response.json({ id: 'notion-page-partial' });
          }
          return new Response('Rate limited', { status: 429 });
        },
      })
    ).rejects.toThrow('HTTP 429');

    // First 47 should be marked exported; remaining 3 must stay 'new'
    const midPreview = buildNotionExportPreview({
      books: [sampleBook],
      annotations: anns,
      targetId: config.targetId,
      targetType: config.targetType,
      storage,
    });
    expect(midPreview.skippedDuplicateCount).toBe(47);
    expect(midPreview.newCount).toBe(3);

    // Retry sends only the remaining 3 annotations
    const retryBlocks: number[] = [];
    const retryRes = await exportNotesToNotion({
      config,
      preview: midPreview,
      storage,
      fetchFn: async (_url, init) => {
        const parsed = JSON.parse(String(init?.body || '{}')) as { children: unknown[] };
        retryBlocks.push(parsed.children.length);
        return Response.json({ id: 'notion-page-retry-rest' });
      },
    });
    expect(retryRes.exportedCount).toBe(3);
    expect(retryBlocks).toEqual([6]);
  });

  it('truncates long quotes/notes safely and isolates export tracking across different target destinations', async () => {
    const storage = createMemoryStorage();
    const longQuote = 'Q'.repeat(2500);
    const longNote = 'N'.repeat(2500);
    const longAnn: Annotation = { ...sampleAnn, id: 'ann-long', quote: longQuote, note: longNote };

    const sentTexts: number[] = [];
    await exportNotesToNotion({
      config: { token: 'tok', targetId: 'page-A', targetType: 'page' },
      preview: buildNotionExportPreview({
        books: [sampleBook],
        annotations: [longAnn],
        targetId: 'page-A',
        targetType: 'page',
        storage,
      }),
      storage,
      fetchFn: async (_url, init) => {
        const body = JSON.parse(String(init?.body || '{}')) as {
          children: Array<{
            quote?: { rich_text: Array<{ text: { content: string } }> };
            paragraph?: { rich_text: Array<{ text: { content: string } }> };
          }>;
        };
        sentTexts.push(body.children[0]!.quote!.rich_text[0]!.text.content.length);
        sentTexts.push(body.children[1]!.paragraph!.rich_text[0]!.text.content.length);
        return Response.json({ id: 'notion-page-A' });
      },
    });

    expect(sentTexts[0]).toBeLessThanOrEqual(1900);
    expect(sentTexts[1]).toBeLessThanOrEqual(1900);

    // Same target -> skipped
    const sameTargetPreview = buildNotionExportPreview({
      books: [sampleBook],
      annotations: [longAnn],
      targetId: 'page-A',
      targetType: 'page',
      storage,
    });
    expect(sameTargetPreview.skippedDuplicateCount).toBe(1);

    // Different target -> treated as new!
    const diffTargetPreview = buildNotionExportPreview({
      books: [sampleBook],
      annotations: [longAnn],
      targetId: 'db-B',
      targetType: 'database',
      storage,
    });
    expect(diffTargetPreview.newCount).toBe(1);
    expect(diffTargetPreview.skippedDuplicateCount).toBe(0);
  });
});
