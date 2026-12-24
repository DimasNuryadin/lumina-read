import type { Annotation, HighlightColor, NavigationTarget, PdfRect } from '@/types/book';

export interface HighlightColorMeta {
  id: HighlightColor;
  label: string;
  fill: string;
  epubFill: string;
  swatch: string;
}

export const HIGHLIGHT_COLORS: Record<HighlightColor, HighlightColorMeta> = {
  amber: {
    id: 'amber',
    label: 'Kuning',
    fill: 'rgba(245, 158, 11, 0.32)',
    epubFill: 'rgba(245, 158, 11, 0.35)',
    swatch: '#F59E0B',
  },
  emerald: {
    id: 'emerald',
    label: 'Hijau',
    fill: 'rgba(16, 185, 129, 0.28)',
    epubFill: 'rgba(16, 185, 129, 0.32)',
    swatch: '#10B981',
  },
  sky: {
    id: 'sky',
    label: 'Biru',
    fill: 'rgba(14, 165, 233, 0.28)',
    epubFill: 'rgba(14, 165, 233, 0.32)',
    swatch: '#0EA5E9',
  },
  rose: {
    id: 'rose',
    label: 'Merah Muda',
    fill: 'rgba(244, 63, 94, 0.28)',
    epubFill: 'rgba(244, 63, 94, 0.32)',
    swatch: '#F43F5E',
  },
};

export const HIGHLIGHT_COLOR_LIST: HighlightColorMeta[] = [
  HIGHLIGHT_COLORS.amber,
  HIGHLIGHT_COLORS.emerald,
  HIGHLIGHT_COLORS.sky,
  HIGHLIGHT_COLORS.rose,
];

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Converts browser ClientRects inside a PDF page container into normalized
 * page-relative coordinates (0..1) so highlights remain aligned across zoom and resize.
 */
export function clientRectsToRelativePdfRects(
  rects: RectLike[],
  container: RectLike
): PdfRect[] {
  if (container.width <= 0 || container.height <= 0) return [];

  const normalized: PdfRect[] = [];
  for (const r of rects) {
    if (r.width < 1 || r.height < 1) continue;

    const x = Math.max(0, Math.min(1, (r.left - container.left) / container.width));
    const y = Math.max(0, Math.min(1, (r.top - container.top) / container.height));
    const maxW = Math.max(0, 1 - x);
    const maxH = Math.max(0, 1 - y);
    const width = Math.max(0, Math.min(maxW, r.width / container.width));
    const height = Math.max(0, Math.min(maxH, r.height / container.height));

    if (width > 0.001 && height > 0.001) {
      normalized.push({
        x: Number(x.toFixed(5)),
        y: Number(y.toFixed(5)),
        width: Number(width.toFixed(5)),
        height: Number(height.toFixed(5)),
      });
    }
  }

  return normalized;
}

/**
 * Returns a consistent chapter/page label for an annotation.
 */
export function getAnnotationChapterLabel(annotation: Annotation): string {
  if (annotation.chapterLabel && annotation.chapterLabel.trim().length > 0) {
    return annotation.chapterLabel.trim();
  }
  if (annotation.format === 'pdf' && typeof annotation.pageNumber === 'number') {
    return `Halaman ${annotation.pageNumber}`;
  }
  return 'Tanpa Bab';
}

/**
 * Extracts unique chapter/page labels present in a book's annotations.
 */
export function getAnnotationChapters(annotations: Annotation[]): string[] {
  const seen = new Set<string>();
  const chapters: string[] = [];
  for (const item of annotations) {
    const label = getAnnotationChapterLabel(item);
    if (!seen.has(label)) {
      seen.add(label);
      chapters.push(label);
    }
  }
  return chapters;
}

/**
 * Filters annotations by chapter/page label and highlight color.
 */
export function filterAnnotations(
  annotations: Annotation[],
  filters: { chapter?: string; color?: HighlightColor | 'all' }
): Annotation[] {
  return annotations.filter((item) => {
    if (filters.color && filters.color !== 'all' && item.color !== filters.color) {
      return false;
    }
    if (filters.chapter && filters.chapter !== 'all') {
      if (getAnnotationChapterLabel(item) !== filters.chapter) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Converts an Annotation into a unified P1 NavigationTarget.
 */
export function annotationToNavigationTarget(
  annotation: Annotation
): NavigationTarget | null {
  if (
    annotation.format === 'pdf' ||
    annotation.format === 'txt' ||
    annotation.format === 'cbz' ||
    annotation.format === 'mobi'
  ) {
    if (typeof annotation.pageNumber === 'number' && annotation.pageNumber >= 1) {
      return { format: annotation.format, page: annotation.pageNumber };
    }
    return null;
  }

  if (annotation.cfiRange && annotation.cfiRange.trim().startsWith('epubcfi(')) {
    return { format: 'epub', target: annotation.cfiRange.trim() };
  }

  return null;
}
