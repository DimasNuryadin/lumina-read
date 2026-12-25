import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import {
  removeDanglingSpineItemrefs,
  sanitizeEpubArrayBuffer,
} from '../epubSanitizer';

describe('EPUB Sanitizer (dangling spine itemrefs)', () => {
  it('removes spine itemrefs missing from manifest while keeping valid ones', () => {
    const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch1" href="chapter1.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine toc="ncx">
    <itemref idref="cover"/>
    <itemref idref="nav"/>
    <itemref idref="ch1"/>
    <itemref idref="ghost"></itemref>
  </spine>
</package>`;

    const cleaned = removeDanglingSpineItemrefs(opf);
    expect(cleaned).not.toContain('idref="cover"');
    expect(cleaned).not.toContain('idref="ghost"');
    expect(cleaned).toContain('<itemref idref="nav"/>');
    expect(cleaned).toContain('<itemref idref="ch1"/>');
  });

  it('returns the exact original ArrayBuffer when EPUB is already valid', async () => {
    const zip = new JSZip();
    zip.file(
      'META-INF/container.xml',
      `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`
    );
    zip.file(
      'EPUB/content.opf',
      `<package><manifest><item id="ch1" href="ch1.xhtml"/></manifest><spine><itemref idref="ch1"/></spine></package>`
    );
    const original = await zip.generateAsync({ type: 'arraybuffer' });
    const result = await sanitizeEpubArrayBuffer(original);
    expect(result).toBe(original);
  });

  it('sanitizes an EPUB zip whose spine references a missing manifest item', async () => {
    const zip = new JSZip();
    zip.file(
      'META-INF/container.xml',
      `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`
    );
    zip.file(
      'EPUB/content.opf',
      `<package><manifest><item id="ch1" href="ch1.xhtml"/></manifest><spine><itemref idref="cover"/><itemref idref="ch1"/></spine></package>`
    );
    const original = await zip.generateAsync({ type: 'arraybuffer' });
    const result = await sanitizeEpubArrayBuffer(original);
    expect(result).not.toBe(original);

    const sanitizedZip = await JSZip.loadAsync(result);
    const opfAfter = await sanitizedZip.file('EPUB/content.opf')!.async('string');
    expect(opfAfter).not.toContain('idref="cover"');
    expect(opfAfter).toContain('idref="ch1"');
  });
});
