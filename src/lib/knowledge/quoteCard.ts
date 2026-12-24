export type QuoteCardTheme = 'warm' | 'light' | 'dark';

export interface QuoteCardInput {
  quote: string;
  note?: string;
  bookTitle?: string;
  author?: string;
  sourceLabel?: string;
  theme?: QuoteCardTheme;
}

const CARD_PALETTES: Record<
  QuoteCardTheme,
  { bg: string; surface: string; border: string; text: string; muted: string; accent: string }
> = {
  warm: {
    bg: '#F4ECD8',
    surface: '#FAF4E4',
    border: '#D8C8A8',
    text: '#2F261A',
    muted: '#6E5D46',
    accent: '#B45309',
  },
  light: {
    bg: '#F4F4F5',
    surface: '#FFFFFF',
    border: '#E4E4E7',
    text: '#18181B',
    muted: '#71717A',
    accent: '#D97706',
  },
  dark: {
    bg: '#09090B',
    surface: '#18181B',
    border: '#27272A',
    text: '#F4F4F5',
    muted: '#A1A1AA',
    accent: '#F59E0B',
  },
};

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapTextLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = text.trim().replace(/\s+/g, ' ').split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  } else if (lines.length === maxLines && words.length > 0) {
    const last = lines[maxLines - 1] ?? '';
    if (!last.endsWith('…')) {
      lines[maxLines - 1] = `${last.slice(0, Math.max(0, maxCharsPerLine - 1))}…`;
    }
  }
  return lines;
}

/**
 * Renders a self-contained editorial quote card SVG for local preview & offline export.
 * Never auto-publishes externally.
 */
export function buildQuoteCardSvg(input: QuoteCardInput): string {
  const theme = input.theme ?? 'warm';
  const pal = CARD_PALETTES[theme];
  const width = 1080;
  const height = 1080;

  const quoteLines = wrapTextLines(`“${input.quote.trim()}”`, 34, 8);
  const noteLines = input.note?.trim()
    ? wrapTextLines(`Catatan: ${input.note.trim()}`, 48, 3)
    : [];

  const sourceParts = [input.bookTitle?.trim(), input.author?.trim(), input.sourceLabel?.trim()].filter(
    Boolean
  );
  const attribution = sourceParts.join(' · ') || 'LuminaRead';

  const quoteStartY = noteLines.length > 0 ? 290 : 340;
  const quoteSvg = quoteLines
    .map(
      (line, idx) =>
        `<text x="120" y="${quoteStartY + idx * 64}" fill="${pal.text}" font-family="Georgia, serif" font-size="44" font-weight="600">${escapeXml(
          line
        )}</text>`
    )
    .join('\n    ');

  const noteStartY = quoteStartY + quoteLines.length * 64 + 44;
  const noteSvg = noteLines
    .map(
      (line, idx) =>
        `<text x="120" y="${noteStartY + idx * 38}" fill="${pal.muted}" font-family="system-ui, sans-serif" font-size="26" font-style="italic">${escapeXml(
          line
        )}</text>`
    )
    .join('\n    ');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="${pal.bg}" />
  <rect x="64" y="64" width="${width - 128}" height="${height - 128}" rx="36" fill="${pal.surface}" stroke="${pal.border}" stroke-width="3" />
  <rect x="120" y="140" width="84" height="8" rx="4" fill="${pal.accent}" />
  <text x="120" y="205" fill="${pal.accent}" font-family="system-ui, sans-serif" font-size="22" font-weight="700" letter-spacing="3">LUMINAREAD QUOTE</text>
  ${quoteSvg}
  ${noteSvg}
  <line x1="120" y1="885" x2="${width - 120}" y2="885" stroke="${pal.border}" stroke-width="2" />
  <text x="120" y="940" fill="${pal.muted}" font-family="system-ui, sans-serif" font-size="26" font-weight="600">${escapeXml(
    attribution.slice(0, 72)
  )}</text>
</svg>`;
}

/**
 * Converts a quote card SVG string into a PNG Blob locally using an offscreen Canvas.
 */
export async function renderQuoteCardPngBlob(input: QuoteCardInput): Promise<Blob> {
  const svg = buildQuoteCardSvg(input);
  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Gagal merender gambar kartu kutipan.'));
      img.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1080;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D tidak tersedia.');
    ctx.drawImage(img, 0, 0);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Gagal mengekspor PNG.'));
      }, 'image/png');
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
