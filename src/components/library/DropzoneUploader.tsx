'use client';

import React, { useState, useRef } from 'react';
import { UploadCloud, FolderOpen, FileText } from 'lucide-react';
import { parseBookFile } from '@/lib/parsers/bookParser';
import { findBookByContentHash, saveBook, StorageFullError } from '@/lib/db';
import {
  STORAGE_FULL_GUIDANCE,
  hasSpaceForFile,
  isQuotaExceededError,
} from '@/lib/backup/storageQuota';
import { goeyToast } from 'goey-toast';
import type { Book } from '@/types/book';

interface DropzoneUploaderProps {
  onBookAdded: (newBook: Book) => void;
  compact?: boolean;
}

export default function DropzoneUploader({ onBookAdded, compact = false }: DropzoneUploaderProps) {
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;

    setIsProcessing(true);

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const extension = file.name.split('.').pop()?.toLowerCase();

      if (
        extension !== 'pdf' &&
        extension !== 'epub' &&
        extension !== 'txt' &&
        extension !== 'cbz' &&
        extension !== 'mobi'
      ) {
        goeyToast.error('Format Tidak Didukung', {
          description: `Berkas "${file.name}" dilewati. Harap gunakan format PDF, EPUB, TXT, CBZ, atau MOBI.`,
        });
        continue;
      }

      try {
        setStatusMessage(`Memproses ${file.name}...`);
        const spaceCheck = await hasSpaceForFile(file.size);
        if (!spaceCheck.ok) {
          goeyToast.error('Penyimpanan Penuh', {
            description: STORAGE_FULL_GUIDANCE,
          });
          continue;
        }
        const parsedBook = await parseBookFile(file);
        const duplicate = parsedBook.contentHash
          ? await findBookByContentHash(parsedBook.contentHash)
          : undefined;
        if (duplicate) {
          goeyToast.info('Buku Sudah Ada', {
            description: `"${duplicate.title}" memiliki isi file yang identik dan tidak diduplikasi.`,
          });
          continue;
        }
        await saveBook(parsedBook);
        onBookAdded(parsedBook);
        goeyToast.success('Buku Ditambahkan', {
          description: `"${parsedBook.title}" tersimpan di perangkat Anda.`,
          showProgress: true,
        });
      } catch (err: unknown) {
        console.error('Gagal memproses file:', err);
        if (err instanceof StorageFullError || isQuotaExceededError(err)) {
          goeyToast.error('Penyimpanan Penuh', {
            description: STORAGE_FULL_GUIDANCE,
          });
          continue;
        }
        const msg = err instanceof Error ? err.message : 'Format tidak didukung';
        goeyToast.error('Gagal Memproses Berkas', {
          description: `"${file.name}": ${msg}`,
        });
      }
    }

    setIsProcessing(false);
    setStatusMessage('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    handleFiles(e.dataTransfer.files);
  };

  return (
    <div className="w-full">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,.epub,.txt,.cbz,.mobi,application/pdf,application/epub+zip,application/x-epub+zip,text/plain,application/vnd.comicbook+zip,application/x-mobipocket-ebook"
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />

      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => !isProcessing && fileInputRef.current?.click()}
        className={`group relative cursor-pointer rounded-xl border transition-all duration-150 active:scale-[0.995] ${
          compact ? 'px-4 py-3.5' : 'px-5 py-4 sm:py-5'
        } ${isDragging ? 'border-dashed scale-[1.005]' : 'border-dashed hover:border-solid'}`}
        style={{
          backgroundColor: isDragging ? 'var(--accent-bg)' : 'var(--bg-surface)',
          borderColor: isDragging ? 'var(--accent)' : 'var(--border-color)',
        }}
      >
        {isProcessing ? (
          <div className="flex items-center justify-center gap-3 py-1">
            <div
              className="w-5 h-5 border-2 border-t-transparent rounded-full animate-spin shrink-0"
              style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }}
            />
            <div className="text-left">
              <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                {statusMessage || 'Menyiapkan berkas...'}
              </p>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Diproses 100% lokal di memori perangkat
              </p>
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 text-center sm:text-left">
              <div
                className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--accent)',
                }}
              >
                <UploadCloud className="w-5 h-5 hidden sm:block" />
                <FolderOpen className="w-5 h-5 sm:hidden" />
              </div>
              <div>
                <p className="text-xs sm:text-sm font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                  <span className="hidden sm:inline">Seret file PDF / EPUB / TXT / CBZ / MOBI ke sini, atau </span>
                  <span className="sm:hidden">Buka buku dari penyimpanan perangkat </span>
                  <span className="underline underline-offset-4 decoration-amber-600/50 font-bold" style={{ color: 'var(--accent)' }}>
                    pilih berkas lokal
                  </span>
                </p>
                <p className="text-[11px] mt-0.5 flex items-center justify-center sm:justify-start gap-1.5" style={{ color: 'var(--text-muted)' }}>
                  <FileText className="w-3 h-3 shrink-0" />
                  <span>PDF, EPUB, TXT, CBZ & MOBI · Offline-first, tanpa unggah ke server</span>
                </p>
              </div>
            </div>

            <span
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border shrink-0 transition-colors"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <FolderOpen className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              Pilih File
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
