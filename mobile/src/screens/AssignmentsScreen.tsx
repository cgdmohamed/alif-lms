import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { api } from '../api/client';
import type { MyAssignment, MyCourseAssignment, Submission } from '../api/types';
import { EmptyState, ErrorBanner } from '../components/ui';
import { useCrossfade } from '../components/ui/motion';
import { DetailSkeleton } from '../components/ui/Skeleton';
import {
  AssignmentCard,
  AssignmentFilterChips,
  LearningFeedbackSheet,
  courseAssignmentToItem,
  matchesFilter,
  schoolAssignmentToItem,
  sortAssignments,
  type AssignmentFilter,
  type AssignmentItem,
} from '../components/assignment';
import { space, styles as sharedStyles } from '../theme';
import { centeredContent, useResponsive } from '../hooks/useResponsive';
import { rtlViewProps } from '../webRtl';

type FeedbackState = { item: AssignmentItem; submission: Submission | null };

export function AssignmentsScreen({
  onOpenAssignment,
}: {
  onOpenAssignment: (courseId: string, lessonId?: string) => void;
}) {
  const r = useResponsive();
  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);
  const [filter, setFilter] = useState<AssignmentFilter>('all');
  const [submissions, setSubmissions] = useState<Record<string, Submission | null>>({});
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const timer = setInterval(() => {
      if (mounted.current) setNow(Date.now());
    }, 60_000);
    return () => {
      mounted.current = false;
      clearInterval(timer);
    };
  }, []);

  const loadGrades = useCallback(async (items: AssignmentItem[]) => {
    const graded = items.filter((item) => item.state === 'graded' && item.lessonId);
    await Promise.all(graded.map(async (item) => {
      try {
        const submission = await api<Submission | null>(
          `/library/lessons/${item.lessonId}/submissions/me`,
        );
        if (mounted.current) {
          setSubmissions((current) => ({ ...current, [item.key]: submission }));
        }
      } catch {
        // Score metadata is optional; omit it instead of inventing a grade.
        if (mounted.current) {
          setSubmissions((current) => ({ ...current, [item.key]: null }));
        }
      }
    }));
  }, []);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    try {
      const [courseItems, schoolItems] = await Promise.all([
        api<MyCourseAssignment[]>('/library/assignments/me'),
        api<MyAssignment[]>('/assignments/me'),
      ]);
      const timestamp = Date.now();
      const merged = [
        ...courseItems.map((item, index) => courseAssignmentToItem(item, index, timestamp)),
        ...schoolItems.map((item, index) =>
          schoolAssignmentToItem(item, courseItems.length + index, timestamp)),
      ];
      if (mounted.current) {
        setAssignments(merged);
        setNow(timestamp);
        setError(null);
      }
      void loadGrades(merged);
    } catch (err) {
      if (mounted.current) setError(err);
    } finally {
      if (mounted.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [loadGrades]);

  useEffect(() => {
    void load();
  }, [load]);

  const openAssignment = useCallback((item: AssignmentItem) => {
    setFeedback(null);
    onOpenAssignment(item.courseId, item.lessonId);
  }, [onOpenAssignment]);

  const handleCardPress = useCallback(async (item: AssignmentItem) => {
    // `actionable` owns the open-vs-review decision; closed cards stay inert.
    if (pendingKey || item.state === 'closed') return;
    if (item.actionable) {
      openAssignment(item);
      return;
    }

    setPendingKey(item.key);
    let submission = submissions[item.key];
    try {
      if (!submission && item.lessonId) {
        submission = await api<Submission | null>(
          `/library/lessons/${item.lessonId}/submissions/me`,
        );
        if (mounted.current) {
          setSubmissions((current) => ({ ...current, [item.key]: submission }));
        }
      }
      if (mounted.current) setFeedback({ item, submission: submission ?? null });
    } catch {
      if (mounted.current) setFeedback({ item, submission: null });
    } finally {
      if (mounted.current) setPendingKey(null);
    }
  }, [openAssignment, pendingKey, submissions]);

  const sorted = useMemo(() => sortAssignments(assignments), [assignments]);
  const visible = useMemo(() => sorted.filter((item) => matchesFilter(item, filter)), [sorted, filter]);
  const crossfade = useCrossfade(filter);
  const initial = loading && assignments.length === 0;
  const empty = !initial && !error && assignments.length === 0;
  const filteredEmpty = !initial && assignments.length > 0 && visible.length === 0;

  return (
    <ScrollView
      {...rtlViewProps}
      style={sharedStyles.screen}
      contentContainerStyle={[
        sharedStyles.container,
        localStyles.content,
        r.content,
        !r.compact && centeredContent(780),
      ]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      keyboardShouldPersistTaps="handled"
    >
      <ErrorBanner error={error} fallback="تعذر تحميل التكليفات" onRetry={() => void load()} />

      {initial ? <DetailSkeleton rows={3} /> : null}

      {!initial && assignments.length > 0 ? (
        <AssignmentFilterChips value={filter} onChange={setFilter} />
      ) : null}

      {empty ? (
        <EmptyState
          icon="assignment"
          title="لا توجد تكليفات"
          reason="لم تُسند إليك تكليفات بعد، أو أن الدورات المرتبطة بها غير متاحة."
          actionLabel="تحديث القائمة"
          onAction={() => void load(true)}
        />
      ) : null}

      {filteredEmpty ? (
        <EmptyState
          icon="assignment"
          title="لا توجد تكليفات في هذا التصنيف"
          reason="جرّب عرض كل التكليفات أو اختر تصنيفاً آخر."
          actionLabel="عرض الكل"
          onAction={() => setFilter('all')}
        />
      ) : null}

      <Animated.View style={[localStyles.list, { opacity: crossfade.opacity }]}>
        {visible.map((item) => (
          <AssignmentCard
            key={item.key}
            item={item}
            submission={submissions[item.key]}
            now={now}
            busy={pendingKey === item.key}
            onPress={() => void handleCardPress(item)}
          />
        ))}
      </Animated.View>

      <LearningFeedbackSheet
        visible={feedback !== null}
        item={feedback?.item ?? null}
        submission={feedback?.submission ?? null}
        onClose={() => setFeedback(null)}
        onOpenAssignment={() => {
          if (feedback) openAssignment(feedback.item);
        }}
      />
    </ScrollView>
  );
}

const localStyles = StyleSheet.create({
  content: { gap: space.md, paddingTop: space.sm },
  list: { gap: space.md },
});
