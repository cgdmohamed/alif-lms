import { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import type { Achievement } from '../../api/types';
import {
  colors,
  font,
  fontSize,
  lineHeight,
  motion as motionTokens,
  space,
} from '../../theme';
import { useReducedMotion } from './motion';
import { AppButton } from './AppButton';
import { BottomSheet } from './BottomSheet';
import { StatusArtwork, type StatusArtworkState } from './StatusArtwork';
import { Text } from './Typography';

export type AchievementEvent =
  | 'lesson'
  | 'assignment'
  | 'quiz'
  | 'activity'
  | 'achievement';

type AchievementCopy = { title: string; description: string };

function achievementCopy(
  items: Achievement[],
  event: AchievementEvent,
  status: StatusArtworkState,
): AchievementCopy {
  const course = items.find((item) => item.key.startsWith('COURSE:'));
  if (course) {
    return {
      title: 'أكملت الدورة',
      description: course.courseTitle
        ? `أنهيت جميع عناصر ${course.courseTitle}. واصل رحلة التعلم.`
        : 'أنهيت جميع عناصر الدورة. واصل رحلة التعلم.',
    };
  }

  if (event === 'assignment') {
    return {
      title: 'تم تسليم التكليف',
      description: 'استلمنا تسليمك، وسيُراجعه المعلم لاحقاً. واصل التعلّم.',
    };
  }

  if (status === 'pending') {
    return {
      title: 'تم إرسال النشاط',
      description: 'استلمنا إجابتك، وستُراجع لاحقاً. واصل التعلّم.',
    };
  }

  if (status === 'passed') {
    return { title: 'أنجزت النشاط', description: 'تم تسجيل نتيجتك. واصل رحلة التعلم.' };
  }

  if (status === 'failed' || status === 'retry') {
    return {
      title: 'تحتاج إلى محاولة أخرى',
      description: 'لم تُسجّل نتيجة هذه المحاولة. يمكنك المحاولة مرة أخرى.',
    };
  }

  if (event === 'lesson') {
    return { title: 'أكملت الدرس', description: 'واصل رحلة التعلم لتحقيق المزيد.' };
  }

  if (event === 'quiz' || event === 'activity') {
    return { title: 'أنجزت النشاط', description: 'واصل رحلة التعلم لتحقيق المزيد.' };
  }

  const first = items[0];
  if (first?.key === 'FIRST_LESSON') {
    return { title: 'أول إكمال', description: 'أكملت أول عنصر تعليمي في رحلتك.' };
  }
  if (first?.key === 'TEN_LESSONS') {
    return { title: 'عشرة عناصر مكتملة', description: 'أنجزت عشرة عناصر تعليمية. واصل التقدّم.' };
  }
  return { title: 'إنجاز جديد', description: 'واصل رحلة التعلم لتحقيق المزيد.' };
}

function useCelebrationEntrance(visible: boolean) {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(reduced || !visible ? 1 : 0)).current;

  useEffect(() => {
    if (!visible || reduced) {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    const run = Animated.timing(progress, {
      toValue: 1,
      duration: motionTokens.standard,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    });
    run.start();
    return () => run.stop();
  }, [progress, reduced, visible]);

  return {
    opacity: progress,
    translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }),
  };
}

export function AchievementBottomSheet({
  visible,
  achievements,
  event,
  status,
  onClose,
  onContinue,
}: {
  visible: boolean;
  achievements: Achievement[];
  event: AchievementEvent;
  /** Only pass when the source result has an explicit pending/failed state. */
  status?: StatusArtworkState;
  onClose: () => void;
  onContinue?: () => void;
}) {
  const isCourseCompletion = achievements.some((item) => item.key.startsWith('COURSE:'));
  const visualStatus: StatusArtworkState = isCourseCompletion
    ? 'success'
    : status ?? (event === 'assignment' ? 'pending' : 'success');
  const copy = achievementCopy(achievements, event, visualStatus);
  const entrance = useCelebrationEntrance(visible);

  return (
    <BottomSheet
      visible={visible && achievements.length > 0}
      title={copy.title}
      centerTitle
      ghostClose
      backdropColor="rgba(15, 23, 42, 0.24)"
      close={onClose}
    >
      <Animated.View
        style={[
          localStyles.content,
          { opacity: entrance.opacity, transform: [{ translateY: entrance.translateY }] },
        ]}
      >
        <Text style={localStyles.description} accessibilityLiveRegion="polite">
          {copy.description}
        </Text>
        <View style={localStyles.artStage} accessible={false}
          importantForAccessibility="no-hide-descendants" pointerEvents="none">
          <StatusArtwork status={visualStatus} />
        </View>
        <AppButton
          label="متابعة التعلّم"
          icon="check"
          onPress={onContinue ?? onClose}
          style={localStyles.cta}
        />
      </Animated.View>
    </BottomSheet>
  );
}

const localStyles = StyleSheet.create({
  content: {
    alignItems: 'center',
    gap: space.lg,
    paddingVertical: space.md,
  },
  description: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.muted,
    textAlign: 'center',
  },
  artStage: {
    width: 240,
    height: 150,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cta: {
    width: '100%',
  },
});
