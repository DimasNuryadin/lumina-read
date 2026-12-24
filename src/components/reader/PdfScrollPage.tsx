'use client';

import React, { useEffect, useRef } from 'react';
import type { CropBox } from '@/lib/reader/pdfLayout';
import { FULL_PAGE_CROP_BOX } from '@/lib/reader/pdfLayout';

interface PdfScrollPageProps {
  pageNumber: number;
  shouldRender: boolean;
  scale: number;
  basePageWidth: number;
  basePageHeight: number;
  cropBox: CropBox;
  themeFilter: string;
  boxShadow: string;
  renderPage: (
    pageNum: number,
    canvas: HTMLCanvasElement,
    textLayerEl: HTMLDivElement,
    renderTaskRef?: React.MutableRefObject<{ cancel: () => void; promise?: Promise<unknown> } | null>,
    isCancelled?: () => boolean
  ) => Promise<void>;
  renderHighlights: (pageNum: number) => React.ReactNode;
  onTextSelection: (pageNum: number, textLayerEl: HTMLDivElement | null) => void;
  registerPageElement: (pageNum: number, el: HTMLDivElement | null) => void;
}

export default function PdfScrollPage({
  pageNumber,
  shouldRender,
  scale,
  basePageWidth,
  basePageHeight,
  cropBox = FULL_PAGE_CROP_BOX,
  themeFilter,
  boxShadow,
  renderPage,
  renderHighlights,
  onTextSelection,
  registerPageElement,
}: PdfScrollPageProps) {
  const slotRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const renderTaskRef = useRef<{ cancel: () => void; promise?: Promise<unknown> } | null>(null);

  const fullWidth = Math.floor(basePageWidth * scale);
  const fullHeight = Math.floor(basePageHeight * scale);
  const frameWidth = Math.max(120, Math.floor(fullWidth * cropBox.width));
  const frameHeight = Math.max(120, Math.floor(fullHeight * cropBox.height));
  const offsetX = Math.floor(cropBox.x * fullWidth);
  const offsetY = Math.floor(cropBox.y * fullHeight);

  useEffect(() => {
    registerPageElement(pageNumber, slotRef.current);
    return () => registerPageElement(pageNumber, null);
  }, [pageNumber, registerPageElement]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const textLayer = textLayerRef.current;
    if (!shouldRender) {
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
        renderTaskRef.current = null;
      }
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      if (textLayer) {
        textLayer.innerHTML = '';
      }
      return;
    }

    let cancelled = false;
    if (canvas && textLayer) {
      renderPage(pageNumber, canvas, textLayer, renderTaskRef, () => cancelled);
    }

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [shouldRender, pageNumber, scale, renderPage]);

  return (
    <div
      ref={slotRef}
      data-pdf-page={pageNumber}
      className="relative mx-auto rounded-md overflow-hidden border border-black/10 dark:border-white/10 bg-white shrink-0"
      style={{
        width: `${frameWidth}px`,
        height: `${frameHeight}px`,
        filter: themeFilter,
        boxShadow,
      }}
    >
      {shouldRender ? (
        <div
          className="relative"
          style={{
            width: `${fullWidth}px`,
            height: `${fullHeight}px`,
            transform:
              offsetX !== 0 || offsetY !== 0
                ? `translate(${-offsetX}px, ${-offsetY}px)`
                : undefined,
          }}
          onMouseUp={() => onTextSelection(pageNumber, textLayerRef.current)}
          onTouchEnd={() => onTextSelection(pageNumber, textLayerRef.current)}
        >
          <canvas ref={canvasRef} className="block" />
          {renderHighlights(pageNumber)}
          <div
            ref={textLayerRef}
            className="pdf-text-layer absolute inset-0 select-text z-[15]"
          />
        </div>
      ) : (
        <div className="w-full h-full flex items-center justify-center text-xs font-mono text-stone-400">
          Halaman {pageNumber}
        </div>
      )}

      <div className="absolute bottom-2 right-3 px-2 py-0.5 rounded bg-black/45 text-white text-[10px] font-mono pointer-events-none select-none z-20">
        {pageNumber}
      </div>
    </div>
  );
}
