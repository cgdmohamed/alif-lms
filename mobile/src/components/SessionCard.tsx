import { Text, View } from 'react-native';
import { formatDate } from '../api/client';
import type { LiveSession } from '../api/types';
import { formatTime } from '../api/schedule';
import { Badge, AppButton } from './ui';
import { styles } from '../theme';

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
    <View style={styles.listItem} accessible accessibilityLabel={`لقاء ${session.course?.title ?? ''}`}>
      <View style={styles.row}>
        <Text style={[styles.sectionTitle, { flex: 1 }]}>{session.course?.title ?? 'لقاء'}</Text>
        <Badge status={session.status} icon />
      </View>
      <Text style={styles.muted}>المدرسة: {session.school?.name ?? '—'}</Text>
      {session.instructor?.specializations.length ? (
        <Text style={styles.tiny}>
          تخصص المدرس: {session.instructor.specializations.join('، ')}
        </Text>
      ) : null}
      <Text style={styles.muted}>
        {showDate ? formatDate(session.scheduledAt) : formatTime(session.scheduledAt)}
      </Text>
      <Text style={styles.tiny}>
        المصدر: {session.deliverySource === 'PLATFORM' ? 'مدرسو المنصة' : 'معلمو المدرسة'}
        {session.deliveryException ? ' · استثناء' : ''}
      </Text>
      {active ? (
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {canManage && session.status === 'SCHEDULED' ? (
            <AppButton
              label="بدء اللقاء"
              icon="play"
              hint="يبدأ اللقاء ويسمح للطلاب بالانضمام"
              onPress={() => onChangeStatus(session, 'start')}
            />
          ) : null}
          {canManage && live ? (
            <AppButton
              label="إنهاء اللقاء"
              variant="secondary"
              icon="close"
              hint="ينهي اللقاء الحالي"
              onPress={() => onChangeStatus(session, 'end')}
            />
          ) : null}
          <AppButton
            label="انضمام"
            variant="secondary"
            icon="live"
            onPress={() => onJoin(session)}
          />
        </View>
      ) : null}
    </View>
  );
}
