export type BookFormat = 'pdf' | 'epub' | 'txt' | 'cbz' | 'mobi';

export type ReaderTheme = 'light' | 'sepia' | 'dark';

export type ColorTheme = 'terracotta' | 'amber' | 'emerald' | 'cobalt' | 'indigo' | 'rose';

export type FontFamily = 'serif' | 'sans' | 'mono';

export type PageTurnAnimation = 'curl' | 'slide' | 'fade' | 'none';

export type PdfDarkModeStyle = 'ambient' | 'invert';

export type ReadingMode = 'paginated' | 'two-page' | 'scroll';

export type PdfFitMode = 'fit-page' | 'fit-width' | 'custom';

export type PdfCropMode = 'off' | 'auto' | 'manual';

export interface CropInsets {
  top: number; // 0..0.35 relative to original page height
  right: number; // 0..0.35 relative to original page width
  bottom: number; // 0..0.35 relative to original page height
  left: number; // 0..0.35 relative to original page width
}

export interface BookReadingPreferences {
  readingMode?: ReadingMode;
  pdfFitMode?: PdfFitMode;
  pdfCropMode?: PdfCropMode;
  manualCropInsets?: CropInsets;
}

export interface ReadingPositionEntry {
  id: string;
  location: string | number;
  label: string;
  progress: number;
  timestamp: number;
}

export type CollectionKind = 'folder' | 'collection';

export interface Collection {
  id: string;
  name: string;
  kind: CollectionKind;
  createdAt: number;
  updatedAt: number;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  format: BookFormat;
  fileData: Blob;
  coverUrl?: string; // Data URL thumbnail
  fileSize: number; // in bytes
  contentHash?: string; // SHA-256 hex digest of original file binary
  totalLocations: number; // total pages for PDF or chapters/sections for EPUB
  currentLocation: string | number; // page number (PDF) or CFI string (EPUB)
  readingProgress: number; // 0 to 100 percentage
  preferences?: BookReadingPreferences;
  positionHistory?: ReadingPositionEntry[]; // Last 5 reading positions
  collectionIds?: string[]; // Multiple folder/collection memberships without duplicating binary
  deletedAt?: number | null; // Soft-delete timestamp when moved to Trash
  createdAt: number;
  lastReadAt: number;
  updatedAt?: number;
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
  colorTheme?: ColorTheme;
  fontSize: number; // in px
  fontFamily: FontFamily;
  lineHeight: number;
  pageTurnAnimation: PageTurnAnimation;
  soundEffects: boolean;
  zenMode: boolean;
  pdfDarkModeStyle: PdfDarkModeStyle;
  twoPageSpread: boolean;
  dailyGoalMinutes?: number;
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
  | { format: 'epub'; target: string }
  | { format: 'txt'; page: number }
  | { format: 'cbz'; page: number }
  | { format: 'mobi'; page: number };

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

export interface ReadingStatRecord {
  id: string; // `${bookId}::${dateKey}`
  bookId: string;
  dateKey: string; // YYYY-MM-DD in user's local timezone
  activeSeconds: number;
  updatedAt: number;
}

export interface BookStatsSummary {
  bookId: string;
  activeSeconds: number;
  readingProgress: number;
  highlightCount: number;
  noteCount: number;
  bookmarkCount: number;
}

export type FlashcardReviewRating = 'again' | 'hard' | 'good' | 'easy';

export interface Flashcard {
  id: string;
  bookId: string;
  annotationId?: string;
  format: BookFormat;
  front: string;
  back: string;
  sourceLabel: string;
  cfiRange?: string;
  pageNumber?: number;
  intervalDays: number;
  easeFactor: number;
  repetitions: number;
  nextReviewAt: number;
  lastReviewedAt?: number;
  createdAt: number;
}
