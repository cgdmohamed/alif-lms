import { StyleSheet } from 'react-native';

/**
 * Alif mobile is intentionally light-only: the brand, classroom projection and
 * printed handouts are designed around a light surface. Dark mode is not
 * half-implemented; these tokens describe the single supported light palette.
 */
export const colorMode = 'light' as const;

export const colors = {
  primary: '#0f5132',
  primaryLight: '#e7f4ed',
  accent: '#1f7a53',
  text: '#1f2937',
  // AA on #f4f6f8 (>= 4.5:1) and on #ffffff.
  muted: '#5b6472',
  border: '#e1e6ea',
  surface: '#ffffff',
  background: '#f4f6f8',
  danger: '#b91c1c',
  dangerLight: '#fdecea',
  warning: '#8a5a00',
  warningLight: '#fff4d6',
  success: '#166534',
  successLight: '#dcfce7',
  info: '#1e4d78',
  infoLight: '#e8f1fa',
} as const;

/** Semantic design tokens — use these instead of ad-hoc numbers in screens. */
export const radius = { xs: 6, sm: 9, md: 12, lg: 16, pill: 999 } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const;
export const fontSize = { tiny: 12, body: 15, section: 18, title: 24 } as const;
export const lineHeight = { tiny: 16, body: 22, section: 24, title: 30 } as const;
/** Accessibility: never render an interactive control smaller than this. */
export const minTouch = 44 as const;

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  container: { padding: space.lg, gap: space.md + 2 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: space.xl },
  title: {
    fontSize: fontSize.title,
    lineHeight: lineHeight.title,
    fontWeight: 'bold',
    color: colors.text,
    textAlign: 'right',
  },
  sectionTitle: {
    fontSize: fontSize.section,
    lineHeight: lineHeight.section,
    fontWeight: 'bold',
    color: colors.text,
    textAlign: 'right',
  },
  text: {
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    color: colors.text,
    textAlign: 'right',
  },
  muted: {
    fontSize: fontSize.tiny + 1,
    lineHeight: lineHeight.tiny + 2,
    color: colors.muted,
    textAlign: 'right',
  },
  tiny: {
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right',
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
    gap: space.sm,
  },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#cfd6dc',
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 2,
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
    paddingHorizontal: space.lg + 2,
    minHeight: minTouch,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonSecondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  buttonDanger: { backgroundColor: colors.dangerLight, borderWidth: 1, borderColor: '#f5c6c0' },
  buttonText: { color: '#fff', fontWeight: 'bold', fontSize: fontSize.body },
  buttonSecondaryText: { color: colors.primary, fontWeight: 'bold', fontSize: fontSize.body },
  buttonDangerText: { color: colors.danger, fontWeight: 'bold', fontSize: fontSize.body },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 2, justifyContent: 'space-between' },
  // View and Text styles are deliberately separate (RN StyleSheet cannot mix them).
  badgeView: {
    borderRadius: radius.pill,
    paddingHorizontal: space.sm + 2,
    paddingVertical: space.xs,
    overflow: 'hidden',
  },
  badgeText: { color: colors.primary, fontSize: fontSize.tiny, fontWeight: '600' },
  bannerError: {
    backgroundColor: colors.dangerLight,
    borderWidth: 1,
    borderColor: '#f5c6c0',
    borderRadius: radius.sm,
    padding: space.md,
  },
  bannerErrorText: { color: colors.danger, textAlign: 'right', fontSize: fontSize.tiny + 1 },
  bannerSuccess: {
    backgroundColor: colors.successLight,
    borderRadius: radius.sm,
    padding: space.md,
  },
  bannerSuccessText: { color: colors.success, textAlign: 'right', fontSize: fontSize.tiny + 1 },
  bannerWarning: {
    backgroundColor: colors.warningLight,
    borderRadius: radius.sm,
    padding: space.md,
  },
  bannerWarningText: { color: colors.warning, textAlign: 'right', fontSize: fontSize.tiny + 1 },
  bannerInfo: {
    backgroundColor: colors.infoLight,
    borderRadius: radius.sm,
    padding: space.md,
  },
  bannerInfoText: { color: colors.info, textAlign: 'right', fontSize: fontSize.tiny + 1 },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: space.sm - 2 },
  listItem: {
    backgroundColor: colors.surface,
    borderRadius: radius.sm + 1,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md + 2,
    marginBottom: space.sm + 2,
    gap: space.sm - 2,
  },
  option: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: space.md - 1,
    minHeight: minTouch,
    justifyContent: 'center',
    marginBottom: space.sm,
    backgroundColor: colors.surface,
  },
  optionSelected: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  optionText: { textAlign: 'right', color: colors.text, fontSize: fontSize.body },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  tab: { flex: 1, minHeight: minTouch + 8, paddingVertical: space.sm, alignItems: 'center', justifyContent: 'center' },
  tabActive: { backgroundColor: colors.primaryLight },
  tabText: { color: colors.primary, fontWeight: 'bold', fontSize: fontSize.tiny - 1 },
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: space.lg + 2,
    paddingBottom: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  headerTitle: { color: '#fff', fontSize: fontSize.section, fontWeight: 'bold', flexShrink: 1, textAlign: 'right' },
  backButton: { minWidth: minTouch, minHeight: minTouch, justifyContent: 'center', alignItems: 'center' },
  backText: { color: '#fff', fontSize: fontSize.body },
  skeleton: { backgroundColor: '#e4e8ec', borderRadius: radius.xs },
});
