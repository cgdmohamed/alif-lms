import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { api, formatDate } from '../api/client';
import type { MyAssignment } from '../api/types';
import { styles } from '../theme';

export function AssignmentsScreen({
  onOpenCourse,
}: {
  onOpenCourse: (courseId: string) => void;
}) {
  const [assignments, setAssignments] = useState<MyAssignment[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setAssignments(await api<MyAssignment[]>('/assignments/me'));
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

      {!loading && assignments.length === 0 && !error ? (
        <View style={styles.card}>
          <Text style={styles.text}>لا توجد تكليفات مسندة إليك حالياً.</Text>
        </View>
      ) : null}

      {assignments.map((assignment) => {
        const overdue = Boolean(assignment.dueAt && new Date(assignment.dueAt) < new Date());
        return (
          <TouchableOpacity
            key={assignment.id}
            style={styles.listItem}
            onPress={() => onOpenCourse(assignment.courseId)}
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
            <Text style={styles.tiny}>اضغط لفتح الدورة</Text>
          </TouchableOpacity>
        );
      })}

      <View style={{ height: 24 }} />
    </ScrollView>
  );
}
