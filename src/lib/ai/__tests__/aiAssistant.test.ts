import { describe, expect, it, vi } from 'vitest';
import type { StorageLike } from '@/lib/stats/readingTracker';
import {
  AiBudgetExceededError,
  AiConsentDeniedError,
  AiDisabledError,
  DEFAULT_AI_CONFIG,
  disableAndClearAiConfig,
  loadAiConfig,
  saveAiConfig,
  sendAiRequest,
} from '../aiAssistant';

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };
}

describe('L8a Optional AI Assistant Controls, Consent & Cost Cap', () => {
  it('is disabled by default and blocks requests when disabled, unconsented, or over budget', async () => {
    const storage = createMemoryStorage();
    const initial = loadAiConfig(storage);
    expect(initial.enabled).toBe(false);
    expect(DEFAULT_AI_CONFIG.enabled).toBe(false);

    const fetchSpy = vi.fn();

    // 1. Disabled by default
    await expect(
      sendAiRequest({
        config: initial,
        consentGranted: true,
        systemPrompt: 'sys',
        userPrompt: 'hello',
        storage,
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).rejects.toBeInstanceOf(AiDisabledError);

    // 2. Enabled but consent denied
    await expect(
      sendAiRequest({
        config: { ...initial, enabled: true, apiKey: 'sk-test' },
        consentGranted: false,
        systemPrompt: 'sys',
        userPrompt: 'hello',
        storage,
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).rejects.toBeInstanceOf(AiConsentDeniedError);

    // 3. Enabled + consented but cost cap reached
    await expect(
      sendAiRequest({
        config: {
          ...initial,
          enabled: true,
          apiKey: 'sk-test',
          monthlyCapUsd: 1.0,
          usedUsd: 1.0,
        },
        consentGranted: true,
        systemPrompt: 'sys',
        userPrompt: 'hello',
        storage,
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).rejects.toBeInstanceOf(AiBudgetExceededError);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('sends request only when enabled, consented & within budget, tracks cost, and clears on disable', async () => {
    const storage = createMemoryStorage();
    const config = {
      ...DEFAULT_AI_CONFIG,
      enabled: true,
      provider: 'openai' as const,
      apiKey: 'sk-valid',
      monthlyCapUsd: 2.0,
      usedUsd: 0,
    };
    saveAiConfig(config, storage);

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: 'Ringkasan singkat.' } }],
      }),
    });

    const result = await sendAiRequest({
      config,
      consentGranted: true,
      systemPrompt: 'Ringkas',
      userPrompt: 'Teks contoh',
      isOnline: true,
      storage,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.text).toBe('Ringkasan singkat.');
    expect(result.estimatedCostUsd).toBeGreaterThan(0);
    expect(result.updatedConfig.usedUsd).toBe(result.estimatedCostUsd);

    const cleared = disableAndClearAiConfig(storage);
    expect(cleared.enabled).toBe(false);
    expect(cleared.apiKey).toBe('');
    expect(loadAiConfig(storage).enabled).toBe(false);
  });
});
