import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './Typography';
import { colors, elevation, font, fontSize, lineHeight, minTouch, radius, space } from '../../theme';

type Segment<T extends string> = {
  value: T;
  label: string;
};

/**
 * V2 segmented control for two to four short exclusive options. All options
 * stay visible, use real tab semantics and keep a >=48dp touch target.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  style,
  disabled = false,
}: {
  options: ReadonlyArray<Segment<T>>;
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
}) {
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={[localStyles.container, style]}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            accessibilityState={{ selected, disabled }}
            aria-selected={selected}
            disabled={disabled}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [
              localStyles.segment,
              selected && localStyles.selected,
              pressed && !disabled && localStyles.pressed,
              disabled && localStyles.disabled,
            ]}
          >
            <Text style={[localStyles.label, selected && localStyles.labelSelected]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const localStyles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    gap: space.xs,
    minHeight: minTouch,
    padding: space.xs,
    borderRadius: radius.md,
    backgroundColor: colors.inactiveSurface,
  },
  segment: {
    flex: 1,
    minHeight: minTouch,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.sm,
  },
  selected: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.neutral,
    ...elevation.soft,
  },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.5 },
  label: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: '500',
    color: colors.muted,
    textAlign: 'center',
  },
  labelSelected: {
    fontFamily: font.bold,
    fontWeight: '700',
    color: colors.primary,
  },
});
