'use client';

import React, { useState } from 'react';
import type { Book } from '@/types/book';
import { BookOpen, MoreVertical, Trash2, RotateCcw, CheckCircle2 } from 'lucide-react';

interface BookCardProps {
  book: Book;
  onOpen: (book: Book) => void;
  onDelete: (id: string) => void;
  onResetProgress: (id: string) => void;
}

export default function BookCard({ book, onOpen, onDelete, onResetProgress }: BookCardProps) {
  const [showMenu, setShowMenu] = useState<boolean>(false);

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  };

  const isCompleted = book.readingProgress >= 100;
  const roundedProgress = Math.round(book.readingProgress);

  return (
    <div className="group relative flex flex-col w-full max-w-[190px]">
      {/* 3D Book Container with Spine and Layered Depth */}
      <div
        onClick={() => onOpen(book)}
        className="relative w-full aspect-[2/3] cursor-pointer transition-transform duration-200 ease-out group-hover:-translate-y-1.5 active:scale-[0.98]"
      >
        {/* Layered Book Pages depth on the right */}
        <div
          className="absolute right-0 top-1.5 bottom-1.5 w-2 rounded-r-xs pointer-events-none"
          style={{
            backgroundColor: 'var(--border-color)',
            boxShadow: 'inset -1px 0 2px rgba(0,0,0,0.18)',
          }}
        />

        {/* Main Book Cover */}
        <div
          className="relative w-[calc(100%-3px)] h-full rounded-l-xs rounded-r-md overflow-hidden border border-black/10 dark:border-white/[0.08] flex flex-col justify-between transition-shadow duration-200"
          style={{
            backgroundColor: 'var(--bg-surface)',
            boxShadow: 'var(--book-shadow)',
          }}
        >
          {/* Authentic Book Spine crease shadow */}
          <div className="absolute inset-y-0 left-0 w-3.5 z-20 pointer-events-none bg-gradient-to-r from-black/40 via-white/10 to-transparent" />

          {/* Cover image or procedural fallback */}
          {book.coverUrl ? (
            <img
              src={book.coverUrl}
              alt={book.title}
              loading="lazy"
              className="absolute inset-0 w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-zinc-800 to-zinc-950 p-3.5 flex flex-col justify-between">
              <span className="text-[10px] font-mono uppercase font-semibold tracking-widest text-amber-400">
                {book.format}
              </span>
              <p className="font-editorial text-sm font-bold text-white line-clamp-3 leading-snug">
                {book.title}
              </p>
              <p className="text-[11px] text-zinc-400 truncate">{book.author}</p>
            </div>
          )}

          {/* Format Badge Top-Right */}
          <div className="absolute top-2 right-2 z-20">
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase tracking-wider backdrop-blur-md text-white shadow-xs ${
                book.format === 'pdf' ? 'bg-red-600/90' : 'bg-emerald-700/90'
              }`}
            >
              {book.format}
            </span>
          </div>

          {/* Quick Open Action Overlay on Desktop Hover */}
          <div className="hidden sm:flex absolute inset-0 bg-black/45 backdrop-blur-[1px] opacity-0 group-hover:opacity-100 transition-opacity duration-150 flex-col items-center justify-center gap-2 z-20">
            <div className="w-10 h-10 rounded-full bg-white text-zinc-900 flex items-center justify-center shadow-lg transform scale-90 group-hover:scale-100 transition-transform">
              <BookOpen className="w-4 h-4" />
            </div>
            <span className="text-[11px] font-semibold text-white tracking-tight">
              {roundedProgress > 0 ? 'Lanjutkan' : 'Baca'}
            </span>
          </div>

          {/* Bottom Progress Bar Strip */}
          {roundedProgress > 0 && (
            <div className="absolute bottom-0 inset-x-0 h-1 bg-black/30 z-20">
              <div
                className={`h-full transition-all duration-300 ${
                  isCompleted ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
                style={{ width: `${Math.min(100, Math.max(0, roundedProgress))}%` }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Book Metadata & Title */}
      <div className="w-full mt-2.5 flex items-start justify-between gap-1">
        <div className="flex-1 min-w-0 cursor-pointer" onClick={() => onOpen(book)}>
          <h3
            className="text-xs sm:text-sm font-semibold truncate leading-snug tracking-tight hover:underline"
            style={{ color: 'var(--text-primary)' }}
            title={book.title}
          >
            {book.title}
          </h3>

          <p
            className="text-[11px] truncate mt-0.5"
            style={{ color: 'var(--text-secondary)' }}
          >
            {book.author}
          </p>

          {/* Progress / Status Indicators */}
          <div
            className="flex items-center gap-1.5 mt-1 text-[10px] font-mono tabular-nums"
            style={{ color: 'var(--text-muted)' }}
          >
            {isCompleted ? (
              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                <CheckCircle2 className="w-3 h-3" /> 100%
              </span>
            ) : roundedProgress > 0 ? (
              <span className="font-semibold" style={{ color: 'var(--accent-text)' }}>
                {roundedProgress}%
              </span>
            ) : (
              <span>BARU</span>
            )}
            <span>·</span>
            <span>{formatFileSize(book.fileSize)}</span>
          </div>
        </div>

        {/* Options Menu Button (44px touch target) */}
        <div className="relative -mr-1.5">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setShowMenu(!showMenu);
            }}
            aria-label="Opsi Buku"
            className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 active:scale-90 transition-all"
            style={{ color: 'var(--text-muted)' }}
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {showMenu && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowMenu(false);
                }}
              />

              <div
                className="absolute right-0 bottom-full mb-1 z-40 w-44 rounded-xl border shadow-xl py-1 text-xs"
                style={{
                  backgroundColor: 'var(--bg-surface-elevated)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  onClick={() => {
                    setShowMenu(false);
                    onOpen(book);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 hover:bg-black/5 dark:hover:bg-white/5 font-medium"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  Buka Buku
                </button>

                <button
                  onClick={() => {
                    setShowMenu(false);
                    onResetProgress(book.id);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 hover:bg-black/5 dark:hover:bg-white/5 font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Progres
                </button>

                <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />

                <button
                  onClick={() => {
                    setShowMenu(false);
                    onDelete(book.id);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 hover:bg-red-500/10 text-red-600 dark:text-red-400 font-medium"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Hapus dari Rak
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
