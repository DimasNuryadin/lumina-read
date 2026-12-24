import { describe, expect, it } from 'vitest';
import { buildReflowParagraphs } from '../pdfReflow';
import { isEditableTarget, resolveReaderShortcut } from '../shortcuts';

describe('L3c Keyboard Shortcuts & PDF Reflow', () => {
  it('resolves core reader shortcuts and ignores typing inside inputs/textareas', () => {
    expect(resolveReaderShortcut({ key: 'f', ctrlKey: true })).toBe('search');
    expect(resolveReaderShortcut({ key: '/' })).toBe('search');
    expect(resolveReaderShortcut({ key: 'b' })).toBe('bookmark');
    expect(resolveReaderShortcut({ key: 't' })).toBe('toc');
    expect(resolveReaderShortcut({ key: 's' })).toBe('settings');
    expect(resolveReaderShortcut({ key: 'f' })).toBe('zen');
    expect(resolveReaderShortcut({ key: 'r' })).toBe('reflow');
    expect(resolveReaderShortcut({ key: '?' })).toBe('help');
    expect(resolveReaderShortcut({ key: 'Escape' })).toBe('escape');

    const inputTarget = { tagName: 'INPUT' };
    expect(isEditableTarget(inputTarget)).toBe(true);
    expect(resolveReaderShortcut({ key: 'b', target: inputTarget })).toBeNull();
    expect(resolveReaderShortcut({ key: 'r', target: { tagName: 'TEXTAREA' } })).toBeNull();
    expect(resolveReaderShortcut({ key: 'Escape', target: inputTarget })).toBe('escape');
  });

  it('groups PDF text items into reflow paragraphs and handles hyphenated line breaks', () => {
    const result = buildReflowParagraphs([
      { str: 'Ini adalah baris perta-', transform: [1, 0, 0, 1, 50, 700] },
      { str: 'ma dalam paragraf.', transform: [1, 0, 0, 1, 50, 686] },
      { str: 'Paragraf kedua dimulai di sini.', transform: [1, 0, 0, 1, 50, 650] },
    ]);

    expect(result.hasExtractableText).toBe(true);
    expect(result.isLikelyComplexLayout).toBe(false);
    expect(result.paragraphs).toEqual([
      'Ini adalah baris pertama dalam paragraf.',
      'Paragraf kedua dimulai di sini.',
    ]);
  });

  it('flags empty/scanned PDF pages and complex multi-jump layouts cleanly', () => {
    const empty = buildReflowParagraphs([]);
    expect(empty.hasExtractableText).toBe(false);
    expect(empty.paragraphs).toEqual([]);

    const complex = buildReflowParagraphs([
      { str: 'Kolom 1', transform: [1, 0, 0, 1, 50, 200] },
      { str: 'Kolom 2', transform: [1, 0, 0, 1, 300, 700] },
      { str: 'Kolom 1b', transform: [1, 0, 0, 1, 50, 220] },
      { str: 'Kolom 2b', transform: [1, 0, 0, 1, 300, 720] },
      { str: 'Kolom 1c', transform: [1, 0, 0, 1, 50, 240] },
      { str: 'Kolom 2c', transform: [1, 0, 0, 1, 300, 740] },
    ]);
    expect(complex.hasExtractableText).toBe(true);
    expect(complex.isLikelyComplexLayout).toBe(true);
  });
});
