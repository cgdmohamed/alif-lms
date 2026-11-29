import { useCallback, useEffect, useState } from 'react';
import {
  Image,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '../components/ui/Typography';
import { api } from '../api/client';
import type { Course, Paginated, StudentProfile } from '../api/types';
import { Arch, Capsule, Sphere } from '../components/art/GeometricShapes';
import { useAuth } from '../auth/AuthProvider';
import { ProgressBar, ProgressRing } from '../components/ui/Progress';
import { Icon } from '../components/Icon';
import { AppButton, ErrorBanner } from '../components/ui';
import { colors, font, fontSize, lineHeight, minTouch, radius, space, styles } from '../theme';
import type { MobileTabKey } from '../components/TabBar';

const PAGE_SIZE = 10;

function LoadingRows() {
  return (
    <View
      style={localStyles.loading}
      accessible
      accessibilityLabel="جارٍ التحميل"
      accessibilityLiveRegion="polite"
    >
      <View style={[styles.skeleton, localStyles.loadingTitle]} />
      {[0, 1, 2, 3].map((row) => (
        <View key={row} style={[styles.skeleton, { height: 12, width: row % 2 ? '84%' : '96%' }]} />
      ))}
    </View>
  );
}

function EmptyCourses({ onRefresh }: { onRefresh: () => void }) {
  return (
    <View style={localStyles.empty}>
      <View style={localStyles.emptyArt} pointerEvents="none" accessible={false}>
        <Arch size={116} opacity={0.9} />
        <Sphere size={44} style={localStyles.emptySphere} />
      </View>
      <Text style={localStyles.emptyTitle}>لا توجد دورات متاحة لك بعد</Text>
      <Text style={localStyles.emptyBody}>ستظهر هنا الدورات المسندة إليك.</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="تحديث القائمة"
        onPress={onRefresh}
        style={localStyles.textAction}
        hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
      >
        <Text style={localStyles.textActionLabel}>تحديث القائمة</Text>
      </Pressable>
    </View>
  );
}

export function CoursesScreen(props: {
  onSelect: (courseId: string) => void;
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onQuickNavigate?: (key: MobileTabKey) => void;
}) {
  const { onSelect } = props;
  const { me, session } = useAuth();
  const isStudent = Boolean(session?.user.schoolRole === 'STUDENT' || me?.memberships.some(m => m.role === 'STUDENT'));
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [profileFailed, setProfileFailed] = useState(false);
  const [profileRefresh, setProfileRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setProfile(null);
    setProfileFailed(false);
    if (isStudent) void api<StudentProfile>('/profiles/me').then(value => {
      if (active) setProfile(value);
    }).catch(() => { if (active) setProfileFailed(true); });
    return () => { active = false; };
  }, [isStudent, session?.accessToken, profileRefresh]);
  const refresh = () => { setProfileRefresh(v => v + 1); void load('refresh'); };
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
    // Load the first page once; subsequent pages are fetched by the action below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const initial = loading && courses.length === 0;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={localStyles.content}
      onScroll={props.onScroll}
      scrollEventThrottle={16}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      keyboardShouldPersistTaps="handled"
    >
      {initial ? <LoadingRows /> : null}

      <ErrorBanner error={error} fallback="تعذر تحميل الدورات" onRetry={() => void load('initial')} />

      {isStudent && profileFailed ? <Text style={styles.muted}>تعذر تحميل التقدّم. اسحب للتحديث.</Text> : null}
      {isStudent && profile ? (
        <View style={localStyles.learningHero}>
          <View style={localStyles.learningCopy}>
            <Text style={localStyles.learningTitle}>رحلتك التعليمية</Text>
            <Text style={localStyles.learningText}>{profile.summary.accessibleCourses} دورات متاحة</Text>
            <Text style={localStyles.learningText}>{profile.summary.attendedSessions} لقاءات حضرتها</Text>
          </View>
          {profile.courses.some(c => c.progress !== null) ? <ProgressRing value={profile.summary.averageProgress} dark label="متوسط التقدّم" /> : <Text style={localStyles.learningText}>لا توجد بيانات تقدّم بعد</Text>}
        </View>
      ) : null}
      {!initial && courses.length > 0 && !(isStudent && profile) ? (
        <View style={localStyles.summary}>
          <View style={localStyles.summaryCopy}>
            <Text style={localStyles.summaryLabel}>دوراتك المتاحة</Text>
            <Text style={localStyles.summaryValue}>
              {total} {total === 1 ? 'دورة' : 'دورات'}
            </Text>
          </View>
          <Capsule size={76} opacity={0.9} />
        </View>
      ) : null}

      {courses.map((course, index) => {
        const modules = course._count?.modules ?? 0;
        const progress = isStudent ? profile?.courses.find(c => c.courseId === course.id)?.progress : null;
        return (
          <Pressable
            key={course.id}
            accessibilityRole="button"
            accessibilityLabel={`${course.title}، ${modules} وحدات${progress ? `، التقدم ${progress.pct}%` : ''}`}
            accessibilityHint="افتح الدورة"
            onPress={() => onSelect(course.id)}
            style={({ pressed }) => [localStyles.courseRow, pressed && localStyles.coursePressed]}
            hitSlop={{ top: 2, bottom: 2, left: 2, right: 2 }}
          >
            {course.coverUrl ? (
              <Image source={{ uri: course.coverUrl }} style={localStyles.cover} />
            ) : (
              <View style={localStyles.index}>
                <Text style={localStyles.indexText}>{String(index + 1).padStart(2, '0')}</Text>
              </View>
            )}
            <View style={localStyles.courseCopy}>
              <Text style={localStyles.courseTitle} numberOfLines={2}>{course.title}</Text>
              {course.description ? (
                <Text style={localStyles.courseDescription} numberOfLines={1}>
                  {course.description}
                </Text>
              ) : null}
              <Text style={localStyles.courseMeta}>{modules} وحدات</Text>
              {progress ? <>
                <Text style={localStyles.courseMeta}>{progress.completedLessons} / {progress.totalLessons} مكتمل · {Math.round(progress.pct)}%</Text>
                <ProgressBar value={progress.pct} />
              </> : isStudent && profile ? <Text style={styles.tiny}>لا توجد بيانات تقدّم</Text> : null}
            </View>
            <Icon name="forward" size={18} color={colors.muted} />
          </Pressable>
        );
      })}

      {!initial && courses.length === 0 && !error ? (
        <EmptyCourses onRefresh={() => void load('refresh')} />
      ) : null}

      {hasMore ? (
        <AppButton
          label={loadingMore ? 'جارٍ التحميل...' : 'تحميل المزيد'}
          variant="quiet"
          busy={loadingMore}
          onPress={() => void load('more')}
          style={localStyles.more}
        />
      ) : null}
    </ScrollView>
  );
}

const localStyles = StyleSheet.create({
  content: {
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.xl,
    gap: space.sm,
  },
  loading: { gap: space.md, paddingVertical: space.lg },
  loadingTitle: { height: 20, width: '60%' },
  summary: {
    minHeight: 132,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    borderRadius: radius.hero,
    backgroundColor: colors.selected,
    paddingHorizontal: space.lg,
    paddingVertical: space.lg,
    overflow: 'hidden',
    marginBottom: space.sm,
  },
  learningHero: { backgroundColor: colors.deep, borderRadius: radius.hero, padding: space.lg, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md },
  learningCopy: { flex: 1, minWidth: 120, gap: space.sm },
  learningTitle: { color: colors.surface, fontSize: fontSize.section, fontWeight: '700', textAlign: 'right' },
  learningText: { color: colors.neutral, fontSize: fontSize.label, textAlign: 'right' },
  summaryCopy: { gap: space.xs },
  summaryLabel: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.primary,
    textAlign: 'right',
  },
  summaryValue: {
    fontFamily: font.black,
    fontSize: fontSize.title,
    lineHeight: lineHeight.title,
    fontWeight: '900',
    color: colors.deep,
    textAlign: 'right',
  },
  courseRow: {
    minHeight: minTouch + 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    paddingHorizontal: space.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.neutral,
    borderRadius: radius.sm,
  },
  coursePressed: { backgroundColor: colors.activeSurface },
  cover: { width: 52, height: 52, borderRadius: radius.sm, resizeMode: 'cover' },
  index: {
    width: 52,
    height: 52,
    borderRadius: radius.sm,
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  indexText: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.primary,
    textAlign: 'center',
    writingDirection: 'ltr',
  },
  courseCopy: { flex: 1, gap: space.xs },
  courseTitle: {
    fontFamily: font.bold,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  courseDescription: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.muted,
    textAlign: 'right',
  },
  courseMeta: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.primary,
    textAlign: 'right',
  },
  empty: {
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.xxl,
  },
  emptyArt: { position: 'relative', marginBottom: space.md },
  emptySphere: { position: 'absolute', top: -4, left: -16 },
  emptyTitle: {
    fontFamily: font.bold,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'center',
  },
  emptyBody: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.muted,
    textAlign: 'center',
  },
  textAction: { minHeight: minTouch, justifyContent: 'center', paddingHorizontal: space.md },
  textActionLabel: {
    fontFamily: font.bold,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.primary,
    textDecorationLine: 'underline',
    textAlign: 'center',
  },
  more: { marginTop: space.md },
});
