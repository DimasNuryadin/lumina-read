import { describe, expect, it, vi } from 'vitest';
import {
  extractPrimaryWord,
  formatShareSnippet,
  lookupDictionaryWord,
  StudyNetworkPermissionError,
  StudyOfflineError,
  translateSelectedText,
} from '../studyActions';

describe('L3a Study Mode Selection Actions', () => {
  it('extracts primary word from quoted or punctuated selections', () => {
    expect(extractPrimaryWord('  “Serendipity,” she whispered. ')).toBe('Serendipity');
    expect(extractPrimaryWord('   ')).toBe('');
  });

  it('formats share snippets with optional book attribution', () => {
    const withMeta = formatShareSnippet({
      quote: 'Membaca adalah napas pikiran.',
      bookTitle: 'Lumina Demo',
      author: 'Penulis Uji',
      locationLabel: 'Halaman 12',
      includeAttribution: true,
    });
    expect(withMeta).toBe('“Membaca adalah napas pikiran.”\n— Lumina Demo · Penulis Uji · Halaman 12');

    const quoteOnly = formatShareSnippet({
      quote: 'Membaca adalah napas pikiran.',
      bookTitle: 'Lumina Demo',
      includeAttribution: false,
    });
    expect(quoteOnly).toBe('“Membaca adalah napas pikiran.”');
  });

  it('blocks dictionary and translation requests when permission is missing or offline', async () => {
    const fetchSpy = vi.fn();

    await expect(
      lookupDictionaryWord({
        word: 'knowledge',
        hasPermission: false,
        isOnline: true,
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).rejects.toBeInstanceOf(StudyNetworkPermissionError);

    await expect(
      translateSelectedText({
        text: 'Hello world',
        langPair: 'en|id',
        hasPermission: true,
        isOnline: false,
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).rejects.toBeInstanceOf(StudyOfflineError);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('parses dictionary and translation responses once explicit permission is granted', async () => {
    const mockDictFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          word: 'lumina',
          phonetic: '/ˈluː.mɪ.nə/',
          meanings: [
            {
              partOfSpeech: 'noun',
              definitions: [
                {
                  definition: 'Light or brightness.',
                  example: 'The lumina of the page.',
                },
              ],
            },
          ],
        },
      ],
    });

    const dictRes = await lookupDictionaryWord({
      word: 'lumina',
      hasPermission: true,
      isOnline: true,
      fetchFn: mockDictFetch as unknown as typeof fetch,
    });
    expect(dictRes.word).toBe('lumina');
    expect(dictRes.phonetic).toBe('/ˈluː.mɪ.nə/');
    expect(dictRes.definitions[0]?.partOfSpeech).toBe('noun');

    const mockTransFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        responseStatus: 200,
        responseData: { translatedText: 'Halo dunia' },
      }),
    });

    const transRes = await translateSelectedText({
      text: 'Hello world',
      langPair: 'en|id',
      hasPermission: true,
      isOnline: true,
      fetchFn: mockTransFetch as unknown as typeof fetch,
    });
    expect(transRes.translatedText).toBe('Halo dunia');
    expect(transRes.langPair).toBe('en|id');
  });
});
