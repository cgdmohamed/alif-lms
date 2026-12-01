import { StyleSheet } from 'react-native';
import { FONT_FAMILY, FONT_WEIGHT, fontFamily } from './theme/fonts';

/**
 * Alif mobile is intentionally light-only: the brand, classroom projection and
 * printed handouts are designed around a light surface. Dark mode is not
 * half-implemented; these tokens describe the single supported light palette.
 *
 * The values mirror the approved Alif Design System V2. Screens should consume
 * these semantic tokens instead of raw hex values.
 */
export const colorMode = 'light' as const;

export const colors = {
  // Approved brand palette — do not retone these hex values.
  deep: '#05045E',
  primary: '#4338F2',
  lavender: '#807FF9',
  sky: '#3FA9F5',
  coral: '#FF6B6B',
  neutral: '#E2E8F0',

  // Legacy semantic aliases kept so existing screens migrate in small steps.
  primaryLight: '#E6E5FE',
  accent: '#807FF9',
  text: '#05045E',
  muted: '#64748B',
  border: '#E2E8F0',
  surface: '#FFFFFF',
  background: '#FFFFFF',
  danger: '#DC2626',
  dangerLight: '#FEF2F2',
  warning: '#B45309',
  warningLight: '#FFFBEB',
  success: '#15803D',
  successLight: '#ECFDF5',
  info: '#17649E',
  infoLight: '#EFF6FF',

  // Extended semantic surfaces from the design system.
  soft: '#F5F4FF',
  selected: '#E6E5FE',
  admin: '#F8FAFC',
  hover: '#3730CE',
  pressed: '#2B24B3',
  activeInk: '#4338F2',
  activeSurface: '#EEF2FF',
  inactiveInk: '#64748B',
  inactiveSurface: '#F1F5F9',
} as const;

export const gradient = {
  /** Mobile signature: white base, lavender at top right. */
  mobile: 'radial-gradient(ellipse at top right, rgba(128,127,249,.20) 0%, transparent 90%), #FFFFFF',
  brandHero: ['#05045E', '#2420A8', '#4338F2'] as const,
  softAmbient: ['#F8FAFC', '#FFFFFF', '#F1F0FE'] as const,
  learning: ['#FFFFFF', '#F5F4FF', '#E6E5FE'] as const,
  achievement: ['#05045E', '#3028C4', '#4338F2'] as const,
  studio: ['#090829', '#14123D', '#242052'] as const,
} as const;

export const radius = {
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  hero: 24,
  sheet: 28,
  pill: 999,
} as const;

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  section: 24,
  card: 16,
} as const;

/** Tokens follow the V2 typography table (mobile logical sizes). */
export const fontSize = {
  tiny: 12,
  label: 14,
  body: 16,
  bodyLarge: 18,
  section: 24,
  card: 18,
  title: 28,
  display: 32,
  kpi: 32,
} as const;

export const lineHeight = {
  tiny: 18,
  label: 21,
  body: 26,
  bodyLarge: 29,
  section: 34,
  card: 25,
  title: 39,
  display: 42,
  kpi: 42,
} as const;

/** Accessibility: never render an interactive control smaller than this. */
export const minTouch = 48 as const;
export const primaryTouch = 52 as const;

/** Shared shell geometry, consumed by App.tsx and the floating tab bar. */
export const layout = {
  screenPadding: 16,
  headerContentHeight: 56,
  cardIconSize: 44,
  tabScreenInset: 16,
  tabBottomGap: 12,
  tabMaxWidth: 480,
  tabMinHeight: 72,
  tabInnerPadding: 8,
  sheetMaxWidth: 680,
} as const;

/**
 * Motion tokens. Durations stay flat for existing call sites; the nested
 * tokens give new shared animation helpers one consistent vocabulary.
 */
export const motion = {
  instant: 80,
  fast: 150,
  standard: 250,
  navigation: 280,
  moderate: 350,
  expressive: 650,
  celebration: 1000,
  ambient: 4000,

  easing: {
    standard: [0.2, 0.8, 0.2, 1],
    out: [0.16, 1, 0.3, 1],
    inOut: [0.65, 0, 0.35, 1],
  },

  spring: {
    navigation: { damping: 28, stiffness: 320, mass: 0.8 },
    sheet: { damping: 24, stiffness: 260, mass: 0.9 },
    modal: { damping: 22, stiffness: 280, mass: 0.85 },
    status: { damping: 18, stiffness: 340, mass: 0.7 },
  },

  scale: {
    press: 0.96,
    modal: 0.96,
    status: 0.82,
    celebrate: 0.86,
  },

  translate: {
    tab: 8,
    section: 6,
    modal: 12,
    sheet: 32,
    status: 4,
  },

  opacity: {
    dimmed: 0.55,
    subtle: 0.82,
    visible: 1,
  },
} as const;

export const elevation = {
  soft: {
    shadowColor: colors.deep,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 3,
  },
  floating: {
    shadowColor: colors.deep,
    shadowOffset: { width: 0, height: 7 },
    shadowOpacity: 0.14,
    shadowRadius: 20,
    elevation: 8,
  },
} as const;

export const font = {
  family: FONT_FAMILY,
  weight: FONT_WEIGHT,
  light: fontFamily('light'),
  regular: fontFamily('regular'),
  medium: fontFamily('medium'),
  bold: fontFamily('bold'),
  black: fontFamily('black'),
} as const;

export const styles = StyleSheet.create({
  // Transparent so the edge-to-edge ambient radial gradient stays visible.
  screen: { flex: 1, backgroundColor: 'transparent' },
  container: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xxl, gap: space.xl },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: space.xl },
  title: {
    fontFamily: font.bold,
    fontSize: fontSize.title,
    lineHeight: lineHeight.title,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'right',
  },
  sectionTitle: {
    fontFamily: font.bold,
    fontSize: fontSize.section,
    lineHeight: lineHeight.section,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'right',
  },
  text: {
    fontFamily: font.regular,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    color: colors.text,
    textAlign: 'right',
  },
  muted: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.muted,
    textAlign: 'right',
  },
  tiny: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right',
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.neutral,
    padding: space.lg,
    gap: space.sm,
  },
  input: {
    fontFamily: font.regular,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.neutral,
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    minHeight: 60,
    color: colors.text,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    textAlign: 'right',
  },
  inputLtr: { textAlign: 'left', writingDirection: 'ltr' },
  button: {
    backgroundColor: colors.primary,
    borderRadius: radius.sm,
    paddingVertical: space.md,
    paddingHorizontal: space.lg + 4,
    minHeight: primaryTouch,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonSecondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.neutral },
  buttonDanger: { backgroundColor: colors.dangerLight, borderWidth: 1, borderColor: '#F3B5B5' },
  buttonText: {
    fontFamily: font.bold,
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
  },
  buttonSecondaryText: { color: colors.primary, fontWeight: '700', fontSize: fontSize.label },
  buttonDangerText: { color: colors.danger, fontWeight: '700', fontSize: fontSize.label },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, justifyContent: 'space-between' },
  // View and Text styles are deliberately separate (RN StyleSheet cannot mix them).
  badgeView: {
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    overflow: 'hidden',
  },
  badgeText: { fontFamily: font.medium, color: colors.primary, fontSize: fontSize.tiny, fontWeight: '500' },
  bannerError: {
    backgroundColor: colors.dangerLight,
    borderWidth: 1,
    borderColor: '#F3B5B5',
    borderRadius: radius.sm,
    padding: space.md,
  },
  bannerErrorText: { color: colors.danger, textAlign: 'right', fontSize: fontSize.label },
  bannerSuccess: {
    backgroundColor: colors.successLight,
    borderRadius: radius.sm,
    padding: space.md,
  },
  bannerSuccessText: { color: colors.success, textAlign: 'right', fontSize: fontSize.label },
  bannerWarning: {
    backgroundColor: colors.warningLight,
    borderRadius: radius.sm,
    padding: space.md,
  },
  bannerWarningText: { color: colors.warning, textAlign: 'right', fontSize: fontSize.label },
  bannerInfo: {
    backgroundColor: colors.infoLight,
    borderRadius: radius.sm,
    padding: space.md,
  },
  bannerInfoText: { color: colors.info, textAlign: 'right', fontSize: fontSize.label },
  divider: { height: 1, backgroundColor: colors.neutral, marginVertical: space.sm },
  listItem: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.neutral,
    padding: space.lg,
    marginBottom: space.md,
    gap: space.sm,
  },
  option: {
    borderWidth: 1,
    borderColor: colors.neutral,
    borderRadius: radius.sm,
    padding: space.md - 1,
    minHeight: minTouch,
    justifyContent: 'center',
    marginBottom: space.sm,
    backgroundColor: colors.surface,
  },
  optionSelected: { borderColor: colors.primary, backgroundColor: colors.selected },
  optionText: { textAlign: 'right', color: colors.text, fontSize: fontSize.body },
  /** Legacy flat bar. New screens use the floating pill in components/TabBar. */
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderColor: colors.neutral,
  },
  tab: { flex: 1, minHeight: minTouch, paddingVertical: space.sm, alignItems: 'center', justifyContent: 'center' },
  tabActive: { backgroundColor: colors.selected },
  tabText: { color: colors.primary, fontWeight: '700', fontSize: fontSize.tiny },
  /** White header over the ambient background, deep ink instead of brand fill. */
  header: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderColor: colors.neutral,
    paddingHorizontal: space.lg,
    paddingBottom: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  headerTitle: {
    fontFamily: font.bold,
    color: colors.deep,
    fontSize: fontSize.section,
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'right',
  },
  backButton: { minWidth: minTouch, minHeight: minTouch, justifyContent: 'center', alignItems: 'center' },
  backText: { color: colors.primary, fontSize: fontSize.body },
  skeleton: { backgroundColor: colors.neutral, borderRadius: radius.xs },
});
