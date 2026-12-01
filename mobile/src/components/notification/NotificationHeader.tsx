import { colors, fontSize, lineHeight, space } from '../../theme';
import { AppButton } from '../ui/AppButton';
import { ScreenHeader } from '../ui/ScreenHeader';

/** Compact inbox header built on the shared shell header with mark-all action. */
export function NotificationHeader({
  unreadCount,
  busy = false,
  onMarkAll,
  onNavigateProfile,
}: {
  unreadCount: number;
  busy?: boolean;
  onMarkAll: () => void;
  onNavigateProfile: () => void;
}) {
  return (
    <ScreenHeader
      title="الإشعارات"
      subtitle={unreadCount > 0 ? `${unreadCount} إشعار غير مقروء` : 'كل إشعاراتك مقروءة'}
      subtitleLive
      onProfile={onNavigateProfile}
      actions={
        <AppButton
          label={busy ? 'جارٍ التحديث...' : 'تحديد الكل كمقروء'}
          icon="check"
          variant="quiet"
          onPress={onMarkAll}
          disabled={unreadCount === 0}
          busy={busy}
          style={{ paddingHorizontal: space.md, flexShrink: 1 }}
          textStyle={{ fontSize: fontSize.tiny, lineHeight: lineHeight.tiny, color: colors.primary }}
        />
      }
    />
  );
}
