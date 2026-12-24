'use client';

import React, { useState } from 'react';
import {
  disableAndClearAiConfig,
  loadAiConfig,
  saveAiConfig,
  type AiAssistantConfig,
  type AiProviderId,
  type AiTextScope,
} from '@/lib/ai/aiAssistant';
import { goeyToast } from 'goey-toast';
import { Bot, ShieldOff, RotateCcw, X } from 'lucide-react';

interface AiSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfigChanged?: (config: AiAssistantConfig) => void;
}

export default function AiSettingsModal({
  isOpen,
  onClose,
  onConfigChanged,
}: AiSettingsModalProps) {
  const [config, setConfig] = useState<AiAssistantConfig>(() =>
    typeof window !== 'undefined'
      ? loadAiConfig()
      : {
          enabled: false,
          provider: 'gemini',
          apiKey: '',
          textScope: 'selection',
          monthlyCapUsd: 2.0,
          usedUsd: 0,
        }
  );

  if (!isOpen) return null;

  const updateAndSave = (next: AiAssistantConfig) => {
    setConfig(next);
    saveAiConfig(next);
    onConfigChanged?.(next);
  };

  const handleDisableAndClear = () => {
    const cleared = disableAndClearAiConfig();
    setConfig(cleared);
    onConfigChanged?.(cleared);
    goeyToast.info('Asisten AI dimatikan & kunci dihapus. Pembaca lokal tetap berjalan.');
  };

  const usagePercent =
    config.monthlyCapUsd > 0
      ? Math.min(100, Math.round((config.usedUsd / config.monthlyCapUsd) * 100))
      : 100;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Pengaturan Asisten AI Opsional"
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
              <h2 className="text-base font-bold">Asisten AI (Opsional)</h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Mati secara bawaan · Meminta izin sebelum mengirim teks · Ada batas biaya
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Pengaturan AI"
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {/* Master Enable/Disable Switch */}
          <div
            className="p-3.5 rounded-xl border flex items-center justify-between gap-3"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}
          >
            <div>
              <p className="font-bold text-sm">
                Status: {config.enabled ? 'Aktif (Dengan Izin)' : 'Nonaktif (Bawaan)'}
              </p>
              <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                Saat nonaktif, tidak ada permintaan AI yang dikirim. Pembaca lokal selalu berjalan.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={config.enabled}
              aria-label="Aktifkan atau nonaktifkan Asisten AI"
              onClick={() => updateAndSave({ ...config, enabled: !config.enabled })}
              className="px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer shrink-0"
              style={{
                backgroundColor: config.enabled ? 'var(--accent)' : 'var(--bg-surface)',
                borderColor: config.enabled ? 'var(--accent)' : 'var(--border-color)',
                color: config.enabled ? '#fff' : 'var(--text-primary)',
              }}
            >
              {config.enabled ? 'Aktif' : 'Nonaktif'}
            </button>
          </div>

          {/* Provider & API Key */}
          <div className="space-y-2">
            <label htmlFor="ai-provider-select" className="font-bold block">
              Penyedia AI
            </label>
            <select
              id="ai-provider-select"
              value={config.provider}
              onChange={(e) =>
                updateAndSave({ ...config, provider: e.target.value as AiProviderId })
              }
              className="w-full px-3 py-2 rounded-xl border"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="gemini">Google Gemini (API Key Anda)</option>
              <option value="openai">OpenAI (API Key Anda)</option>
              <option value="custom">Endpoint Kompatibel OpenAI (Lokal/Kustom)</option>
            </select>

            {config.provider === 'custom' && (
              <input
                type="url"
                value={config.customEndpoint ?? ''}
                onChange={(e) =>
                  updateAndSave({ ...config, customEndpoint: e.target.value })
                }
                aria-label="URL Endpoint AI Kustom"
                placeholder="https://.../v1/chat/completions"
                className="w-full px-3 py-2 rounded-xl border"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              />
            )}

            <input
              type="password"
              value={config.apiKey}
              onChange={(e) => updateAndSave({ ...config, apiKey: e.target.value })}
              aria-label="API Key Penyedia AI"
              placeholder="Masukkan API Key..."
              className="w-full px-3 py-2 rounded-xl border"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          {/* Text Scope */}
          <div className="space-y-1.5">
            <label htmlFor="ai-scope-select" className="font-bold block">
              Cakupan Teks yang Diizinkan
            </label>
            <select
              id="ai-scope-select"
              value={config.textScope}
              onChange={(e) =>
                updateAndSave({ ...config, textScope: e.target.value as AiTextScope })
              }
              className="w-full px-3 py-2 rounded-xl border"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="selection">Hanya Teks Terpilih (Lebih Hemat & Privat)</option>
              <option value="current-page">Teks Halaman / Bagian Aktif</option>
            </select>
          </div>

          {/* Cost Cap & Usage */}
          <div
            className="p-3.5 rounded-xl border space-y-2"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="ai-cap-input" className="font-bold">
                Batas Biaya Maksimal (USD)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="ai-cap-input"
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={config.monthlyCapUsd}
                  onChange={(e) =>
                    updateAndSave({
                      ...config,
                      monthlyCapUsd: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-20 px-2 py-1 rounded-lg border text-right font-mono"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-color)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => updateAndSave({ ...config, usedUsd: 0 })}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer"
                  style={{ borderColor: 'var(--border-color)' }}
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              </div>
            </div>

            <div className="flex justify-between text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              <span>Estimasi terpakai: ${config.usedUsd.toFixed(4)}</span>
              <span>Batas: ${config.monthlyCapUsd.toFixed(2)} ({usagePercent}%)</span>
            </div>
            <div className="w-full h-2 rounded-full overflow-hidden bg-black/10 dark:bg-white/10">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${usagePercent}%`,
                  backgroundColor: usagePercent >= 100 ? '#ef4444' : 'var(--accent)',
                }}
              />
            </div>
          </div>
        </div>

        <div
          className="px-5 py-3 border-t flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={handleDisableAndClear}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold text-red-500 hover:bg-red-500/10 cursor-pointer"
            style={{ borderColor: 'var(--border-color)' }}
          >
            <ShieldOff className="w-3.5 h-3.5" />
            <span>Matikan & Hapus Kunci</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
}
