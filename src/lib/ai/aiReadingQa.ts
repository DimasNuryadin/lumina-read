import type { NavigationTarget } from '@/types/book';
import type { StorageLike } from '@/lib/stats/readingTracker';
import {
  sendAiRequest,
  type AiAssistantConfig,
} from './aiAssistant';

export interface BookPassageChunk {
  id: string;
  locationLabel: string;
  text: string;
  target: NavigationTarget;
}

export interface AiCitation {
  id: string;
  locationLabel: string;
  excerpt: string;
  target: NavigationTarget;
}

export interface AiReadingAnswer {
  answer: string;
  hasSufficientEvidence: boolean;
  citations: AiCitation[];
  estimatedCostUsd: number;
  updatedConfig: AiAssistantConfig;
}

const STOPWORDS = new Set([
  'apa',
  'apakah',
  'siapa',
  'kapan',
  'dimana',
  'mengapa',
  'bagaimana',
  'yang',
  'dan',
  'atau',
  'dari',
  'untuk',
  'pada',
  'dalam',
  'adalah',
  'the',
  'and',
  'for',
  'with',
  'what',
  'when',
  'where',
  'how',
  'why',
  'is',
  'are',
]);

export function tokenizeQuery(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
}

/**
 * Ranks local book passage chunks by keyword overlap against the user's question.
 */
export function findRelevantPassages(
  chunks: BookPassageChunk[],
  question: string,
  maxPassages: number = 4
): BookPassageChunk[] {
  const tokens = tokenizeQuery(question);
  if (tokens.length === 0) return [];

  const scored = chunks
    .map((chunk) => {
      const lower = chunk.text.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (lower.includes(tok)) {
          score += 1;
        }
      }
      return { chunk, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, maxPassages).map((s) => s.chunk);
}

/**
 * Answers a reader question grounded strictly in provided book passages,
 * returning clickable chapter/page citations or stating clearly if evidence is insufficient.
 */
export async function askBookQuestionWithAi(options: {
  config: AiAssistantConfig;
  consentGranted: boolean;
  bookTitle: string;
  question: string;
  passages: BookPassageChunk[];
  isOnline?: boolean;
  signal?: AbortSignal;
  storage?: StorageLike | null;
  fetchFn?: typeof fetch;
}): Promise<AiReadingAnswer> {
  const relevant = findRelevantPassages(options.passages, options.question);

  if (relevant.length === 0) {
    return {
      answer:
        'Bukti dalam bagian bacaan yang tersedia belum cukup untuk menjawab pertanyaan ini. Coba buka halaman/bab terkait atau perluas cakupan bacaan.',
      hasSufficientEvidence: false,
      citations: [],
      estimatedCostUsd: 0,
      updatedConfig: options.config,
    };
  }

  const contextBlock = relevant
    .map((p, idx) => `[${idx + 1}] (${p.locationLabel}): ${p.text.slice(0, 900)}`)
    .join('\n\n');

  const systemPrompt =
    'Anda adalah asisten membaca LuminaRead. Jawab HANYA berdasarkan kutipan sumber berikut. Jika kutipan tidak cukup untuk menjawab, nyatakan dengan jujur bahwa bukti tidak cukup. Sertakan nomor rujukan [1], [2], dst.';
  const userPrompt = `Buku: ${options.bookTitle}\n\nSumber Bacaan:\n${contextBlock}\n\nPertanyaan: ${options.question}`;

  const aiRes = await sendAiRequest({
    config: options.config,
    consentGranted: options.consentGranted,
    systemPrompt,
    userPrompt,
    isOnline: options.isOnline,
    signal: options.signal,
    storage: options.storage,
    fetchFn: options.fetchFn,
  });

  const indicatesInsufficient = /tidak cukup|belum cukup|tidak disebutkan|tidak ditemukan/i.test(
    aiRes.text
  );

  return {
    answer: aiRes.text,
    hasSufficientEvidence: !indicatesInsufficient,
    citations: relevant.map((p) => ({
      id: p.id,
      locationLabel: p.locationLabel,
      excerpt: p.text.slice(0, 140),
      target: p.target,
    })),
    estimatedCostUsd: aiRes.estimatedCostUsd,
    updatedConfig: aiRes.updatedConfig,
  };
}

/**
 * Summarizes the provided book passages or highlights with source citations.
 */
export async function summarizeBookScopeWithAi(options: {
  config: AiAssistantConfig;
  consentGranted: boolean;
  bookTitle: string;
  passages: BookPassageChunk[];
  isOnline?: boolean;
  signal?: AbortSignal;
  storage?: StorageLike | null;
  fetchFn?: typeof fetch;
}): Promise<AiReadingAnswer> {
  const usable = options.passages.filter((p) => p.text.trim().length > 0).slice(0, 5);
  if (usable.length === 0) {
    return {
      answer: 'Belum ada teks bacaan atau sorotan yang cukup untuk diringkas.',
      hasSufficientEvidence: false,
      citations: [],
      estimatedCostUsd: 0,
      updatedConfig: options.config,
    };
  }

  const contextBlock = usable
    .map((p, idx) => `[${idx + 1}] (${p.locationLabel}): ${p.text.slice(0, 800)}`)
    .join('\n\n');

  const aiRes = await sendAiRequest({
    config: options.config,
    consentGranted: options.consentGranted,
    systemPrompt:
      'Ringkas poin utama bacaan berikut secara ringkas dalam bahasa Indonesia dan rujuk sumber [1], [2] dengan akurat.',
    userPrompt: `Buku: ${options.bookTitle}\n\nBagian:\n${contextBlock}`,
    isOnline: options.isOnline,
    signal: options.signal,
    storage: options.storage,
    fetchFn: options.fetchFn,
  });

  return {
    answer: aiRes.text,
    hasSufficientEvidence: true,
    citations: usable.map((p) => ({
      id: p.id,
      locationLabel: p.locationLabel,
      excerpt: p.text.slice(0, 140),
      target: p.target,
    })),
    estimatedCostUsd: aiRes.estimatedCostUsd,
    updatedConfig: aiRes.updatedConfig,
  };
}
