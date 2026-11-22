import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { api } from '../api/client';
import type { MyQuiz } from '../api/types';
import { styles } from '../theme';

export function QuizzesScreen({
  onOpenQuiz,
}: {
  onOpenQuiz: (courseId: string, lessonId: string) => void;
}) {
  const [quizzes, setQuizzes] = useState<MyQuiz[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setQuizzes(await api<MyQuiz[]>('/library/quizzes/me'));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الاختبارات');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
    >
      {error ? (
        <View style={styles.bannerError}>
          <Text style={styles.bannerErrorText}>{error}</Text>
        </View>
      ) : null}

      {!loading && quizzes.length === 0 && !error ? (
        <View style={styles.card}>
          <Text style={styles.text}>لا توجد اختبارات متاحة لك حالياً.</Text>
        </View>
      ) : null}

      {quizzes.map((quiz) => (
        <TouchableOpacity
          key={quiz.id}
          style={styles.listItem}
          onPress={() => onOpenQuiz(quiz.courseId, quiz.id)}
        >
          <View style={styles.row}>
            <Text style={styles.badge}>{quiz.questionCount} أسئلة</Text>
            <Text style={styles.sectionTitle}>{quiz.title}</Text>
          </View>
          <Text style={styles.muted}>{quiz.courseTitle}</Text>
          <Text style={styles.tiny}>{quiz.moduleTitle}</Text>
          <Text style={styles.tiny}>اضغط لفتح الاختبار</Text>
        </TouchableOpacity>
      ))}

      <View style={{ height: 24 }} />
    </ScrollView>
  );
}
