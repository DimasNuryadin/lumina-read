import JSZip from 'jszip';
import type { Annotation, Book, Bookmark } from '@/types/book';
import { getAnnotationChapterLabel } from '@/lib/reader/annotations';

function escapeYaml(value: string): string {
  return `"${value.replace(/"/g, '\\"').replace(/\r?\n/g, ' ')}"`;
}

export function sanitizeMarkdownFilename(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 80);
  return cleaned || 'lumina-read-notes';
}

function deduplicateAnnotations(annotations: Annotation[]): Annotation[] {
  const seenIds = new Set<string>();
  const seenContent = new Set<string>();
  const unique: Annotation[] = [];

  for (const ann of annotations) {
    if (seenIds.has(ann.id)) continue;
    const locKey = ann.cfiRange ?? String(ann.pageNumber ?? '');
    const contentKey = `${ann.bookId}::${locKey}::${ann.quote.trim()}`;
    if (seenContent.has(contentKey)) continue;
    seenIds.add(ann.id);
    seenContent.add(contentKey);
    unique.push(ann);
  }

  return unique;
}

function deduplicateBookmarks(bookmarks: Bookmark[]): Bookmark[] {
  const seenIds = new Set<string>();
  const seenLoc = new Set<string>();
  const unique: Bookmark[] = [];

  for (const bm of bookmarks) {
    if (seenIds.has(bm.id)) continue;
    const locKey = `${bm.bookId}::${String(bm.location)}`;
    if (seenLoc.has(locKey)) continue;
    seenIds.add(bm.id);
    seenLoc.add(locKey);
    unique.push(bm);
  }

  return unique;
}

/**
 * Generates an Obsidian-compatible Markdown note file for a single book.
 * Each highlight, note, and bookmark appears once with its source location.
 */
export function buildObsidianMarkdownForBook(
  book: Book,
  annotations: Annotation[],
  bookmarks: Bookmark[],
  exportedAt: number = Date.now()
): string {
  const uniqueAnns = deduplicateAnnotations(
    annotations.filter((a) => a.bookId === book.id)
  ).sort((a, b) => a.createdAt - b.createdAt);

  const uniqueBookmarks = deduplicateBookmarks(
    bookmarks.filter((bm) => bm.bookId === book.id)
  ).sort((a, b) => a.createdAt - b.createdAt);

  const lines: string[] = [
    '---',
    `title: ${escapeYaml(book.title)}`,
    `author: ${escapeYaml(book.author || 'Unknown')}`,
    `format: ${book.format}`,
    `progress: ${Math.round(book.readingProgress || 0)}%`,
    `exported_at: ${new Date(exportedAt).toISOString()}`,
    'tags:',
    '  - lumina-read',
    '  - book-notes',
    '---',
    '',
    `# ${book.title}`,
    `> Penulis: ${book.author || 'Tidak diketahui'} · Format: ${book.format.toUpperCase()} · Progres: ${Math.round(book.readingProgress || 0)}%`,
    '',
    '## Sorotan & Catatan',
    '',
  ];

  if (uniqueAnns.length === 0) {
    lines.push('_Belum ada sorotan atau catatan._', '');
  } else {
    for (const ann of uniqueAnns) {
      const sourceLabel = getAnnotationChapterLabel(ann);
      lines.push(`### ${sourceLabel} (${ann.color})`);
      lines.push(`> ${ann.quote.trim().replace(/\r?\n/g, '\n> ')}`);
      lines.push(`> — *${book.title}*, ${sourceLabel}`);
      if (ann.note?.trim()) {
        lines.push('', `**Catatan:** ${ann.note.trim()}`);
      }
      lines.push('');
    }
  }

  if (uniqueBookmarks.length > 0) {
    lines.push('## Bookmark', '');
    for (const bm of uniqueBookmarks) {
      const preview = bm.previewText?.trim() ? ` — "${bm.previewText.trim()}"` : '';
      lines.push(`- **${bm.title}**${preview}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Exports all active (non-trashed) books' notes into an Obsidian-ready ZIP vault folder.
 */
export async function exportObsidianVaultZip(
  books: Book[],
  annotations: Annotation[],
  bookmarks: Bookmark[]
): Promise<{ blob: Blob; filename: string; fileCount: number }> {
  const activeBooks = books.filter((b) => !b.deletedAt);
  const zip = new JSZip();
  let fileCount = 0;

  for (const book of activeBooks) {
    const md = buildObsidianMarkdownForBook(book, annotations, bookmarks);
    const name = `${sanitizeMarkdownFilename(book.title)}.md`;
    zip.file(name, md);
    fileCount += 1;
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const dateTag = new Date().toISOString().slice(0, 10);
  return {
    blob,
    filename: `luminaread-obsidian-notes-${dateTag}.zip`,
    fileCount,
  };
}
