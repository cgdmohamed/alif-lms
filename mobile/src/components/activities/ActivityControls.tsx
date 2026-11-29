import { forwardRef, useState, type ComponentProps } from 'react';
import { StyleSheet, View, type TextInputInstance } from 'react-native';
import { Text, TextInput } from '../ui/Typography';
import { SelectableOption } from '../ui/SelectableOption';
import { AppButton } from '../ui/AppButton';
import { colors, fontSize, lineHeight, minTouch, radius, space } from '../../theme';

export const LabeledInput = forwardRef<TextInputInstance, ComponentProps<typeof TextInput> & { label: string }>(
  function LabeledInput({ label, style, onFocus, onBlur, ...props }, ref) {
    const [focused, setFocused] = useState(false);
    return <View style={[styles.inputShell, focused && styles.focused]}>
      <Text style={styles.label}>{label}</Text>
      <TextInput ref={ref} {...props} accessibilityLabel={props.accessibilityLabel ?? label}
        style={[styles.input, style]} onFocus={e => { setFocused(true); onFocus?.(e); }}
        onBlur={e => { setFocused(false); onBlur?.(e); }} />
    </View>;
});

export function MatchingControl({ left, right, pairs, onChange }: {
  left: string[]; right: string[]; pairs: Record<string, string>; onChange: (next: Record<string, string>) => void;
}) {
  return <View style={styles.group}>
    {left.map((item, index) => <View key={item + index} style={styles.section}>
      <Text style={styles.heading}>{index + 1}. {item}</Text>
      {right.map((choice, choiceIndex) => <SelectableOption key={choice + choiceIndex}
        label={choice} selected={pairs[item] === choice}
        disabled={Object.entries(pairs).some(([key, value]) => key !== item && value === choice)}
        hint={`اختر ما يقابل ${item}`} onPress={() => { const next = { ...pairs }; if (next[item] === choice) delete next[item]; else next[item] = choice; onChange(next); }} />)}
    </View>)}
  </View>;
}

/** Select items in the intended order, with explicit undo. No prefilled answer. */
export function OrderingControl({ items, ordered, onChange }: {
  items: string[]; ordered: string[]; onChange: (next: string[]) => void;
}) {
  const remaining = [...items];
  for (const item of ordered) {
    const index = remaining.indexOf(item);
    if (index !== -1) remaining.splice(index, 1);
  }
  return <View style={styles.group}>
    <Text style={styles.heading}>ترتيبك ({ordered.length} / {items.length})</Text>
    {ordered.map((item, index) => <View key={index} style={styles.orderRow}>
      <Text style={styles.number}>{index + 1}</Text>
      <Text style={styles.orderLabel}>{item}</Text>
      <AppButton variant="quiet" label="إزالة" accessibilityLabel={`إزالة ${item} من الترتيب`}
        onPress={() => onChange(ordered.filter((_, i) => i !== index))} />
    </View>)}
    {remaining.length > 0 ? <Text style={styles.label}>اختر العنصر التالي</Text> : null}
    {remaining.map((item, index) => <AppButton key={item + index} label={item} variant="secondary"
      onPress={() => onChange([...ordered, item])} />)}
    {ordered.length > 0 ? <AppButton variant="quiet" label="إعادة الترتيب" onPress={() => onChange([])} /> : null}
  </View>;
}

const styles = StyleSheet.create({
  group: { gap: space.sm },
  section: { gap: space.xs, paddingBottom: space.md },
  heading: { color: colors.deep, fontWeight: '700', fontSize: fontSize.body, textAlign: 'right' },
  label: { color: colors.muted, fontSize: fontSize.label, textAlign: 'right' },
  inputShell: { borderWidth: 1, borderColor: colors.neutral, backgroundColor: colors.surface,
    borderRadius: radius.md, padding: space.md, gap: space.xs },
  focused: { borderColor: colors.primary, backgroundColor: colors.surface },
  input: { minHeight: minTouch, fontSize: fontSize.body, lineHeight: lineHeight.body,
    textAlign: 'right', color: colors.deep, padding: 0 },
  orderRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm,
    padding: space.sm, backgroundColor: colors.soft, borderRadius: radius.sm },
  orderLabel: { flex: 1, color: colors.deep, fontSize: fontSize.body },
  number: { color: colors.primary, fontWeight: '700' },
});
