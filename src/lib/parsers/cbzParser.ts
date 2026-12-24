import JSZip from 'jszip';
import type { TableOfContentsItem } from '@/types/book';

const IMAGE_EXT_REGEX = /\.(jpe?g|png|webp|gif|avif|bmp)$/i;
const naturalCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export interface CbzEntry {
  path: string;
  name: string;
  pageNumber: number;
}

export function getCbzImageMimeType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return 'image/jpeg';
}

export function naturalCompareCbzPaths(a: string, b: string): number {
  return naturalCollator.compare(a, b);
}

/**
 * Loads a CBZ ZIP archive and returns image entries sorted in natural order (1, 2, 10).
 */
export async function loadCbzArchive(blob: Blob): Promise<{
  zip: JSZip;
  entries: CbzEntry[];
}> {
  let zip: JSZip;
  try {
    const buffer = await blob.arrayBuffer();
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('Berkas CBZ rusak atau bukan arsip ZIP yang valid.');
  }

  const imagePaths = Object.keys(zip.files)
    .filter((path) => {
      const file = zip.files[path];
      if (!file || file.dir) return false;
      if (path.startsWith('__MACOSX/') || path.split('/').some((seg) => seg.startsWith('.'))) {
        return false;
      }
      return IMAGE_EXT_REGEX.test(path);
    })
    .sort(naturalCompareCbzPaths);

  if (imagePaths.length === 0) {
    throw new Error('Berkas CBZ tidak berisi halaman gambar yang didukung.');
  }

  const entries: CbzEntry[] = imagePaths.map((path, index) => ({
    path,
    name: path.split('/').pop() || path,
    pageNumber: index + 1,
  }));

  return { zip, entries };
}

export async function readCbzPageBlob(
  zip: JSZip,
  entry: CbzEntry
): Promise<Blob> {
  const file = zip.file(entry.path);
  if (!file) {
    throw new Error(`Halaman ${entry.pageNumber} tidak ditemukan dalam arsip CBZ.`);
  }
  const bytes = await file.async('uint8array');
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy], { type: getCbzImageMimeType(entry.name) });
}

export function buildCbzToc(entries: CbzEntry[]): TableOfContentsItem[] {
  return entries.map((e) => ({
    id: `cbz-page-${e.pageNumber}`,
    label: `Halaman ${e.pageNumber} (${e.name})`,
    href: String(e.pageNumber),
  }));
}
