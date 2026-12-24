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
import { parseBookFile } from '../bookParser';
import { decompressPalmDoc, parseMobiBytes } from '../mobiParser';

const PNG_1X1 = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0,
  0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68, 65, 84, 120,
  156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68,
  174, 66, 96, 130,
]);

function writeU16(buf: Uint8Array, off: number, val: number) {
  buf[off] = (val >> 8) & 0xff;
  buf[off + 1] = val & 0xff;
}

function writeU32(buf: Uint8Array, off: number, val: number) {
  buf[off] = (val >>> 24) & 0xff;
  buf[off + 1] = (val >>> 16) & 0xff;
  buf[off + 2] = (val >>> 8) & 0xff;
  buf[off + 3] = val & 0xff;
}

function buildTestMobiBytes(options: {
  title: string;
  htmlBody: string;
  compression?: number;
  encryptionType?: number;
  includeCover?: boolean;
}): Uint8Array {
  const titleBytes = new TextEncoder().encode(options.title);
  const textBytes = new TextEncoder().encode(options.htmlBody);

  // Record 0: 16B PalmDOC + 116B MOBI header + title
  const rec0Len = 16 + 116 + titleBytes.length;
  const rec0 = new Uint8Array(rec0Len);
  writeU16(rec0, 0, options.compression ?? 1); // 1 = none
  writeU32(rec0, 4, textBytes.length);
  writeU16(rec0, 8, 1); // 1 text record
  writeU16(rec0, 10, 4096);
  writeU16(rec0, 12, options.encryptionType ?? 0);

  // MOBI header at rec0 + 16
  rec0.set(new TextEncoder().encode('MOBI'), 16);
  writeU32(rec0, 20, 116); // headerLength
  writeU32(rec0, 28, 65001); // UTF-8
  writeU32(rec0, 84, 132); // fullNameOffset
  writeU32(rec0, 88, titleBytes.length); // fullNameLength
  writeU32(rec0, 108, options.includeCover ? 2 : 0xffffffff); // firstImageIndex
  writeU32(rec0, 128, 0); // exthFlags = 0
  rec0.set(titleBytes, 132);

  const records: Uint8Array[] = [rec0, textBytes];
  if (options.includeCover) {
    records.push(PNG_1X1);
  }

  const headerSize = 78 + records.length * 8;
  const totalLen = headerSize + records.reduce((s, r) => s + r.length, 0);
  const out = new Uint8Array(totalLen);
  out.set(new TextEncoder().encode('BOOKMOBI'), 60);
  writeU16(out, 76, records.length);

  let offset = headerSize;
  for (let i = 0; i < records.length; i++) {
    writeU32(out, 78 + i * 8, offset);
    out.set(records[i], offset);
    offset += records[i].length;
  }

  return out;
}

describe('L6c DRM-Free MOBI Parser, Error Handling & Backup', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('decompresses PalmDOC LZ77 bytes and parses DRM-free MOBI with cover', () => {
    // 0xc0+byte encodes space + (byte ^ 0x80), ASCII 'A'..'Z' literal
    const compressed = new Uint8Array([0x48, 0x69, 0xe1]); // "Hi a"
    expect(new TextDecoder().decode(decompressPalmDoc(compressed))).toBe('Hi a');

    const mobiBytes = buildTestMobiBytes({
      title: 'Buku MOBI Uji',
      htmlBody: '<html><body><h1>Bab 1</h1><p>Isi paragraf pertama MOBI tanpa DRM.</p></body></html>',
      includeCover: true,
    });
    const parsed = parseMobiBytes(mobiBytes);

    expect(parsed.title).toBe('Buku MOBI Uji');
    expect(parsed.text).toContain('Bab 1');
    expect(parsed.text).toContain('Isi paragraf pertama MOBI tanpa DRM.');
    expect(parsed.coverDataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it('rejects corrupt files, DRM-encrypted MOBI, HuffCDIC, and unsupported formats', async () => {
    expect(() => parseMobiBytes(new Uint8Array([1, 2, 3]))).toThrow('rusak');
    expect(() => parseMobiBytes(new Uint8Array(120))).toThrow('Format tidak didukung');

    const drmMobi = buildTestMobiBytes({
      title: 'DRM',
      htmlBody: '<p>locked</p>',
      encryptionType: 2,
    });
    expect(() => parseMobiBytes(drmMobi)).toThrow('DRM');

    const huffMobi = buildTestMobiBytes({
      title: 'Huff',
      htmlBody: '<p>huff</p>',
      compression: 17480,
    });
    expect(() => parseMobiBytes(huffMobi)).toThrow('tidak didukung');

    const badFile = new File(['binary'], 'unknown.azw3');
    await expect(parseBookFile(badFile)).rejects.toThrow('Format file tidak didukung');
  });

  it('imports MOBI file, saves reading position & bookmark, and restores from backup ZIP', async () => {
    const mobiBytes = buildTestMobiBytes({
      title: 'Novel MOBI Lokal',
      htmlBody: `<p>${'Paragraf panjang MOBI untuk multi halaman. '.repeat(70)}</p>`,
      includeCover: true,
    });
    const copy = new Uint8Array(mobiBytes.byteLength);
    copy.set(mobiBytes);
    const file = new File([copy], 'novel.mobi', { type: 'application/x-mobipocket-ebook' });

    const parsed = await parseBookFile(file);
    expect(parsed.format).toBe('mobi');
    expect(parsed.title).toBe('Novel MOBI Lokal');
    expect(parsed.totalLocations).toBeGreaterThanOrEqual(2);

    await saveBook(parsed);
    await updateBookProgress(parsed.id, 100, 2);
    await addBookmark({
      id: 'bm-mobi-1',
      bookId: parsed.id,
      location: 2,
      title: 'Halaman 2',
      createdAt: Date.now(),
    });

    const reopened = await getBookById(parsed.id);
    expect(reopened?.currentLocation).toBe(2);

    const exported = await exportBackupArchive();
    await db.delete();
    await db.open();
    const inspected = await inspectBackupArchive(exported.blob, {
      estimateStorage: async () => ({ quota: 1024 * 1024 * 1024, usage: 0 }),
    });
    await restoreBackupArchive(inspected, { mode: 'replace' });

    const restored = await getBookById(parsed.id);
    expect(restored?.format).toBe('mobi');
    expect(restored?.currentLocation).toBe(2);
    expect(await getBookmarksByBookId(parsed.id)).toHaveLength(1);
  });
});
