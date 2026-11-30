import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Text } from './Typography';
import { colors, font, fontSize, lineHeight, minTouch, radius, space } from '../../theme';
import { rtlViewProps } from '../../webRtl';

export type FilterChipOption<T extends string> = {
  value: T;
  label: string;
  accessibilityLabel?: string;
};

/**
 * Independent pill filters for any short list of exclusive options.
 * Chips size to their content, scroll horizontally, and keep RTL order.
 */
export function FilterChips<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  style,
  disabled = false,
}: {
  options: ReadonlyArray<FilterChipOption<T>>;
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
}) {
  return (
    <View
      {...rtlViewProps}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={[localStyles.container, style]}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={localStyles.content}
      >
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="tab"
              accessibilityLabel={option.accessibilityLabel ?? option.label}
              accessibilityState={{ selected, disabled }}
              aria-selected={selected}
              disabled={disabled}
              onPress={() => onChange(option.value)}
              style={({ pressed }) => [
                localStyles.chip,
                selected ? localStyles.selected : localStyles.unselected,
                pressed && !disabled && localStyles.pressed,
                disabled && localStyles.disabled,
              ]}
            >
              <Text style={[localStyles.label, selected && localStyles.labelSelected]} numberOfLines={1}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const localStyles = StyleSheet.create({
  container: { width: '100%' },
  content: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs },
  chip: {
    minHeight: minTouch,
    paddingHorizontal: space.md + 2,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  selected: { backgroundColor: colors.deep, borderColor: colors.deep },
  unselected: { backgroundColor: colors.surface, borderColor: colors.border },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.5 },
  label: {
    fontFamily: font.medium,
    fontWeight: '500',
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.muted,
    textAlign: 'center',
    flexShrink: 0,
  },
  labelSelected: {
    fontFamily: font.bold,
    fontWeight: '700',
    color: colors.surface,
  },
});
