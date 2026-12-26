'use client';

import React, { useState } from 'react';
import { db } from '@/lib/db';
import {
  applyMergedSnapshotToLocalDb,
  buildSnapshotFromMerge,
  commitDriveConflictResolution,
  disconnectDriveSync,
  loadDeletedBookTombstones,
  loadDriveConfig,
  resolveAnnotationConflict,
  resolveBookDeleteConflict,
  saveDriveConfig,
  SYNC_DATA_DISCLOSURE,
  syncWithGoogleDriveApi,
  type DriveSyncStatus,
  type MergeSnapshotsResult,
  type SyncConflict,
  type SyncSnapshot,
} from '@/lib/integrations/gdriveSync';
import { goeyToast } from 'goey-toast';
import {
  Cloud,
  RefreshCw,
  ShieldOff,
  AlertTriangle,
  X,
} from 'lucide-react';

interface GoogleDriveSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSynced?: () => void;
}

export default function GoogleDriveSyncModal({
  isOpen,
  onClose,
  onSynced,
}: GoogleDriveSyncModalProps) {
  const initialConfig = typeof window !== 'undefined' ? loadDriveConfig() : null;
  const [accessToken, setAccessToken] = useState<string>(
    initialConfig?.accessToken ?? ''
  );
  const [status, setStatus] = useState<DriveSyncStatus>(
    initialConfig ? 'idle' : 'disconnected'
  );
  const [lastSyncAt, setLastSyncAt] = useState<number | undefined>(
    initialConfig?.lastSyncAt
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [pendingResolution, setPendingResolution] = useState<{
    fileId: string;
    mergeResult: MergeSnapshotsResult;
    remoteExportedAt?: number;
  } | null>(null);

  if (!isOpen) return null;

  const buildLocalSnapshot = async (deviceId: string): Promise<SyncSnapshot> => {
    const [books, bookmarks, annotations, collections, flashcards] =
      await Promise.all([
        db.books.toArray(),
        db.bookmarks.toArray(),
        db.annotations.toArray(),
        db.collections.toArray(),
        db.flashcards.toArray(),
      ]);

    return {
      schemaVersion: 1,
      deviceId,
      exportedAt: Date.now(),
      books: books.map((b) => ({
        id: b.id,
        title: b.title,
        author: b.author,
        format: b.format,
        contentHash: b.contentHash,
        currentLocation: b.currentLocation,
        readingProgress: b.readingProgress,
        collectionIds: b.collectionIds,
        deletedAt: b.deletedAt ?? null,
        lastReadAt: b.lastReadAt,
        updatedAt: Math.max(b.lastReadAt, b.updatedAt ?? 0, b.deletedAt ?? 0),
      })),
      bookmarks,
      annotations,
      collections,
      flashcards,
      deletedBookIds: loadDeletedBookTombstones(),
    };
  };

  const handleSync = async () => {
    setErrorMessage(null);
    const trimmed = accessToken.trim();
    if (!trimmed) {
      setErrorMessage('Masukkan Access Token OAuth Google Drive terlebih dahulu.');
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setStatus('offline');
      setErrorMessage('Perangkat sedang offline. Sambungkan internet lalu klik Coba Lagi.');
      return;
    }

    const existing = loadDriveConfig();
    const deviceId = existing?.deviceId || `dev-${Date.now()}`;
    const config = {
      accessToken: trimmed,
      fileId: existing?.fileId,
      lastSyncAt: existing?.lastSyncAt ?? 0,
      deviceId,
    };
    saveDriveConfig(config);

    setStatus('syncing');
    try {
      const localSnapshot = await buildLocalSnapshot(deviceId);
      const res = await syncWithGoogleDriveApi({
        config,
        localSnapshot,
        isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
      });

      if (res.deferredForConflicts || res.mergeResult.conflicts.length > 0) {
        saveDriveConfig({
          ...config,
          fileId: res.fileId || config.fileId,
        });
        setPendingResolution({
          fileId: res.fileId,
          mergeResult: res.mergeResult,
          remoteExportedAt: res.remoteSnapshot?.exportedAt,
        });
        setConflicts(res.mergeResult.conflicts);
        setStatus('conflict');
        goeyToast.info(
          `Ditemukan ${res.mergeResult.conflicts.length} konflik sinkronisasi untuk ditinjau sebelum mengunggah.`
        );
        return;
      }

      try {
        await applyMergedSnapshotToLocalDb(res.mergeResult, db);
      } catch (dbErr) {
        saveDriveConfig({
          ...config,
          fileId: res.fileId,
        });
        setStatus('error');
        setErrorMessage(
          `Data Google Drive berhasil diperbarui, tetapi gagal menyimpan ke penyimpanan lokal (${
            (dbErr as Error)?.message || 'IndexedDB error'
          }). Klik Coba Lagi untuk menyinkronkan ulang.`
        );
        return;
      }

      const now = Date.now();
      saveDriveConfig({
        ...config,
        fileId: res.fileId,
        lastSyncAt: now,
      });
      setLastSyncAt(now);
      setPendingResolution(null);
      setConflicts([]);
      setStatus('idle');
      goeyToast.success('Sinkronisasi Google Drive selesai.');
      onSynced?.();
    } catch (err) {
      setStatus('error');
      setErrorMessage((err as Error).message || 'Sinkronisasi gagal.');
    }
  };

  const handleDisconnect = () => {
    disconnectDriveSync();
    setAccessToken('');
    setLastSyncAt(undefined);
    setConflicts([]);
    setErrorMessage(null);
    setStatus('disconnected');
    goeyToast.info('Koneksi Google Drive diputus. Data lokal Anda tetap utuh.');
  };

  const finalizePendingResolution = async (
    nextMergeResult: MergeSnapshotsResult,
    remainingConflicts: SyncConflict[]
  ) => {
    setConflicts(remainingConflicts);
    if (!pendingResolution) return;

    const updatedPending = {
      ...pendingResolution,
      mergeResult: nextMergeResult,
    };
    setPendingResolution(updatedPending);

    if (remainingConflicts.length > 0) {
      return;
    }

    const activeConfig = loadDriveConfig();
    if (!activeConfig || !pendingResolution.fileId) return;

    setStatus('syncing');
    try {
      const commitRes = await commitDriveConflictResolution({
        config: activeConfig,
        fileId: pendingResolution.fileId,
        expectedRemoteExportedAt: pendingResolution.remoteExportedAt,
        resolvedSnapshot: buildSnapshotFromMerge(activeConfig.deviceId, nextMergeResult),
        isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
      });

      if (!commitRes.uploaded && commitRes.concurrentConflicts.length > 0) {
        setPendingResolution({
          fileId: commitRes.fileId,
          mergeResult: commitRes.mergeResult,
          remoteExportedAt: commitRes.remoteExportedAt,
        });
        setConflicts(commitRes.concurrentConflicts);
        setStatus('conflict');
        goeyToast.info('Ada perubahan baru di perangkat lain saat konflik ditinjau.');
        return;
      }

      await applyMergedSnapshotToLocalDb(commitRes.mergeResult, db);
      const now = commitRes.syncedAt ?? pendingResolution.remoteExportedAt ?? 1;
      saveDriveConfig({
        ...activeConfig,
        fileId: commitRes.fileId,
        lastSyncAt: now,
      });
      setLastSyncAt(now);
      setPendingResolution(null);
      setConflicts([]);
      setStatus('idle');
      goeyToast.success('Konflik diselesaikan dan tersinkron ke Google Drive.');
      onSynced?.();
    } catch (err) {
      setStatus('error');
      setErrorMessage((err as Error).message || 'Gagal menyimpan resolusi konflik.');
    }
  };

  const handleResolveAnnotation = async (
    conflict: Extract<SyncConflict, { kind: 'annotation' }>,
    choice: 'keep-local' | 'keep-remote' | 'keep-both'
  ) => {
    const baseAnnotations =
      pendingResolution?.mergeResult.mergedAnnotations ?? (await db.annotations.toArray());
    const nextAnns = resolveAnnotationConflict(baseAnnotations, conflict, choice);
    const remaining = conflicts.filter(
      (c) => !(c.kind === 'annotation' && c.id === conflict.id)
    );

    if (pendingResolution) {
      await finalizePendingResolution(
        { ...pendingResolution.mergeResult, mergedAnnotations: nextAnns },
        remaining
      );
      return;
    }

    await db.transaction('rw', db.annotations, async () => {
      await db.annotations.clear();
      await db.annotations.bulkPut(nextAnns);
    });
    setConflicts(remaining);
    goeyToast.success('Konflik catatan diselesaikan.');
    onSynced?.();
  };

  const handleResolveBookDelete = async (
    conflict: Extract<SyncConflict, { kind: 'book-delete' }>,
    choice: 'keep-active' | 'delete-book'
  ) => {
    if (!pendingResolution) return;
    const nextBooks = resolveBookDeleteConflict(
      pendingResolution.mergeResult.mergedBooks,
      conflict,
      choice
    );
    const remaining = conflicts.filter(
      (c) => !(c.kind === 'book-delete' && c.bookId === conflict.bookId)
    );
    await finalizePendingResolution(
      { ...pendingResolution.mergeResult, mergedBooks: nextBooks },
      remaining
    );
  };

  const statusLabel: Record<DriveSyncStatus, string> = {
    disconnected: 'Belum Terhubung',
    idle: 'Terhubung',
    syncing: 'Menyinkronkan...',
    conflict: 'Perlu Tinjau Konflik',
    error: 'Gagal · Coba Lagi',
    offline: 'Offline',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sinkronisasi Google Drive"
        className="w-full max-w-lg max-h-[86dvh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface-elevated)',
          borderColor: 'var(--border-color)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-4 border-b flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <Cloud className="w-5 h-5" style={{ color: 'var(--accent)' }} />
            <div>
              <h2 className="text-base font-bold">Sinkronisasi Google Drive (Opsional)</h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Status: <strong>{statusLabel[status]}</strong>
                {lastSyncAt
                  ? ` · Terakhir: ${new Date(lastSyncAt).toLocaleTimeString('id-ID')}`
                  : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Sinkronisasi Google Drive"
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-3.5 text-xs">
          <div
            className="p-3 rounded-xl border leading-relaxed"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-color)',
              color: 'var(--text-secondary)',
            }}
          >
            {SYNC_DATA_DISCLOSURE}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="gdrive-token-input" className="font-bold">
                Access Token OAuth Google Drive
              </label>
              {(accessToken || status !== 'disconnected') && (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-500 hover:underline cursor-pointer"
                >
                  <ShieldOff className="w-3 h-3" />
                  <span>Putus Koneksi</span>
                </button>
              )}
            </div>
            <input
              id="gdrive-token-input"
              type="password"
              value={accessToken}
              onChange={(e) => setAccessToken(e.target.value)}
              placeholder="ya29.a0..."
              className="w-full px-3 py-2 rounded-xl border"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          {errorMessage && (
            <div className="p-2.5 rounded-xl border border-red-500/40 bg-red-500/10 text-red-500 flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
              <button
                type="button"
                onClick={handleSync}
                className="px-2 py-1 rounded bg-red-500 text-white text-[11px] font-bold shrink-0 cursor-pointer"
              >
                Coba Lagi
              </button>
            </div>
          )}

          {conflicts.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-bold text-amber-500">
                Konflik Sinkronisasi ({conflicts.length})
              </h3>
              {conflicts.map((c, idx) =>
                c.kind === 'annotation' ? (
                  <div
                    key={`${c.id}-${idx}`}
                    className="p-3 rounded-xl border space-y-2"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-color)',
                    }}
                  >
                    <p className="font-bold">{c.bookTitle} — Catatan Berubah di 2 Perangkat</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                      <div className="p-2 rounded border" style={{ borderColor: 'var(--border-color)' }}>
                        <span className="font-bold block mb-0.5">Perangkat Ini:</span>
                        <p>{c.local.note || c.local.quote}</p>
                      </div>
                      <div className="p-2 rounded border" style={{ borderColor: 'var(--border-color)' }}>
                        <span className="font-bold block mb-0.5">Perangkat Lain:</span>
                        <p>{c.remote.note || c.remote.quote}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 justify-end">
                      <button
                        type="button"
                        onClick={() => handleResolveAnnotation(c, 'keep-local')}
                        className="px-2.5 py-1 rounded-lg border font-semibold cursor-pointer"
                        style={{ borderColor: 'var(--border-color)' }}
                      >
                        Pakai Lokal
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResolveAnnotation(c, 'keep-remote')}
                        className="px-2.5 py-1 rounded-lg border font-semibold cursor-pointer"
                        style={{ borderColor: 'var(--border-color)' }}
                      >
                        Pakai Remote
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResolveAnnotation(c, 'keep-both')}
                        className="px-2.5 py-1 rounded-lg text-white font-bold cursor-pointer"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        Simpan Keduanya
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    key={`${c.bookId}-${idx}`}
                    className="p-3 rounded-xl border space-y-2 text-[11px]"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-color)',
                    }}
                  >
                    <p>
                      Konflik status hapus/pulih pada buku <strong>{c.bookTitle}</strong>. Pilih status yang ingin disimpan:
                    </p>
                    <div className="flex flex-wrap gap-1.5 justify-end">
                      <button
                        type="button"
                        onClick={() => handleResolveBookDelete(c, 'delete-book')}
                        className="px-2.5 py-1 rounded-lg border font-semibold cursor-pointer"
                        style={{ borderColor: 'var(--border-color)' }}
                      >
                        Pindahkan ke Sampah
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResolveBookDelete(c, 'keep-active')}
                        className="px-2.5 py-1 rounded-lg text-white font-bold cursor-pointer"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        Pertahankan Aktif
                      </button>
                    </div>
                  </div>
                )
              )}
            </div>
          )}
        </div>

        <div
          className="px-5 py-3 border-t flex items-center justify-end gap-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl border text-xs font-bold cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
            style={{ borderColor: 'var(--border-color)' }}
          >
            Tutup
          </button>
          <button
            type="button"
            disabled={status === 'syncing'}
            onClick={handleSync}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${status === 'syncing' ? 'animate-spin' : ''}`} />
            <span>{status === 'syncing' ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
