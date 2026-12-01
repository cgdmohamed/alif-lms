import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { QuizResult, QuizResultItem } from '../../api/types';
import { colors, font, fontSize, lineHeight, radius, space } from '../../theme';
import { rtlViewProps } from '../../webRtl';
import {
  LearningFeedbackSheet,
  type LearningFeedbackAction,
  type LearningFeedbackContent,
} from '../assignment/LearningFeedbackSheet';
import { Icon } from '../Icon';
import { Badge } from './Badge';
import { Text } from './Typography';

/** Post-submission result surface. Closing it never clears the recorded attempt. */
export function QuizResultSheet({
  visible,
  result,
  onClose,
  onRetry,
  onContinue,
}: {
  visible: boolean;
  result: QuizResult | null;
  onClose: () => void;
  onRetry: () => void;
  onContinue?: () => void;
}) {
  const [reviewOpen, setReviewOpen] = useState(false);

  useEffect(() => {
    if (!visible) setReviewOpen(false);
  }, [visible]);

  if (!result) return null;

  const items: QuizResultItem[] = result.questionResults ?? [];
  const status = result.resultStatus ?? 'GRADED';
  const pending = status === 'PENDING' || status === 'POLL';
  const noFinalScore = status === 'UNANSWERED' || status === 'INVALID';
  const passed = status === 'GRADED' && result.scorePercent >= 50;
  const artwork = pending ? 'pending' : noFinalScore ? 'retry' : passed ? 'passed' : 'failed';
  const incorrect = Math.max(0, result.totalQuestions - result.correctAnswers);

  const headline = pending
    ? 'تم تسجيل إجاباتك'
    : noFinalScore
      ? 'لم تُسجل درجة نهائية'
      : passed
        ? 'أحسنت، اجتزت الاختبار'
        : 'تحتاج إلى مراجعة';
  const description = pending
    ? 'سيُراجع المعلم إجاباتك وتظهر النتيجة النهائية لاحقاً.'
    : noFinalScore
      ? 'أعد المحاولة بعد مراجعة الأسئلة.'
      : passed
        ? 'راجع إجاباتك لتثبيت ما تعلّمته.'
        : 'راجع الإجابات الصحيحة ثم أعد المحاولة.';

  const stats = (
    <View {...rtlViewProps} style={styles.stats} accessibilityLiveRegion="polite">
      <Text style={styles.stat}>المحاولة رقم {result.attemptNumber ?? 1}</Text>
      <Text style={styles.dot}>•</Text>
      <Text style={styles.stat}>{result.correctAnswers} صحيحة</Text>
      <Text style={styles.dot}>•</Text>
      <Text style={styles.stat}>{incorrect} خاطئة</Text>
      <Badge status={status} icon style={styles.badge} />
    </View>
  );

  const actions: LearningFeedbackAction[] = [
    {
      label: reviewOpen ? 'إخفاء المراجعة' : 'مراجعة الإجابات',
      icon: reviewOpen ? 'close' : 'quiz',
      onPress: () => setReviewOpen((open) => !open),
    },
  ];
  if (onContinue) {
    actions.push({
      label: 'متابعة التعلّم',
      icon: 'forward',
      variant: 'secondary',
      onPress: onContinue,
    });
  }
  actions.push({
    label: 'إعادة المحاولة',
    icon: 'refresh',
    variant: 'quiet',
    onPress: onRetry,
    hint: 'تُسجَّل محاولة جديدة عند إرسال الإجابات مرة أخرى',
  });

  const content: LearningFeedbackContent = {
    sheetTitle: 'نتيجة الاختبار',
    headline,
    description,
    artwork,
    score: {
      points: result.earnedPoints,
      maxPoints: result.totalPoints,
      percent: result.scorePercent,
      tone: passed ? 'success' : 'warning',
    },
    stats,
    children: reviewOpen ? <QuizAnswerReview items={items} /> : null,
    actions,
  };

  return <LearningFeedbackSheet visible={visible} content={content} onClose={onClose} />;
}

function QuizAnswerReview({ items }: { items: QuizResultItem[] }) {
  if (items.length === 0) {
    return (
      <Text style={styles.emptyReview}>
        لا توجد مراجعة تفصيلية لهذه المحاولة. يمكنك إعادة المحاولة لبدء محاولة جديدة.
      </Text>
    );
  }

  return (
    <View style={styles.review}>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        مراجعة الإجابات
      </Text>
      {items.map((item, index) => (
        <View key={`${item.ordinal}-${index}`} style={styles.questionRow}>
          <View style={styles.questionHead}>
            <View style={[styles.statusIcon, item.correct ? styles.statusCorrect : styles.statusWrong]}>
              <Icon
                name={item.correct ? 'check' : 'close'}
                size={14}
                color={item.correct ? colors.success : colors.danger}
              />
            </View>
            <Text style={styles.questionPrompt} numberOfLines={2}>
              {item.prompt ?? `السؤال ${index + 1}`}
            </Text>
          </View>
          <Text style={styles.answerLine}>
            إجابتك: {item.selectedAnswer ?? 'لم تُجب'}
          </Text>
          {item.correctAnswer ? (
            <Text style={styles.correctLine}>الإجابة الصحيحة: {item.correctAnswer}</Text>
          ) : null}
          <Text style={styles.pointsLine}>
            {item.pointsEarned} من {item.pointsPossible} نقطة
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.xs,
  },
  stat: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right',
  },
  dot: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.border,
  },
  badge: { marginInlineStart: space.xs },
  review: { gap: space.xs, marginTop: space.sm },
  sectionTitle: {
    fontFamily: font.bold,
    fontSize: fontSize.card,
    lineHeight: lineHeight.card,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  emptyReview: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.muted,
    textAlign: 'right',
  },
  questionRow: {
    gap: space.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.neutral,
    backgroundColor: colors.surface,
    padding: space.md,
  },
  questionHead: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  statusIcon: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  statusCorrect: { backgroundColor: colors.successLight },
  statusWrong: { backgroundColor: colors.dangerLight },
  questionPrompt: {
    flex: 1,
    fontFamily: font.bold,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  answerLine: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.text,
    textAlign: 'right',
  },
  correctLine: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.success,
    textAlign: 'right',
  },
  pointsLine: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right',
  },
});
