import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import {
  findNodeHandle,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
  type TextInputInstance,
} from 'react-native';
import { Text, TextInput } from '../components/ui/Typography';
import { emptyAnswer, type ActivityAnswer, type ActivityConfig } from '@alif/activities';
import * as DocumentPicker from 'expo-document-picker';
import type { DocumentPickerAsset } from 'expo-document-picker';
import { downloadAttachment } from '../api/attachments';
import { api, apiForm, formatDate, getLiveSessionToken, resolveVideoUrl } from '../api/client';
import { createRequestId } from '../api/deviceId';
import type {
  CourseAccess,
  CourseDetail,
  LivePlaybackSource,
  LiveSession,
  Paginated,
  QuizResult,
  RtcToken,
  Submission,
} from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { ActivityPlayer } from '../components/ActivityPlayer';
import { SignatureArt, SoftCube } from '../components/art/GeometricShapes';
import { LessonContent } from '../components/LessonContent';
import { Icon } from '../components/Icon';
import type { IconName } from '../components/icons';
import {
  AppButton,
  Badge,
  Banner,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  IconButton,
  SelectableOption,
} from '../components/ui';
import { DetailSkeleton } from '../components/ui/Skeleton';
import { colors, elevation, fontSize, lineHeight, minTouch, radius, space, styles } from '../theme';
import { VideoPlayer } from '../video/VideoPlayer';

type CourseLesson = CourseDetail['modules'][number]['lessons'][number];
type CourseModule = CourseDetail['modules'][number];

type PickedFile = { uri: string; name: string; size: number; type?: string | null };

const ALLOWED_FILE_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'image/*',
  'application/zip',
];

const formatAttachmentSize = (bytes: number): string =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

function deliverySourceLabel(session: LiveSession): string {
  return session.deliverySource === 'PLATFORM' ? 'مدرسو المنصة' : 'معلمو المدرسة';
}

/** Arabic countdown with explicit ASCII digits, independent of device locale. */
function countdownLabel(scheduledAt: string, now: number): string {
  const remaining = new Date(scheduledAt).getTime() - now;
  if (remaining <= 0) return 'يبدأ الآن';
  const totalSeconds = Math.floor(remaining / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts = [];
  if (days) parts.push(`${days} يوم`);
  if (hours) parts.push(`${hours} ساعة`);
  if (minutes) parts.push(`${minutes} دقيقة`);
  if (!days && !hours) parts.push(`${seconds} ثانية`);
  return `يبدأ بعد ${parts.join(' و')}`;
}

/** Keeps the once-per-second countdown local so course re-renders never remount players. */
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

function CourseOverview({ detail }: { detail: CourseDetail }): ReactElement {
  const lessonCount = detail.modules.reduce((total, module) => total + module.lessons.length, 0);
  return (
    <View style={localStyles.overview}>
      <View style={localStyles.overviewCopy}>
        <Text style={localStyles.eyebrow}>نظرة عامة</Text>
        {detail.description ? (
          <Text style={styles.text} numberOfLines={4}>
            {detail.description}
          </Text>
        ) : null}
        <View style={localStyles.overviewMeta}>
          <Text style={localStyles.metaChip}>{detail.modules.length} وحدات</Text>
          <Text style={localStyles.metaChip}>{lessonCount} عناصر تعليمية</Text>
        </View>
      </View>
      <SignatureArt width={96} style={localStyles.overviewArt} />
    </View>
  );
}

function ModuleSection({
  order,
  title,
  lessonCount,
  children,
}: {
  order: number;
  title: string;
  lessonCount: number;
  children: ReactElement[];
}): ReactElement {
  return (
    <View style={localStyles.moduleCard}>
      <View style={localStyles.moduleHeader}>
        <View style={localStyles.moduleIndex}>
          <Text style={localStyles.moduleIndexText}>{order + 1}</Text>
        </View>
        <View style={localStyles.moduleHeaderCopy}>
          <Text style={localStyles.moduleTitle}>{title}</Text>
          <Text style={styles.tiny}>{lessonCount} عناصر تعليمية</Text>
        </View>
        <SoftCube size={28} opacity={0.7} />
      </View>
      <View style={localStyles.moduleLessons}>{children}</View>
    </View>
  );
}

export function CourseDetailScreen({
  courseId,
  initialLessonId,
  onTitleChange,
  onJoinLive,
}: {
  courseId: string;
  initialLessonId?: string;
  onTitleChange?: (title: string) => void;
  onJoinLive?: (session: LiveSession, token: RtcToken) => void;
}) {
  const { me } = useAuth();
  const [detail, setDetail] = useState<CourseDetail | null>(null);
  const [allowed, setAllowed] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [openLesson, setOpenLesson] = useState<string | null>(initialLessonId ?? null);
  const [answers, setAnswers] = useState<Record<string, number | ActivityAnswer>>({});
  const [result, setResult] = useState<QuizResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingQuiz, setPendingQuiz] = useState<CourseLesson | null>(null);
  const [pendingResubmit, setPendingResubmit] = useState<CourseLesson | null>(null);
  const [submissions, setSubmissions] = useState<Record<string, Submission | null>>({});
  const [submissionText, setSubmissionText] = useState('');
  const [submissionFile, setSubmissionFile] = useState<PickedFile | null>(null);
  const [liveSessions, setLiveSessions] = useState<LiveSession[]>([]);
  const [playback, setPlayback] = useState<Record<string, LivePlaybackSource>>({});
  const [activeRecording, setActiveRecording] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const listRef = useRef<FlatList<CourseModule>>(null);
  const inputRef = useRef<TextInputInstance>(null);
  // One clock per quiz, captured when it is opened (also for deep links).
  const quizStartedAtRef = useRef<Record<string, string>>({});
  // Stable renderers keep FlatList from remounting mounted players when
  // unrelated screen state changes; the refs always hold the latest closures.
  const headerRef = useRef<() => ReactElement>(() => <></>);
  const renderLessonRef = useRef<(lesson: CourseLesson) => ReactElement>(() => <></>);
  const header = useCallback(() => headerRef.current(), []);
  const renderLesson = useCallback((lesson: CourseLesson) => renderLessonRef.current(lesson), []);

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
        setError(null);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [courseId, me?.globalRole, me?.schoolId, onTitleChange],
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

  useEffect(() => {
    if (!openLesson || !detail) return;
    const lesson = detail.modules
      .flatMap((module) => module.lessons)
      .find((item) => item.id === openLesson);
    if (lesson?.kind === 'QUIZ' && !quizStartedAtRef.current[lesson.id]) {
      quizStartedAtRef.current[lesson.id] = new Date().toISOString();
    }
  }, [openLesson, detail]);

  // Quiz and assignment lists open the course at a specific content item.
  useEffect(() => {
    setOpenLesson(initialLessonId ?? null);
    setResult(null);
    setSubmissionText('');
    setSubmissionFile(null);
  }, [courseId, initialLessonId]);

  const fail = (err: unknown, _fallback?: string) => {
    // The raw value is kept as technical detail; ErrorBanner renders safe copy.
    setSuccess('');
    setError(err);
  };

  const openItem = async (lesson: CourseLesson) => {
    const next = openLesson === lesson.id ? null : lesson.id;
    setOpenLesson(next);
    setResult(null);
    setSubmissionText('');
    setSubmissionFile(null);
    setError(null);
    setSuccess('');
    if (next && lesson.kind === 'QUIZ') {
      quizStartedAtRef.current[lesson.id] = new Date().toISOString();
    } else if (!next) {
      delete quizStartedAtRef.current[lesson.id];
    }
    if (next && lesson.kind === 'ASSIGNMENT') {
      try {
        const existing = await api<Submission | null>(`/library/lessons/${lesson.id}/submissions/me`);
        setSubmissions((current) => ({ ...current, [lesson.id]: existing }));
        setSubmissionText(existing?.text ?? '');
      } catch (err) {
        fail(err, 'تعذر تحميل التسليم');
      }
    }
  };

  const playRecording = async (sessionId: string, title: string) => {
    try {
      const source = await api<LivePlaybackSource>(`/live/sessions/${sessionId}/playback`);
      if (!source.url) throw new Error('لا يوجد تسجيل متاح لهذا اللقاء بعد');
      setPlayback((current) => ({ ...current, [sessionId]: source }));
      setActiveRecording(sessionId);
      setError(null);
      setSuccess('');
    } catch (err) {
      fail(err, `تعذر تشغيل ${title}`);
    }
  };

  const refreshRecording = async (sessionId: string, title: string) => {
    try {
      const source = await api<LivePlaybackSource>(
        `/live/sessions/${sessionId}/playback?refresh=1`,
      );
      if (!source.url) throw new Error('لا يوجد تسجيل متاح لهذا اللقاء بعد');
      setPlayback((current) => ({ ...current, [sessionId]: source }));
      setActiveRecording(sessionId);
      setError(null);
      setSuccess('');
    } catch (err) {
      fail(err, `تعذر تحديث ${title}`);
    }
  };

  const joinLive = async (session: LiveSession) => {
    if (!onJoinLive) return;
    try {
      const token = await getLiveSessionToken(session.id);
      onJoinLive(session, token);
      setError(null);
    } catch (err) {
      fail(err, 'تعذر الانضمام إلى اللقاء');
    }
  };

  const downloadLessonAttachment = async (attachment: CourseLesson['attachments'][number]) => {
    setDownloading(attachment.id);
    setError(null);
    try {
      await downloadAttachment(attachment);
      setSuccess(`تم تنزيل ${attachment.fileName}`);
    } catch (err) {
      fail(err, 'تعذر تنزيل المرفق');
    } finally {
      setDownloading(null);
    }
  };

  const submitQuiz = async (lesson: CourseLesson, force = false) => {
    const answered = lesson.questions.filter((question) => answers[question.id] != null).length;
    if (!force && answered < lesson.questions.length) {
      setPendingQuiz(lesson);
      return;
    }
    setSubmitting(true);
    setError(null);
    setSuccess('');
    const idempotencyKey = createRequestId();
    try {
      const graded = await api<QuizResult>(`/library/lessons/${lesson.id}/quiz/submit`, {
        method: 'POST',
        body: {
          answers: lesson.questions.map((question) => {
            const answer = answers[question.id];
            if (answer != null) return answer;
            const config = question.activityConfig as ActivityConfig | undefined;
            if (question.activityKind && config) return emptyAnswer(config.kind);
            return -1;
          }),
          startedAt: quizStartedAtRef.current[lesson.id] ?? new Date().toISOString(),
          idempotencyKey,
        },
      });
      setResult(graded);
      setPendingQuiz(null);
    } catch (err) {
      fail(err, 'تعذر تصحيح الاختبار');
    } finally {
      setSubmitting(false);
    }
  };

  const pickFile = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ALLOWED_FILE_TYPES,
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset: DocumentPickerAsset = picked.assets[0];
      setSubmissionFile({
        uri: asset.uri,
        name: asset.name,
        size: asset.size ?? 0,
        type: asset.mimeType,
      });
      setSuccess('');
    } catch (err) {
      fail(err, 'تعذر اختيار الملف');
    }
  };

  const submitAssignment = async (lesson: CourseLesson, force = false) => {
    if (submissions[lesson.id] && !force) {
      setPendingResubmit(lesson);
      return;
    }
    const hasText = Boolean(submissionText.trim());
    if (!hasText && !submissionFile) return;
    setSubmitting(true);
    setError(null);
    setSuccess('');
    try {
      const form = new FormData();
      if (hasText) form.append('text', submissionText.trim());
      if (submissionFile) {
        if (Platform.OS === 'web') {
          const blob = await fetch(submissionFile.uri).then((response) => response.blob());
          form.append('file', blob, submissionFile.name);
        } else {
          form.append('file', {
            uri: submissionFile.uri,
            name: submissionFile.name,
            type: submissionFile.type ?? 'application/octet-stream',
          } as unknown as Blob);
        }
      }
      const saved = await apiForm<Submission>(`/library/lessons/${lesson.id}/submissions`, form);
      setSubmissions((current) => ({ ...current, [lesson.id]: saved }));
      setSubmissionFile(null);
      setPendingResubmit(null);
      setSuccess(submissions[lesson.id] ? 'تم تحديث التسليم بنجاح' : 'تم إرسال التسليم بنجاح');
    } catch (err) {
      fail(err, 'تعذر إرسال التسليم');
    } finally {
      setSubmitting(false);
    }
  };

  const scrollFocusedFieldIntoView = () => {
    if (Platform.OS === 'web') return;
    const input = inputRef.current;
    const list = listRef.current;
    if (!input || !list) return;
    const listHandle = findNodeHandle(list);
    if (!listHandle) return;
    input.measureLayout(
      listHandle,
      (_x: number, y: number) => list.scrollToOffset({ offset: Math.max(0, y - 140), animated: true }),
      () => undefined,
    );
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
  const upcomingSessions = liveSessions
    .filter(
      (session) =>
        session.status !== 'CANCELLED' &&
        session.status !== 'ENDED' &&
        (session.status === 'LIVE' || new Date(session.scheduledAt).getTime() >= now),
    )
    .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
  const recordedSessions = liveSessions
    .filter((session) => session.status === 'ENDED' && session.hasRecording)
    .sort((a, b) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime());

  headerRef.current = () => (
    <>
      {error ? <ErrorBanner error={error} fallback="تعذر إكمال الطلب" onRetry={() => void load()} /> : null}
      {success && !error ? (
        <View accessible accessibilityLiveRegion="polite">
          <Banner tone="success" message={success} />
        </View>
      ) : null}

      {detail ? (
        <>
          <CourseOverview detail={detail} />
          {!allowed ? (
            <Banner
              tone="warning"
              message="لا تملك مدرستك ترخيصاً فعّالاً لهذه الدورة. قد لا تتمكن من فتح المحتوى."
            />
          ) : null}

          {upcomingSessions.length > 0 ? (
            <View style={localStyles.panel}>
              <SectionHeading icon="live" title="اللقاءات القادمة والجارية" />
              {upcomingSessions.map((session, index) => (
                <View
                  key={session.id}
                  style={[localStyles.sessionRow, index > 0 && localStyles.rowDivider]}
                >
                  <View style={localStyles.sessionTop}>
                    <View style={localStyles.sessionTitleWrap}>
                      <Text style={localStyles.sessionTitle} numberOfLines={2}>
                        {session.course?.title ?? 'لقاء مباشر'}
                      </Text>
                      <Text style={styles.muted}>{formatDate(session.scheduledAt)}</Text>
                    </View>
                    <Badge status={session.status} icon />
                  </View>
                  <View style={localStyles.metaLine}>
                    <Icon name="clock" size={14} color={colors.muted} />
                    <Text style={styles.tiny}>
                      {session.status === 'LIVE' ? 'اللقاء جارٍ الآن' : <CountdownText scheduledAt={session.scheduledAt} />}
                    </Text>
                  </View>
                  <View style={localStyles.metaLine}>
                    <Icon name="profile" size={14} color={colors.muted} />
                    <Text style={styles.tiny}>
                      المدرس: {session.instructor?.name ?? '—'} · المدرسة:{' '}
                      {session.school?.name ?? '—'}
                    </Text>
                  </View>
                  {session.instructor?.specializations.length ? (
                    <Text style={styles.tiny}>
                      تخصص المدرس: {session.instructor.specializations.join('، ')}
                    </Text>
                  ) : null}
                  <Text style={styles.tiny}>
                    المصدر: {deliverySourceLabel(session)}
                    {session.deliveryException ? ' · استثناء' : ''}
                  </Text>
                  {session.status === 'LIVE' && onJoinLive ? (
                    <AppButton label="انضم إلى اللقاء" icon="live" onPress={() => void joinLive(session)} />
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}

          {recordedSessions.length > 0 ? (
            <View style={localStyles.panel}>
              <SectionHeading icon="video" title="سجل تسجيلات اللقاءات" />
              {recordedSessions.map((session, index) => {
                const source = playback[session.id];
                const recordingTitle = session.course?.title ?? 'تسجيل اللقاء';
                return (
                  <View
                    key={session.id}
                    style={[localStyles.sessionRow, index > 0 && localStyles.rowDivider]}
                  >
                    <View style={localStyles.sessionTop}>
                      <View style={localStyles.sessionTitleWrap}>
                        <Text style={localStyles.sessionTitle} numberOfLines={2}>
                          تسجيل اللقاء · {formatDate(session.scheduledAt)}
                        </Text>
                        <Text style={styles.tiny}>
                          {recordingTitle} · المدرس: {session.instructor?.name ?? '—'}
                        </Text>
                      </View>
                      <Badge status="AVAILABLE" label="متاح" icon />
                    </View>
                    <Text style={styles.tiny}>
                      تخصص: {session.school?.name ?? '—'} · المصدر:{' '}
                      {deliverySourceLabel(session)}
                    </Text>
                    <View style={localStyles.sessionActions}>
                      <AppButton
                        label={source?.url ? 'إعادة تشغيل التسجيل' : 'تشغيل التسجيل'}
                        variant="secondary"
                        icon="play"
                        onPress={() => void playRecording(session.id, recordingTitle)}
                      />
                      {activeRecording === session.id && source?.url ? (
                        <IconButton
                          icon="close"
                          label="إخفاء التسجيل"
                          onPress={() => setActiveRecording(null)}
                        />
                      ) : null}
                    </View>
                    {/* Only the selected recording mounts a player. */}
                    {activeRecording === session.id && source?.url ? (
                      <VideoPlayer
                        src={source.url}
                        title={recordingTitle}
                        onRetry={() => void refreshRecording(session.id, recordingTitle)}
                      />
                    ) : null}
                  </View>
                );
              })}
            </View>
          ) : null}
        </>
      ) : null}

      {detail?.modules.length === 0 ? (
        <EmptyState
          icon="course"
          title="لا توجد وحدات بعد"
          reason="لم يضف المعلم محتوى إلى هذه الدورة حتى الآن."
          actionLabel="تحديث الدورة"
          onAction={() => void load(true)}
        />
      ) : null}
    </>
  );

  renderLessonRef.current = (lesson: CourseLesson) => {
    const isOpen = openLesson === lesson.id;
    const videoUrl = lesson.kind === 'LESSON' ? resolveVideoUrl(lesson.videoUrl) : null;
    const submission = submissions[lesson.id];
    const liveSessionId = lesson.liveSessionId;
    const linkedSession = liveSessions.find((session) => session.id === liveSessionId);
    const recordingSource = liveSessionId ? playback[liveSessionId] : undefined;
    const answered = lesson.questions.filter((question) => answers[question.id] != null).length;
    const hasSubmission = Boolean(submissionText.trim()) || Boolean(submissionFile);

    return (
      <View key={lesson.id} style={{ gap: space.sm }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={lesson.title}
          accessibilityHint={`${lessonKindLabel(lesson)} — ${isOpen ? 'إغلاق التفاصيل' : 'فتح التفاصيل'}`}
          accessibilityState={{ expanded: isOpen }}
          onPress={() => void openItem(lesson)}
          style={({ pressed }) => [
            localStyles.lessonHeader,
            isOpen && localStyles.lessonHeaderOpen,
            pressed && { opacity: 0.8 },
          ]}
          hitSlop={{ top: 2, bottom: 2, left: 2, right: 2 }}
        >
          <View style={localStyles.lessonIconWrap}>
            <Icon name={lessonIcon(lesson)} size={20} color={colors.primary} />
          </View>
          <View style={localStyles.lessonHeaderCopy}>
            <Text style={localStyles.lessonTitle}>{lesson.title}</Text>
            <Text style={styles.tiny}>
              {lessonKindLabel(lesson)}
              {lesson.kind === 'LESSON' && lesson.durationSeconds
                ? ` · ${lesson.durationSeconds} ثانية`
                : ''}
            </Text>
          </View>
          <Icon name={isOpen ? 'chevronUp' : 'chevronDown'} size={18} color={colors.primary} />
        </Pressable>

        {isOpen ? (
          <View style={localStyles.lessonBody}>
            {lesson.kind === 'LESSON' ? (
              <>
                {lesson.type === 'LIVE' ? (
                  <View style={localStyles.workPanel}>
                    <SectionHeading icon="live" title="لقاء مباشر" />
                    <Text style={styles.tiny}>
                      {linkedSession
                        ? `موعد اللقاء: ${formatDate(linkedSession.scheduledAt)}`
                        : 'موعد اللقاء غير متاح'}
                    </Text>
                    {linkedSession ? (
                      <>
                        <Badge status={linkedSession.status} icon />
                        <Text style={styles.tiny}>
                          المدرس: {linkedSession.instructor?.name ?? '—'} · المصدر:{' '}
                          {deliverySourceLabel(linkedSession)}
                        </Text>
                      </>
                    ) : null}
                    {linkedSession?.status === 'LIVE' && onJoinLive ? (
                      <AppButton label="انضم إلى اللقاء" icon="live" onPress={() => void joinLive(linkedSession)} />
                    ) : linkedSession ? (
                      <CountdownText scheduledAt={linkedSession.scheduledAt} />
                    ) : null}
                  </View>
                ) : lesson.type === 'LIVE_RECORDING' ? (
                  <View style={localStyles.workPanel}>
                    <SectionHeading icon="video" title="تسجيل اللقاء" />
                    <Text style={styles.tiny}>
                      {linkedSession
                        ? `تاريخ اللقاء: ${formatDate(linkedSession.scheduledAt)}`
                        : 'تسجيل لقاء سابق'}
                    </Text>
                    {liveSessionId ? (
                      <AppButton
                        label={recordingSource?.url ? 'إعادة تشغيل التسجيل' : 'تشغيل التسجيل'}
                        variant="secondary"
                        icon="play"
                        onPress={() => void playRecording(liveSessionId, lesson.title)}
                      />
                    ) : null}
                    {recordingSource?.url && liveSessionId ? (
                      <VideoPlayer
                        src={recordingSource.url}
                        title={lesson.title}
                        onRetry={() => void refreshRecording(liveSessionId, lesson.title)}
                      />
                    ) : null}
                  </View>
                ) : (
                  <>
                    {lesson.type !== 'TEXT' && videoUrl ? (
                      <VideoPlayer src={videoUrl} title={lesson.title} />
                    ) : null}
                    {lesson.type !== 'TEXT' && !videoUrl ? (
                      <Text style={styles.tiny}>لا يوجد ملف فيديو مرتبط بهذا الدرس بعد.</Text>
                    ) : null}
                    <LessonContent html={lesson.content} />
                  </>
                )}
                {lesson.type !== 'LIVE_RECORDING' && lesson.attachments.length > 0 ? (
                  <View style={localStyles.workPanel}>
                    <SectionHeading icon="attach" title="مرفقات الدرس" />
                    {lesson.attachments.map((attachment) => (
                      <Pressable
                        key={attachment.id}
                        accessibilityRole="button"
                        accessibilityLabel={`تنزيل ${attachment.fileName}`}
                        accessibilityHint={formatAttachmentSize(attachment.sizeBytes)}
                        onPress={() => void downloadLessonAttachment(attachment)}
                        style={({ pressed }) => [localStyles.attachmentRow, pressed && localStyles.pressed]}
                      >
                        <View style={styles.row}>
                          <View style={localStyles.attachmentIconWrap}>
                            <Icon name="document" size={20} color={colors.primary} />
                          </View>
                          <View style={localStyles.attachmentCopy}>
                            <Text style={localStyles.attachmentName} numberOfLines={1}>
                              {attachment.fileName}
                            </Text>
                            <Text style={styles.tiny}>
                              {downloading === attachment.id
                                ? 'جارٍ التنزيل...'
                                : formatAttachmentSize(attachment.sizeBytes)}
                            </Text>
                          </View>
                          <Icon name="refresh" size={18} color={colors.primary} />
                        </View>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </>
            ) : null}

            {lesson.activityKind && lesson.activityConfig ? (
              <ActivityPlayer lesson={lesson} />
            ) : null}
            {!lesson.activityKind && lesson.kind === 'QUIZ' ? (
              <View style={localStyles.workPanel}>
                <SectionHeading icon="quiz" title="اختبار الدرس" />
                <LessonContent html={lesson.content} />
                {lesson.questions.length === 0 ? (
                  <EmptyState icon="quiz" title="لا توجد أسئلة" reason="لم يضف المعلم أسئلة إلى هذا الاختبار بعد." />
                ) : null}
                {lesson.questions.map((question, index) => (
                  <View key={question.id} style={localStyles.questionBlock}>
                    <Text style={localStyles.questionPrompt}>
                      {index + 1}. {question.prompt}
                    </Text>
                    {question.activityKind && question.activityConfig ? (
                      <ActivityPlayer
                        question={question}
                        initialAnswer={
                          typeof answers[question.id] === 'object'
                            ? (answers[question.id] as ActivityAnswer)
                            : undefined
                        }
                        onAnswerChange={(answer) =>
                          setAnswers((current) => ({ ...current, [question.id]: answer }))
                        }
                      />
                    ) : (
                      question.options.map((option, optionIndex) => (
                        <SelectableOption
                          key={optionIndex}
                          label={option}
                          selected={answers[question.id] === optionIndex}
                          onPress={() =>
                            setAnswers((current) => ({ ...current, [question.id]: optionIndex }))
                          }
                          role="radio"
                          hint={`الخيار ${optionIndex + 1} من السؤال ${index + 1}`}
                        />
                      ))
                    )}
                  </View>
                ))}
                {lesson.questions.length > 0 ? (
                  <>
                    <Text
                      style={localStyles.answerStatus}
                      accessibilityLiveRegion="polite"
                    >
                      تمت الإجابة عن {answered} من {lesson.questions.length}
                      {answered < lesson.questions.length ? ' — تبقى أسئلة دون إجابة' : ''}
                    </Text>
                    <AppButton
                      label="إرسال الإجابات"
                      icon="send"
                      busy={submitting}
                      onPress={() => void submitQuiz(lesson)}
                    />
                  </>
                ) : null}
                {result ? (
                  <View accessible accessibilityLiveRegion="polite">
                    <Banner
                      tone="success"
                      message={`نتيجتك: ${result.correctAnswers} من ${result.totalQuestions} (${result.scorePercent}٪) — ${result.earnedPoints} / ${result.totalPoints} نقطة`}
                    />
                  </View>
                ) : null}
              </View>
            ) : null}

            {lesson.kind === 'ASSIGNMENT' ? (
              <View style={localStyles.workPanel}>
                <SectionHeading icon="assignment" title="التكليف" />
                <LessonContent html={lesson.instructions ?? lesson.content} />
                {lesson.dueAt ? (
                  <View style={localStyles.metaLine}>
                    <Icon name="clock" size={14} color={colors.muted} />
                    <Text style={styles.tiny}>موعد التسليم: {formatDate(lesson.dueAt)}</Text>
                  </View>
                ) : null}
                {submission ? (
                  <Banner
                    tone={submission.status === 'GRADED' ? 'success' : 'info'}
                    message={
                      submission.status === 'GRADED'
                        ? `درجتك: ${submission.points ?? 0}${lesson.maxPoints ? ` / ${lesson.maxPoints}` : ''}`
                        : 'تم استلام تسليمك وهو قيد المراجعة'
                    }
                  />
                ) : null}
                {submission?.feedback ? (
                  <Text style={styles.text}>ملاحظة المعلم: {submission.feedback}</Text>
                ) : null}
                {submission?.fileName ? (
                  <Text style={styles.tiny}>الملف: {submission.fileName}</Text>
                ) : null}

                {lesson.submissionType !== 'FILE' ? (
                  <TextInput
                    ref={inputRef}
                    style={[styles.input, localStyles.assignmentInput]}
                    multiline
                    placeholder="اكتب إجابتك هنا"
                    placeholderTextColor={colors.muted}
                    accessibilityLabel="نص التسليم"
                    returnKeyType="done"
                    blurOnSubmit
                    value={submissionText}
                    onChangeText={(value) => {
                      setSubmissionText(value);
                      setSuccess('');
                    }}
                    onFocus={scrollFocusedFieldIntoView}
                  />
                ) : null}
                {lesson.submissionType !== 'TEXT' ? (
                  <>
                    <AppButton
                      label="اختر ملفاً"
                      variant="secondary"
                      icon="attach"
                      hint="PDF أو Word أو نص أو صورة أو ZIP"
                      onPress={() => void pickFile()}
                    />
                    {submissionFile ? (
                      <View style={localStyles.fileChip} accessible accessibilityLabel={`الملف المختار: ${submissionFile.name}`}>
                        <Icon name="document" size={18} color={colors.primary} />
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={styles.text} numberOfLines={1}>{submissionFile.name}</Text>
                          <Text style={styles.tiny}>{formatAttachmentSize(submissionFile.size)}</Text>
                        </View>
                        <IconButton
                          icon="close"
                          label="إزالة الملف المختار"
                          tone="danger"
                          onPress={() => setSubmissionFile(null)}
                        />
                      </View>
                    ) : null}
                  </>
                ) : null}
                <AppButton
                  label={submission ? 'تحديث التسليم' : 'إرسال التسليم'}
                  icon="send"
                  busy={submitting}
                  disabled={!hasSubmission}
                  hint={!hasSubmission ? 'اكتب إجابة أو اختر ملفاً أولاً' : undefined}
                  onPress={() => void submitAssignment(lesson)}
                />
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <FlatList
        ref={listRef}
        style={styles.screen}
        contentContainerStyle={styles.container}
        data={detail?.modules ?? []}
        keyExtractor={(module) => module.id}
        extraData={{
          error,
          success,
          detail,
          allowed,
          liveSessions,
          playback,
          activeRecording,
          openLesson,
          answers,
          submissions,
          result,
          submissionText,
          submissionFile,
          downloading,
          submitting,
        }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />
        }
        ListHeaderComponent={header}
        renderItem={({ item: module }) => (
          <ModuleSection
            order={module.order}
            title={module.title}
            lessonCount={module.lessons.length}
          >
            {module.lessons.map(renderLesson)}
          </ModuleSection>
        )}
        ListFooterComponent={<View style={localStyles.footer} />}
      />

      <ConfirmDialog
        visible={Boolean(pendingQuiz)}
        title="إجابات ناقصة"
        message="لم تجب عن جميع أسئلة الاختبار. يمكنك العودة للإجابة أو الإرسال كما هو."
        consequence="ستُحتسب الأسئلة غير المُجابة خاطئة."
        destructive={false}
        confirmLabel="إرسال كما هو"
        cancelLabel="العودة للإجابة"
        busy={submitting}
        onConfirm={() => {
          const lesson = pendingQuiz;
          setPendingQuiz(null);
          if (lesson) void submitQuiz(lesson, true);
        }}
        onCancel={() => setPendingQuiz(null)}
      />

      <ConfirmDialog
        visible={Boolean(pendingResubmit)}
        title="تحديث التسليم؟"
        message="سيحل هذا التسليم محل تسليمك الحالي."
        consequence="لا يمكنك استعادة التسليم السابق بعد التحديث."
        confirmLabel="تحديث التسليم"
        busy={submitting}
        onConfirm={() => {
          const lesson = pendingResubmit;
          setPendingResubmit(null);
          if (lesson) void submitAssignment(lesson, true);
        }}
        onCancel={() => setPendingResubmit(null)}
      />
    </KeyboardAvoidingView>
  );
}

const localStyles = StyleSheet.create({
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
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
    fontFamily: styles.title.fontFamily,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  overview: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.neutral,
    padding: space.lg,
    ...elevation.soft,
  },
  overviewCopy: {
    flex: 1,
    gap: space.sm,
  },
  eyebrow: {
    fontFamily: styles.badgeText.fontFamily,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    fontWeight: '500',
    color: colors.primary,
    textAlign: 'right',
  },
  overviewMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
    gap: space.xs,
    marginTop: space.xs,
  },
  metaChip: {
    fontFamily: styles.badgeText.fontFamily,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.primary,
    backgroundColor: colors.selected,
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    overflow: 'hidden',
  },
  overviewArt: { marginTop: 4 },
  moduleCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.neutral,
    padding: space.lg,
    gap: space.md,
    ...elevation.soft,
  },
  moduleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingBottom: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.neutral,
  },
  moduleIndex: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moduleIndexText: {
    fontFamily: styles.title.fontFamily,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: '700',
    color: colors.primary,
  },
  moduleHeaderCopy: { flex: 1, gap: 2 },
  moduleTitle: {
    fontFamily: styles.title.fontFamily,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  moduleLessons: { gap: space.md },
  panel: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.neutral,
    padding: space.lg,
    gap: space.sm,
    ...elevation.soft,
  },
  sessionRow: { gap: space.sm },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.neutral,
    marginTop: space.xs,
    paddingTop: space.md,
  },
  sessionTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  sessionTitleWrap: { flex: 1, gap: space.xs },
  sessionTitle: {
    fontFamily: styles.title.fontFamily,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  sessionActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: space.sm,
    marginTop: space.xs,
  },
  workPanel: {
    backgroundColor: colors.soft,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.neutral,
    padding: space.md,
    gap: space.sm,
  },
  lessonHeader: {
    minHeight: minTouch,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.neutral,
    backgroundColor: colors.surface,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  lessonHeaderOpen: {
    borderColor: colors.primary,
    backgroundColor: colors.selected,
    ...elevation.soft,
  },
  lessonIconWrap: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lessonHeaderCopy: { flex: 1, gap: 2 },
  lessonTitle: {
    fontFamily: styles.title.fontFamily,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  lessonBody: { gap: space.md, paddingHorizontal: space.xs },
  attachmentRow: {
    minHeight: minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.neutral,
    paddingHorizontal: space.sm,
    paddingVertical: space.sm,
  },
  attachmentIconWrap: {
    width: 40,
    height: 40,
    borderRadius: radius.sm,
    backgroundColor: colors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachmentCopy: { flex: 1, gap: 2 },
  attachmentName: {
    fontFamily: styles.title.fontFamily,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  pressed: { opacity: 0.8 },
  questionBlock: {
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.neutral,
    padding: space.md,
  },
  questionPrompt: {
    fontFamily: styles.text.fontFamily,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    color: colors.text,
    textAlign: 'right',
  },
  answerStatus: {
    fontFamily: styles.badgeText.fontFamily,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.primary,
    textAlign: 'right',
  },
  assignmentInput: { minHeight: 110, height: 110, backgroundColor: colors.surface },
  fileChip: {
    minHeight: minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderWidth: 1,
    borderColor: colors.neutral,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  footer: { height: space.xl },
});
