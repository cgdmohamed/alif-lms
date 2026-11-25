import { useCallback, useEffect, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { api } from '../api/client';
import type { Course, Paginated } from '../api/types';
import { QuickLinks, type QuickLinkKey } from '../components/QuickLinks';
import { AppButton, Badge, EmptyState, ErrorBanner } from '../components/ui';
import { DetailSkeleton } from '../components/ui/Skeleton';
import { styles } from '../theme';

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
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(
    async (mode: 'initial' | 'more' | 'refresh' = 'initial') => {
      if (mode === 'more' && !hasMore) return;
      const targetPage = mode === 'more' ? page + 1 : 1;
      if (mode === 'initial') setLoading(true);
      if (mode === 'refresh') setRefreshing(true);
      if (mode === 'more') setLoadingMore(true);
      try {
        const result = await api<Paginated<Course>>(
          `/library/courses?page=${targetPage}&pageSize=${PAGE_SIZE}`,
        );
        setCourses((current) => (mode === 'more' ? [...current, ...result.items] : result.items));
        setPage(result.page);
        setHasMore(result.page < result.totalPages);
        setError(null);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    },
    [page, hasMore],
  );

  useEffect(() => {
    void load('initial');
    // Load the first page once; subsequent pages are fetched by the button below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const initial = loading && courses.length === 0;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load('refresh')} />}
      keyboardShouldPersistTaps="handled"
    >
      {onQuickNavigate ? <QuickLinks onNavigate={onQuickNavigate} /> : null}

      <ErrorBanner error={error} fallback="تعذر تحميل الدورات" onRetry={() => void load('initial')} />

      {initial ? <DetailSkeleton rows={3} /> : null}

      {!initial && courses.length === 0 && !error ? (
        <EmptyState
          icon="course"
          title="لا توجد دورات متاحة"
          reason="لا توجد دورات مسندة إليك حالياً. تواصل مع مدير المدرسة إذا كنت تتوقع ظهور دورات."
          actionLabel="تحديث القائمة"
          onAction={() => void load('refresh')}
        />
      ) : null}

      {courses.map((course) => (
        <Pressable
          key={course.id}
          accessibilityRole="button"
          accessibilityLabel={course.title}
          accessibilityHint="افتح تفاصيل الدورة"
          onPress={() => onSelect(course.id)}
          style={({ pressed }) => [styles.listItem, pressed && { opacity: 0.75 }]}
          hitSlop={{ top: 2, bottom: 2, left: 2, right: 2 }}
        >
          <View style={styles.row}>
            <Text style={[styles.sectionTitle, { flex: 1 }]}>{course.title}</Text>
            <Badge label={`${course._count?.modules ?? 0} وحدات`} />
          </View>
          {course.description ? <Text style={styles.muted}>{course.description}</Text> : null}
        </Pressable>
      ))}

      {hasMore ? (
        <AppButton
          label={loadingMore ? 'جارٍ التحميل...' : 'تحميل المزيد'}
          variant="secondary"
          busy={loadingMore}
          onPress={() => void load('more')}
        />
      ) : null}
    </ScrollView>
  );
}
