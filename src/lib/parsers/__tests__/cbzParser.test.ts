import 'fake-indexeddb/auto';
import JSZip from 'jszip';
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
import { loadCbzArchive } from '../cbzParser';

// Tiny 1x1 PNG bytes for valid CBZ test pages
const PNG_1X1 = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0,
  0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68, 65, 84, 120,
  156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68,
  174, 66, 96, 130,
]);

describe('L6b CBZ Comic Natural Ordering, Cover, Position, Bookmark & Backup', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('sorts CBZ image entries naturally (1, 2, 10) and ignores __MACOSX junk', async () => {
    const zip = new JSZip();
    zip.file('10.png', PNG_1X1);
    zip.file('2.png', PNG_1X1);
    zip.file('1.png', PNG_1X1);
    zip.file('__MACOSX/._1.png', PNG_1X1);
    zip.file('notes.txt', 'not an image');

    const blob = await zip.generateAsync({ type: 'blob' });
    const loaded = await loadCbzArchive(blob);

    expect(loaded.entries.map((e) => e.name)).toEqual(['1.png', '2.png', '10.png']);
    expect(loaded.entries.map((e) => e.pageNumber)).toEqual([1, 2, 3]);
  });

  it('rejects CBZ archives with no images or corrupt binary', async () => {
    const emptyZip = new JSZip();
    emptyZip.file('readme.txt', 'hello');
    const emptyBlob = await emptyZip.generateAsync({ type: 'blob' });

    await expect(loadCbzArchive(emptyBlob)).rejects.toThrow('tidak berisi halaman gambar');
    await expect(loadCbzArchive(new Blob(['not-a-zip']))).rejects.toThrow('rusak');
  });

  it('imports CBZ, saves position & bookmark, reopens, and restores from backup ZIP', async () => {
    const zip = new JSZip();
    zip.file('page-1.png', PNG_1X1);
    zip.file('page-2.png', PNG_1X1);
    zip.file('page-10.png', PNG_1X1);
    const cbzBlob = await zip.generateAsync({ type: 'blob' });
    const file = new File([cbzBlob], 'komik-uji.cbz', {
      type: 'application/vnd.comicbook+zip',
    });

    const parsed = await parseBookFile(file);
    expect(parsed.format).toBe('cbz');
    expect(parsed.totalLocations).toBe(3);
    expect(parsed.coverUrl).toBeTruthy();

    await saveBook(parsed);
    await updateBookProgress(parsed.id, 67, 2);
    await addBookmark({
      id: 'bm-cbz-1',
      bookId: parsed.id,
      location: 2,
      title: 'Halaman 2',
      createdAt: Date.now(),
    });

    const reopened = await getBookById(parsed.id);
    expect(reopened?.currentLocation).toBe(2);
    expect(reopened?.readingProgress).toBe(67);
    expect(bookmarkToNavigationTarget('cbz', 2)).toEqual({ format: 'cbz', page: 2 });

    // Export & restore into empty DB
    const exported = await exportBackupArchive();
    await db.delete();
    await db.open();
    const inspected = await inspectBackupArchive(exported.blob, {
      estimateStorage: async () => ({ quota: 1024 * 1024 * 1024, usage: 0 }),
    });
    await restoreBackupArchive(inspected, { mode: 'replace' });

    const restored = await getBookById(parsed.id);
    expect(restored?.format).toBe('cbz');
    expect(restored?.currentLocation).toBe(2);
    expect(await getBookmarksByBookId(parsed.id)).toHaveLength(1);
  });
});
