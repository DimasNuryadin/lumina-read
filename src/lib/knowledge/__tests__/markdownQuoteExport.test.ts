import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { Annotation, Book, Bookmark } from '@/types/book';
import {
  buildObsidianMarkdownForBook,
  exportObsidianVaultZip,
  sanitizeMarkdownFilename,
} from '../markdownExport';
import { buildQuoteCardSvg } from '../quoteCard';

const makeBook = (id: string, title: string, deletedAt?: number): Book => ({
  id,
  title,
  author: 'Penulis Uji',
  format: 'epub',
  fileData: new Blob(['dummy']),
  fileSize: 5,
  totalLocations: 20,
  currentLocation: 'epubcfi(/6/2)',
  readingProgress: 50,
  deletedAt: deletedAt ?? null,
  createdAt: 1000,
  lastReadAt: 2000,
});

describe('L5b Obsidian Markdown Export & Quote Cards', () => {
  it('exports Obsidian-compatible Markdown where each quote and note appears once with source', () => {
    const book = makeBook('b1', 'Catatan Pengetahuan');
    const annotations: Annotation[] = [
      {
        id: 'a1',
        bookId: 'b1',
        format: 'epub',
        color: 'amber',
        quote: 'Ilmu berkembang lewat catatan yang terhubung.',
        note: 'Hubungkan dengan bab 2',
        chapterLabel: 'Bab 1: Pengantar',
        cfiRange: 'epubcfi(/6/4)',
        createdAt: 1000,
        updatedAt: 1000,
      },
      // Duplicate content with different id must be deduplicated
      {
        id: 'a1-dup',
        bookId: 'b1',
        format: 'epub',
        color: 'amber',
        quote: 'Ilmu berkembang lewat catatan yang terhubung.',
        note: 'Hubungkan dengan bab 2',
        chapterLabel: 'Bab 1: Pengantar',
        cfiRange: 'epubcfi(/6/4)',
        createdAt: 1005,
        updatedAt: 1005,
      },
    ];
    const bookmarks: Bookmark[] = [
      {
        id: 'bm1',
        bookId: 'b1',
        location: 'epubcfi(/6/6)',
        title: 'Bab 2',
        createdAt: 2000,
      },
    ];

    const md = buildObsidianMarkdownForBook(book, annotations, bookmarks, 1700000000000);
    expect(md).toContain('---\ntitle: "Catatan Pengetahuan"');
    expect(md).toContain('- lumina-read');
    expect(md).toContain('### Bab 1: Pengantar (amber)');
    expect(md).toContain('> — *Catatan Pengetahuan*, Bab 1: Pengantar');

    const quoteOccurrences = md.match(/Ilmu berkembang lewat catatan yang terhubung\./g) ?? [];
    expect(quoteOccurrences).toHaveLength(1);

    const noteOccurrences = md.match(/Hubungkan dengan bab 2/g) ?? [];
    expect(noteOccurrences).toHaveLength(1);
  });

  it('exports active books only into an Obsidian ZIP vault', async () => {
    const active = makeBook('b1', 'Buku Aktif');
    const trashed = makeBook('b2', 'Buku Sampah', Date.now());
    const result = await exportObsidianVaultZip([active, trashed], [], []);

    expect(result.fileCount).toBe(1);
    const zip = await JSZip.loadAsync(result.blob);
    expect(Object.keys(zip.files)).toEqual([`${sanitizeMarkdownFilename('Buku Aktif')}.md`]);
  });

  it('renders self-contained editorial quote card SVG with escaped text and attribution', () => {
    const svg = buildQuoteCardSvg({
      quote: 'Membaca & berpikir <jernih>.',
      note: 'Catatan pribadi',
      bookTitle: 'Lumina Demo',
      author: 'Dimas',
      sourceLabel: 'Halaman 3',
      theme: 'dark',
    });

    expect(svg).toContain('<svg');
    expect(svg).toContain('LUMINAREAD QUOTE');
    expect(svg).toContain('Membaca &amp; berpikir &lt;jernih&gt;.');
    expect(svg).toContain('Lumina Demo · Dimas · Halaman 3');
  });
});
