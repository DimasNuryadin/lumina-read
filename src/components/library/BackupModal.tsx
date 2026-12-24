'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  exportBackupArchive,
  getBackupExportSummary,
  inspectBackupArchive,
  restoreBackupArchive,
  type BackupExportSummary,
  type InspectedBackupArchive,
  type RestoreMode,
} from '@/lib/backup/archive';
import { formatBytes } from '@/lib/backup/hash';
import { goeyToast } from 'goey-toast';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  HardDrive,
  Upload,
  X,
} from 'lucide-react';

interface BackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRestored: () => void;
}

export default function BackupModal({ isOpen, onClose, onRestored }: BackupModalProps) {
  const [activeTab, setActiveTab] = useState<'export' | 'restore'>('export');
  const [summary, setSummary] = useState<BackupExportSummary | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const [inspected, setInspected] = useState<InspectedBackupArchive | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [isInspecting, setIsInspecting] = useState<boolean>(false);
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('merge');
  const [isRestoring, setIsRestoring] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const restoreAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    getBackupExportSummary().then((res) => {
      if (!cancelled) setSummary(res);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const { blob, filename, summary: exported } = await exportBackupArchive();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      goeyToast.success('Arsip Backup Diunduh', {
        description: `${exported.bookCount} buku (${formatBytes(blob.size)}) berhasil diekspor.`,
      });
    } catch (err) {
      console.error('Backup export failed:', err);
      goeyToast.error('Gagal Mengekspor Backup');
    } finally {
      setIsExporting(false);
    }
  };

  const handleSelectArchive = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setIsInspecting(true);
    setInspectError(null);
    setInspected(null);

    try {
      const result = await inspectBackupArchive(file);
      setInspected(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Arsip backup tidak valid.';
      setInspectError(msg);
    } finally {
      setIsInspecting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleExecuteRestore = async () => {
    if (!inspected) return;
    const controller = new AbortController();
    restoreAbortRef.current = controller;
    setIsRestoring(true);

    try {
      const res = await restoreBackupArchive(inspected, {
        mode: restoreMode,
        signal: controller.signal,
      });
      onRestored();
      goeyToast.success('Pemulihan Selesai', {
        description: `${res.addedBooks} buku ditambahkan, ${res.skippedIdenticalBooks} identik dilewati, ${res.addedBookmarks} bookmark, ${res.addedAnnotations} catatan.`,
      });
      setInspected(null);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memulihkan arsip.';
      setInspectError(msg);
      goeyToast.error('Pemulihan Dibatalkan / Gagal', {
        description: msg,
      });
    } finally {
      restoreAbortRef.current = null;
      setIsRestoring(false);
    }
  };

  const handleCancelRestore = () => {
    restoreAbortRef.current?.abort();
    setInspected(null);
    setInspectError(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      onClick={handleCancelRestore}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Backup dan Pemulihan Lokal"
        className="w-full max-w-lg rounded-2xl border p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
        style={{
          backgroundColor: 'var(--bg-surface-elevated)',
          borderColor: 'var(--border-color)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center gap-2">
            <Archive className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-sm font-bold">Backup & Pemulihan Lokal</h2>
          </div>
          <button
            type="button"
            onClick={handleCancelRestore}
            aria-label="Tutup dialog backup"
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          <button
            type="button"
            onClick={() => setActiveTab('export')}
            className="py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer"
            style={{
              backgroundColor: activeTab === 'export' ? 'var(--accent)' : 'transparent',
              color: activeTab === 'export' ? '#ffffff' : 'var(--text-secondary)',
            }}
          >
            Ekspor Backup
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('restore')}
            className="py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer"
            style={{
              backgroundColor: activeTab === 'restore' ? 'var(--accent)' : 'transparent',
              color: activeTab === 'restore' ? '#ffffff' : 'var(--text-secondary)',
            }}
          >
            Pulihkan Arsip
          </button>
        </div>

        {/* EXPORT TAB */}
        {activeTab === 'export' && (
          <div className="space-y-4">
            <div
              className="p-3.5 rounded-xl border space-y-2 text-xs"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-color)',
              }}
            >
              <p className="font-bold" style={{ color: 'var(--text-primary)' }}>
                Cakupan Arsip Berversi (.zip)
              </p>
              <p style={{ color: 'var(--text-secondary)' }}>
                Menyertakan file biner buku secara utuh (PDF/EPUB), posisi & progres baca, bookmark, sorotan/catatan, pengaturan per buku, serta tema pembaca. Semua diproses 100% lokal tanpa internet.
              </p>

              {summary && (
                <div className="grid grid-cols-2 gap-2 pt-2 border-t text-[11px]" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div>
                    <span style={{ color: 'var(--text-muted)' }}>Buku: </span>
                    <span className="font-bold">{summary.bookCount}</span>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted)' }}>Bookmark: </span>
                    <span className="font-bold">{summary.bookmarkCount}</span>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted)' }}>Sorotan/Catatan: </span>
                    <span className="font-bold">{summary.annotationCount}</span>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted)' }}>Ukuran Data: </span>
                    <span className="font-bold">{formatBytes(summary.totalBinaryBytes)}</span>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={isExporting || (summary !== null && summary.bookCount === 0)}
              onClick={handleExport}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold text-white shadow-sm transition-all active:scale-98 disabled:opacity-45 cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Download className="w-4 h-4" />
              <span>
                {isExporting
                  ? 'Menyiapkan Arsip...'
                  : `Unduh Arsip Backup (${formatBytes(summary?.estimatedArchiveBytes ?? 0)})`}
              </span>
            </button>
          </div>
        )}

        {/* RESTORE TAB */}
        {activeTab === 'restore' && (
          <div className="space-y-4">
            <input
              ref={fileInputRef}
              type="file"
              accept=".zip,application/zip,application/x-zip-compressed"
              className="hidden"
              onChange={(e) => handleSelectArchive(e.target.files)}
            />

            <button
              type="button"
              disabled={isInspecting || isRestoring}
              onClick={() => fileInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border-2 border-dashed text-xs font-bold hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
              style={{ borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
            >
              <Upload className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <span>{isInspecting ? 'Memvalidasi arsip...' : 'Pilih File Backup (.zip)'}</span>
            </button>

            {inspectError && (
              <div
                role="alert"
                className="flex items-start gap-2 p-3 rounded-xl border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-semibold"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{inspectError}</span>
              </div>
            )}

            {inspected && (
              <div className="space-y-3">
                {/* Summary & Space Check */}
                <div
                  className="p-3.5 rounded-xl border space-y-2 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-color)',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold">Pratinjau Arsip</span>
                    <span className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
                      v{inspected.manifest.schemaVersion} · {formatBytes(inspected.totalBinaryBytes)}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Baru: </span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        {inspected.counts.newBooks}
                      </span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Identik: </span>
                      <span className="font-bold">{inspected.counts.identicalBooks}</span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Edisi Beda: </span>
                      <span className="font-bold text-amber-600 dark:text-amber-400">
                        {inspected.counts.differentEditionConflicts}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 text-[11px] pt-1">
                    <HardDrive className="w-3.5 h-3.5 shrink-0" />
                    {inspected.hasEnoughSpace ? (
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        Ruang penyimpanan cukup ({formatBytes(inspected.requiredStorageBytes)} dibutuhkan)
                      </span>
                    ) : (
                      <span className="text-red-600 dark:text-red-400 font-semibold">
                        Ruang penyimpanan tidak cukup! Pemulihan diblokir untuk mencegah kerusakan data.
                      </span>
                    )}
                  </div>
                </div>

                {/* Book Conflict Preview List */}
                <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                  {inspected.items.map((item) => (
                    <div
                      key={item.entry.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs"
                      style={{ borderColor: 'var(--border-color)' }}
                    >
                      <span className="font-semibold truncate">{item.entry.title}</span>
                      <span
                        className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0"
                        style={{
                          backgroundColor:
                            item.status === 'identical'
                              ? 'var(--bg-subtle)'
                              : item.status === 'same-title-different-edition'
                              ? 'rgba(245, 158, 11, 0.18)'
                              : 'rgba(16, 185, 129, 0.18)',
                          color:
                            item.status === 'identical'
                              ? 'var(--text-muted)'
                              : item.status === 'same-title-different-edition'
                              ? '#B45309'
                              : '#047857',
                        }}
                      >
                        {item.status === 'identical'
                          ? 'Identik (tanpa duplikat)'
                          : item.status === 'same-title-different-edition'
                          ? 'Judul sama, isi beda'
                          : 'Baru'}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Restore Mode Selector */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRestoreMode('merge')}
                    className="p-2.5 rounded-xl border text-xs font-bold text-left transition-all cursor-pointer"
                    style={{
                      backgroundColor: restoreMode === 'merge' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                      borderColor: restoreMode === 'merge' ? 'var(--accent)' : 'var(--border-color)',
                      color: restoreMode === 'merge' ? 'var(--accent-text)' : 'var(--text-primary)',
                    }}
                  >
                    <div>Gabungkan Koleksi</div>
                    <div className="text-[10px] font-normal opacity-80">
                      Lewati file identik, pertahankan koleksi lama
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRestoreMode('replace')}
                    className="p-2.5 rounded-xl border text-xs font-bold text-left transition-all cursor-pointer"
                    style={{
                      backgroundColor: restoreMode === 'replace' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                      borderColor: restoreMode === 'replace' ? 'var(--accent)' : 'var(--border-color)',
                      color: restoreMode === 'replace' ? 'var(--accent-text)' : 'var(--text-primary)',
                    }}
                  >
                    <div>Timpa Koleksi</div>
                    <div className="text-[10px] font-normal opacity-80">
                      Ganti seluruh koleksi dengan isi arsip ini
                    </div>
                  </button>
                </div>

                {/* Action Buttons */}
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleCancelRestore}
                    className="px-3.5 py-2 rounded-xl border text-xs font-bold hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                    style={{ borderColor: 'var(--border-color)' }}
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={!inspected.hasEnoughSpace || isRestoring}
                    onClick={handleExecuteRestore}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white shadow-sm disabled:opacity-45 cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{isRestoring ? 'Memulihkan...' : 'Pulihkan Sekarang'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
