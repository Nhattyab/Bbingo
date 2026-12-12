import type { BingoColumn } from '../shared/types/bingo';

export type ThemeMode = 'light' | 'dark';

export interface ThemePalette {
  mode: ThemeMode;
  navy: string;
  navyDark: string;
  navySoft: string;
  violet: string;
  violetDark: string;
  violetTint: string;
  violetBorder: string;
  royal: string;
  royalTint: string;
  royalBorder: string;
  teal: string;
  tealDark: string;
  tealTint: string;
  tealBorder: string;
  blueTint: string;
  blueBorder: string;
  bg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  success: string;
  successTint: string;
  successBorder: string;
  warning: string;
  warningTint: string;
  warningBorder: string;
  danger: string;
  dangerTint: string;
  dangerBorder: string;
  white: string;
  backdrop: string;
}

export const LIGHT_THEME: ThemePalette = {
  mode: 'light',
  navy: '#172554',
  navyDark: '#0F172A',
  navySoft: '#1E3A8A',
  violet: '#7C3AED',
  violetDark: '#6D28D9',
  violetTint: '#F5F3FF',
  violetBorder: '#DDD6FE',
  royal: '#2563EB',
  royalTint: '#EFF6FF',
  royalBorder: '#BFDBFE',
  teal: '#14B8A6',
  tealDark: '#0F766E',
  tealTint: '#F0FDFA',
  tealBorder: '#99F6E4',
  blueTint: '#EFF6FF',
  blueBorder: '#BFDBFE',
  bg: '#F1F5F9',
  surface: '#FFFFFF',
  surfaceAlt: '#F8FAFC',
  border: '#E2E8F0',
  borderStrong: '#CBD5E1',
  text: '#172033',
  textMuted: '#475569',
  textSubtle: '#64748B',
  success: '#16A34A',
  successTint: '#ECFDF5',
  successBorder: '#A7F3D0',
  warning: '#D97706',
  warningTint: '#FFFBEB',
  warningBorder: '#FDE68A',
  danger: '#DC2626',
  dangerTint: '#FEF2F2',
  dangerBorder: '#FECACA',
  white: '#FFFFFF',
  backdrop: 'rgba(15, 23, 42, 0.52)',
};

export const DARK_THEME: ThemePalette = {
  mode: 'dark',
  navy: '#172554',
  navyDark: '#090F1F',
  navySoft: '#1E3A8A',
  violet: '#8B5CF6',
  violetDark: '#7C3AED',
  violetTint: '#2E1065',
  violetBorder: '#5B21B6',
  royal: '#3B82F6',
  royalTint: '#172554',
  royalBorder: '#1D4ED8',
  teal: '#14B8A6',
  tealDark: '#2DD4BF',
  tealTint: '#042F2E',
  tealBorder: '#115E59',
  blueTint: '#172554',
  blueBorder: '#1E40AF',
  bg: '#0B1120',
  surface: '#111827',
  surfaceAlt: '#1E293B',
  border: '#1F2937',
  borderStrong: '#334155',
  text: '#F8FAFC',
  textMuted: '#CBD5E1',
  textSubtle: '#94A3B8',
  success: '#22C55E',
  successTint: '#052E16',
  successBorder: '#166534',
  warning: '#F59E0B',
  warningTint: '#451A03',
  warningBorder: '#92400E',
  danger: '#F87171',
  dangerTint: '#450A0A',
  dangerBorder: '#991B1B',
  white: '#FFFFFF',
  backdrop: 'rgba(2, 6, 23, 0.72)',
};

export function getThemePalette(mode: ThemeMode): ThemePalette {
  return mode === 'dark' ? DARK_THEME : LIGHT_THEME;
}

export const COLORS = LIGHT_THEME;

export const BINGO_COLUMN_COLORS: Record<BingoColumn, string> = {
  B: '#16A34A',
  I: '#0891B2',
  N: '#4F46E5',
  G: '#DB2777',
  O: '#EA580C',
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const RADII = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  full: 9999,
} as const;

export const SHADOWS = {
  card: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  floating: {
    shadowColor: '#172554',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 8,
  },
} as const;
