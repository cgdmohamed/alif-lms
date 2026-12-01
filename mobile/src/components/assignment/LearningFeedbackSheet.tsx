import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Submission } from '../../api/types';
import { formatScheduleDateTime } from '../../api/schedule';
import type { IconName } from '../icons';
import { AppButton, type ButtonVariant } from '../ui/AppButton';
import { BottomSheet } from '../ui/BottomSheet';
import { StatusArtwork, type StatusArtworkState } from '../ui/StatusArtwork';
import { Text } from '../ui/Typography';
import { AssignmentScore } from './AssignmentScore';
import type { AssignmentItem } from './assignmentModel';
import { colors, font, fontSize, lineHeight, radius, space } from '../../theme';

export type LearningFeedbackAction = {
  label: string;
  onPress: () => void;
  icon?: IconName;
  variant?: ButtonVariant;
  hint?: string;
};

/** One content contract for every result variant shown in this sheet. */
export type LearningFeedbackContent = {
  sheetTitle: string;
  /** Contextual line below the illustration; the sheet header stays generic. */
  headline?: string;
  description: string;
  artwork: StatusArtworkState;
  score?: {
    points?: number | null;
    maxPoints?: number | null;
    percent?: number | null;
    tone?: 'success' | 'warning';
  };
  stats?: ReactNode;
  children?: ReactNode;
  actions: LearningFeedbackAction[];
};

/** Shows real submission feedback, or an explicit result variant supplied by a caller. */
export function LearningFeedbackSheet({
  visible,
  item,
  submission,
  onClose,
  onOpenAssignment,
  content,
}: {
  visible: boolean;
  item?: AssignmentItem | null;
  submission?: Submission | null;
  onClose: () => void;
  onOpenAssignment?: () => void;
  content?: LearningFeedbackContent | null;
}) {
  const resolved = content ?? assignmentContent(item, submission, onOpenAssignment);
  if (!resolved) return null;

  return (
    <BottomSheet
      visible={visible}
      title={resolved.sheetTitle}
      centerTitle
      ghostClose
      backdropColor="rgba(15, 23, 42, 0.24)"
      close={onClose}
    >
      <View style={localStyles.content}>
        <View style={localStyles.artStage} accessible={false}
          importantForAccessibility="no-hide-descendants" pointerEvents="none">
          <StatusArtwork status={resolved.artwork} />
        </View>
        {resolved.headline ? (
          <Text style={localStyles.headline} accessibilityLiveRegion="polite">{resolved.headline}</Text>
        ) : null}
        <Text style={localStyles.description} accessibilityLiveRegion="polite">{resolved.description}</Text>
        {resolved.score ? <AssignmentScore {...resolved.score} /> : null}
        {resolved.stats}
        {resolved.children}

        {resolved.actions.map((action, index) => (
          <AppButton
            key={`${action.label}-${index}`}
            label={action.label}
            icon={action.icon}
            variant={action.variant ?? (index === 0 ? 'primary' : 'secondary')}
            hint={action.hint}
            onPress={action.onPress}
            style={localStyles.action}
          />
        ))}
      </View>
    </BottomSheet>
  );
}

function assignmentContent(
  item: AssignmentItem | null | undefined,
  submission: Submission | null | undefined,
  onOpenAssignment: (() => void) | undefined,
): LearningFeedbackContent | null {
  if (!item) return null;
  const graded = item.state === 'graded';
  const returned = item.submissionStatus === 'RETURNED';
  const title = graded
    ? 'نتيجة التكليف'
    : returned
      ? 'أُعيد التكليف'
      : 'تم تسليم التكليف';
  const description = graded
    ? submission?.feedback
      ? 'أرفق المعلم ملاحظاته على تسليمك.'
      : 'عرض تفاصيل تسليمك من صفحة التكليف.'
    : returned
      ? 'أُعيد تكليفك إليك لتحديث تسليمك.'
      : 'استلمنا تسليمك، وسيُراجعه المعلم لاحقاً.';

  return {
    sheetTitle: title,
    description,
    artwork: graded ? 'passed' : 'pending',
    score: graded ? { points: submission?.points, maxPoints: item.maxPoints, tone: 'success' } : undefined,
    stats: submission?.submittedAt ? (
      <Text style={localStyles.meta}>
        تاريخ التسليم: {formatScheduleDateTime(submission.submittedAt)}
      </Text>
    ) : null,
    children: submission?.feedback ? (
      <View style={localStyles.feedback}>
        <Text style={localStyles.feedbackTitle}>ملاحظة المعلم</Text>
        <Text style={localStyles.feedbackText}>{submission.feedback}</Text>
      </View>
    ) : null,
    actions: onOpenAssignment
      ? [{ label: 'افتح التكليف', icon: 'forward', onPress: onOpenAssignment }]
      : [],
  };
}

const localStyles = StyleSheet.create({
  content: { alignItems: 'stretch', gap: space.sm, paddingVertical: space.sm },
  artStage: {
    width: 160,
    height: 120,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.sm,
  },
  headline: {
    fontFamily: font.bold,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'center',
  },
  description: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.muted,
    textAlign: 'center',
  },
  meta: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'center',
  },
  feedback: {
    backgroundColor: colors.soft,
    borderRadius: radius.sm,
    padding: space.md,
    gap: space.xs,
  },
  feedbackTitle: {
    fontFamily: font.bold,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.deep,
    textAlign: 'right',
  },
  feedbackText: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.text,
    textAlign: 'right',
  },
  action: { width: '100%', marginTop: space.sm },
});
