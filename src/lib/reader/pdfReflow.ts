export interface PdfTextItemLike {
  str?: string;
  transform?: number[];
  hasEOL?: boolean;
}

export interface PdfReflowResult {
  paragraphs: string[];
  hasExtractableText: boolean;
  isLikelyComplexLayout: boolean;
}

/**
 * Groups PDF.js text content items into readable reflow paragraphs
 * while flagging scanned or complex multi-column pages.
 */
export function buildReflowParagraphs(items: PdfTextItemLike[]): PdfReflowResult {
  const cleanItems = items.filter((it) => typeof it.str === 'string' && it.str.trim().length > 0);
  if (cleanItems.length === 0) {
    return {
      paragraphs: [],
      hasExtractableText: false,
      isLikelyComplexLayout: false,
    };
  }

  const lines: Array<{ y: number; x: number; text: string }> = [];
  let currentY: number | null = null;
  let currentX = 0;
  let currentLine = '';

  for (const item of cleanItems) {
    const str = item.str ?? '';
    const y: number = Array.isArray(item.transform) && typeof item.transform[5] === 'number'
      ? item.transform[5]
      : currentY ?? 0;
    const x = Array.isArray(item.transform) && typeof item.transform[4] === 'number'
      ? item.transform[4]
      : 0;

    const yDiff = currentY === null ? 0 : Math.abs(currentY - y);

    if (currentY !== null && yDiff > 4) {
      if (currentLine.trim()) {
        lines.push({ y: currentY, x: currentX, text: currentLine.trim() });
      }
      currentLine = str;
      currentX = x;
      currentY = y;
    } else {
      const needsSpace =
        currentLine.length > 0 &&
        !currentLine.endsWith(' ') &&
        !str.startsWith(' ') &&
        !currentLine.endsWith('-');
      if (currentLine.endsWith('-')) {
        currentLine = currentLine.slice(0, -1) + str;
      } else {
        currentLine += (needsSpace ? ' ' : '') + str;
      }
      if (currentY === null) {
        currentY = y;
        currentX = x;
      }
    }
  }

  if (currentLine.trim() && currentY !== null) {
    lines.push({ y: currentY, x: currentX, text: currentLine.trim() });
  }

  // Detect frequent large vertical/horizontal jumps suggesting tables or multi-column layout
  let jumpCount = 0;
  for (let i = 1; i < lines.length; i++) {
    const prev = lines[i - 1];
    const curr = lines[i];
    if (curr.y - prev.y > 40) {
      jumpCount += 1;
    }
  }

  const paragraphs: string[] = [];
  let buffer = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const prev = i > 0 ? lines[i - 1] : null;
    const verticalGap = prev ? Math.abs(prev.y - line.y) : 0;

    if (prev && (verticalGap > 22 || /[.!?…”"]$/.test(prev.text) && verticalGap > 15)) {
      if (buffer.trim()) paragraphs.push(buffer.trim());
      buffer = line.text;
    } else if (buffer.endsWith('-')) {
      buffer = buffer.slice(0, -1) + line.text;
    } else {
      buffer = buffer ? `${buffer} ${line.text}` : line.text;
    }
  }
  if (buffer.trim()) {
    paragraphs.push(buffer.trim());
  }

  return {
    paragraphs,
    hasExtractableText: paragraphs.length > 0,
    isLikelyComplexLayout: jumpCount >= 3,
  };
}
