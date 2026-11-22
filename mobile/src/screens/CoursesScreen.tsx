import { useCallback, useEffect, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { api } from '../api/client';
import type { Course } from '../api/types';
import { colors, styles } from '../theme';

export function CoursesScreen({ onSelect }: { onSelect: (courseId: string) => void }) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setCourses(await api<Course[]>('/library/courses'));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الدورات');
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
      <Text style={styles.title}>الدورات</Text>
      <Text style={styles.muted}>الدورات المنشورة المتاحة لمدرستك.</Text>

      {error ? (
        <View style={styles.bannerError}>
          <Text style={styles.bannerErrorText}>{error}</Text>
        </View>
      ) : null}

      {courses.length === 0 && !loading ? (
        <View style={styles.card}>
          <Text style={styles.text}>لا توجد دورات متاحة حالياً.</Text>
        </View>
      ) : null}

      {courses.map((course) => (
        <TouchableOpacity key={course.id} style={styles.listItem} onPress={() => onSelect(course.id)}>
          <View style={styles.row}>
            <Text style={[styles.sectionTitle, { flex: 1 }]}>{course.title}</Text>
            <View style={styles.badge}>
              <Text style={{ color: colors.primary, fontSize: 12 }}>
                {course._count?.modules ?? 0} وحدات
              </Text>
            </View>
          </View>
          {course.description ? <Text style={styles.muted}>{course.description}</Text> : null}
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}
