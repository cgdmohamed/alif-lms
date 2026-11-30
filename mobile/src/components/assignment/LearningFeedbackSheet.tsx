import { StyleSheet, View } from 'react-native';
import type { Submission } from '../../api/types';
import { formatScheduleDateTime } from '../../api/schedule';
import { AppButton } from '../ui/AppButton';
import { BottomSheet } from '../ui/BottomSheet';
import { StatusArtwork, type StatusArtworkState } from '../ui/StatusArtwork';
import { Text } from '../ui/Typography';
import { AssignmentScore } from './AssignmentScore';
import type { AssignmentItem } from './assignmentModel';
import { colors, font, fontSize, lineHeight, radius, space } from '../../theme';

/** Shows real submission feedback from the existing submissions endpoint. */
export function LearningFeedbackSheet({
  visible,
  item,
  submission,
  onClose,
  onOpenAssignment,
}: {
  visible: boolean;
  item: AssignmentItem | null;
  submission: Submission | null;
  onClose: () => void;
  onOpenAssignment: () => void;
}) {
  if (!item) return null;
  const graded = item.state === 'graded';
  const returned = item.submissionStatus === 'RETURNED';
  const artwork: StatusArtworkState = graded ? 'passed' : 'pending';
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

  return (
    <BottomSheet
      visible={visible}
      title={title}
      centerTitle
      ghostClose
      backdropColor="rgba(15, 23, 42, 0.24)"
      close={onClose}
    >
      <View style={localStyles.content}>
        <View style={localStyles.artStage} accessible={false}
          importantForAccessibility="no-hide-descendants" pointerEvents="none">
          <StatusArtwork status={artwork} />
        </View>
        <Text style={localStyles.description} accessibilityLiveRegion="polite">{description}</Text>

        {graded ? (
          <AssignmentScore points={submission?.points} maxPoints={item.maxPoints} />
        ) : null}
        {submission?.submittedAt ? (
          <Text style={localStyles.meta}>
            تاريخ التسليم: {formatScheduleDateTime(submission.submittedAt)}
          </Text>
        ) : null}
        {submission?.feedback ? (
          <View style={localStyles.feedback}>
            <Text style={localStyles.feedbackTitle}>ملاحظة المعلم</Text>
            <Text style={localStyles.feedbackText}>{submission.feedback}</Text>
          </View>
        ) : null}

        <AppButton
          label="افتح التكليف"
          icon="forward"
          onPress={onOpenAssignment}
          style={localStyles.action}
        />
      </View>
    </BottomSheet>
  );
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
