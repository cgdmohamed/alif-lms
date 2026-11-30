import { StyleSheet, View } from 'react-native';
import { colors, fontSize, radius, space } from '../../theme';
import { rtlViewProps } from '../../webRtl';
import { AppButton } from '../ui/AppButton';
import { IconButton } from '../ui/IconButton';
import type { NotificationActionHint } from './notificationModel';

export type NotificationAction = NotificationActionHint & { onPress: () => void };

/** Contextual primary action plus the existing management sheet on every card. */
export function NotificationActions({
  action,
  busy = false,
  onManage,
}: {
  action: NotificationAction | null;
  busy?: boolean;
  onManage: () => void;
}) {
  return (
    <View {...rtlViewProps} style={localStyles.row}>
      {action ? (
        <AppButton
          label={action.label}
          icon={action.icon}
          variant="secondary"
          onPress={action.onPress}
          busy={busy}
          style={localStyles.primary}
          textStyle={localStyles.primaryText}
        />
      ) : null}
      <IconButton
        icon="more"
        label="إجراءات الإشعار"
        onPress={onManage}
        disabled={busy}
        tone="muted"
        size={20}
        style={localStyles.manage}
      />
    </View>
  );
}

const localStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.xs },
  primary: { flexShrink: 1, paddingHorizontal: space.md },
  primaryText: { fontSize: fontSize.label },
  manage: { borderColor: colors.border, borderRadius: radius.sm },
});
