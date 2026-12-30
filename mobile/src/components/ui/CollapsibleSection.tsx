import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { Collapse } from './Collapse';
import { Icon } from '../Icon';
import { colors, elevation, font, fontSize, lineHeight, minTouch, radius, space } from '../../theme';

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
        accessibilityLabel={`${title}${count != null ? ` (${count})` : ''}`}
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((value) => !value)}
        style={({ pressed }) => [localStyles.header, pressed && localStyles.pressed]}
        hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
      >
        <Text style={localStyles.title}>
          {title}
          {count != null ? ` (${count})` : ''}
        </Text>
        <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={20} color={colors.primary} />
      </Pressable>
      <Collapse expanded={expanded}>{children}</Collapse>
    </View>
  );
}

const localStyles = StyleSheet.create({
  section: { gap: space.sm },
  header: {
    minHeight: minTouch,
    borderRadius: radius.md,
    backgroundColor: colors.soft,
    borderWidth: 1,
    borderColor: colors.neutral,
    paddingHorizontal: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    ...elevation.soft,
  },
  pressed: { opacity: 0.82 },
  title: {
    fontFamily: font.bold,
    fontSize: fontSize.card,
    lineHeight: lineHeight.card,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
});
