'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import type { Annotation, Book, HighlightColor, PdfRect } from '@/types/book';
import {
  getAnnotationsByBookId,
  removeAnnotation,
  saveAnnotation,
  updateAnnotation,
  updateBookProgress,
} from '@/lib/db';
import {
  HIGHLIGHT_COLORS,
  clientRectsToRelativePdfRects,
} from '@/lib/reader/annotations';
import { getPdfSpreadState } from '@/lib/reader/navigation';
import {
  FULL_PAGE_CROP_BOX,
  computePdfViewportScale,
  detectPageContentBounds,
  getVisibleScrollWindow,
  insetsToCropBox,
  type CropBox,
} from '@/lib/reader/pdfLayout';
import {
  searchPdfDocument,
  type BookSearchRunner,
  type PdfSearchableDoc,
} from '@/lib/reader/search';
import { useReaderStore } from '@/lib/store/useReaderStore';
import { playPageTurnSound } from '@/lib/audio/soundEffects';
import SelectionPopover from './SelectionPopover';
import { buildReflowParagraphs, type PdfReflowResult } from '@/lib/reader/pdfReflow';
import { isEditableTarget } from '@/lib/reader/shortcuts';
import PdfScrollPage from './PdfScrollPage';
import RealisticBookStage, { type RealisticBookStageHandle } from './RealisticBookStage';
import { goeyToast } from 'goey-toast';
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Lamp,
  Moon,
  Search,
  X,
  BookOpen,
  AlertCircle,
  SlidersHorizontal,
} from 'lucide-react';

interface PdfReaderProps {
  book: Book;
  onPageChange?: (page: number, total: number) => void;
  onRegisterSearch?: (runner: BookSearchRunner | null) => void;
}

export default function PdfReader({ book, onPageChange, onRegisterSearch }: PdfReaderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const pendingScrollRatioRef = useRef<{ x: number; y: number } | null>(null);
  const currentPageRef = useRef<number>(1);
  const leftCanvasRef = useRef<HTMLCanvasElement>(null);
  const rightCanvasRef = useRef<HTMLCanvasElement>(null);
  const leftTextLayerRef = useRef<HTMLDivElement>(null);
  const rightTextLayerRef = useRef<HTMLDivElement>(null);
  const leftRenderTaskRef = useRef<RenderTask | null>(null);
  const rightRenderTaskRef = useRef<RenderTask | null>(null);
  const leftTextLayerTaskRef = useRef<{ cancel: () => void } | null>(null);
  const rightTextLayerTaskRef = useRef<{ cancel: () => void } | null>(null);
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const pdfjsLibRef = useRef<typeof import('pdfjs-dist') | null>(null);
  const onPageChangeRef = useRef(onPageChange);
  useEffect(() => {
    onPageChangeRef.current = onPageChange;
  }, [onPageChange]);

  const initialPage =
    typeof book.currentLocation === 'number' && book.currentLocation > 0
      ? book.currentLocation
      : 1;

  const [currentPage, setCurrentPage] = useState<number>(initialPage);
  const [totalPages, setTotalPages] = useState<number>(book.totalLocations || 1);
  const [scale, setScale] = useState<number>(1.0);
  const [pinchRatio, setPinchRatio] = useState<number>(1.0);
  const [isPinching, setIsPinching] = useState<boolean>(false);
  const [isZoomedOverflow, setIsZoomedOverflow] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [slideDirection, setSlideDirection] = useState<'next' | 'prev'>('next');
  const [isAnimating, setIsAnimating] = useState<boolean>(false);
  const [scannedPages, setScannedPages] = useState<Record<number, boolean>>({});
  const [basePageSize, setBasePageSize] = useState<{ width: number; height: number }>({
    width: 595,
    height: 842,
  });
  const [autoCropCache, setAutoCropCache] = useState<Record<number, CropBox>>({});
  const autoCropInFlightRef = useRef<Set<number>>(new Set());
  const scrollPageRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const bookStageRef = useRef<RealisticBookStageHandle>(null);
  const previewCacheRef = useRef<Map<number, string>>(new Map());
  const [selectionDraft, setSelectionDraft] = useState<{
    existingId?: string;
    pageNumber: number;
    quote: string;
    rects: PdfRect[];
    color?: HighlightColor;
    note?: string;
  } | null>(null);
  const [reflowData, setReflowData] = useState<PdfReflowResult | null>(null);
  const [reflowLoading, setReflowLoading] = useState<boolean>(false);

  // Jump to Page & Mobile Display Panel State
  const [isJumpOpen, setIsJumpOpen] = useState<boolean>(false);
  const [jumpInput, setJumpInput] = useState<string>(String(initialPage));
  const [isMobileDisplayPanelOpen, setIsMobileDisplayPanelOpen] = useState<boolean>(false);

  const {
    settings,
    isControlsVisible,
    setIsControlsVisible,
    toggleZenMode,
    setPdfDarkModeStyle,
    toggleTwoPageSpread,
    setTotalPages: setStoreTotalPages,
    setCurrentPage: setStoreCurrentPage,
    annotations,
    setAnnotations,
    setIsCurrentPdfPageScanned,
    navigationRequest,
    clearNavigationRequest,
    recordPositionHistory,
    readingMode,
    pdfFitMode,
    setPdfFitMode,
    pdfCropMode,
    manualCropInsets,
    isPdfReflow,
    setPdfReflow,
  } = useReaderStore();

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const pinchRef = useRef<{ startDist: number; startScale: number; active: boolean }>({
    startDist: 0,
    startScale: 1,
    active: false,
  });

  // Reading mode flags
  const isScrollMode = readingMode === 'scroll';
  const isTwoPage = readingMode === 'two-page';
  const {
    leftPage,
    rightPage,
    effectiveProgressPage,
    isPrevDisabled,
    isNextDisabled,
    nextTargetPage,
    prevTargetPage,
  } = getPdfSpreadState(currentPage, totalPages, isTwoPage);

  const getCropBoxForPage = useCallback(
    (pageNum: number): CropBox => {
      if (pdfCropMode === 'manual') {
        return insetsToCropBox(manualCropInsets);
      }
      if (pdfCropMode === 'auto') {
        return autoCropCache[pageNum] ?? FULL_PAGE_CROP_BOX;
      }
      return FULL_PAGE_CROP_BOX;
    },
    [pdfCropMode, manualCropInsets, autoCropCache]
  );

  // Lazily detect content bounds for auto-crop per page at lightweight thumbnail scale
  const ensureAutoCropForPage = useCallback(
    async (pageNum: number) => {
      if (pdfCropMode !== 'auto' || !pdfDocRef.current) return;
      if (autoCropCache[pageNum] || autoCropInFlightRef.current.has(pageNum)) return;

      autoCropInFlightRef.current.add(pageNum);
      try {
        const page = await pdfDocRef.current.getPage(pageNum);
        const vp = page.getViewport({ scale: 0.25 });
        const offscreen = document.createElement('canvas');
        offscreen.width = Math.max(16, Math.floor(vp.width));
        offscreen.height = Math.max(16, Math.floor(vp.height));
        const ctx = offscreen.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;

        await page.render({ canvas: offscreen, canvasContext: ctx, viewport: vp }).promise;
        const img = ctx.getImageData(0, 0, offscreen.width, offscreen.height);
        const box = detectPageContentBounds(img.data, offscreen.width, offscreen.height);
        setAutoCropCache((prev) => ({ ...prev, [pageNum]: box }));
        offscreen.width = 0;
        offscreen.height = 0;
      } catch (e) {
        console.debug('Auto-crop detection skipped for page', pageNum, e);
      } finally {
        autoCropInFlightRef.current.delete(pageNum);
      }
    },
    [pdfCropMode, autoCropCache]
  );

  // Auto-fit scale to viewport helper (Fit Page or Fit Width, respecting active cropBox)
  const adjustScaleToFit = useCallback(
    async (
      twoPagesMode: boolean,
      fitOverride?: 'fit-page' | 'fit-width' | 'custom',
      cropOverride?: CropBox
    ) => {
      if (!pdfDocRef.current) return;
      try {
        const activeFit = fitOverride ?? pdfFitMode;
        const effectiveFit = activeFit === 'custom' ? 'fit-page' : activeFit;
        const firstPage = await pdfDocRef.current.getPage(1);
        const rawViewport = firstPage.getViewport({ scale: 1.0 });
        const availableHeight = Math.max(320, window.innerHeight - (settings.zenMode ? 36 : 150));
        const availableWidth = Math.max(
          260,
          window.innerWidth - (window.innerWidth < 640 ? 58 : 148)
        );
        const activeCrop = cropOverride ?? getCropBoxForPage(currentPageRef.current);

        const nextScale = computePdfViewportScale(
          rawViewport.width,
          rawViewport.height,
          availableWidth,
          availableHeight,
          effectiveFit,
          twoPagesMode,
          activeCrop
        );
        setScale(nextScale);
      } catch (e) {
        console.debug('Failed to auto-fit PDF scale:', e);
      }
    },
    [settings.zenMode, pdfFitMode, getCropBoxForPage]
  );

  // Load PDF Document (only when book changes)
  useEffect(() => {
    let isCancelled = false;

    const previewCache = previewCacheRef.current;
    const autoCropInFlight = autoCropInFlightRef.current;
    const leftCanvasEl = leftCanvasRef.current;
    const rightCanvasEl = rightCanvasRef.current;
    let loadingTaskRef: { destroy?: () => Promise<void> } | null = null;

    async function loadPdf() {
      setIsLoading(true);
      setAutoCropCache({});
      try {
        const pdfjs = await import('pdfjs-dist');
        pdfjsLibRef.current = pdfjs;
        if (typeof window !== 'undefined' && !pdfjs.GlobalWorkerOptions.workerSrc) {
          pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
        }

        const arrayBuffer = await book.fileData.arrayBuffer();
        if (isCancelled) return;

        const loadingTask = pdfjs.getDocument({
          data: new Uint8Array(arrayBuffer),
          cMapUrl: '/cmaps/',
          cMapPacked: true,
        });
        loadingTaskRef = loadingTask;

        const doc = await loadingTask.promise;
        if (isCancelled) {
          doc.cleanup(false).catch(() => {});
          loadingTask.destroy().catch(() => {});
          return;
        }

        pdfDocRef.current = doc;
        setTotalPages(doc.numPages);
        setStoreTotalPages(doc.numPages);

        // Compute initial scale from page 1 dimensions
        try {
          const firstPage = await doc.getPage(1);
          const rawViewport = firstPage.getViewport({ scale: 1.0 });
          if (!isCancelled) {
            setBasePageSize({
              width: rawViewport.width,
              height: rawViewport.height,
            });
          }
          const storeState = useReaderStore.getState();
          const availableHeight = Math.max(320, window.innerHeight - 150);
          const availableWidth = Math.max(
            280,
            window.innerWidth - (window.innerWidth < 640 ? 28 : 136)
          );
          const fitScale = computePdfViewportScale(
            rawViewport.width,
            rawViewport.height,
            availableWidth,
            availableHeight,
            storeState.pdfFitMode === 'custom' ? 'fit-page' : storeState.pdfFitMode,
            storeState.readingMode === 'two-page',
            FULL_PAGE_CROP_BOX
          );
          setScale(fitScale);
        } catch (e) {
          console.debug(e);
        }

        setIsLoading(false);
      } catch (err) {
        console.error('Failed to load PDF document:', err);
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    }

    loadPdf();

    return () => {
      isCancelled = true;
      if (pdfDocRef.current) {
        pdfDocRef.current.cleanup(false).catch(() => {});
        pdfDocRef.current = null;
      }
      if (loadingTaskRef?.destroy) {
        loadingTaskRef.destroy().catch(() => {});
      }
      previewCache.clear();
      autoCropInFlight.clear();
      if (leftCanvasEl) {
        leftCanvasEl.width = 0;
        leftCanvasEl.height = 0;
      }
      if (rightCanvasEl) {
        rightCanvasEl.width = 0;
        rightCanvasEl.height = 0;
      }
    };
  }, [book, setStoreTotalPages]);

  // Re-calculate scale when spread, fit mode, or crop mode changes
  useEffect(() => {
    if (!isLoading && pdfDocRef.current && pdfFitMode !== 'custom') {
      adjustScaleToFit(isTwoPage);
    }
  }, [isTwoPage, pdfFitMode, pdfCropMode, manualCropInsets, isLoading, adjustScaleToFit]);

  // Trigger auto-crop detection for visible pages
  useEffect(() => {
    if (isLoading || pdfCropMode !== 'auto') return;
    const pagesToDetect = isScrollMode
      ? getVisibleScrollWindow(currentPage, totalPages, 2)
      : isTwoPage
      ? rightPage
        ? [leftPage, rightPage]
        : [leftPage]
      : [currentPage];

    const timer = window.setTimeout(() => {
      for (const p of pagesToDetect) {
        void ensureAutoCropForPage(p);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    isLoading,
    pdfCropMode,
    isScrollMode,
    isTwoPage,
    currentPage,
    leftPage,
    rightPage,
    totalPages,
    ensureAutoCropForPage,
  ]);

  // Load saved annotations for this book
  useEffect(() => {
    let cancelled = false;
    getAnnotationsByBookId(book.id).then((list) => {
      if (!cancelled) {
        setAnnotations(list);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [book.id, setAnnotations]);

  // Register in-book PDF search runner once document is loaded
  useEffect(() => {
    if (!onRegisterSearch) return;
    if (isLoading || !pdfDocRef.current) {
      onRegisterSearch(null);
      return;
    }

    const doc = pdfDocRef.current as PdfSearchableDoc;
    onRegisterSearch((query, options) => searchPdfDocument(doc, query, options));
    return () => {
      onRegisterSearch(null);
    };
  }, [isLoading, onRegisterSearch]);

  // Handle responsive resize scale re-calculation on spread change
  useEffect(() => {
    if (!isLoading && pdfDocRef.current) {
      adjustScaleToFit(settings.twoPageSpread);
    }
  }, [settings.twoPageSpread, isLoading, adjustScaleToFit]);

  // Sync scanned-page indicator for visible pages
  useEffect(() => {
    const leftScanned = scannedPages[leftPage] === true;
    const rightScanned = rightPage ? scannedPages[rightPage] === true : true;
    const isScanned = isTwoPage ? leftScanned && rightScanned : leftScanned;
    setIsCurrentPdfPageScanned(isScanned);
  }, [scannedPages, leftPage, rightPage, isTwoPage, setIsCurrentPdfPageScanned]);

  // Render a single PDF page into a designated canvas + aligned TextLayer
  const renderPageToCanvas = useCallback(
    async (
      pageNum: number,
      canvas: HTMLCanvasElement | null,
      taskRef: React.MutableRefObject<RenderTask | null>,
      textLayerEl: HTMLDivElement | null,
      textLayerTaskRef: React.MutableRefObject<{ cancel: () => void } | null>
    ) => {
      if (!pdfDocRef.current || !canvas) return;

      if (taskRef.current) {
        try {
          taskRef.current.cancel();
        } catch (e) {
          console.debug(e);
        }
        taskRef.current = null;
      }

      if (textLayerTaskRef.current) {
        try {
          textLayerTaskRef.current.cancel();
        } catch (e) {
          console.debug(e);
        }
        textLayerTaskRef.current = null;
      }

      try {
        const page = await pdfDocRef.current.getPage(pageNum);
        if (!canvas) return;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale });

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const renderContext = {
          canvas,
          canvasContext: ctx,
          viewport: viewport,
        };

        const task = page.render(renderContext);
        taskRef.current = task;
        await task.promise;
        taskRef.current = null;

        // Render aligned PDF TextLayer & detect scanned pages
        if (textLayerEl && pdfjsLibRef.current) {
          textLayerEl.innerHTML = '';
          textLayerEl.style.width = `${Math.floor(viewport.width)}px`;
          textLayerEl.style.height = `${Math.floor(viewport.height)}px`;
          textLayerEl.style.setProperty('--total-scale-factor', String(viewport.scale));

          const textContent = await page.getTextContent();
          const hasText = Array.isArray(textContent?.items)
            ? textContent.items.some(
                (item) => 'str' in item && typeof item.str === 'string' && item.str.trim().length > 0
              )
            : false;

          setScannedPages((prev) =>
            prev[pageNum] === !hasText ? prev : { ...prev, [pageNum]: !hasText }
          );

          if (hasText && pdfjsLibRef.current.TextLayer) {
            const textLayer = new pdfjsLibRef.current.TextLayer({
              textContentSource: textContent,
              container: textLayerEl,
              viewport,
            });
            textLayerTaskRef.current = textLayer;
            await textLayer.render();
            textLayerTaskRef.current = null;
          }
        }
      } catch (err: unknown) {
        if (!(err instanceof Error && err.name === 'RenderingCancelledException')) {
          console.error(`PDF Page ${pageNum} render error:`, err);
        }
      }
    },
    [scale]
  );

  // Render trigger on page change, scale change, or spread change (paginated / two-page only)
  useEffect(() => {
    if (isScrollMode) return;
    if (!isLoading && pdfDocRef.current) {
      const restoreScrollCenter = () => {
        const ratio = pendingScrollRatioRef.current;
        const stage = stageRef.current;
        if (ratio && stage) {
          requestAnimationFrame(() => {
            if (stage.scrollWidth > stage.clientWidth) {
              stage.scrollLeft = Math.max(0, ratio.x * stage.scrollWidth - stage.clientWidth / 2);
            }
            if (stage.scrollHeight > stage.clientHeight) {
              stage.scrollTop = Math.max(0, ratio.y * stage.scrollHeight - stage.clientHeight / 2);
            }
            pendingScrollRatioRef.current = null;
          });
        }
      };

      if (isTwoPage) {
        Promise.all([
          renderPageToCanvas(
            leftPage,
            leftCanvasRef.current,
            leftRenderTaskRef,
            leftTextLayerRef.current,
            leftTextLayerTaskRef
          ),
          rightPage
            ? renderPageToCanvas(
                rightPage,
                rightCanvasRef.current,
                rightRenderTaskRef,
                rightTextLayerRef.current,
                rightTextLayerTaskRef
              )
            : Promise.resolve(),
        ]).then(restoreScrollCenter);
      } else {
        renderPageToCanvas(
          currentPage,
          leftCanvasRef.current,
          leftRenderTaskRef,
          leftTextLayerRef.current,
          leftTextLayerTaskRef
        ).then(restoreScrollCenter);
      }
    }
  }, [currentPage, leftPage, rightPage, isTwoPage, isScrollMode, isLoading, renderPageToCanvas]);

  // Continuous scroll renderer for virtualized PdfScrollPage slots
  const renderScrollPage = useCallback(
    async (
      pageNum: number,
      canvas: HTMLCanvasElement,
      textLayerEl: HTMLDivElement,
      renderTaskRef?: React.MutableRefObject<{ cancel: () => void; promise?: Promise<unknown> } | null>,
      isCancelled?: () => boolean
    ) => {
      if (!pdfDocRef.current) return;
      if (renderTaskRef?.current) {
        const oldTask = renderTaskRef.current;
        renderTaskRef.current = null;
        try {
          oldTask.cancel();
          if (oldTask.promise) {
            await oldTask.promise.catch(() => {});
          }
        } catch {
          // ignore
        }
      }
      if (isCancelled?.()) return;
      try {
        const page = await pdfDocRef.current.getPage(pageNum);
        if (isCancelled?.()) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale });

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const task = page.render({ canvas, canvasContext: ctx, viewport });
        if (renderTaskRef) {
          renderTaskRef.current = task;
        }
        await task.promise;
        if (renderTaskRef && renderTaskRef.current === task) {
          renderTaskRef.current = null;
        }
        if (isCancelled?.()) return;

        if (pdfjsLibRef.current) {
          textLayerEl.innerHTML = '';
          textLayerEl.style.width = `${Math.floor(viewport.width)}px`;
          textLayerEl.style.height = `${Math.floor(viewport.height)}px`;
          textLayerEl.style.setProperty('--total-scale-factor', String(viewport.scale));

          const textContent = await page.getTextContent();
          const hasText = Array.isArray(textContent?.items)
            ? textContent.items.some(
                (item) => 'str' in item && typeof item.str === 'string' && item.str.trim().length > 0
              )
            : false;

          setScannedPages((prev) =>
            prev[pageNum] === !hasText ? prev : { ...prev, [pageNum]: !hasText }
          );

          if (hasText && pdfjsLibRef.current.TextLayer) {
            const textLayer = new pdfjsLibRef.current.TextLayer({
              textContentSource: textContent,
              container: textLayerEl,
              viewport,
            });
            await textLayer.render();
          }
        }
      } catch (err: unknown) {
        if (!(err instanceof Error && err.name === 'RenderingCancelledException')) {
          console.error(`PDF Scroll Page ${pageNum} render error:`, err);
        }
      }
    },
    [scale]
  );

  const registerScrollPageElement = useCallback((pageNum: number, el: HTMLDivElement | null) => {
    if (el) {
      scrollPageRefs.current.set(pageNum, el);
    } else {
      scrollPageRefs.current.delete(pageNum);
    }
  }, []);

  // Track visible page in continuous scroll mode via IntersectionObserver
  useEffect(() => {
    if (!isScrollMode || isLoading || !stageRef.current) return;
    const rootEl = stageRef.current;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestPage: number | null = null;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
            const pAttr = (entry.target as HTMLElement).dataset.pdfPage;
            const parsed = pAttr ? parseInt(pAttr, 10) : NaN;
            if (!isNaN(parsed)) {
              bestRatio = entry.intersectionRatio;
              bestPage = parsed;
            }
          }
        }
        if (bestPage !== null) {
          setCurrentPage(bestPage);
        }
      },
      {
        root: rootEl,
        threshold: [0.15, 0.35, 0.6],
      }
    );

    scrollPageRefs.current.forEach((el) => observer.observe(el));

    // Scroll to initial/current page when entering scroll mode
    const activeEl = scrollPageRefs.current.get(currentPage);
    if (activeEl) {
      requestAnimationFrame(() => {
        activeEl.scrollIntoView({ block: 'start' });
      });
    }

    return () => observer.disconnect();
  }, [isScrollMode, isLoading, totalPages]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyZoomWithCenter = useCallback((nextScale: number | ((prev: number) => number)) => {
    const stage = stageRef.current;
    if (stage) {
      pendingScrollRatioRef.current = {
        x: stage.scrollWidth > stage.clientWidth
          ? (stage.scrollLeft + stage.clientWidth / 2) / stage.scrollWidth
          : 0.5,
        y: stage.scrollHeight > stage.clientHeight
          ? (stage.scrollTop + stage.clientHeight / 2) / stage.scrollHeight
          : 0.5,
      };
    }
    setPdfFitMode('custom');
    setScale(nextScale);
  }, [setPdfFitMode]);

  // Store and Progress Syncing
  useEffect(() => {
    currentPageRef.current = currentPage;
    if (isLoading) return;

    setStoreCurrentPage(currentPage);

    if (onPageChangeRef.current) {
      onPageChangeRef.current(effectiveProgressPage, totalPages);
    }

    const progress = totalPages > 0 ? (effectiveProgressPage / totalPages) * 100 : 0;
    updateBookProgress(book.id, progress, currentPage);
  }, [currentPage, effectiveProgressPage, totalPages, isLoading, book.id, setStoreCurrentPage]);

  // Rapid Paging without blocking (Instant response)
  const goToPage = useCallback(
    (newPage: number, direction: 'next' | 'prev', opts?: { silent?: boolean }) => {
      const validPage = Math.max(1, Math.min(totalPages, newPage));
      if (validPage === currentPage && newPage !== currentPage) return;

      if (settings.soundEffects && !opts?.silent && !isScrollMode) {
        playPageTurnSound();
      }

      // Preserve current zoomed scroll position across page turns
      const stage = stageRef.current;
      if (stage && !isScrollMode && (stage.scrollWidth > stage.clientWidth + 4 || stage.scrollHeight > stage.clientHeight + 4)) {
        pendingScrollRatioRef.current = {
          x: stage.scrollWidth > stage.clientWidth
            ? (stage.scrollLeft + stage.clientWidth / 2) / stage.scrollWidth
            : 0.5,
          y: stage.scrollHeight > stage.clientHeight
            ? (stage.scrollTop + stage.clientHeight / 2) / stage.scrollHeight
            : 0.5,
        };
      }

      // Immediately change state to allow rapid clicking
      setCurrentPage(validPage);
      if (isScrollMode) {
        const targetEl = scrollPageRefs.current.get(validPage);
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }
      setSlideDirection(direction);
      setIsAnimating(true);
      setTimeout(() => {
        setIsAnimating(false);
      }, 120);
    },
    [totalPages, currentPage, settings.soundEffects, isScrollMode]
  );

  const captureCurrentSnapshot = useCallback((): string | null => {
    if (isTwoPage || isScrollMode || !leftCanvasRef.current) return null;
    try {
      return leftCanvasRef.current.toDataURL('image/webp', 0.6);
    } catch {
      return null;
    }
  }, [isTwoPage, isScrollMode]);

  const prepareTurnPreview = useCallback(
    async (dir: 1 | -1): Promise<string | null> => {
      if (isTwoPage || isScrollMode || !pdfDocRef.current) return null;
      const targetPage = dir === 1 ? nextTargetPage : prevTargetPage;
      if (targetPage === currentPage || targetPage < 1 || targetPage > totalPages) return null;

      const cached = previewCacheRef.current.get(targetPage);
      if (cached) return cached;

      try {
        const page = await pdfDocRef.current.getPage(targetPage);
        const vp = page.getViewport({ scale: Math.min(scale, 0.75) });
        const offscreen = document.createElement('canvas');
        offscreen.width = Math.max(1, Math.floor(vp.width));
        offscreen.height = Math.max(1, Math.floor(vp.height));
        const ctx = offscreen.getContext('2d');
        if (!ctx) return null;

        await page.render({ canvas: offscreen, canvasContext: ctx, viewport: vp }).promise;
        const url = offscreen.toDataURL('image/webp', 0.6);
        offscreen.width = 0;
        offscreen.height = 0;
        // Keep at most 2 cached preview snapshots to bound memory
        if (previewCacheRef.current.size >= 2) {
          const oldestKey = previewCacheRef.current.keys().next().value;
          if (oldestKey !== undefined) previewCacheRef.current.delete(oldestKey);
        }
        previewCacheRef.current.set(targetPage, url);
        return url;
      } catch {
        return null;
      }
    },
    [isTwoPage, isScrollMode, nextTargetPage, prevTargetPage, currentPage, totalPages, scale]
  );

  const handleCommitTurn = useCallback(
    (dir: 1 | -1) => {
      const target = dir === 1 ? nextTargetPage : prevTargetPage;
      goToPage(target, dir === 1 ? 'next' : 'prev', { silent: true });
    },
    [nextTargetPage, prevTargetPage, goToPage]
  );

  const handleNextPage = useCallback(() => {
    if (isNextDisabled) return;
    if (isScrollMode) {
      goToPage(nextTargetPage, 'next', { silent: true });
    } else if (bookStageRef.current) {
      bookStageRef.current.triggerTurn(1);
    } else {
      goToPage(nextTargetPage, 'next');
    }
  }, [isNextDisabled, isScrollMode, nextTargetPage, goToPage]);

  const handlePrevPage = useCallback(() => {
    if (isPrevDisabled) return;
    if (isScrollMode) {
      goToPage(prevTargetPage, 'prev', { silent: true });
    } else if (bookStageRef.current) {
      bookStageRef.current.triggerTurn(-1);
    } else {
      goToPage(prevTargetPage, 'prev');
    }
  }, [isPrevDisabled, isScrollMode, prevTargetPage, goToPage]);

  // Handle unified navigation requests (Bookmarks and future Search) — silent jump
  useEffect(() => {
    if (!navigationRequest || navigationRequest.target.format !== 'pdf') return;
    const targetPage = navigationRequest.target.page;
    const requestId = navigationRequest.id;
    const frameId = requestAnimationFrame(() => {
      clearNavigationRequest(requestId);
      const validTarget = Math.max(1, Math.min(totalPages, targetPage));
      goToPage(validTarget, validTarget >= currentPage ? 'next' : 'prev', { silent: true });
    });
    return () => cancelAnimationFrame(frameId);
  }, [navigationRequest, clearNavigationRequest, totalPages, currentPage, goToPage]);

  // Jump to specific page handler — silent jump + record origin in position history
  const handleExecuteJump = (targetPageNum: number) => {
    const validTarget = Math.max(1, Math.min(totalPages, targetPageNum));
    if (validTarget !== currentPage) {
      recordPositionHistory();
    }
    const dir = validTarget >= currentPage ? 'next' : 'prev';
    goToPage(validTarget, dir, { silent: true });
    setIsJumpOpen(false);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isJumpOpen) {
        if (e.key === 'Escape') setIsJumpOpen(false);
        return;
      }

      if (isEditableTarget(e.target)) return;

      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        handleNextPage();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        handlePrevPage();
      } else if (e.key === 'Escape' && settings.zenMode) {
        toggleZenMode();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleNextPage, handlePrevPage, isJumpOpen, settings.zenMode, toggleZenMode]);

  // Extract reflowable paragraphs for current PDF page when Reflow Mode is active (L3c)
  useEffect(() => {
    if (!isPdfReflow || !pdfDocRef.current || isLoading) return;
    let cancelled = false;
    setReflowLoading(true);
    const run = async () => {
      try {
        const doc = pdfDocRef.current;
        if (!doc) return;
        const page = await doc.getPage(currentPage);
        const textContent = await page.getTextContent();
        if (cancelled) return;
        const result = buildReflowParagraphs(
          textContent.items as Array<{ str?: string; transform?: number[]; hasEOL?: boolean }>
        );
        setReflowData(result);
      } catch {
        if (!cancelled) {
          setReflowData({
            paragraphs: [],
            hasExtractableText: false,
            isLikelyComplexLayout: false,
          });
        }
      } finally {
        if (!cancelled) setReflowLoading(false);
      }
    };
    void run();

    return () => {
      cancelled = true;
    };
  }, [isPdfReflow, currentPage, isLoading]);

  const getThemeFilter = () => {
    if (settings.theme === 'sepia') {
      return 'sepia(0.18) brightness(0.98) contrast(1.02)';
    }
    if (settings.theme === 'dark') {
      if (settings.pdfDarkModeStyle === 'invert') {
        return 'invert(0.9) brightness(0.95) contrast(0.92)';
      }
      return 'brightness(0.90) contrast(1.02)';
    }
    return 'none';
  };

  const getPageBoxShadow = () => {
    if (settings.theme === 'dark') {
      if (settings.pdfDarkModeStyle === 'invert') {
        return '0 10px 30px -5px rgba(0, 0, 0, 0.8), 0 0 1px rgba(255, 255, 255, 0.15)';
      }
      return '0 20px 50px -10px rgba(0, 0, 0, 0.85), 0 0 20px rgba(245, 158, 11, 0.05), 0 0 1px rgba(255, 255, 255, 0.15)';
    }
    if (settings.theme === 'sepia') {
      return '2px 2px 0 #D9CDB0, 4px 4px 0 #CFC3A4, 0 20px 35px -10px rgba(45, 30, 15, 0.15)';
    }
    return '2px 2px 0 #E6E2D8, 4px 4px 0 #DED9CD, 0 20px 35px -10px rgba(0, 0, 0, 0.1)';
  };

  // Mobile Touch Pinch-to-Zoom, Swipe & Smart Tap Zone handlers
  const getTouchDist = (t1: React.Touch, t2: React.Touch) => {
    const dx = t1.clientX - t2.clientX;
    const dy = t1.clientY - t2.clientY;
    return Math.hypot(dx, dy);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      touchStartRef.current = null;
      pinchRef.current = {
        startDist: getTouchDist(e.touches[0], e.touches[1]),
        startScale: scale,
        active: true,
      };
      setIsPinching(true);
      return;
    }

    if (e.touches.length === 1 && !pinchRef.current.active) {
      touchStartRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchRef.current.active && pinchRef.current.startDist > 0) {
      const dist = getTouchDist(e.touches[0], e.touches[1]);
      const rawRatio = dist / pinchRef.current.startDist;
      const nextScale = pinchRef.current.startScale * rawRatio;
      const clampedScale = Math.min(3.0, Math.max(0.35, nextScale));
      setPinchRatio(clampedScale / pinchRef.current.startScale);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (pinchRef.current.active) {
      if (e.touches.length < 2) {
        const committed = Math.min(3.0, Math.max(0.35, Number((pinchRef.current.startScale * pinchRatio).toFixed(2))));
        pinchRef.current.active = false;
        setIsPinching(false);
        setPinchRatio(1.0);
        applyZoomWithCenter(committed);
      }
      return;
    }

    if (!touchStartRef.current || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    touchStartRef.current = null;

    // Do not swipe-flip pages while the user is selecting text or zoomed in horizontally
    const sel = typeof window !== 'undefined' ? window.getSelection() : null;
    if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;

    const stage = stageRef.current;
    const isHorizontallyZoomed = stage ? stage.scrollWidth > stage.clientWidth + 6 : false;
    if (isHorizontallyZoomed) return;

    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      if (dx < 0) handleNextPage();
      else handlePrevPage();
    }
  };

  const handleTextSelectionCheck = useCallback(
    (pageNumber: number, textLayerEl: HTMLDivElement | null) => {
      if (!textLayerEl || typeof window === 'undefined') return;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;

      const quote = sel.toString().trim();
      if (!quote) return;

      const range = sel.getRangeAt(0);
      if (!textLayerEl.contains(range.commonAncestorContainer)) return;

      const rects = clientRectsToRelativePdfRects(
        Array.from(range.getClientRects()),
        textLayerEl.getBoundingClientRect()
      );
      if (rects.length === 0) return;

      setSelectionDraft({
        pageNumber,
        quote,
        rects,
      });
    },
    []
  );

  useEffect(() => {
    const checkOverflow = () => {
      const stage = stageRef.current;
      setIsZoomedOverflow(
        Boolean(stage && stage.scrollWidth > stage.clientWidth + 6)
      );
    };
    const rafId = requestAnimationFrame(checkOverflow);
    window.addEventListener('resize', checkOverflow);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', checkOverflow);
    };
  }, [scale, currentPage, isTwoPage, isScrollMode, isLoading]);

  const handleSavePdfAnnotation = async (color: HighlightColor, note?: string) => {
    if (!selectionDraft) return;
    const now = Date.now();

    if (selectionDraft.existingId) {
      await updateAnnotation(selectionDraft.existingId, { color, note });
      const updated = await getAnnotationsByBookId(book.id);
      setAnnotations(updated);
      goeyToast.success('Catatan diperbarui');
    } else {
      const newAnnotation: Annotation = {
        id: 'ann-' + now + '-' + Math.random().toString(36).slice(2, 6),
        bookId: book.id,
        format: 'pdf',
        color,
        quote: selectionDraft.quote,
        note,
        chapterLabel: `Halaman ${selectionDraft.pageNumber}`,
        pageNumber: selectionDraft.pageNumber,
        rects: selectionDraft.rects,
        createdAt: now,
        updatedAt: now,
      };
      await saveAnnotation(newAnnotation);
      const updated = await getAnnotationsByBookId(book.id);
      setAnnotations(updated);
      goeyToast.success('Sorotan disimpan', {
        description: `Halaman ${selectionDraft.pageNumber}`,
      });
    }

    window.getSelection()?.removeAllRanges();
    setSelectionDraft(null);
  };

  const handleDeletePdfAnnotation = async () => {
    if (!selectionDraft?.existingId) return;
    await removeAnnotation(selectionDraft.existingId);
    const updated = await getAnnotationsByBookId(book.id);
    setAnnotations(updated);
    setSelectionDraft(null);
    goeyToast.info('Sorotan dihapus');
  };

  const renderHighlightLayer = (pageNumber: number) => {
    const pageHighlights = annotations.filter(
      (a) => a.format === 'pdf' && a.pageNumber === pageNumber && a.rects?.length
    );
    if (pageHighlights.length === 0) return null;

    return (
      <div className="absolute inset-0 pointer-events-none z-[12]">
        {pageHighlights.map((ann) =>
          ann.rects?.map((r, idx) => (
            <button
              key={`${ann.id}-${idx}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelectionDraft({
                  existingId: ann.id,
                  pageNumber,
                  quote: ann.quote,
                  rects: ann.rects || [],
                  color: ann.color,
                  note: ann.note,
                });
              }}
              aria-label={`Sorotan: ${ann.quote}`}
              className="absolute pointer-events-auto rounded-[2px] cursor-pointer transition-opacity hover:opacity-85"
              style={{
                left: `${r.x * 100}%`,
                top: `${r.y * 100}%`,
                width: `${r.width * 100}%`,
                height: `${r.height * 100}%`,
                backgroundColor: HIGHLIGHT_COLORS[ann.color].fill,
              }}
            />
          ))
        )}
      </div>
    );
  };

  const handleSingleCanvasTap = (e: React.MouseEvent<HTMLElement>) => {
    const sel = typeof window !== 'undefined' ? window.getSelection() : null;
    if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) {
      return;
    }

    const stage = stageRef.current;
    const isZoomed = stage
      ? stage.scrollWidth > stage.clientWidth + 6 || stage.scrollHeight > stage.clientHeight + 6
      : false;
    if (isZoomed) {
      setIsControlsVisible(!isControlsVisible);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    if (relX < 0.25) {
      handlePrevPage();
    } else if (relX > 0.75) {
      handleNextPage();
    } else {
      setIsControlsVisible(!isControlsVisible);
    }
  };

  return (
    <div
      ref={containerRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className="w-full h-full flex flex-col items-center justify-center relative select-none overflow-hidden"
    >
      {/* Dark Mode Ambient Spotlight */}
      {settings.theme === 'dark' && settings.pdfDarkModeStyle === 'ambient' && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 50% 45%, rgba(245, 158, 11, 0.05) 0%, rgba(12, 12, 14, 0) 70%)',
          }}
        />
      )}

      {/* Loading Skeleton */}
      {isLoading && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-inherit">
          <div
            className="w-10 h-10 border-3 border-t-transparent rounded-full animate-spin"
            style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }}
          />
          <p className="text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Membuka lembaran buku...
          </p>
        </div>
      )}

      {/* Scanned PDF Notice (no text layer available) */}
      {!isLoading &&
        (isTwoPage
          ? scannedPages[leftPage] === true && (!rightPage || scannedPages[rightPage] === true)
          : scannedPages[currentPage] === true) && (
          <div
            role="status"
            className="fixed top-14 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1.5 rounded-xl border text-[11px] font-semibold shadow-md backdrop-blur-md max-w-[92vw]"
            style={{
              backgroundColor: 'var(--bg-surface-elevated)',
              borderColor: 'var(--border-color)',
              color: 'var(--text-secondary)',
            }}
          >
            <AlertCircle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span>
              PDF hasil pindai (tanpa lapisan teks) — seleksi & sorotan teks tidak tersedia.
            </span>
          </div>
        )}

      {/* Main Reading Stage — scrollable when zoomed in or in continuous scroll mode */}
      <div
        ref={stageRef}
        className={`relative w-full h-full overflow-auto flex p-2 sm:p-4 touch-pan-x touch-pan-y ${
          isScrollMode ? 'flex-col items-center gap-4 pb-20' : ''
        } ${
          isLoading ? 'opacity-0' : 'opacity-100 transition-opacity duration-200'
        }`}
      >
        {isPdfReflow ? (
          <div className="w-full max-w-2xl mx-auto px-4 sm:px-8 py-6">
            <div
              className="rounded-2xl border p-4 sm:p-6 shadow-sm space-y-4"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                    Mode Reflow Teks · Halaman {currentPage} / {totalPages}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setPdfReflow(false)}
                  aria-label="Kembali ke Tampilan Halaman Asli"
                  className="px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                  style={{ borderColor: 'var(--border-color)' }}
                >
                  Kembali ke Tampilan Halaman Asli
                </button>
              </div>

              {reflowLoading ? (
                <p className="text-sm py-8 text-center" style={{ color: 'var(--text-secondary)' }}>
                  Menyusun ulang teks halaman...
                </p>
              ) : !reflowData?.hasExtractableText ? (
                <div className="p-4 rounded-xl border text-xs space-y-2" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}>
                  <p className="font-bold">Halaman ini tidak memiliki lapisan teks yang dapat di-reflow.</p>
                  <p style={{ color: 'var(--text-secondary)' }}>
                    Halaman tampak berupa pindaian atau gambar. Gunakan Tampilan Halaman Asli untuk membaca dokumen ini.
                  </p>
                </div>
              ) : (
                <>
                  {reflowData.isLikelyComplexLayout && (
                    <div className="p-3 rounded-xl border text-xs" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}>
                      Halaman ini memiliki tata letak kompleks (tabel/multi-kolom). Jika susunan teks kurang rapi, kembali ke Tampilan Halaman Asli.
                    </div>
                  )}
                  <div
                    className={`space-y-4 select-text ${
                      settings.fontFamily === 'serif'
                        ? 'font-editorial'
                        : settings.fontFamily === 'mono'
                        ? 'font-mono'
                        : 'font-sans'
                    }`}
                    style={{
                      fontSize: `${settings.fontSize}px`,
                      lineHeight: settings.lineHeight,
                    }}
                  >
                    {reflowData.paragraphs.map((para, idx) => (
                      <p key={idx} className="leading-relaxed">
                        {para}
                      </p>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        ) : isScrollMode ? (
          (() => {
            const visibleSet = new Set(getVisibleScrollWindow(currentPage, totalPages, 2));
            return (
              <div
                className="w-full flex flex-col items-center gap-4 py-2"
                style={{
                  transform: pinchRatio !== 1 ? `scale(${pinchRatio})` : undefined,
                  transformOrigin: 'top center',
                }}
              >
                {Array.from({ length: totalPages }, (_, idx) => {
                  const pNum = idx + 1;
                  return (
                    <PdfScrollPage
                      key={pNum}
                      pageNumber={pNum}
                      shouldRender={visibleSet.has(pNum)}
                      scale={scale}
                      basePageWidth={basePageSize.width}
                      basePageHeight={basePageSize.height}
                      cropBox={getCropBoxForPage(pNum)}
                      themeFilter={getThemeFilter()}
                      boxShadow={getPageBoxShadow()}
                      renderPage={renderScrollPage}
                      renderHighlights={renderHighlightLayer}
                      onTextSelection={handleTextSelectionCheck}
                      registerPageElement={registerScrollPageElement}
                    />
                  );
                })}
              </div>
            );
          })()
        ) : (
        <div
          className="relative m-auto flex items-center justify-center"
          style={{
            transform: pinchRatio !== 1 ? `scale(${pinchRatio})` : undefined,
            transformOrigin: 'center center',
            willChange: pinchRatio !== 1 ? 'transform' : undefined,
          }}
        >
        {/* Previous Page Button - Rapid Clicking Enabled */}
        <button
          onClick={handlePrevPage}
          disabled={isPrevDisabled}
          aria-label="Halaman Sebelumnya"
          className="hidden md:flex absolute left-[-64px] top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-2xl items-center justify-center border shadow-lg transition-all active:scale-90 disabled:opacity-20 disabled:pointer-events-none cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-surface-elevated)',
            borderColor: 'var(--border-color)',
            color: 'var(--text-primary)',
          }}
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        {/* BOOK CONTAINER WITH REALISTIC PHYSICAL STAGE */}
        <RealisticBookStage
          ref={bookStageRef}
          theme={settings.theme}
          animationMode={settings.pageTurnAnimation}
          soundEnabled={settings.soundEffects}
          progressRatio={totalPages > 1 ? (effectiveProgressPage - 1) / (totalPages - 1) : 0}
          totalItems={totalPages}
          canTurnNext={!isNextDisabled}
          canTurnPrev={!isPrevDisabled}
          isInteractionBlocked={
            Boolean(selectionDraft) ||
            isPinching ||
            isZoomedOverflow
          }
          onCommitTurn={handleCommitTurn}
          prepareTurnPreview={prepareTurnPreview}
          captureCurrentSnapshot={captureCurrentSnapshot}
        >
        {!isTwoPage ? (
          /* SINGLE PAGE VIEW */
          (() => {
            const cropBox = getCropBoxForPage(currentPage);
            const fullW = Math.floor(basePageSize.width * scale);
            const fullH = Math.floor(basePageSize.height * scale);
            const isCropped =
              cropBox.x !== 0 || cropBox.y !== 0 || cropBox.width !== 1 || cropBox.height !== 1;
            const frameW = Math.max(120, Math.floor(fullW * cropBox.width));
            const frameH = Math.max(120, Math.floor(fullH * cropBox.height));
            const offsetX = Math.floor(cropBox.x * fullW);
            const offsetY = Math.floor(cropBox.y * fullH);

            return (
              <div className="relative">
                {/* Book Paper (warm ivory paper gradient matching LuminaRead-Book.html) */}
                <div
                  style={{
                    width: isCropped ? `${frameW}px` : undefined,
                    height: isCropped ? `${frameH}px` : undefined,
                    filter: getThemeFilter(),
                    background:
                      settings.theme === 'dark'
                        ? '#14171f'
                        : settings.theme === 'sepia'
                        ? 'linear-gradient(90deg,#d1c1a2,#f1e6cf 2%,#e0d1b4 3%,#f3e9d2 6%,#fff9e8 22%,#f9f0da 98%,#eddfc2)'
                        : 'linear-gradient(90deg,#e6e3dc,#f7f5f0 2%,#ece9e2 3%,#faf9f6 7%,#ffffff 22%,#fcfbf8 98%,#f2efe9)',
                  }}
                  className="relative rounded-[2px_5px_5px_2px] overflow-hidden"
                >
                  {/* Book Spine crease shadow on left */}
                  <div className="absolute inset-y-0 left-0 w-5 pointer-events-none bg-gradient-to-r from-black/15 via-black/5 to-transparent z-10" />

                  {/* Canvas + Highlight Overlay + Aligned TextLayer */}
                  <div
                    className="relative"
                    style={{
                      transform:
                        isCropped && (offsetX !== 0 || offsetY !== 0)
                          ? `translate(${-offsetX}px, ${-offsetY}px)`
                          : undefined,
                    }}
                    onClick={handleSingleCanvasTap}
                    onMouseUp={(e) =>
                      handleTextSelectionCheck(
                        currentPage,
                        e.currentTarget.querySelector('.pdf-text-layer') as HTMLDivElement | null
                      )
                    }
                    onTouchEnd={(e) =>
                      handleTextSelectionCheck(
                        currentPage,
                        e.currentTarget.querySelector('.pdf-text-layer') as HTMLDivElement | null
                      )
                    }
                  >
                    <canvas
                      ref={leftCanvasRef}
                      className="block cursor-pointer"
                      style={{
                        mixBlendMode: settings.theme === 'dark' ? 'normal' : 'multiply',
                      }}
                    />
                    {renderHighlightLayer(currentPage)}
                    <div ref={leftTextLayerRef} className="pdf-text-layer absolute inset-0 select-text z-[15]" />
                  </div>
                </div>
              </div>
            );
          })()
        ) : (
          /* TWO-PAGE SPREAD VIEW (DUAL PAGE / OPEN BOOK) */
          <div
            className="relative flex items-center shadow-2xl rounded-lg"
            style={{
              transform: isAnimating
                ? slideDirection === 'next'
                  ? 'translateX(-14px)'
                  : 'translateX(14px)'
                : 'translateX(0)',
              transition: isAnimating ? 'transform 0.08s ease-out' : 'transform 0.12s ease-out',
              filter: getThemeFilter(),
              boxShadow: getPageBoxShadow(),
            }}
          >
            {/* Left stacked pages depth */}
            <div
              className="absolute -left-2 top-1.5 bottom-1.5 w-2 rounded-l-xs pointer-events-none transition-colors"
              style={{
                backgroundColor: settings.theme === 'dark' ? '#27272A' : '#EFECE4',
                boxShadow: 'inset 1px 0 2px rgba(0,0,0,0.15)',
              }}
            />

            {/* LEFT PAGE */}
            <div className="relative rounded-l-md overflow-hidden border-y border-l border-black/10 dark:border-white/10 bg-white">
              {/* Left page inner spine shadow (right side of left page) */}
              <div className="absolute inset-y-0 right-0 w-8 pointer-events-none bg-gradient-to-l from-black/20 via-black/5 to-transparent z-10" />

              <div
                className="relative"
                onClick={(e) => {
                  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
                  if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;
                  e.stopPropagation();
                  handlePrevPage();
                }}
                onMouseUp={(e) =>
                  handleTextSelectionCheck(
                    leftPage,
                    e.currentTarget.querySelector('.pdf-text-layer') as HTMLDivElement | null
                  )
                }
                onTouchEnd={(e) =>
                  handleTextSelectionCheck(
                    leftPage,
                    e.currentTarget.querySelector('.pdf-text-layer') as HTMLDivElement | null
                  )
                }
              >
                <canvas ref={leftCanvasRef} className="block cursor-pointer" />
                {renderHighlightLayer(leftPage)}
                <div ref={leftTextLayerRef} className="pdf-text-layer absolute inset-0 select-text z-[15]" />
              </div>

              {/* Subtle page number stamp at bottom of left page */}
              <div className="absolute bottom-2 left-4 text-[10px] font-mono text-black/40 pointer-events-none select-none">
                {leftPage}
              </div>
            </div>

            {/* CENTER BOOK CREASE / SPINE BINDING */}
            <div className="w-[3px] self-stretch bg-neutral-300 dark:bg-neutral-800 shadow-inner z-20 relative flex items-center justify-center">
              <div className="w-[1px] h-full bg-black/25 dark:bg-black/60" />
            </div>

            {/* RIGHT PAGE */}
            <div
              className="relative rounded-r-md overflow-hidden border-y border-r border-black/10 dark:border-white/10 min-w-[200px] flex items-center justify-center"
              style={{
                background:
                  settings.theme === 'dark'
                    ? '#14171f'
                    : settings.theme === 'sepia'
                    ? 'linear-gradient(90deg,#f3e9d2,#fff9e8 15%,#f9f0da 98%,#eddfc2)'
                    : 'linear-gradient(90deg,#f5f3ee,#ffffff 15%,#fcfbf8 98%,#f2efe9)',
              }}
            >
              {/* Right page inner spine shadow (left side of right page) */}
              <div className="absolute inset-y-0 left-0 w-8 pointer-events-none bg-gradient-to-r from-black/20 via-black/5 to-transparent z-10" />

              {rightPage ? (
                <>
                  <div
                    className="relative"
                    onClick={(e) => {
                      const sel = typeof window !== 'undefined' ? window.getSelection() : null;
                      if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;
                      e.stopPropagation();
                      handleNextPage();
                    }}
                    onMouseUp={(e) =>
                      handleTextSelectionCheck(
                        rightPage,
                        e.currentTarget.querySelector('.pdf-text-layer') as HTMLDivElement | null
                      )
                    }
                    onTouchEnd={(e) =>
                      handleTextSelectionCheck(
                        rightPage,
                        e.currentTarget.querySelector('.pdf-text-layer') as HTMLDivElement | null
                      )
                    }
                  >
                    <canvas ref={rightCanvasRef} className="block cursor-pointer" />
                    {renderHighlightLayer(rightPage)}
                    <div ref={rightTextLayerRef} className="pdf-text-layer absolute inset-0 select-text z-[15]" />
                  </div>
                  {/* Subtle page number stamp at bottom of right page */}
                  <div className="absolute bottom-2 right-4 text-[10px] font-mono text-black/40 pointer-events-none select-none">
                    {rightPage}
                  </div>
                </>
              ) : (
                /* Endpaper for uneven total pages */
                <div
                  className="w-full h-full min-w-[300px] min-h-[380px] flex flex-col items-center justify-center p-8 text-neutral-400 select-none bg-stone-50/50"
                >
                  <div className="text-xs uppercase tracking-widest font-semibold opacity-40">
                    Akhir Buku
                  </div>
                </div>
              )}
            </div>

            {/* Right stacked pages depth */}
            <div
              className="absolute -right-2 top-1.5 bottom-1.5 w-2 rounded-r-xs pointer-events-none transition-colors"
              style={{
                backgroundColor: settings.theme === 'dark' ? '#27272A' : '#EFECE4',
                boxShadow: 'inset -1px 0 2px rgba(0,0,0,0.15)',
              }}
            />
          </div>
        )}
        </RealisticBookStage>

        {/* Next Page Button - Rapid Clicking Enabled */}
        <button
          onClick={handleNextPage}
          disabled={isNextDisabled}
          aria-label="Halaman Selanjutnya"
          className="hidden md:flex absolute right-[-64px] top-1/2 -translate-y-1/2 z-20 w-12 h-12 rounded-2xl items-center justify-center border shadow-lg transition-all active:scale-90 disabled:opacity-20 disabled:pointer-events-none cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-surface-elevated)',
            borderColor: 'var(--border-color)',
            color: 'var(--text-primary)',
          }}
        >
          <ChevronRight className="w-5 h-5" />
        </button>
        </div>
        )}
      </div>

      {/* Floating Bottom Control Capsule - Hides smoothly in Zen Mode */}
      <div
        className={`fixed bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 sm:gap-2 px-2.5 sm:px-3.5 py-1.5 rounded-2xl border shadow-xl backdrop-blur-md max-w-[calc(100vw-20px)] whitespace-nowrap transition-all duration-300 ${
          isControlsVisible ? 'translate-y-0 opacity-100' : 'translate-y-16 opacity-0 pointer-events-none'
        }`}
        style={{
          backgroundColor: 'var(--bg-surface-elevated)',
          borderColor: 'var(--border-color)',
          color: 'var(--text-primary)',
          bottom: 'max(0.75rem, env(safe-area-inset-bottom))',
        }}
      >
        <button
          onClick={handlePrevPage}
          disabled={isPrevDisabled}
          className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 active:scale-90 shrink-0 cursor-pointer"
          title="Halaman Sebelumnya"
          aria-label="Halaman Sebelumnya"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        {/* Interactive Page Indicator: Click to Jump! */}
        <button
          onClick={() => {
            setJumpInput(String(currentPage));
            setIsJumpOpen(true);
          }}
          title="Klik untuk Melompat ke Halaman Tertentu"
          className="min-h-[44px] sm:min-h-0 text-xs font-mono tabular-nums font-bold px-2 py-0.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 min-w-[54px] sm:min-w-[75px] text-center tracking-tight transition-all shrink-0 cursor-pointer"
          style={{ color: 'var(--text-primary)' }}
        >
          {isTwoPage && rightPage
            ? `${leftPage}-${rightPage} / ${totalPages}`
            : `${currentPage} / ${totalPages}`}
        </button>

        <button
          onClick={handleNextPage}
          disabled={isNextDisabled}
          className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 active:scale-90 shrink-0 cursor-pointer"
          title="Halaman Selanjutnya"
          aria-label="Halaman Selanjutnya"
        >
          <ChevronRight className="w-4 h-4" />
        </button>

        <div className="h-4 w-[1px] mx-0.5 shrink-0" style={{ backgroundColor: 'var(--border-color)' }} />

        {/* Mobile compact Display/Zoom panel toggle (< sm) */}
        <button
          type="button"
          onClick={() => setIsMobileDisplayPanelOpen((prev) => !prev)}
          aria-expanded={isMobileDisplayPanelOpen}
          aria-label="Kontrol Zoom & Tampilan"
          title="Kontrol Zoom & Tampilan"
          className="sm:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors cursor-pointer shrink-0"
          style={{
            backgroundColor: isMobileDisplayPanelOpen ? 'var(--accent-bg)' : 'transparent',
            color: isMobileDisplayPanelOpen ? 'var(--accent-text)' : 'var(--text-primary)',
          }}
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>

        {/* Desktop / Tablet inline controls (sm+) */}
        <div className="hidden sm:flex items-center gap-1.5">
          {/* Two-Page Spread Quick Toggle */}
          <button
            onClick={() => {
              toggleTwoPageSpread();
              goeyToast.info(
                !settings.twoPageSpread ? 'Mode 2 Halaman (Buku Terbuka)' : 'Mode 1 Halaman',
                { duration: 2000 }
              );
            }}
            className={`flex items-center gap-1 px-2 py-1 rounded-xl text-xs font-bold border transition-all shrink-0 cursor-pointer ${
              settings.twoPageSpread
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
                : 'border-transparent hover:bg-black/5 dark:hover:bg-white/10 opacity-75 hover:opacity-100'
            }`}
            title={
              settings.twoPageSpread
                ? 'Ganti ke Mode 1 Halaman'
                : 'Ganti ke Mode 2 Halaman (Buku Terbuka)'
            }
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span className="text-[11px]">
              {settings.twoPageSpread ? '2 Hal' : '1 Hal'}
            </span>
          </button>

          <div className="h-4 w-[1px] mx-0.5 shrink-0" style={{ backgroundColor: 'var(--border-color)' }} />

          {/* Dark Mode Style Toggle */}
          {settings.theme === 'dark' && (
            <>
              <button
                onClick={() =>
                  setPdfDarkModeStyle(
                    settings.pdfDarkModeStyle === 'ambient' ? 'invert' : 'ambient'
                  )
                }
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold border transition-all shrink-0 whitespace-nowrap cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent-bg)',
                  borderColor: 'var(--accent)',
                  color: 'var(--accent-text)',
                }}
                title="Ganti Mode Tampilan Gelap (Lampu Meja vs Invert Teks)"
              >
                {settings.pdfDarkModeStyle === 'ambient' ? (
                  <>
                    <Lamp className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span className="text-[11px]">Lampu Meja</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    <span className="text-[11px]">Invert Halus</span>
                  </>
                )}
              </button>
              <div className="h-4 w-[1px] mx-0.5 shrink-0" style={{ backgroundColor: 'var(--border-color)' }} />
            </>
          )}

          <button
            onClick={() => applyZoomWithCenter((s) => Math.max(0.35, Number((s - 0.15).toFixed(2))))}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
            title="Perkecil"
            aria-label="Perkecil"
          >
            <ZoomOut className="w-4 h-4" />
          </button>

          <button
            onClick={() => {
              const nextFit = pdfFitMode === 'fit-width' ? 'fit-page' : 'fit-width';
              setPdfFitMode(nextFit);
              adjustScaleToFit(isTwoPage, nextFit);
            }}
            className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-colors shrink-0 cursor-pointer ${
              pdfFitMode === 'fit-width'
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                : 'hover:bg-black/5 dark:hover:bg-white/10'
            }`}
            title={pdfFitMode === 'fit-width' ? 'Ubah ke Fit Page' : 'Ubah ke Fit Width'}
          >
            {pdfFitMode === 'fit-width' ? 'Fit Width' : 'Fit Page'}
          </button>

          <button
            onClick={() => {
              setPdfFitMode('fit-page');
              adjustScaleToFit(isTwoPage, 'fit-page');
            }}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
            title="Pas ke Layar"
            aria-label="Pas ke Layar"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => applyZoomWithCenter((s) => Math.min(3.0, Number((s + 0.15).toFixed(2))))}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
            title="Perbesar"
            aria-label="Perbesar"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Expandable Mobile Bottom Display Panel (< sm) with >= 44px Touch Targets */}
      {isControlsVisible && isMobileDisplayPanelOpen && (
        <div
          role="region"
          aria-label="Panel Zoom dan Tampilan PDF"
          className="sm:hidden fixed left-1/2 -translate-x-1/2 z-30 flex flex-wrap items-center justify-center gap-1.5 p-2 rounded-2xl border shadow-xl backdrop-blur-md max-w-[calc(100vw-20px)]"
          style={{
            bottom: 'calc(max(0.75rem, env(safe-area-inset-bottom)) + 60px)',
            backgroundColor: 'var(--bg-surface-elevated)',
            borderColor: 'var(--border-color)',
            color: 'var(--text-primary)',
          }}
        >
          <button
            type="button"
            onClick={() => applyZoomWithCenter((s) => Math.max(0.35, Number((s - 0.15).toFixed(2))))}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            style={{ borderColor: 'var(--border-subtle)' }}
            aria-label="Perkecil"
            title="Perkecil"
          >
            <ZoomOut className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              const nextFit = pdfFitMode === 'fit-width' ? 'fit-page' : 'fit-width';
              setPdfFitMode(nextFit);
              adjustScaleToFit(isTwoPage, nextFit);
            }}
            className="min-h-[44px] px-3 rounded-xl border text-xs font-bold whitespace-nowrap cursor-pointer"
            style={{
              backgroundColor: pdfFitMode === 'fit-width' ? 'var(--accent-bg)' : 'transparent',
              borderColor: pdfFitMode === 'fit-width' ? 'var(--accent)' : 'var(--border-subtle)',
              color: pdfFitMode === 'fit-width' ? 'var(--accent-text)' : 'var(--text-primary)',
            }}
          >
            {pdfFitMode === 'fit-width' ? 'Fit Width' : 'Fit Page'}
          </button>

          <button
            type="button"
            onClick={() => {
              setPdfFitMode('fit-page');
              adjustScaleToFit(isTwoPage, 'fit-page');
            }}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            style={{ borderColor: 'var(--border-subtle)' }}
            aria-label="Pas ke Layar"
            title="Pas ke Layar"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => applyZoomWithCenter((s) => Math.min(3.0, Number((s + 0.15).toFixed(2))))}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            style={{ borderColor: 'var(--border-subtle)' }}
            aria-label="Perbesar"
            title="Perbesar"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              toggleTwoPageSpread();
              goeyToast.info(
                !settings.twoPageSpread ? 'Mode 2 Halaman (Buku Terbuka)' : 'Mode 1 Halaman',
                { duration: 2000 }
              );
            }}
            className="min-h-[44px] px-3 flex items-center gap-1.5 rounded-xl border text-xs font-bold whitespace-nowrap cursor-pointer"
            style={{
              backgroundColor: settings.twoPageSpread ? 'var(--accent-bg)' : 'transparent',
              borderColor: settings.twoPageSpread ? 'var(--accent)' : 'var(--border-subtle)',
              color: settings.twoPageSpread ? 'var(--accent-text)' : 'var(--text-primary)',
            }}
          >
            <BookOpen className="w-4 h-4" />
            <span>{settings.twoPageSpread ? '2 Hal' : '1 Hal'}</span>
          </button>

          {settings.theme === 'dark' && (
            <button
              type="button"
              onClick={() =>
                setPdfDarkModeStyle(
                  settings.pdfDarkModeStyle === 'ambient' ? 'invert' : 'ambient'
                )
              }
              className="min-h-[44px] px-3 flex items-center gap-1.5 rounded-xl border text-xs font-bold whitespace-nowrap cursor-pointer"
              style={{
                backgroundColor: 'var(--accent-bg)',
                borderColor: 'var(--accent)',
                color: 'var(--accent-text)',
              }}
            >
              {settings.pdfDarkModeStyle === 'ambient' ? (
                <>
                  <Lamp className="w-4 h-4" />
                  <span>Lampu Meja</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4" />
                  <span>Invert Halus</span>
                </>
              )}
            </button>
          )}
        </div>
      )}

      {/* JUMP TO PAGE MODAL / SCRUBBER POPOVER */}
      {isJumpOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-150"
          onClick={() => setIsJumpOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border p-5 shadow-2xl space-y-4"
            style={{
              backgroundColor: 'var(--bg-surface-elevated)',
              borderColor: 'var(--border-color)',
              color: 'var(--text-primary)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Search className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                <h3 className="text-sm font-bold">Lompat ke Halaman</h3>
              </div>
              <button
                onClick={() => setIsJumpOpen(false)}
                className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Direct Number Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const pageNum = parseInt(jumpInput, 10);
                if (!isNaN(pageNum)) {
                  handleExecuteJump(pageNum);
                }
              }}
              className="flex items-center gap-2"
            >
              <input
                type="number"
                min={1}
                max={totalPages}
                value={jumpInput}
                autoFocus
                onChange={(e) => setJumpInput(e.target.value)}
                placeholder={`1 - ${totalPages}`}
                className="flex-1 px-3.5 py-2 rounded-xl border text-base font-bold focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-white font-bold text-xs shadow-md transition-all active:scale-95 cursor-pointer"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                Buka
              </button>
            </form>

            {/* Quick Interactive Slider Scrubber */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                <span>Hal 1</span>
                <span className="font-bold" style={{ color: 'var(--accent)' }}>
                  {Math.round(((parseInt(jumpInput, 10) || currentPage) / totalPages) * 100)}%
                </span>
                <span>Hal {totalPages}</span>
              </div>
              <input
                type="range"
                min={1}
                max={totalPages}
                value={parseInt(jumpInput, 10) || currentPage}
                onChange={(e) => setJumpInput(e.target.value)}
                className="w-full accent-amber-600 cursor-pointer"
              />
            </div>

            {/* Quick Jump Shortcuts */}
            <div className="grid grid-cols-3 gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <button
                onClick={() => handleExecuteJump(1)}
                className="p-2 rounded-lg border text-[11px] font-bold hover:bg-black/5 dark:hover:bg-white/5"
                style={{ borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}
              >
                Halaman 1
              </button>
              <button
                onClick={() => handleExecuteJump(Math.round(totalPages / 2))}
                className="p-2 rounded-lg border text-[11px] font-bold hover:bg-black/5 dark:hover:bg-white/5"
                style={{ borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}
              >
                Tengah ({Math.round(totalPages / 2)})
              </button>
              <button
                onClick={() => handleExecuteJump(totalPages)}
                className="p-2 rounded-lg border text-[11px] font-bold hover:bg-black/5 dark:hover:bg-white/5"
                style={{ borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}
              >
                Akhir ({totalPages})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Selection / Annotation Popover */}
      {selectionDraft && (
        <SelectionPopover
          quote={selectionDraft.quote}
          bookTitle={book.title}
          author={book.author}
          locationLabel={`Halaman ${selectionDraft.pageNumber}`}
          initialColor={selectionDraft.color}
          initialNote={selectionDraft.note}
          isEditingExisting={Boolean(selectionDraft.existingId)}
          onCopy={async () => {
            try {
              await navigator.clipboard.writeText(selectionDraft.quote);
              goeyToast.success('Teks disalin');
            } catch {
              goeyToast.error('Gagal menyalin teks');
            }
            window.getSelection()?.removeAllRanges();
            setSelectionDraft(null);
          }}
          onSave={handleSavePdfAnnotation}
          onDelete={selectionDraft.existingId ? handleDeletePdfAnnotation : undefined}
          onClose={() => {
            window.getSelection()?.removeAllRanges();
            setSelectionDraft(null);
          }}
        />
      )}
    </div>
  );
}
