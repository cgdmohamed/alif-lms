import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Text } from '../components/ui/Typography';
import { AppButton } from '../components/ui/AppButton';
import { ProgressBar, ProgressRing } from '../components/ui/Progress';
import { AnimatedCounter, AchievementArtwork } from '../components/ui/LearningArtwork';
import { LabeledInput, MatchingControl, OrderingControl } from '../components/activities/ActivityControls';
import { colors, space, styles } from '../theme';

/** Explicitly local fixtures only. No API, storage, auth or production route. */
export function DesignLab({ onClose }: { onClose: () => void }) {
  const [value, setValue] = useState(25);
  const [input, setInput] = useState('');
  const [pairs, setPairs] = useState<Record<string, string>>({});
  const [ordered, setOrdered] = useState<string[]>([]);
  return <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
    <AppButton label="إغلاق مختبر التصميم" onPress={onClose} />
    <Text style={styles.title}>Design Lab — بيانات تجريبية</Text>
    <View style={styles.card}>
      <ProgressRing value={value} />
      <ProgressBar value={value} />
      <AnimatedCounter value={value} style={styles.title} />
      <AppButton label="تغيير القيمة" onPress={() => setValue(v => (v + 25) % 125)} />
    </View>
    <View style={[styles.card, { backgroundColor: colors.deep, alignItems: 'center' }]}>
      <AchievementArtwork celebrate={value === 100} />
    </View>
    <LabeledInput label="حقل تجريبي" value={input} onChangeText={setInput} />
    <MatchingControl left={['أ', 'ب']} right={['١', '٢']} pairs={pairs} onChange={setPairs} />
    <OrderingControl items={['التخطيط', 'التنفيذ', 'التقييم']} ordered={ordered} onChange={setOrdered} />
    <View style={{ height: space.xl }} />
  </ScrollView>;
}
