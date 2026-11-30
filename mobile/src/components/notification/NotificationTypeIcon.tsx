import { StyleSheet, View } from 'react-native';
import type { NotificationDto } from '../../api/types';
import { radius } from '../../theme';
import { Icon } from '../Icon';
import { notificationStyle, notificationVariant } from './notificationModel';

/** Small tinted icon that makes the notification type readable at a glance. */
export function NotificationTypeIcon({ notification }: { notification: NotificationDto }) {
  const { icon, color, tint } = notificationStyle(notificationVariant(notification));
  return (
    <View accessible={false} style={[localStyles.wrap, { backgroundColor: tint }]}>
      <Icon name={icon} size={22} color={color} />
    </View>
  );
}

const localStyles = StyleSheet.create({
  wrap: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
