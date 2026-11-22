import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { api, formatDate } from '../api/client';
import type { LiveSession, RtcToken } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { colors, styles } from '../theme';

const STATUS_LABELS: Record<string, string> = {
  SCHEDULED: 'قريباً',
  LIVE: 'مباشر الآن',
  ENDED: 'انتهت',
  CANCELLED: 'ملغية',
};

export function LiveScreen({
  onJoin,
}: {
  onJoin: (session: LiveSession, token: RtcToken) => void;
}) {
  const { me } = useAuth();
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setSessions(await api<LiveSession[]>('/live/sessions'));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الجلسات');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const changeStatus = async (session: LiveSession, action: 'start' | 'end') => {
    try {
      await api(`/live/sessions/${session.id}/${action}`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تغيير حالة الجلسة');
    }
  };

  const join = async (session: LiveSession) => {
    try {
      const token = await api<RtcToken>(`/live/sessions/${session.id}/token`, { method: 'POST' });
      onJoin(session, token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر الحصول على توكن الانضمام');
    }
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
    >
      <Text style={styles.title}>جلسات اللايف</Text>
      <Text style={styles.muted}>الجلسات المتاحة لك حسب مدرستك وتراخيصها.</Text>

      {error ? (
        <View style={styles.bannerError}>
          <Text style={styles.bannerErrorText}>{error}</Text>
        </View>
      ) : null}

      {sessions.length === 0 && !loading ? (
        <View style={styles.card}>
          <Text style={styles.text}>لا توجد جلسات حالياً.</Text>
        </View>
      ) : null}

      {sessions.map((session) => {
        const canManage =
          me?.id === session.instructorId ||
          me?.schoolRole === 'SCHOOL_ADMIN' ||
          me?.globalRole === 'PLATFORM_OWNER';
        const active = session.status === 'SCHEDULED' || session.status === 'LIVE';
        return (
          <View key={session.id} style={styles.listItem}>
            <View style={styles.row}>
              <Text style={[styles.sectionTitle, { flex: 1 }]}>{session.course?.title ?? 'جلسة'}</Text>
              <View
                style={[
                  styles.badge,
                  session.status === 'LIVE' ? { backgroundColor: colors.dangerLight } : undefined,
                ]}
              >
                <Text
                  style={{
                    color: session.status === 'LIVE' ? colors.danger : colors.primary,
                    fontSize: 12,
                  }}
                >
                  {STATUS_LABELS[session.status] ?? session.status}
                </Text>
              </View>
            </View>
            <Text style={styles.muted}>تخصص: {session.school?.name ?? '—'}</Text>
            <Text style={styles.muted}>الموعد: {formatDate(session.scheduledAt)}</Text>
            <Text style={styles.tiny}>
              المصدر: {session.deliverySource === 'PLATFORM' ? 'مدرسو المنصة' : 'معلمو المدرسة'}
              {session.deliveryException ? ' · استثناء' : ''}
            </Text>
            {active ? (
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                {canManage && session.status === 'SCHEDULED' ? (
                  <TouchableOpacity
                    style={[styles.button, { paddingVertical: 8, paddingHorizontal: 14 }]}
                    onPress={() => void changeStatus(session, 'start')}
                  >
                    <Text style={styles.buttonText}>بدء الجلسة</Text>
                  </TouchableOpacity>
                ) : null}
                {canManage && session.status === 'LIVE' ? (
                  <TouchableOpacity
                    style={[styles.button, styles.buttonSecondary, { paddingVertical: 8, paddingHorizontal: 14 }]}
                    onPress={() => void changeStatus(session, 'end')}
                  >
                    <Text style={styles.buttonSecondaryText}>إنهاء</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  style={[styles.button, styles.buttonSecondary, { paddingVertical: 8, paddingHorizontal: 14 }]}
                  onPress={() => void join(session)}
                >
                  <Text style={styles.buttonSecondaryText}>انضمام</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        );
      })}
    </ScrollView>
  );
}
