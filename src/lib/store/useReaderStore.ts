import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  ReaderSettings,
  ReaderTheme,
  FontFamily,
  PageTurnAnimation,
  PdfDarkModeStyle,
  Book,
  Annotation,
  NavigationRequest,
  NavigationTarget,
} from '@/types/book';

interface ReaderStoreState {
  // User settings (persisted)
  settings: ReaderSettings;
  setTheme: (theme: ReaderTheme) => void;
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

  setActiveBook: (book: Book | null) => void;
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
  theme: 'sepia',
  fontSize: 18,
  fontFamily: 'serif',
  lineHeight: 1.7,
  pageTurnAnimation: 'slide',
  soundEffects: true,
  zenMode: false,
  pdfDarkModeStyle: 'ambient',
  twoPageSpread: false,
};

export const useReaderStore = create<ReaderStoreState>()(
  persist(
    (set) => ({
      settings: DEFAULT_SETTINGS,
      setTheme: (theme) =>
        set((state) => ({ settings: { ...state.settings, theme } })),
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
        set((state) => ({
          settings: { ...state.settings, twoPageSpread: !state.settings.twoPageSpread },
        })),
      setTwoPageSpread: (twoPageSpread) =>
        set((state) => ({ settings: { ...state.settings, twoPageSpread } })),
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
      isSidebarOpen: false,
      activeSidebarTab: 'toc',
      isControlsVisible: true,

      setActiveBook: (activeBook) =>
        set({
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
          isSidebarOpen: false,
          isControlsVisible: true,
        }),
      setCurrentPage: (currentPage) => set({ currentPage }),
      setTotalPages: (totalPages) => set({ totalPages }),
      setCurrentCfi: (currentCfi) => set({ currentCfi }),
      setCurrentChapterTitle: (currentChapterTitle) => set({ currentChapterTitle }),
      setAnnotations: (annotations) => set({ annotations }),
      setIsCurrentPdfPageScanned: (isCurrentPdfPageScanned) => set({ isCurrentPdfPageScanned }),
      requestNavigation: (target) =>
        set({
          navigationRequest: {
            id: Date.now() + Math.random(),
            target,
          },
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
