export type SpeechStatus = 'idle' | 'speaking' | 'paused' | 'unsupported';

export interface SpeechVoiceInfo {
  name: string;
  lang: string;
  voiceURI?: string;
}

export interface SpeechSynthesisUtteranceLike {
  text: string;
  lang: string;
  rate: number;
  voice?: SpeechVoiceInfo | null;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
}

export interface SpeechSynthesisLike {
  speaking?: boolean;
  paused?: boolean;
  getVoices: () => SpeechVoiceInfo[];
  speak: (utterance: SpeechSynthesisUtteranceLike) => void;
  pause: () => void;
  resume: () => void;
  cancel: () => void;
}

export interface SpeechCallbacks {
  onStatusChange?: (status: SpeechStatus) => void;
  onError?: (message: string) => void;
}

export interface StartSpeechOptions {
  text: string;
  rate?: number;
  lang?: string;
  voiceURI?: string;
}

export interface SpeechController {
  isSupported: () => boolean;
  getVoices: () => SpeechVoiceInfo[];
  getStatus: () => SpeechStatus;
  start: (options: StartSpeechOptions, callbacks?: SpeechCallbacks) => boolean;
  pause: (callbacks?: SpeechCallbacks) => void;
  resume: (callbacks?: SpeechCallbacks) => void;
  stop: (callbacks?: SpeechCallbacks) => void;
}

function getDefaultSynthesis(): SpeechSynthesisLike | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return null;
  }
  return window.speechSynthesis as unknown as SpeechSynthesisLike;
}

function createDefaultUtterance(text: string): SpeechSynthesisUtteranceLike | null {
  if (typeof window === 'undefined' || typeof window.SpeechSynthesisUtterance === 'undefined') {
    return null;
  }
  return new window.SpeechSynthesisUtterance(text) as unknown as SpeechSynthesisUtteranceLike;
}

/**
 * Creates a single-stream speech controller that cancels any prior utterance
 * before starting a new one so switching selections or books never overlaps audio.
 */
export function createSpeechController(deps?: {
  getSynthesis?: () => SpeechSynthesisLike | null;
  createUtterance?: (text: string) => SpeechSynthesisUtteranceLike | null;
}): SpeechController {
  const resolveSynthesis = deps?.getSynthesis ?? getDefaultSynthesis;
  const resolveUtterance = deps?.createUtterance ?? createDefaultUtterance;

  let status: SpeechStatus = 'idle';
  let activeToken = 0;

  const setStatus = (next: SpeechStatus, callbacks?: SpeechCallbacks) => {
    status = next;
    callbacks?.onStatusChange?.(next);
  };

  return {
    isSupported: () => resolveSynthesis() !== null,

    getVoices: () => {
      const synth = resolveSynthesis();
      if (!synth) return [];
      try {
        return synth.getVoices() ?? [];
      } catch {
        return [];
      }
    },

    getStatus: () => (resolveSynthesis() === null ? 'unsupported' : status),

    start: (options, callbacks) => {
      const synth = resolveSynthesis();
      if (!synth) {
        setStatus('unsupported', callbacks);
        callbacks?.onError?.(
          'Baca Nyaring tidak didukung oleh browser atau perangkat ini.'
        );
        return false;
      }

      const cleanText = options.text.trim();
      if (!cleanText) {
        callbacks?.onError?.('Tidak ada teks terpilih untuk dibacakan.');
        return false;
      }

      const voices = synth.getVoices() ?? [];
      if (voices.length === 0) {
        setStatus('idle', callbacks);
        callbacks?.onError?.(
          'Suara Baca Nyaring tidak tersedia di perangkat/browser ini. Periksa pengaturan Text-to-Speech sistem Anda.'
        );
        return false;
      }

      const utterance = resolveUtterance(cleanText);
      if (!utterance) {
        setStatus('unsupported', callbacks);
        callbacks?.onError?.('Utterance Baca Nyaring tidak tersedia di browser ini.');
        return false;
      }

      // Always cancel any existing speech before starting to prevent double audio.
      activeToken += 1;
      const myToken = activeToken;
      try {
        synth.cancel();
      } catch {
        // Ignore browser-specific cancel quirks before speaking
      }

      const chosenVoice = options.voiceURI
        ? voices.find((v) => v.voiceURI === options.voiceURI || v.name === options.voiceURI)
        : voices.find((v) => v.lang?.toLowerCase().startsWith('id')) ??
          voices.find((v) => v.lang?.toLowerCase().startsWith('en')) ??
          voices[0];

      utterance.rate = Math.min(2, Math.max(0.5, options.rate ?? 1));
      utterance.lang = options.lang ?? chosenVoice?.lang ?? 'id-ID';
      if (chosenVoice) {
        utterance.voice = chosenVoice;
      }

      utterance.onend = () => {
        if (myToken !== activeToken) return;
        setStatus('idle', callbacks);
      };

      utterance.onerror = (event) => {
        if (myToken !== activeToken) return;
        setStatus('idle', callbacks);
        if (event?.error && event.error !== 'canceled' && event.error !== 'interrupted') {
          callbacks?.onError?.(`Gagal membacakan teks (${event.error}).`);
        }
      };

      setStatus('speaking', callbacks);
      synth.speak(utterance);
      return true;
    },

    pause: (callbacks) => {
      const synth = resolveSynthesis();
      if (!synth || status !== 'speaking') return;
      synth.pause();
      setStatus('paused', callbacks);
    },

    resume: (callbacks) => {
      const synth = resolveSynthesis();
      if (!synth || status !== 'paused') return;
      synth.resume();
      setStatus('speaking', callbacks);
    },

    stop: (callbacks) => {
      activeToken += 1;
      const synth = resolveSynthesis();
      if (synth) {
        try {
          synth.cancel();
        } catch {
          // Ignore cancel errors
        }
      }
      setStatus('idle', callbacks);
    },
  };
}

export const readerSpeech = createSpeechController();

export function stopReaderSpeech(): void {
  readerSpeech.stop();
}
