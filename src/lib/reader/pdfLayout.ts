import type { CropInsets, PdfFitMode, PdfRect } from '@/types/book';

export interface CropBox {
  x: number; // 0..1
  y: number; // 0..1
  width: number; // >0..1
  height: number; // >0..1
}

export const FULL_PAGE_CROP_BOX: CropBox = {
  x: 0,
  y: 0,
  width: 1,
  height: 1,
};

const MAX_INSET = 0.35;
const MIN_CROP_SPAN = 0.3;

/**
 * Clamps manual crop insets and converts them to a normalized CropBox (0..1).
 */
export function insetsToCropBox(insets?: CropInsets): CropBox {
  if (!insets) return FULL_PAGE_CROP_BOX;
  const left = Math.max(0, Math.min(MAX_INSET, insets.left || 0));
  const right = Math.max(0, Math.min(MAX_INSET, insets.right || 0));
  const top = Math.max(0, Math.min(MAX_INSET, insets.top || 0));
  const bottom = Math.max(0, Math.min(MAX_INSET, insets.bottom || 0));

  const width = Math.max(MIN_CROP_SPAN, 1 - left - right);
  const height = Math.max(MIN_CROP_SPAN, 1 - top - bottom);

  return {
    x: Number(Math.min(1 - width, left).toFixed(4)),
    y: Number(Math.min(1 - height, top).toFixed(4)),
    width: Number(width.toFixed(4)),
    height: Number(height.toFixed(4)),
  };
}

/**
 * Detects content bounding box on a single rendered PDF page (RGBA pixel buffer)
 * so alternating left/right margins, wide tables, and edge-to-edge images are
 * handled accurately per page.
 */
export function detectPageContentBounds(
  pixels: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  options?: { paddingRatio?: number; colorTolerance?: number }
): CropBox {
  if (width <= 4 || height <= 4 || pixels.length < width * height * 4) {
    return FULL_PAGE_CROP_BOX;
  }

  // Sample 4 corners to infer paper background color
  const sampleOffsets = [
    0,
    (width - 1) * 4,
    (height - 1) * width * 4,
    ((height - 1) * width + (width - 1)) * 4,
  ];
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  for (const off of sampleOffsets) {
    bgR += pixels[off];
    bgG += pixels[off + 1];
    bgB += pixels[off + 2];
  }
  bgR /= 4;
  bgG /= 4;
  bgB /= 4;

  const tolerance = options?.colorTolerance ?? 24;
  const paddingRatio = options?.paddingRatio ?? 0.025;

  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      const idx = rowOffset + x * 4;
      const a = pixels[idx + 3];
      if (a < 10) continue;

      const dr = Math.abs(pixels[idx] - bgR);
      const dg = Math.abs(pixels[idx + 1] - bgG);
      const db = Math.abs(pixels[idx + 2] - bgB);

      if (dr > tolerance || dg > tolerance || db > tolerance) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  // Blank or uniform page -> do not crop
  if (maxX <= minX || maxY <= minY) {
    return FULL_PAGE_CROP_BOX;
  }

  const rawLeft = Math.max(0, minX / width - paddingRatio);
  const rawTop = Math.max(0, minY / height - paddingRatio);
  const rawRight = Math.min(1, (maxX + 1) / width + paddingRatio);
  const rawBottom = Math.min(1, (maxY + 1) / height + paddingRatio);

  const boxWidth = Math.max(MIN_CROP_SPAN, rawRight - rawLeft);
  const boxHeight = Math.max(MIN_CROP_SPAN, rawBottom - rawTop);

  return {
    x: Number(Math.max(0, Math.min(1 - boxWidth, rawLeft)).toFixed(4)),
    y: Number(Math.max(0, Math.min(1 - boxHeight, rawTop)).toFixed(4)),
    width: Number(Math.min(1, boxWidth).toFixed(4)),
    height: Number(Math.min(1, boxHeight).toFixed(4)),
  };
}

/**
 * Computes PDF scale factor for Fit Page / Fit Width considering active cropBox and spread mode.
 */
export function computePdfViewportScale(
  rawPageWidth: number,
  rawPageHeight: number,
  availableWidth: number,
  availableHeight: number,
  fitMode: PdfFitMode,
  isTwoPage: boolean,
  cropBox: CropBox = FULL_PAGE_CROP_BOX
): number {
  const effectiveW = Math.max(1, rawPageWidth * cropBox.width);
  const effectiveH = Math.max(1, rawPageHeight * cropBox.height);
  const targetWidth = isTwoPage ? availableWidth / 2 : availableWidth;

  const scaleByWidth = targetWidth / effectiveW;
  const scaleByHeight = availableHeight / effectiveH;

  const rawScale =
    fitMode === 'fit-width'
      ? scaleByWidth
      : Math.min(scaleByWidth, scaleByHeight);

  const maxScale = isTwoPage ? 1.5 : 2.5;
  return Number(Math.min(maxScale, Math.max(0.35, rawScale)).toFixed(2));
}

/**
 * Maps an original-page relative PdfRect (0..1) to percentage styles inside a cropped viewport.
 */
export function fullRectToCroppedStyle(
  rect: PdfRect,
  cropBox: CropBox = FULL_PAGE_CROP_BOX
): { left: string; top: string; width: string; height: string } {
  const left = ((rect.x - cropBox.x) / cropBox.width) * 100;
  const top = ((rect.y - cropBox.y) / cropBox.height) * 100;
  const width = (rect.width / cropBox.width) * 100;
  const height = (rect.height / cropBox.height) * 100;

  return {
    left: `${left}%`,
    top: `${top}%`,
    width: `${width}%`,
    height: `${height}%`,
  };
}

/**
 * Returns the page numbers that should be rendered in continuous scroll mode
 * (visible page + nearby buffer pages).
 */
export function getVisibleScrollWindow(
  currentPage: number,
  totalPages: number,
  radius = 2
): number[] {
  const safeTotal = Math.max(1, totalPages);
  const clamped = Math.max(1, Math.min(safeTotal, currentPage));
  const start = Math.max(1, clamped - radius);
  const end = Math.min(safeTotal, clamped + radius);
  const pages: number[] = [];
  for (let p = start; p <= end; p++) {
    pages.push(p);
  }
  return pages;
}
