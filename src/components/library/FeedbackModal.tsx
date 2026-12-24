'use client';

import React, { useMemo, useState } from 'react';
import {
  FEEDBACK_PRIVACY_NOTICE,
  GITHUB_VOTING_ISSUES_URL,
  buildGitHubIssuePayload,
  buildGitHubIssueUrl,
  type FeedbackKind,
} from '@/lib/feedback/githubTemplates';
import { goeyToast } from 'goey-toast';
import {
  Bug,
  Copy,
  ExternalLink,
  Lightbulb,
  MessageSquare,
  ShieldAlert,
  Star,
  ThumbsUp,
  X,
} from 'lucide-react';

interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function FeedbackModal({ isOpen, onClose }: FeedbackModalProps) {
  const [kind, setKind] = useState<FeedbackKind>('bug');
  const [title, setTitle] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [stepsToReproduce, setStepsToReproduce] = useState<string>('');
  const [rating, setRating] = useState<number>(5);
  const [includeTechnicalEnv, setIncludeTechnicalEnv] = useState<boolean>(false);
  const [isPreviewing, setIsPreviewing] = useState<boolean>(false);

  const payload = useMemo(() => {
    const technicalEnv =
      typeof window !== 'undefined'
        ? {
            appVersion: '0.1.0',
            viewport: `${window.innerWidth}x${window.innerHeight}`,
            platform: navigator.platform || 'Web',
          }
        : undefined;

    return buildGitHubIssuePayload({
      kind,
      title,
      description,
      stepsToReproduce,
      rating,
      includeTechnicalEnv,
      technicalEnv,
    });
  }, [kind, title, description, stepsToReproduce, rating, includeTechnicalEnv]);

  if (!isOpen) return null;

  const issueUrl = buildGitHubIssueUrl(payload);

  const handleResetAndClose = () => {
    setIsPreviewing(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      onClick={handleResetAndClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Pusat Masukan Pengguna"
        className="w-full max-w-lg rounded-2xl border p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
        style={{
          backgroundColor: 'var(--bg-surface-elevated)',
          borderColor: 'var(--border-color)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between gap-2 pb-3 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-sm font-bold">Pusat Masukan & Voting</h2>
          </div>
          <button
            type="button"
            onClick={handleResetAndClose}
            aria-label="Tutup pusat masukan"
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Explicit Public & Privacy Notice */}
        <div
          role="note"
          className="flex items-start gap-2.5 p-3 rounded-xl border text-xs"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-color)',
            color: 'var(--text-secondary)',
          }}
        >
          <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
          <span>{FEEDBACK_PRIVACY_NOTICE}</span>
        </div>

        {!isPreviewing ? (
          <div className="space-y-3.5">
            {/* Kind Selector */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setKind('bug')}
                className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl border text-xs font-bold transition-all cursor-pointer"
                style={{
                  backgroundColor: kind === 'bug' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                  borderColor: kind === 'bug' ? 'var(--accent)' : 'var(--border-color)',
                  color: kind === 'bug' ? 'var(--accent-text)' : 'var(--text-primary)',
                }}
              >
                <Bug className="w-3.5 h-3.5" />
                Lapor Bug
              </button>
              <button
                type="button"
                onClick={() => setKind('feature')}
                className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl border text-xs font-bold transition-all cursor-pointer"
                style={{
                  backgroundColor: kind === 'feature' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                  borderColor: kind === 'feature' ? 'var(--accent)' : 'var(--border-color)',
                  color: kind === 'feature' ? 'var(--accent-text)' : 'var(--text-primary)',
                }}
              >
                <Lightbulb className="w-3.5 h-3.5" />
                Minta Fitur
              </button>
              <button
                type="button"
                onClick={() => setKind('experience')}
                className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl border text-xs font-bold transition-all cursor-pointer"
                style={{
                  backgroundColor: kind === 'experience' ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                  borderColor: kind === 'experience' ? 'var(--accent)' : 'var(--border-color)',
                  color: kind === 'experience' ? 'var(--accent-text)' : 'var(--text-primary)',
                }}
              >
                <Star className="w-3.5 h-3.5" />
                Penilaian
              </button>
            </div>

            {kind === 'experience' && (
              <div className="space-y-1.5">
                <label className="text-xs font-bold block" style={{ color: 'var(--text-secondary)' }}>
                  Penilaian Pengalaman Membaca ({rating}/5)
                </label>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      aria-label={`Beri nilai ${star} dari 5`}
                      className="p-2 rounded-lg border cursor-pointer transition-transform active:scale-90"
                      style={{
                        backgroundColor: star <= rating ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                        borderColor: star <= rating ? 'var(--accent)' : 'var(--border-color)',
                      }}
                    >
                      <Star
                        className={`w-4 h-4 ${
                          star <= rating ? 'fill-amber-500 text-amber-500' : 'text-stone-400'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor="fb-title" className="text-xs font-bold block">
                Judul Singkat
              </label>
              <input
                id="fb-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  kind === 'bug'
                    ? 'Contoh: Layar berkedip saat zoom PDF...'
                    : kind === 'feature'
                    ? 'Contoh: Dukungan ekspor catatan...'
                    : 'Contoh: Pengalaman membaca EPUB di HP'
                }
                className="w-full px-3 py-2 rounded-xl border text-xs focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="fb-desc" className="text-xs font-bold block">
                Detail Masukan
              </label>
              <textarea
                id="fb-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Jelaskan masukan Anda tanpa mencantumkan isi buku atau data pribadi..."
                className="w-full px-3 py-2 rounded-xl border text-xs focus:outline-none resize-none"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            {kind === 'bug' && (
              <div className="space-y-1">
                <label htmlFor="fb-steps" className="text-xs font-bold block">
                  Langkah Reproduksi (Opsional)
                </label>
                <textarea
                  id="fb-steps"
                  rows={2}
                  value={stepsToReproduce}
                  onChange={(e) => setStepsToReproduce(e.target.value)}
                  placeholder="1. Buka buku... 2. Ketuk tombol..."
                  className="w-full px-3 py-2 rounded-xl border text-xs focus:outline-none resize-none"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-color)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            )}

            <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeTechnicalEnv}
                onChange={(e) => setIncludeTechnicalEnv(e.target.checked)}
                className="accent-amber-600"
              />
              <span style={{ color: 'var(--text-secondary)' }}>
                Sertakan info teknis umum (versi aplikasi & ukuran layar saja)
              </span>
            </label>

            <div
              className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <a
                href={GITHUB_VOTING_ISSUES_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold hover:bg-black/5 dark:hover:bg-white/10"
                style={{ borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
              >
                <ThumbsUp className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                <span>Voting Fitur (GitHub)</span>
              </a>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetAndClose}
                  className="px-3 py-2 rounded-xl border text-xs font-bold hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                  style={{ borderColor: 'var(--border-color)' }}
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={!title.trim() && !description.trim()}
                  onClick={() => setIsPreviewing(true)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white disabled:opacity-45 cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  Pratinjau Kiriman
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* PREVIEW BEFORE SENDING */
          <div className="space-y-3">
            <div
              className="p-3.5 rounded-xl border space-y-2 text-xs"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-color)',
              }}
            >
              <div className="font-bold" style={{ color: 'var(--text-primary)' }}>
                {payload.title}
              </div>
              <pre
                className="whitespace-pre-wrap font-sans text-xs leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                {payload.body}
              </pre>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsPreviewing(false)}
                className="px-3 py-2 rounded-xl border text-xs font-bold hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                style={{ borderColor: 'var(--border-color)' }}
              >
                Ubah Kembali
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(`${payload.title}\n\n${payload.body}`);
                      goeyToast.success('Teks masukan disalin');
                    } catch {
                      goeyToast.error('Gagal menyalin teks');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                  style={{ borderColor: 'var(--border-color)' }}
                >
                  <Copy className="w-3.5 h-3.5" />
                  Salin
                </button>

                <a
                  href={issueUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => handleResetAndClose()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <span>Buka di GitHub</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
