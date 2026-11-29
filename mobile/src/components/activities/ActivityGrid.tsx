import { useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View, type TextInputInstance, type ViewProps } from 'react-native';
import {
  gridEntry, gridKey, gridSelectionCells, gridSelectionKey,
  type ActivityConfig, type GridPosition, type GridSelection,
} from '@alif/activities';
import { Text, TextInput } from '../ui/Typography';
import { colors, radius, space } from '../../theme';
import { SelectableOption } from '../ui/SelectableOption';
import { LabeledInput } from './ActivityControls';

const webDirection = Platform.OS === 'web' ? ({ dir: 'ltr' } as unknown as ViewProps) : {};

function Grid({ grid, renderCell }: {
  grid: string[][];
  renderCell: (cell: string, position: GridPosition) => ReactNode;
}) {
  return <View {...webDirection} style={styles.scroller}>
    <ScrollView horizontal keyboardShouldPersistTaps="handled">
      <View style={styles.grid}>
      {grid.map((row, r) => (
        <View key={r} style={styles.row}>
          {row.map((cell, col) => (
            <View key={col} style={styles.slot}>{renderCell(cell, { row: r, col })}</View>
          ))}
        </View>
      ))}
      </View>
    </ScrollView>
  </View>;
}

const directionLabels = {
  ACROSS: 'أفقي', DOWN: 'رأسي', DIAGONAL_DOWN: 'قطري للأسفل', DIAGONAL_UP: 'قطري للأعلى',
};

export function CrosswordGrid({ config, entries, onChange }: {
  config: Extract<ActivityConfig, { kind: 'CROSSWORD' }>;
  entries: Record<string, string>;
  onChange: (entries: Record<string, string>) => void;
}) {
  const [active, setActive] = useState(config.clues[0]?.id);
  const inputs = useRef<Record<string, TextInputInstance | null>>({});
  const clues = config.clues.map((clue, index) => ({
    ...clue, index,
    cells: clue.start && clue.direction ? gridEntry(clue.start, clue.direction, clue.length).map(gridKey) : [],
    label: clue.clue || `كلمة من ${clue.length} أحرف`,
  }));
  const positioned = clues.filter(clue => clue.cells.length);
  const values = new Map<string, string>();
  positioned.forEach(clue => clue.cells.forEach((key, index) => {
    const value = Array.from(entries[clue.id] ?? '')[index];
    if (value?.trim()) values.set(key, value);
  }));
  const selected = clues.find(clue => clue.id === active);
  const starts = new Map<string, number>();
  positioned.forEach(clue => {
    if (!starts.has(clue.cells[0])) starts.set(clue.cells[0], clue.index + 1);
  });

  const update = (key: string, value: string, clueId: string) => {
    const path = clues.find(clue => clue.id === clueId)?.cells ?? [];
    const offset = path.indexOf(key);
    if (offset < 0) return;
    const letters = Array.from(value.trim());
    if (letters.length) {
      letters.slice(0, path.length - offset).forEach((letter, index) => values.set(path[offset + index], letter));
      inputs.current[path[offset + letters.length]]?.focus();
    } else {
      values.delete(key);
    }
    const next = { ...entries };
    positioned.forEach(clue => {
      next[clue.id] = clue.cells.map(cell => values.get(cell) ?? ' ').join('').trimEnd();
    });
    onChange(next);
  };

  return <>
    {positioned.length > 0 ? <>
      <Text style={styles.help}>اختر تلميحًا ثم اكتب الأحرف داخل الشبكة.</Text>
      <Grid grid={config.grid} renderCell={(_, position) => {
        const key = gridKey(position);
        const clue = selected?.cells.includes(key) ? selected : positioned.find(item => item.cells.includes(key));
        if (!clue) return <View style={[styles.cell, styles.block]} />;
        return <View style={[styles.cell, selected?.cells.includes(key) && styles.highlight]}>
          {starts.has(key) ? <Text accessible={false} style={styles.number}>{starts.get(key)}</Text> : null}
          <TextInput
            ref={input => { inputs.current[key] = input; }}
            accessibilityLabel={`صف ${position.row + 1}، عمود ${position.col + 1}، ${clue.label}`}
            value={values.get(key) ?? ''}
            style={styles.letterInput}
            autoCorrect={false}
            autoCapitalize="none"
            selectTextOnFocus
            onFocus={() => setActive(clue.id)}
            onChangeText={value => update(key, value, clue.id)}
          />
        </View>;
      }} />
    </> : null}
    {clues.map(clue => clue.cells.length ? <SelectableOption
      key={clue.id}
      label={`${clue.index + 1}. ${clue.label} · ${directionLabels[clue.direction!]}`}
      selected={active === clue.id}
      onPress={() => setActive(clue.id)}
    /> : <LabeledInput key={clue.id} label={clue.label}
      value={entries[clue.id] ?? ''} onChangeText={value => onChange({ ...entries, [clue.id]: value })}
    />)}
  </>;
}

export function WordSearchGrid({ config, paths, onChange }: {
  config: Extract<ActivityConfig, { kind: 'WORD_SEARCH' }>;
  paths: GridSelection[];
  onChange: (paths: GridSelection[]) => void;
}) {
  const [start, setStart] = useState<GridPosition | null>(null);
  const [message, setMessage] = useState('');
  const selected = new Set(paths.flatMap(path => (gridSelectionCells(config.grid, path) ?? []).map(gridKey)));

  function select(end: GridPosition) {
    setMessage('');
    if (!start) { setStart(end); return; }
    const path = { start, end };
    setStart(null);
    if (!gridSelectionCells(config.grid, path)) {
      setMessage('اختر حرفين على خط مستقيم داخل الشبكة.');
      return;
    }
    const key = gridSelectionKey(path);
    if (paths.some(item => gridSelectionKey(item) === key)) {
      setMessage('تم تحديد هذا المسار بالفعل.');
      return;
    }
    if (paths.length >= config.targets.length) {
      setMessage('احذف تحديدًا قبل إضافة مسار جديد.');
      return;
    }
    onChange([...paths, path]);
  }

  return <>
    <Text style={styles.help}>اختر الحرف الأول ثم الأخير. اضغط الحرف مرتين لاختيار حرف واحد.</Text>
    <Grid grid={config.grid} renderCell={(cell, position) => {
      const pending = start && gridKey(start) === gridKey(position);
      const marked = selected.has(gridKey(position));
      return cell ? <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${cell}، صف ${position.row + 1}، عمود ${position.col + 1}`}
        accessibilityState={{ selected: Boolean(pending || marked) }}
        onPress={() => select(position)}
        style={[styles.cell, (pending || marked) && styles.highlight]}
      ><Text style={styles.letter}>{cell}</Text></Pressable> : <View style={[styles.cell, styles.block]} />;
    }} />
    {start ? <Pressable accessibilityRole="button" onPress={() => setStart(null)} style={styles.actionTarget}>
      <Text style={styles.action}>إلغاء بداية التحديد</Text>
    </Pressable> : null}
    {message ? <Text accessibilityLiveRegion="polite" style={styles.help}>{message}</Text> : null}
    <Text accessibilityRole="header" style={styles.help}>الكلمات المطلوبة</Text>
    <Text style={styles.help}>{config.targets.map(target => target.label).join('، ')}</Text>
    {paths.map((path, index) => {
      const word = gridSelectionCells(config.grid, path)?.map(({ row, col }) => config.grid[row][col]).join('') ?? '';
      return <Pressable key={gridSelectionKey(path)} accessibilityRole="button"
        accessibilityLabel={`إزالة المسار ${index + 1}: ${word}`}
        onPress={() => onChange(paths.filter((_, i) => i !== index))}
        style={styles.actionTarget}
      ><Text style={styles.action}>{`إزالة التحديد ${index + 1} · ${word}`}</Text></Pressable>;
    })}
  </>;
}

const styles = StyleSheet.create({
  scroller: { direction: 'ltr' },
  grid: { direction: 'ltr', padding: space.sm, gap: 3, backgroundColor: colors.soft, borderRadius: radius.md },
  row: { flexDirection: 'row', gap: 3 },
  slot: { width: 48, height: 48 },
  cell: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.neutral, borderRadius: 4 },
  highlight: { backgroundColor: colors.selected, borderColor: colors.primary },
  block: { backgroundColor: colors.deep },
  letter: { color: colors.deep, fontWeight: '700', textAlign: 'center' },
  letterInput: { width: '100%', height: '100%', color: colors.deep, fontWeight: '700', fontSize: 20, textAlign: 'center', padding: 0 },
  number: { position: 'absolute', top: 1, left: 3, color: colors.deep, fontSize: 10 },
  help: { color: colors.muted, textAlign: 'right' },
  actionTarget: { minHeight: 48, justifyContent: 'center' },
  action: { color: colors.primary, textAlign: 'right' },
});
