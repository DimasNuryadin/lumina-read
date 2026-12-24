import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  extractSearchSnippets,
  searchEpubDocument,
  searchPdfDocument,
  type EpubSearchableBook,
  type PdfSearchableDoc,
} from '@/lib/reader/search';
import { useReaderStore } from '@/lib/store/useReaderStore';
import type { Book, TableOfContentsItem } from '@/types/book';

describe('P3 In-Book Search Engine', () => {
  it('extracts case-insensitive snippets with match offsets', () => {
    const text =
      'Awal paragraf. Kata LuminaRead muncul pertama, lalu LuminaRead muncul lagi di akhir.';
    const matches = extractSearchSnippets(text, 'luminaread', { contextChars: 12 });
    expect(matches).toHaveLength(2);
    for (const m of matches) {
      expect(
        m.snippet.slice(m.matchStart, m.matchStart + m.matchLength).toLowerCase()
      ).toBe('luminaread');
    }
    expect(extractSearchSnippets(text, '   ')).toEqual([]);
  });

  it('searches PDF pages incrementally, finds 3 locations, and handles empty/scanned PDFs', async () => {
    const pages: Record<number, string[]> = {
      1: ['Halaman satu membahas ', 'LuminaRead secara ringkas.'],
      2: ['Halaman dua tidak memuat kata tersebut.'],
      3: ['LuminaRead mendukung catatan lokal.'],
      4: ['Penutup tentang LuminaRead offline.'],
    };

    const pdfDoc: PdfSearchableDoc = {
      numPages: 4,
      getPage: async (n) => ({
        getTextContent: async () => ({
          items: (pages[n] || []).map((str) => ({ str })),
        }),
      }),
    };

    const controller = new AbortController();
    const progressEvents: number[] = [];
    const res = await searchPdfDocument(pdfDoc, 'LuminaRead', {
      signal: controller.signal,
      chunkSize: 2,
      onProgress: (p) => progressEvents.push(p.scanned),
    });

    expect(res.cancelled).toBe(false);
    expect(res.hasSelectableText).toBe(true);
    expect(res.results).toHaveLength(3);
    expect(res.results.map((r) => r.locationLabel)).toEqual([
      'Halaman 1',
      'Halaman 3',
      'Halaman 4',
    ]);
    expect(res.results[1].target).toEqual({ format: 'pdf', page: 3 });
    expect(progressEvents).toEqual([1, 2, 3, 4]);

    // Empty result
    const emptyRes = await searchPdfDocument(pdfDoc, 'TidakAdaSamaSekali', {
      signal: new AbortController().signal,
    });
    expect(emptyRes.results).toEqual([]);
    expect(emptyRes.hasSelectableText).toBe(true);

    // Scanned PDF (no text items)
    const scannedDoc: PdfSearchableDoc = {
      numPages: 2,
      getPage: async () => ({
        getTextContent: async () => ({ items: [] }),
      }),
    };
    const scannedRes = await searchPdfDocument(scannedDoc, 'LuminaRead', {
      signal: new AbortController().signal,
    });
    expect(scannedRes.results).toEqual([]);
    expect(scannedRes.hasSelectableText).toBe(false);
  });

  it('cancels stale PDF search immediately when AbortSignal fires', async () => {
    const controller = new AbortController();
    const pdfDoc: PdfSearchableDoc = {
      numPages: 5,
      getPage: async (n) => {
        if (n === 2) controller.abort();
        return {
          getTextContent: async () => ({ items: [{ str: 'LuminaRead' }] }),
        };
      },
    };

    const res = await searchPdfDocument(pdfDoc, 'LuminaRead', {
      signal: controller.signal,
    });
    expect(res.cancelled).toBe(true);
  });

  it('searches EPUB spine sections with TOC labels and unloads sections', async () => {
    const unloadSpy = vi.fn();
    const toc: TableOfContentsItem[] = [
      { id: '1', label: 'Bab 1: Pengantar', href: 'ch1.xhtml' },
      { id: '2', label: 'Bab 2: Inti', href: 'ch2.xhtml' },
    ];
    const epubBook: EpubSearchableBook = {
      spine: {
        spineItems: [
          {
            href: 'ch1.xhtml',
            load: async () => {},
            unload: unloadSpy,
            find: () => [
              { cfi: 'epubcfi(/6/2!/4/2:0)', excerpt: 'Pertama LuminaRead di bab 1' },
              { cfi: 'epubcfi(/6/2!/4/8:0)', excerpt: 'Kedua LuminaRead di bab 1' },
            ],
          },
          {
            href: 'ch2.xhtml',
            load: async () => {},
            unload: unloadSpy,
            find: () => [
              { cfi: 'epubcfi(/6/4!/4/4:0)', excerpt: 'Ketiga LuminaRead di bab 2' },
            ],
          },
        ],
      },
    };

    const res = await searchEpubDocument(epubBook, toc, 'LuminaRead', {
      signal: new AbortController().signal,
    });

    expect(res.cancelled).toBe(false);
    expect(res.results).toHaveLength(3);
    expect(res.results[0].locationLabel).toBe('Bab 1: Pengantar');
    expect(res.results[2].locationLabel).toBe('Bab 2: Inti');
    expect(unloadSpy).toHaveBeenCalledTimes(2);
  });
});

describe('P3 Pre-Search Return Position in Store', () => {
  beforeEach(() => {
    useReaderStore.getState().setActiveBook(null);
  });

  it('saves initial location before first search jump and restores it on return', () => {
    const store = useReaderStore.getState();
    const epubBook: Book = {
      id: 'epub-p3',
      title: 'EPUB P3',
      author: 'Tester',
      format: 'epub',
      fileData: new Blob(['test']),
      fileSize: 4,
      totalLocations: 2,
      currentLocation: 'epubcfi(/6/2!/4/2:0)',
      readingProgress: 10,
      createdAt: 1,
      lastReadAt: 1,
    };

    store.setActiveBook(epubBook);
    store.savePreSearchLocationIfEmpty();
    expect(useReaderStore.getState().preSearchLocation).toEqual({
      format: 'epub',
      target: 'epubcfi(/6/2!/4/2:0)',
    });

    // Jumping to a second result does not overwrite preSearchLocation
    store.setCurrentCfi('epubcfi(/6/4!/4/8:0)');
    store.savePreSearchLocationIfEmpty();
    expect(useReaderStore.getState().preSearchLocation).toEqual({
      format: 'epub',
      target: 'epubcfi(/6/2!/4/2:0)',
    });

    // Return to pre-search location issues a unified P1 navigationRequest and clears preSearchLocation
    store.returnToPreSearchLocation();
    expect(useReaderStore.getState().navigationRequest?.target).toEqual({
      format: 'epub',
      target: 'epubcfi(/6/2!/4/2:0)',
    });
    expect(useReaderStore.getState().preSearchLocation).toBeNull();
  });
});
