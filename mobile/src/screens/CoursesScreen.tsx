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
import { api, resolveMediaUrl } from '../api/client';
import type { Course, Paginated, StudentProfile } from '../api/types';
import { isIndividualSession } from '../auth/roles';
import { useAuth } from '../auth/AuthProvider';
import { normalizeProgress, ProgressBar } from '../components/ui/Progress';
import { Icon } from '../components/Icon';
import { AppButton, EmptyState, ErrorBanner } from '../components/ui';
import { DetailSkeleton } from '../components/ui/Skeleton';
import { WelcomeCard } from '../components/WelcomeCard';
import { UpcomingMeetings } from '../components/UpcomingMeetings';
import { colors, font, fontSize, layout, lineHeight, minTouch, radius, space, styles } from '../theme';
import { centeredContent, useResponsive } from '../hooks/useResponsive';
import { rtlViewProps } from '../webRtl';
import type { MobileTabKey } from '../components/TabBar';

const PAGE_SIZE = 10;

export function CoursesScreen(props: {
  onSelect: (courseId: string) => void;
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onQuickNavigate?: (key: MobileTabKey) => void;
}) {
  const { onSelect } = props;
  const { me, session } = useAuth();
  const r = useResponsive();
  const isStudent = (me?.schoolRole ?? session?.user.schoolRole) === 'STUDENT';
  const isIndividual = isIndividualSession(me, session);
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
    // Load the first page once; subsequent pages are fetched by the action below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const initial = loading && courses.length === 0 && !error;
  const studentProfile = isStudent ? profile : null;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        localStyles.content,
        r.content,
        !r.compact && centeredContent(1120),
      ]}
      onScroll={props.onScroll}
      scrollEventThrottle={16}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      keyboardShouldPersistTaps="handled"
    >
      {initial ? <DetailSkeleton rows={4} /> : null}

      <ErrorBanner error={error} fallback="تعذر تحميل الدورات" onRetry={() => void load('initial')} />

      <View {...rtlViewProps} style={r.split ? localStyles.dashboardSplit : localStyles.dashboard}>
      <View style={r.split ? localStyles.dashboardColumn : undefined}>
      <WelcomeCard
        name={me?.name}
        schoolName={isIndividual
          ? 'ألف للأفراد'
          : me?.memberships.find((membership) => membership.role === 'STUDENT')?.school.name
            ?? me?.memberships[0]?.school.name}
        details={studentProfile
          ? [
            `${studentProfile.summary.accessibleCourses} دورات متاحة`,
            `${studentProfile.summary.attendedSessions} لقاءات حضرتها`,
          ]
          : undefined}
        progress={studentProfile?.summary.averageProgress}
        onOpenProfile={() => props.onQuickNavigate?.('profile')}
      />

      {isStudent && profileFailed ? <Text style={styles.muted}>تعذر تحميل التقدّم. اسحب للتحديث.</Text> : null}
      </View>
      <View style={r.split ? localStyles.dashboardColumn : undefined}>
      <UpcomingMeetings onOpenSchedule={() => props.onQuickNavigate?.('schedule')} />
      </View>
      </View>

      <View {...rtlViewProps} style={r.grid ? localStyles.courseGrid : localStyles.dashboard}>
      {courses.map((course, index) => {
        const modules = course._count?.modules ?? 0;
        const progress = isStudent ? profile?.courses.find(c => c.courseId === course.id)?.progress : null;
        const pct = normalizeProgress(progress?.pct);
        const cover = resolveMediaUrl(course.coverUrl);
        return (
          <Pressable
            key={course.id}
            testID={`student-course-${course.id}`}
            {...rtlViewProps}
            accessibilityRole="button"
            accessibilityLabel={`${course.title}، ${modules} وحدات${pct !== null ? `، التقدم ${Math.round(pct)}%` : ''}`}
            accessibilityHint="افتح الدورة"
            onPress={() => onSelect(course.id)}
            style={({ pressed }) => [localStyles.courseRow, r.grid && localStyles.courseTile, pressed && localStyles.coursePressed]}
            hitSlop={{ top: 2, bottom: 2, left: 2, right: 2 }}
          >
            {cover ? (
              <Image source={{ uri: cover }} style={localStyles.cover} />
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
              {progress && pct !== null ? <>
                <Text style={localStyles.courseMeta}>{progress.completedLessons} / {progress.totalLessons} مكتمل · {Math.round(pct)}%</Text>
                <ProgressBar value={pct} />
              </> : isStudent && profile ? <Text style={styles.tiny}>لا توجد بيانات تقدّم</Text> : null}
            </View>
            <Icon name="forward" size={18} color={colors.muted} />
          </Pressable>
        );
      })}
      </View>

      {!initial && courses.length === 0 && !error ? (
        <EmptyState
          icon="course"
          title="لا توجد دورات متاحة لك بعد"
          reason="ستظهر هنا الدورات المسندة إليك."
          actionLabel="تحديث القائمة"
          onAction={() => void load('refresh')}
        />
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
    paddingHorizontal: layout.screenPadding,
    paddingTop: space.md,
    paddingBottom: space.xl,
    gap: space.sm,
  },
  dashboard: { gap: space.sm },
  dashboardSplit: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xl },
  dashboardColumn: { flex: 1, minWidth: 0, gap: space.sm },
  courseGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: space.md },
  courseTile: { width: '49%', borderWidth: 1, borderColor: colors.neutral, paddingHorizontal: space.md, backgroundColor: colors.surface },
  courseRow: {
    minHeight: minTouch + layout.cardIconSize,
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
  cover: {
    width: layout.cardIconSize,
    height: layout.cardIconSize,
    borderRadius: radius.sm,
    resizeMode: 'cover',
  },
  index: {
    width: layout.cardIconSize,
    height: layout.cardIconSize,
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
  more: { marginTop: space.md },
});
