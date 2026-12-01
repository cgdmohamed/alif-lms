import { forwardRef, type ReactNode } from 'react';
import {
  StyleSheet,
  View,
  type StyleProp,
  type TextInstance,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useResponsive } from '../../hooks/useResponsive';
import { colors, font, fontSize, layout, lineHeight, radius, space } from '../../theme';
import { rtlViewProps } from '../../webRtl';
import { Text } from './Typography';
import { IconButton } from './IconButton';

export type ScreenHeaderProps = {
  title?: string;
  subtitle?: string;
  subtitleLive?: boolean;
  back?: boolean;
  onBack?: () => void;
  onProfile?: () => void;
  onNotifications?: () => void;
  unreadCount?: number;
  actions?: ReactNode;
  style?: StyleProp<ViewStyle>;
  titleStyle?: StyleProp<TextStyle>;
};

/**
 * One compact header for tab and detail routes. It grows with scaled/flexible
 * text instead of using a fixed height, and owns all shell-level actions.
 */
export const ScreenHeader = forwardRef<TextInstance, ScreenHeaderProps>(function ScreenHeader(
  {
    title,
    subtitle,
    subtitleLive = false,
    back = false,
    onBack,
    onProfile,
    onNotifications,
    unreadCount = 0,
    actions,
    style,
    titleStyle,
  },
  ref,
) {
  const showActions = Boolean(actions || onProfile || onNotifications);
  const { compact, fontScale } = useResponsive();
  const wrapActions = compact && Boolean(actions) && fontScale > 1.25;
  return (
    <View {...rtlViewProps} style={[localStyles.row, wrapActions && localStyles.wrappedRow, style]}>
      {back && onBack ? (
        <IconButton icon="back" label="رجوع" onPress={onBack} tone="muted" style={localStyles.action} />
      ) : null}
      <View style={localStyles.copy}>
        {title ? (
          <Text
            ref={ref}
            accessibilityRole="header"
            numberOfLines={fontScale > 1.25 ? undefined : 2}
            style={[localStyles.title, titleStyle]}
          >
            {title}
          </Text>
        ) : null}
        {subtitle ? (
          <Text
            style={localStyles.subtitle}
            accessibilityLiveRegion={subtitleLive ? 'polite' : undefined}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {showActions ? (
        <View {...rtlViewProps} style={[localStyles.actions, wrapActions && localStyles.wrappedActions]}>
          {actions}
          {onProfile ? (
            <IconButton icon="profile" label="حسابي" onPress={onProfile} style={localStyles.action} />
          ) : null}
          {onNotifications ? (
            <View style={localStyles.badgeWrap}>
              <IconButton
                icon="notifications"
                label={unreadCount > 0 ? `الإشعارات، ${unreadCount} إشعارات غير مقروءة` : 'الإشعارات'}
                onPress={onNotifications}
                style={localStyles.action}
              />
              {unreadCount > 0 ? (
                <View pointerEvents="none" style={localStyles.badge}>
                  <Text style={localStyles.badgeText}>{unreadCount > 99 ? '99+' : String(unreadCount)}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
});

const localStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: layout.headerContentHeight,
  },
  wrappedRow: { flexWrap: 'wrap' },
  copy: { flex: 1, minWidth: 0, gap: space.xs },
  title: {
    fontFamily: font.bold,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  subtitle: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right',
  },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  wrappedActions: { width: '100%', flexWrap: 'wrap' },
  action: { backgroundColor: colors.surface, borderWidth: 0, borderRadius: radius.pill },
  badgeWrap: { position: 'relative' },
  badge: {
    position: 'absolute',
    top: 2,
    left: 2,
    minWidth: 18,
    minHeight: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.coral,
    paddingHorizontal: space.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: colors.deep, fontSize: fontSize.tiny, fontWeight: '700' },
});
