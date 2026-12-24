import type { PageTurnAnimation } from '@/types/book';

export interface BookEdges {
  leftEdgePx: number;
  rightEdgePx: number;
  totalEdgePx: number;
}

export interface CurlFrameGeometry {
  t: number;
  clipOver: string;
  clipBack: string;
  backMatrix: string;
  shadeAngleDeg: number;
  shadeFoldPx: number;
  backAngleDeg: number;
  backFoldPx: number;
  shadeOpacity: number;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/**
 * Computes dynamic left/right paper stack thickness based on reading progress
 * and book length, constrained to compact mobile-friendly widths (8-14px on mobile).
 */
export function computeDynamicBookEdges(
  progressRatio: number,
  totalItems: number,
  viewportWidth = 390,
  isRtl = false
): BookEdges {
  const safeTotalItems = Number.isFinite(totalItems) ? Math.max(1, totalItems) : 1;
  const isMobile = viewportWidth <= 640;

  // Scale total stack thickness between 8..14px on mobile (10..18px on desktop)
  const minTotal = isMobile ? 8 : 10;
  const maxTotal = isMobile ? 14 : 18;
  const thicknessFactor =
    safeTotalItems <= 1 ? 0 : Math.min(1, Math.log10(safeTotalItems) / 2.4);
  const totalEdgePx = Math.round(minTotal + (maxTotal - minTotal) * thicknessFactor);

  if (safeTotalItems <= 1) {
    const half = Math.floor(totalEdgePx / 2);
    return {
      leftEdgePx: half,
      rightEdgePx: totalEdgePx - half,
      totalEdgePx,
    };
  }

  const minSide = 2;
  const distributable = Math.max(0, totalEdgePx - minSide * 2);
  const clamped = clamp01(progressRatio);

  let leftEdgePx = minSide + Math.round(distributable * clamped);
  let rightEdgePx = totalEdgePx - leftEdgePx;

  if (isRtl) {
    const temp = leftEdgePx;
    leftEdgePx = rightEdgePx;
    rightEdgePx = temp;
  }

  return { leftEdgePx, rightEdgePx, totalEdgePx };
}

/**
 * Computes interactive page-curl polygon clips, mirror matrix, and fold shadow
 * following pointer/finger position (mirrors LuminaRead-Book.html physics).
 */
export function computeCurlFrame(
  progress: number,
  dir: 1 | -1,
  yLevel: number,
  width: number,
  height: number
): CurlFrameGeometry {
  const p = clamp01(progress);
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const safeY = clamp01(yLevel);

  const t = dir === 1 ? p : 1 - p;
  const slope = (0.5 - safeY) * 0.52 * Math.sin(Math.PI * t);
  const c = safeW * (1 - t) - (slope * safeH) / 2;
  const denom = 1 + slope * slope;
  const m = (1 - slope * slope) / denom;
  const n = (2 * slope) / denom;

  const topX = c.toFixed(2);
  const bottomX = (c + slope * safeH).toFixed(2);

  const clipOver = `polygon(0 0,${topX}px 0,${bottomX}px 100%,0 100%)`;
  const clipBack = `polygon(${topX}px 0,100% 0,100% 100%,${bottomX}px 100%)`;
  const tx = ((2 * c) / denom).toFixed(2);
  const ty = (-n * c).toFixed(2);
  const backMatrix = `matrix(${(-m).toFixed(5)},${n.toFixed(5)},${n.toFixed(5)},${m.toFixed(5)},${tx},${ty})`;

  const angle = Math.atan(slope);
  const cs = Math.cos(angle);
  const sn = Math.sin(angle);
  const mid = (safeW * cs + safeH * Math.abs(sn)) / 2;

  const shadeAngleDeg = Number((90 - (angle * 180) / Math.PI).toFixed(2));
  const backAngleDeg = Number((270 - (angle * 180) / Math.PI).toFixed(2));
  const shadeFoldPx = Number((mid + (0.5 - t) * safeW * cs).toFixed(2));
  const backFoldPx = Number((mid - (0.5 - t) * safeW * cs).toFixed(2));
  const shadeOpacity = Number(Math.min(1, Math.sin(t * Math.PI) * 5).toFixed(3));

  return {
    t,
    clipOver,
    clipBack,
    backMatrix,
    shadeAngleDeg,
    shadeFoldPx,
    backAngleDeg,
    backFoldPx,
    shadeOpacity,
  };
}

/**
 * Determines whether a released curl/slide gesture should commit the page turn
 * or snap back to the original page.
 */
export function shouldCommitCurl(progress: number, velocityPxPerMs: number): boolean {
  const p = clamp01(progress);
  return p > 0.33 || (p > 0.065 && velocityPxPerMs > 0.5);
}

/**
 * Monitors animation frame intervals and steps down session visual effects
 * on low-end devices when repeated turns drop below ~30fps (p95 > 33ms),
 * without altering the user's persisted preference.
 */
export class AdaptivePerformanceGuard {
  private slowTurnStreak = 0;
  private downgradedTo: PageTurnAnimation | null = null;

  public recordTurnFrameIntervals(intervalsMs: number[], requested: PageTurnAnimation): PageTurnAnimation {
    if (requested === 'none' || intervalsMs.length < 3) {
      return this.getEffectiveMode(requested);
    }

    const sorted = [...intervalsMs].sort((a, b) => a - b);
    const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    const p95 = sorted[p95Idx];

    if (p95 > 33) {
      this.slowTurnStreak += 1;
      if (this.slowTurnStreak >= 2) {
        const current = this.getEffectiveMode(requested);
        if (current === 'curl') {
          this.downgradedTo = 'slide';
        } else if (current === 'slide') {
          this.downgradedTo = 'none';
        }
        this.slowTurnStreak = 0;
      }
    } else {
      this.slowTurnStreak = 0;
    }

    return this.getEffectiveMode(requested);
  }

  public getEffectiveMode(requested: PageTurnAnimation): PageTurnAnimation {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return 'none';
    }
    if (this.downgradedTo === 'none') return 'none';
    if (this.downgradedTo === 'slide' && requested === 'curl') return 'slide';
    return requested;
  }

  public reset(): void {
    this.slowTurnStreak = 0;
    this.downgradedTo = null;
  }
}
