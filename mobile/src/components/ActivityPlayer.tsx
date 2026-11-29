import { useEffect, useRef, useState, type ReactElement } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from './ui/Typography';
import {
  blankPassage,
  emptyAnswer,
  type ActivityAnswer,
  type ActivityConfig,
  type ActivityKind,
} from '@alif/activities';
import { api } from '../api/client';
import { createRequestId } from '../api/deviceId';
import type { ActivityResult, Lesson, LiveActivityLaunchView, Question } from '../api/types';
import { Icon } from './Icon';
import type { IconName } from './icons';
import { colors, elevation, fontSize, font, lineHeight, minTouch, radius, space } from '../theme';
import { AppButton } from './ui/AppButton';
import { ResultSummary } from './ui/LearningFeedback';
import { Banner } from './ui/Banner';
import { SelectableOption } from './ui/SelectableOption';

const KIND_LABELS: Record<ActivityKind, string> = {
  SINGLE_CHOICE: 'اختر الإجابة الصحيحة',
  MULTIPLE_CHOICE: 'اختر كل الإجابات الصحيحة',
  TRUE_FALSE: 'صح أم خطأ',
  CROSSWORD: 'الكلمات المتقاطعة',
  WORD_SEARCH: 'ابحث عن الكلمات',
  MATCHING: 'طابق بين العناصر',
  ORDERING: 'رتّب العناصر',
  FILL_IN_THE_BLANKS: 'املأ الفراغات',
  POLL: 'شارك برأيك',
  OPEN: 'إجابة مفتوحة',
};

/** Existing semantic icons only; never adds or invents activity types. */
const KIND_ICONS: Record<ActivityKind, IconName> = {
  SINGLE_CHOICE: 'circle',
  MULTIPLE_CHOICE: 'list',
  TRUE_FALSE: 'check',
  CROSSWORD: 'document',
  WORD_SEARCH: 'document',
  MATCHING: 'refresh',
  ORDERING: 'list',
  FILL_IN_THE_BLANKS: 'document',
  POLL: 'question',
  OPEN: 'document',
};

function updateAnswer(
  answer: ActivityAnswer,
  patch: Partial<ActivityAnswer>,
): ActivityAnswer {
  return { ...answer, ...patch } as ActivityAnswer;
}

function formatSeconds(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * One generic renderer for every shared activity kind. The same component
 * serves QUIZ/PRACTICE and live launches; live submissions use the snapshot
 * frozen on the server at launch time.
 */
export function ActivityPlayer({
  lesson,
  liveLaunch,
  question,
  initialAnswer,
  onAnswerChange,
}: {
  lesson?: Lesson;
  liveLaunch?: LiveActivityLaunchView;
  /** Quiz question mode: the parent owns the final quiz submission. */
  question?: Question;
  /** Parent-held answer so reopening a quiz shows the learner's previous input. */
  initialAnswer?: ActivityAnswer;
  onAnswerChange?: (answer: ActivityAnswer) => void;
}): ReactElement | null {
  const config = (liveLaunch?.config ?? question?.activityConfig ?? lesson?.activityConfig) as
    | ActivityConfig
    | undefined;
  const [answer, setAnswer] = useState<ActivityAnswer>(() =>
    initialAnswer ?? (config ? emptyAnswer(config.kind) : { kind: 'OPEN', text: '' }),
  );
  const [remaining, setRemaining] = useState<number | null>(null);
  const [result, setResult] = useState<ActivityResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestKey = useRef(createRequestId());
  // The countdown and submission timestamp must survive effect reruns/remounts.
  const launchedAtMs = liveLaunch?.launchedAt ? Date.parse(liveLaunch.launchedAt) : NaN;
  const startedAtRef = useRef(Number.isFinite(launchedAtMs) ? launchedAtMs : Date.now());
  const answerCallbackRef = useRef(onAnswerChange);
  const answerTouchedRef = useRef(false);

  useEffect(() => {
    answerCallbackRef.current = onAnswerChange;
  }, [onAnswerChange]);

  // Parent-owned quiz answers are synced after commit, never from inside the
  // state updater, so rapid edits stay in order without render-phase callbacks.
  useEffect(() => {
    if (answerTouchedRef.current) answerCallbackRef.current?.(answer);
  }, [answer]);

  useEffect(() => {
    if (!config?.timeLimitSeconds) {
      setRemaining(null);
      return;
    }
    const started = startedAtRef.current;
    const update = () => {
      const elapsed = Number.isFinite(started)
        ? Math.max(0, Math.floor((Date.now() - started) / 1000))
        : 0;
      setRemaining(Math.max(0, config.timeLimitSeconds! - elapsed));
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [config]);

  if (!config) return null;

  function patch(patchValue: Partial<ActivityAnswer>) {
    answerTouchedRef.current = true;
    setAnswer((current) => updateAnswer(current, patchValue));
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const startedAt = new Date(startedAtRef.current).toISOString();
      setResult(
        await api<ActivityResult>(
          `/activities/lessons/${liveLaunch?.lessonId ?? lesson?.id}/submit`,
          {
            method: 'POST',
            body: {
              answer,
              startedAt,
              ...(liveLaunch
                ? {
                    mode: 'LIVE',
                    liveSessionId: liveLaunch.sessionId,
                    launchId: liveLaunch.launchId,
                    groupKey: liveLaunch.groupKey,
                    idempotencyKey: requestKey.current,
                  }
                : { mode: 'PRACTICE', idempotencyKey: requestKey.current }),
            },
          },
        ),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذر إرسال النشاط');
    } finally {
      setBusy(false);
    }
  }

  let fields = null;
  if (config.kind === 'SINGLE_CHOICE' || config.kind === 'POLL') {
    const selected =
      answer.kind === 'SINGLE_CHOICE'
        ? answer.choiceIndex
        : answer.kind === 'POLL'
          ? answer.optionIndex
          : null;
    fields = config.options.map((option, index) => (
      <SelectableOption
        key={index}
        label={option}
        selected={selected === index}
        onPress={() =>
          patch(
            config.kind === 'POLL'
              ? { kind: 'POLL', optionIndex: index }
              : { kind: 'SINGLE_CHOICE', choiceIndex: index },
          )
        }
      />
    ));
  } else if (config.kind === 'MULTIPLE_CHOICE' && answer.kind === 'MULTIPLE_CHOICE') {
    fields = config.options.map((option, index) => (
      <SelectableOption
        key={index}
        role="checkbox"
        label={option}
        selected={answer.choiceIndexes.includes(index)}
        onPress={() =>
          patch({
            choiceIndexes: answer.choiceIndexes.includes(index)
              ? answer.choiceIndexes.filter((value) => value !== index)
              : [...answer.choiceIndexes, index],
          })
        }
      />
    ));
  } else if (config.kind === 'TRUE_FALSE') {
    fields = [
      { label: 'صح', value: true },
      { label: 'خطأ', value: false },
    ].map((choice) => (
      <SelectableOption
        key={choice.label}
        label={choice.label}
        selected={answer.kind === 'TRUE_FALSE' && answer.value === choice.value}
        onPress={() => patch({ kind: 'TRUE_FALSE', value: choice.value })}
      />
    ));
  } else if (config.kind === 'CROSSWORD' && answer.kind === 'CROSSWORD') {
    fields = config.clues.map((clue) => (
      <View key={clue.id} style={localStyles.field}>
        <Text style={localStyles.label}>
          {clue.clue || `كلمة ${clue.length} أحرف`}
        </Text>
        <TextInput
          style={localStyles.input}
          accessibilityLabel={clue.clue || `الكلمة ${clue.id}`}
          value={answer.entries[clue.id] ?? ''}
          onChangeText={(value) =>
            patch({ entries: { ...answer.entries, [clue.id]: value } })
          }
        />
      </View>
    ));
  } else if (config.kind === 'WORD_SEARCH' && answer.kind === 'WORD_SEARCH') {
    fields = (
      <>
        <View style={localStyles.grid}>
          {config.grid.map((row, rowIndex) => (
            <Text key={rowIndex} style={localStyles.gridRow}>
              {row.join(' ')}
            </Text>
          ))}
        </View>
        {config.targets.map((target) => (
          <SelectableOption
            key={target.id}
            role="checkbox"
            label={target.label}
            selected={answer.selectedWordIds.includes(target.id)}
            onPress={() =>
              patch({
                selectedWordIds: answer.selectedWordIds.includes(target.id)
                  ? answer.selectedWordIds.filter((id) => id !== target.id)
                  : [...answer.selectedWordIds, target.id],
              })
            }
          />
        ))}
      </>
    );
  } else if (config.kind === 'MATCHING' && answer.kind === 'MATCHING') {
    fields = config.left.map((left) => (
      <View key={left} style={localStyles.field}>
        <Text style={localStyles.label}>{left}</Text>
        <TextInput
          style={localStyles.input}
          accessibilityLabel={`ما يقابل ${left}`}
          placeholder={config.right.join(' / ')}
          value={answer.pairs[left] ?? ''}
          onChangeText={(value) => patch({ pairs: { ...answer.pairs, [left]: value } })}
        />
      </View>
    ));
  } else if (config.kind === 'ORDERING' && answer.kind === 'ORDERING') {
    fields = config.items.map((item, index) => (
      <View key={`${item}-${index}`} style={localStyles.field}>
        <Text style={localStyles.label}>{index + 1}</Text>
        <TextInput
          style={localStyles.input}
          accessibilityLabel={`العنصر رقم ${index + 1}`}
          value={answer.orderedIds[index] ?? ''}
          onChangeText={(value) => {
            const ordered = [...answer.orderedIds];
            ordered[index] = value;
            patch({ orderedIds: ordered });
          }}
        />
      </View>
    ));
  } else if (config.kind === 'FILL_IN_THE_BLANKS' && answer.kind === 'FILL_IN_THE_BLANKS') {
    const passage = blankPassage(config);
    fields = (
      <>
        {passage ? <Text style={localStyles.passage}>{passage}</Text> : null}
        {config.blankIds.map((id, index) => (
          <View key={id} style={localStyles.field}>
            <Text style={localStyles.label}>الفراغ {index + 1}</Text>
            <TextInput
              style={localStyles.input}
              accessibilityLabel={`الفراغ ${index + 1}`}
              value={answer.blanks[id] ?? ''}
              onChangeText={(value) => patch({ blanks: { ...answer.blanks, [id]: value } })}
            />
          </View>
        ))}
      </>
    );
  } else if (config.kind === 'OPEN' && answer.kind === 'OPEN') {
    fields = (
      <TextInput
        style={[localStyles.input, localStyles.multiline]}
        accessibilityLabel="إجابتك"
        multiline
        value={answer.text}
        onChangeText={(value) => patch({ text: value })}
      />
    );
  }

  const statusMessage = result
    ? result.resultStatus === 'PENDING'
      ? `تم التسجيل — في انتظار التصحيح (${result.maxScore} نقطة)`
      : result.resultStatus === 'POLL'
        ? 'تم تسجيل رأيك'
        : result.resultStatus === 'GRADED' ? 'تم تصحيح المحاولة' : 'لا توجد درجة نهائية لهذه المحاولة'
    : null;

  return (
    <View style={[localStyles.card, question && localStyles.embeddedCard]}>
      <View style={localStyles.header}>
        <View style={localStyles.headerIcon}>
          <Icon name={KIND_ICONS[config.kind]} size={22} color={colors.primary} />
        </View>
        <View style={localStyles.headerCopy}>
          {liveLaunch?.title ? (
            <Text style={localStyles.title} accessibilityRole="header">
              {liveLaunch.title}
            </Text>
          ) : null}
          <Text style={localStyles.kind}>{KIND_LABELS[config.kind]}</Text>
        </View>
        {remaining !== null ? (
          <View style={localStyles.timer}>
            <Icon name="clock" size={14} color={colors.primary} />
            <Text accessibilityLiveRegion="polite" style={localStyles.timerText}>
              {formatSeconds(remaining)}
            </Text>
          </View>
        ) : null}
      </View>
      <ScrollView nestedScrollEnabled style={localStyles.fields}>
        {fields}
      </ScrollView>
      {error ? <Banner tone="error" message={error} /> : null}
      {result && !question && result.resultStatus === 'GRADED' && result.scorePercent != null ? (
        <ResultSummary percent={result.scorePercent} earned={result.score} possible={result.maxScore} correct={result.correctItems} total={result.totalItems} />
      ) : statusMessage && !question ? <Banner tone="info" message={statusMessage} /> : null}
      {question ? null : (
        <AppButton label="إرسال" icon="send" busy={busy} onPress={() => void submit()} />
      )}
      {result && !question ? (
        <AppButton
          label="محاولة جديدة"
          variant="quiet"
          onPress={() => {
            requestKey.current = createRequestId();
            setResult(null);
            setAnswer(config ? emptyAnswer(config.kind) : { kind: 'OPEN', text: '' });
          }}
        />
      ) : null}
    </View>
  );
}

const localStyles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: colors.neutral,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    padding: space.lg,
    marginBottom: space.md,
    gap: space.md,
    ...elevation.soft,
  },
  // Quiz questions already sit inside a panel; keep one visual surface there.
  embeddedCard: {
    borderWidth: 0,
    backgroundColor: 'transparent',
    paddingHorizontal: 0,
    paddingVertical: 0,
    marginBottom: 0,
    shadowOpacity: 0,
    elevation: 0,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  headerIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.sm,
    backgroundColor: colors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCopy: { flex: 1, gap: space.xs },
  title: {
    fontFamily: font.bold,
    fontSize: fontSize.card,
    lineHeight: 25,
    color: colors.deep,
    textAlign: 'right',
  },
  kind: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.muted,
    textAlign: 'right',
  },
  timer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.selected,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  timerText: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    color: colors.primary,
  },
  fields: { maxHeight: 320, gap: space.xs },
  field: { gap: space.xs, marginBottom: space.sm },
  label: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.deep,
    textAlign: 'right',
  },
  passage: {
    fontFamily: font.regular,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    color: colors.text,
    textAlign: 'right',
    backgroundColor: colors.soft,
    borderRadius: radius.sm,
    padding: space.md,
    marginBottom: space.sm,
  },
  input: {
    minHeight: minTouch,
    borderWidth: 1,
    borderColor: colors.neutral,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    fontFamily: font.regular,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    color: colors.text,
    textAlign: 'right',
  },
  multiline: { minHeight: 120, textAlignVertical: 'top' },
  grid: {
    borderWidth: 1,
    borderColor: colors.neutral,
    borderRadius: radius.md,
    backgroundColor: colors.soft,
    padding: space.md,
    marginBottom: space.sm,
    gap: space.xs,
  },
  gridRow: {
    fontFamily: font.medium,
    fontSize: fontSize.body,
    letterSpacing: 2,
    color: colors.text,
    textAlign: 'center',
  },
});
