'use client';

import React, { useState, useRef, useEffect } from 'react';
import type { HighlightColor } from '@/types/book';
import { HIGHLIGHT_COLOR_LIST } from '@/lib/reader/annotations';
import {
  extractPrimaryWord,
  formatShareSnippet,
  lookupDictionaryWord,
  translateSelectedText,
  type DictionaryResult,
  type TranslationLangPair,
  type TranslationResult,
} from '@/lib/reader/studyActions';
import { readerSpeech, type SpeechStatus } from '@/lib/reader/speech';
import QuoteCardModal from '@/components/library/QuoteCardModal';
import {
  Copy,
  MessageSquarePlus,
  Check,
  X,
  Trash2,
  BookA,
  Languages,
  Share2,
  Volume2,
  Play,
  Pause,
  Square,
  Wifi,
  WifiOff,
  Loader2,
} from 'lucide-react';
import { goeyToast } from 'goey-toast';

type ActiveStudyPanel = 'none' | 'note' | 'dictionary' | 'translate' | 'share' | 'speech';

interface SelectionPopoverProps {
  quote: string;
  bookTitle?: string;
  author?: string;
  locationLabel?: string;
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
  bookTitle,
  author,
  locationLabel,
  initialColor = 'amber',
  initialNote = '',
  isEditingExisting = false,
  onCopy,
  onSave,
  onDelete,
  onClose,
}: SelectionPopoverProps) {
  const [selectedColor, setSelectedColor] = useState<HighlightColor>(initialColor);
  const [activePanel, setActivePanel] = useState<ActiveStudyPanel>(
    isEditingExisting || initialNote.length > 0 ? 'note' : 'none'
  );
  const [noteText, setNoteText] = useState<string>(initialNote);

  // Dictionary state
  const [dictPermissionGranted, setDictPermissionGranted] = useState<boolean>(false);
  const [dictLoading, setDictLoading] = useState<boolean>(false);
  const [dictError, setDictError] = useState<string | null>(null);
  const [dictResult, setDictResult] = useState<DictionaryResult | null>(null);

  // Translation state
  const [translatePermissionGranted, setTranslatePermissionGranted] = useState<boolean>(false);
  const [langPair, setLangPair] = useState<TranslationLangPair>('en|id');
  const [translateLoading, setTranslateLoading] = useState<boolean>(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [translateResult, setTranslateResult] = useState<TranslationResult | null>(null);

  // Share state
  const [includeAttribution, setIncludeAttribution] = useState<boolean>(true);
  const [isQuoteCardOpen, setIsQuoteCardOpen] = useState<boolean>(false);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Read Aloud (TTS) state
  const [speechStatus, setSpeechStatus] = useState<SpeechStatus>(() => readerSpeech.getStatus());
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [voiceCount, setVoiceCount] = useState<number>(() => readerSpeech.getVoices().length);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const syncOnline = () => setIsOnline(navigator.onLine);
    const syncVoices = () => setVoiceCount(readerSpeech.getVoices().length);
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener?.('voiceschanged', syncVoices);
    }
    return () => {
      window.removeEventListener('online', syncOnline);
      window.removeEventListener('offline', syncOnline);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoices);
      }
      abortRef.current?.abort();
    };
  }, []);

  const primaryWord = extractPrimaryWord(quote);
  const sharePreviewText = formatShareSnippet({
    quote,
    bookTitle,
    author,
    locationLabel,
    includeAttribution,
  });

  const handleRunDictionary = async (grantPermission = dictPermissionGranted) => {
    if (grantPermission && !dictPermissionGranted) {
      setDictPermissionGranted(true);
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setDictLoading(true);
    setDictError(null);
    try {
      const res = await lookupDictionaryWord({
        word: primaryWord || quote,
        hasPermission: grantPermission,
        isOnline: navigator.onLine,
        signal: controller.signal,
      });
      setDictResult(res);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setDictError((err as Error).message || 'Gagal memuat kamus.');
      }
    } finally {
      setDictLoading(false);
    }
  };

  const handleRunTranslation = async (
    nextPair: TranslationLangPair = langPair,
    grantPermission = translatePermissionGranted
  ) => {
    if (grantPermission && !translatePermissionGranted) {
      setTranslatePermissionGranted(true);
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setTranslateLoading(true);
    setTranslateError(null);
    try {
      const res = await translateSelectedText({
        text: quote,
        langPair: nextPair,
        hasPermission: grantPermission,
        isOnline: navigator.onLine,
        signal: controller.signal,
      });
      setTranslateResult(res);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setTranslateError((err as Error).message || 'Gagal menerjemahkan teks.');
      }
    } finally {
      setTranslateLoading(false);
    }
  };

  const handleCopyShareSnippet = async () => {
    try {
      await navigator.clipboard.writeText(sharePreviewText);
      goeyToast.success('Kutipan siap dibagikan (disalin)');
    } catch {
      goeyToast.error('Gagal menyalin kutipan');
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: bookTitle ? `Kutipan dari ${bookTitle}` : 'Kutipan LuminaRead',
          text: sharePreviewText,
        });
        return;
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
      }
    }
    await handleCopyShareSnippet();
  };

  const togglePanel = (panel: ActiveStudyPanel) => {
    setActivePanel((prev) => (prev === panel ? 'none' : panel));
  };

  return (
    <div
      role="dialog"
      aria-label="Menu Seleksi Study Mode"
      className="fixed bottom-16 sm:bottom-20 left-1/2 -translate-x-1/2 z-50 w-[min(94vw,420px)] max-h-[75dvh] overflow-y-auto rounded-2xl border p-3 shadow-2xl backdrop-blur-md animate-in fade-in duration-150 select-text"
      style={{
        backgroundColor: 'var(--bg-surface-elevated)',
        borderColor: 'var(--border-color)',
        color: 'var(--text-primary)',
        bottom: 'max(4rem, calc(env(safe-area-inset-bottom) + 3.5rem))',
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
          className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
          style={{ color: 'var(--text-muted)' }}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Color swatches */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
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
                  if (activePanel !== 'note' && !isEditingExisting) {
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

        {isEditingExisting && onDelete && (
          <button
            type="button"
            onClick={onDelete}
            className="flex items-center gap-1 px-2 py-1 rounded-xl border border-red-500/30 text-red-600 text-xs font-semibold hover:bg-red-500/10 transition-colors cursor-pointer"
            title="Hapus sorotan"
            aria-label="Hapus sorotan"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Hapus</span>
          </button>
        )}
      </div>

      {/* Unified Study Mode Actions (wrap safely on 320px+ mobile) */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={onCopy}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-bold hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          style={{ borderColor: 'var(--border-color)' }}
          title="Salin teks"
          aria-label="Salin teks"
        >
          <Copy className="w-3.5 h-3.5" />
          <span>Salin</span>
        </button>

        <button
          type="button"
          onClick={() => togglePanel('note')}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer"
          style={{
            backgroundColor: activePanel === 'note' ? 'var(--accent-bg)' : 'transparent',
            borderColor: activePanel === 'note' ? 'var(--accent)' : 'var(--border-color)',
            color: activePanel === 'note' ? 'var(--accent-text)' : 'var(--text-primary)',
          }}
          title="Tulis catatan"
          aria-label="Tulis catatan"
          aria-expanded={activePanel === 'note'}
        >
          <MessageSquarePlus className="w-3.5 h-3.5" />
          <span>Catatan</span>
        </button>

        <button
          type="button"
          onClick={() => togglePanel('dictionary')}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer"
          style={{
            backgroundColor: activePanel === 'dictionary' ? 'var(--accent-bg)' : 'transparent',
            borderColor: activePanel === 'dictionary' ? 'var(--accent)' : 'var(--border-color)',
            color: activePanel === 'dictionary' ? 'var(--accent-text)' : 'var(--text-primary)',
          }}
          title="Cari di kamus"
          aria-label="Kamus"
          aria-expanded={activePanel === 'dictionary'}
        >
          <BookA className="w-3.5 h-3.5" />
          <span>Kamus</span>
        </button>

        <button
          type="button"
          onClick={() => togglePanel('translate')}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer"
          style={{
            backgroundColor: activePanel === 'translate' ? 'var(--accent-bg)' : 'transparent',
            borderColor: activePanel === 'translate' ? 'var(--accent)' : 'var(--border-color)',
            color: activePanel === 'translate' ? 'var(--accent-text)' : 'var(--text-primary)',
          }}
          title="Terjemahkan teks"
          aria-label="Terjemahan"
          aria-expanded={activePanel === 'translate'}
        >
          <Languages className="w-3.5 h-3.5" />
          <span>Terjemahan</span>
        </button>

        <button
          type="button"
          onClick={() => togglePanel('share')}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer"
          style={{
            backgroundColor: activePanel === 'share' ? 'var(--accent-bg)' : 'transparent',
            borderColor: activePanel === 'share' ? 'var(--accent)' : 'var(--border-color)',
            color: activePanel === 'share' ? 'var(--accent-text)' : 'var(--text-primary)',
          }}
          title="Bagikan kutipan"
          aria-label="Bagikan teks"
          aria-expanded={activePanel === 'share'}
        >
          <Share2 className="w-3.5 h-3.5" />
          <span>Bagikan</span>
        </button>

        <button
          type="button"
          onClick={() => togglePanel('speech')}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer"
          style={{
            backgroundColor:
              activePanel === 'speech' || speechStatus === 'speaking' || speechStatus === 'paused'
                ? 'var(--accent-bg)'
                : 'transparent',
            borderColor:
              activePanel === 'speech' || speechStatus === 'speaking' || speechStatus === 'paused'
                ? 'var(--accent)'
                : 'var(--border-color)',
            color:
              activePanel === 'speech' || speechStatus === 'speaking' || speechStatus === 'paused'
                ? 'var(--accent-text)'
                : 'var(--text-primary)',
          }}
          title="Baca Nyaring bagian terpilih"
          aria-label="Baca Nyaring"
          aria-expanded={activePanel === 'speech'}
        >
          <Volume2 className="w-3.5 h-3.5" />
          <span>Baca Nyaring</span>
        </button>
      </div>

      {/* Note editor */}
      {activePanel === 'note' && (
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

      {/* Dictionary Panel (requires explicit network permission) */}
      {activePanel === 'dictionary' && (
        <div
          className="mt-2.5 pt-2.5 border-t space-y-2 text-xs"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold">Kamus Kata ({primaryWord || '—'})</span>
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold"
              style={{
                backgroundColor: isOnline ? 'var(--accent-bg)' : 'rgba(239,68,68,0.12)',
                color: isOnline ? 'var(--accent-text)' : '#ef4444',
              }}
            >
              {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
              {isOnline ? 'Butuh Jaringan' : 'Offline'}
            </span>
          </div>

          {!dictPermissionGranted ? (
            <div
              className="p-2.5 rounded-xl border space-y-2"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}
            >
              <p className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Pencarian kamus memerlukan koneksi internet untuk mengirim kata{' '}
                <strong style={{ color: 'var(--text-primary)' }}>“{primaryWord || quote}”</strong>{' '}
                ke <em>dictionaryapi.dev</em>. Tidak ada data lain yang dikirim.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActivePanel('none')}
                  className="px-2.5 py-1 rounded-lg border font-semibold cursor-pointer"
                  style={{ borderColor: 'var(--border-color)' }}
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={!isOnline || !primaryWord}
                  onClick={() => handleRunDictionary(true)}
                  className="px-3 py-1 rounded-lg text-white font-bold disabled:opacity-50 cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  Izinkan & Cari
                </button>
              </div>
            </div>
          ) : dictLoading ? (
            <div className="flex items-center gap-2 py-2" style={{ color: 'var(--text-secondary)' }}>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Mencari arti kata...</span>
            </div>
          ) : dictError ? (
            <p className="text-red-500">{dictError}</p>
          ) : dictResult ? (
            <div className="space-y-1.5">
              <div className="flex items-baseline gap-2">
                <span className="font-bold text-sm">{dictResult.word}</span>
                {dictResult.phonetic && (
                  <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {dictResult.phonetic}
                  </span>
                )}
              </div>
              <ul className="space-y-1 list-disc pl-4">
                {dictResult.definitions.map((d, i) => (
                  <li key={i}>
                    <span className="italic font-semibold mr-1" style={{ color: 'var(--accent-text)' }}>
                      [{d.partOfSpeech}]
                    </span>
                    <span>{d.definition}</span>
                    {d.example && (
                      <p className="text-[11px] italic mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        “{d.example}”
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}

      {/* Translation Panel (requires explicit network permission) */}
      {activePanel === 'translate' && (
        <div
          className="mt-2.5 pt-2.5 border-t space-y-2 text-xs"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <select
              aria-label="Arah terjemahan"
              value={langPair}
              onChange={(e) => {
                const nextPair = e.target.value as TranslationLangPair;
                setLangPair(nextPair);
                if (translatePermissionGranted) {
                  handleRunTranslation(nextPair, true);
                }
              }}
              className="px-2 py-1 rounded-lg border text-xs font-semibold"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="en|id">Inggris → Indonesia</option>
              <option value="id|en">Indonesia → Inggris</option>
            </select>

            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold"
              style={{
                backgroundColor: isOnline ? 'var(--accent-bg)' : 'rgba(239,68,68,0.12)',
                color: isOnline ? 'var(--accent-text)' : '#ef4444',
              }}
            >
              {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
              {isOnline ? 'Butuh Jaringan' : 'Offline'}
            </span>
          </div>

          {!translatePermissionGranted ? (
            <div
              className="p-2.5 rounded-xl border space-y-2"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}
            >
              <p className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Terjemahan memerlukan koneksi internet untuk mengirim kutipan terpilih (maks. 500 karakter) ke layanan{' '}
                <em>MyMemory</em>. Izinkan pengiriman teks ini?
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActivePanel('none')}
                  className="px-2.5 py-1 rounded-lg border font-semibold cursor-pointer"
                  style={{ borderColor: 'var(--border-color)' }}
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => handleRunTranslation(langPair, true)}
                  className="px-3 py-1 rounded-lg text-white font-bold disabled:opacity-50 cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  Izinkan & Terjemahkan
                </button>
              </div>
            </div>
          ) : translateLoading ? (
            <div className="flex items-center gap-2 py-2" style={{ color: 'var(--text-secondary)' }}>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Menerjemahkan...</span>
            </div>
          ) : translateError ? (
            <p className="text-red-500">{translateError}</p>
          ) : translateResult ? (
            <div
              className="p-2.5 rounded-xl border space-y-1.5"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}
            >
              <p className="leading-relaxed font-medium">{translateResult.translatedText}</p>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(translateResult.translatedText);
                    goeyToast.success('Terjemahan disalin');
                  }}
                  className="text-[11px] font-bold hover:underline cursor-pointer"
                  style={{ color: 'var(--accent-text)' }}
                >
                  Salin Terjemahan
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Share Snippet Preview Panel */}
      {activePanel === 'share' && (
        <div
          className="mt-2.5 pt-2.5 border-t space-y-2 text-xs"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold">Pratinjau Bagikan Teks</span>
            <label className="flex items-center gap-1.5 cursor-pointer text-[11px]">
              <input
                type="checkbox"
                checked={includeAttribution}
                onChange={(e) => setIncludeAttribution(e.target.checked)}
              />
              <span>Sertakan sumber buku</span>
            </label>
          </div>
          <pre
            className="whitespace-pre-wrap break-words p-2.5 rounded-xl border text-[11px] font-sans leading-relaxed"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-color)',
              color: 'var(--text-primary)',
            }}
          >
            {sharePreviewText}
          </pre>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsQuoteCardOpen(true)}
              className="px-3 py-1.5 rounded-lg border font-semibold cursor-pointer"
              style={{ borderColor: 'var(--border-color)' }}
            >
              Kartu Kutipan
            </button>
            <button
              type="button"
              onClick={handleCopyShareSnippet}
              className="px-3 py-1.5 rounded-lg border font-semibold cursor-pointer"
              style={{ borderColor: 'var(--border-color)' }}
            >
              Salin Kutipan
            </button>
            <button
              type="button"
              onClick={handleNativeShare}
              className="px-3 py-1.5 rounded-lg text-white font-bold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              Bagikan
            </button>
          </div>
        </div>
      )}

      {/* Read Aloud (TTS) Panel */}
      {activePanel === 'speech' && (
        <div
          className="mt-2.5 pt-2.5 border-t space-y-2 text-xs"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold">Baca Nyaring (Offline Perangkat)</span>
            <select
              aria-label="Kecepatan Baca Nyaring"
              value={speechRate}
              onChange={(e) => setSpeechRate(Number(e.target.value))}
              className="px-2 py-1 rounded-lg border text-xs font-semibold"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <option value={0.8}>0.8x</option>
              <option value={1.0}>1.0x</option>
              <option value={1.25}>1.25x</option>
              <option value={1.5}>1.5x</option>
            </select>
          </div>

          {!readerSpeech.isSupported() ? (
            <p className="text-amber-600 dark:text-amber-400">
              Fitur Baca Nyaring (Web Speech API) tidak didukung di browser ini.
            </p>
          ) : voiceCount === 0 ? (
            <p className="text-amber-600 dark:text-amber-400">
              Tidak ada suara Text-to-Speech yang tersedia di perangkat atau browser ini. Aktifkan paket suara sistem jika ingin menggunakan Baca Nyaring.
            </p>
          ) : null}

          {speechError && <p className="text-red-500">{speechError}</p>}

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={!readerSpeech.isSupported() || voiceCount === 0}
              onClick={() => {
                setSpeechError(null);
                readerSpeech.start(
                  { text: quote, rate: speechRate },
                  {
                    onStatusChange: setSpeechStatus,
                    onError: setSpeechError,
                  }
                );
              }}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-white font-bold disabled:opacity-50 cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Play className="w-3 h-3" />
              <span>Mulai</span>
            </button>

            <button
              type="button"
              disabled={speechStatus !== 'speaking'}
              onClick={() => readerSpeech.pause({ onStatusChange: setSpeechStatus })}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-semibold disabled:opacity-40 cursor-pointer"
              style={{ borderColor: 'var(--border-color)' }}
            >
              <Pause className="w-3 h-3" />
              <span>Jeda</span>
            </button>

            <button
              type="button"
              disabled={speechStatus !== 'paused'}
              onClick={() => readerSpeech.resume({ onStatusChange: setSpeechStatus })}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-semibold disabled:opacity-40 cursor-pointer"
              style={{ borderColor: 'var(--border-color)' }}
            >
              <Play className="w-3 h-3" />
              <span>Lanjut</span>
            </button>

            <button
              type="button"
              disabled={speechStatus === 'idle' || speechStatus === 'unsupported'}
              onClick={() => readerSpeech.stop({ onStatusChange: setSpeechStatus })}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-semibold disabled:opacity-40 cursor-pointer"
              style={{ borderColor: 'var(--border-color)' }}
            >
              <Square className="w-3 h-3" />
              <span>Berhenti</span>
            </button>
          </div>
        </div>
      )}

      <QuoteCardModal
        isOpen={isQuoteCardOpen}
        cardInput={
          isQuoteCardOpen
            ? {
                quote,
                note: noteText.trim() || undefined,
                bookTitle: includeAttribution ? bookTitle : undefined,
                author: includeAttribution ? author : undefined,
                sourceLabel: includeAttribution ? locationLabel : undefined,
              }
            : null
        }
        onClose={() => setIsQuoteCardOpen(false)}
      />
    </div>
  );
}
