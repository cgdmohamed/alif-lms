import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/ui/Typography';
import { api, formatDate } from '../api/client';
import type { MyAssignment, MyCourseAssignment } from '../api/types';
import { Icon } from '../components/Icon';
import { Badge, EmptyState, ErrorBanner, LearningListCard } from '../components/ui';
import { DetailSkeleton } from '../components/ui/Skeleton';
import { colors, fontSize, font, radius, space, styles } from '../theme';

function dueLabel(dueAt?: string | null): string {
  return dueAt ? `الموعد النهائي: ${formatDate(dueAt)}` : 'لا يوجد موعد نهائي';
}

function overdue(dueAt?: string | null): boolean {
  return Boolean(dueAt && new Date(dueAt) < new Date());
}

function submissionLabel(status: MyCourseAssignment['submissionStatus']): string {
  if (status === 'GRADED') return 'تم تقييم تسليمك';
  if (status === 'RETURNED') return 'أُعيد للمراجعة';
  return 'تم استلام تسليمك';
}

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
      <View style={localStyles.intro}>
        <View style={localStyles.introIcon}>
          <Icon name="assignment" size={24} color={colors.primary} />
        </View>
        <View style={localStyles.introCopy}>
          <Text style={styles.sectionTitle} accessibilityRole="header">
            تكليفاتي
          </Text>
          {!initial && !error ? (
            <Text style={styles.tiny}>عدد التكليفات: {items.length + assigned.length}</Text>
          ) : null}
        </View>
      </View>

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
        <View style={localStyles.section}>
          <Text style={localStyles.sectionTitle} accessibilityRole="header">
            تكليفات الدورات
          </Text>
          {items.map((item) => (
            <LearningListCard
              key={item.id}
              icon="assignment"
              title={item.title}
              lines={[`${item.courseTitle} · ${item.moduleTitle}`, dueLabel(item.dueAt)]}
              badges={
                <>
                  {item.maxPoints ? <Badge tone="neutral" label={`${item.maxPoints} نقطة`} /> : null}
                  {item.submissionStatus ? (
                    <Badge
                      status={item.submissionStatus}
                      label={submissionLabel(item.submissionStatus)}
                      icon
                    />
                  ) : null}
                  {!item.submissionStatus && overdue(item.dueAt) ? (
                    <Badge status="EXPIRED" label="انتهى الموعد" icon />
                  ) : null}
                </>
              }
              actionLabel="افتح التكليف"
              accessibilityHint="افتح التكليف لتسليمه"
              onPress={() => onOpenAssignment(item.courseId, item.id)}
            />
          ))}
        </View>
      ) : null}

      {assigned.length > 0 ? (
        <View style={localStyles.section}>
          <Text style={localStyles.sectionTitle} accessibilityRole="header">
            تكليفات المدرسة
          </Text>
          {assigned.map((assignment) => (
            <LearningListCard
              key={assignment.id}
              icon="assignment"
              title={assignment.course.title}
              lines={[
                assignment.target === 'CLASS'
                  ? `تكليف صفّي${assignment.classGroup ? ` · ${assignment.classGroup.name}` : ''}`
                  : 'تكليف مباشر',
                dueLabel(assignment.dueAt),
              ]}
              badges={
                overdue(assignment.dueAt) ? (
                  <Badge status="EXPIRED" label="انتهى الموعد النهائي" icon />
                ) : null
              }
              actionLabel="افتح الدورة"
              accessibilityHint="افتح الدورة المرتبطة بالتكليف"
              onPress={() => onOpenAssignment(assignment.courseId)}
            />
          ))}
        </View>
      ) : null}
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
  section: { gap: space.sm },
  sectionTitle: {
    fontFamily: font.bold,
    fontSize: fontSize.card,
    lineHeight: 25,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
});
