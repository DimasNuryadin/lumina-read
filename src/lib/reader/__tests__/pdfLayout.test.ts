import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  FULL_PAGE_CROP_BOX,
  computePdfViewportScale,
  detectPageContentBounds,
  fullRectToCroppedStyle,
  getVisibleScrollWindow,
  insetsToCropBox,
} from '@/lib/reader/pdfLayout';
import { db, getBookById, saveBook, updateBookPreferences } from '@/lib/db';
import { useReaderStore } from '@/lib/store/useReaderStore';
import type { Book } from '@/types/book';

function makeRgbaBuffer(
  width: number,
  height: number,
  drawRect: { x: number; y: number; w: number; h: number }
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  // Fill white paper background
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = 255;
    buf[i + 1] = 255;
    buf[i + 2] = 255;
    buf[i + 3] = 255;
  }
  // Draw dark content block
  for (let y = drawRect.y; y < drawRect.y + drawRect.h; y++) {
    for (let x = drawRect.x; x < drawRect.x + drawRect.w; x++) {
      const idx = (y * width + x) * 4;
      buf[idx] = 30;
      buf[idx + 1] = 30;
      buf[idx + 2] = 30;
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

describe('P4 PDF Layout, Margin Crop & Scroll Virtualization', () => {
  it('detects alternating left/right margins per page, wide tables, and edge-to-edge images', () => {
    const w = 100;
    const h = 100;

    // Odd page: narrow left margin, wide right margin
    const oddPixels = makeRgbaBuffer(w, h, { x: 8, y: 12, w: 52, h: 72 });
    const oddBox = detectPageContentBounds(oddPixels, w, h, { paddingRatio: 0.02 });
    expect(oddBox.x).toBeLessThan(0.1);
    expect(oddBox.x + oddBox.width).toBeLessThan(0.7);

    // Even page: wide left margin, narrow right margin
    const evenPixels = makeRgbaBuffer(w, h, { x: 38, y: 12, w: 54, h: 72 });
    const evenBox = detectPageContentBounds(evenPixels, w, h, { paddingRatio: 0.02 });
    expect(evenBox.x).toBeGreaterThan(0.3);
    expect(evenBox.x + evenBox.width).toBeGreaterThan(0.9);

    // Wide table / edge-to-edge image keeps full width
    const fullBleed = makeRgbaBuffer(w, h, { x: 1, y: 5, w: 98, h: 90 });
    const fullBox = detectPageContentBounds(fullBleed, w, h, { paddingRatio: 0.02 });
    expect(fullBox.x).toBe(0);
    expect(fullBox.width).toBe(1);
  });

  it('computes Fit Page and Fit Width scales respecting cropBox', () => {
    // 600x800 page inside 360x640 mobile viewport
    const fitPage = computePdfViewportScale(600, 800, 360, 640, 'fit-page', false, FULL_PAGE_CROP_BOX);
    expect(fitPage).toBe(0.6);

    const fitWidthUncropped = computePdfViewportScale(600, 800, 360, 640, 'fit-width', false, FULL_PAGE_CROP_BOX);
    expect(fitWidthUncropped).toBe(0.6);

    // With 50% width crop, Fit Width zooms in to 1.2x
    const fitWidthCropped = computePdfViewportScale(600, 800, 360, 640, 'fit-width', false, {
      x: 0.25,
      y: 0.1,
      width: 0.5,
      height: 0.8,
    });
    expect(fitWidthCropped).toBe(1.2);
  });

  it('maps original-page highlight coordinates accurately into cropped space', () => {
    const style = fullRectToCroppedStyle(
      { x: 0.25, y: 0.3, width: 0.5, height: 0.1 },
      { x: 0.2, y: 0.1, width: 0.6, height: 0.8 }
    );
    expect(parseFloat(style.left)).toBeCloseTo(8.333, 2);
    expect(parseFloat(style.top)).toBeCloseTo(25, 2);
    expect(parseFloat(style.width)).toBeCloseTo(83.333, 2);
    expect(parseFloat(style.height)).toBeCloseTo(12.5, 2);

    const manualBox = insetsToCropBox({ left: 0.1, right: 0.1, top: 0.05, bottom: 0.05 });
    expect(manualBox).toEqual({ x: 0.1, y: 0.05, width: 0.8, height: 0.9 });
  });

  it('computes bounded visible scroll window for PDF virtualization', () => {
    expect(getVisibleScrollWindow(1, 20, 2)).toEqual([1, 2, 3]);
    expect(getVisibleScrollWindow(10, 20, 2)).toEqual([8, 9, 10, 11, 12]);
    expect(getVisibleScrollWindow(20, 20, 2)).toEqual([18, 19, 20]);
  });
});

describe('P4 Per-Book Preferences Persistence', () => {
  beforeEach(async () => {
    await db.open();
    useReaderStore.getState().setActiveBook(null);
  });

  it('persists readingMode, fitMode, and crop settings per book independently', async () => {
    const bookA: Book = {
      id: 'p4-book-a',
      title: 'Book A',
      author: 'Author',
      format: 'pdf',
      fileData: new Blob(['a']),
      fileSize: 1,
      totalLocations: 10,
      currentLocation: 1,
      readingProgress: 0,
      createdAt: 1,
      lastReadAt: 1,
    };
    const bookB: Book = {
      id: 'p4-book-b',
      title: 'Book B',
      author: 'Author',
      format: 'pdf',
      fileData: new Blob(['b']),
      fileSize: 1,
      totalLocations: 10,
      currentLocation: 1,
      readingProgress: 0,
      createdAt: 2,
      lastReadAt: 2,
    };

    await saveBook(bookA);
    await saveBook(bookB);

    await updateBookPreferences('p4-book-a', {
      readingMode: 'scroll',
      pdfFitMode: 'fit-width',
      pdfCropMode: 'auto',
    });

    const loadedA = await getBookById('p4-book-a');
    const loadedB = await getBookById('p4-book-b');

    expect(loadedA?.preferences).toEqual({
      readingMode: 'scroll',
      pdfFitMode: 'fit-width',
      pdfCropMode: 'auto',
    });
    expect(loadedB?.preferences).toBeUndefined();

    useReaderStore.getState().setActiveBook(loadedA!);
    expect(useReaderStore.getState().readingMode).toBe('scroll');
    expect(useReaderStore.getState().pdfFitMode).toBe('fit-width');
    expect(useReaderStore.getState().pdfCropMode).toBe('auto');

    useReaderStore.getState().setActiveBook(loadedB!);
    expect(useReaderStore.getState().pdfCropMode).toBe('off');
    expect(useReaderStore.getState().pdfFitMode).toBe('fit-page');
  });
});
