import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { dateKey, dayLabel, MONTHS, monthDays, WEEKDAYS } from '../../api/schedule';
import { rtlViewProps } from '../../webRtl';
import { Text } from '../ui/Typography';
import { IconButton } from '../ui';
import { colors, font, fontSize, lineHeight, minTouch, radius, space } from '../../theme';

/** Full-month picker: weekday headers, session-count dots, and one selected day. */
export function MonthCalendar({
  anchor,
  selectedDay,
  counts,
  onSelectDay,
  onPreviousMonth,
  onNextMonth,
  onToday,
}: {
  anchor: Date;
  selectedDay: string;
  counts: Map<string, number>;
  onSelectDay: (key: string) => void;
  onPreviousMonth: () => void;
  onNextMonth: () => void;
  onToday: () => void;
}) {
  const days = useMemo(() => monthDays(anchor), [anchor]);
  const weeks = Array.from({ length: days.length / 7 }, (_, index) => days.slice(index * 7, index * 7 + 7));
  // Resolved once per mount; the clock that refreshes the lists is owned by the screen.
  const todayKey = useMemo(() => dateKey(new Date()), []);
  const todaySelected = selectedDay === todayKey;

  return (
    <View style={localStyles.card}>
      <View {...rtlViewProps} style={localStyles.header}>
        <IconButton icon="back" label="الشهر السابق" onPress={onPreviousMonth} style={localStyles.nav} />
        <View style={localStyles.titleWrap}>
          <Text style={localStyles.title} accessibilityRole="header">
            {MONTHS[anchor.getMonth()]} {anchor.getFullYear()}
          </Text>
          <Text style={localStyles.hint}>اختر يوم اللقاء</Text>
        </View>
        <View {...rtlViewProps} style={localStyles.headerActions}>
          {todaySelected ? (
            <Text style={localStyles.todayHint}>اليوم محدد</Text>
          ) : (
            <IconButton icon="refresh" label="العودة إلى اليوم" onPress={onToday} style={localStyles.nav} />
          )}
          <IconButton icon="forward" label="الشهر التالي" onPress={onNextMonth} style={localStyles.nav} />
        </View>
      </View>

      <ScrollView {...rtlViewProps} horizontal contentContainerStyle={localStyles.calendar}>
      <View style={localStyles.days}>
      <View
        {...rtlViewProps}
        style={localStyles.weekdays}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
      >
        {WEEKDAYS.map((weekday) => (
          <Text key={weekday} style={[localStyles.column, localStyles.weekday]}>{weekday}</Text>
        ))}
      </View>

      {weeks.map((week, index) => (
        <View {...rtlViewProps} key={index} style={localStyles.week}>
          {week.map((day) => {
            const key = dateKey(day);
            const count = counts.get(key) ?? 0;
            const booked = count > 0;
            const selected = key === selectedDay;
            const today = key === todayKey;
            const outside = day.getMonth() !== anchor.getMonth();
            const parts = [dayLabel(key)];
            if (today) parts.push('اليوم');
            if (selected) parts.push('محدد');
            if (booked) parts.push(`${count} لقاء${count === 1 ? '' : 'ات'}`);
            if (outside) parts.push('من شهر آخر');
            return (
              <Pressable
                key={key}
                accessibilityRole="tab"
                accessibilityLabel={parts.join('، ')}
                accessibilityHint="اختر هذا اليوم لعرض لقاءاته"
                accessibilityState={{ selected }}
                aria-selected={selected}
                onPress={() => onSelectDay(key)}
                style={({ pressed }) => [
                  localStyles.column,
                  localStyles.cell,
                  outside && localStyles.outside,
                  booked && !selected && localStyles.booked,
                  today && !selected && localStyles.today,
                  selected && localStyles.selected,
                  pressed && localStyles.pressed,
                ]}
              >
                <Text style={[
                  localStyles.day,
                  outside && localStyles.dayOutside,
                  booked && !selected && localStyles.dayBooked,
                  today && !selected && localStyles.dayToday,
                  selected && localStyles.daySelected,
                ]}>{day.getDate()}</Text>
                {booked ? <View style={[localStyles.dot, selected && localStyles.dotSelected]} /> : null}
              </Pressable>
            );
          })}
        </View>
      ))}
      </View>
      </ScrollView>
    </View>
  );
}

const localStyles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.neutral,
    padding: space.md,
    gap: space.sm,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  titleWrap: { flex: 1, flexBasis: 140, alignItems: 'center', gap: space.xs },
  title: {
    fontFamily: font.bold,
    fontSize: fontSize.card,
    lineHeight: lineHeight.card,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'center',
  },
  hint: { fontFamily: font.regular, fontSize: fontSize.tiny, lineHeight: lineHeight.tiny, color: colors.muted },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  todayHint: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.primary,
    textAlign: 'center',
    paddingHorizontal: space.xs,
  },
  nav: { backgroundColor: colors.soft, borderColor: colors.soft },
  calendar: { flexGrow: 1 },
  days: { flexGrow: 1, minWidth: minTouch * 7, gap: space.sm },
  weekdays: { flexDirection: 'row', marginTop: space.xs },
  column: { width: `${100 / 7}%` },
  weekday: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'center',
  },
  week: { flexDirection: 'row' },
  cell: {
    minHeight: minTouch,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: radius.sm,
  },
  outside: { opacity: 0.45 },
  booked: { backgroundColor: colors.selected },
  today: { borderWidth: 1, borderColor: colors.primary },
  selected: { backgroundColor: colors.primary },
  pressed: { opacity: 0.7 },
  day: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.deep,
    textAlign: 'center',
  },
  dayOutside: { color: colors.muted },
  dayBooked: { color: colors.primary, fontWeight: '700' },
  dayToday: { color: colors.primary, fontWeight: '700' },
  daySelected: { color: colors.surface, fontWeight: '700' },
  dot: { width: 4, height: 4, borderRadius: radius.pill, backgroundColor: colors.primary },
  dotSelected: { backgroundColor: colors.surface },
});
