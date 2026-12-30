import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ElementRef,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  findNodeHandle,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type TextInputInstance,
} from 'react-native';
import { Text } from '../components/ui/Typography';
import { emptyAnswer, type ActivityAnswer, type ActivityConfig } from '@alif/activities';
import * as DocumentPicker from 'expo-document-picker';
import type { DocumentPickerAsset } from 'expo-document-picker';
import { downloadAttachment } from '../api/attachments';
import { api, apiForm, formatDate, getLiveSessionToken, resolveVideoUrl } from '../api/client';
import { createRequestId } from '../api/deviceId';
import { formatDurationSeconds, formatScheduleDateTime } from '../api/schedule';
import type {
  Achievement,
  CourseDetail,
  LivePlaybackSource,
  LiveSession,
  Paginated,
  QuizResult,
  RtcToken,
  Submission,
} from '../api/types';
import { LabeledInput } from '../components/activities/ActivityControls';
import { useReducedMotion } from '../components/ui/motion';
import { isCompleteAnswer } from '../components/activities/answerCompleteness';
import { ActivityPlayer } from '../components/ActivityPlayer';
import { LessonContent } from '../components/LessonContent';
import { CountdownText } from '../components/course/CountdownText';
import { lessonKindLabel, lessonTitle, type CourseLesson } from '../components/course/lessonMeta';
import { Icon } from '../components/Icon';
import type { IconName } from '../components/icons';
import {
  AchievementBottomSheet,
  AppButton,
  Badge,
  Banner,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  IconButton,
  QuizResultSheet,
  SelectableOption,
  type AchievementEvent,
} from '../components/ui';
import { SectionHeading } from '../components/ui/SectionHeading';
import type { StatusArtworkState } from '../components/ui/StatusArtwork';
import { LearningPosition } from '../components/ui/LearningFeedback';
import { ProgressBar } from '../components/ui/Progress';
import { DetailSkeleton } from '../components/ui/Skeleton';
import { VideoPlayer } from '../video/VideoPlayer';
import { colors, font, fontSize, lineHeight, minTouch, radius, space, styles } from '../theme';
import { centeredContent, useResponsive } from '../hooks/useResponsive';
import { statusInfo } from '../theme/status';
type PickedFile = { uri: string; name: string; size: number; type?: string | null };
type QueuedAchievements = {
  items: Achievement[];
  event: AchievementEvent;
  status: StatusArtworkState;
};
type ScrollViewRef = ElementRef<typeof ScrollView>;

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

function ContentSection({
  icon,
  title,
  children,
}: {
  icon: IconName;
  title: string;
  children: ReactNode;
}): ReactElement {
  return (
    <View style={localStyles.section}>
      <SectionHeading icon={icon} title={title} />
      <View style={localStyles.sectionBody}>{children}</View>
    </View>
  );
}

export function LessonScreen({
  courseId,
  lessonId,
  onTitleChange,
  onJoinLive,
  onNavigateLesson,
}: {
  courseId: string;
  lessonId: string;
  onTitleChange?: (title: string) => void;
  onJoinLive?: (session: LiveSession, token: RtcToken) => void;
  onNavigateLesson?: (lessonId: string) => void;
}) {
  const reducedMotion = useReducedMotion();
  const r = useResponsive();
  const [completionSaved, setCompletionSaved] = useState(false);
  const [lessonCompletionSaved, setLessonCompletionSaved] = useState(false);
  const [completionBusy, setCompletionBusy] = useState(false);
  const [newAchievements, setNewAchievements] = useState<Achievement[]>([]);
  const [achievementsOpen, setAchievementsOpen] = useState(false);
  const [achievementEvent, setAchievementEvent] = useState<AchievementEvent>('lesson');
  const [achievementStatus, setAchievementStatus] = useState<StatusArtworkState>('success');
  const [detail, setDetail] = useState<CourseDetail | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [mediaError, setMediaError] = useState<unknown>(null);
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [liveSessions, setLiveSessions] = useState<LiveSession[]>([]);
  const [playback, setPlayback] = useState<Record<string, LivePlaybackSource>>({});
  const [recordingLoading, setRecordingLoading] = useState(false);
  const [answers, setAnswers] = useState<Record<string, number | ActivityAnswer>>({});
  const [result, setResult] = useState<QuizResult | null>(null);
  const [resultOpen, setResultOpen] = useState(false);
  const [quizRevision, setQuizRevision] = useState(0);
  const [queuedAchievements, setQueuedAchievements] = useState<QueuedAchievements | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingQuiz, setPendingQuiz] = useState<CourseLesson | null>(null);
  const [pendingResubmit, setPendingResubmit] = useState<CourseLesson | null>(null);
  const [submission, setSubmission] = useState<Submission | null>(null);
  const [submissionText, setSubmissionText] = useState('');
  const [submissionFile, setSubmissionFile] = useState<PickedFile | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const inputRef = useRef<TextInputInstance>(null);
  const scrollRef = useRef<ScrollViewRef>(null);
  // One clock per quiz, captured when the lesson opens.
  const quizStartedAtRef = useRef<Record<string, string>>({});

  const lesson = detail?.modules
    .flatMap((module) => module.lessons)
    .find((item) => item.id === lessonId) ?? null;
  const orderedLessons = detail?.modules.flatMap(module => module.lessons) ?? [];
  const lessonPosition = orderedLessons.findIndex(item => item.id === lessonId) + 1;
  const moduleTitle = detail?.modules.find((module) =>
    module.lessons.some((item) => item.id === lessonId),
  )?.title;

  const load = useCallback(
    async (refresh = false) => {
      if (refresh) setRefreshing(true);
      else setLoading(true);
      try {
        const course = await api<CourseDetail>(`/library/courses/${courseId}`);
        setDetail(course);
        const item = course.modules
          .flatMap((module) => module.lessons)
          .find((candidate) => candidate.id === lessonId);
        if (item) onTitleChange?.(lessonTitle(item));
        setError(null);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [courseId, lessonId, onTitleChange],
  );

  const loadLive = useCallback(async () => {
    try {
      const page = await api<Paginated<LiveSession>>(
        `/live/sessions?courseId=${encodeURIComponent(courseId)}&page=1&pageSize=100`,
      );
      setLiveSessions(page.items);
    } catch {
      setLiveSessions([]);
    }
  }, [courseId]);

  const announceAchievements = useCallback((
    items: Achievement[],
    event: AchievementEvent,
    status: StatusArtworkState = 'success',
  ) => {
    if (items.length === 0) return;
    setNewAchievements(items);
    setAchievementEvent(event);
    setAchievementStatus(status);
    setAchievementsOpen(true);
  }, []);

  useEffect(() => {
    void load();
    void loadLive();
  }, [load, loadLive]);

  useEffect(() => {
    setAnswers({});
    setResult(null);
    setResultOpen(false);
    setQuizRevision(0);
    setQueuedAchievements(null);
    setCompletionSaved(false);
    setLessonCompletionSaved(false);
    setNewAchievements([]);
    setAchievementsOpen(false);
    setAchievementEvent('lesson');
    setAchievementStatus('success');
    setSubmission(null);
    setSubmissionText('');
    setSubmissionFile(null);
    setSuccess('');
    setError(null);
    setMediaError(null);
    setRecordingLoading(false);
    delete quizStartedAtRef.current[lessonId];
  }, [courseId, lessonId]);

  useEffect(() => {
    if (!lesson || lesson.kind !== 'QUIZ') return;
    if (!quizStartedAtRef.current[lesson.id]) {
      quizStartedAtRef.current[lesson.id] = new Date().toISOString();
    }
  }, [lesson]);

  // A submitted quiz stays submitted after the sheet closes or the lesson reopens.
  useEffect(() => {
    if (!lesson || lesson.kind !== 'QUIZ' || lesson.activityKind) return;
    let active = true;
    void api<QuizResult | null>(`/library/lessons/${lesson.id}/quiz/result`)
      .then((latest) => {
        if (active && latest) setResult(latest);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [lesson?.id, lesson?.kind, lesson?.activityKind]);

  useEffect(() => {
    if (!lesson || lesson.kind !== 'ASSIGNMENT') return;
    let active = true;
    void api<Submission | null>(`/library/lessons/${lesson.id}/submissions/me`)
      .then((existing) => {
        if (!active) return;
        setSubmission(existing);
        setSubmissionText(existing?.text ?? '');
      })
      .catch((err) => {
        if (active) setError(err);
      });
    return () => {
      active = false;
    };
  }, [lesson?.id, lesson?.kind]);

  const fail = (err: unknown) => {
    setSuccess('');
    setError(err);
  };

  const joinLive = async (session: LiveSession) => {
    if (!onJoinLive) return;
    try {
      const token = await getLiveSessionToken(session.id);
      setMediaError(null);
      onJoinLive(session, token);
    } catch (err) {
      setMediaError(err);
    }
  };

  const loadRecording = useCallback(async (sessionId: string, refresh = false) => {
    setRecordingLoading(true);
    try {
      const source = await api<LivePlaybackSource>(
        `/live/sessions/${sessionId}/playback${refresh ? '?refresh=1' : ''}`,
      );
      if (!source.url) throw new Error('لا يوجد تسجيل متاح لهذا اللقاء بعد');
      setPlayback((current) => ({ ...current, [sessionId]: source }));
      setMediaError(null);
    } catch (err) {
      setMediaError(err);
    } finally {
      setRecordingLoading(false);
    }
  }, []);

  useEffect(() => {
    const sessionId = lesson?.liveSessionId;
    if (!lesson || lesson.type !== 'LIVE_RECORDING' || !sessionId) return;
    void loadRecording(sessionId);
  }, [lesson?.id, lesson?.type, lesson?.liveSessionId, loadRecording]);

  const downloadLessonAttachment = async (
    attachment: CourseLesson['attachments'][number],
  ) => {
    setDownloading(attachment.id);
    setError(null);
    try {
      await downloadAttachment(attachment);
      setSuccess(`تم تنزيل ${attachment.fileName}`);
    } catch (err) {
      fail(err);
    } finally {
      setDownloading(null);
    }
  };

  const submitQuiz = async (force = false) => {
    if (!lesson || submitting || result) return;
    const answered = lesson.questions.filter((question) => isCompleteAnswer(answers[question.id], question.activityKind ? question.activityConfig as ActivityConfig : null, question.options.length)).length;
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
      setResultOpen(true);
      setCompletionSaved(true);
      setQueuedAchievements(
        graded.achievements?.length
          ? {
              items: graded.achievements,
              event: 'quiz',
              status: graded.resultStatus === 'PENDING' ? 'pending'
                : graded.resultStatus === 'GRADED' ? 'passed'
                  : graded.resultStatus === 'UNANSWERED' || graded.resultStatus === 'INVALID' ? 'retry'
                    : 'success',
            }
          : null,
      );
      setPendingQuiz(null);
    } catch (err) {
      fail(err);
    } finally {
      setSubmitting(false);
    }
  };

  const closeQuizResult = () => {
    setResultOpen(false);
    if (queuedAchievements) {
      announceAchievements(queuedAchievements.items, queuedAchievements.event, queuedAchievements.status);
      setQueuedAchievements(null);
    }
  };

  const continueLearning = () => {
    closeQuizResult();
    if (lessonPosition > 0 && lessonPosition < orderedLessons.length) {
      onNavigateLesson?.(orderedLessons[lessonPosition].id);
    }
  };

  const retryQuiz = () => {
    if (!lesson) return;
    setResult(null);
    setResultOpen(false);
    setQueuedAchievements(null);
    setAnswers({});
    setSubmitting(false);
    setPendingQuiz(null);
    setError(null);
    setSuccess('');
    quizStartedAtRef.current[lesson.id] = new Date().toISOString();
    setQuizRevision((value) => value + 1);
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
      fail(err);
    }
  };

  const submitAssignment = async (force = false) => {
    if (!lesson) return;
    if (submission && !force) {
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
      setSubmission(saved);
      setCompletionSaved(true);
      announceAchievements(saved.achievements ?? [], 'assignment', 'pending');
      setSubmissionFile(null);
      setPendingResubmit(null);
      setSuccess(submission ? 'تم تحديث التسليم بنجاح' : 'تم إرسال التسليم بنجاح');
    } catch (err) {
      fail(err);
    } finally {
      setSubmitting(false);
    }
  };

  const completeLesson = async () => {
    if (!lesson || completionBusy || completionSaved) return;
    setCompletionBusy(true);
    setError(null);
    try {
      const completed = await api<{ lessonId: string; achievements: Achievement[] }>(
        `/library/lessons/${lesson.id}/complete`,
        { method: 'POST' },
      );
      setCompletionSaved(true);
      setLessonCompletionSaved(true);
      announceAchievements(completed.achievements, 'lesson');
    } catch (err) {
      fail(err);
    } finally {
      setCompletionBusy(false);
    }
  };

  const scrollFocusedFieldIntoView = () => {
    if (Platform.OS === 'web') return;
    const input = inputRef.current;
    const scroll = scrollRef.current;
    if (!input || !scroll) return;
    const scrollHandle = findNodeHandle(scroll);
    if (!scrollHandle) return;
    input.measureLayout(
      scrollHandle,
      (_x: number, y: number) => scroll.scrollTo({ y: Math.max(0, y - 140), animated: !reducedMotion }),
      () => undefined,
    );
  };

  if (loading && !detail) {
    return (
      <View style={styles.screen}>
        <View style={[styles.container, r.content, !r.compact && centeredContent(800)]}>
          <DetailSkeleton rows={5} />
        </View>
      </View>
    );
  }

  const videoUrl = lesson?.kind === 'LESSON' ? resolveVideoUrl(lesson.videoUrl) : null;
  const linkedSession = lesson?.liveSessionId
    ? liveSessions.find((item) => item.id === lesson.liveSessionId)
    : undefined;
  const recordingSource = lesson?.liveSessionId ? playback[lesson.liveSessionId] : undefined;
  const answered = lesson?.questions.filter((question) => isCompleteAnswer(answers[question.id], question.activityKind ? question.activityConfig as ActivityConfig : null, question.options.length)).length ?? 0;
  const quizSubmitted = Boolean(result);
  const quizAttemptNumber = result?.attemptNumber ?? 1;
  const hasSubmission = Boolean(submissionText.trim()) || Boolean(submissionFile);
  const isEmptyLesson =
    lesson?.kind === 'LESSON' &&
    lesson.type === 'TEXT' &&
    !lesson.content?.trim() &&
    lesson.attachments.length === 0;

  const learning = detail?.learningProgress;
  const completed = completionSaved || (lesson && learning?.completedLessonIds.includes(lesson.id));
  const canComplete = lesson?.kind === 'LESSON' && learning && !lesson.activityKind &&
    (lesson.type === 'LIVE' ? learning.completableLiveLessonIds.includes(lesson.id)
      : lesson.type === 'LIVE_RECORDING' ? Boolean(recordingSource?.url)
      : Boolean(lesson.content?.trim() || lesson.attachments.length || videoUrl));
  const showCompletionAction = Boolean(canComplete && !completed);
  const showNavigation = lesson?.kind === 'LESSON' && !lesson.activityKind &&
    Boolean(onNavigateLesson) && lessonPosition > 0;
  const showPrevious = showNavigation && lessonPosition > 1;
  const showNext = showNavigation && lessonPosition < orderedLessons.length;
  const showLessonActions = showCompletionAction || showPrevious || showNext;
  // Quiz/assignment submissions set `completionSaved` too; only a real lesson
  // completion may claim «أكملت الدرس».
  const realLessonCompleted = Boolean(
    lesson && lesson.kind === 'LESSON' && !lesson.activityKind &&
    (lessonCompletionSaved || learning?.completedLessonIds.includes(lesson.id)),
  );
  const quizResultTone =
    result?.resultStatus === 'PENDING' || result?.resultStatus === 'POLL'
      ? 'info'
      : result?.resultStatus === 'UNANSWERED' || result?.resultStatus === 'INVALID'
        ? 'warning'
        : 'success';
  const quizResultMessage = !result
    ? ''
    : result.resultStatus === 'PENDING'
      ? `تم تسجيل المحاولة رقم ${quizAttemptNumber} — في انتظار التصحيح`
      : result.resultStatus === 'POLL'
        ? `تم تسجيل مشاركتك في المحاولة رقم ${quizAttemptNumber}`
        : result.resultStatus === 'UNANSWERED' || result.resultStatus === 'INVALID'
          ? `سُجِّلت المحاولة رقم ${quizAttemptNumber} دون درجة نهائية`
          : `تم تسجيل المحاولة رقم ${quizAttemptNumber} — ${result.scorePercent}%`;

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        ref={scrollRef}
        style={styles.screen}
        contentContainerStyle={[localStyles.content, r.content, !r.compact && centeredContent(800)]}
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
        <ErrorBanner error={error} fallback="تعذر تحميل الدرس" onRetry={() => void load(true)} />
        {mediaError && lesson?.type !== 'LIVE_RECORDING' ? (
          <ErrorBanner
            error={mediaError}
            fallback="تعذر إكمال الطلب"
            onRetry={() => {
              if (lesson?.liveSessionId) void loadRecording(lesson.liveSessionId, true);
            }}
          />
        ) : null}
        {success && !error ? <Banner tone="success" message={success} /> : null}

        {lesson ? (
          <>
            {lesson.type === 'LIVE_RECORDING' ? (
              <View style={localStyles.sessionHero}>
                <View style={localStyles.sessionIcon}>
                  <Icon name="video" size={24} color={colors.primary} />
                </View>
                <View style={localStyles.sessionCopy}>
                  <Text style={localStyles.eyebrow}>معلومات الجلسة</Text>
                  <View style={localStyles.sessionMeta}>
                    <Icon name="clock" size={14} color={colors.muted} />
                    <Text style={localStyles.sessionDate}>
                      {linkedSession
                        ? formatScheduleDateTime(linkedSession.scheduledAt)
                        : 'تاريخ اللقاء غير متاح'}
                    </Text>
                    {linkedSession ? <Badge status={linkedSession.status} icon /> : null}
                  </View>
                  <Text style={styles.tiny} numberOfLines={1}>
                    {linkedSession?.course?.title ?? detail?.title ?? 'تسجيل لقاء'}
                  </Text>
                  {linkedSession?.instructor?.name ? (
                    <Text style={styles.tiny} numberOfLines={1}>
                      المعلم: {linkedSession.instructor.name}
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : (
              <View style={localStyles.lessonHero}>
                <Text style={localStyles.eyebrow}>{moduleTitle ?? 'درس'}</Text>
                <Text style={styles.tiny}>
                  {lessonKindLabel(lesson)}
                  {lesson.kind === 'LESSON' && lesson.durationSeconds
                    ? ` · ${formatDurationSeconds(lesson.durationSeconds)}`
                    : ''}
                </Text>
              </View>
            )}

            <LearningPosition current={lessonPosition} total={orderedLessons.length} />
            {realLessonCompleted ? <Banner tone="success" message="أكملت الدرس" /> : null}

            {lesson.kind === 'LESSON' ? (
              <>
                {lesson.type === 'LIVE' ? (
                  <ContentSection icon="live" title="اللقاء المباشر">
                    <Text style={styles.tiny}>
                      {linkedSession
                        ? `موعد اللقاء: ${formatDate(linkedSession.scheduledAt)}`
                        : 'موعد اللقاء غير متاح'}
                    </Text>
                    {linkedSession ? <Badge status={linkedSession.status} icon /> : null}
                    {linkedSession?.status === 'LIVE' && onJoinLive ? (
                      <AppButton
                        label="انضم إلى اللقاء"
                        icon="live"
                        onPress={() => void joinLive(linkedSession)}
                      />
                    ) : linkedSession ? (
                      <CountdownText scheduledAt={linkedSession.scheduledAt} />
                    ) : null}
                  </ContentSection>
                ) : lesson.type === 'LIVE_RECORDING' ? (
                  <ContentSection icon="video" title="تسجيل اللقاء">
                    {lesson.liveSessionId && recordingSource?.url ? (
                      <View style={localStyles.recordingPlayer}>
                        <VideoPlayer
                          src={recordingSource.url}
                          title={lessonTitle(lesson)}
                          onRetry={() => void loadRecording(lesson.liveSessionId!, true)}
                        />
                      </View>
                    ) : recordingLoading ? (
                      <Text style={styles.muted}>جارٍ تحميل التسجيل...</Text>
                    ) : (
                      <View style={localStyles.recordingCard}>
                        <View style={localStyles.recordingCardHead}>
                          <View style={localStyles.recordingIcon}>
                            <Icon
                              name={mediaError ? 'warning' : 'video'}
                              size={24}
                              color={mediaError ? colors.warning : colors.primary}
                            />
                          </View>
                          <View style={localStyles.recordingCopy}>
                            <Text style={localStyles.recordingTitle} numberOfLines={1}>
                              {mediaError ? 'تعذّر تحميل التسجيل' : 'التسجيل غير متاح بعد'}
                            </Text>
                            <View style={localStyles.recordingMeta}>
                              <Icon name="clock" size={14} color={colors.muted} />
                              <Text style={localStyles.recordingDate}>
                                {linkedSession
                                  ? formatScheduleDateTime(linkedSession.scheduledAt)
                                  : 'تاريخ اللقاء غير متاح'}
                              </Text>
                            </View>
                          </View>
                        </View>
                        {!mediaError ? <Text style={styles.tiny}>سيكون متاحاً قريباً</Text> : null}
                        {mediaError && lesson.liveSessionId ? (
                          <ErrorBanner
                            error={mediaError}
                            fallback="تعذر تحميل التسجيل"
                            onRetry={() => void loadRecording(lesson.liveSessionId!, true)}
                          />
                        ) : null}
                      </View>
                    )}
                  </ContentSection>
                ) : (
                  <>
                    {lesson.type !== 'TEXT' && videoUrl ? (
                      <View style={localStyles.video}>
                        <VideoPlayer src={videoUrl} title={lesson.title} />
                      </View>
                    ) : null}
                    {lesson.type !== 'TEXT' && !videoUrl ? (
                      <EmptyState
                        icon="video"
                        title="لا يوجد فيديو بعد"
                        reason="سيظهر الفيديو هنا عندما يضيفه المعلم."
                      />
                    ) : null}
                    {lesson.content ? <LessonContent html={lesson.content} /> : null}
                  </>
                )}

                {lesson.type !== 'LIVE_RECORDING' && lesson.attachments.length > 0 ? (
                  <ContentSection icon="attach" title="مرفقات الدرس">
                    {lesson.attachments.map((attachment) => (
                      <Pressable
                        key={attachment.id}
                        accessibilityRole="button"
                        accessibilityLabel={`تنزيل ${attachment.fileName}`}
                        accessibilityHint={formatAttachmentSize(attachment.sizeBytes)}
                        onPress={() => void downloadLessonAttachment(attachment)}
                        style={({ pressed }) => [
                          localStyles.attachmentRow,
                          pressed && localStyles.pressed,
                        ]}
                      >
                        <View style={localStyles.attachmentIcon}>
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
                      </Pressable>
                    ))}
                  </ContentSection>
                ) : null}

                {isEmptyLesson ? (
                  <EmptyState
                    icon="document"
                    title="لا يوجد محتوى لعرضه بعد"
                    reason="سيظهر هنا محتوى الدرس عندما يضيفه المعلم."
                  />
                ) : null}
              </>
            ) : null}

            {lesson.activityKind && lesson.activityConfig ? (
              <ActivityPlayer key={lesson.id} lesson={lesson} onSubmitted={() => setCompletionSaved(true)} />
            ) : null}

            {!lesson.activityKind && lesson.kind === 'QUIZ' ? (
              <ContentSection icon="quiz" title="أسئلة الاختبار">
                {lesson.content ? <LessonContent html={lesson.content} /> : null}
                {lesson.questions.length === 0 ? (
                  <EmptyState
                    icon="quiz"
                    title="لا توجد أسئلة"
                    reason="لم يضف المعلم أسئلة إلى هذا الاختبار بعد."
                  />
                ) : null}
                {lesson.questions.map((question, index) => {
                  const review = result?.questionResults?.[index];
                  const selected = answers[question.id];
                  const correctIndex = review?.correctIndex ?? null;
                  return (
                    <View
                      key={question.id}
                      style={[
                        localStyles.questionBlock,
                        index === lesson.questions.length - 1 && localStyles.questionLast,
                      ]}
                    >
                      <Text style={localStyles.questionPrompt}>
                        {index + 1}. {question.prompt}
                      </Text>
                      {question.activityKind && question.activityConfig ? (
                        <ActivityPlayer
                          key={`${question.id}-${quizRevision}`}
                          question={question}
                          initialAnswer={
                            typeof selected === 'object'
                              ? (selected as ActivityAnswer)
                              : undefined
                          }
                          locked={quizSubmitted}
                          onAnswerChange={(answer) =>
                            setAnswers((current) => ({ ...current, [question.id]: answer }))
                          }
                        />
                      ) : (
                        question.options.map((option, optionIndex) => {
                          const isSelected = selected === optionIndex;
                          const optionState: 'correct' | 'incorrect' | 'muted' | undefined =
                            quizSubmitted
                              ? isSelected
                                ? review
                                  ? review.correct ? 'correct' : 'incorrect'
                                  : result?.results[index] ? 'correct' : 'incorrect'
                                : correctIndex === optionIndex
                                  ? 'correct'
                                  : 'muted'
                              : undefined;
                          return (
                            <SelectableOption
                              key={optionIndex}
                              label={option}
                              selected={isSelected}
                              disabled={quizSubmitted}
                              answerState={optionState}
                              onPress={() =>
                                setAnswers((current) => ({ ...current, [question.id]: optionIndex }))
                              }
                              role="radio"
                              hint={`الخيار ${optionIndex + 1} من السؤال ${index + 1}`}
                            />
                          );
                        })
                      )}
                    </View>
                  );
                })}
                {lesson.questions.length > 0 ? (
                  <>
                    <ProgressBar value={answered / lesson.questions.length * 100} label="الأسئلة التي تمت الإجابة عنها" />
                    <Text style={localStyles.answerStatus} accessibilityLiveRegion="polite">
                      تمت الإجابة عن {answered} من {lesson.questions.length}
                      {answered < lesson.questions.length ? ' — تبقى أسئلة دون إجابة' : ''}
                    </Text>
                    <AppButton
                      label={quizSubmitted ? 'تم إرسال الإجابات' : 'إرسال الإجابات'}
                      icon={quizSubmitted ? 'check' : 'send'}
                      variant={quizSubmitted ? 'success' : 'primary'}
                      busy={submitting}
                      disabled={quizSubmitted}
                      hint={quizSubmitted ? `المحاولة رقم ${quizAttemptNumber} مسجّلة` : undefined}
                      onPress={() => void submitQuiz()}
                    />
                    {quizSubmitted ? (
                      <>
                        <Banner tone={quizResultTone} message={quizResultMessage} />
                        <View style={localStyles.quizActions}>
                          <AppButton
                            label="عرض النتيجة"
                            icon="info"
                            variant="secondary"
                            onPress={() => setResultOpen(true)}
                          />
                          <AppButton
                            label="إعادة المحاولة"
                            icon="refresh"
                            onPress={retryQuiz}
                            hint="تبدأ محاولة جديدة قابلة للإرسال"
                          />
                        </View>
                      </>
                    ) : null}
                  </>
                ) : null}
              </ContentSection>
            ) : null}

            {lesson.kind === 'ASSIGNMENT' ? (
              <ContentSection icon="assignment" title="التكليف">
                <LessonContent html={lesson.instructions ?? lesson.content} />
                {lesson.dueAt ? (
                  <View style={localStyles.metaLine}>
                    <Icon name="clock" size={14} color={colors.muted} />
                    <Text style={styles.tiny}>موعد التسليم: {formatDate(lesson.dueAt)}</Text>
                  </View>
                ) : null}
                {submission ? (
                  <Badge
                    status={submission.status}
                    icon
                    accessibilityLabel={statusInfo(submission.status).description}
                  />
                ) : null}
                {submission ? (
                  <Banner
                    tone={submission.status === 'GRADED' ? 'success' : 'info'}
                    message={
                      submission.status === 'GRADED'
                        ? `درجتك: ${submission.points ?? '—'}${lesson.maxPoints ? ` / ${lesson.maxPoints}` : ''}`
                        : submission.status === 'RETURNED'
                          ? 'أُعيد تكليفك إليك — يمكنك تحديث تسليمك.'
                          : 'تم استلام تسليمك وهو قيد المراجعة'
                    }
                  />
                ) : null}
                {submission?.status === 'GRADED' && submission.points != null && lesson.maxPoints != null && lesson.maxPoints > 0 ? (
                  <ProgressBar value={submission.points / lesson.maxPoints * 100} label="درجة التكليف" />
                ) : null}
                {submission?.feedback ? (
                  <Text style={styles.text}>ملاحظة المعلم: {submission.feedback}</Text>
                ) : null}
                {/* The form is gone once graded, so show the answer the grade refers to. */}
                {submission?.status === 'GRADED' && submission.text ? (
                  <Text style={styles.text} selectable>إجابتك: {submission.text}</Text>
                ) : null}
                {submission?.fileName ? (
                  <Text style={styles.tiny}>الملف: {submission.fileName}</Text>
                ) : null}
                {submission?.isLate ? (
                  <Text style={styles.tiny}>سُلِّم بعد الموعد</Text>
                ) : null}

                {/* A graded hand-in is final until the teacher returns it. */}
                {submission?.status === 'GRADED' ? null : (
                  <>

                    {lesson.submissionType !== 'FILE' ? (
                      <LabeledInput
                        ref={inputRef}
                        label="نص التسليم"
                        style={localStyles.assignmentInput}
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
                          <View
                            style={localStyles.fileChip}
                            accessible
                            accessibilityLabel={`الملف المختار: ${submissionFile.name}`}
                          >
                            <Icon name="document" size={18} color={colors.primary} />
                            <View style={localStyles.fileCopy}>
                              <Text style={styles.text} numberOfLines={1}>
                                {submissionFile.name}
                              </Text>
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
                      onPress={() => void submitAssignment()}
                    />
                  </>
                )}
              </ContentSection>
            ) : null}
          </>
        ) : (
          <EmptyState
            icon="document"
            title="لا يوجد محتوى لعرضه بعد"
            reason="سيظهر هنا محتوى الدرس عندما يضيفه المعلم."
          />
        )}
        {showLessonActions ? (
          <View style={localStyles.lessonActions}>
            {showCompletionAction ? (
              <AppButton
                label="إكمال الدرس"
                icon="check"
                variant="secondary"
                busy={completionBusy}
                style={[localStyles.actionButton, localStyles.completionAction]}
                textStyle={localStyles.actionText}
                onPress={() => void completeLesson()}
              />
            ) : null}
            {showPrevious && onNavigateLesson ? (
              <AppButton
                label="السابق"
                icon="back"
                variant="quiet"
                style={localStyles.actionButton}
                textStyle={localStyles.actionText}
                onPress={() => onNavigateLesson(orderedLessons[lessonPosition - 2].id)}
              />
            ) : null}
            {showNext && onNavigateLesson ? (
              <AppButton
                label="التالي"
                icon="forward"
                style={localStyles.actionButton}
                textStyle={localStyles.actionText}
                onPress={() => onNavigateLesson(orderedLessons[lessonPosition].id)}
              />
            ) : null}
          </View>
        ) : null}
        <View style={localStyles.footer} />
      </ScrollView>

      <AchievementBottomSheet
        visible={achievementsOpen}
        achievements={newAchievements}
        event={achievementEvent}
        status={achievementStatus}
        onClose={() => setAchievementsOpen(false)}
      />

      <QuizResultSheet
        visible={resultOpen}
        result={result}
        onClose={closeQuizResult}
        onRetry={retryQuiz}
        onContinue={onNavigateLesson && lessonPosition > 0 && lessonPosition < orderedLessons.length
          ? continueLearning
          : undefined}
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
          const target = pendingQuiz;
          setPendingQuiz(null);
          if (target) void submitQuiz(true);
        }}
        onCancel={() => setPendingQuiz(null)}
      />

      <ConfirmDialog
        visible={Boolean(pendingResubmit)}
        title="تحديث التسليم؟"
        message="سيحل هذا التسليم محل تسليمك الحالي."
        consequence={submission?.fileName && !submissionFile
          ? 'سيُحذف المرفق الحالي عند إرسال النص وحده.'
          : 'لا يمكنك استعادة التسليم السابق بعد التحديث.'}
        confirmLabel="تحديث التسليم"
        busy={submitting}
        onConfirm={() => {
          const target = pendingResubmit;
          setPendingResubmit(null);
          if (target) void submitAssignment(true);
        }}
        onCancel={() => setPendingResubmit(null)}
      />
    </KeyboardAvoidingView>
  );
}

const localStyles = StyleSheet.create({
  content: {
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.xl,
    gap: space.md,
  },
  lessonHero: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: space.sm,
    paddingBottom: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.neutral,
  },
  eyebrow: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.primary,
    textAlign: 'right',
  },
  sessionHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.neutral,
    borderRadius: radius.md,
  },
  sessionIcon: {
    width: 48,
    height: 48,
    borderRadius: radius.sm,
    backgroundColor: colors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionCopy: { flex: 1, gap: space.xs },
  sessionMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: space.xs,
  },
  sessionDate: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.deep,
    textAlign: 'right',
  },
  section: { gap: space.sm },
  sectionBody: { gap: space.sm },
  recordingCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.neutral,
    borderRadius: radius.md,
    padding: space.lg,
    gap: space.md,
  },
  recordingCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  recordingIcon: {
    width: 52,
    height: 52,
    borderRadius: radius.sm,
    backgroundColor: colors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordingCopy: { flex: 1, gap: space.xs },
  recordingTitle: {
    fontFamily: font.bold,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  recordingMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  recordingDate: {
    flexShrink: 1,
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.muted,
    textAlign: 'right',
  },
  recordingPlayer: { gap: space.sm },
  video: {
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  attachmentRow: {
    minHeight: minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.neutral,
    paddingVertical: space.sm,
    paddingHorizontal: space.xs,
  },
  attachmentIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.sm,
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachmentCopy: { flex: 1, gap: 1 },
  attachmentName: {
    fontFamily: font.bold,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  questionBlock: {
    paddingVertical: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.neutral,
    gap: space.sm,
  },
  questionLast: { borderBottomWidth: 0 },
  questionPrompt: {
    fontFamily: font.bold,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  answerStatus: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.primary,
    textAlign: 'right',
  },
  quizActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  assignmentInput: { minHeight: 120, height: 120, backgroundColor: colors.surface },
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
  fileCopy: { flex: 1, gap: 2 },
  lessonActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: space.sm,
    borderTopWidth: 1,
    borderTopColor: colors.neutral,
    paddingTop: space.md,
  },
  actionButton: {
    flexGrow: 1,
    flexBasis: minTouch * 2,
    minWidth: minTouch * 2,
    paddingHorizontal: space.sm,
  },
  completionAction: { flexGrow: 1.4 },
  actionText: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
  },
  pressed: { opacity: 0.8 },
  footer: { height: space.lg },
});
