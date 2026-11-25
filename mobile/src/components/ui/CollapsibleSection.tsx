import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '../Icon';
import { colors, fontSize, minTouch, radius, space } from '../../theme';

/** Used for schedule's secondary lists and the notification technical details. */
export function CollapsibleSection({
  title,
  count,
  children,
  defaultExpanded = false,
}: {
  title: string;
  count?: number;
  children: ReactNode;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  return (
    <View style={localStyles.section}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((value) => !value)}
        style={localStyles.header}
        hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
      >
        <Text style={localStyles.title}>
          {title}
          {count != null ? ` (${count})` : ''}
        </Text>
        <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={20} color={colors.primary} />
      </Pressable>
      {expanded ? children : null}
    </View>
  );
}

const localStyles = StyleSheet.create({
  section: { gap: space.sm },
  header: {
    minHeight: minTouch,
    borderRadius: radius.sm,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: { color: colors.primary, fontSize: fontSize.section, fontWeight: 'bold', textAlign: 'right' },
});
