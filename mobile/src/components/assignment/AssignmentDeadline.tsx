import { StyleSheet, View } from 'react-native';
import { Icon } from '../Icon';
import { Text } from '../ui/Typography';
import { deadlineLabel } from './assignmentModel';
import { colors, font, fontSize, lineHeight, space } from '../../theme';
import { rtlViewProps } from '../../webRtl';

/** Compact absolute deadline derived from the existing due timestamp. */
export function AssignmentDeadline({ dueAt }: { dueAt?: string | null }) {
  const label = deadlineLabel(dueAt);
  if (!label) return null;
  return (
    <View {...rtlViewProps} style={localStyles.row} accessible accessibilityLabel={label}>
      <Icon name="clock" size={14} color={colors.muted} />
      <Text style={localStyles.text} numberOfLines={1}>{label}</Text>
    </View>
  );
}

const localStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexShrink: 1 },
  text: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    flexShrink: 1,
    textAlign: 'right',
  },
});
