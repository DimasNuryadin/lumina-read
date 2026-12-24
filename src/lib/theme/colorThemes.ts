import type { ColorTheme } from '@/types/book';

export interface ColorThemeOption {
  id: ColorTheme;
  label: string;
  swatch: string;
}

export const COLOR_THEMES: ColorThemeOption[] = [
  { id: 'terracotta', label: 'Terracotta', swatch: '#C2410C' },
  { id: 'amber', label: 'Amber', swatch: '#D97706' },
  { id: 'emerald', label: 'Emerald', swatch: '#059669' },
  { id: 'cobalt', label: 'Cobalt', swatch: '#2563EB' },
  { id: 'indigo', label: 'Indigo', swatch: '#4F46E5' },
  { id: 'rose', label: 'Rose', swatch: '#E11D48' },
];

export function resolveColorTheme(colorTheme?: ColorTheme): ColorTheme {
  return colorTheme ?? 'terracotta';
}
