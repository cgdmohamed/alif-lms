import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Text } from '../components/ui/Typography';
import { AppButton } from '../components/ui/AppButton';
import { ProgressBar, ProgressRing } from '../components/ui/Progress';
import { AnimatedCounter, AchievementArtwork } from '../components/ui/LearningArtwork';
import { LabeledInput, MatchingControl, OrderingControl } from '../components/activities/ActivityControls';
import { colors, space, styles } from '../theme';
import { ActivityPlayer } from '../components/ActivityPlayer';
import { BottomSheet } from '../components/ui/BottomSheet';
import type { LiveActivityLaunchView } from '../api/types';

function createLiveActivityFixture(): LiveActivityLaunchView {
  return {
    sessionId: 'design-live-session',
    lessonId: 'design-live-lesson',
    launchId: 'design-live-launch',
    kind: 'SINGLE_CHOICE',
    mode: 'LIVE',
    participantMode: 'INDIVIDUAL',
    launchedAt: new Date().toISOString(),
    closedAt: null,
    title: 'تحقق من فهمك للفكرة الرئيسية',
    config: {
      kind: 'SINGLE_CHOICE',
      skillCodes: [],
      participantMode: 'INDIVIDUAL',
      timeLimitSeconds: 600,
      options: [
        'أعتمد على الدليل وأربط بين الأفكار قبل اتخاذ القرار',
        'أختار أول إجابة تخطر ببالي دون مراجعة الأدلة',
        'أتجاهل وجهات النظر المختلفة عن وجهة نظري',
        'أؤجل التفكير في السؤال إلى نهاية اللقاء',
      ],
    },
  };
}

/** Explicitly local fixtures only. No API, storage, auth or production route. */
export function DesignLab({ onClose }: { onClose: () => void }) {
  const [value, setValue] = useState(25);
  const [input, setInput] = useState('');
  const [pairs, setPairs] = useState<Record<string, string>>({});
  const [ordered, setOrdered] = useState<string[]>([]);
  const [activityOpen, setActivityOpen] = useState(true);
  const [liveActivityFixture] = useState(createLiveActivityFixture);
  return <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
    <AppButton label="إغلاق مختبر التصميم" onPress={onClose} />
    <Text style={styles.title}>Design Lab — بيانات تجريبية</Text>
    <AppButton label="معاينة النشاط المباشر" icon="quiz" onPress={() => setActivityOpen(true)} />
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
    <MatchingControl left={['أ', 'ب']} right={[(1).toLocaleString(), (2).toLocaleString()]} pairs={pairs} onChange={setPairs} />
    <OrderingControl items={['التخطيط', 'التنفيذ', 'التقييم']} ordered={ordered} onChange={setOrdered} />
    <View style={{ height: space.xl }} />
    <BottomSheet visible={activityOpen} title="النشاط المباشر" close={() => setActivityOpen(false)} fullWidth>
      <ActivityPlayer
        liveLaunch={liveActivityFixture}
        initialAnswer={{ kind: 'SINGLE_CHOICE', choiceIndex: 0 }}
      />
    </BottomSheet>
  </ScrollView>;
}
