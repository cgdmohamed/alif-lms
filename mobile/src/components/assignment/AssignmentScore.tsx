import { StyleSheet, View } from 'react-native';
import { Icon } from '../Icon';
import { Text } from '../ui/Typography';
import { scoreLabel } from './assignmentModel';
import { colors, font, fontSize, lineHeight, space } from '../../theme';
import { rtlViewProps } from '../../webRtl';

/** Renders only a real earned score; missing grade metadata is omitted. */
export function AssignmentScore({
  points,
  maxPoints,
}: {
  points?: number | null;
  maxPoints?: number | null;
}) {
  const label = scoreLabel(points, maxPoints);
  if (!label) return null;
  return (
    <View {...rtlViewProps} style={localStyles.row} accessible accessibilityLabel={`الدرجة: ${label}`}>
      <Icon name="trophy" size={14} color={colors.success} />
      <Text style={localStyles.text} numberOfLines={1}>{label}</Text>
    </View>
  );
}

const localStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexShrink: 1 },
  text: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.success,
    flexShrink: 1,
    textAlign: 'right',
  },
});
