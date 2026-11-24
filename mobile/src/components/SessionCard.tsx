import { Text, TouchableOpacity, View } from 'react-native';
import { formatDate } from '../api/client';
import type { LiveSession } from '../api/types';
import { formatTime } from '../api/schedule';
import { colors, styles } from '../theme';

const STATUS_LABELS: Record<string, string> = {
  SCHEDULED: 'قريباً',
  LIVE: 'مباشر الآن',
  ENDED: 'انتهت',
  CANCELLED: 'ملغية',
};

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
    <View style={styles.listItem}>
      <View style={styles.row}>
        <Text style={[styles.sectionTitle, { flex: 1 }]}>{session.course?.title ?? 'لقاء'}</Text>
        <View style={[styles.badge, live ? { backgroundColor: colors.dangerLight } : undefined]}>
          <Text style={{ color: live ? colors.danger : colors.primary, fontSize: 12 }}>
            {STATUS_LABELS[session.status] ?? session.status}
          </Text>
        </View>
      </View>
      <Text style={styles.muted}>تخصص: {session.school?.name ?? '—'}</Text>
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
            <TouchableOpacity
              style={[styles.button, { paddingVertical: 8, paddingHorizontal: 14 }]}
              onPress={() => onChangeStatus(session, 'start')}
            >
              <Text style={styles.buttonText}>بدء اللقاء</Text>
            </TouchableOpacity>
          ) : null}
          {canManage && live ? (
            <TouchableOpacity
              style={[styles.button, styles.buttonSecondary, { paddingVertical: 8, paddingHorizontal: 14 }]}
              onPress={() => onChangeStatus(session, 'end')}
            >
              <Text style={styles.buttonSecondaryText}>إنهاء</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={[styles.button, styles.buttonSecondary, { paddingVertical: 8, paddingHorizontal: 14 }]}
            onPress={() => onJoin(session)}
          >
            <Text style={styles.buttonSecondaryText}>انضمام</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}
