// Place this file beside package.json. Run npm test -- lumina-regression.test.js.
// All requests use local fixtures. No network access or real tokens are needed.
import { expect, it } from 'vitest';
import { exportNotesToNotion, buildNotionExportPreview } from './src/lib/integrations/notionExport';
import { syncWithGoogleDriveApi } from './src/lib/integrations/gdriveSync';

const book = { id: 'b1', title: 'Uji', author: 'QA', format: 'pdf', lastReadAt: 5,
  readingProgress: 20, currentLocation: 2, updatedAt: 5 };
function note(i) {
  return {
    id: 'ann-' + i, bookId: book.id, quote: 'Kutipan ' + i, note: 'Catatan ' + i,
    format: 'pdf', pageNumber: i + 1, color: 'amber', createdAt: 1, updatedAt: 5,
  };
}

it('Notion sends both blocks for every annotation it marks as exported', async () => {
  const data = new Map();
  const storage = {
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: k => data.delete(k),
  };
  const blocks = [];
  const input = { books: [book], annotations: Array.from({ length: 50 }, (_, i) => note(i)), storage };
  const result = await exportNotesToNotion({
    storage,
    config: { token: 'fixture', targetId: 'test', targetType: 'page' },
    preview: buildNotionExportPreview(input),
    fetchFn: async (_url, options) => {
      blocks.push(...JSON.parse(options.body).children);
      return Response.json({ id: 'mock' });
    },
  });
  const saved = buildNotionExportPreview(input).skippedDuplicateCount;
  const sentNotes = blocks.filter(b => b.type === 'paragraph').length;
  expect({ sentNotes, saved, exported: result.exportedCount, blocks: blocks.length })
    .toEqual({ sentNotes: 50, saved: 50, exported: 50, blocks: 100 });
});

const localSnapshot = {
  schemaVersion: 1, deviceId: 'local', exportedAt: 8, books: [book],
  annotations: [note(1)], collections: [], flashcards: [], bookmarks: [],
};
const config = { accessToken: 'fixture', fileId: 'mock', deviceId: 'local', lastSyncAt: 2 };

it('Drive does not write after failing to read the remote snapshot', async () => {
  const methods = [];
  const call = syncWithGoogleDriveApi({
    config, localSnapshot, isOnline: true,
    fetchFn: async (_url, options) => {
      const method = options.method || 'GET';
      methods.push(method);
      return method === 'GET' ? new Response('', { status: 503 }) : Response.json({ id: 'mock' });
    },
  });
  const outcome = await call.then(() => 'success', () => 'retry');
  expect({ methods, outcome }).toEqual({ methods: ['GET'], outcome: 'retry' });
});

it('Drive defers upload until the user resolves conflicting edits', async () => {
  const writes = [];
  const remote = { ...localSnapshot, deviceId: 'remote',
    annotations: [{ ...note(1), updatedAt: 6, note: 'Catatan dari perangkat kedua' }] };
  const result = await syncWithGoogleDriveApi({
    config, localSnapshot, isOnline: true,
    fetchFn: async (_url, options) => {
      if ((options.method || 'GET') === 'GET') return Response.json(remote);
      writes.push(JSON.parse(options.body).annotations);
      return Response.json({ id: 'mock' });
    },
  });
  expect(result.mergeResult.conflicts).toHaveLength(1);
  expect(writes).toEqual([]);
});
