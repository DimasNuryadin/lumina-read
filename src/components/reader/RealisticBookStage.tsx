'use client';

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import type { PageTurnAnimation, ReaderTheme } from '@/types/book';
import {
  AdaptivePerformanceGuard,
  clamp01,
  computeCurlFrame,
  computeDynamicBookEdges,
  shouldCommitCurl,
} from '@/lib/reader/bookPhysics';
import { playPageTurnSound, preparePageTurnSound } from '@/lib/audio/soundEffects';

export interface RealisticBookStageHandle {
  triggerTurn: (dir: 1 | -1) => void;
}

interface RealisticBookStageProps {
  theme: ReaderTheme;
  animationMode: PageTurnAnimation;
  soundEnabled: boolean;
  progressRatio: number;
  totalItems: number;
  canTurnNext: boolean;
  canTurnPrev: boolean;
  isInteractionBlocked?: boolean;
  onCommitTurn: (dir: 1 | -1) => void;
  /** Optional lightweight preview image URL (e.g. cached target page) for curl/slide */
  prepareTurnPreview?: (dir: 1 | -1) => Promise<string | null> | string | null;
  /** Optional current page snapshot URL for smooth curl/slide overlay */
  captureCurrentSnapshot?: () => string | null;
  children: React.ReactNode;
}

interface GestureState {
  pointerId: number;
  startX: number;
  startY: number;
  yLevel: number;
  width: number;
  height: number;
  startTime: number;
  dir: 1 | -1 | 0;
  progress: number;
  active: boolean;
  snapshotUrl: string | null;
  previewUrl: string | null;
}

const RealisticBookStage = forwardRef<RealisticBookStageHandle, RealisticBookStageProps>(
  function RealisticBookStage(
    {
      theme,
      animationMode,
      soundEnabled,
      progressRatio,
      totalItems,
      canTurnNext,
      canTurnPrev,
      isInteractionBlocked = false,
      onCommitTurn,
      prepareTurnPreview,
      captureCurrentSnapshot,
      children,
    },
    ref
  ) {
    const sheetsRef = useRef<HTMLDivElement>(null);
    const gestureRef = useRef<GestureState | null>(null);
    const rafRef = useRef<number>(0);
    const perfGuardRef = useRef<AdaptivePerformanceGuard>(new AdaptivePerformanceGuard());

    const [viewportWidth, setViewportWidth] = useState<number>(() =>
      typeof window !== 'undefined' ? window.innerWidth : 390
    );
    const [animState, setAnimState] = useState<{
      mode: 'curl' | 'slide';
      dir: 1 | -1;
      progress: number;
      yLevel: number;
      width: number;
      height: number;
      snapshotUrl: string | null;
      previewUrl: string | null;
    } | null>(null);

    useEffect(() => {
      const onResize = () => setViewportWidth(window.innerWidth);
      window.addEventListener('resize', onResize);
      return () => window.removeEventListener('resize', onResize);
    }, []);

    useEffect(() => {
      return () => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
      };
    }, []);

    const edges = computeDynamicBookEdges(progressRatio, totalItems, viewportWidth);

    const cancelActiveGesture = useCallback(() => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      gestureRef.current = null;
      setAnimState(null);
    }, []);

    const settleGesture = useCallback(
      (
        dir: 1 | -1,
        startProgress: number,
        ok: boolean,
        yLevel: number,
        width: number,
        height: number,
        snapshotUrl: string | null,
        previewUrl: string | null
      ) => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);

        const modeNow = perfGuardRef.current.getEffectiveMode(animationMode);
        if (modeNow === 'none') {
          cancelActiveGesture();
          if (ok) {
            if (soundEnabled) playPageTurnSound();
            onCommitTurn(dir);
          }
          return;
        }

        if (ok && soundEnabled) {
          playPageTurnSound();
        }

        const endProgress = ok ? 1 : 0;
        const duration = ok ? Math.max(150, 340 * (1 - startProgress)) : 170;
        const startTime = performance.now();
        let prevFrameTime = startTime;
        const frameIntervals: number[] = [];

        const tick = (now: number) => {
          frameIntervals.push(now - prevFrameTime);
          prevFrameTime = now;

          const ratio = clamp01((now - startTime) / duration);
          const eased = 1 - Math.pow(1 - ratio, 2);
          const currentP = startProgress + (endProgress - startProgress) * eased;

          setAnimState({
            mode: modeNow === 'curl' ? 'curl' : 'slide',
            dir,
            progress: currentP,
            yLevel,
            width,
            height,
            snapshotUrl,
            previewUrl,
          });

          if (ratio < 1) {
            rafRef.current = requestAnimationFrame(tick);
          } else {
            rafRef.current = 0;
            gestureRef.current = null;
            setAnimState(null);
            perfGuardRef.current.recordTurnFrameIntervals(
              frameIntervals,
              animationMode
            );
            if (ok) {
              onCommitTurn(dir);
            }
          }
        };

        rafRef.current = requestAnimationFrame(tick);
      },
      [animationMode, cancelActiveGesture, onCommitTurn, soundEnabled]
    );

    useImperativeHandle(
      ref,
      () => ({
        triggerTurn: (dir: 1 | -1) => {
          if (dir === 1 && !canTurnNext) return;
          if (dir === -1 && !canTurnPrev) return;

          if (soundEnabled) preparePageTurnSound();

          const modeNow = perfGuardRef.current.getEffectiveMode(animationMode);
          const box = sheetsRef.current?.getBoundingClientRect();
          if (modeNow === 'none' || !box || box.width < 20 || box.height < 20) {
            if (soundEnabled) playPageTurnSound();
            onCommitTurn(dir);
            return;
          }

          if (rafRef.current) {
            // Rapid tap: finish immediately without overlapping audio
            cancelActiveGesture();
            onCommitTurn(dir);
            return;
          }

          const snapshotUrl = captureCurrentSnapshot ? captureCurrentSnapshot() : null;
          let previewUrl: string | null = null;
          if (prepareTurnPreview) {
            const res = prepareTurnPreview(dir);
            if (typeof res === 'string') {
              previewUrl = res;
            } else if (res && typeof res.then === 'function') {
              res.then((url) => {
                if (url) {
                  setAnimState((prev) => (prev ? { ...prev, previewUrl: url } : prev));
                }
              });
            }
          }

          settleGesture(dir, 0, true, 0.85, box.width, box.height, snapshotUrl, previewUrl);
        },
      }),
      [
        animationMode,
        canTurnNext,
        canTurnPrev,
        cancelActiveGesture,
        captureCurrentSnapshot,
        onCommitTurn,
        prepareTurnPreview,
        settleGesture,
        soundEnabled,
      ]
    );

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || !e.isPrimary || isInteractionBlocked) return;
      if (soundEnabled) preparePageTurnSound();

      const sel = typeof window !== 'undefined' ? window.getSelection() : null;
      if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;

      const box = sheetsRef.current?.getBoundingClientRect();
      if (!box || box.width < 20) return;

      gestureRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        yLevel: clamp01((e.clientY - box.top) / box.height),
        width: box.width,
        height: box.height,
        startTime: performance.now(),
        dir: 0,
        progress: 0,
        active: false,
        snapshotUrl: null,
        previewUrl: null,
      };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic events or unsupported environments may not allow pointer capture
      }
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      const g = gestureRef.current;
      if (!g || g.pointerId !== e.pointerId) return;

      if (isInteractionBlocked) {
        cancelActiveGesture();
        return;
      }

      const sel = typeof window !== 'undefined' ? window.getSelection() : null;
      if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) {
        cancelActiveGesture();
        return;
      }

      const dx = g.startX - e.clientX;
      const dy = Math.abs(e.clientY - g.startY);

      if (!g.active) {
        if (Math.abs(dx) < 12 || Math.abs(dx) <= dy * 1.15) return;
        const dir: 1 | -1 = dx > 0 ? 1 : -1;
        if ((dir === 1 && !canTurnNext) || (dir === -1 && !canTurnPrev)) {
          gestureRef.current = null;
          return;
        }
        const modeNow = perfGuardRef.current.getEffectiveMode(animationMode);
        if (modeNow === 'none') return;

        g.active = true;
        g.dir = dir;
        g.snapshotUrl = captureCurrentSnapshot ? captureCurrentSnapshot() : null;
        if (prepareTurnPreview) {
          const res = prepareTurnPreview(dir);
          if (typeof res === 'string') {
            g.previewUrl = res;
          } else if (res && typeof res.then === 'function') {
            res.then((url) => {
              if (gestureRef.current && url) {
                gestureRef.current.previewUrl = url;
                setAnimState((prev) => (prev ? { ...prev, previewUrl: url } : prev));
              }
            });
          }
        }
      }

      if (g.active && g.dir !== 0) {
        const p = clamp01((dx * g.dir) / (g.width * 0.92));
        g.progress = p;
        const modeNow = perfGuardRef.current.getEffectiveMode(animationMode);
        setAnimState({
          mode: modeNow === 'curl' ? 'curl' : 'slide',
          dir: g.dir,
          progress: p,
          yLevel: g.yLevel,
          width: g.width,
          height: g.height,
          snapshotUrl: g.snapshotUrl,
          previewUrl: g.previewUrl,
        });
      }
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      const g = gestureRef.current;
      if (!g || g.pointerId !== e.pointerId) return;

      if (!g.active || g.dir === 0) {
        gestureRef.current = null;
        return;
      }

      const elapsed = Math.max(1, performance.now() - g.startTime);
      const velocity = ((g.startX - e.clientX) * g.dir) / elapsed;
      const ok = shouldCommitCurl(g.progress, velocity);
      settleGesture(
        g.dir,
        g.progress,
        ok,
        g.yLevel,
        g.width,
        g.height,
        g.snapshotUrl,
        g.previewUrl
      );
    };

    const handlePointerCancel = () => {
      if (gestureRef.current) {
        cancelActiveGesture();
      }
    };

    // Theme-aware book cover & paper edge colors
    const coverBg =
      theme === 'dark'
        ? 'linear-gradient(90deg,#11141a,#1b2029 4%,#161a22 94%,#232936)'
        : theme === 'sepia'
        ? 'linear-gradient(90deg,#734027,#aa5d38 3%,#8f4b2a 7%,#864023 94%,#b26c43)'
        : 'linear-gradient(90deg,#d1cbc0,#e4dfd6 3%,#dad4ca 7%,#cfc9be 94%,#e7e3da)';

    const paperEdgeBg =
      theme === 'dark'
        ? 'repeating-linear-gradient(90deg,#1c212b 0,#262c38 1px,#171b23 2px,#212631 3px)'
        : theme === 'sepia'
        ? 'repeating-linear-gradient(90deg,#c6b896 0,#f4e7ca 1px,#b7a98c 2px,#eadcbf 3px)'
        : 'repeating-linear-gradient(90deg,#dbd6cb 0,#f6f3ec 1px,#d0cabf 2px,#eeebe3 3px)';

    const paperBackBg =
      theme === 'dark' ? '#14171f' : theme === 'sepia' ? '#f6edd5' : '#faf8f3';

    const curlGeo =
      animState?.mode === 'curl'
        ? computeCurlFrame(
            animState.progress,
            animState.dir,
            animState.yLevel,
            animState.width,
            animState.height
          )
        : null;

    return (
      <div
        className="relative inline-flex items-center justify-center"
        style={{
          paddingLeft: `${edges.leftEdgePx}px`,
          paddingRight: `${edges.rightEdgePx}px`,
          paddingBottom: '4px',
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      >
        {/* Decorative Book Cover Rim (non-interactive, hidden from screen readers) */}
        <div
          aria-hidden="true"
          className="absolute pointer-events-none rounded-[6px_9px_10px_5px] transition-all duration-200"
          style={{
            inset: '-5px -8px -8px',
            background: coverBg,
            boxShadow:
              theme === 'dark'
                ? '0 3px 0 #050608, 0 18px 34px -8px rgba(0,0,0,0.85)'
                : theme === 'sepia'
                ? '0 3px 0 #42241a, 0 16px 30px -7px rgba(0,0,0,0.45), 0 5px 10px rgba(0,0,0,0.24)'
                : '0 2px 0 #beb8ac, 0 14px 28px -8px rgba(0,0,0,0.16), 0 4px 8px rgba(0,0,0,0.08)',
          }}
        />

        {/* Decorative Dynamic Paper Stack Thickness (Left/Right edges scale with progress) */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none rounded-[4px_6px_8px_4px]"
          style={{
            background: paperEdgeBg,
            boxShadow: 'inset 0 0 3px rgba(88, 65, 41, 0.45)',
          }}
        />

        {/* Active Sheets Container */}
        <div ref={sheetsRef} className="relative overflow-hidden rounded-[2px_5px_5px_2px]">
          {children}

          {/* Horizontal Slide Overlay */}
          {animState?.mode === 'slide' && (
            <div
              aria-hidden="true"
              className="absolute inset-0 pointer-events-none z-30 overflow-hidden"
              style={{ backgroundColor: paperBackBg }}
            >
              {animState.previewUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={animState.previewUrl}
                  alt=""
                  className="w-full h-full object-contain"
                />
              )}
              {animState.snapshotUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={animState.snapshotUrl}
                  alt=""
                  className="absolute inset-0 w-full h-full object-contain shadow-xl"
                  style={{
                    transform: `translateX(${
                      animState.dir === 1
                        ? -animState.progress * 100
                        : animState.progress * 100
                    }%)`,
                  }}
                />
              )}
            </div>
          )}

          {/* Interactive Page Curl Overlay (mirrors LuminaRead-Book.html) */}
          {animState?.mode === 'curl' && curlGeo && (
            <div aria-hidden="true" className="absolute inset-0 pointer-events-none z-30">
              {/* Target page underneath */}
              {animState.previewUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={animState.previewUrl}
                  alt=""
                  className="absolute inset-0 w-full h-full object-contain"
                  style={{ backgroundColor: paperBackBg }}
                />
              )}

              {/* Current sheet clipped along moving fold line */}
              {animState.snapshotUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={animState.snapshotUrl}
                  alt=""
                  className="absolute inset-0 w-full h-full object-contain"
                  style={{
                    clipPath: curlGeo.clipOver,
                    backgroundColor: paperBackBg,
                  }}
                />
              )}

              {/* Back side of lifted sheet with reflected light gradient */}
              <div
                className="absolute inset-0 origin-top-left overflow-hidden"
                style={{
                  clipPath: curlGeo.clipBack,
                  transform: curlGeo.backMatrix,
                  backgroundColor: paperBackBg,
                  boxShadow: 'inset 0 0 12px rgba(0,0,0,0.12)',
                }}
              >
                {animState.snapshotUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={animState.snapshotUrl}
                    alt=""
                    className="w-full h-full object-contain opacity-10"
                  />
                )}
                <div
                  className="absolute inset-0"
                  style={{
                    background: `linear-gradient(${curlGeo.backAngleDeg}deg, rgba(191,171,137,0) ${
                      curlGeo.backFoldPx - 85
                    }px, rgba(175,152,120,0.26) ${curlGeo.backFoldPx - 42}px, rgba(255,254,250,0.6) ${
                      curlGeo.backFoldPx - 16
                    }px, rgba(168,144,103,0.34) ${curlGeo.backFoldPx - 4}px, rgba(107,88,62,0.34) ${
                      curlGeo.backFoldPx
                    }px, transparent ${curlGeo.backFoldPx}px)`,
                  }}
                />
              </div>

              {/* Moving fold shadow on underlying page */}
              <div
                className="absolute inset-0"
                style={{
                  opacity: curlGeo.shadeOpacity,
                  background: `linear-gradient(${curlGeo.shadeAngleDeg}deg, transparent ${
                    curlGeo.shadeFoldPx
                  }px, rgba(54,41,21,0.34) ${curlGeo.shadeFoldPx}px, rgba(103,77,48,0.13) ${
                    curlGeo.shadeFoldPx + 14
                  }px, transparent ${curlGeo.shadeFoldPx + 36}px)`,
                }}
              />
            </div>
          )}
        </div>

        {/* Center Spine Crease */}
        <div
          aria-hidden="true"
          className="absolute inset-y-0 pointer-events-none w-5 z-20"
          style={{
            left: `${edges.leftEdgePx}px`,
            background:
              theme === 'dark'
                ? 'linear-gradient(to right, rgba(0,0,0,0.45), rgba(0,0,0,0.12), transparent)'
                : 'linear-gradient(to right, rgba(0,0,0,0.18), rgba(0,0,0,0.04), transparent)',
          }}
        />
      </div>
    );
  }
);

export default RealisticBookStage;
