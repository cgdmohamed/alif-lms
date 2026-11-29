import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/ui/Typography';
import { api } from '../api/client';
import type { MyQuiz } from '../api/types';
import { Icon } from '../components/Icon';
import { Badge, EmptyState, ErrorBanner, LearningListCard } from '../components/ui';
import { DetailSkeleton } from '../components/ui/Skeleton';
import { colors, radius, space, styles } from '../theme';

export function QuizzesScreen({
  onOpenQuiz,
}: {
  onOpenQuiz: (courseId: string, lessonId: string) => void;
}) {
  const [quizzes, setQuizzes] = useState<MyQuiz[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    try {
      setQuizzes(await api<MyQuiz[]>('/library/quizzes/me'));
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const initial = loading && quizzes.length === 0;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      keyboardShouldPersistTaps="handled"
    >
      <View style={localStyles.intro}>
        <View style={localStyles.introIcon}>
          <Icon name="quiz" size={24} color={colors.primary} />
        </View>
        <View style={localStyles.introCopy}>
          <Text style={styles.sectionTitle} accessibilityRole="header">
            اختباراتي
          </Text>
          {!initial && !error ? (
            <Text style={styles.tiny}>عدد الاختبارات: {quizzes.length}</Text>
          ) : null}
        </View>
      </View>

      <ErrorBanner error={error} fallback="تعذر تحميل الاختبارات" onRetry={() => void load()} />

      {initial ? <DetailSkeleton rows={2} /> : null}

      {!initial && quizzes.length === 0 && !error ? (
        <EmptyState
          icon="quiz"
          title="لا توجد اختبارات"
          reason="لا توجد اختبارات مُسندة لك حالياً، أو أن الدورات المرتبطة بها غير متاحة."
          actionLabel="تحديث القائمة"
          onAction={() => void load(true)}
        />
      ) : null}

      {quizzes.map((quiz) => (
        <LearningListCard
          key={quiz.id}
          icon="quiz"
          title={quiz.title}
          lines={[quiz.courseTitle, quiz.moduleTitle]}
          badges={
            <Badge label={quiz.activityKind ? 'نشاط تفاعلي' : `${quiz.questionCount} أسئلة`} />
          }
          actionLabel={quiz.activityKind ? 'افتح النشاط' : 'افتح الاختبار'}
          accessibilityHint={
            quiz.activityKind
              ? 'افتح النشاط التفاعلي للإجابة عن أسئلته'
              : 'افتح الاختبار للإجابة عن أسئلته'
          }
          onPress={() => onOpenQuiz(quiz.courseId, quiz.id)}
        />
      ))}
    </ScrollView>
  );
}

const localStyles = StyleSheet.create({
  intro: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  introIcon: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: colors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  introCopy: { flex: 1, gap: space.xs },
});
