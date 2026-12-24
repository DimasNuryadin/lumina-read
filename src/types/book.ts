export type BookFormat = 'pdf' | 'epub';

export type ReaderTheme = 'light' | 'sepia' | 'dark';

export type FontFamily = 'serif' | 'sans' | 'mono';

export type PageTurnAnimation = 'curl' | 'slide' | 'fade' | 'none';

export type PdfDarkModeStyle = 'ambient' | 'invert';

export interface Book {
  id: string;
  title: string;
  author: string;
  format: BookFormat;
  fileData: Blob;
  coverUrl?: string; // Data URL thumbnail
  fileSize: number; // in bytes
  totalLocations: number; // total pages for PDF or chapters/sections for EPUB
  currentLocation: string | number; // page number (PDF) or CFI string (EPUB)
  readingProgress: number; // 0 to 100 percentage
  createdAt: number;
  lastReadAt: number;
}

export interface Bookmark {
  id: string;
  bookId: string;
  location: string | number;
  title: string;
  previewText?: string;
  createdAt: number;
}

export interface ReaderSettings {
  theme: ReaderTheme;
  fontSize: number; // in px
  fontFamily: FontFamily;
  lineHeight: number;
  pageTurnAnimation: PageTurnAnimation;
  soundEffects: boolean;
  zenMode: boolean;
  pdfDarkModeStyle: PdfDarkModeStyle;
  twoPageSpread: boolean;
}

export interface TableOfContentsItem {
  id: string;
  label: string;
  href: string; // cfi or anchor
  subitems?: TableOfContentsItem[];
}

export type HighlightColor = 'amber' | 'emerald' | 'sky' | 'rose';

export interface PdfRect {
  x: number; // 0..1 relative to page width
  y: number; // 0..1 relative to page height
  width: number; // 0..1 relative to page width
  height: number; // 0..1 relative to page height
}

export interface Annotation {
  id: string;
  bookId: string;
  format: BookFormat;
  color: HighlightColor;
  quote: string;
  note?: string;
  chapterLabel?: string;
  cfiRange?: string; // EPUB CFI range
  pageNumber?: number; // PDF 1-indexed page number
  rects?: PdfRect[]; // Relative page coordinates for PDF
  createdAt: number;
  updatedAt: number;
}

export type NavigationTarget =
  | { format: 'pdf'; page: number }
  | { format: 'epub'; target: string };

export interface NavigationRequest {
  id: number;
  target: NavigationTarget;
}

export interface BookSearchResult {
  id: string;
  format: BookFormat;
  snippet: string;
  matchStart: number;
  matchLength: number;
  locationLabel: string;
  target: NavigationTarget;
}
