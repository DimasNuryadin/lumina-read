'use client';

import React, { useState } from 'react';
import type { Annotation, Book, NavigationTarget } from '@/types/book';
import {
  loadAiConfig,
  type AiAssistantConfig,
} from '@/lib/ai/aiAssistant';
import {
  askBookQuestionWithAi,
  summarizeBookScopeWithAi,
  type AiReadingAnswer,
  type BookPassageChunk,
} from '@/lib/ai/aiReadingQa';
import { annotationToNavigationTarget, getAnnotationChapterLabel } from '@/lib/reader/annotations';
import AiSettingsModal from './AiSettingsModal';
import { Bot, Send, Sparkles, ArrowUpRight, Settings, X, AlertCircle } from 'lucide-react';

interface AiReaderModalProps {
  isOpen: boolean;
  book: Book;
  annotations: Annotation[];
  onClose: () => void;
  onNavigateToSource: (target: NavigationTarget) => void;
}

export default function AiReaderModal({
  isOpen,
  book,
  annotations,
  onClose,
  onNavigateToSource,
}: AiReaderModalProps) {
  const [config, setConfig] = useState<AiAssistantConfig>(() =>
    typeof window !== 'undefined' ? loadAiConfig() : loadAiConfig(null)
  );
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [consentGranted, setConsentGranted] = useState<boolean>(false);
  const [question, setQuestion] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<AiReadingAnswer | null>(null);

  if (!isOpen) return null;

  const passages: BookPassageChunk[] = annotations
    .map((ann) => {
      const target = annotationToNavigationTarget(ann);
      if (!target) return null;
      const combined = ann.note?.trim()
        ? `${ann.quote} (Catatan: ${ann.note.trim()})`
        : ann.quote;
      return {
        id: ann.id,
        locationLabel: getAnnotationChapterLabel(ann),
        text: combined,
        target,
      };
    })
    .filter((x): x is BookPassageChunk => x !== null);

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setErrorMsg(null);
    setIsLoading(true);
    try {
      const res = await askBookQuestionWithAi({
        config,
        consentGranted,
        bookTitle: book.title,
        question: question.trim(),
        passages,
      });
      setResult(res);
      setConfig(res.updatedConfig);
    } catch (err) {
      setErrorMsg((err as Error).message || 'Gagal memproses pertanyaan.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSummarize = async () => {
    setErrorMsg(null);
    setIsLoading(true);
    try {
      const res = await summarizeBookScopeWithAi({
        config,
        consentGranted,
        bookTitle: book.title,
        passages,
      });
      setResult(res);
      setConfig(res.updatedConfig);
    } catch (err) {
      setErrorMsg((err as Error).message || 'Gagal meringkas bacaan.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Asisten Baca AI"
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
              <Bot className="w-5 h-5" style={{ color: 'var(--accent)' }} />
              <div>
                <h2 className="text-base font-bold">Asisten Baca AI (Opsional)</h2>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {config.enabled
                    ? `Aktif (${config.provider}) · Sisa batas $${Math.max(
                        0,
                        config.monthlyCapUsd - config.usedUsd
                      ).toFixed(2)}`
                    : 'Nonaktif (Bawaan) · Pembaca lokal tetap berjalan'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsSettingsOpen(true)}
                aria-label="Buka Pengaturan AI"
                className="p-1.5 rounded-lg border hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                style={{ borderColor: 'var(--border-color)' }}
                title="Pengaturan AI"
              >
                <Settings className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup Asisten Baca AI"
                className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="p-5 overflow-y-auto space-y-3.5 text-xs">
            {!config.enabled && (
              <div
                className="p-3 rounded-xl border flex items-center justify-between gap-2"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}
              >
                <span>Asisten AI sedang mati bawaan. Aktifkan di Pengaturan AI jika ingin menggunakan.</span>
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(true)}
                  className="px-2.5 py-1 rounded-lg text-white font-bold shrink-0 cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  Atur AI
                </button>
              </div>
            )}

            <label className="flex items-start gap-2 cursor-pointer p-2.5 rounded-xl border" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}>
              <input
                type="checkbox"
                checked={consentGranted}
                onChange={(e) => setConsentGranted(e.target.checked)}
                className="mt-0.5"
              />
              <span style={{ color: 'var(--text-secondary)' }}>
                Saya menyetujui pengiriman kutipan/sorotan terpilih ({passages.length} sumber) ke penyedia AI sesuai batas biaya.
              </span>
            </label>

            <form onSubmit={handleAsk} className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  aria-label="Pertanyaan tentang bacaan"
                  placeholder="Tanyakan sesuatu berdasarkan sorotan/bacaan..."
                  className="flex-1 px-3 py-2 rounded-xl border"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-color)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="submit"
                  disabled={isLoading || !question.trim()}
                  className="px-3.5 py-2 rounded-xl text-white font-bold disabled:opacity-50 cursor-pointer flex items-center gap-1"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Tanya</span>
                </button>
              </div>
              <button
                type="button"
                disabled={isLoading}
                onClick={handleSummarize}
                className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl border font-bold cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                style={{ borderColor: 'var(--border-color)' }}
              >
                <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                <span>Ringkas Sorotan & Bacaan ({passages.length} sumber)</span>
              </button>
            </form>

            {errorMsg && (
              <div className="p-2.5 rounded-xl border border-red-500/40 bg-red-500/10 text-red-500 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {result && (
              <div
                className="p-3.5 rounded-xl border space-y-2.5"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}
              >
                <p className="leading-relaxed whitespace-pre-wrap">{result.answer}</p>
                {result.citations.length > 0 && (
                  <div className="pt-2 border-t space-y-1.5" style={{ borderColor: 'var(--border-subtle)' }}>
                    <span className="font-bold text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Rujukan Sumber:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {result.citations.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            onClose();
                            onNavigateToSource(c.target);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer"
                          style={{
                            backgroundColor: 'var(--accent-bg)',
                            borderColor: 'var(--accent)',
                            color: 'var(--accent-text)',
                          }}
                        >
                          <span>{c.locationLabel}</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <AiSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        onConfigChanged={setConfig}
      />
    </>
  );
}
