import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  addBookmark,
  db,
  getBookById,
  getBookmarksByBookId,
  saveBook,
  updateBookProgress,
} from '@/lib/db';
import {
  exportBackupArchive,
  inspectBackupArchive,
  restoreBackupArchive,
} from '@/lib/backup/archive';
import { bookmarkToNavigationTarget } from '@/lib/reader/navigation';
import { parseBookFile } from '../bookParser';
import {
  decodeTxtBytes,
  paginateTxtContent,
  searchTxtPages,
} from '../txtParser';

describe('L6a TXT Unicode, Long Paragraphs, Search, Position, Bookmark & Backup', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('decodes UTF-8 Unicode and UTF-16 LE BOM text cleanly', () => {
    const utf8Text = 'Halo Dunia 🌍 — 日本語 — العربية — Café';
    const utf8Bytes = new TextEncoder().encode(utf8Text);
    expect(decodeTxtBytes(utf8Bytes)).toBe(utf8Text);

    // UTF-16 LE BOM + "Hi"
    const utf16Le = new Uint8Array([0xff, 0xfe, 0x48, 0x00, 0x69, 0x00]);
    expect(decodeTxtBytes(utf16Le)).toBe('Hi');
  });

  it('splits ultra-long paragraphs into paginated chunks and supports incremental search', async () => {
    const longSentence = 'Ini adalah kalimat panjang untuk menguji pemecahan paragraf otomatis. ';
    const megaParagraph = longSentence.repeat(80); // ~5,600 chars
    const text = `${megaParagraph}\n\nParagraf kedua berisi kata kunci lumina-unik untuk pencarian.`;

    const pages = paginateTxtContent(text, 1500);
    expect(pages.length).toBeGreaterThanOrEqual(4);

    const searchOutcome = await searchTxtPages(pages, 'lumina-unik', {
      signal: new AbortController().signal,
    });
    expect(searchOutcome.results).toHaveLength(1);
    expect(searchOutcome.results[0]?.target).toEqual({
      format: 'txt',
      page: pages.length,
    });
  });

  it('imports TXT file, saves reading position & bookmark, reopens, and restores from backup ZIP', async () => {
    const content = 'Bab 1\n\nParagraf pembuka 📖.\n\n'.padEnd(2600, 'Kata uji. ');
    const file = new File([content], 'catatan-unicode.txt', { type: 'text/plain' });

    const parsedBook = await parseBookFile(file);
    expect(parsedBook.format).toBe('txt');
    expect(parsedBook.totalLocations).toBeGreaterThanOrEqual(2);

    await saveBook(parsedBook);
    await updateBookProgress(parsedBook.id, 100, 2);
    await addBookmark({
      id: 'bm-txt-1',
      bookId: parsedBook.id,
      location: 2,
      title: 'Halaman 2',
      createdAt: Date.now(),
    });

    const reopened = await getBookById(parsedBook.id);
    expect(reopened?.currentLocation).toBe(2);
    expect(reopened?.readingProgress).toBe(100);

    const bms = await getBookmarksByBookId(parsedBook.id);
    expect(bms).toHaveLength(1);
    expect(bookmarkToNavigationTarget('txt', bms[0]!.location)).toEqual({
      format: 'txt',
      page: 2,
    });

    // Export & restore into empty DB
    const exported = await exportBackupArchive();
    await db.delete();
    await db.open();
    const inspected = await inspectBackupArchive(exported.blob, {
      estimateStorage: async () => ({ quota: 1024 * 1024 * 1024, usage: 0 }),
    });
    await restoreBackupArchive(inspected, { mode: 'replace' });

    const restoredBook = await getBookById(parsedBook.id);
    expect(restoredBook?.format).toBe('txt');
    expect(restoredBook?.currentLocation).toBe(2);
    expect(await getBookmarksByBookId(parsedBook.id)).toHaveLength(1);
  });
});
