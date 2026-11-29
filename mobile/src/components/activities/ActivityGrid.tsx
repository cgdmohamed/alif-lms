import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../ui/Typography';
import { colors, radius, space } from '../../theme';

/** Public grid only. Coordinates and answer keys are not inferred or exposed. */
export function ActivityGrid({ grid, crossword = false }: { grid: string[][]; crossword?: boolean }) {
  return <ScrollView horizontal showsHorizontalScrollIndicator>
    <View style={styles.grid} accessible accessibilityLabel={crossword ? 'شبكة الكلمات المتقاطعة' : 'شبكة البحث عن الكلمات'}>
      {grid.map((row, r) => <View key={r} style={styles.row}>
        {row.map((cell, c) => <View key={c} style={[styles.cell, !cell && crossword && styles.block]}>
          <Text style={styles.letter}>{crossword ? '' : cell}</Text>
        </View>)}
      </View>)}
    </View>
  </ScrollView>;
}
const styles = StyleSheet.create({
  grid: { padding: space.sm, gap: 3, backgroundColor: colors.soft, borderRadius: radius.md },
  row: { flexDirection: 'row', gap: 3 },
  cell: { minWidth: 32, minHeight: 32, padding: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.neutral, borderRadius: 4 },
  block: { backgroundColor: colors.deep },
  letter: { color: colors.deep, fontWeight: '700', textAlign: 'center' },
});
