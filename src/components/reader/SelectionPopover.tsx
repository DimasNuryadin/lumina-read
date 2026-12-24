'use client';

import React, { useState } from 'react';
import type { HighlightColor } from '@/types/book';
import { HIGHLIGHT_COLOR_LIST } from '@/lib/reader/annotations';
import { Copy, MessageSquarePlus, Check, X, Trash2 } from 'lucide-react';

interface SelectionPopoverProps {
  quote: string;
  initialColor?: HighlightColor;
  initialNote?: string;
  isEditingExisting?: boolean;
  onCopy: () => void;
  onSave: (color: HighlightColor, note?: string) => void;
  onDelete?: () => void;
  onClose: () => void;
}

export default function SelectionPopover({
  quote,
  initialColor = 'amber',
  initialNote = '',
  isEditingExisting = false,
  onCopy,
  onSave,
  onDelete,
  onClose,
}: SelectionPopoverProps) {
  const [selectedColor, setSelectedColor] = useState<HighlightColor>(initialColor);
  const [isNoteOpen, setIsNoteOpen] = useState<boolean>(isEditingExisting || initialNote.length > 0);
  const [noteText, setNoteText] = useState<string>(initialNote);

  return (
    <div
      className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,380px)] rounded-2xl border p-3 shadow-2xl backdrop-blur-md animate-in fade-in duration-150 select-text"
      style={{
        backgroundColor: 'var(--bg-surface-elevated)',
        borderColor: 'var(--border-color)',
        color: 'var(--text-primary)',
      }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      <div className="flex items-start justify-between gap-2 mb-2.5">
        <p
          className="text-xs italic line-clamp-2 flex-1"
          style={{ color: 'var(--text-secondary)' }}
        >
          “{quote}”
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup menu seleksi"
          className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
          style={{ color: 'var(--text-muted)' }}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Color swatches + Quick Actions */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5" role="group" aria-label="Pilih warna sorotan">
          {HIGHLIGHT_COLOR_LIST.map((c) => {
            const isActive = selectedColor === c.id;
            return (
              <button
                key={c.id}
                type="button"
                title={`Sorot ${c.label}`}
                aria-label={`Sorot warna ${c.label}`}
                onClick={() => {
                  setSelectedColor(c.id);
                  if (!isNoteOpen && !isEditingExisting) {
                    onSave(c.id, undefined);
                  }
                }}
                className="w-7 h-7 rounded-full border-2 flex items-center justify-center transition-transform active:scale-90 cursor-pointer"
                style={{
                  backgroundColor: c.swatch,
                  borderColor: isActive ? 'var(--text-primary)' : 'transparent',
                }}
              >
                {isActive && <Check className="w-3.5 h-3.5 text-white drop-shadow" />}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onCopy}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-bold hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
            style={{ borderColor: 'var(--border-color)' }}
            title="Salin teks"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Salin</span>
          </button>

          <button
            type="button"
            onClick={() => setIsNoteOpen((prev) => !prev)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer"
            style={{
              backgroundColor: isNoteOpen ? 'var(--accent-bg)' : 'transparent',
              borderColor: isNoteOpen ? 'var(--accent)' : 'var(--border-color)',
              color: isNoteOpen ? 'var(--accent-text)' : 'var(--text-primary)',
            }}
            title="Tulis catatan"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>Catatan</span>
          </button>

          {isEditingExisting && onDelete && (
            <button
              type="button"
              onClick={onDelete}
              className="p-1.5 rounded-xl border border-red-500/30 text-red-600 hover:bg-red-500/10 transition-colors cursor-pointer"
              title="Hapus sorotan"
              aria-label="Hapus sorotan"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Note editor */}
      {isNoteOpen && (
        <form
          className="mt-2.5 pt-2.5 border-t space-y-2"
          style={{ borderColor: 'var(--border-subtle)' }}
          onSubmit={(e) => {
            e.preventDefault();
            onSave(selectedColor, noteText.trim() || undefined);
          }}
        >
          <textarea
            rows={2}
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder="Tulis catatan Anda di sini..."
            className="w-full px-3 py-2 rounded-xl border text-xs focus:outline-none resize-none"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-color)',
              color: 'var(--text-primary)',
            }}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-lg text-xs font-bold text-white shadow-sm cursor-pointer active:scale-95"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              Simpan
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
