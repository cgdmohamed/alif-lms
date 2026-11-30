import { Pressable, StyleSheet, View } from 'react-native';
import { Icon } from './Icon';
import { Text } from './ui/Typography';
import { normalizeProgress, ProgressBar } from './ui/Progress';
import { colors, font, fontSize, lineHeight, minTouch, radius, space } from '../theme';
import { rtlViewProps } from '../webRtl';

/** First letter of the first and last name parts, used as a calm initials avatar. */
function initials(name: string): string {
  // Drop the Arabic definite article so «الغامدي» yields «غ», not «ا».
  const clean = (part: string) => part.replace(/^ال/, '') || part;
  const parts = name.trim().split(/\s+/).filter(Boolean).map(clean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 2);
  return `${parts[0][0]}${parts[parts.length - 1][0]}`;
}

/** Warm, device-local time-of-day greeting. */
function timeGreeting(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'صباح الخير';
  if (hour >= 12 && hour < 17) return 'طاب يومك';
  if (hour >= 17 && hour < 22) return 'مساء الخير';
  return 'ليلة سعيدة';
}

/**
 * Compact home greeting. When a student profile is available it carries the
 * real summary and progress inline, so no second progress hero is needed.
 */
export function WelcomeCard({
  name,
  schoolName,
  details,
  progress,
  onOpenProfile,
}: {
  name?: string | null;
  schoolName?: string | null;
  details?: Array<string | null | undefined>;
  progress?: number | null;
  onOpenProfile?: () => void;
}) {
  const displayName = name?.trim() ?? '';
  const firstName = displayName.split(/\s+/)[0] ?? '';
  const school = schoolName?.trim() ?? '';
  const summary = details?.filter(Boolean).join(' · ') ?? '';
  const pct = normalizeProgress(progress);

  return (
    <View {...rtlViewProps} style={localStyles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={displayName ? `الملف الشخصي: ${displayName}` : 'الملف الشخصي'}
        accessibilityHint="افتح صفحة بياناتك الشخصية"
        onPress={onOpenProfile}
        style={({ pressed }) => [localStyles.avatar, pressed && localStyles.avatarPressed]}
      >
        <Text style={localStyles.initials} accessible={false}>
          {initials(displayName) || 'أ'}
        </Text>
      </Pressable>
      <View style={localStyles.copy}>
        <Text style={localStyles.greeting} accessibilityRole="header">
          {displayName ? `${timeGreeting()}، ${firstName}` : 'مرحباً بك'}
        </Text>
        {school ? (
          <View {...rtlViewProps} style={localStyles.schoolRow}>
            <Icon name="brand" size={15} color={colors.muted} />
            <Text style={localStyles.school} numberOfLines={1}>{school}</Text>
          </View>
        ) : null}
        {summary ? <Text style={localStyles.detail} numberOfLines={1}>{summary}</Text> : null}
        {pct !== null ? (
          <View {...rtlViewProps} style={localStyles.progressRow}>
            <View style={localStyles.progressTrack}>
              <ProgressBar value={pct} label="متوسط التقدّم" />
            </View>
            <Text style={localStyles.progressValue}>{Math.round(pct)}%</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const localStyles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.sm,
  },
  avatar: {
    width: minTouch,
    height: minTouch,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarPressed: { opacity: 0.8 },
  initials: {
    fontFamily: font.bold,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '700',
    color: colors.surface,
    textAlign: 'center',
  },
  copy: { flex: 1, gap: space.xs },
  greeting: {
    fontFamily: font.bold,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  schoolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: space.xs,
  },
  school: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.muted,
    textAlign: 'right',
  },
  detail: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right',
  },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  progressTrack: { flex: 1 },
  progressValue: {
    fontFamily: font.bold,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.primary,
    textAlign: 'right',
    writingDirection: 'ltr',
  },
});
