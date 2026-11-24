import { useCallback, useEffect, useState } from 'react';
import { Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import type { DocumentPickerAsset } from 'expo-document-picker';
import { downloadAttachment } from '../api/attachments';
import { api, apiForm, formatDate, resolveVideoUrl } from '../api/client';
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
import { LessonContent } from '../components/LessonContent';
import { colors, styles } from '../theme';
import { VideoPlayer } from '../video/VideoPlayer';

type CourseLesson = CourseDetail['modules'][number]['lessons'][number];

type PickedFile = { uri: string; name: string; type?: string | null };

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

const LIVE_STATUS_LABELS: Record<string, string> = {
  SCHEDULED: 'قريباً',
  LIVE: 'مباشر الآن',
  ENDED: 'انتهت',
  CANCELLED: 'ملغية',
};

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

export function CourseDetailScreen({
  courseId,
  initialLessonId,
  onJoinLive,
}: {
  courseId: string;
  initialLessonId?: string;
  onJoinLive?: (session: LiveSession, token: RtcToken) => void;
}) {
  const { me } = useAuth();
  const [detail, setDetail] = useState<CourseDetail | null>(null);
  const [allowed, setAllowed] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [openLesson, setOpenLesson] = useState<string | null>(initialLessonId ?? null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<QuizResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submissions, setSubmissions] = useState<Record<string, Submission | null>>({});
  const [submissionText, setSubmissionText] = useState('');
  const [submissionFile, setSubmissionFile] = useState<PickedFile | null>(null);
  const [liveSessions, setLiveSessions] = useState<LiveSession[]>([]);
  const [playback, setPlayback] = useState<Record<string, LivePlaybackSource>>({});
  const [downloading, setDownloading] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const course = await api<CourseDetail>(`/library/courses/${courseId}`);
      setDetail(course);
      if (me?.globalRole === 'PLATFORM_OWNER' || !me?.schoolId) {
        setAllowed(true);
      } else {
        const access = await api<CourseAccess>(`/billing/access/${courseId}`);
        setAllowed(access.allowed);
      }
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الدورة');
    } finally {
      setLoading(false);
    }
  }, [courseId, me?.globalRole, me?.schoolId]);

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
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Quiz and assignment lists open the course at a specific content item.
  useEffect(() => {
    setOpenLesson(initialLessonId ?? null);
    setResult(null);
    setSubmissionText('');
    setSubmissionFile(null);
  }, [courseId, initialLessonId]);

  const openItem = async (lesson: CourseLesson) => {
    const next = openLesson === lesson.id ? null : lesson.id;
    setOpenLesson(next);
    setResult(null);
    setSubmissionText('');
    setSubmissionFile(null);
    setError('');
    if (next && lesson.kind === 'ASSIGNMENT') {
      try {
        const existing = await api<Submission | null>(`/library/lessons/${lesson.id}/submissions/me`);
        setSubmissions((current) => ({ ...current, [lesson.id]: existing }));
        setSubmissionText(existing?.text ?? '');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذر تحميل التسليم');
      }
    }
  };

  const playRecording = async (sessionId: string, title: string) => {
    try {
      const source = await api<LivePlaybackSource>(`/live/sessions/${sessionId}/playback`);
      if (!source.url) throw new Error('لا يوجد تسجيل متاح لهذا اللقاء بعد');
      setPlayback((current) => ({ ...current, [sessionId]: source }));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : `تعذر تشغيل ${title}`);
    }
  };

  const joinLive = async (session: LiveSession) => {
    if (!onJoinLive) return;
    try {
      const token = await api<RtcToken>(`/live/sessions/${session.id}/token`, { method: 'POST' });
      onJoinLive(session, token);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر الانضمام إلى اللقاء');
    }
  };

  const downloadLessonAttachment = async (attachment: CourseLesson['attachments'][number]) => {
    setDownloading(attachment.id);
    setError('');
    try {
      await downloadAttachment(attachment);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تنزيل المرفق');
    } finally {
      setDownloading(null);
    }
  };

  const submitQuiz = async (lesson: CourseLesson) => {
    setSubmitting(true);
    setError('');
    try {
      const graded = await api<QuizResult>(`/library/lessons/${lesson.id}/quiz/submit`, {
        method: 'POST',
        body: { answers: lesson.questions.map((question) => answers[question.id] ?? -1) },
      });
      setResult(graded);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تصحيح الاختبار');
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
      setSubmissionFile({ uri: asset.uri, name: asset.name, type: asset.mimeType });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر اختيار الملف');
    }
  };

  const submitAssignment = async (lesson: CourseLesson) => {
    setSubmitting(true);
    setError('');
    try {
      const form = new FormData();
      const text = submissionText.trim();
      if (text) form.append('text', text);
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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال التسليم');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !detail) {
    return (
      <View style={[styles.screen, styles.centered]}>
        <Text style={styles.muted}>جارٍ تحميل الدورة...</Text>
      </View>
    );
  }

  const upcomingSessions = liveSessions
    .filter(
      (session) =>
        session.status !== 'CANCELLED' &&
        session.status !== 'ENDED' &&
        (session.status === 'LIVE' || new Date(session.scheduledAt).getTime() >= now),
    )
    .sort(
      (a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime(),
    );
  const recordedSessions = liveSessions
    .filter((session) => session.status === 'ENDED' && session.hasRecording)
    .sort((a, b) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime());

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      {error ? (
        <View style={styles.bannerError}>
          <Text style={styles.bannerErrorText}>{error}</Text>
        </View>
      ) : null}

      {detail ? (
        <>
          <Text style={styles.title}>{detail.title}</Text>
          {detail.description ? <Text style={styles.text}>{detail.description}</Text> : null}
          {!allowed ? (
            <View style={styles.bannerWarning}>
              <Text style={styles.bannerWarningText}>
                لا تملك مدرستك ترخيصاً فعّالاً لهذه الدورة. قد لا تتمكن من فتح المحتوى.
              </Text>
            </View>
          ) : null}

          {upcomingSessions.length > 0 ? (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>اللقاءات القادمة والجارية</Text>
              {upcomingSessions.map((session) => {
                const live = session.status === 'LIVE';
                return (
                  <View key={session.id} style={styles.listItem}>
                    <View style={styles.row}>
                      <Text style={[styles.sectionTitle, { flex: 1 }]}>
                        {session.course?.title ?? 'لقاء مباشر'}
                      </Text>
                      <View style={[styles.badge, live && { backgroundColor: colors.dangerLight }]}>
                        <Text style={[styles.tiny, live && { color: colors.danger }]}>
                          {LIVE_STATUS_LABELS[session.status] ?? session.status}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.muted}>{formatDate(session.scheduledAt)}</Text>
                    <Text style={styles.tiny}>
                      {live ? 'اللقاء جارٍ الآن' : countdownLabel(session.scheduledAt, now)}
                    </Text>
                    <Text style={styles.tiny}>
                      المدرس: {session.instructor?.name ?? '—'} · تخصص:{' '}
                      {session.school?.name ?? '—'}
                    </Text>
                    <Text style={styles.tiny}>
                      المصدر: {deliverySourceLabel(session)}
                      {session.deliveryException ? ' · استثناء' : ''}
                    </Text>
                    {live && onJoinLive ? (
                      <TouchableOpacity style={styles.button} onPress={() => void joinLive(session)}>
                        <Text style={styles.buttonText}>انضم إلى اللقاء</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ) : null}

          {recordedSessions.length > 0 ? (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>سجل تسجيلات اللقاءات</Text>
              {recordedSessions.map((session) => {
                const source = playback[session.id];
                const recordingTitle = session.course?.title ?? 'تسجيل اللقاء';
                return (
                  <View key={session.id} style={styles.listItem}>
                    <View style={styles.row}>
                      <Text style={[styles.text, { flex: 1 }]}>
                        تسجيل اللقاء · {formatDate(session.scheduledAt)}
                      </Text>
                      <View style={styles.badge}>
                        <Text style={styles.tiny}>متاح</Text>
                      </View>
                    </View>
                    <Text style={styles.tiny}>
                      {recordingTitle} · المدرس: {session.instructor?.name ?? '—'}
                    </Text>
                    <Text style={styles.tiny}>
                      تخصص: {session.school?.name ?? '—'} · المصدر:{' '}
                      {deliverySourceLabel(session)}
                    </Text>
                    <TouchableOpacity
                      style={[styles.button, styles.buttonSecondary]}
                      onPress={() => void playRecording(session.id, recordingTitle)}
                    >
                      <Text style={styles.buttonSecondaryText}>
                        {source?.url ? 'إعادة تشغيل التسجيل' : 'تشغيل التسجيل'}
                      </Text>
                    </TouchableOpacity>
                    {source?.url ? <VideoPlayer src={source.url} title={recordingTitle} /> : null}
                  </View>
                );
              })}
            </View>
          ) : null}

          {detail.modules.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.text}>لا توجد وحدات في هذه الدورة بعد.</Text>
            </View>
          ) : null}

          {detail.modules.map((module) => (
            <View key={module.id} style={styles.card}>
              <Text style={styles.sectionTitle}>
                {module.order + 1}. {module.title}
              </Text>
              {module.lessons.map((lesson) => {
                const isOpen = openLesson === lesson.id;
                const videoUrl = lesson.kind === 'LESSON' ? resolveVideoUrl(lesson.videoUrl) : null;
                const icon =
                  lesson.kind === 'QUIZ'
                    ? '📝'
                    : lesson.kind === 'ASSIGNMENT'
                      ? '📎'
                      : lesson.type === 'TEXT'
                        ? '📄'
                        : lesson.type === 'LIVE_RECORDING'
                          ? '🎥'
                          : lesson.type === 'LIVE'
                            ? '🔴'
                            : '▶';
                const submission = submissions[lesson.id];
                const liveSessionId = lesson.liveSessionId;
                const linkedSession = liveSessions.find(
                  (session) => session.id === liveSessionId,
                );
                const recordingSource = liveSessionId ? playback[liveSessionId] : undefined;
                return (
                  <View key={lesson.id} style={{ gap: 8 }}>
                    <TouchableOpacity
                      onPress={() => void openItem(lesson)}
                      style={[styles.option, isOpen && styles.optionSelected]}
                    >
                      <Text style={styles.optionText}>
                        {icon} {lesson.title}
                      </Text>
                      <Text style={styles.tiny}>
                        {lesson.kind === 'QUIZ'
                          ? `اختبار · ${lesson.questions.length} سؤال`
                          : lesson.kind === 'ASSIGNMENT'
                            ? `تكليف${lesson.maxPoints ? ` · ${lesson.maxPoints} نقطة` : ''}`
                            : lesson.type === 'TEXT'
                              ? 'درس نصي'
                              : lesson.type === 'LIVE_RECORDING'
                                ? 'تسجيل لايف'
                                : lesson.type === 'LIVE'
                                  ? 'لقاء مباشر'
                                  : 'درس'}
                        {lesson.kind === 'LESSON' && lesson.durationSeconds
                          ? ` · ${lesson.durationSeconds} ثانية`
                          : ''}
                      </Text>
                    </TouchableOpacity>

                    {isOpen ? (
                      <View style={{ gap: 10, paddingHorizontal: 4 }}>
                        {lesson.kind === 'LESSON' ? (
                          <>
                            {lesson.type === 'LIVE' ? (
                              <View style={styles.card}>
                                <Text style={styles.tiny}>
                                  {linkedSession
                                    ? `موعد اللقاء: ${formatDate(linkedSession.scheduledAt)}`
                                    : 'موعد اللقاء غير متاح'}
                                </Text>
                                {linkedSession ? (
                                  <>
                                    <Text style={styles.tiny}>
                                      {LIVE_STATUS_LABELS[linkedSession.status] ?? linkedSession.status}
                                    </Text>
                                    <Text style={styles.tiny}>
                                      المدرس: {linkedSession.instructor?.name ?? '—'} · المصدر:{' '}
                                      {deliverySourceLabel(linkedSession)}
                                    </Text>
                                  </>
                                ) : null}
                                {linkedSession?.status === 'LIVE' && onJoinLive ? (
                                  <TouchableOpacity
                                    style={styles.button}
                                    onPress={() => void joinLive(linkedSession)}
                                  >
                                    <Text style={styles.buttonText}>انضم إلى اللقاء</Text>
                                  </TouchableOpacity>
                                ) : linkedSession ? (
                                  <Text style={styles.tiny}>
                                    {countdownLabel(linkedSession.scheduledAt, now)}
                                  </Text>
                                ) : null}
                              </View>
                            ) : lesson.type === 'LIVE_RECORDING' ? (
                              <View style={styles.card}>
                                <Text style={styles.tiny}>
                                  {linkedSession
                                    ? `تاريخ اللقاء: ${formatDate(linkedSession.scheduledAt)}`
                                    : 'تسجيل لقاء سابق'}
                                </Text>
                                {liveSessionId ? (
                                  <TouchableOpacity
                                    style={[styles.button, styles.buttonSecondary]}
                                    onPress={() => void playRecording(liveSessionId, lesson.title)}
                                  >
                                    <Text style={styles.buttonSecondaryText}>
                                      {recordingSource?.url ? 'إعادة تشغيل التسجيل' : 'تشغيل التسجيل'}
                                    </Text>
                                  </TouchableOpacity>
                                ) : null}
                                {recordingSource?.url ? (
                                  <VideoPlayer src={recordingSource.url} title={lesson.title} />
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
                              <View style={styles.card}>
                                <Text style={styles.sectionTitle}>مرفقات الدرس</Text>
                                {lesson.attachments.map((attachment) => (
                                  <TouchableOpacity
                                    key={attachment.id}
                                    style={styles.option}
                                    onPress={() => void downloadLessonAttachment(attachment)}
                                  >
                                    <Text style={styles.optionText}>📎 {attachment.fileName}</Text>
                                    <Text style={styles.tiny}>
                                      {downloading === attachment.id
                                        ? 'جارٍ التنزيل...'
                                        : formatAttachmentSize(attachment.sizeBytes)}
                                    </Text>
                                  </TouchableOpacity>
                                ))}
                              </View>
                            ) : null}
                          </>
                        ) : null}

                        {lesson.kind === 'QUIZ' ? (
                          <View style={styles.card}>
                            <Text style={styles.sectionTitle}>{lesson.title}</Text>
                            <LessonContent html={lesson.content} />
                            {lesson.questions.length === 0 ? (
                              <Text style={styles.tiny}>لا توجد أسئلة في هذا الاختبار بعد.</Text>
                            ) : null}
                            {lesson.questions.map((question, index) => (
                              <View key={question.id} style={{ marginBottom: 10 }}>
                                <Text style={styles.text}>
                                  {index + 1}. {question.prompt}
                                </Text>
                                {question.options.map((option, optionIndex) => {
                                  const selected = answers[question.id] === optionIndex;
                                  return (
                                    <TouchableOpacity
                                      key={optionIndex}
                                      style={[styles.option, selected && styles.optionSelected]}
                                      onPress={() =>
                                        setAnswers((current) => ({ ...current, [question.id]: optionIndex }))
                                      }
                                    >
                                      <Text style={styles.optionText}>
                                        {selected ? '● ' : '○ '}
                                        {option}
                                      </Text>
                                    </TouchableOpacity>
                                  );
                                })}
                              </View>
                            ))}
                            {lesson.questions.length > 0 ? (
                              <TouchableOpacity
                                style={[styles.button, submitting && { opacity: 0.6 }]}
                                disabled={submitting}
                                onPress={() => void submitQuiz(lesson)}
                              >
                                <Text style={styles.buttonText}>إرسال الإجابات</Text>
                              </TouchableOpacity>
                            ) : null}
                            {result ? (
                              <View style={styles.bannerSuccess}>
                                <Text style={styles.bannerSuccessText}>
                                  نتيجتك: {result.correctAnswers} من {result.totalQuestions} (
                                  {result.scorePercent}٪) — {result.earnedPoints} / {result.totalPoints} نقطة
                                </Text>
                              </View>
                            ) : null}
                          </View>
                        ) : null}

                        {lesson.kind === 'ASSIGNMENT' ? (
                          <View style={styles.card}>
                            <Text style={styles.sectionTitle}>{lesson.title}</Text>
                            <LessonContent html={lesson.instructions ?? lesson.content} />
                            {lesson.dueAt ? (
                              <Text style={styles.tiny}>موعد التسليم: {formatDate(lesson.dueAt)}</Text>
                            ) : null}
                            {submission ? (
                              <View
                                style={
                                  submission.status === 'GRADED'
                                    ? styles.bannerSuccess
                                    : styles.bannerWarning
                                }
                              >
                                <Text
                                  style={
                                    submission.status === 'GRADED'
                                      ? styles.bannerSuccessText
                                      : styles.bannerWarningText
                                  }
                                >
                                  {submission.status === 'GRADED'
                                    ? `درجتك: ${submission.points ?? 0}${lesson.maxPoints ? ` / ${lesson.maxPoints}` : ''}`
                                    : 'تم استلام تسليمك وهو قيد المراجعة'}
                                </Text>
                                {submission.feedback ? (
                                  <Text style={styles.text}>ملاحظة المعلم: {submission.feedback}</Text>
                                ) : null}
                                {submission.fileName ? (
                                  <Text style={styles.tiny}>الملف: {submission.fileName}</Text>
                                ) : null}
                              </View>
                            ) : null}

                            {lesson.submissionType !== 'FILE' ? (
                              <TextInput
                                style={[styles.input, { minHeight: 110, height: 110 }]}
                                multiline
                                placeholder="اكتب إجابتك هنا"
                                value={submissionText}
                                onChangeText={setSubmissionText}
                              />
                            ) : null}
                            {lesson.submissionType !== 'TEXT' ? (
                              <>
                                <TouchableOpacity style={[styles.button, styles.buttonSecondary]} onPress={() => void pickFile()}>
                                  <Text style={styles.buttonSecondaryText}>
                                    {submissionFile ? `الملف: ${submissionFile.name}` : 'اختر ملفاً'}
                                  </Text>
                                </TouchableOpacity>
                                {submissionFile ? (
                                  <TouchableOpacity onPress={() => setSubmissionFile(null)}>
                                    <Text style={styles.tiny}>إزالة الملف</Text>
                                  </TouchableOpacity>
                                ) : null}
                              </>
                            ) : null}
                            <TouchableOpacity
                              style={[styles.button, submitting && { opacity: 0.6 }]}
                              disabled={submitting}
                              onPress={() => void submitAssignment(lesson)}
                            >
                              <Text style={styles.buttonText}>
                                {submission ? 'تحديث التسليم' : 'إرسال التسليم'}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ))}
        </>
      ) : null}

      <View style={{ height: 24 }} />
    </ScrollView>
  );
}
