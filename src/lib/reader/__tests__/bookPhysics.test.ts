import { describe, expect, it } from 'vitest';
import {
  AdaptivePerformanceGuard,
  computeCurlFrame,
  computeDynamicBookEdges,
  shouldCommitCurl,
} from '@/lib/reader/bookPhysics';

describe('P4b Dynamic Book Edges & Curl Physics', () => {
  it('computes mobile-bounded dynamic book thickness (8-14px) from start to end and handles 1-page & RTL', () => {
    // 200-page book on 390px mobile
    const start = computeDynamicBookEdges(0, 200, 390);
    expect(start.totalEdgePx).toBeGreaterThanOrEqual(8);
    expect(start.totalEdgePx).toBeLessThanOrEqual(14);
    expect(start.rightEdgePx).toBeGreaterThan(start.leftEdgePx);

    const mid = computeDynamicBookEdges(0.5, 200, 390);
    expect(Math.abs(mid.leftEdgePx - mid.rightEdgePx)).toBeLessThanOrEqual(2);

    const end = computeDynamicBookEdges(1, 200, 390);
    expect(end.leftEdgePx).toBeGreaterThan(end.rightEdgePx);
    expect(end.rightEdgePx).toBeGreaterThanOrEqual(2);

    // 1-page book stays balanced
    const single = computeDynamicBookEdges(0, 1, 390);
    expect(single.leftEdgePx).toBeGreaterThanOrEqual(2);
    expect(single.rightEdgePx).toBeGreaterThanOrEqual(2);

    // RTL mirrors LTR
    const rtlStart = computeDynamicBookEdges(0, 200, 390, true);
    expect(rtlStart.leftEdgePx).toBe(start.rightEdgePx);
    expect(rtlStart.rightEdgePx).toBe(start.leftEdgePx);
  });

  it('computes symmetrical curl geometry for forward and backward turns', () => {
    const fwdMid = computeCurlFrame(0.5, 1, 0.8, 360, 520);
    const bwdMid = computeCurlFrame(0.5, -1, 0.8, 360, 520);

    expect(fwdMid.t).toBe(0.5);
    expect(bwdMid.t).toBe(0.5);
    expect(fwdMid.clipOver).toContain('polygon(');
    expect(fwdMid.clipBack).toContain('polygon(');
    expect(fwdMid.backMatrix).toContain('matrix(');
    expect(fwdMid.shadeOpacity).toBeGreaterThan(0.5);

    const rest = computeCurlFrame(0, 1, 0.5, 360, 520);
    expect(rest.shadeOpacity).toBe(0);
  });

  it('commits or cancels curl based on drag threshold and flick velocity', () => {
    expect(shouldCommitCurl(0.4, 0.1)).toBe(true); // > 33%
    expect(shouldCommitCurl(0.1, 0.6)).toBe(true); // fast flick
    expect(shouldCommitCurl(0.2, 0.1)).toBe(false); // pulled back / slow -> cancel
    expect(shouldCommitCurl(0.02, 0.9)).toBe(false); // too short
  });

  it('steps down animation mode on repeated slow frames and stays curl on smooth 60fps', () => {
    const guard = new AdaptivePerformanceGuard();

    // Smooth 16ms frames keep 'curl'
    expect(guard.recordTurnFrameIntervals([16, 16, 17, 16], 'curl')).toBe('curl');

    // Two consecutive slow turns (>33ms p95) downgrade 'curl' -> 'slide'
    expect(guard.recordTurnFrameIntervals([16, 40, 45, 42], 'curl')).toBe('curl');
    expect(guard.recordTurnFrameIntervals([16, 38, 44, 41], 'curl')).toBe('slide');

    // Two more slow turns downgrade 'slide' -> 'none'
    expect(guard.recordTurnFrameIntervals([40, 42, 45, 41], 'curl')).toBe('slide');
    expect(guard.recordTurnFrameIntervals([40, 42, 45, 41], 'curl')).toBe('none');
  });
});
