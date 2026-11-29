import { StyleSheet, View } from 'react-native';
import { Text } from './ui/Typography';
import { Icon } from './Icon';
import { formatDate } from '../api/client';
import type { LiveSession } from '../api/types';
import { formatTime } from '../api/schedule';
import { Badge, AppButton } from './ui';
import {
  colors,
  elevation,
  font,
  fontSize,
  lineHeight,
  radius,
  space,
  styles,
} from '../theme';

/** Shared live-session row used by the session list and the scheduler. */
export function SessionCard({
  session,
  canManage,
  showDate = true,
  onChangeStatus,
  onJoin,
}: {
  session: LiveSession;
  canManage: boolean;
  showDate?: boolean;
  onChangeStatus: (session: LiveSession, action: 'start' | 'end') => void;
  onJoin: (session: LiveSession) => void;
}) {
  const active = session.status === 'SCHEDULED' || session.status === 'LIVE';
  const live = session.status === 'LIVE';

  return (
    <View
      style={localStyles.card}
      accessible
      accessibilityLabel={`لقاء ${session.course?.title ?? ''}`}
    >
      <View style={localStyles.head}>
        <View style={localStyles.iconWrap}>
          <Icon name={live ? 'live' : 'schedule'} size={22} color={colors.primary} />
        </View>
        <View style={localStyles.headCopy}>
          <Text style={localStyles.title} numberOfLines={2}>
            {session.course?.title ?? 'لقاء'}
          </Text>
          <Text style={styles.tiny}>المدرسة: {session.school?.name ?? '—'}</Text>
        </View>
        <Badge status={session.status} icon />
      </View>

      {session.instructor?.specializations.length ? (
        <Text style={styles.tiny}>
          تخصص المدرس: {session.instructor.specializations.join('، ')}
        </Text>
      ) : null}

      <View style={localStyles.meta}>
        <View style={localStyles.metaItem}>
          <Text style={styles.muted}>{showDate ? formatDate(session.scheduledAt) : formatTime(session.scheduledAt)}</Text>
          <Icon name="clock" size={16} color={colors.muted} />
        </View>
        <View style={localStyles.metaItem}>
          <Text style={styles.tiny}>
            المصدر: {session.deliverySource === 'PLATFORM' ? 'مدرسو المنصة' : 'معلمو المدرسة'}
            {session.deliveryException ? ' · استثناء' : ''}
          </Text>
          <Icon name="info" size={16} color={colors.muted} />
        </View>
      </View>

      {active ? (
        <View style={localStyles.actions}>
          {canManage && session.status === 'SCHEDULED' ? (
            <AppButton
              label="بدء اللقاء"
              icon="play"
              hint="يبدأ اللقاء ويسمح للطلاب بالانضمام"
              onPress={() => onChangeStatus(session, 'start')}
              style={localStyles.actionButton}
              textStyle={localStyles.actionText}
            />
          ) : null}
          {canManage && live ? (
            <AppButton
              label="إنهاء اللقاء"
              variant="secondary"
              icon="close"
              hint="ينهي اللقاء الحالي"
              onPress={() => onChangeStatus(session, 'end')}
              style={localStyles.actionButton}
              textStyle={localStyles.actionText}
            />
          ) : null}
          <AppButton
            label="انضمام"
            variant={canManage ? 'secondary' : 'primary'}
            icon="live"
            onPress={() => onJoin(session)}
            style={localStyles.actionButton}
            textStyle={localStyles.actionText}
          />
        </View>
      ) : null}
    </View>
  );
}

const localStyles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.neutral,
    padding: space.lg,
    marginBottom: space.md,
    gap: space.sm,
    ...elevation.soft,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headCopy: { flex: 1, gap: space.xs },
  title: {
    fontFamily: font.bold,
    fontSize: fontSize.card,
    lineHeight: lineHeight.card,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  meta: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexShrink: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.xs },
  actionButton: { flexGrow: 1, flexBasis: 120, paddingHorizontal: space.sm },
  actionText: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: '500',
  },
});
