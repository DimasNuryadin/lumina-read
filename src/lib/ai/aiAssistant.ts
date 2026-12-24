import type { StorageLike } from '@/lib/stats/readingTracker';

export type AiProviderId = 'gemini' | 'openai' | 'custom';
export type AiTextScope = 'selection' | 'current-page';

export interface AiAssistantConfig {
  enabled: boolean; // Always false by default
  provider: AiProviderId;
  apiKey: string;
  customEndpoint?: string;
  model?: string;
  textScope: AiTextScope;
  monthlyCapUsd: number;
  usedUsd: number;
}

export const DEFAULT_AI_CONFIG: AiAssistantConfig = {
  enabled: false,
  provider: 'gemini',
  apiKey: '',
  textScope: 'selection',
  monthlyCapUsd: 2.0,
  usedUsd: 0,
};

const AI_CONFIG_KEY = 'luminaread_ai_config';

export class AiDisabledError extends Error {
  constructor(message = 'Asisten AI dalam keadaan nonaktif. Aktifkan secara eksplisit di Pengaturan AI.') {
    super(message);
    this.name = 'AiDisabledError';
  }
}

export class AiConsentDeniedError extends Error {
  constructor(message = 'Persetujuan pengiriman teks ke penyedia AI belum diberikan.') {
    super(message);
    this.name = 'AiConsentDeniedError';
  }
}

export class AiBudgetExceededError extends Error {
  constructor(message = 'Batas biaya Asisten AI telah tercapai. Pembaca lokal tetap berjalan normal.') {
    super(message);
    this.name = 'AiBudgetExceededError';
  }
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage;
}

export function loadAiConfig(storage?: StorageLike | null): AiAssistantConfig {
  const s = storage ?? getDefaultStorage();
  if (!s) return { ...DEFAULT_AI_CONFIG };
  try {
    const raw = s.getItem(AI_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_AI_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AiAssistantConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      provider:
        parsed.provider === 'openai' || parsed.provider === 'custom'
          ? parsed.provider
          : 'gemini',
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      customEndpoint:
        typeof parsed.customEndpoint === 'string' ? parsed.customEndpoint : undefined,
      model: typeof parsed.model === 'string' ? parsed.model : undefined,
      textScope: parsed.textScope === 'current-page' ? 'current-page' : 'selection',
      monthlyCapUsd:
        typeof parsed.monthlyCapUsd === 'number' && parsed.monthlyCapUsd >= 0
          ? parsed.monthlyCapUsd
          : DEFAULT_AI_CONFIG.monthlyCapUsd,
      usedUsd:
        typeof parsed.usedUsd === 'number' && parsed.usedUsd >= 0 ? parsed.usedUsd : 0,
    };
  } catch {
    return { ...DEFAULT_AI_CONFIG };
  }
}

export function saveAiConfig(
  config: AiAssistantConfig,
  storage?: StorageLike | null
): void {
  const s = storage ?? getDefaultStorage();
  if (!s) return;
  s.setItem(AI_CONFIG_KEY, JSON.stringify(config));
}

export function disableAndClearAiConfig(storage?: StorageLike | null): AiAssistantConfig {
  const s = storage ?? getDefaultStorage();
  if (s) s.removeItem(AI_CONFIG_KEY);
  return { ...DEFAULT_AI_CONFIG };
}

/**
 * Estimates micro-request USD cost conservatively from character length.
 */
export function estimateAiRequestCostUsd(promptChars: number): number {
  const tokensApprox = Math.max(100, Math.ceil(promptChars / 4) + 250);
  return Number(((tokensApprox / 1000) * 0.002).toFixed(4));
}

/**
 * Enforces all L8a privacy & cost guards before any AI network call is made.
 */
export function assertAiRequestAllowed(options: {
  config: AiAssistantConfig;
  consentGranted: boolean;
  isOnline?: boolean;
  estimatedCostUsd?: number;
}): void {
  const { config, consentGranted } = options;
  if (!config.enabled) {
    throw new AiDisabledError();
  }
  if (!consentGranted) {
    throw new AiConsentDeniedError();
  }
  const isOnline =
    options.isOnline ??
    (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
      ? navigator.onLine
      : true);
  if (!isOnline) {
    throw new Error('Perangkat sedang offline. Pembaca lokal tetap berjalan tanpa AI.');
  }
  if (!config.apiKey.trim()) {
    throw new Error('API Key penyedia AI belum diisi.');
  }
  const est = options.estimatedCostUsd ?? 0.001;
  if (config.usedUsd >= config.monthlyCapUsd || config.usedUsd + est > config.monthlyCapUsd) {
    throw new AiBudgetExceededError();
  }
}

/**
 * Sends a gated AI completion request only when enabled, consented, online, and within budget.
 */
export async function sendAiRequest(options: {
  config: AiAssistantConfig;
  consentGranted: boolean;
  systemPrompt: string;
  userPrompt: string;
  isOnline?: boolean;
  signal?: AbortSignal;
  storage?: StorageLike | null;
  fetchFn?: typeof fetch;
}): Promise<{ text: string; estimatedCostUsd: number; updatedConfig: AiAssistantConfig }> {
  const estimatedCostUsd = estimateAiRequestCostUsd(
    options.systemPrompt.length + options.userPrompt.length
  );

  assertAiRequestAllowed({
    config: options.config,
    consentGranted: options.consentGranted,
    isOnline: options.isOnline,
    estimatedCostUsd,
  });

  const fetchImpl = options.fetchFn ?? fetch;
  const { config } = options;
  let answerText = '';

  if (config.provider === 'gemini') {
    const model = config.model?.trim() || 'gemini-2.0-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(config.apiKey.trim())}`;
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: `${options.systemPrompt}\n\n${options.userPrompt}` }],
          },
        ],
      }),
      signal: options.signal,
    });
    if (!res.ok) {
      throw new Error(`Permintaan Gemini gagal (HTTP ${res.status}).`);
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    answerText = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
  } else {
    const endpoint =
      config.provider === 'custom' && config.customEndpoint?.trim()
        ? config.customEndpoint.trim()
        : 'https://api.openai.com/v1/chat/completions';
    const model = config.model?.trim() || 'gpt-4o-mini';
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: options.systemPrompt },
          { role: 'user', content: options.userPrompt },
        ],
      }),
      signal: options.signal,
    });
    if (!res.ok) {
      throw new Error(`Permintaan AI gagal (HTTP ${res.status}).`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    answerText = data.choices?.[0]?.message?.content?.trim() || '';
  }

  const updatedConfig: AiAssistantConfig = {
    ...config,
    usedUsd: Number((config.usedUsd + estimatedCostUsd).toFixed(4)),
  };
  saveAiConfig(updatedConfig, options.storage);

  return {
    text: answerText,
    estimatedCostUsd,
    updatedConfig,
  };
}
