export interface ShortcutEventLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  target?: EventTarget | {
    tagName?: string;
    isContentEditable?: boolean;
  } | null;
}

export type ReaderShortcutAction =
  | 'search'
  | 'bookmark'
  | 'toc'
  | 'settings'
  | 'zen'
  | 'reflow'
  | 'help'
  | 'escape';

export const READER_SHORTCUTS_LIST: Array<{ keys: string; label: string }> = [
  { keys: '← / →', label: 'Halaman sebelumnya / berikutnya' },
  { keys: 'Ctrl+F atau /', label: 'Cari dalam buku' },
  { keys: 'B', label: 'Tambah / hapus bookmark' },
  { keys: 'T', label: 'Buka Daftar Isi' },
  { keys: 'S', label: 'Buka Pengaturan Tampilan' },
  { keys: 'F', label: 'Mode Layar Penuh (Zen Mode)' },
  { keys: 'R', label: 'Mode Reflow Teks / Halaman Asli (PDF)' },
  { keys: '?', label: 'Tampilkan / tutup daftar pintasan' },
  { keys: 'Esc', label: 'Tutup panel atau keluar Layar Penuh' },
];

/**
 * Returns true if keyboard event originates from an editable form control
 * where global reader shortcuts must not interfere with typing.
 */
export function isEditableTarget(target: ShortcutEventLike['target']): boolean {
  if (!target) return false;
  const candidate = target as { tagName?: string; isContentEditable?: boolean };
  if (candidate.isContentEditable) return true;
  const tag = candidate.tagName?.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/**
 * Resolves a global reader toolbar shortcut action from a keyboard event.
 */
export function resolveReaderShortcut(e: ShortcutEventLike): ReaderShortcutAction | null {
  if (e.key === 'Escape') {
    return 'escape';
  }

  if (isEditableTarget(e.target)) {
    return null;
  }

  const lower = e.key.toLowerCase();

  if ((e.ctrlKey || e.metaKey) && lower === 'f') {
    return 'search';
  }

  if (e.ctrlKey || e.metaKey || e.altKey) {
    return null;
  }

  if (e.key === '/') return 'search';
  if (lower === 'b') return 'bookmark';
  if (lower === 't') return 'toc';
  if (lower === 's') return 'settings';
  if (lower === 'f') return 'zen';
  if (lower === 'r') return 'reflow';
  if (e.key === '?') return 'help';

  return null;
}
