import { StyleSheet, View } from 'react-native';
import { Icon } from '../Icon';
import { ProgressBar } from '../ui/Progress';
import { Text } from '../ui/Typography';
import { scoreLabel } from './assignmentModel';
import { colors, font, fontSize, lineHeight, radius, space } from '../../theme';
import { rtlViewProps } from '../../webRtl';

/**
 * Single score surface shared by assignment and quiz feedback. A percent renders
 * a soft tinted card with a linear bar; a bare point label stays compact.
 */
export function AssignmentScore({
  points,
  maxPoints,
  percent,
  tone = 'success',
}: {
  points?: number | null;
  maxPoints?: number | null;
  percent?: number | null;
  tone?: 'success' | 'warning';
}) {
  const label = scoreLabel(points, maxPoints);
  const normalized =
    typeof percent === 'number' && Number.isFinite(percent)
      ? Math.max(0, Math.min(100, percent))
      : points != null && maxPoints != null && maxPoints > 0
        ? Math.max(0, Math.min(100, points / maxPoints * 100))
        : null;

  if (!label && normalized === null) return null;

  const ink = tone === 'success' ? colors.success : colors.warning;
  const background = tone === 'success' ? colors.successLight : colors.warningLight;
  const visibleValue = normalized === null ? label : `${Math.round(normalized)}%`;

  return (
    <View
      style={[localStyles.card, { backgroundColor: background }]}
      accessible
      accessibilityLabel={`الدرجة: ${visibleValue}${normalized !== null && label ? `، ${label}` : ''}`}
    >
      <View {...rtlViewProps} style={localStyles.top}>
        <Icon name="trophy" size={16} color={ink} />
        <Text style={[localStyles.value, { color: ink }]} numberOfLines={1}>{visibleValue}</Text>
      </View>
      {normalized !== null ? (
        <ProgressBar value={normalized} label="الدرجة" fillColor={ink} />
      ) : null}
      {normalized !== null && label ? (
        <Text style={localStyles.detail}>{label}</Text>
      ) : null}
    </View>
  );
}

const localStyles = StyleSheet.create({
  card: {
    width: '100%',
    gap: space.xs,
    borderRadius: radius.md,
    padding: space.md,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  value: {
    fontFamily: font.bold,
    fontSize: fontSize.card,
    lineHeight: lineHeight.card,
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'right',
  },
  detail: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right',
  },
});
