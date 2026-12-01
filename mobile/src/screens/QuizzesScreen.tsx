import { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { api } from '../api/client';
import type { MyQuiz } from '../api/types';
import {
  Badge,
  EmptyState,
  ErrorBanner,
  FilterChips,
  LearningListCard,
  type FilterChipOption,
} from '../components/ui';
import { useCrossfade } from '../components/ui/motion';
import { DetailSkeleton } from '../components/ui/Skeleton';
import { space, styles } from '../theme';
import { centeredContent, useResponsive } from '../hooks/useResponsive';
import { rtlViewProps } from '../webRtl';

type QuizFilter = 'all' | 'notStarted' | 'inProgress' | 'graded';

const FILTER_OPTIONS: ReadonlyArray<FilterChipOption<QuizFilter>> = [
  { value: 'all', label: 'الكل' },
  { value: 'notStarted', label: 'لم تبدأ' },
  { value: 'inProgress', label: 'قيد التنفيذ' },
  { value: 'graded', label: 'تم التقييم' },
];

/** Status buckets come only from the latestResult already returned by the API. */
function quizBucket(quiz: MyQuiz): Exclude<QuizFilter, 'all'> {
  const status = quiz.latestResult?.resultStatus;
  if (status == null) return 'notStarted';
  if (status === 'GRADED') return 'graded';
  return 'inProgress';
}

/** Registry-backed status; missing results are shown as not started, never invented. */
function quizStatus(quiz: MyQuiz): { status: string; label?: string; accessibilityLabel?: string } {
  const status = quiz.latestResult?.resultStatus;
  if (status == null) {
    return { status: 'AVAILABLE', label: 'لم تبدأ بعد', accessibilityLabel: 'لم تبدأ بعد' };
  }
  return { status };
}

function resultLine(quiz: MyQuiz): string {
  const status = quiz.latestResult?.resultStatus;
  if (status == null) return 'لم تبدأ بعد';
  if (status === 'GRADED' && quiz.latestResult?.scorePercent != null) {
    return `نتيجة آخر محاولة: ${quiz.latestResult.scorePercent}%`;
  }
  if (status === 'PENDING') return 'آخر محاولة بانتظار التصحيح';
  if (status === 'POLL') return 'تم تسجيل مشاركتك';
  if (status === 'UNANSWERED') return 'هناك أسئلة لم تُجب';
  if (status === 'INVALID') return 'النتيجة غير صالحة';
  return '';
}

export function QuizzesScreen({
  onOpenQuiz,
}: {
  onOpenQuiz: (courseId: string, lessonId: string) => void;
}) {
  const r = useResponsive();
  const [quizzes, setQuizzes] = useState<MyQuiz[]>([]);
  const [filter, setFilter] = useState<QuizFilter>('all');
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

  const initial = loading && quizzes.length === 0 && !error;
  const showFilters = quizzes.some((quiz) => quiz.latestResult != null);
  const visible = useMemo(
    () => (filter === 'all' ? quizzes : quizzes.filter((quiz) => quizBucket(quiz) === filter)),
    [quizzes, filter],
  );
  const crossfade = useCrossfade(filter);

  return (
    <ScrollView
      {...rtlViewProps}
      style={styles.screen}
      contentContainerStyle={[
        styles.container,
        localStyles.content,
        r.content,
        !r.compact && centeredContent(780),
      ]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      keyboardShouldPersistTaps="handled"
    >
      <ErrorBanner error={error} fallback="تعذر تحميل الاختبارات" onRetry={() => void load()} />

      {initial ? <DetailSkeleton rows={2} /> : null}

      {showFilters ? (
        <FilterChips
          options={FILTER_OPTIONS}
          value={filter}
          onChange={setFilter}
          accessibilityLabel="تصفية الاختبارات"
        />
      ) : null}

      {!initial && quizzes.length === 0 && !error ? (
        <EmptyState
          icon="quiz"
          title="لا توجد اختبارات"
          reason="لا توجد اختبارات مُسندة لك حالياً، أو أن الدورات المرتبطة بها غير متاحة."
          actionLabel="تحديث القائمة"
          onAction={() => void load(true)}
        />
      ) : null}

      {!initial && quizzes.length > 0 && visible.length === 0 && !error ? (
        <EmptyState
          icon="quiz"
          title="لا توجد اختبارات في هذا التصنيف"
          reason="جرّب عرض كل الاختبارات أو اختر تصنيفاً آخر."
          actionLabel="عرض الكل"
          onAction={() => setFilter('all')}
        />
      ) : null}

      <Animated.View style={[localStyles.list, { opacity: crossfade.opacity }]}>
        {visible.map((quiz) => (
          <LearningListCard
            key={quiz.id}
            icon={quiz.activityKind ? 'list' : 'quiz'}
            title={quiz.title}
            lines={[quiz.courseTitle, quiz.moduleTitle, resultLine(quiz)]}
            badges={
              <>
                <Badge label={quiz.activityKind ? 'نشاط تفاعلي' : `${quiz.questionCount} أسئلة`} />
                <Badge {...quizStatus(quiz)} icon />
              </>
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
      </Animated.View>
    </ScrollView>
  );
}

const localStyles = StyleSheet.create({
  content: { gap: space.md, paddingTop: space.sm },
  list: { gap: space.md },
});
