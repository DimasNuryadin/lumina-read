export type TranslationLangPair = 'en|id' | 'id|en';

export interface DictionaryDefinition {
  partOfSpeech: string;
  definition: string;
  example?: string;
}

export interface DictionaryResult {
  word: string;
  phonetic?: string;
  definitions: DictionaryDefinition[];
  sourceName: string;
}

export interface TranslationResult {
  originalText: string;
  translatedText: string;
  langPair: TranslationLangPair;
  sourceName: string;
}

export interface ShareSnippetInput {
  quote: string;
  bookTitle?: string;
  author?: string;
  locationLabel?: string;
  includeAttribution?: boolean;
}

/**
 * Extracts a clean single lookup word from a selected quote for dictionary queries.
 */
export function extractPrimaryWord(quote: string): string {
  const tokens = quote
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/^[^\p{L}\p{N}'-]+|[^\p{L}\p{N}'-]+$/gu, ''))
    .filter(Boolean);

  return tokens[0] ?? '';
}

/**
 * Formats a selected quote for local preview, copy, or Web Share without auto-publishing.
 */
export function formatShareSnippet({
  quote,
  bookTitle,
  author,
  locationLabel,
  includeAttribution = true,
}: ShareSnippetInput): string {
  const cleanQuote = quote.trim();
  if (!includeAttribution) {
    return `“${cleanQuote}”`;
  }

  const metaParts: string[] = [];
  if (bookTitle?.trim()) metaParts.push(bookTitle.trim());
  if (author?.trim()) metaParts.push(author.trim());
  if (locationLabel?.trim()) metaParts.push(locationLabel.trim());

  if (metaParts.length === 0) {
    return `“${cleanQuote}”`;
  }

  return `“${cleanQuote}”\n— ${metaParts.join(' · ')}`;
}

export class StudyNetworkPermissionError extends Error {
  constructor(message = 'Izin pengiriman teks ke layanan jaringan belum diberikan.') {
    super(message);
    this.name = 'StudyNetworkPermissionError';
  }
}

export class StudyOfflineError extends Error {
  constructor(message = 'Perangkat sedang offline. Sambungkan internet untuk menggunakan fitur ini.') {
    super(message);
    this.name = 'StudyOfflineError';
  }
}

function ensureOnlineAndAllowed(hasPermission: boolean, isOnline: boolean): void {
  if (!hasPermission) {
    throw new StudyNetworkPermissionError();
  }
  if (!isOnline) {
    throw new StudyOfflineError();
  }
}

/**
 * Looks up a word in the Free Dictionary API only after explicit user permission.
 */
export async function lookupDictionaryWord(options: {
  word: string;
  hasPermission: boolean;
  isOnline?: boolean;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
}): Promise<DictionaryResult> {
  const isOnline =
    options.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
  ensureOnlineAndAllowed(options.hasPermission, isOnline);

  const cleanWord = extractPrimaryWord(options.word).toLowerCase();
  if (!cleanWord) {
    throw new Error('Tidak ada kata yang valid untuk dicari di kamus.');
  }

  const fetchImpl = options.fetchFn ?? fetch;
  const response = await fetchImpl(
    `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanWord)}`,
    { signal: options.signal }
  );

  if (!response.ok) {
    if (response.status === 404) {
      throw new Error(`Kata “${cleanWord}” tidak ditemukan di kamus bahasa Inggris.`);
    }
    throw new Error(`Gagal memuat kamus (HTTP ${response.status}).`);
  }

  const data = (await response.json()) as Array<{
    word?: string;
    phonetic?: string;
    phonetics?: Array<{ text?: string }>;
    meanings?: Array<{
      partOfSpeech?: string;
      definitions?: Array<{ definition?: string; example?: string }>;
    }>;
  }>;

  const entry = data?.[0];
  if (!entry) {
    throw new Error(`Kata “${cleanWord}” tidak ditemukan di kamus.`);
  }

  const phonetic =
    entry.phonetic || entry.phonetics?.find((p) => Boolean(p.text))?.text;

  const definitions: DictionaryDefinition[] = [];
  for (const meaning of entry.meanings ?? []) {
    for (const def of meaning.definitions ?? []) {
      if (def.definition) {
        definitions.push({
          partOfSpeech: meaning.partOfSpeech || 'umum',
          definition: def.definition,
          example: def.example,
        });
      }
      if (definitions.length >= 4) break;
    }
    if (definitions.length >= 4) break;
  }

  if (definitions.length === 0) {
    throw new Error(`Definisi untuk “${cleanWord}” tidak tersedia.`);
  }

  return {
    word: entry.word || cleanWord,
    phonetic,
    definitions,
    sourceName: 'Free Dictionary API (dictionaryapi.dev)',
  };
}

/**
 * Translates selected text via MyMemory API only after explicit user permission.
 */
export async function translateSelectedText(options: {
  text: string;
  langPair: TranslationLangPair;
  hasPermission: boolean;
  isOnline?: boolean;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
}): Promise<TranslationResult> {
  const isOnline =
    options.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
  ensureOnlineAndAllowed(options.hasPermission, isOnline);

  const cleanText = options.text.trim().slice(0, 500);
  if (!cleanText) {
    throw new Error('Tidak ada teks terpilih untuk diterjemahkan.');
  }

  const fetchImpl = options.fetchFn ?? fetch;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
    cleanText
  )}&langpair=${encodeURIComponent(options.langPair)}`;

  const response = await fetchImpl(url, { signal: options.signal });
  if (!response.ok) {
    throw new Error(`Gagal menghubungi layanan terjemahan (HTTP ${response.status}).`);
  }

  const data = (await response.json()) as {
    responseStatus?: number;
    responseData?: { translatedText?: string };
    responseDetails?: string;
  };

  const translated = data?.responseData?.translatedText?.trim();
  if (!translated || (data?.responseStatus && data.responseStatus >= 400)) {
    throw new Error(data?.responseDetails || 'Terjemahan tidak tersedia untuk teks ini.');
  }

  return {
    originalText: cleanText,
    translatedText: translated,
    langPair: options.langPair,
    sourceName: 'MyMemory Translation (api.mymemory.translated.net)',
  };
}
