import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors } from '../../theme';

/** Unread state is also announced, never conveyed by color alone. */
export function UnreadIndicator({
  unread,
  style,
}: {
  unread: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  if (!unread) return null;
  return (
    <View
      accessible
      accessibilityLabel="غير مقروء"
      style={[localStyles.dot, style]}
    />
  );
}

const localStyles = StyleSheet.create({
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
});
