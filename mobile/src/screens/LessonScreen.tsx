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
import { AchievementList } from '../components/ui/Achievements';
import { useReducedMotion } from '../components/ui/motion';
import { isCompleteAnswer } from '../components/activities/answerCompleteness';
import { ActivityPlayer } from '../components/ActivityPlayer';
import { GeometricCluster } from '../components/art/GeometricShapes';
import { LessonContent } from '../components/LessonContent';
import { Icon } from '../components/Icon';
import type { IconName } from '../components/icons';
import {
  AppButton,
  Badge,
  Banner,
  ConfirmDialog,
  ErrorBanner,
  IconButton,
  SelectableOption,
} from '../components/ui';
import { LearningPosition, ResultSummary } from '../components/ui/LearningFeedback';
import { ProgressBar } from '../components/ui/Progress';
import { DetailSkeleton } from '../components/ui/Skeleton';
import { VideoPlayer } from '../video/VideoPlayer';
import { colors, font, fontSize, lineHeight, minTouch, radius, space, styles } from '../theme';

type CourseLesson = CourseDetail['modules'][number]['lessons'][number];
type PickedFile = { uri: string; name: string; size: number; type?: string | null };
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
      <View style={localStyles.sectionHeading}>
        <View style={localStyles.sectionIcon}>
          <Icon name={icon} size={18} color={colors.primary} />
        </View>
        <Text style={localStyles.sectionHeadingText} accessibilityRole="header">
          {title}
        </Text>
      </View>
      <View style={localStyles.sectionBody}>{children}</View>
    </View>
  );
}

function NoContent(): ReactElement {
  return (
    <View style={localStyles.noContent}>
      <GeometricCluster size={104} opacity={0.9} />
      <Text style={localStyles.noContentTitle}>لا يوجد محتوى لعرضه بعد</Text>
      <Text style={styles.muted}>سيظهر هنا محتوى الدرس عندما يضيفه المعلم.</Text>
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
  const [completionSaved, setCompletionSaved] = useState(false);
  const [completionBusy, setCompletionBusy] = useState(false);
  const [newAchievements, setNewAchievements] = useState<Achievement[]>([]);
  const [detail, setDetail] = useState<CourseDetail | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [mediaError, setMediaError] = useState<unknown>(null);
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [liveSessions, setLiveSessions] = useState<LiveSession[]>([]);
  const [playback, setPlayback] = useState<Record<string, LivePlaybackSource>>({});
  const [activeRecording, setActiveRecording] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, number | ActivityAnswer>>({});
  const [result, setResult] = useState<QuizResult | null>(null);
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
        if (item) onTitleChange?.(item.title);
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

  useEffect(() => {
    void load();
    void loadLive();
  }, [load, loadLive]);

  useEffect(() => {
    setAnswers({});
    setResult(null);
    setCompletionSaved(false);
    setNewAchievements([]);
    setSubmission(null);
    setSubmissionText('');
    setSubmissionFile(null);
    setSuccess('');
    setError(null);
    setMediaError(null);
    setActiveRecording(null);
    delete quizStartedAtRef.current[lessonId];
  }, [courseId, lessonId]);

  useEffect(() => {
    if (!lesson || lesson.kind !== 'QUIZ') return;
    if (!quizStartedAtRef.current[lesson.id]) {
      quizStartedAtRef.current[lesson.id] = new Date().toISOString();
    }
  }, [lesson]);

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
    if (!lesson) return;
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
      setCompletionSaved(true);
      if (graded.achievements?.length) setNewAchievements(graded.achievements);
      setPendingQuiz(null);
    } catch (err) {
      fail(err);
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
      if (saved.achievements?.length) setNewAchievements(saved.achievements);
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
      setNewAchievements(completed.achievements);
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
        <View style={styles.container}>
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

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        ref={scrollRef}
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
        <ErrorBanner error={error} fallback="تعذر تحميل الدرس" onRetry={() => void load(true)} />
        {mediaError ? (
          <ErrorBanner
            error={mediaError}
            fallback="تعذر إكمال الطلب"
            onRetry={() => {
              if (lesson?.liveSessionId) void refreshRecording(lesson.liveSessionId);
            }}
          />
        ) : null}
        {success && !error ? (
          <View accessible accessibilityLiveRegion="polite">
            <Banner tone="success" message={success} />
          </View>
        ) : null}

        {lesson ? (
          <>
            <View style={localStyles.lessonHero}>
              <View style={localStyles.lessonIcon}>
                <Icon name={lessonIcon(lesson)} size={24} color={colors.primary} />
              </View>
              <View style={localStyles.lessonHeroCopy}>
                {moduleTitle ? (
                  <Text style={localStyles.lessonTitle}>{moduleTitle}</Text>
                ) : (
                  <Text style={localStyles.eyebrow}>درس</Text>
                )}
                <Text style={styles.tiny}>
                  {lessonKindLabel(lesson)}
                  {lesson.kind === 'LESSON' && lesson.durationSeconds
                    ? ` · ${lesson.durationSeconds} ثانية`
                    : ''}
                </Text>
              </View>
            </View>

            <LearningPosition current={lessonPosition} total={orderedLessons.length} />
            {learning && completed ? <Banner tone="success" message="تم تسجيل الإكمال" /> : null}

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
                    <Text style={styles.tiny}>
                      {linkedSession
                        ? `تاريخ اللقاء: ${formatDate(linkedSession.scheduledAt)}`
                        : 'تسجيل لقاء سابق'}
                    </Text>
                    {lesson.liveSessionId ? (
                      <AppButton
                        label={recordingSource?.url ? 'إعادة تشغيل التسجيل' : 'تشغيل التسجيل'}
                        variant="secondary"
                        icon="play"
                        onPress={() => void playRecording(lesson.liveSessionId!)}
                      />
                    ) : null}
                    {activeRecording === lesson.liveSessionId && recordingSource?.url ? (
                      <>
                        <VideoPlayer
                          src={recordingSource.url}
                          title={lesson.title}
                          onRetry={() => void refreshRecording(lesson.liveSessionId!)}
                        />
                        <AppButton
                          label="إخفاء التسجيل"
                          variant="quiet"
                          onPress={() => setActiveRecording(null)}
                          style={localStyles.inlineAction}
                        />
                      </>
                    ) : null}
                  </ContentSection>
                ) : (
                  <>
                    {lesson.type !== 'TEXT' && videoUrl ? (
                      <View style={localStyles.video}>
                        <VideoPlayer src={videoUrl} title={lesson.title} />
                      </View>
                    ) : null}
                    {lesson.type !== 'TEXT' && !videoUrl ? (
                      <Text style={styles.tiny}>لا يوجد ملف فيديو مرتبط بهذا الدرس بعد.</Text>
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

                {isEmptyLesson ? <NoContent /> : null}
              </>
            ) : null}

            {canComplete && !completed ? <AppButton label="تسجيل الإكمال" icon="check"
              busy={completionBusy} onPress={() => void completeLesson()} /> : null}

            {lesson.activityKind && lesson.activityConfig ? (
              <ActivityPlayer key={lesson.id} lesson={lesson} onSubmitted={() => setCompletionSaved(true)} />
            ) : null}

            {!lesson.activityKind && lesson.kind === 'QUIZ' ? (
              <ContentSection icon="quiz" title="أسئلة الاختبار">
                {lesson.content ? <LessonContent html={lesson.content} /> : null}
                {lesson.questions.length === 0 ? (
                  <Text style={styles.muted}>لم يضف المعلم أسئلة إلى هذا الاختبار بعد.</Text>
                ) : null}
                {lesson.questions.map((question, index) => (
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
                    <ProgressBar value={answered / lesson.questions.length * 100} label="الأسئلة التي تمت الإجابة عنها" />
                    <Text style={localStyles.answerStatus} accessibilityLiveRegion="polite">
                      تمت الإجابة عن {answered} من {lesson.questions.length}
                      {answered < lesson.questions.length ? ' — تبقى أسئلة دون إجابة' : ''}
                    </Text>
                    <AppButton
                      label="إرسال الإجابات"
                      icon="send"
                      busy={submitting}
                      onPress={() => void submitQuiz()}
                    />
                  </>
                ) : null}
                {result ? (
                  result.resultStatus === 'GRADED' || result.resultStatus == null ? (
                    <ResultSummary percent={result.scorePercent} earned={result.earnedPoints}
                      possible={result.totalPoints} correct={result.correctAnswers} total={result.totalQuestions} />
                  ) : <Banner tone="info" message={result.resultStatus === 'PENDING' ? 'تم الإرسال — في انتظار التصحيح' : result.resultStatus === 'POLL' ? 'تم تسجيل رأيك' : 'لا توجد درجة نهائية لهذه المحاولة'} />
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
                {submission?.fileName ? (
                  <Text style={styles.tiny}>الملف: {submission.fileName}</Text>
                ) : null}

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
              </ContentSection>
            ) : null}
          </>
        ) : (
          <NoContent />
        )}
        {newAchievements.length ? <AchievementList achievements={newAchievements} celebrate /> : null}
        {lesson?.kind === 'LESSON' && !lesson.activityKind && onNavigateLesson && lessonPosition > 0 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {lessonPosition > 1 ? <AppButton label="السابق" variant="secondary" onPress={() => onNavigateLesson(orderedLessons[lessonPosition - 2].id)} /> : null}
            {lessonPosition < orderedLessons.length ? <AppButton label="التالي" onPress={() => onNavigateLesson(orderedLessons[lessonPosition].id)} /> : null}
          </View>
        ) : null}
        <View style={localStyles.footer} />
      </ScrollView>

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
    gap: space.md,
    paddingBottom: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.neutral,
  },
  lessonIcon: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    backgroundColor: colors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lessonHeroCopy: { flex: 1, gap: space.xs },
  eyebrow: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.primary,
    textAlign: 'right',
  },
  lessonTitle: {
    fontFamily: font.black,
    fontSize: fontSize.card,
    lineHeight: lineHeight.card,
    fontWeight: '900',
    color: colors.deep,
    textAlign: 'right',
  },
  section: { gap: space.sm },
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
    fontFamily: font.bold,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  sectionBody: { gap: space.sm },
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
  inlineAction: { alignSelf: 'flex-start' },
  noContent: {
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.xxl,
  },
  noContentTitle: {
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
