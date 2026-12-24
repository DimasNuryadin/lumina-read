import type { BookSearchResult, TableOfContentsItem } from '@/types/book';
import { extractSearchSnippets, type SearchExecutionResult, type SearchProgress } from '@/lib/reader/search';

export interface TxtPage {
  pageNumber: number;
  paragraphs: string[];
  heading: string;
}

/**
 * Decodes a TXT Blob/Uint8Array supporting UTF-8 (with/without BOM) and UTF-16 LE/BE BOM.
 */
export function decodeTxtBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function splitLongParagraph(paragraph: string, maxChars: number): string[] {
  if (paragraph.length <= maxChars) return [paragraph];
  const chunks: string[] = [];
  let remaining = paragraph.trim();

  while (remaining.length > maxChars) {
    let cut = remaining.lastIndexOf('. ', maxChars);
    if (cut < maxChars * 0.4) {
      cut = remaining.lastIndexOf(' ', maxChars);
    }
    if (cut <= 0) {
      cut = maxChars;
    } else {
      cut += 1;
    }
    chunks.push(remaining.slice(0, cut).trim());
    remaining = remaining.slice(cut).trim();
  }
  if (remaining.length > 0) {
    chunks.push(remaining);
  }
  return chunks;
}

/**
 * Splits decoded Unicode text into readable paginated chunks while preserving
 * paragraph boundaries and splitting ultra-long paragraphs safely.
 */
export function paginateTxtContent(
  rawText: string,
  maxCharsPerPage: number = 2200
): TxtPage[] {
  const normalized = rawText.replace(/\r\n?/g, '\n').trim();
  if (!normalized) {
    return [{ pageNumber: 1, paragraphs: ['(Berkas teks kosong)'], heading: 'Bagian 1' }];
  }

  const rawParagraphs = normalized
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n+/g, ' ').trim())
    .filter(Boolean);

  const expandedParagraphs: string[] = [];
  for (const para of rawParagraphs) {
    expandedParagraphs.push(...splitLongParagraph(para, maxCharsPerPage));
  }

  const pages: TxtPage[] = [];
  let buffer: string[] = [];
  let bufferLen = 0;

  for (const para of expandedParagraphs) {
    if (buffer.length > 0 && bufferLen + para.length > maxCharsPerPage) {
      const firstLine = buffer[0] ?? '';
      pages.push({
        pageNumber: pages.length + 1,
        paragraphs: buffer,
        heading: firstLine.slice(0, 48) + (firstLine.length > 48 ? '…' : ''),
      });
      buffer = [];
      bufferLen = 0;
    }
    buffer.push(para);
    bufferLen += para.length;
  }

  if (buffer.length > 0) {
    const firstLine = buffer[0] ?? '';
    pages.push({
      pageNumber: pages.length + 1,
      paragraphs: buffer,
      heading: firstLine.slice(0, 48) + (firstLine.length > 48 ? '…' : ''),
    });
  }

  return pages;
}

export function buildTxtToc(pages: TxtPage[]): TableOfContentsItem[] {
  return pages.map((p) => ({
    id: `txt-page-${p.pageNumber}`,
    label: `Hal ${p.pageNumber}: ${p.heading}`,
    href: String(p.pageNumber),
  }));
}

/**
 * Searches paginated TXT content with AbortSignal cancellation.
 */
export async function searchTxtPages(
  pages: TxtPage[],
  query: string,
  options: {
    signal: AbortSignal;
    onProgress?: (progress: SearchProgress) => void;
  }
): Promise<SearchExecutionResult> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return { results: [], hasSelectableText: true, cancelled: false };
  }

  const results: BookSearchResult[] = [];
  for (let i = 0; i < pages.length; i++) {
    if (options.signal.aborted) {
      return { results, hasSelectableText: true, cancelled: true };
    }
    const page = pages[i];
    const joined = page.paragraphs.join('\n');
    const snippets = extractSearchSnippets(joined, cleanQuery, {
      contextChars: 48,
      maxMatches: 5,
    });
    for (let m = 0; m < snippets.length; m++) {
      const s = snippets[m];
      results.push({
        id: `txt-${page.pageNumber}-${m}`,
        format: 'txt',
        snippet: s.snippet,
        matchStart: s.matchStart,
        matchLength: s.matchLength,
        locationLabel: `Halaman ${page.pageNumber}`,
        target: { format: 'txt', page: page.pageNumber },
      });
    }
    options.onProgress?.({ scanned: i + 1, total: pages.length });
  }

  return { results, hasSelectableText: true, cancelled: false };
}
