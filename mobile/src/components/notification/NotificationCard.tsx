import { Pressable, StyleSheet, View } from 'react-native';
import type { NotificationDto } from '../../api/types';
import { colors, elevation, font, fontSize, lineHeight, radius, space, styles as themeStyles } from '../../theme';
import { rtlViewProps } from '../../webRtl';
import { Text } from '../ui/Typography';
import { NotificationActions } from './NotificationActions';
import { NotificationTypeIcon } from './NotificationTypeIcon';
import { RelativeTimestamp } from './RelativeTimestamp';
import { UnreadIndicator } from './UnreadIndicator';
import { contextualActionHint } from './notificationModel';

/** One white, rounded notification card with type styling and real actions only. */
export function NotificationCard({
  notification,
  onOpen,
  onManage,
  busy = false,
}: {
  notification: NotificationDto;
  onOpen: (notification: NotificationDto) => void;
  onManage: (notification: NotificationDto) => void;
  busy?: boolean;
}) {
  const unread = !notification.readAt;
  const hint = contextualActionHint(notification);

  return (
    <View style={[localStyles.card, unread && localStyles.unread]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`فتح الإشعار: ${notification.title}${unread ? '، غير مقروء' : ''}`}
        accessibilityHint={notification.body}
        onPress={() => onOpen(notification)}
        hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
        style={({ pressed }) => [localStyles.press, pressed && localStyles.pressed]}
      >
        <View {...rtlViewProps} style={localStyles.head}>
          <NotificationTypeIcon notification={notification} />
          <View style={localStyles.copy}>
            <View {...rtlViewProps} style={localStyles.titleRow}>
              <Text style={localStyles.title} numberOfLines={2}>
                {notification.title}
              </Text>
              <UnreadIndicator unread={unread} />
            </View>
            <Text style={localStyles.body} numberOfLines={2}>
              {notification.body}
            </Text>
            <RelativeTimestamp createdAt={notification.createdAt} style={themeStyles.tiny} />
          </View>
        </View>
      </Pressable>
      <NotificationActions
        action={hint ? { ...hint, onPress: () => onOpen(notification) } : null}
        busy={busy}
        onManage={() => onManage(notification)}
      />
    </View>
  );
}

const localStyles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.neutral,
    borderRadius: radius.lg,
    padding: space.lg,
    ...elevation.soft,
  },
  unread: { borderColor: colors.lavender },
  press: { borderRadius: radius.sm },
  pressed: { opacity: 0.82 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  copy: { flex: 1, gap: space.xs },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  title: {
    flex: 1,
    fontFamily: font.bold,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  body: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny + 1,
    lineHeight: lineHeight.tiny + 2,
    color: colors.muted,
    textAlign: 'right',
  },
});
