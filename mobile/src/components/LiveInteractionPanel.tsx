import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text, TextInput } from './ui/Typography';
import { ApiError, api } from '../api/client';
import type { LiveHand, LiveQuestion, LiveSummary } from '../api/types';
import { colors, styles } from '../theme';
import { AppButton, CollapsibleSection, ConfirmDialog } from './ui';

const POLL_MS = 5_000;

const STATUS_LABEL: Record<LiveQuestion['status'], string> = {
  PENDING: 'بانتظار الإجابة',
  ANSWERED: 'تمت الإجابة',
  HIDDEN: 'مخفي',
  REMOVED: 'محذوف',
};

const localStyles = StyleSheet.create({
  form: { gap: 8 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    backgroundColor: colors.surface,
    padding: 12,
    textAlign: 'right',
    writingDirection: 'rtl',
    minHeight: 44,
  },
  question: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: 12,
    gap: 6,
    backgroundColor: colors.surface,
  },
  meta: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' },
});

/** REST-polled classroom Q&A/hand-raising; no call credentials or identities are rendered. */
export function LiveInteractionPanel({
  sessionId,
  canModerate,
  onRemoved,
  embedded = false,
}: {
  sessionId: string;
  canModerate: boolean;
  onRemoved?: () => void;
  /** Render bare content for a meeting bottom sheet without its own section header. */
  embedded?: boolean;
}) {
  const [questions, setQuestions] = useState<LiveQuestion[]>([]);
  const [hands, setHands] = useState<LiveHand[]>([]);
  const [summary, setSummary] = useState<LiveSummary | null>(null);
  const [draft, setDraft] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [pendingRemoval, setPendingRemoval] = useState<LiveHand | null>(null);
  const removedRef = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const nextQuestions = await api<LiveQuestion[]>(
        `/live/sessions/${sessionId}/questions?limit=50`,
      );
      setQuestions(nextQuestions);
      if (canModerate) {
        const [nextHands, nextSummary] = await Promise.all([
          api<LiveHand[]>(`/live/sessions/${sessionId}/hands`),
          api<LiveSummary>(`/live/sessions/${sessionId}/summary`),
        ]);
        setHands(nextHands);
        setSummary(nextSummary);
      }
      setError('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setError('تمت إزالتك من اللقاء.');
        if (!removedRef.current) {
          removedRef.current = true;
          onRemoved?.();
        }
      } else {
        setError('تعذر تحديث الأسئلة. ستتم إعادة المحاولة تلقائياً.');
      }
    }
  }, [canModerate, onRemoved, sessionId]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  const submitQuestion = async () => {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      await api(`/live/sessions/${sessionId}/questions`, {
        method: 'POST',
        body: { body },
      });
      setDraft('');
      await refresh();
    } catch {
      setError('تعذر إرسال السؤال. حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  };

  const toggleHand = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api(`/live/sessions/${sessionId}/hands`, {
        method: handRaised ? 'DELETE' : 'POST',
      });
      setHandRaised((value) => !value);
      await refresh();
    } catch {
      setError('تعذر تحديث حالة رفع اليد.');
    } finally {
      setBusy(false);
    }
  };

  const moderate = async (question: LiveQuestion, action: 'ANSWER' | 'HIDE' | 'REMOVE') => {
    if (busy) return;
    setBusy(true);
    try {
      await api(`/live/sessions/${sessionId}/questions/${question.id}`, {
        method: 'PATCH',
        body: {
          action,
          ...(action === 'ANSWER' ? { answer: answers[question.id]?.trim() ?? '' } : {}),
        },
      });
      await refresh();
    } catch {
      setError('تعذر تنفيذ الإجراء على السؤال.');
    } finally {
      setBusy(false);
    }
  };

  const clearHand = async (hand: LiveHand) => {
    if (busy) return;
    setBusy(true);
    try {
      await api(`/live/sessions/${sessionId}/hands/${hand.userId}`, { method: 'DELETE' });
      await refresh();
    } catch {
      setError('تعذر إنزال يد المشارك.');
    } finally {
      setBusy(false);
    }
  };

  const confirmRemoval = async () => {
    if (!pendingRemoval || busy) return;
    setBusy(true);
    try {
      await api(`/live/sessions/${sessionId}/participants/${pendingRemoval.userId}/remove`, {
        method: 'POST',
        body: {},
      });
      setPendingRemoval(null);
      await refresh();
    } catch {
      setError('تعذر إزالة المشارك من اللقاء.');
    } finally {
      setBusy(false);
    }
  };

  const content = (
    <>
      <View style={localStyles.form}>
        {summary ? (
          <Text style={styles.tiny}>
            المشاركون: {summary.participants.reduce((total, row) => total + row.count, 0)} ·
            أيدٍ مرفوعة: {summary.openHands}
          </Text>
        ) : null}

        {error ? <Text style={[styles.text, { color: colors.danger }]}>{error}</Text> : null}

        <TextInput
          accessibilityLabel="اكتب سؤالك للمحاضر"
          style={localStyles.input}
          placeholder="اكتب سؤالك..."
          value={draft}
          onChangeText={setDraft}
          maxLength={1000}
          multiline
        />
        <AppButton
          label={busy ? 'جارٍ الإرسال...' : 'إرسال السؤال'}
          variant="primary"
          onPress={() => void submitQuestion()}
        />

        <AppButton
          label={handRaised ? 'إنزال اليد' : 'رفع اليد'}
          variant={handRaised ? 'secondary' : 'primary'}
          onPress={() => void toggleHand()}
        />

        {canModerate && hands.length ? (
          <View style={localStyles.form}>
            <Text style={styles.sectionTitle}>أيدٍ مرفوعة</Text>
            {hands.map((hand) => (
              <View key={hand.userId} style={localStyles.question}>
                <Text style={styles.text}>{hand.name}</Text>
                <View style={localStyles.actions}>
                  <AppButton
                    label="إنزال اليد"
                    variant="secondary"
                    onPress={() => void clearHand(hand)}
                  />
                  <AppButton
                    label="إزالة من اللقاء"
                    variant="danger"
                    onPress={() => setPendingRemoval(hand)}
                  />
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {questions.length ? (
          <View style={localStyles.form}>
            <Text style={styles.sectionTitle}>الأسئلة</Text>
            {questions.map((question) => (
              <View key={question.id} style={localStyles.question}>
                <View style={localStyles.meta}>
                  <Text style={styles.muted}>{question.author.name}</Text>
                  <Text style={styles.tiny}>{STATUS_LABEL[question.status]}</Text>
                </View>
                <Text style={styles.text}>{question.body}</Text>
                {question.answer ? (
                  <Text style={[styles.text, { color: colors.primary }]}>{question.answer}</Text>
                ) : null}

                {canModerate && question.status !== 'REMOVED' ? (
                  <View style={localStyles.form}>
                    <TextInput
                      accessibilityLabel="نص الإجابة"
                      style={localStyles.input}
                      placeholder="اكتب الإجابة..."
                      value={answers[question.id] ?? ''}
                      onChangeText={(value) =>
                        setAnswers((previous) => ({ ...previous, [question.id]: value }))
                      }
                      maxLength={2000}
                    />
                    <View style={localStyles.actions}>
                      <AppButton
                        label="إجابة"
                        variant="primary"
                        onPress={() => void moderate(question, 'ANSWER')}
                      />
                      <AppButton
                        label="إخفاء"
                        variant="secondary"
                        onPress={() => void moderate(question, 'HIDE')}
                      />
                      <AppButton
                        label="حذف"
                        variant="danger"
                        onPress={() => void moderate(question, 'REMOVE')}
                      />
                    </View>
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        ) : (
          <Text style={styles.muted}>لا توجد أسئلة بعد.</Text>
        )}
      </View>

      <ConfirmDialog
        visible={pendingRemoval !== null}
        title="إزالة المشارك"
        message={`ستتم إزالة ${pendingRemoval?.name ?? 'المشارك'} من اللقاء.`}
        consequence="يفقد المشارك صلاحية دخول الغرفة حتى نهاية الجلسة."
        confirmLabel="إزالة"
        busy={busy}
        onConfirm={() => void confirmRemoval()}
        onCancel={() => setPendingRemoval(null)}
      />
    </>
  );

  return embedded ? (
    content
  ) : (
    <CollapsibleSection
      title="الأسئلة والمشاركة"
      count={questions.filter((question) => question.status === 'PENDING').length}
    >
      {content}
    </CollapsibleSection>
  );
}
