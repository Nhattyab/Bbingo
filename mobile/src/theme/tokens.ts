import type { BingoColumn } from '../shared/types/bingo';

export const COLORS = {
  navy: '#172554',
  navyDark: '#0F172A',
  navySoft: '#1E3A8A',
  teal: '#14B8A6',
  tealDark: '#0F766E',
  tealTint: '#F0FDFA',
  tealBorder: '#99F6E4',
  violet: '#7C3AED',
  violetTint: '#F5F3FF',
  violetBorder: '#DDD6FE',
  blueTint: '#EFF6FF',
  blueBorder: '#BFDBFE',
  bg: '#F8FAFC',
  surface: '#FFFFFF',
  surfaceAlt: '#F1F5F9',
  border: '#E2E8F0',
  borderStrong: '#CBD5E1',
  text: '#0F172A',
  textMuted: '#475569',
  textSubtle: '#64748B',
  success: '#16A34A',
  successTint: '#F0FDF4',
  successBorder: '#BBF7D0',
  warning: '#D97706',
  warningTint: '#FFFBEB',
  warningBorder: '#FDE68A',
  danger: '#DC2626',
  dangerTint: '#FEF2F2',
  dangerBorder: '#FECACA',
  white: '#FFFFFF',
} as const;

export const BINGO_COLUMN_COLORS: Record<BingoColumn, string> = {
  B: '#2563EB',
  I: '#DC2626',
  N: '#16A34A',
  G: '#D97706',
  O: '#7C3AED',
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
  full: 9999,
} as const;
