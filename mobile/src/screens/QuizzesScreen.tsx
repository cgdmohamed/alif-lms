import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { api } from '../api/client';
import type { MyQuiz } from '../api/types';
import { Badge, EmptyState, ErrorBanner } from '../components/ui';
import { DetailSkeleton } from '../components/ui/Skeleton';
import { styles } from '../theme';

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
        <Pressable
          key={quiz.id}
          accessibilityRole="button"
          accessibilityLabel={quiz.title}
          accessibilityHint="افتح الاختبار للإجابة عن أسئلته"
          onPress={() => onOpenQuiz(quiz.courseId, quiz.id)}
          style={({ pressed }) => [styles.listItem, pressed && { opacity: 0.75 }]}
        >
          <View style={styles.row}>
            <Badge
              label={quiz.activityKind ? 'نشاط تفاعلي' : `${quiz.questionCount} أسئلة`}
            />
            <Text style={styles.sectionTitle}>{quiz.title}</Text>
          </View>
          <Text style={styles.muted}>{quiz.courseTitle}</Text>
          <Text style={styles.tiny}>{quiz.moduleTitle}</Text>
          <Text style={styles.tiny}>اضغط لفتح الاختبار</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}
