import type { Book, BookSearchResult } from '@/types/book';
import {
  searchEpubDocument,
  searchPdfDocument,
  type EpubSearchableBook,
  type PdfSearchableDoc,
} from '@/lib/reader/search';

/**
 * Searches inside an active book's binary file (PDF or EPUB) on demand.
 * Reuses P3 searchPdfDocument / searchEpubDocument helpers.
 */
export async function searchActiveBookFile(
  book: Book,
  query: string,
  signal?: AbortSignal
): Promise<BookSearchResult[]> {
  const effectiveSignal = signal ?? new AbortController().signal;
  if (effectiveSignal.aborted || !query.trim()) return [];

  if (book.format === 'pdf') {
    const pdfjs = await import('pdfjs-dist');
    if (typeof window !== 'undefined' && !pdfjs.GlobalWorkerOptions.workerSrc) {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        'pdfjs-dist/build/pdf.worker.min.mjs',
        import.meta.url
      ).toString();
    }
    const bytes = new Uint8Array(await book.fileData.arrayBuffer());
    const loadingTask = pdfjs.getDocument({ data: bytes });
    const pdfDoc = await loadingTask.promise;
    try {
      const outcome = await searchPdfDocument(
        pdfDoc as unknown as PdfSearchableDoc,
        query,
        { signal: effectiveSignal }
      );
      return outcome.results;
    } finally {
      await loadingTask.destroy?.();
    }
  }

  if (book.format === 'epub') {
    const ePubMod = await import('epubjs');
    const ePub = ePubMod.default;
    const buffer = await book.fileData.arrayBuffer();
    const epubBook = ePub(buffer);
    await epubBook.ready;
    try {
      const outcome = await searchEpubDocument(
        epubBook as unknown as EpubSearchableBook,
        [],
        query,
        { signal: effectiveSignal }
      );
      return outcome.results;
    } finally {
      epubBook.destroy?.();
    }
  }

  return [];
}
