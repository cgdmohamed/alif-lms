import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { api, resolveVideoUrl } from '../api/client';
import type { CourseAccess, CourseDetail, QuizResult } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { LessonContent } from '../components/LessonContent';
import { styles } from '../theme';
import { VideoPlayer } from '../video/VideoPlayer';

export function CourseDetailScreen({
  courseId,
  initialLessonId,
}: {
  courseId: string;
  initialLessonId?: string;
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

  useEffect(() => {
    void load();
  }, [load]);

  // Quiz and assignment lists open the course at a specific lesson.
  useEffect(() => {
    setOpenLesson(initialLessonId ?? null);
    setResult(null);
  }, [courseId, initialLessonId]);

  const submitQuiz = async (lessonId: string, questions: CourseDetail['modules'][number]['lessons'][number]['questions']) => {
    setSubmitting(true);
    setError('');
    try {
      const graded = await api<QuizResult>(`/library/lessons/${lessonId}/quiz/submit`, {
        method: 'POST',
        body: { answers: questions.map((question) => answers[question.id] ?? -1) },
      });
      setResult(graded);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تصحيح الاختبار');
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
                لا تملك مدرستك ترخيصاً فعّالاً لهذه الدورة. قد لا تتمكن من فتح الدروس.
              </Text>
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
                const videoUrl = resolveVideoUrl(lesson.videoKey);
                return (
                  <View key={lesson.id} style={{ gap: 8 }}>
                    <TouchableOpacity
                      onPress={() => {
                        setOpenLesson(isOpen ? null : lesson.id);
                        setResult(null);
                      }}
                      style={[styles.option, isOpen && styles.optionSelected]}
                    >
                      <Text style={styles.optionText}>
                        {lesson.type === 'LIVE_RECORDING' ? '🎥' : '▶'} {lesson.title}
                      </Text>
                      <Text style={styles.tiny}>
                        {lesson.questions.length} أسئلة
                        {lesson.durationSeconds ? ` · ${lesson.durationSeconds} ثانية` : ''}
                      </Text>
                    </TouchableOpacity>

                    {isOpen ? (
                      <View style={{ gap: 10, paddingHorizontal: 4 }}>
                        {videoUrl ? (
                          <VideoPlayer src={videoUrl} title={lesson.title} />
                        ) : (
                          <Text style={styles.tiny}>لا يوجد ملف فيديو مرتبط بهذا الدرس بعد.</Text>
                        )}

                        <LessonContent html={lesson.content} />

                        {lesson.questions.length > 0 ? (
                          <View style={styles.card}>
                            <Text style={styles.sectionTitle}>اختبار الدرس</Text>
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
                            <TouchableOpacity
                              style={[styles.button, submitting && { opacity: 0.6 }]}
                              disabled={submitting}
                              onPress={() => void submitQuiz(lesson.id, lesson.questions)}
                            >
                              <Text style={styles.buttonText}>إرسال الإجابات</Text>
                            </TouchableOpacity>
                            {result ? (
                              <View style={styles.bannerSuccess}>
                                <Text style={styles.bannerSuccessText}>
                                  نتيجتك: {result.correctAnswers} من {result.totalQuestions} (
                                  {result.scorePercent}٪) — {result.earnedPoints} / {result.totalPoints} نقطة
                                </Text>
                              </View>
                            ) : null}
                          </View>
                        ) : (
                          <Text style={styles.tiny}>لا يوجد اختبار لهذا الدرس.</Text>
                        )}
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
