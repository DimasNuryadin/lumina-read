import JSZip from 'jszip';

/**
 * Sanitizes malformed EPUB archives before passing them to epubjs.
 * Specifically removes <itemref> entries in <spine> whose idref does not exist
 * in <manifest> (or lacks an href), which otherwise causes epubjs to crash with
 * `TypeError: Cannot read properties of undefined (reading 'indexOf')`.
 *
 * Valid EPUBs are returned as the exact original ArrayBuffer without re-zipping.
 */
export async function sanitizeEpubArrayBuffer(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    return buffer;
  }

  const opfPaths = await findOpfPaths(zip);
  if (opfPaths.length === 0) {
    return buffer;
  }

  let modified = false;

  for (const opfPath of opfPaths) {
    const opfFile = zip.file(opfPath);
    if (!opfFile) continue;

    const opfText = await opfFile.async('string');
    const cleaned = removeDanglingSpineItemrefs(opfText);
    if (cleaned !== opfText) {
      zip.file(opfPath, cleaned);
      modified = true;
    }
  }

  if (!modified) {
    return buffer;
  }

  return zip.generateAsync({ type: 'arraybuffer' });
}

async function findOpfPaths(zip: JSZip): Promise<string[]> {
  const containerFile = zip.file('META-INF/container.xml');
  if (containerFile) {
    const containerXml = await containerFile.async('string');
    const paths: string[] = [];
    const rootfileRegex = /<rootfile\b[^>]*\bfull-path\s*=\s*["']([^"']+)["'][^>]*>/gi;
    let match: RegExpExecArray | null;
    while ((match = rootfileRegex.exec(containerXml)) !== null) {
      if (match[1]) {
        paths.push(match[1]);
      }
    }
    if (paths.length > 0) {
      return paths;
    }
  }

  return Object.keys(zip.files).filter((name) => name.toLowerCase().endsWith('.opf'));
}

export function removeDanglingSpineItemrefs(opfXml: string): string {
  const manifestMatch = /<manifest\b[^>]*>([\s\S]*?)<\/manifest>/i.exec(opfXml);
  const spineMatch = /<spine\b[^>]*>([\s\S]*?)<\/spine>/i.exec(opfXml);
  if (!manifestMatch || !spineMatch) {
    return opfXml;
  }

  const validIds = new Set<string>();
  const itemRegex = /<item\b([^>]*)>/gi;
  let itemMatch: RegExpExecArray | null;
  while ((itemMatch = itemRegex.exec(manifestMatch[1])) !== null) {
    const attrs = itemMatch[1];
    const idMatch = /\bid\s*=\s*["']([^"']+)["']/i.exec(attrs);
    const hrefMatch = /\bhref\s*=\s*["']([^"']+)["']/i.exec(attrs);
    if (idMatch?.[1] && hrefMatch?.[1]?.trim()) {
      validIds.add(idMatch[1]);
    }
  }

  let changed = false;
  const cleanedSpineInner = spineMatch[1].replace(
    /[ \t]*<itemref\b([^>]*?)(?:\/>|>\s*<\/itemref>)[ \t]*\r?\n?/gi,
    (fullMatch, attrs: string) => {
      const idrefMatch = /\bidref\s*=\s*["']([^"']+)["']/i.exec(attrs);
      const idref = idrefMatch?.[1];
      if (!idref || !validIds.has(idref)) {
        changed = true;
        return '';
      }
      return fullMatch;
    }
  );

  if (!changed) {
    return opfXml;
  }

  return (
    opfXml.slice(0, spineMatch.index) +
    spineMatch[0].replace(spineMatch[1], cleanedSpineInner) +
    opfXml.slice(spineMatch.index + spineMatch[0].length)
  );
}
