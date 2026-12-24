'use client';

import React, { useMemo, useState } from 'react';
import {
  buildQuoteCardSvg,
  renderQuoteCardPngBlob,
  type QuoteCardInput,
  type QuoteCardTheme,
} from '@/lib/knowledge/quoteCard';
import { goeyToast } from 'goey-toast';
import { Download, Image as ImageIcon, X } from 'lucide-react';

interface QuoteCardModalProps {
  isOpen: boolean;
  cardInput: QuoteCardInput | null;
  onClose: () => void;
}

export default function QuoteCardModal({
  isOpen,
  cardInput,
  onClose,
}: QuoteCardModalProps) {
  const [theme, setTheme] = useState<QuoteCardTheme>(cardInput?.theme ?? 'warm');
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const svgMarkup = useMemo(() => {
    if (!cardInput) return '';
    return buildQuoteCardSvg({ ...cardInput, theme });
  }, [cardInput, theme]);

  if (!isOpen || !cardInput) return null;

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPng = async () => {
    setIsExporting(true);
    try {
      const pngBlob = await renderQuoteCardPngBlob({ ...cardInput, theme });
      triggerDownload(pngBlob, `luminaread-quote-${Date.now()}.png`);
      goeyToast.success('Kartu kutipan PNG disimpan secara lokal.');
    } catch (err) {
      goeyToast.error((err as Error).message || 'Gagal menyimpan PNG.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadSvg = () => {
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    triggerDownload(blob, `luminaread-quote-${Date.now()}.svg`);
    goeyToast.success('Kartu kutipan SVG disimpan secara lokal.');
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Pratinjau Kartu Kutipan"
        className="w-full max-w-md rounded-2xl border p-5 shadow-2xl space-y-4"
        style={{
          backgroundColor: 'var(--bg-surface-elevated)',
          borderColor: 'var(--border-color)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ImageIcon className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h3 className="text-sm font-bold">Pratinjau Kartu Kutipan</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pratinjau kartu kutipan"
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          Tinjau dan simpan secara lokal ke perangkat Anda. Tidak ada yang dipublikasikan otomatis.
        </p>

        {/* Theme selector */}
        <div className="flex items-center gap-1.5 text-xs">
          {(
            [
              { id: 'warm', label: 'Sepia Hangat' },
              { id: 'light', label: 'Terang' },
              { id: 'dark', label: 'Gelap' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTheme(t.id)}
              className="px-2.5 py-1 rounded-lg border font-semibold cursor-pointer"
              style={{
                backgroundColor: theme === t.id ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                borderColor: theme === t.id ? 'var(--accent)' : 'var(--border-color)',
                color: theme === t.id ? 'var(--accent-text)' : 'var(--text-primary)',
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Live SVG preview */}
        <div
          className="w-full aspect-square rounded-xl overflow-hidden border [&>svg]:w-full [&>svg]:h-full [&>svg]:block"
          style={{ borderColor: 'var(--border-color)' }}
          dangerouslySetInnerHTML={{ __html: svgMarkup }}
        />

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={handleDownloadSvg}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
            style={{ borderColor: 'var(--border-color)' }}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Simpan SVG</span>
          </button>
          <button
            type="button"
            disabled={isExporting}
            onClick={handleDownloadPng}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isExporting ? 'Menyimpan...' : 'Simpan PNG'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
