import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/ui/Typography';
import { api, formatDate, getLiveSessionToken } from '../api/client';
import { formatDurationSeconds } from '../api/schedule';
import type {
  CourseAccess,
  CourseDetail,
  LiveSession,
  Paginated,
  RtcToken,
  StudentProfile,
} from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { Icon } from '../components/Icon';
import { AppButton, Badge, Banner, Collapse, DetailSkeleton, EmptyState, ErrorBanner } from '../components/ui';
import { SectionHeading } from '../components/ui/SectionHeading';
import { CountdownText } from '../components/course/CountdownText';
import { lessonIcon, lessonKindLabel } from '../components/course/lessonMeta';
import {
  CourseOverviewCard,
  CurriculumSection,
  LearningItemRow,
  type LearningItemStatus,
  UnitContentCard,
  UnitHeader,
} from '../components/course/CourseDetailParts';
import { colors, font, fontSize, layout, lineHeight, minTouch, radius, space, styles } from '../theme';
import { centeredContent, useResponsive } from '../hooks/useResponsive';
import { statusInfo } from '../theme/status';
import { rtlViewProps } from '../webRtl';

export function CourseDetailScreen({
  courseId,
  onTitleChange,
  onOpenLesson,
  onJoinLive,
}: {
  courseId: string;
  onTitleChange?: (title: string) => void;
  onOpenLesson: (courseId: string, lessonId: string) => void;
  onJoinLive?: (session: LiveSession, token: RtcToken) => void;
}) {
  const { me, session } = useAuth();
  const r = useResponsive();
  // Individual learners carry schoolRole STUDENT through the compatibility
  // tenant; isLearner covers both school students and individual learners.
  const isStudent = (me?.schoolRole ?? session?.user.schoolRole) === 'STUDENT';
  const [detail, setDetail] = useState<CourseDetail | null>(null);
  const [allowed, setAllowed] = useState(true);
  const [completedIds, setCompletedIds] = useState<string[] | null>(null);
  const [progress, setProgress] = useState<NonNullable<CourseDetail['learningProgress']>['progress']>(null);
  const [error, setError] = useState<unknown>(null);
  const [mediaError, setMediaError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [liveSessions, setLiveSessions] = useState<LiveSession[]>([]);
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({});

  const load = useCallback(
    async (refresh = false) => {
      if (refresh) setRefreshing(true);
      else setLoading(true);
      try {
        const course = await api<CourseDetail>(`/library/courses/${courseId}`);
        setDetail(course);
        onTitleChange?.(course.title);
        // Individual learners always check billing/access like school students;
        // the old `!me?.schoolId` bypass is closed (plan F10 fix).
        if (me?.globalRole === 'PLATFORM_OWNER') {
          setAllowed(true);
        } else {
          const access = await api<CourseAccess>(`/billing/access/${courseId}`);
          setAllowed(access.allowed);
        }
        if (course.learningProgress) {
          setProgress(course.learningProgress.progress);
          setCompletedIds(course.learningProgress.completedLessonIds);
        } else if (isStudent) {
          try {
            const profile = await api<StudentProfile>('/profiles/me');
            const record = profile.courses.find(item => item.courseId === courseId);
            setProgress(record?.progress ?? null);
            setCompletedIds(record?.completedLessonIds ?? null);
          } catch {
            // Course content stays readable even if the profile is unavailable.
            setProgress(null);
            setCompletedIds(null);
          }
        } else {
          setProgress(null);
            setCompletedIds(null);
        }
        setError(null);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [courseId, isStudent, me?.globalRole, me?.schoolId, onTitleChange],
  );

  const loadLive = useCallback(async () => {
    try {
      const result = await api<Paginated<LiveSession>>(
        `/live/sessions?courseId=${encodeURIComponent(courseId)}&page=1&pageSize=100`,
      );
      setLiveSessions(result.items);
    } catch {
      // The course itself remains readable; live panels simply stay hidden.
      setLiveSessions([]);
    }
  }, [courseId]);

  useEffect(() => {
    void load();
    void loadLive();
  }, [load, loadLive]);

  const joinLive = async (liveSession: LiveSession) => {
    if (!onJoinLive) return;
    try {
      const token = await getLiveSessionToken(liveSession.id);
      setMediaError(null);
      onJoinLive(liveSession, token);
    } catch (err) {
      setMediaError(err);
    }
  };

  if (loading && !detail) {
    return (
      <View style={styles.screen}>
        <View style={[styles.container, r.content, !r.compact && centeredContent(840)]}>
          <DetailSkeleton rows={6} />
        </View>
      </View>
    );
  }

  const now = Date.now();
  const orderedLessons = detail?.modules.flatMap(module => module.lessons) ?? [];
  const nextLesson = completedIds && orderedLessons.find(lesson => !completedIds.includes(lesson.id));
  const currentModuleId = nextLesson
    ? detail?.modules.find(module => module.lessons.some(lesson => lesson.id === nextLesson.id))?.id
    : detail?.modules[0]?.id;
  const completedInCourse = completedIds
    ? completedIds.filter(id => orderedLessons.some(lesson => lesson.id === id)).length
    : null;
  const completionPct = progress?.pct ??
    (completedInCourse != null && orderedLessons.length > 0
      ? (completedInCourse / orderedLessons.length) * 100
      : null);
  const instructorName = liveSessions.find(item => item.instructor?.name)?.instructor?.name ?? null;
  const upcomingSessions = liveSessions
    .filter(
      (item) =>
        item.status !== 'CANCELLED' &&
        item.status !== 'ENDED' &&
        (item.status === 'LIVE' || new Date(item.scheduledAt).getTime() >= now),
    )
    .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
  const recordedSessions = liveSessions
    .filter((item) => item.status === 'ENDED' && item.hasRecording)
    .sort((a, b) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime());
  const toggleModule = (moduleId: string) => {
    setExpandedModules((current) => ({
      ...current,
      [moduleId]: !(current[moduleId] ?? moduleId === currentModuleId),
    }));
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[localStyles.content, r.content, !r.compact && centeredContent(r.split ? 1120 : 840)]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            void load(true);
            void loadLive();
          }}
        />
      }
      keyboardShouldPersistTaps="handled"
    >
      <ErrorBanner error={error} fallback="تعذر تحميل الدورة" onRetry={() => void load(true)} />
      {mediaError ? (
        <ErrorBanner
          error={mediaError}
          fallback="تعذر إكمال الطلب"
          onRetry={() => {
            setMediaError(null);
            void loadLive();
          }}
        />
      ) : null}

      {detail ? (
        <>
          <CourseOverviewCard
            title={detail.title}
            coverUrl={detail.coverUrl}
            instructorName={instructorName}
            progress={completionPct}
            hideTitle
            onPress={nextLesson && allowed ? () => onOpenLesson(courseId, nextLesson.id) : undefined}
            accessibilityLabel={nextLesson ? `افتح ${nextLesson.title}` : detail.title}
          />

          {!allowed ? (
            <Banner
              tone="warning"
              message="هذه الدورة غير متاحة لحسابك حالياً. تواصل مع إدارة المدرسة إذا كنت بحاجة إلى الوصول."
            />
          ) : null}

          <View {...rtlViewProps} style={[localStyles.detailStack, r.split && localStyles.detailSplit]}>
          {upcomingSessions.length > 0 || recordedSessions.length > 0 ? (
            <View style={[localStyles.section, r.split && localStyles.sessionPane]}>
              <SectionHeading icon="live" title="اللقاءات والتسجيلات" />
              {upcomingSessions.map((item) => (
                <View key={item.id} {...rtlViewProps} style={localStyles.sessionRow}>
                  <View style={localStyles.sessionIcon}>
                    <Icon name="live" size={20} color={colors.primary} />
                  </View>
                  <View style={localStyles.sessionCopy}>
                    <Text style={localStyles.sessionTitle} numberOfLines={1}>
                      {statusInfo(item.status).label}
                    </Text>
                    <Text style={styles.tiny}>{formatDate(item.scheduledAt)}</Text>
                    {item.instructor?.name ? (
                      <Text style={styles.tiny}>مع {item.instructor.name}</Text>
                    ) : null}
                    {item.status !== 'LIVE' ? (
                      <CountdownText scheduledAt={item.scheduledAt} />
                    ) : null}
                  </View>
                  <View {...rtlViewProps} style={localStyles.sessionActions}>
                    {item.status === 'LIVE' && onJoinLive ? (
                      <AppButton
                        label="انضم"
                        icon="live"
                        onPress={() => void joinLive(item)}
                        style={localStyles.compactButton}
                      />
                    ) : null}
                    <Badge status={item.status} />
                  </View>
                </View>
              ))}

              {recordedSessions.map((item) => {
                const lesson = orderedLessons.find(
                  (candidate) =>
                    candidate.type === 'LIVE_RECORDING' && candidate.liveSessionId === item.id,
                );
                const copy = (
                  <View style={localStyles.sessionCopy}>
                    <Text style={localStyles.sessionTitle} numberOfLines={1}>
                      تسجيل اللقاء
                    </Text>
                    <Text style={styles.tiny}>{formatDate(item.scheduledAt)}</Text>
                    {!lesson ? <Text style={styles.tiny}>سيكون متاحاً قريباً</Text> : null}
                  </View>
                );
                return lesson ? (
                  <Pressable
                    key={item.id}
                    {...rtlViewProps}
                    accessibilityRole="button"
                    accessibilityLabel={`تشغيل ${item.course?.title ?? 'تسجيل اللقاء'}`}
                    accessibilityHint={formatDate(item.scheduledAt)}
                    onPress={() => onOpenLesson(courseId, lesson.id)}
                    style={({ pressed }) => [localStyles.recordingRow, pressed && localStyles.pressed]}
                  >
                    <View style={localStyles.sessionIcon}>
                      <Icon name="video" size={20} color={colors.primary} />
                    </View>
                    {copy}
                    <Icon name="forward" size={18} color={colors.muted} />
                  </Pressable>
                ) : (
                  <View key={item.id} {...rtlViewProps} style={localStyles.recordingRow}>
                    <View style={localStyles.sessionIcon}>
                      <Icon name="video" size={20} color={colors.muted} />
                    </View>
                    {copy}
                    <Icon name="clock" size={18} color={colors.muted} />
                  </View>
                );
              })}
            </View>
          ) : null}

          <View style={r.split && localStyles.curriculumPane}>
          {detail.modules.length === 0 ? (
            <EmptyState
              icon="course"
              title="لم يُضف المعلم محتوى لهذه الدورة بعد"
              reason="أعد تحديث الصفحة إذا كنت تتوقع وجود دروس."
              actionLabel="تحديث الدورة"
              onAction={() => {
                void load(true);
                void loadLive();
              }}
            />
          ) : (
            <CurriculumSection title="رحلة التعلم">
              {detail.modules.map((module) => {
                const expanded = expandedModules[module.id] ?? module.id === currentModuleId;
                return (
                  <View key={module.id} style={localStyles.unit}>
                    <UnitHeader
                      title={module.title}
                      count={module.lessons.length}
                      expanded={expanded}
                      onPress={() => toggleModule(module.id)}
                    />
                    <Collapse expanded={expanded}>
                      <UnitContentCard>
                        {module.lessons.map((lesson, lessonIndex) => {
                          const isCompleted = Boolean(completedIds?.includes(lesson.id));
                          const isNext = Boolean(nextLesson && lesson.id === nextLesson.id);
                          const status: LearningItemStatus = !allowed
                            ? 'locked'
                            : isCompleted
                              ? 'completed'
                              : isNext
                                ? 'inProgress'
                                : 'available';
                          const meta = [
                            lessonKindLabel(lesson),
                            lesson.kind === 'LESSON' && lesson.durationSeconds
                              ? formatDurationSeconds(lesson.durationSeconds)
                              : null,
                          ].filter(Boolean).join(' · ');
                          return (
                            <LearningItemRow
                              key={lesson.id}
                              icon={lessonIcon(lesson)}
                              title={lesson.title}
                              meta={meta}
                              status={status}
                              highlighted={status === 'inProgress'}
                              here={isNext}
                              divided={lessonIndex < module.lessons.length - 1}
                              accessibilityLabel={`${lesson.title}${isCompleted ? '، مكتمل' : ''}${isNext ? '، أنت هنا' : status === 'inProgress' ? '، قيد التعلّم' : ''}${status === 'locked' ? '، مقفل' : ''}`}
                              accessibilityHint={`${lessonKindLabel(lesson)} — افتح الدرس`}
                              onPress={() => onOpenLesson(courseId, lesson.id)}
                            />
                          );
                        })}
                      </UnitContentCard>
                    </Collapse>
                  </View>
                );
              })}
            </CurriculumSection>
          )}
          </View>
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}

const localStyles = StyleSheet.create({
  detailStack: { gap: space.md },
  detailSplit: { flexDirection: 'row', gap: space.xl, alignItems: 'flex-start' },
  sessionPane: { flex: 1, minWidth: 0 },
  curriculumPane: { flex: 1.4, minWidth: 0 },
  content: {
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.xl,
    gap: space.md,
  },
  section: {
    borderTopWidth: 1,
    borderTopColor: colors.neutral,
    paddingTop: space.md,
    gap: space.xs,
  },
  sessionRow: {
    minHeight: minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.neutral,
  },
  recordingRow: {
    minHeight: minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.neutral,
    borderRadius: radius.sm,
  },
  sessionIcon: {
    width: layout.cardIconSize,
    height: layout.cardIconSize,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionCopy: { flex: 1, gap: 1 },
  sessionTitle: {
    fontFamily: font.bold,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  sessionActions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  compactButton: { minHeight: minTouch, paddingHorizontal: space.md },
  unit: { gap: space.sm },
  pressed: { opacity: 0.8 },
});
