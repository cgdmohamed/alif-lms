import { useCallback, useEffect, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { api } from '../api/client';
import type { Course, Paginated } from '../api/types';
import { QuickLinks, type QuickLinkKey } from '../components/QuickLinks';
import { colors, styles } from '../theme';

const PAGE_SIZE = 10;

export function CoursesScreen({
  onSelect,
  onQuickNavigate,
}: {
  onSelect: (courseId: string) => void;
  onQuickNavigate?: (key: QuickLinkKey) => void;
}) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async (reset = false) => {
    if (!reset && !hasMore) return;
    const targetPage = reset ? 1 : page + 1;
    if (reset) setLoading(true);
    else setLoadingMore(true);
    try {
      const result = await api<Paginated<Course>>(
        `/library/courses?page=${targetPage}&pageSize=${PAGE_SIZE}`,
      );
      setCourses((current) => (reset ? result.items : [...current, ...result.items]));
      setPage(result.page);
      setHasMore(result.page < result.totalPages);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الدورات');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [page, hasMore]);

  useEffect(() => {
    void load(true);
    // Load the first page once; subsequent pages are fetched by the button below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load(true)} />}
    >
      <Text style={styles.title}>الدورات</Text>
      <Text style={styles.muted}>الدورات المنشورة المتاحة لمدرستك.</Text>
      {onQuickNavigate ? <QuickLinks onNavigate={onQuickNavigate} /> : null}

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

      {hasMore ? (
        <TouchableOpacity
          style={[styles.button, styles.buttonSecondary]}
          disabled={loadingMore}
          onPress={() => void load()}
        >
          <Text style={styles.buttonSecondaryText}>
            {loadingMore ? 'جارٍ التحميل...' : 'تحميل المزيد'}
          </Text>
        </TouchableOpacity>
      ) : null}
    </ScrollView>
  );
}
