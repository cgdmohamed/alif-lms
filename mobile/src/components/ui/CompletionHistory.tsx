import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { colors, radius, space, fontSize } from '../../theme';

type Day = { day: string; count: number };
export function CompletionHistory({ days }: { days: Day[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const data = days.slice(-14);
  const max = Math.max(1, ...data.map(d => d.count));
  const active = data.find(d => d.day === selected) ?? data[data.length - 1];
  return <View style={styles.panel}>
    <Text style={styles.title} accessibilityRole="header">سجل إنجاز المحاضرات</Text>
    <Text style={styles.detail}>آخر 14 يومًا مسجلًا فيه إنجاز (UTC)</Text>
    {!active ? <Text style={styles.detail}>لا توجد إنجازات مسجلة بعد</Text> : <>
      <Text style={styles.title}>{active.day} · {active.count} مكتمل</Text>
      <ScrollView horizontal>
        <View style={styles.chart}>{data.map(d => <Pressable key={d.day}
          accessibilityRole="button" accessibilityLabel={`${d.day}: ${d.count} محاضرات مكتملة`}
          accessibilityState={{ selected: d.day === active.day }}
          onPress={() => setSelected(d.day)} style={styles.column}>
          <View style={[styles.bar, { height: Math.max(4, 90 * d.count / max), backgroundColor: d.day === active.day ? colors.primary : colors.lavender }]} />
          <Text style={styles.detail}>{d.day.slice(5)}</Text>
        </Pressable>)}</View>
      </ScrollView>
    </>}
  </View>;
}
const styles = StyleSheet.create({
  panel: { backgroundColor: colors.surface, padding: space.lg, gap: space.sm, borderRadius: radius.lg },
  title: { color: colors.deep, fontWeight: '700', fontSize: fontSize.bodyLarge, textAlign: 'right' },
  detail: { color: colors.muted, fontSize: fontSize.tiny, textAlign: 'right' },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, paddingVertical: space.sm },
  column: { minWidth: 48, minHeight: 110, alignItems: 'center', justifyContent: 'flex-end', gap: space.xs },
  bar: { width: 24, borderRadius: radius.xs },
});
