export const COLORS = {
  // Brand Primary
  navy: '#0B1D36',
  navySurface: '#162A45',
  navyDark: '#050E1A',

  // Brand Accent (Gold)
  gold: '#C4A35A',
  goldLight: '#E0CA82',
  goldDark: '#8C6E2A',

  // Surfaces & Backgrounds (Alinhado ao padrão Web #F8FAFC / #FFFFFF / slate-200)
  backgroundLight: '#F8FAFC',
  surfaceCard: '#FFFFFF',
  surfaceCardMuted: '#F1F5F9',

  // Text
  textPrimary: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#64748B',
  textLight: '#F8FAFC',
  textGold: '#C4A35A',

  // Borders
  borderLight: '#E2E8F0',
  borderGold: '#D4B870',

  // Feedback
  success: '#10B981',
  successLight: '#D1FAE5',
  warning: '#F59E0B',
  warningLight: '#FEF3C7',
  danger: '#EF4444',
  dangerLight: '#FEE2E2',
  info: '#3B82F6',
  infoLight: '#DBEAFE',
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const RADII = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  full: 9999,
} as const;

export const TYPOGRAPHY = {
  sizes: {
    xs: 12,
    sm: 14,
    md: 16,
    lg: 18,
    xl: 20,
    xxl: 24,
    hero: 30,
  },
  weights: {
    regular: '400',
    medium: '500',
    semibold: '600',
    bold: '700',
  },
} as const;
