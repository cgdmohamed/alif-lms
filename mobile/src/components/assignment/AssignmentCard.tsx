import { StyleSheet, View } from 'react-native';
import { AppButton, type ButtonVariant } from '../ui/AppButton';
import { Icon } from '../Icon';
import { Text } from '../ui/Typography';
import { AssignmentDeadline } from './AssignmentDeadline';
import { AssignmentScore } from './AssignmentScore';
import { AssignmentStatusIndicator } from './AssignmentStatusIndicator';
import { remainingLabel, type AssignmentItem } from './assignmentModel';
import type { Submission } from '../../api/types';
import { colors, elevation, font, fontSize, layout, lineHeight, radius, space } from '../../theme';
import type { StatusTone } from '../../theme/status';
import { rtlViewProps } from '../../webRtl';

const TONE_COLORS: Record<StatusTone, { accent: string; surface: string }> = {
  primary: { accent: colors.primary, surface: colors.primaryLight },
  success: { accent: colors.success, surface: colors.successLight },
  warning: { accent: colors.warning, surface: colors.warningLight },
  danger: { accent: colors.danger, surface: colors.dangerLight },
  info: { accent: colors.info, surface: colors.infoLight },
  neutral: { accent: colors.muted, surface: colors.inactiveSurface },
};

const BUTTON_VARIANTS: Record<AssignmentItem['state'], ButtonVariant> = {
  available: 'primary',
  overdue: 'danger',
  underReview: 'secondary',
  graded: 'success',
  closed: 'quiet',
};

/** Compact, status-driven card for both course and school assignment sources. */
export function AssignmentCard({
  item,
  submission,
  now,
  busy = false,
  onPress,
}: {
  item: AssignmentItem;
  submission?: Submission | null;
  now: number;
  busy?: boolean;
  onPress: () => void;
}) {
  const palette = TONE_COLORS[item.statusTone];
  const remaining = remainingLabel(item.dueAt, now);
  const closed = item.state === 'closed';

  return (
    <View
      {...rtlViewProps}
      style={[localStyles.card, { borderRightColor: palette.accent }]}
      accessible
      accessibilityLabel={`${item.title}، ${item.statusLabel}`}
    >
      <View {...rtlViewProps} style={localStyles.header}>
        <View style={[localStyles.iconWrap, { backgroundColor: palette.surface }]}>
          <Icon name={item.statusIcon} size={24} color={palette.accent} />
        </View>
        <View style={localStyles.body}>
          <Text style={localStyles.title} numberOfLines={2}>{item.title}</Text>
          {item.description ? (
            <Text style={localStyles.description} numberOfLines={1}>{item.description}</Text>
          ) : null}
        </View>
      </View>

      <View style={localStyles.statusRow}>
        <AssignmentStatusIndicator
          state={item.state}
          submissionStatus={item.submissionStatus}
          label={item.statusLabel}
          description={item.statusDescription}
        />
        {remaining ? <Text style={localStyles.remaining}>{remaining}</Text> : null}
      </View>

      <View style={localStyles.divider} />

      <View style={localStyles.footer}>
        <View style={localStyles.meta}>
          <AssignmentDeadline dueAt={item.dueAt} />
          {item.state === 'graded' ? (
            <AssignmentScore points={submission?.points} maxPoints={item.maxPoints} />
          ) : null}
        </View>
        <AppButton
          label={item.actionLabel}
          variant={BUTTON_VARIANTS[item.state]}
          busy={busy}
          disabled={closed}
          hint={item.statusDescription}
          accessibilityLabel={`${item.actionLabel}: ${item.title}`}
          style={localStyles.action}
          textStyle={localStyles.actionText}
          onPress={onPress}
        />
      </View>
    </View>
  );
}

const localStyles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRightWidth: space.xs,
    padding: space.lg,
    gap: space.sm,
    ...elevation.soft,
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  iconWrap: {
    width: layout.cardIconSize,
    height: layout.cardIconSize,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1, gap: space.xs },
  title: {
    fontFamily: font.bold,
    fontSize: fontSize.card,
    lineHeight: lineHeight.card,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  description: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.muted,
    textAlign: 'right',
  },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  remaining: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right',
  },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: space.xs },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  meta: { flex: 1, gap: space.xs },
  action: { paddingHorizontal: space.md, paddingVertical: space.sm },
  actionText: { fontSize: fontSize.tiny, lineHeight: lineHeight.tiny },
});
