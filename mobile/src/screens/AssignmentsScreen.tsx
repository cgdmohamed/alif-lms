import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { api, formatDate } from '../api/client';
import type { MyAssignment, MyCourseAssignment } from '../api/types';
import { Badge, EmptyState, ErrorBanner } from '../components/ui';
import { DetailSkeleton } from '../components/ui/Skeleton';
import { styles } from '../theme';

export function AssignmentsScreen({
  onOpenAssignment,
}: {
  onOpenAssignment: (courseId: string, lessonId?: string) => void;
}) {
  const [items, setItems] = useState<MyCourseAssignment[]>([]);
  const [assigned, setAssigned] = useState<MyAssignment[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    try {
      const [courseItems, schoolAssignments] = await Promise.all([
        api<MyCourseAssignment[]>('/library/assignments/me'),
        api<MyAssignment[]>('/assignments/me'),
      ]);
      setItems(courseItems);
      setAssigned(schoolAssignments);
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

  const initial = loading && items.length === 0 && assigned.length === 0;
  const empty = !initial && items.length === 0 && assigned.length === 0 && !error;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      keyboardShouldPersistTaps="handled"
    >
      <ErrorBanner error={error} fallback="تعذر تحميل التكليفات" onRetry={() => void load()} />

      {initial ? <DetailSkeleton rows={3} /> : null}

      {empty ? (
        <EmptyState
          icon="assignment"
          title="لا توجد تكليفات"
          reason="لم تُسند إليك تكليفات بعد، أو أن الدورات المرتبطة بها غير متاحة."
          actionLabel="تحديث القائمة"
          onAction={() => void load(true)}
        />
      ) : null}

      {items.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>تكليفات الدورات</Text>
          {items.map((item) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={item.title}
              accessibilityHint="افتح التكليف لتسليمه"
              onPress={() => onOpenAssignment(item.courseId, item.id)}
              style={({ pressed }) => [styles.listItem, pressed && { opacity: 0.75 }]}
            >
              <Text style={styles.sectionTitle}>{item.title}</Text>
              <Text style={styles.tiny}>
                {item.courseTitle} · {item.moduleTitle}
                {item.maxPoints ? ` · ${item.maxPoints} نقطة` : ''}
              </Text>
              <Text style={styles.muted}>
                {item.dueAt ? `الموعد النهائي: ${formatDate(item.dueAt)}` : 'لا يوجد موعد نهائي'}
              </Text>
              {item.submissionStatus ? (
                <Badge
                  label={item.submissionStatus === 'GRADED' ? 'تم تقييم تسليمك' : 'تم استلام تسليمك'}
                  status={item.submissionStatus}
                />
              ) : null}
            </Pressable>
          ))}
        </View>
      ) : null}

      {assigned.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>تكليفات المدرسة</Text>
          {assigned.map((assignment) => {
            const overdue = Boolean(assignment.dueAt && new Date(assignment.dueAt) < new Date());
            return (
              <Pressable
                key={assignment.id}
                accessibilityRole="button"
                accessibilityLabel={assignment.course.title}
                accessibilityHint="افتح الدورة المرتبطة بالتكليف"
                onPress={() => onOpenAssignment(assignment.courseId)}
                style={({ pressed }) => [styles.listItem, pressed && { opacity: 0.75 }]}
              >
                <Text style={styles.sectionTitle}>{assignment.course.title}</Text>
                <Text style={styles.tiny}>
                  {assignment.target === 'CLASS'
                    ? `تكليف صفّي${assignment.classGroup ? ` · ${assignment.classGroup.name}` : ''}`
                    : 'تكليف مباشر'}
                </Text>
                <Text style={styles.muted}>
                  {assignment.dueAt
                    ? `الموعد النهائي: ${formatDate(assignment.dueAt)}`
                    : 'لا يوجد موعد نهائي'}
                </Text>
                {overdue ? <Badge status="EXPIRED" label="انتهى الموعد النهائي" icon /> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </ScrollView>
  );
}
