import { it, expect } from 'vitest';
import {
  mergeSyncSnapshots, resolveAnnotationConflict, commitDriveConflictResolution,
  buildSnapshotFromMerge, resolveBookDeleteConflict,
} from './src/lib/integrations/gdriveSync';

const book = { id: 'b', title: 'Uji', author: 'Uji', format: 'pdf', lastReadAt: 900,
  updatedAt: 900, readingProgress: 20, currentLocation: 2 };
const ann = { id: 'n', bookId: 'b', format: 'pdf', color: 'amber', quote: 'Q',
  note: 'LOCAL', createdAt: 100, updatedAt: 1800 };
const local = { schemaVersion: 1, deviceId: 'A', exportedAt: 2200, books: [book],
  annotations: [ann], bookmarks: [], flashcards: [], collections: [], deletedBookIds: [] };
const remote = { ...local, deviceId: 'B', exportedAt: 2100,
  annotations: [{ ...ann, note: 'REMOTE', updatedAt: 2000 }] };
const config = { accessToken: 'fixture', deviceId: 'A', fileId: 'file', lastSyncAt: 1000 };

async function resolve(choice, latest = remote) {
  const m = mergeSyncSnapshots({ local, remote, lastSyncAt: config.lastSyncAt });
  expect(m.conflicts).toHaveLength(1);
  const picked = resolveAnnotationConflict(m.mergedAnnotations, m.conflicts[0], choice);
  const methods = [];
  let sent = [];
  const res = await commitDriveConflictResolution({
    config, fileId: 'file',
    resolvedSnapshot: buildSnapshotFromMerge('A', { ...m, mergedAnnotations: picked }),
    expectedRemoteExportedAt: remote.exportedAt, isOnline: true,
    fetchFn: async (_url, init) => {
      const method = init?.method || 'GET';
      methods.push(method);
      if (method === 'GET') return Response.json(latest);
      sent = JSON.parse(init.body).annotations.map(a => a.note).sort();
      return Response.json({ id: 'file' });
    },
  });
  return { uploaded: res.uploaded, conflicts: res.concurrentConflicts.length, methods, sent };
}

for (const [choice, sent] of [
  ['keep-local', ['LOCAL']], ['keep-both', ['LOCAL', 'REMOTE']], ['keep-remote', ['REMOTE']],
]) {
  it('commits ' + choice + ' when the remote snapshot has not changed', async () => {
    expect(await resolve(choice)).toEqual({
      uploaded: true, conflicts: 0, methods: ['GET', 'PATCH'], sent,
    });
  });
}
it('keeps blocking writes if the note was changed again during review', async () => {
  const latest = { ...remote, exportedAt: 2600,
    annotations: [{ ...ann, note: 'NEWER', updatedAt: 2500 }] };
  expect(await resolve('keep-local', latest)).toEqual({
    uploaded: false, conflicts: 1, methods: ['GET'], sent: [],
  });
});

for (const localDeleted of [false, true]) {
  for (const choice of ['keep-active', 'delete-book']) {
    it('commits ' + choice + ' when deletion is ' + (localDeleted ? 'local' : 'remote'), async () => {
      const a = { ...local, annotations: [], books: [{ ...book, updatedAt: 1800,
        deletedAt: localDeleted ? 1800 : null }] };
      const b = { ...remote, annotations: [], books: [{ ...book, updatedAt: 2000,
        deletedAt: localDeleted ? null : 2000 }] };
      const m = mergeSyncSnapshots({ local: a, remote: b, lastSyncAt: config.lastSyncAt });
      expect(m.conflicts.map(c => c.kind)).toEqual(['book-delete']);
      const picked = resolveBookDeleteConflict(m.mergedBooks, m.conflicts[0], choice);
      const methods = [];
      let sentDeleted;
      const res = await commitDriveConflictResolution({
        config, fileId: 'file',
        resolvedSnapshot: buildSnapshotFromMerge('A', { ...m, mergedBooks: picked }),
        expectedRemoteExportedAt: b.exportedAt, isOnline: true,
        fetchFn: async (_url, init) => {
          const method = init?.method || 'GET';
          methods.push(method);
          if (method === 'GET') return Response.json(b);
          sentDeleted = Boolean(JSON.parse(init.body).books[0].deletedAt);
          return Response.json({ id: 'file' });
        },
      });
      expect({ uploaded: res.uploaded, conflicts: res.concurrentConflicts.length, methods, sentDeleted })
        .toEqual({ uploaded: true, conflicts: 0, methods: ['GET', 'PATCH'],
          sentDeleted: choice === 'delete-book' });
    });
  }
}
