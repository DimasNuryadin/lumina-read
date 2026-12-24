import { paginateTxtContent, type TxtPage } from './txtParser';

export interface ParsedMobiDocument {
  title: string;
  author: string;
  text: string;
  pages: TxtPage[];
  coverDataUrl?: string;
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

/**
 * Standard PalmDOC LZ77 decompressor for DRM-free MOBI records (compression === 2).
 */
export function decompressPalmDoc(input: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;

  while (i < input.length) {
    const byte = input[i++];
    if (byte === 0) {
      out.push(0);
    } else if (byte >= 1 && byte <= 8) {
      for (let j = 0; j < byte && i < input.length; j++) {
        out.push(input[i++]);
      }
    } else if (byte <= 0x7f) {
      out.push(byte);
    } else if (byte >= 0xc0) {
      out.push(0x20, byte ^ 0x80);
    } else {
      // 0x80..0xbf: 2-byte distance/length pair
      if (i >= input.length) break;
      const next = input[i++];
      const combined = (byte << 8) | next;
      const distance = (combined >> 3) & 0x07ff;
      const length = (combined & 0x0007) + 3;
      if (distance === 0) continue;
      for (let j = 0; j < length; j++) {
        const srcIdx = out.length - distance;
        out.push(srcIdx >= 0 ? out[srcIdx] : 0x20);
      }
    }
  }

  return new Uint8Array(out);
}

function stripMobiHtmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|blockquote|tr)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function detectImageDataUrl(bytes: Uint8Array): string | undefined {
  if (bytes.length < 12) return undefined;
  let mime: string | null = null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    mime = 'image/jpeg';
  } else if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    mime = 'image/png';
  } else if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    mime = 'image/gif';
  }
  if (!mime) return undefined;

  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  if (typeof btoa === 'function') {
    return `data:${mime};base64,${btoa(binary)}`;
  }
  return undefined;
}

/**
 * Parses a DRM-free MOBI (PalmPDB / BOOKMOBI) binary into title, author,
 * optional cover image, and paginated text pages.
 */
export function parseMobiBytes(
  bytes: Uint8Array,
  fallbackTitle: string = 'Buku MOBI'
): ParsedMobiDocument {
  if (bytes.length < 94) {
    throw new Error('Berkas MOBI rusak atau terlalu pendek.');
  }

  const pdbType = new TextDecoder('ascii').decode(bytes.subarray(60, 68));
  if (pdbType !== 'BOOKMOBI') {
    throw new Error(
      `Format tidak didukung (${pdbType || 'bukan BOOKMOBI'}). Hanya berkas MOBI tanpa DRM yang didukung.`
    );
  }

  const recordCount = readUint16BE(bytes, 76);
  if (recordCount < 2 || 78 + recordCount * 8 > bytes.length) {
    throw new Error('Struktur tabel record berkas MOBI rusak.');
  }

  const recordOffsets: number[] = [];
  for (let i = 0; i < recordCount; i++) {
    const off = readUint32BE(bytes, 78 + i * 8);
    if (off >= bytes.length) {
      throw new Error('Offset record MOBI berada di luar ukuran berkas.');
    }
    recordOffsets.push(off);
  }

  const getRecordSlice = (idx: number): Uint8Array => {
    const start = recordOffsets[idx];
    const end = idx + 1 < recordOffsets.length ? recordOffsets[idx + 1] : bytes.length;
    if (end < start) {
      throw new Error('Urutan offset record MOBI tidak valid.');
    }
    return bytes.subarray(start, end);
  };

  const rec0 = getRecordSlice(0);
  if (rec0.length < 16) {
    throw new Error('Header PalmDOC MOBI tidak lengkap.');
  }

  const compression = readUint16BE(rec0, 0);
  const textRecordCount = readUint16BE(rec0, 8);
  const encryptionType = readUint16BE(rec0, 12);

  if (encryptionType !== 0) {
    throw new Error(
      'Berkas MOBI ini dilindungi DRM dan tidak dapat dibuka di LuminaRead.'
    );
  }

  if (compression !== 1 && compression !== 2) {
    throw new Error(
      `Kompresi MOBI (kode ${compression}) tidak didukung. Gunakan MOBI tanpa DRM dengan kompresi PalmDOC standar.`
    );
  }

  let encoding: 'utf-8' | 'windows-1252' = 'utf-8';
  let title = fallbackTitle;
  let author = 'Penulis MOBI';
  let firstImageIndex = -1;
  let coverOffset = -1;

  // Check MOBI header if present at rec0 + 16
  if (rec0.length >= 132) {
    const mobiMagic = new TextDecoder('ascii').decode(rec0.subarray(16, 20));
    if (mobiMagic === 'MOBI') {
      const textEncoding = readUint32BE(rec0, 28);
      encoding = textEncoding === 1252 ? 'windows-1252' : 'utf-8';

      const fullNameOffset = readUint32BE(rec0, 84);
      const fullNameLength = readUint32BE(rec0, 88);
      if (
        fullNameLength > 0 &&
        fullNameOffset + fullNameLength <= rec0.length
      ) {
        const decodedTitle = new TextDecoder(encoding)
          .decode(rec0.subarray(fullNameOffset, fullNameOffset + fullNameLength))
          .trim();
        if (decodedTitle) title = decodedTitle;
      }

      if (rec0.length >= 112) {
        firstImageIndex = readUint32BE(rec0, 108);
      }

      // EXTH header (bit 6 of exthFlags at offset 128)
      const headerLength = readUint32BE(rec0, 20);
      const exthFlags = readUint32BE(rec0, 128);
      const exthStart = 16 + headerLength;
      if ((exthFlags & 0x40) !== 0 && exthStart + 12 <= rec0.length) {
        const exthMagic = new TextDecoder('ascii').decode(
          rec0.subarray(exthStart, exthStart + 4)
        );
        if (exthMagic === 'EXTH') {
          const exthCount = readUint32BE(rec0, exthStart + 8);
          let cursor = exthStart + 12;
          for (let i = 0; i < exthCount && cursor + 8 <= rec0.length; i++) {
            const recType = readUint32BE(rec0, cursor);
            const recLen = readUint32BE(rec0, cursor + 4);
            if (recLen < 8 || cursor + recLen > rec0.length) break;
            const payload = rec0.subarray(cursor + 8, cursor + recLen);
            if (recType === 100) {
              const decodedAuthor = new TextDecoder(encoding).decode(payload).trim();
              if (decodedAuthor) author = decodedAuthor;
            } else if (recType === 201 && payload.length >= 4) {
              coverOffset = readUint32BE(payload, 0);
            } else if (recType === 503) {
              const updatedTitle = new TextDecoder(encoding).decode(payload).trim();
              if (updatedTitle) title = updatedTitle;
            }
            cursor += recLen;
          }
        }
      }
    }
  }

  // Decompress text records (1..textRecordCount)
  const maxTextIdx = Math.min(textRecordCount, recordCount - 1);
  if (maxTextIdx < 1) {
    throw new Error('Berkas MOBI tidak memiliki konten teks yang dapat dibaca.');
  }

  const textChunks: Uint8Array[] = [];
  let totalBytes = 0;
  for (let i = 1; i <= maxTextIdx; i++) {
    const rawRec = getRecordSlice(i);
    const decodedRec = compression === 2 ? decompressPalmDoc(rawRec) : rawRec;
    textChunks.push(decodedRec);
    totalBytes += decodedRec.length;
  }

  const merged = new Uint8Array(totalBytes);
  let pos = 0;
  for (const chunk of textChunks) {
    merged.set(chunk, pos);
    pos += chunk.length;
  }

  const rawHtml = new TextDecoder(encoding).decode(merged);
  const cleanText = stripMobiHtmlToText(rawHtml);
  const pages = paginateTxtContent(cleanText);

  let coverDataUrl: string | undefined;
  if (firstImageIndex > 0 && coverOffset >= 0) {
    const coverRecIdx = firstImageIndex + coverOffset;
    if (coverRecIdx < recordCount) {
      coverDataUrl = detectImageDataUrl(getRecordSlice(coverRecIdx));
    }
  }
  if (!coverDataUrl && firstImageIndex > 0 && firstImageIndex < recordCount) {
    coverDataUrl = detectImageDataUrl(getRecordSlice(firstImageIndex));
  }

  return {
    title,
    author,
    text: cleanText,
    pages,
    coverDataUrl,
  };
}
