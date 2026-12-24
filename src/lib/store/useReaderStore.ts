import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { updateBookPositionHistory, updateBookPreferences } from '@/lib/db';
import { pushPositionHistory } from '@/lib/reader/positionHistory';
import type {
  ReaderSettings,
  ReaderTheme,
  ColorTheme,
  FontFamily,
  PageTurnAnimation,
  PdfDarkModeStyle,
  Book,
  Annotation,
  NavigationRequest,
  NavigationTarget,
  ReadingMode,
  PdfFitMode,
  PdfCropMode,
  CropInsets,
  ReadingPositionEntry,
} from '@/types/book';

export const DEFAULT_CROP_INSETS: CropInsets = {
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
};

interface ReaderStoreState {
  // User settings (persisted)
  settings: ReaderSettings;
  setTheme: (theme: ReaderTheme) => void;
  setColorTheme: (colorTheme: ColorTheme) => void;
  setFontSize: (fontSize: number) => void;
  setFontFamily: (fontFamily: FontFamily) => void;
  setLineHeight: (lineHeight: number) => void;
  setPageTurnAnimation: (animation: PageTurnAnimation) => void;
  setPdfDarkModeStyle: (style: PdfDarkModeStyle) => void;
  toggleTwoPageSpread: () => void;
  setTwoPageSpread: (enabled: boolean) => void;
  toggleSoundEffects: () => void;
  toggleZenMode: () => void;
  setZenMode: (enabled: boolean) => void;
  setDailyGoalMinutes: (minutes: number) => void;

  // Active reading session (transient / in-memory)
  activeBook: Book | null;
  currentPage: number;
  totalPages: number;
  currentCfi: string | null;
  currentChapterTitle: string | null;
  annotations: Annotation[];
  isCurrentPdfPageScanned: boolean;
  navigationRequest: NavigationRequest | null;
  isSidebarOpen: boolean;
  activeSidebarTab: 'toc' | 'bookmarks' | 'annotations' | 'search' | 'settings';
  isControlsVisible: boolean;
  preSearchLocation: NavigationTarget | null;
  readingMode: ReadingMode;
  pdfFitMode: PdfFitMode;
  pdfCropMode: PdfCropMode;
  manualCropInsets: CropInsets;
  positionHistory: ReadingPositionEntry[];
  isPdfReflow: boolean;

  setActiveBook: (book: Book | null) => void;
  setPdfReflow: (enabled: boolean) => void;
  togglePdfReflow: () => void;
  recordPositionHistory: (entry?: Partial<Omit<ReadingPositionEntry, 'id' | 'timestamp'>>) => void;
  setReadingMode: (mode: ReadingMode) => void;
  setPdfFitMode: (mode: PdfFitMode) => void;
  setPdfCropMode: (mode: PdfCropMode) => void;
  setManualCropInsets: (insets: CropInsets) => void;
  resetPdfCrop: () => void;
  setCurrentPage: (page: number) => void;
  setTotalPages: (pages: number) => void;
  setCurrentCfi: (cfi: string | null) => void;
  setCurrentChapterTitle: (title: string | null) => void;
  setAnnotations: (annotations: Annotation[]) => void;
  setIsCurrentPdfPageScanned: (scanned: boolean) => void;
  requestNavigation: (target: NavigationTarget) => void;
  clearNavigationRequest: (requestId?: number) => void;
  savePreSearchLocationIfEmpty: () => void;
  returnToPreSearchLocation: () => void;
  clearPreSearchLocation: () => void;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  setActiveSidebarTab: (tab: 'toc' | 'bookmarks' | 'annotations' | 'search' | 'settings') => void;
  setIsControlsVisible: (visible: boolean) => void;
}

const DEFAULT_SETTINGS: ReaderSettings = {
  theme: 'light',
  colorTheme: 'terracotta',
  fontSize: 18,
  fontFamily: 'serif',
  lineHeight: 1.7,
  pageTurnAnimation: 'slide',
  soundEffects: true,
  zenMode: false,
  pdfDarkModeStyle: 'ambient',
  twoPageSpread: false,
  dailyGoalMinutes: 20,
};

export const useReaderStore = create<ReaderStoreState>()(
  persist(
    (set) => ({
      settings: DEFAULT_SETTINGS,
      setTheme: (theme) =>
        set((state) => ({ settings: { ...state.settings, theme } })),
      setColorTheme: (colorTheme) =>
        set((state) => ({ settings: { ...state.settings, colorTheme } })),
      setFontSize: (fontSize) =>
        set((state) => ({ settings: { ...state.settings, fontSize } })),
      setFontFamily: (fontFamily) =>
        set((state) => ({ settings: { ...state.settings, fontFamily } })),
      setLineHeight: (lineHeight) =>
        set((state) => ({ settings: { ...state.settings, lineHeight } })),
      setPageTurnAnimation: (pageTurnAnimation) =>
        set((state) => ({ settings: { ...state.settings, pageTurnAnimation } })),
      setPdfDarkModeStyle: (pdfDarkModeStyle) =>
        set((state) => ({ settings: { ...state.settings, pdfDarkModeStyle } })),
      toggleTwoPageSpread: () =>
        set((state) => {
          const nextSpread = !state.settings.twoPageSpread;
          const nextMode: ReadingMode = nextSpread ? 'two-page' : 'paginated';
          if (state.activeBook) {
            updateBookPreferences(state.activeBook.id, { readingMode: nextMode }).catch(() => {});
          }
          return {
            settings: { ...state.settings, twoPageSpread: nextSpread },
            readingMode: nextMode,
          };
        }),
      setTwoPageSpread: (twoPageSpread) =>
        set((state) => {
          const nextMode: ReadingMode = twoPageSpread ? 'two-page' : 'paginated';
          if (state.activeBook) {
            updateBookPreferences(state.activeBook.id, { readingMode: nextMode }).catch(() => {});
          }
          return {
            settings: { ...state.settings, twoPageSpread },
            readingMode: nextMode,
          };
        }),
      toggleSoundEffects: () =>
        set((state) => ({
          settings: { ...state.settings, soundEffects: !state.settings.soundEffects },
        })),
      toggleZenMode: () =>
        set((state) => {
          const nextZen = !state.settings.zenMode;
          return {
            settings: { ...state.settings, zenMode: nextZen },
            isControlsVisible: !nextZen,
          };
        }),
      setZenMode: (zenMode) =>
        set((state) => ({
          settings: { ...state.settings, zenMode },
          isControlsVisible: !zenMode,
        })),
      setDailyGoalMinutes: (minutes) =>
        set((state) => ({
          settings: {
            ...state.settings,
            dailyGoalMinutes: Math.min(180, Math.max(5, Math.round(minutes))),
          },
        })),

      // Transient state
      activeBook: null,
      currentPage: 1,
      totalPages: 1,
      currentCfi: null,
      currentChapterTitle: null,
      annotations: [],
      isCurrentPdfPageScanned: false,
      navigationRequest: null,
      preSearchLocation: null,
      readingMode: 'paginated',
      pdfFitMode: 'fit-page',
      pdfCropMode: 'off',
      manualCropInsets: DEFAULT_CROP_INSETS,
      positionHistory: [],
      isPdfReflow: false,
      setPdfReflow: (isPdfReflow) => set({ isPdfReflow }),
      togglePdfReflow: () => set((state) => ({ isPdfReflow: !state.isPdfReflow })),
      isSidebarOpen: false,
      activeSidebarTab: 'toc',
      isControlsVisible: true,

      setActiveBook: (activeBook) =>
        set((state) => {
          const prefs = activeBook?.preferences;
          const resolvedMode: ReadingMode =
            prefs?.readingMode ?? (state.settings.twoPageSpread ? 'two-page' : 'paginated');
          return {
            activeBook,
            currentPage:
              typeof activeBook?.currentLocation === 'number' && activeBook.currentLocation > 0
                ? activeBook.currentLocation
                : 1,
            totalPages: activeBook?.totalLocations || 1,
            currentCfi:
              typeof activeBook?.currentLocation === 'string' && activeBook.currentLocation.length > 0
                ? activeBook.currentLocation
                : null,
            currentChapterTitle: null,
            annotations: [],
            isCurrentPdfPageScanned: false,
            navigationRequest: null,
            preSearchLocation: null,
            readingMode: resolvedMode,
            pdfFitMode: prefs?.pdfFitMode ?? 'fit-page',
            pdfCropMode: prefs?.pdfCropMode ?? 'off',
            manualCropInsets: prefs?.manualCropInsets ?? DEFAULT_CROP_INSETS,
            positionHistory: activeBook?.positionHistory ?? [],
            isPdfReflow: false,
            settings: {
              ...state.settings,
              twoPageSpread: resolvedMode === 'two-page',
            },
            isSidebarOpen: false,
            isControlsVisible: true,
          };
        }),
      setReadingMode: (readingMode) =>
        set((state) => {
          if (state.activeBook) {
            updateBookPreferences(state.activeBook.id, { readingMode }).catch(() => {});
          }
          return {
            readingMode,
            settings: {
              ...state.settings,
              twoPageSpread: readingMode === 'two-page',
            },
          };
        }),
      setPdfFitMode: (pdfFitMode) =>
        set((state) => {
          if (state.activeBook) {
            updateBookPreferences(state.activeBook.id, { pdfFitMode }).catch(() => {});
          }
          return { pdfFitMode };
        }),
      setPdfCropMode: (pdfCropMode) =>
        set((state) => {
          if (state.activeBook) {
            updateBookPreferences(state.activeBook.id, { pdfCropMode }).catch(() => {});
          }
          return { pdfCropMode };
        }),
      setManualCropInsets: (manualCropInsets) =>
        set((state) => {
          const nextMode: PdfCropMode = 'manual';
          if (state.activeBook) {
            updateBookPreferences(state.activeBook.id, {
              pdfCropMode: nextMode,
              manualCropInsets,
            }).catch(() => {});
          }
          return { pdfCropMode: nextMode, manualCropInsets };
        }),
      resetPdfCrop: () =>
        set((state) => {
          if (state.activeBook) {
            updateBookPreferences(state.activeBook.id, {
              pdfCropMode: 'off',
              manualCropInsets: DEFAULT_CROP_INSETS,
            }).catch(() => {});
          }
          return {
            pdfCropMode: 'off',
            manualCropInsets: DEFAULT_CROP_INSETS,
          };
        }),
      setCurrentPage: (currentPage) => set({ currentPage }),
      setTotalPages: (totalPages) => set({ totalPages }),
      setCurrentCfi: (currentCfi) => set({ currentCfi }),
      setCurrentChapterTitle: (currentChapterTitle) => set({ currentChapterTitle }),
      setAnnotations: (annotations) => set({ annotations }),
      setIsCurrentPdfPageScanned: (isCurrentPdfPageScanned) => set({ isCurrentPdfPageScanned }),
      recordPositionHistory: (custom) =>
        set((state) => {
          if (!state.activeBook) return state;
          const isPdf = state.activeBook.format === 'pdf';
          const location =
            custom?.location ?? (isPdf ? state.currentPage : state.currentCfi);
          if (location === null || location === undefined || location === '') {
            return state;
          }
          const progress =
            custom?.progress ??
            (isPdf
              ? state.totalPages > 0
                ? (state.currentPage / state.totalPages) * 100
                : 0
              : state.activeBook.readingProgress || 0);
          const label =
            custom?.label ??
            (isPdf
              ? `Halaman ${location}`
              : state.currentChapterTitle || 'Posisi Baca');

          const nextHistory = pushPositionHistory(state.positionHistory, {
            location,
            label,
            progress,
          });
          updateBookPositionHistory(state.activeBook.id, nextHistory).catch(() => {});
          return { positionHistory: nextHistory };
        }),
      requestNavigation: (target) =>
        set((state) => {
          let nextHistory = state.positionHistory;
          if (state.activeBook) {
            const isPdf = state.activeBook.format === 'pdf';
            const currLoc = isPdf ? state.currentPage : state.currentCfi;
            if (currLoc !== null && currLoc !== undefined && currLoc !== '') {
              const progress = isPdf
                ? state.totalPages > 0
                  ? (state.currentPage / state.totalPages) * 100
                  : 0
                : state.activeBook.readingProgress || 0;
              const label = isPdf
                ? `Halaman ${currLoc}`
                : state.currentChapterTitle || 'Posisi Baca';
              nextHistory = pushPositionHistory(state.positionHistory, {
                location: currLoc,
                label,
                progress,
              });
              updateBookPositionHistory(state.activeBook.id, nextHistory).catch(() => {});
            }
          }
          return {
            positionHistory: nextHistory,
            navigationRequest: {
              id: Date.now() + Math.random(),
              target,
            },
          };
        }),
      clearNavigationRequest: (requestId) =>
        set((state) => {
          if (requestId !== undefined && state.navigationRequest?.id !== requestId) {
            return state;
          }
          return { navigationRequest: null };
        }),
      savePreSearchLocationIfEmpty: () =>
        set((state) => {
          if (state.preSearchLocation || !state.activeBook) return state;
          if (state.activeBook.format === 'pdf') {
            return {
              preSearchLocation: { format: 'pdf', page: state.currentPage },
            };
          }
          if (state.currentCfi) {
            return {
              preSearchLocation: { format: 'epub', target: state.currentCfi },
            };
          }
          return state;
        }),
      returnToPreSearchLocation: () =>
        set((state) => {
          if (!state.preSearchLocation) return state;
          return {
            navigationRequest: {
              id: Date.now() + Math.random(),
              target: state.preSearchLocation,
            },
            preSearchLocation: null,
          };
        }),
      clearPreSearchLocation: () => set({ preSearchLocation: null }),
      toggleSidebar: () =>
        set((state) => ({ isSidebarOpen: !state.isSidebarOpen })),
      setSidebarOpen: (isSidebarOpen) => set({ isSidebarOpen }),
      setActiveSidebarTab: (activeSidebarTab) => set({ activeSidebarTab }),
      setIsControlsVisible: (isControlsVisible) => set({ isControlsVisible }),
    }),
    {
      name: 'luminaread-user-settings',
      partialize: (state) => ({ settings: state.settings }),
    }
  )
);
