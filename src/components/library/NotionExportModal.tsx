'use client';

import React, { useMemo, useRef, useState } from 'react';
import type { Annotation, Book } from '@/types/book';
import {
  buildNotionExportPreview,
  disconnectNotionAccess,
  exportNotesToNotion,
  loadNotionConfig,
  saveNotionConfig,
  type NotionTargetType,
} from '@/lib/integrations/notionExport';
import { goeyToast } from 'goey-toast';
import { Send, ShieldOff, X, AlertCircle, CheckCircle2 } from 'lucide-react';

interface NotionExportModalProps {
  isOpen: boolean;
  books: Book[];
  annotations: Annotation[];
  onClose: () => void;
}

export default function NotionExportModal({
  isOpen,
  books,
  annotations,
  onClose,
}: NotionExportModalProps) {
  const savedConfig = typeof window !== 'undefined' ? loadNotionConfig() : null;
  const [token, setToken] = useState<string>(savedConfig?.token ?? '');
  const [targetType, setTargetType] = useState<NotionTargetType>(
    savedConfig?.targetType ?? 'page'
  );
  const [targetId, setTargetId] = useState<string>(savedConfig?.targetId ?? '');
  const [bookFilter, setBookFilter] = useState<string>('all');
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [logVersion, setLogVersion] = useState<number>(0);

  const abortRef = useRef<AbortController | null>(null);

  const activeBooks = useMemo(
    () => books.filter((b) => !b.deletedAt),
    [books]
  );

  const preview = useMemo(() => {
    void logVersion;
    return buildNotionExportPreview({
      books: activeBooks,
      annotations,
      bookIdFilter: bookFilter,
      targetId,
      targetType,
    });
  }, [activeBooks, annotations, bookFilter, targetId, targetType, logVersion]);

  if (!isOpen) return null;

  const handleDisconnect = () => {
    abortRef.current?.abort();
    disconnectNotionAccess();
    setToken('');
    setTargetId('');
    setErrorMsg(null);
    setLogVersion((v) => v + 1);
    goeyToast.info('Akses Notion diputus. Semua catatan dan sorotan lokal tetap aman.');
  };

  const handleCancel = () => {
    if (isExporting) {
      abortRef.current?.abort();
      setIsExporting(false);
      goeyToast.info('Ekspor ke Notion dibatalkan.');
      return;
    }
    onClose();
  };

  const handleExport = async () => {
    setErrorMsg(null);
    const config = {
      token: token.trim(),
      targetId: targetId.trim(),
      targetType,
    };
    if (!config.token || !config.targetId) {
      setErrorMsg('Masukkan Token Integrasi Notion dan ID Tujuan terlebih dahulu.');
      return;
    }
    saveNotionConfig(config);

    const controller = new AbortController();
    abortRef.current = controller;
    setIsExporting(true);
    try {
      const res = await exportNotesToNotion({
        config,
        preview,
        signal: controller.signal,
      });
      if (res.cancelled) {
        goeyToast.info('Ekspor ke Notion dibatalkan.');
      } else if (res.exportedCount === 0 && res.skippedDuplicateCount > 0) {
        goeyToast.info('Semua item sudah pernah diekspor (tidak ada duplikat baru).');
      } else {
        setLogVersion((v) => v + 1);
        goeyToast.success(
          `${res.exportedCount} catatan diekspor ke Notion (${res.skippedDuplicateCount} duplikat dilewati).`
        );
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setErrorMsg((err as Error).message || 'Gagal mengekspor ke Notion.');
      }
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onClick={handleCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Ekspor Catatan ke Notion"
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
          <div>
            <h3 className="text-base font-bold">Ekspor ke Notion (Opsional)</h3>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Pilih tujuan & tinjau sebelum mengirim. Putus akses tidak memengaruhi catatan lokal.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Tutup Ekspor Notion"
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-3.5 text-xs">
          {/* Target & Credentials */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="notion-token-input" className="font-bold">
                Token Integrasi Notion
              </label>
              {(token || targetId) && (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-500 hover:underline cursor-pointer"
                >
                  <ShieldOff className="w-3 h-3" />
                  <span>Putus Akses</span>
                </button>
              )}
            </div>
            <input
              id="notion-token-input"
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="secret_..."
              className="w-full px-3 py-2 rounded-xl border"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-primary)',
              }}
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select
                aria-label="Jenis tujuan Notion"
                value={targetType}
                onChange={(e) => setTargetType(e.target.value as NotionTargetType)}
                className="px-2.5 py-2 rounded-xl border"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="page">Halaman (Page ID)</option>
                <option value="database">Database ID</option>
              </select>
              <input
                type="text"
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                aria-label="ID Halaman atau Database Notion"
                placeholder="ID Halaman / Database Notion..."
                className="sm:col-span-2 px-3 py-2 rounded-xl border"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <select
              aria-label="Pilih buku untuk diekspor ke Notion"
              value={bookFilter}
              onChange={(e) => setBookFilter(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl border"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="all">Semua Buku Aktif ({activeBooks.length})</option>
              {activeBooks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </select>
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-xl border border-red-500/40 bg-red-500/10 text-red-500 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Preview List */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold">Pratinjau Kiriman ({preview.items.length} item)</span>
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Baru: {preview.newCount} · Diperbarui: {preview.updatedCount} · Sudah diekspor:{' '}
                {preview.skippedDuplicateCount}
              </span>
            </div>

            {preview.items.length === 0 ? (
              <p className="py-4 text-center" style={{ color: 'var(--text-muted)' }}>
                Belum ada sorotan atau catatan untuk diekspor.
              </p>
            ) : (
              <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                {preview.items.map((it) => (
                  <div
                    key={it.annotation.id}
                    className="p-2.5 rounded-xl border space-y-1"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-color)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold truncate">
                        {it.bookTitle} · {it.sourceLabel}
                      </span>
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-semibold shrink-0"
                        style={{
                          backgroundColor:
                            it.status === 'already-exported'
                              ? 'var(--bg-surface)'
                              : 'var(--accent-bg)',
                          color:
                            it.status === 'already-exported'
                              ? 'var(--text-muted)'
                              : 'var(--accent-text)',
                        }}
                      >
                        {it.status === 'already-exported' && <CheckCircle2 className="w-3 h-3" />}
                        {it.status === 'new'
                          ? 'Baru'
                          : it.status === 'updated'
                          ? 'Diperbarui'
                          : 'Sudah diekspor (dilewati)'}
                      </span>
                    </div>
                    <p className="line-clamp-2 italic" style={{ color: 'var(--text-secondary)' }}>
                      “{it.annotation.quote}”
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div
          className="px-5 py-3 border-t flex items-center justify-end gap-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={handleCancel}
            className="px-3.5 py-2 rounded-xl border text-xs font-bold cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
            style={{ borderColor: 'var(--border-color)' }}
          >
            Batal
          </button>
          <button
            type="button"
            disabled={isExporting || preview.newCount + preview.updatedCount === 0}
            onClick={handleExport}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isExporting ? 'Mengirim...' : 'Kirim ke Notion'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
