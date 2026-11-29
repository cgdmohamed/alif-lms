import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/ui/Typography';
import { api, formatDate, getLiveSessionToken } from '../api/client';
import type {
  CourseAccess,
  CourseDetail,
  LivePlaybackSource,
  LiveSession,
  Paginated,
  RtcToken,
  StudentProfile,
} from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { GeometricCluster, Ring } from '../components/art/GeometricShapes';
import { Icon } from '../components/Icon';
import type { IconName } from '../components/icons';
import { AppButton, Badge, Banner, ErrorBanner } from '../components/ui';
import { DetailSkeleton } from '../components/ui/Skeleton';
import { VideoPlayer } from '../video/VideoPlayer';
import { colors, font, fontSize, lineHeight, minTouch, radius, space, styles } from '../theme';

type CourseLesson = CourseDetail['modules'][number]['lessons'][number];
type CourseProgress = StudentProfile['courses'][number]['progress'];

/** Arabic countdown with ASCII digits, independent of device locale. */
function countdownLabel(scheduledAt: string, now: number): string {
  const remaining = new Date(scheduledAt).getTime() - now;
  if (remaining <= 0) return 'يبدأ الآن';
  const totalSeconds = Math.floor(remaining / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts: string[] = [];
  if (days) parts.push(`${days} يوم`);
  if (hours) parts.push(`${hours} ساعة`);
  if (minutes) parts.push(`${minutes} دقيقة`);
  if (!days && !hours) parts.push(`${seconds} ثانية`);
  return `يبدأ بعد ${parts.join(' و')}`;
}

/** Keeps the once-per-second countdown local so players never remount. */
function CountdownText({ scheduledAt }: { scheduledAt: string }): ReactElement {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <Text style={styles.tiny}>{countdownLabel(scheduledAt, now)}</Text>;
}

function lessonIcon(lesson: CourseLesson): IconName {
  if (lesson.kind === 'QUIZ') return 'quiz';
  if (lesson.kind === 'ASSIGNMENT') return 'assignment';
  if (lesson.kind === 'ACTIVITY') return 'list';
  if (lesson.type === 'TEXT') return 'document';
  if (lesson.type === 'LIVE_RECORDING') return 'video';
  if (lesson.type === 'LIVE') return 'live';
  return 'play';
}

function lessonKindLabel(lesson: CourseLesson): string {
  if (lesson.kind === 'ACTIVITY') return 'نشاط تفاعلي';
  if (lesson.kind === 'QUIZ') return `اختبار · ${lesson.questions.length} سؤال`;
  if (lesson.kind === 'ASSIGNMENT') return `تكليف${lesson.maxPoints ? ` · ${lesson.maxPoints} نقطة` : ''}`;
  if (lesson.type === 'TEXT') return 'درس نصي';
  if (lesson.type === 'LIVE_RECORDING') return 'تسجيل لقاء';
  if (lesson.type === 'LIVE') return 'لقاء مباشر';
  return 'درس';
}

function SectionHeading({ icon, title }: { icon: IconName; title: string }): ReactElement {
  return (
    <View style={localStyles.sectionHeading}>
      <View style={localStyles.sectionIcon}>
        <Icon name={icon} size={18} color={colors.primary} />
      </View>
      <Text style={localStyles.sectionHeadingText} accessibilityRole="header">
        {title}
      </Text>
    </View>
  );
}

function ProgressRing({ progress }: { progress: NonNullable<CourseProgress> }): ReactElement {
  const pct = Math.max(0, Math.min(100, Math.round(progress.pct)));
  return (
    <View
      style={localStyles.progressRing}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="نسبة تقدّمك في الدورة"
      accessibilityValue={{ min: 0, max: 100, now: pct, text: `${pct}%` }}
    >
      <Ring size={88} opacity={0.95} />
      <View style={localStyles.progressRingCopy} pointerEvents="none">
        <Text style={localStyles.progressValue}>{pct}%</Text>
        <Text style={localStyles.progressCaption}>تقدّمك</Text>
      </View>
    </View>
  );
}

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
  const isStudent = Boolean(
    session?.user.schoolRole === 'STUDENT' ||
      me?.memberships.some((membership) => membership.role === 'STUDENT'),
  );
  const [detail, setDetail] = useState<CourseDetail | null>(null);
  const [allowed, setAllowed] = useState(true);
  const [progress, setProgress] = useState<CourseProgress>(null);
  const [error, setError] = useState<unknown>(null);
  const [mediaError, setMediaError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [liveSessions, setLiveSessions] = useState<LiveSession[]>([]);
  const [playback, setPlayback] = useState<Record<string, LivePlaybackSource>>({});
  const [activeRecording, setActiveRecording] = useState<string | null>(null);

  const load = useCallback(
    async (refresh = false) => {
      if (refresh) setRefreshing(true);
      else setLoading(true);
      try {
        const course = await api<CourseDetail>(`/library/courses/${courseId}`);
        setDetail(course);
        onTitleChange?.(course.title);
        if (me?.globalRole === 'PLATFORM_OWNER' || !me?.schoolId) {
          setAllowed(true);
        } else {
          const access = await api<CourseAccess>(`/billing/access/${courseId}`);
          setAllowed(access.allowed);
        }
        if (isStudent) {
          try {
            const profile = await api<StudentProfile>('/profiles/me');
            setProgress(profile.courses.find((item) => item.courseId === courseId)?.progress ?? null);
          } catch {
            // Course content stays readable even if the profile is unavailable.
            setProgress(null);
          }
        } else {
          setProgress(null);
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

  const playRecording = async (sessionId: string) => {
    try {
      const source = await api<LivePlaybackSource>(`/live/sessions/${sessionId}/playback`);
      if (!source.url) throw new Error('لا يوجد تسجيل متاح لهذا اللقاء بعد');
      setPlayback((current) => ({ ...current, [sessionId]: source }));
      setActiveRecording(sessionId);
      setMediaError(null);
    } catch (err) {
      setMediaError(err);
    }
  };

  const refreshRecording = async (sessionId: string) => {
    try {
      const source = await api<LivePlaybackSource>(
        `/live/sessions/${sessionId}/playback?refresh=1`,
      );
      if (!source.url) throw new Error('لا يوجد تسجيل متاح لهذا اللقاء بعد');
      setPlayback((current) => ({ ...current, [sessionId]: source }));
      setActiveRecording(sessionId);
      setMediaError(null);
    } catch (err) {
      setMediaError(err);
    }
  };

  const retryRecording = () => {
    if (activeRecording) void refreshRecording(activeRecording);
  };

  if (loading && !detail) {
    return (
      <View style={styles.screen}>
        <View style={styles.container}>
          <DetailSkeleton rows={6} />
        </View>
      </View>
    );
  }

  const now = Date.now();
  const lessonCount = detail?.modules.reduce((total, module) => total + module.lessons.length, 0) ?? 0;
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

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={localStyles.content}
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
        <ErrorBanner error={mediaError} fallback="تعذر إكمال الطلب" onRetry={retryRecording} />
      ) : null}

      {detail ? (
        <>
          <View style={localStyles.hero}>
            <View style={localStyles.heroCopy}>
              <Text style={localStyles.eyebrow}>دورتك</Text>
              {detail.description ? (
                <Text style={localStyles.heroDescription} numberOfLines={3}>
                  {detail.description}
                </Text>
              ) : null}
              <View style={localStyles.heroMeta}>
                <Text style={localStyles.metaChip}>{detail.modules.length} وحدات</Text>
                <Text style={localStyles.metaChip}>{lessonCount} عناصر تعليمية</Text>
                {progress ? (
                  <Text style={localStyles.metaChip}>
                    {progress.completedLessons} من {progress.totalLessons} مكتمل
                  </Text>
                ) : null}
              </View>
            </View>
            {progress ? <ProgressRing progress={progress} /> : null}
          </View>

          {!allowed ? (
            <Banner
              tone="warning"
              message="هذه الدورة غير متاحة لحسابك حالياً. تواصل مع إدارة المدرسة إذا كنت بحاجة إلى الوصول."
            />
          ) : null}

          {upcomingSessions.length > 0 || recordedSessions.length > 0 ? (
            <View style={localStyles.section}>
              <SectionHeading icon="live" title="اللقاءات والتسجيلات" />
              {upcomingSessions.slice(0, 2).map((item) => (
                <View key={item.id} style={localStyles.sessionRow}>
                  <View style={localStyles.sessionIcon}>
                    <Icon name="live" size={20} color={colors.primary} />
                  </View>
                  <View style={localStyles.sessionCopy}>
                    <Text style={localStyles.sessionTitle} numberOfLines={1}>
                      {item.status === 'LIVE' ? 'اللقاء جارٍ الآن' : 'اللقاء القادم'}
                    </Text>
                    <Text style={styles.tiny}>{formatDate(item.scheduledAt)}</Text>
                    {item.instructor?.name ? (
                      <Text style={styles.tiny}>مع {item.instructor.name}</Text>
                    ) : null}
                    {item.status !== 'LIVE' ? (
                      <CountdownText scheduledAt={item.scheduledAt} />
                    ) : null}
                  </View>
                  {item.status === 'LIVE' && onJoinLive ? (
                    <AppButton
                      label="انضم"
                      icon="live"
                      onPress={() => void joinLive(item)}
                      style={localStyles.compactButton}
                    />
                  ) : (
                    <Badge status={item.status} />
                  )}
                </View>
              ))}
              {upcomingSessions.length > 2 ? (
                <Text style={localStyles.moreHint}>
                  و{upcomingSessions.length - 2} لقاءات أخرى في الجدول
                </Text>
              ) : null}

              {recordedSessions.slice(0, 2).map((item) => {
                const source = playback[item.id];
                const title = item.course?.title ?? 'تسجيل اللقاء';
                return (
                  <View key={item.id} style={{ gap: space.sm }}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`تشغيل ${title}`}
                      accessibilityHint={formatDate(item.scheduledAt)}
                      onPress={() => void playRecording(item.id)}
                      style={({ pressed }) => [
                        localStyles.sessionRow,
                        localStyles.sessionPress,
                        pressed && localStyles.pressed,
                      ]}
                    >
                      <View style={localStyles.sessionIcon}>
                        <Icon name="video" size={20} color={colors.primary} />
                      </View>
                      <View style={localStyles.sessionCopy}>
                        <Text style={localStyles.sessionTitle} numberOfLines={1}>
                          تسجيل اللقاء
                        </Text>
                        <Text style={styles.tiny}>{formatDate(item.scheduledAt)}</Text>
                      </View>
                      <Icon name={source?.url ? 'refresh' : 'play'} size={18} color={colors.primary} />
                    </Pressable>
                    {activeRecording === item.id && source?.url ? (
                      <>
                        <VideoPlayer
                          src={source.url}
                          title={title}
                          onRetry={() => void refreshRecording(item.id)}
                        />
                        <AppButton
                          label="إخفاء التسجيل"
                          variant="quiet"
                          onPress={() => setActiveRecording(null)}
                          style={localStyles.inlineAction}
                        />
                      </>
                    ) : null}
                  </View>
                );
              })}
              {recordedSessions.length > 2 ? (
                <Text style={localStyles.moreHint}>
                  و{recordedSessions.length - 2} تسجيلات أخرى
                </Text>
              ) : null}
            </View>
          ) : null}

          {detail.modules.length === 0 ? (
            <View style={localStyles.empty}>
              <GeometricCluster size={104} opacity={0.9} />
              <Text style={localStyles.emptyTitle}>لم يُضف المعلم محتوى لهذه الدورة بعد</Text>
              <Text style={styles.muted}>أعد تحديث الصفحة إذا كنت تتوقع وجود دروس.</Text>
              <AppButton
                label="تحديث الدورة"
                variant="quiet"
                onPress={() => {
                  void load(true);
                  void loadLive();
                }}
              />
            </View>
          ) : (
            <View style={localStyles.modules}>
              <Text style={localStyles.modulesTitle} accessibilityRole="header">
                محتوى الدورة
              </Text>
              {detail.modules.map((module, moduleIndex) => (
                <View
                  key={module.id}
                  style={[
                    localStyles.moduleBlock,
                    moduleIndex > 0 && localStyles.moduleDivider,
                  ]}
                >
                  <View style={localStyles.moduleHeader}>
                    <View style={localStyles.moduleNumber}>
                      <Text style={localStyles.moduleNumberText}>
                        {String(module.order + 1).padStart(2, '0')}
                      </Text>
                    </View>
                    <View style={localStyles.moduleCopy}>
                      <Text style={localStyles.moduleTitle}>{module.title}</Text>
                      <Text style={styles.tiny}>{module.lessons.length} عناصر تعليمية</Text>
                    </View>
                  </View>
                  {module.lessons.map((lesson) => (
                    <Pressable
                      key={lesson.id}
                      accessibilityRole="button"
                      accessibilityLabel={lesson.title}
                      accessibilityHint={`${lessonKindLabel(lesson)} — افتح الدرس`}
                      onPress={() => onOpenLesson(courseId, lesson.id)}
                      style={({ pressed }) => [
                        localStyles.lessonRow,
                        pressed && localStyles.pressed,
                      ]}
                      hitSlop={{ top: 2, bottom: 2, left: 2, right: 2 }}
                    >
                      <View style={localStyles.lessonIcon}>
                        <Icon name={lessonIcon(lesson)} size={20} color={colors.primary} />
                      </View>
                      <View style={localStyles.lessonCopy}>
                        <Text style={localStyles.lessonTitle} numberOfLines={2}>
                          {lesson.title}
                        </Text>
                        <Text style={styles.tiny}>
                          {lessonKindLabel(lesson)}
                          {lesson.kind === 'LESSON' && lesson.durationSeconds
                            ? ` · ${lesson.durationSeconds} ثانية`
                            : ''}
                        </Text>
                      </View>
                      <Icon name="forward" size={18} color={colors.muted} />
                    </Pressable>
                  ))}
                </View>
              ))}
            </View>
          )}
        </>
      ) : null}
      <View style={localStyles.footer} />
    </ScrollView>
  );
}

const localStyles = StyleSheet.create({
  content: {
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.xl,
    gap: space.lg,
  },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginBottom: space.xs,
  },
  sectionIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionHeadingText: {
    flex: 1,
    fontFamily: font.bold,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  hero: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    borderRadius: radius.hero,
    backgroundColor: colors.selected,
    padding: space.lg,
    minHeight: 148,
    overflow: 'hidden',
  },
  heroCopy: { flex: 1, gap: space.xs },
  eyebrow: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.primary,
    textAlign: 'right',
  },
  heroDescription: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.muted,
    textAlign: 'right',
  },
  heroMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
    gap: space.xs,
    marginTop: space.xs,
  },
  metaChip: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.primary,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    overflow: 'hidden',
  },
  progressRing: {
    width: 88,
    height: 88,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressRingCopy: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 0,
  },
  progressValue: {
    fontFamily: font.black,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '900',
    color: colors.primary,
    textAlign: 'center',
    writingDirection: 'ltr',
  },
  progressCaption: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'center',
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
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.neutral,
  },
  sessionPress: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: minTouch,
  },
  sessionIcon: {
    width: 40,
    height: 40,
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
  compactButton: { minHeight: 40, paddingHorizontal: space.md },
  inlineAction: { alignSelf: 'flex-start', marginBottom: space.sm },
  moreHint: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right',
    paddingTop: space.xs,
  },
  modules: { gap: space.sm },
  modulesTitle: {
    fontFamily: font.bold,
    fontSize: fontSize.section,
    lineHeight: lineHeight.section,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
    marginBottom: space.xs,
  },
  moduleBlock: { gap: space.xs },
  moduleDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.neutral,
    marginTop: space.md,
    paddingTop: space.md,
  },
  moduleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginBottom: space.xs,
  },
  moduleNumber: {
    width: 40,
    height: 40,
    borderRadius: radius.sm,
    backgroundColor: colors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moduleNumberText: {
    fontFamily: font.bold,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.primary,
    textAlign: 'center',
    writingDirection: 'ltr',
  },
  moduleCopy: { flex: 1, gap: 1 },
  moduleTitle: {
    fontFamily: font.bold,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  lessonRow: {
    minHeight: minTouch + 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.sm,
    paddingHorizontal: space.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.neutral,
  },
  lessonIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lessonCopy: { flex: 1, gap: 1 },
  lessonTitle: {
    fontFamily: font.bold,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  empty: {
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.xxl,
  },
  emptyTitle: {
    fontFamily: font.bold,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'center',
  },
  pressed: { opacity: 0.8 },
  footer: { height: space.lg },
});
