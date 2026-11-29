import { useMemo, useRef, useState, type ElementRef } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View, type ViewProps } from 'react-native';
import { Text } from './Typography';
import { SegmentedControl } from './SegmentedControl';
import { colors, radius, space, fontSize } from '../../theme';

type Day = { day: string; count: number };
const DAY_MS = 86_400_000;
const COLUMN_WIDTH = 52;
const webDirection = Platform.OS === 'web' ? ({ dir: 'ltr' } as unknown as ViewProps) : {};
const RANGES = [
  { value: '14', label: '١٤ يومًا' },
  { value: '30', label: '٣٠ يومًا' },
  { value: '90', label: '٩٠ يومًا' },
] as const;

export function CompletionHistory({ days, asOf }: { days: Day[]; asOf?: string }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [range, setRange] = useState<(typeof RANGES)[number]['value']>('14');
  const chart = useRef<ElementRef<typeof ScrollView>>(null);
  const viewportWidth = useRef(0);
  const data = useMemo(() => {
    const end = Date.parse(`${asOf ?? new Date().toISOString().slice(0, 10)}T00:00:00Z`);
    if (!Number.isFinite(end)) return [];
    const counts = new Map(days.map(day => [day.day, day.count]));
    return Array.from({ length: Number(range) }, (_, i) => {
      const day = new Date(end - (Number(range) - 1 - i) * DAY_MS).toISOString().slice(0, 10);
      return { day, count: counts.get(day) ?? 0 };
    });
  }, [asOf, days, range]);
  const max = Math.max(1, ...data.map(d => d.count));
  const active = data.find(d => d.day === selected) ?? data[data.length - 1];
  const total = data.reduce((sum, day) => sum + day.count, 0);
  const scrollToSelection = () => {
    const index = data.findIndex(day => day.day === active?.day);
    if (index < 0 || !viewportWidth.current) return;
    chart.current?.scrollTo({ x: Math.max(0, (index + 0.5) * COLUMN_WIDTH - viewportWidth.current / 2), animated: false });
  };
  return <View style={styles.panel}>
    <Text style={styles.title} accessibilityRole="header">سجل إكمال عناصر الدورة</Text>
    <SegmentedControl options={[...RANGES]} value={range} onChange={value => {
      setRange(value);
      setSelected(null);
    }} accessibilityLabel="الفترة الزمنية لسجل الإكمال" />
    {active ? <>
      <Text style={styles.detail}>{data[0].day} — {data[data.length - 1].day} (UTC)</Text>
      <Text style={styles.detail}>{total ? `إجمالي الإكمال في الفترة: ${total}` : 'لم يُسجل إكمال في هذه الفترة.'}</Text>
      <Text style={styles.title} accessibilityLiveRegion="polite">{active.day} · {active.count} مكتمل</Text>
      <View {...webDirection} style={styles.axis}>
        <ScrollView ref={chart} horizontal showsHorizontalScrollIndicator
          onLayout={event => {
            viewportWidth.current = event.nativeEvent.layout.width;
            scrollToSelection();
          }}
          onContentSizeChange={scrollToSelection}>
          <View style={styles.chart}>{data.map(d => <Pressable key={d.day}
          accessibilityRole="button" accessibilityLabel={`${d.day}، عدد العناصر المكتملة: ${d.count}`}
          accessibilityState={{ selected: d.day === active.day }}
          onPress={() => setSelected(d.day)}
          style={[styles.column, d.day === active.day && styles.activeColumn]}>
          <View style={[styles.bar, { height: 88 * d.count / max,
            backgroundColor: d.day === active.day ? colors.primary : colors.lavender }]} />
          <Text style={styles.detail}>{d.day.slice(5)}</Text>
          </Pressable>)}</View>
        </ScrollView>
      </View>
    </> : <Text style={styles.detail}>سجل الإكمال غير متاح</Text>}
  </View>;
}
const styles = StyleSheet.create({
  panel: { backgroundColor: colors.surface, padding: space.lg, gap: space.sm, borderRadius: radius.lg },
  title: { color: colors.deep, fontWeight: '700', fontSize: fontSize.bodyLarge, textAlign: 'right' },
  detail: { color: colors.muted, fontSize: fontSize.tiny, textAlign: 'right' },
  axis: { direction: 'ltr' },
  chart: { direction: 'ltr', flexDirection: 'row', alignItems: 'flex-end', gap: space.xs, paddingVertical: space.sm },
  column: { width: COLUMN_WIDTH - space.xs, minHeight: 118, alignItems: 'center', justifyContent: 'flex-end', padding: space.xs, gap: space.xs, borderRadius: radius.sm },
  activeColumn: { backgroundColor: colors.soft },
  bar: { width: 24, borderRadius: radius.xs },
});
