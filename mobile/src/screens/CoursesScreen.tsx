import { useCallback, useEffect, useState } from 'react';
import {
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '../components/ui/Typography';
import { api } from '../api/client';
import type { Course, Paginated } from '../api/types';
import { GeometricCluster } from '../components/art/GeometricShapes';
import { QuickLinks, type QuickLinkKey } from '../components/QuickLinks';
import { Icon } from '../components/Icon';
import { AppButton, Badge, EmptyState, ErrorBanner } from '../components/ui';
import { DetailSkeleton } from '../components/ui/Skeleton';
import { colors, elevation, fontSize, minTouch, radius, space, styles } from '../theme';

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
  const [total, setTotal] = useState(0);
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
        setTotal(result.total);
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

      <View style={localStyles.heading}>
        <Text style={styles.sectionTitle} accessibilityRole="header">الدورات</Text>
        {!initial && !error ? <Text style={styles.tiny}>عدد الدورات: {total}</Text> : null}
      </View>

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

      {courses.map((course) => {
        const modules = course._count?.modules ?? 0;
        return (
          <Pressable
            key={course.id}
            accessibilityRole="button"
            accessibilityLabel={`${course.title}، ${modules} وحدات`}
            accessibilityHint="افتح تفاصيل الدورة"
            onPress={() => onSelect(course.id)}
            style={({ pressed }) => [
              localStyles.card,
              pressed && localStyles.pressed,
            ]}
            hitSlop={{ top: 2, bottom: 2, left: 2, right: 2 }}
          >
            <View style={localStyles.cover}>
              {course.coverUrl ? (
                <Image
                  source={{ uri: course.coverUrl }}
                  style={localStyles.coverImage}
                />
              ) : (
                <GeometricCluster size={56} />
              )}
            </View>
            <View style={localStyles.body}>
              <Text style={localStyles.title} numberOfLines={2}>{course.title}</Text>
              {course.description ? (
                <Text style={styles.muted} numberOfLines={2}>{course.description}</Text>
              ) : null}
              <View style={localStyles.meta}>
                <Badge label={`${modules} وحدات`} />
                <Icon name="forward" size={18} color={colors.muted} />
              </View>
            </View>
          </Pressable>
        );
      })}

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

const localStyles = StyleSheet.create({
  heading: { gap: space.xs },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.md,
    minHeight: minTouch + 40,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.neutral,
    padding: space.lg,
    marginBottom: space.md,
    ...elevation.soft,
  },
  pressed: { transform: [{ scale: 0.98 }] },
  cover: {
    width: 56,
    height: 56,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverImage: { width: '100%', height: '100%', resizeMode: 'cover' },
  body: { flex: 1, gap: space.sm },
  title: {
    fontFamily: styles.title.fontFamily,
    fontSize: fontSize.card,
    lineHeight: 25,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.xs },
});
