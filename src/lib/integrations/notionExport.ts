import type { Annotation, Book } from '@/types/book';
import type { StorageLike } from '@/lib/stats/readingTracker';
import { getAnnotationChapterLabel } from '@/lib/reader/annotations';

export type NotionTargetType = 'page' | 'database';

export interface NotionConnectionConfig {
  token: string;
  targetId: string;
  targetType: NotionTargetType;
  targetLabel?: string;
}

export interface NotionExportedRecord {
  annotationId: string;
  contentDigest: string;
  notionPageId: string;
  targetKey?: string;
  exportedAt: number;
}

export interface NotionPreviewItem {
  annotation: Annotation;
  bookTitle: string;
  bookAuthor: string;
  sourceLabel: string;
  contentDigest: string;
  status: 'new' | 'updated' | 'already-exported';
}

export interface NotionExportPreview {
  items: NotionPreviewItem[];
  newCount: number;
  updatedCount: number;
  skippedDuplicateCount: number;
}

export interface NotionExportResult {
  exportedCount: number;
  skippedDuplicateCount: number;
  cancelled: boolean;
  notionPageIds: string[];
}

const NOTION_CONFIG_KEY = 'luminaread_notion_config';
const NOTION_LOG_KEY = 'luminaread_notion_export_log';
export const NOTION_MAX_ANNOTATIONS_PER_BATCH = 47;
const NOTION_MAX_TEXT_LENGTH = 1900;

function formatNotionTargetKey(
  targetType?: NotionTargetType,
  targetId?: string
): string | undefined {
  const trimmed = targetId?.trim();
  if (!trimmed) return undefined;
  return `${targetType === 'database' ? 'database' : 'page'}:${trimmed}`;
}

function getExportLogKey(annotationId: string, targetKey?: string): string {
  return targetKey ? `${targetKey}::${annotationId}` : annotationId;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage;
}

export function computeAnnotationDigest(ann: Annotation, bookTitle: string): string {
  return [
    bookTitle.trim(),
    ann.color,
    ann.quote.trim(),
    (ann.note ?? '').trim(),
    getAnnotationChapterLabel(ann),
  ].join('::');
}

export function loadNotionConfig(storage?: StorageLike | null): NotionConnectionConfig | null {
  const s = storage ?? getDefaultStorage();
  if (!s) return null;
  try {
    const raw = s.getItem(NOTION_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NotionConnectionConfig>;
    if (!parsed.token || !parsed.targetId) return null;
    return {
      token: parsed.token,
      targetId: parsed.targetId,
      targetType: parsed.targetType === 'database' ? 'database' : 'page',
      targetLabel: parsed.targetLabel,
    };
  } catch {
    return null;
  }
}

export function saveNotionConfig(
  config: NotionConnectionConfig,
  storage?: StorageLike | null
): void {
  const s = storage ?? getDefaultStorage();
  if (!s) return;
  s.setItem(NOTION_CONFIG_KEY, JSON.stringify(config));
}

/**
 * Disconnects Notion integration locally by removing credentials and export tracking.
 * Never modifies or deletes local books, highlights, or notes.
 */
export function disconnectNotionAccess(storage?: StorageLike | null): void {
  const s = storage ?? getDefaultStorage();
  if (!s) return;
  s.removeItem(NOTION_CONFIG_KEY);
  s.removeItem(NOTION_LOG_KEY);
}

export function loadNotionExportLog(
  storage?: StorageLike | null
): Record<string, NotionExportedRecord> {
  const s = storage ?? getDefaultStorage();
  if (!s) return {};
  try {
    const raw = s.getItem(NOTION_LOG_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, NotionExportedRecord>;
  } catch {
    return {};
  }
}

function saveNotionExportLog(
  log: Record<string, NotionExportedRecord>,
  storage?: StorageLike | null
): void {
  const s = storage ?? getDefaultStorage();
  if (!s) return;
  s.setItem(NOTION_LOG_KEY, JSON.stringify(log));
}

/**
 * Builds a transparent preview of items to export to Notion, clearly separating
 * new/updated items from already-exported duplicates.
 */
export function buildNotionExportPreview(options: {
  books: Book[];
  annotations: Annotation[];
  bookIdFilter?: string | 'all';
  targetId?: string;
  targetType?: NotionTargetType;
  storage?: StorageLike | null;
}): NotionExportPreview {
  const activeBooks = new Map<string, Book>();
  for (const b of options.books) {
    if (!b.deletedAt) activeBooks.set(b.id, b);
  }

  const targetKey = formatNotionTargetKey(options.targetType, options.targetId);
  const log = loadNotionExportLog(options.storage);
  const items: NotionPreviewItem[] = [];
  let newCount = 0;
  let updatedCount = 0;
  let skippedDuplicateCount = 0;

  for (const ann of options.annotations) {
    const book = activeBooks.get(ann.bookId);
    if (!book) continue;
    if (options.bookIdFilter && options.bookIdFilter !== 'all' && book.id !== options.bookIdFilter) {
      continue;
    }

    const digest = computeAnnotationDigest(ann, book.title);
    const existing =
      (targetKey ? log[getExportLogKey(ann.id, targetKey)] : undefined) ??
      (targetKey ? undefined : log[ann.id]);
    let status: NotionPreviewItem['status'] = 'new';
    if (existing) {
      if (existing.contentDigest === digest) {
        status = 'already-exported';
        skippedDuplicateCount += 1;
      } else {
        status = 'updated';
        updatedCount += 1;
      }
    } else {
      newCount += 1;
    }

    items.push({
      annotation: ann,
      bookTitle: book.title,
      bookAuthor: book.author,
      sourceLabel: getAnnotationChapterLabel(ann),
      contentDigest: digest,
      status,
    });
  }

  return {
    items,
    newCount,
    updatedCount,
    skippedDuplicateCount,
  };
}

/**
 * Exports previewed new/updated highlights and notes to Notion via Notion REST API.
 * Supports cancellation via AbortSignal and skips already-exported unchanged items.
 */
export async function exportNotesToNotion(options: {
  config: NotionConnectionConfig;
  preview: NotionExportPreview;
  signal?: AbortSignal;
  storage?: StorageLike | null;
  fetchFn?: typeof fetch;
}): Promise<NotionExportResult> {
  const { config, preview } = options;
  if (!config.token.trim() || !config.targetId.trim()) {
    throw new Error('Token Integrasi Notion dan ID Tujuan wajib diisi.');
  }

  const pendingItems = preview.items.filter((it) => it.status !== 'already-exported');
  if (pendingItems.length === 0) {
    return {
      exportedCount: 0,
      skippedDuplicateCount: preview.skippedDuplicateCount,
      cancelled: false,
      notionPageIds: [],
    };
  }

  if (options.signal?.aborted) {
    return {
      exportedCount: 0,
      skippedDuplicateCount: preview.skippedDuplicateCount,
      cancelled: true,
      notionPageIds: [],
    };
  }

  const fetchImpl = options.fetchFn ?? fetch;
  const log = loadNotionExportLog(options.storage);
  const targetKey = formatNotionTargetKey(config.targetType, config.targetId);
  const notionPageIds: string[] = [];
  let exportedCount = 0;

  // Group pending items by bookTitle so each book creates one clean Notion page
  const byBook = new Map<string, NotionPreviewItem[]>();
  for (const item of pendingItems) {
    const list = byBook.get(item.bookTitle) ?? [];
    list.push(item);
    byBook.set(item.bookTitle, list);
  }

  const headers = {
    Authorization: `Bearer ${config.token.trim()}`,
    'Content-Type': 'application/json',
    'Notion-Version': '2022-06-28',
  };

  for (const [bookTitle, group] of byBook.entries()) {
    let bookNotionPageId: string | null = null;

    // Send complete (quote + paragraph) pairs in batches <= 47 annotations (<= 94 blocks)
    for (let offset = 0; offset < group.length; offset += NOTION_MAX_ANNOTATIONS_PER_BATCH) {
      if (options.signal?.aborted) {
        return {
          exportedCount,
          skippedDuplicateCount: preview.skippedDuplicateCount,
          cancelled: true,
          notionPageIds,
        };
      }

      const batch = group.slice(offset, offset + NOTION_MAX_ANNOTATIONS_PER_BATCH);
      const children = batch.flatMap((it) => {
        const quoteText = it.annotation.quote.slice(0, NOTION_MAX_TEXT_LENGTH);
        const noteSuffix = it.annotation.note?.trim()
          ? ` — Catatan: ${it.annotation.note.trim()}`
          : '';
        const sourceText = `Sumber: ${it.bookTitle} (${it.sourceLabel})${noteSuffix}`.slice(
          0,
          NOTION_MAX_TEXT_LENGTH
        );
        return [
          {
            object: 'block',
            type: 'quote',
            quote: {
              rich_text: [{ type: 'text', text: { content: quoteText } }],
            },
          },
          {
            object: 'block',
            type: 'paragraph',
            paragraph: {
              rich_text: [{ type: 'text', text: { content: sourceText } }],
            },
          },
        ];
      });

      let response: Response;
      if (!bookNotionPageId) {
        const parent =
          config.targetType === 'database'
            ? { database_id: config.targetId.trim() }
            : { page_id: config.targetId.trim() };

        response = await fetchImpl('https://api.notion.com/v1/pages', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            parent,
            properties: {
              title: {
                title: [{ type: 'text', text: { content: `LuminaRead: ${bookTitle}`.slice(0, 200) } }],
              },
            },
            children,
          }),
          signal: options.signal,
        });
      } else {
        response = await fetchImpl(
          `https://api.notion.com/v1/blocks/${encodeURIComponent(bookNotionPageId)}/children`,
          {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ children }),
            signal: options.signal,
          }
        );
      }

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(
          `Ekspor Notion gagal (HTTP ${response.status})${text ? `: ${text.slice(0, 120)}` : ''}`
        );
      }

      const data = (await response.json()) as { id?: string };
      if (!bookNotionPageId) {
        bookNotionPageId = data.id || `notion-${Date.now()}`;
        notionPageIds.push(bookNotionPageId);
      }

      // Mark ONLY the items in this accepted batch as exported
      const now = Date.now();
      for (const item of batch) {
        const record: NotionExportedRecord = {
          annotationId: item.annotation.id,
          contentDigest: item.contentDigest,
          notionPageId: bookNotionPageId,
          targetKey,
          exportedAt: now,
        };
        if (targetKey) {
          log[getExportLogKey(item.annotation.id, targetKey)] = record;
        }
        log[item.annotation.id] = record;
        exportedCount += 1;
      }
      saveNotionExportLog(log, options.storage);
    }
  }

  return {
    exportedCount,
    skippedDuplicateCount: preview.skippedDuplicateCount,
    cancelled: false,
    notionPageIds,
  };
}
