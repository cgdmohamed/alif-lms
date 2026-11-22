import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { api, formatDate } from '../api/client';
import type { MyAssignment, MyCourseAssignment } from '../api/types';
import { styles } from '../theme';

export function AssignmentsScreen({
  onOpenAssignment,
}: {
  onOpenAssignment: (courseId: string, lessonId?: string) => void;
}) {
  const [items, setItems] = useState<MyCourseAssignment[]>([]);
  const [assigned, setAssigned] = useState<MyAssignment[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [courseItems, schoolAssignments] = await Promise.all([
        api<MyCourseAssignment[]>('/library/assignments/me'),
        api<MyAssignment[]>('/assignments/me'),
      ]);
      setItems(courseItems);
      setAssigned(schoolAssignments);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل التكليفات');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const empty = !loading && items.length === 0 && assigned.length === 0 && !error;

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

      {empty ? (
        <View style={styles.card}>
          <Text style={styles.text}>لا توجد تكليفات مسندة إليك حالياً.</Text>
        </View>
      ) : null}

      {items.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>تكليفات الدورات</Text>
          {items.map((item) => (
            <TouchableOpacity
              key={item.id}
              style={styles.listItem}
              onPress={() => onOpenAssignment(item.courseId, item.id)}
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
                <Text style={styles.tiny}>
                  {item.submissionStatus === 'GRADED' ? 'تم تقييم تسليمك' : 'تم استلام تسليمك'}
                </Text>
              ) : null}
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      {assigned.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>تكليفات المدرسة</Text>
          {assigned.map((assignment) => {
            const overdue = Boolean(assignment.dueAt && new Date(assignment.dueAt) < new Date());
            return (
              <TouchableOpacity
                key={assignment.id}
                style={styles.listItem}
                onPress={() => onOpenAssignment(assignment.courseId)}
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
                {overdue ? (
                  <View style={styles.bannerWarning}>
                    <Text style={styles.bannerWarningText}>انتهى الموعد النهائي لهذا التكليف</Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}

      <View style={{ height: 24 }} />
    </ScrollView>
  );
}
