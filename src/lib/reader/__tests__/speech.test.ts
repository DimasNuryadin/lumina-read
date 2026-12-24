import { describe, expect, it, vi } from 'vitest';
import {
  createSpeechController,
  type SpeechSynthesisLike,
  type SpeechSynthesisUtteranceLike,
} from '../speech';

function createMockUtterance(text: string): SpeechSynthesisUtteranceLike {
  return {
    text,
    lang: 'id-ID',
    rate: 1,
    voice: null,
    onend: null,
    onerror: null,
  };
}

describe('L3b Read Aloud (Speech Controller)', () => {
  it('explains clearly when speech synthesis or system voices are unavailable', () => {
    const unsupported = createSpeechController({ getSynthesis: () => null });
    expect(unsupported.isSupported()).toBe(false);
    expect(unsupported.getStatus()).toBe('unsupported');

    const noVoicesSynth: SpeechSynthesisLike = {
      getVoices: () => [],
      speak: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      cancel: vi.fn(),
    };
    const noVoices = createSpeechController({
      getSynthesis: () => noVoicesSynth,
      createUtterance: createMockUtterance,
    });
    const onError = vi.fn();
    const started = noVoices.start({ text: 'Halo dunia' }, { onError });

    expect(started).toBe(false);
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('tidak tersedia'));
    expect(noVoicesSynth.speak).not.toHaveBeenCalled();
  });

  it('supports start -> pause -> resume -> stop and cancels prior speech to prevent double audio', () => {
    const utterances: SpeechSynthesisUtteranceLike[] = [];
    const synth: SpeechSynthesisLike = {
      getVoices: () => [{ name: 'Indonesian', lang: 'id-ID', voiceURI: 'id-1' }],
      speak: vi.fn((u) => utterances.push(u)),
      pause: vi.fn(),
      resume: vi.fn(),
      cancel: vi.fn(),
    };

    const controller = createSpeechController({
      getSynthesis: () => synth,
      createUtterance: createMockUtterance,
    });

    const statuses: string[] = [];
    const started = controller.start(
      { text: 'Paragraf pertama.', rate: 1.25 },
      { onStatusChange: (s) => statuses.push(s) }
    );
    expect(started).toBe(true);
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(synth.speak).toHaveBeenCalledTimes(1);
    expect(utterances[0]?.rate).toBe(1.25);

    controller.pause({ onStatusChange: (s) => statuses.push(s) });
    expect(synth.pause).toHaveBeenCalledTimes(1);

    controller.resume({ onStatusChange: (s) => statuses.push(s) });
    expect(synth.resume).toHaveBeenCalledTimes(1);

    // Starting a new selection must cancel previous speech first
    controller.start({ text: 'Paragraf kedua.' });
    expect(synth.cancel).toHaveBeenCalledTimes(2);
    expect(synth.speak).toHaveBeenCalledTimes(2);

    // Stopping (e.g. when switching books) resets status to idle
    controller.stop({ onStatusChange: (s) => statuses.push(s) });
    expect(synth.cancel).toHaveBeenCalledTimes(3);
    expect(controller.getStatus()).toBe('idle');
    expect(statuses).toEqual(['speaking', 'paused', 'speaking', 'idle']);
  });
});
