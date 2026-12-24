import type { BookSearchResult, TableOfContentsItem } from '@/types/book';

export interface SearchSnippetMatch {
  snippet: string;
  matchStart: number;
  matchLength: number;
}

export interface SearchProgress {
  scanned: number;
  total: number;
}

export interface SearchExecutionResult {
  results: BookSearchResult[];
  hasSelectableText: boolean;
  cancelled: boolean;
}

export type BookSearchRunner = (
  query: string,
  options: {
    signal: AbortSignal;
    onProgress?: (progress: SearchProgress) => void;
    onPartialResults?: (results: BookSearchResult[]) => void;
  }
) => Promise<SearchExecutionResult>;

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Extracts case-insensitive keyword matches with surrounding context snippets.
 */
export function extractSearchSnippets(
  rawText: string,
  query: string,
  options?: { contextChars?: number; maxMatches?: number }
): SearchSnippetMatch[] {
  const cleanQuery = query.trim();
  if (!cleanQuery || !rawText) return [];

  const normalizedText = rawText.replace(/\s+/g, ' ').trim();
  if (!normalizedText) return [];

  const lowerText = normalizedText.toLowerCase();
  const lowerQuery = cleanQuery.toLowerCase();
  const contextChars = options?.contextChars ?? 48;
  const maxMatches = options?.maxMatches ?? 50;

  const matches: SearchSnippetMatch[] = [];
  let cursor = 0;

  while (cursor < lowerText.length && matches.length < maxMatches) {
    const idx = lowerText.indexOf(lowerQuery, cursor);
    if (idx === -1) break;

    const rawStart = Math.max(0, idx - contextChars);
    const rawEnd = Math.min(normalizedText.length, idx + cleanQuery.length + contextChars);

    const prefix = rawStart > 0 ? '…' : '';
    const suffix = rawEnd < normalizedText.length ? '…' : '';
    const slice = normalizedText.slice(rawStart, rawEnd);

    matches.push({
      snippet: `${prefix}${slice}${suffix}`,
      matchStart: prefix.length + (idx - rawStart),
      matchLength: cleanQuery.length,
    });

    cursor = idx + Math.max(1, cleanQuery.length);
  }

  return matches;
}

export interface PdfSearchableDoc {
  numPages: number;
  getPage: (pageNumber: number) => Promise<{
    getTextContent: () => Promise<{ items: Array<{ str?: string }> }>;
  }>;
}

/**
 * Searches a loaded PDF document incrementally (page by page), reusing P2 text extraction.
 * Supports cancellation via AbortSignal and detects scanned PDFs with no text layer.
 */
export async function searchPdfDocument(
  pdfDoc: PdfSearchableDoc,
  query: string,
  options: {
    signal: AbortSignal;
    onProgress?: (progress: SearchProgress) => void;
    onPartialResults?: (results: BookSearchResult[]) => void;
    chunkSize?: number;
  }
): Promise<SearchExecutionResult> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return { results: [], hasSelectableText: true, cancelled: false };
  }

  const total = pdfDoc.numPages || 0;
  const results: BookSearchResult[] = [];
  let anyPageHasText = false;
  const chunkSize = options.chunkSize ?? 3;

  for (let pageNum = 1; pageNum <= total; pageNum++) {
    if (options.signal.aborted) {
      return { results, hasSelectableText: anyPageHasText || pageNum === 1, cancelled: true };
    }

    const page = await pdfDoc.getPage(pageNum);
    if (options.signal.aborted) {
      return { results, hasSelectableText: anyPageHasText, cancelled: true };
    }

    const textContent = await page.getTextContent();
    const pageText = Array.isArray(textContent?.items)
      ? textContent.items
          .map((item) => (typeof item?.str === 'string' ? item.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
      : '';

    if (pageText.length > 0) {
      anyPageHasText = true;
      const matches = extractSearchSnippets(pageText, cleanQuery);
      for (let i = 0; i < matches.length; i++) {
        const m = matches[i];
        results.push({
          id: `pdf-${pageNum}-${i}-${m.matchStart}`,
          format: 'pdf',
          snippet: m.snippet,
          matchStart: m.matchStart,
          matchLength: m.matchLength,
          locationLabel: `Halaman ${pageNum}`,
          target: { format: 'pdf', page: pageNum },
        });
      }
      if (matches.length > 0) {
        options.onPartialResults?.([...results]);
      }
    }

    options.onProgress?.({ scanned: pageNum, total });

    if (pageNum % chunkSize === 0 && pageNum < total) {
      await yieldToMain();
    }
  }

  return {
    results,
    hasSelectableText: anyPageHasText,
    cancelled: false,
  };
}

export interface EpubSpineSection {
  href: string;
  load: (request?: unknown) => Promise<unknown>;
  unload?: () => void;
  find?: (query: string) => Array<{ cfi: string; excerpt?: string }>;
  document?: Document;
}

export interface EpubSearchableBook {
  load?: unknown;
  spine?: {
    spineItems?: EpubSpineSection[];
  };
}

function findChapterLabel(toc: TableOfContentsItem[], href?: string): string | null {
  if (!href) return null;
  const cleanHref = href.split('#')[0];
  for (const item of toc) {
    const base = item.href.split('#')[0];
    if (item.href === href || base === cleanHref || cleanHref.endsWith(base)) {
      return item.label;
    }
    if (item.subitems?.length) {
      const nested = findChapterLabel(item.subitems, href);
      if (nested) return nested;
    }
  }
  return null;
}

/**
 * Searches a loaded EPUB book incrementally across spine sections.
 * Supports cancellation via AbortSignal and unloads sections after scanning.
 */
export async function searchEpubDocument(
  epubBook: EpubSearchableBook,
  toc: TableOfContentsItem[],
  query: string,
  options: {
    signal: AbortSignal;
    onProgress?: (progress: SearchProgress) => void;
    onPartialResults?: (results: BookSearchResult[]) => void;
  }
): Promise<SearchExecutionResult> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return { results: [], hasSelectableText: true, cancelled: false };
  }

  const spineItems = epubBook.spine?.spineItems ?? [];
  const total = spineItems.length;
  const results: BookSearchResult[] = [];

  for (let idx = 0; idx < total; idx++) {
    if (options.signal.aborted) {
      return { results, hasSelectableText: true, cancelled: true };
    }

    const section = spineItems[idx];
    const chapterLabel = findChapterLabel(toc, section.href) || `Bagian ${idx + 1}`;

    try {
      const loader = typeof epubBook.load === 'function' ? epubBook.load.bind(epubBook) : undefined;
      await section.load(loader);
      if (options.signal.aborted) {
        section.unload?.();
        return { results, hasSelectableText: true, cancelled: true };
      }

      if (typeof section.find === 'function') {
        const found = section.find(cleanQuery) || [];
        for (let i = 0; i < found.length; i++) {
          const item = found[i];
          const excerpt = (item.excerpt || '').replace(/\s+/g, ' ').trim();
          const snippets = extractSearchSnippets(excerpt, cleanQuery, {
            contextChars: 48,
            maxMatches: 1,
          });
          const snippetInfo = snippets[0] ?? {
            snippet: excerpt || cleanQuery,
            matchStart: 0,
            matchLength: Math.min(cleanQuery.length, (excerpt || cleanQuery).length),
          };

          results.push({
            id: `epub-${idx}-${i}-${item.cfi}`,
            format: 'epub',
            snippet: snippetInfo.snippet,
            matchStart: snippetInfo.matchStart,
            matchLength: snippetInfo.matchLength,
            locationLabel: chapterLabel,
            target: { format: 'epub', target: item.cfi },
          });
        }
        if (found.length > 0) {
          options.onPartialResults?.([...results]);
        }
      }
    } catch (err) {
      console.debug(`EPUB search skipped section ${section.href}:`, err);
    } finally {
      try {
        section.unload?.();
      } catch {
        // ignore unload errors
      }
    }

    options.onProgress?.({ scanned: idx + 1, total });
    if (idx + 1 < total) {
      await yieldToMain();
    }
  }

  return {
    results,
    hasSelectableText: true,
    cancelled: false,
  };
}
