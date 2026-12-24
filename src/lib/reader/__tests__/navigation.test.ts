import { describe, expect, it, beforeEach } from 'vitest';
import {
  bookmarkToNavigationTarget,
  findBookmarkAtCurrentLocation,
  getPdfSpreadState,
  isRecoverableBookmarkLocation,
  normalizeTocItems,
} from '@/lib/reader/navigation';
import { useReaderStore } from '@/lib/store/useReaderStore';
import type { Book, Bookmark } from '@/types/book';

describe('P1 Navigation & Bookmark Compatibility', () => {
  it('validates recoverable bookmark locations for PDF and EPUB without guessing legacy EPUB numbers', () => {
    expect(isRecoverableBookmarkLocation('pdf', 1)).toBe(true);
    expect(isRecoverableBookmarkLocation('pdf', 42)).toBe(true);
    expect(isRecoverableBookmarkLocation('pdf', 0)).toBe(false);
    expect(isRecoverableBookmarkLocation('pdf', '5')).toBe(false);

    const validCfi = 'epubcfi(/6/4[chap01]!/4/2/1:0)';
    expect(isRecoverableBookmarkLocation('epub', validCfi)).toBe(true);
    // Legacy EPUB bookmarks saved as numeric page 1 or empty string must NOT be guessed
    expect(isRecoverableBookmarkLocation('epub', 1)).toBe(false);
    expect(isRecoverableBookmarkLocation('epub', '')).toBe(false);
    expect(isRecoverableBookmarkLocation('epub', 'chapter1.xhtml')).toBe(false);
  });

  it('converts recoverable bookmarks into unified NavigationTarget or null', () => {
    expect(bookmarkToNavigationTarget('pdf', 3)).toEqual({ format: 'pdf', page: 3 });
    expect(bookmarkToNavigationTarget('epub', 'epubcfi(/6/8!/4/2:12)')).toEqual({
      format: 'epub',
      target: 'epubcfi(/6/8!/4/2:12)',
    });
    expect(bookmarkToNavigationTarget('epub', 1)).toBeNull();
  });

  it('matches current location against bookmarks for PDF page or EPUB CFI', () => {
    const pdfBookmarks: Bookmark[] = [
      { id: 'b1', bookId: 'p1', location: 2, title: 'Halaman 2', createdAt: 1 },
      { id: 'b2', bookId: 'p1', location: 5, title: 'Halaman 5', createdAt: 2 },
    ];
    expect(findBookmarkAtCurrentLocation('pdf', pdfBookmarks, 5, null)?.id).toBe('b2');
    expect(findBookmarkAtCurrentLocation('pdf', pdfBookmarks, 3, null)).toBeUndefined();

    const cfi1 = 'epubcfi(/6/4!/4/2/1:0)';
    const cfi2 = 'epubcfi(/6/4!/4/8/1:0)';
    const epubBookmarks: Bookmark[] = [
      { id: 'e-legacy', bookId: 'e1', location: 1, title: 'Halaman 1', createdAt: 1 },
      { id: 'e1', bookId: 'e1', location: cfi1, title: 'Bab 1', createdAt: 2 },
      { id: 'e2', bookId: 'e1', location: cfi2, title: 'Bab 1', createdAt: 3 },
    ];
    expect(findBookmarkAtCurrentLocation('epub', epubBookmarks, 1, cfi2)?.id).toBe('e2');
    expect(findBookmarkAtCurrentLocation('epub', epubBookmarks, 1, null)).toBeUndefined();
  });

  it('reaches the final page in two-page PDF mode for even total pages', () => {
    // 4-page PDF in 2-page spread: spread 1-2 -> next is 3-4
    const firstSpread = getPdfSpreadState(1, 4, true);
    expect(firstSpread.leftPage).toBe(1);
    expect(firstSpread.rightPage).toBe(2);
    expect(firstSpread.effectiveProgressPage).toBe(2);
    expect(firstSpread.isPrevDisabled).toBe(true);
    expect(firstSpread.isNextDisabled).toBe(false);
    expect(firstSpread.nextTargetPage).toBe(3);

    // Spread 3-4 reaches effectiveProgressPage = 4 (100%)
    const lastSpread = getPdfSpreadState(3, 4, true);
    expect(lastSpread.leftPage).toBe(3);
    expect(lastSpread.rightPage).toBe(4);
    expect(lastSpread.effectiveProgressPage).toBe(4);
    expect(lastSpread.isPrevDisabled).toBe(false);
    expect(lastSpread.isNextDisabled).toBe(true);

    // Jumping directly to page 4 keeps spread 3-4 and effectiveProgressPage = 4
    const jumpedLast = getPdfSpreadState(4, 4, true);
    expect(jumpedLast.leftPage).toBe(3);
    expect(jumpedLast.rightPage).toBe(4);
    expect(jumpedLast.effectiveProgressPage).toBe(4);
  });

  it('preserves nested subitems when normalizing EPUB TOC', () => {
    const toc = normalizeTocItems([
      {
        id: 'ch1',
        label: '  Bab 1  ',
        href: 'ch1.xhtml',
        subitems: [{ id: 'ch1-1', label: 'Subbab 1.1', href: 'ch1.xhtml#s1' }],
      },
    ]);
    expect(toc).toHaveLength(1);
    expect(toc[0].label).toBe('Bab 1');
    expect(toc[0].subitems?.[0].href).toBe('ch1.xhtml#s1');
  });
});

describe('P1 ReaderStore session & navigation state', () => {
  beforeEach(() => {
    useReaderStore.getState().setActiveBook(null);
  });

  it('resets session state when switching books and preserves CFI across settings changes', () => {
    const store = useReaderStore.getState();
    const epubBook: Book = {
      id: 'book-epub-1',
      title: 'Test EPUB',
      author: 'Tester',
      format: 'epub',
      fileData: new Blob(['test']),
      fileSize: 4,
      totalLocations: 1,
      currentLocation: 'epubcfi(/6/4!/4/2:0)',
      readingProgress: 25,
      createdAt: 1,
      lastReadAt: 1,
    };

    store.setActiveBook(epubBook);
    expect(useReaderStore.getState().currentCfi).toBe('epubcfi(/6/4!/4/2:0)');

    // Changing font size or theme must not wipe currentCfi
    store.setFontSize(22);
    store.setTheme('dark');
    expect(useReaderStore.getState().currentCfi).toBe('epubcfi(/6/4!/4/2:0)');

    // Unified navigation request
    store.requestNavigation({ format: 'epub', target: 'ch2.xhtml' });
    const req = useReaderStore.getState().navigationRequest;
    expect(req?.target).toEqual({ format: 'epub', target: 'ch2.xhtml' });
    store.clearNavigationRequest(req?.id);
    expect(useReaderStore.getState().navigationRequest).toBeNull();
  });
});
