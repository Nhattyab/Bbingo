export const colors = {
  brand: {
    primary: '#172554',
    primaryHover: '#1e3a8a',
    primaryActive: '#0f172a',
    primarySoft: '#eff6ff',
    primaryBorder: '#bfdbfe',
    primaryInk: '#172554',

    secondary: '#7C3AED',
    secondaryHover: '#6d28d9',
    secondaryActive: '#5b21b6',
    secondarySoft: '#f5f3ff',
    secondaryBorder: '#ddd6fe',
    secondaryInk: '#5b21b6',

    accent: '#14B8A6',
    accentHover: '#0d9488',
    accentActive: '#0f766e',
    accentSoft: '#f0fdfa',
    accentBorder: '#99f6e4',
    accentInk: '#0f766e',

    tertiary: '#F1F5F9',
    tertiaryHover: '#e2e8f0',
    tertiaryActive: '#cbd5e1',
    tertiaryBorder: '#cbd5e1',
    tertiaryInk: '#334155',
  },
  neutral: {
    white: '#FFFFFF',
    canvas: '#F8FAFC',
    surface: '#FFFFFF',
    surfaceSubtle: '#F1F5F9',
    surfaceMuted: '#E2E8F0',
    border: '#E2E8F0',
    borderStrong: '#CBD5E1',
    textStrong: '#0F172A',
    textPrimary: '#334155',
    textSecondary: '#475569',
    textMuted: '#64748B',
    textInverse: '#FFFFFF',
  },
  semantic: {
    success: '#16A34A',
    successHover: '#15803D',
    successActive: '#166534',
    successSoft: '#F0FDF4',
    successBorder: '#BBF7D0',
    successInk: '#166534',

    warning: '#D97706',
    warningHover: '#B45309',
    warningActive: '#92400E',
    warningSoft: '#FFFBEB',
    warningBorder: '#FDE68A',
    warningInk: '#92400E',

    danger: '#DC2626',
    dangerHover: '#B91C1C',
    dangerActive: '#991B1B',
    dangerSoft: '#FEF2F2',
    dangerBorder: '#FECACA',
    dangerInk: '#991B1B',
  },
} as const;

export const typography = {
  fonts: {
    display: "'Plus Jakarta Sans', 'Noto Sans Ethiopic', system-ui, -apple-system, sans-serif",
    body: "'Inter', 'Noto Sans Ethiopic', system-ui, -apple-system, sans-serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
  },
  scale: {
    xs: { size: '0.75rem', lineHeight: '1rem' },
    sm: { size: '0.875rem', lineHeight: '1.25rem' },
    base: { size: '0.9375rem', lineHeight: '1.5rem' },
    lg: { size: '1.125rem', lineHeight: '1.625rem' },
    xl: { size: '1.25rem', lineHeight: '1.75rem' },
    '2xl': { size: '1.5rem', lineHeight: '2rem' },
    display: { size: 'clamp(1.75rem, 3vw, 2.5rem)', lineHeight: '1.15' },
  },
  weights: {
    regular: 400,
    medium: 500,
    semibold: 600,
    bold: 700,
  },
} as const;

export const spacing = {
  1: '0.25rem',
  2: '0.5rem',
  3: '0.75rem',
  4: '1rem',
  5: '1.25rem',
  6: '1.5rem',
  8: '2rem',
  10: '2.5rem',
  12: '3rem',
  16: '4rem',
} as const;

export const radii = {
  sm: '0.375rem',
  md: '0.5rem',
  lg: '0.75rem',
  xl: '1rem',
  full: '9999px',
} as const;

export const shadows = {
  none: 'none',
  xs: '0 1px 2px 0 rgba(15, 23, 42, 0.04)',
  sm: '0 2px 6px -1px rgba(15, 23, 42, 0.06), 0 1px 3px -1px rgba(15, 23, 42, 0.04)',
  modal: '0 20px 40px -12px rgba(15, 23, 42, 0.22), 0 4px 12px -4px rgba(15, 23, 42, 0.08)',
} as const;

export const breakpoints = {
  sm: '640px',
  md: '768px',
  lg: '1024px',
  xl: '1280px',
  '2xl': '1440px',
} as const;

export const transitions = {
  fast: '150ms cubic-bezier(0.16, 1, 0.3, 1)',
  base: '200ms cubic-bezier(0.16, 1, 0.3, 1)',
} as const;

export const designTokens = {
  colors,
  typography,
  spacing,
  radii,
  shadows,
  breakpoints,
  transitions,
} as const;

export type ButtonRole =
  | 'primary'
  | 'secondary'
  | 'accent'
  | 'success'
  | 'warning'
  | 'danger'
  | 'neutral'
  | 'outline'
  | 'ghost';

export type BadgeRole =
  | 'primary'
  | 'secondary'
  | 'accent'
  | 'neutral'
  | 'success'
  | 'warning'
  | 'danger';
