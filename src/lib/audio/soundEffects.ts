/**
 * Reusable single-instance audio player for realistic paper page-turn sound.
 * Uses local asset `/audio/page-turn.mp3` (cached offline by Service Worker)
 * with cooldown to prevent overlapping playback on rapid taps.
 */
let sharedAudio: HTMLAudioElement | null = null;
let lastPlayTimestamp = -Infinity;
const SOUND_COOLDOWN_MS = 180;

function getSharedAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedAudio) {
    sharedAudio = new Audio('/audio/page-turn.mp3');
    sharedAudio.preload = 'auto';
    sharedAudio.volume = 0.65;
  }
  return sharedAudio;
}

/**
 * Warms up the shared audio element after user gesture without forcing playback.
 */
export function preparePageTurnSound(): void {
  const audio = getSharedAudio();
  if (audio && audio.readyState === 0) {
    try {
      audio.load();
    } catch {
      // Ignore load errors on restricted environments
    }
  }
}

/**
 * Plays a single paper rustle sound if cooldown has elapsed.
 * Never throws or blocks page navigation if playback is rejected or offline asset fails.
 */
export function playPageTurnSound(): void {
  try {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - lastPlayTimestamp < SOUND_COOLDOWN_MS) return;

    const audio = getSharedAudio();
    if (!audio) return;

    lastPlayTimestamp = now;
    audio.currentTime = 0;
    const playResult = audio.play();
    if (playResult && typeof playResult.catch === 'function') {
      playResult.catch(() => {
        // Autoplay policy or missing asset must never block navigation
      });
    }
  } catch {
    // Ignore audio errors
  }
}
