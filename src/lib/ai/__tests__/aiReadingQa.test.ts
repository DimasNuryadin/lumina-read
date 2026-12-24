import { describe, expect, it, vi } from 'vitest';
import type { StorageLike } from '@/lib/stats/readingTracker';
import { DEFAULT_AI_CONFIG } from '../aiAssistant';
import {
  askBookQuestionWithAi,
  summarizeBookScopeWithAi,
  type BookPassageChunk,
} from '../aiReadingQa';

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

const passages: BookPassageChunk[] = [
  {
    id: 'p1',
    locationLabel: 'Halaman 2',
    text: 'LuminaRead menyimpan seluruh buku dan catatan secara lokal di IndexedDB agar tetap dapat dibaca saat offline.',
    target: { format: 'pdf', page: 2 },
  },
  {
    id: 'p2',
    locationLabel: 'Bab 3: Backup',
    text: 'Arsip backup berbentuk file ZIP berversi dengan verifikasi integritas SHA-256.',
    target: { format: 'epub', target: 'epubcfi(/6/6)' },
  },
];

describe('L8b Grounded AI Q&A and Summarization with Citations', () => {
  it('answers grounded questions with clickable source citations', async () => {
    const storage = createMemoryStorage();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content:
                'LuminaRead menyimpan buku dan catatan secara lokal di IndexedDB [1].',
            },
          },
        ],
      }),
    });

    const res = await askBookQuestionWithAi({
      config: {
        ...DEFAULT_AI_CONFIG,
        enabled: true,
        provider: 'openai',
        apiKey: 'sk-test',
      },
      consentGranted: true,
      bookTitle: 'Panduan LuminaRead',
      question: 'Di mana LuminaRead menyimpan buku saat offline?',
      passages,
      isOnline: true,
      storage,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.hasSufficientEvidence).toBe(true);
    expect(res.citations).toHaveLength(1);
    expect(res.citations[0]?.locationLabel).toBe('Halaman 2');
    expect(res.citations[0]?.target).toEqual({ format: 'pdf', page: 2 });
  });

  it('explicitly states insufficient evidence when question has no match in book without calling fetch', async () => {
    const fetchSpy = vi.fn();

    const res = await askBookQuestionWithAi({
      config: {
        ...DEFAULT_AI_CONFIG,
        enabled: true,
        provider: 'openai',
        apiKey: 'sk-test',
      },
      consentGranted: true,
      bookTitle: 'Panduan LuminaRead',
      question: 'Siapa pemenang Piala Dunia tahun 2030?',
      passages,
      isOnline: true,
      fetchFn: fetchSpy as unknown as typeof fetch,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(res.hasSufficientEvidence).toBe(false);
    expect(res.citations).toEqual([]);
    expect(res.answer).toContain('belum cukup');
  });

  it('summarizes passages with citations when enabled and consented', async () => {
    const storage = createMemoryStorage();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: 'Ringkasan: penyimpanan lokal IndexedDB [1] dan backup ZIP SHA-256 [2].',
                },
              ],
            },
          },
        ],
      }),
    });

    const res = await summarizeBookScopeWithAi({
      config: {
        ...DEFAULT_AI_CONFIG,
        enabled: true,
        provider: 'gemini',
        apiKey: 'gemini-key',
      },
      consentGranted: true,
      bookTitle: 'Panduan LuminaRead',
      passages,
      isOnline: true,
      storage,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    expect(res.hasSufficientEvidence).toBe(true);
    expect(res.citations).toHaveLength(2);
    expect(res.citations[1]?.target).toEqual({ format: 'epub', target: 'epubcfi(/6/6)' });
  });
});
