import { useState } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { Text } from './Typography';
import { describeError } from '../../api/errors';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { colors, fontSize, minTouch, radius, space, styles as theme } from '../../theme';
import { AppButton } from './AppButton';

type Tone = 'error' | 'success' | 'warning' | 'info';

const TONE_STYLES: Record<Tone, { view: StyleProp<ViewStyle>; text: StyleProp<TextStyle>; icon: IconName; color: string }> = {
  error: { view: theme.bannerError, text: theme.bannerErrorText, icon: 'error', color: colors.danger },
  success: { view: theme.bannerSuccess, text: theme.bannerSuccessText, icon: 'check', color: colors.success },
  warning: { view: theme.bannerWarning, text: theme.bannerWarningText, icon: 'warning', color: colors.warning },
  info: { view: theme.bannerInfo, text: theme.bannerInfoText, icon: 'info', color: colors.info },
};

/** One status banner per action; success/loading announce politely, errors assertively. */
export function Banner({
  tone = 'info',
  message,
  actionLabel,
  onAction,
  technical,
  style,
}: {
  tone?: Tone;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Developer detail is hidden until the user opens «تفاصيل تقنية». */
  technical?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const [showTechnical, setShowTechnical] = useState(false);
  const palette = TONE_STYLES[tone];
  return (
    <View
      style={[localStyles.view, palette.view, style]}
      accessible
      accessibilityRole={tone === 'error' ? 'alert' : undefined}
      accessibilityLabel={message}
      accessibilityLiveRegion={tone === 'error' ? 'assertive' : 'polite'}
    >
      <View style={localStyles.content}>
        <Icon name={palette.icon} size={18} color={palette.color} />
        <Text style={[localStyles.text, palette.text]}>{message}</Text>
      </View>
      {technical ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="تفاصيل تقنية"
            accessibilityState={{ expanded: showTechnical }}
            onPress={() => setShowTechnical((value) => !value)}
            style={localStyles.more}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Text style={localStyles.moreText}>
              {showTechnical ? 'إخفاء التفاصيل التقنية' : 'تفاصيل تقنية'}
            </Text>
          </Pressable>
          {showTechnical ? (
            <Text style={localStyles.technical} selectable>
              {technical}
            </Text>
          ) : null}
        </>
      ) : null}
      {actionLabel && onAction ? (
        <AppButton label={actionLabel} variant="quiet" onPress={onAction} style={localStyles.action} />
      ) : null}
    </View>
  );
}

/** Maps any raw API error to short Arabic copy plus an optional retry action. */
export function ErrorBanner({
  error,
  fallback,
  onRetry,
  style,
}: {
  error: unknown;
  fallback?: string;
  onRetry?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  if (!error) return null;
  const info = describeError(error, fallback);
  return (
    <Banner
      tone="error"
      message={info.message}
      technical={info.technical}
      actionLabel={info.retryable && onRetry ? 'إعادة المحاولة' : undefined}
      onAction={onRetry}
      style={style}
    />
  );
}

const localStyles = StyleSheet.create({
  view: { borderRadius: radius.sm, padding: space.md, gap: space.sm },
  content: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  text: { flex: 1, fontSize: fontSize.tiny + 1, lineHeight: 18, textAlign: 'right' },
  more: { minHeight: minTouch, justifyContent: 'center' },
  moreText: { color: colors.muted, fontSize: fontSize.tiny, textDecorationLine: 'underline' },
  technical: {
    color: colors.muted,
    fontSize: fontSize.tiny,
    fontFamily: 'monospace',
    writingDirection: 'ltr',
    textAlign: 'left',
  },
  action: { alignSelf: 'flex-start' },
});
