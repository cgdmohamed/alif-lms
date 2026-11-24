import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { formatDate } from '../api/client';
import type { LiveSession, RtcToken } from '../api/types';
// Metro resolves this to AgoraRtc.native.tsx on devices and AgoraRtc.web.tsx on
// web; the base module exists only to give TypeScript a concrete type.
import { AgoraRtc, type RtcStatus } from '../rtc/AgoraRtc';
import { colors, styles } from '../theme';

const STATUS_LABELS: Record<RtcStatus, string> = {
  connecting: 'جارٍ تجهيز الاتصال باللقاء...',
  connected: 'تم الاتصال باللقاء.',
  reconnecting: 'جارٍ إعادة الاتصال باللقاء...',
  refreshing: 'جارٍ تحديث بيانات الاتصال تلقائياً...',
  error: 'تعذر الاتصال باللقاء.',
  left: 'تم مغادرة اللقاء.',
  unsupported: 'الاتصال الصوتي والمرئي متاح في تطبيق الأجهزة فقط.',
};

const SESSION_STATUS_LABELS: Record<string, string> = {
  SCHEDULED: 'قريباً',
  LIVE: 'مباشر الآن',
  ENDED: 'انتهت',
  CANCELLED: 'ملغية',
};

const localStyles = StyleSheet.create({
  content: { flexGrow: 1, paddingBottom: 28 },
  metaCard: { gap: 8 },
  metaTitle: { flex: 1 },
  badgeLive: { backgroundColor: colors.dangerLight },
  badgeTextLive: { color: colors.danger },
  leaveButton: {
    backgroundColor: colors.dangerLight,
    borderWidth: 1,
    borderColor: '#f5c6c0',
  },
  leaveText: { color: colors.danger, fontWeight: 'bold', fontSize: 15 },
});

export function LiveRoomScreen({
  session,
  token,
  onLeave,
}: {
  session: LiveSession;
  token: RtcToken;
  onLeave?: () => void;
}) {
  const [status, setStatus] = useState<RtcStatus>('connecting');
  const [error, setError] = useState('');

  const handleStatusChange = useCallback((next: RtcStatus) => setStatus(next), []);
  const handleError = useCallback((message: string) => setError(message), []);

  const warningStatus =
    status === 'connecting' ||
    status === 'reconnecting' ||
    status === 'refreshing' ||
    status === 'unsupported';

  const live = session.status === 'LIVE';

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.container, localStyles.content]}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.title}>{session.course?.title ?? 'لقاء مباشر'}</Text>
      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={[styles.sectionTitle, localStyles.metaTitle]}>
            {session.course?.title ?? 'لقاء مباشر'}
          </Text>
          <View style={[styles.badge, live && localStyles.badgeLive]}>
            <Text style={[styles.tiny, live && localStyles.badgeTextLive]}>
              {SESSION_STATUS_LABELS[session.status] ?? session.status}
            </Text>
          </View>
        </View>
        <Text style={styles.muted}>تخصص: {session.school?.name ?? '—'}</Text>
        <Text style={styles.muted}>المدرس: {session.instructor?.name ?? '—'}</Text>
        <Text style={styles.muted}>
          الموعد: {formatDate(session.scheduledAt)} · الدور:{' '}
          {token.role === 'publisher' ? 'محاضر' : 'مشاهد'}
        </Text>
        <Text style={styles.tiny}>
          المصدر: {session.deliverySource === 'PLATFORM' ? 'مدرسو المنصة' : 'معلمو المدرسة'}
          {session.deliveryException ? ' · استثناء' : ''}
        </Text>
      </View>

      {!token.credentialsConfigured ? (
        <View style={styles.bannerWarning}>
          <Text style={styles.bannerWarningText}>
            بيانات Agora على السيرفر ما زالت قيماً تجريبية. حدّث المتغيرات في `server/.env` قبل البث الفعلي.
          </Text>
        </View>
      ) : null}

      {status === 'connected' ? (
        <View style={styles.bannerSuccess}>
          <Text style={styles.bannerSuccessText}>{STATUS_LABELS[status]}</Text>
        </View>
      ) : null}
      {warningStatus ? (
        <View style={styles.bannerWarning}>
          <Text style={styles.bannerWarningText}>{STATUS_LABELS[status]}</Text>
        </View>
      ) : null}
      {status === 'error' || status === 'left' ? (
        <View style={styles.bannerError}>
          <Text style={styles.bannerErrorText}>{STATUS_LABELS[status]}</Text>
        </View>
      ) : null}
      {error ? (
        <View style={styles.bannerError}>
          <Text style={styles.bannerErrorText}>{error}</Text>
        </View>
      ) : null}

      <AgoraRtc
        sessionId={session.id}
        token={token}
        onStatusChange={handleStatusChange}
        onError={handleError}
      />

      <Text style={styles.tiny}>
        تُدار بيانات الاتصال وتُجدَّد تلقائياً من السيرفر، ولا حاجة لإدخال أي بيانات يدوياً.
      </Text>

      {onLeave ? (
        <TouchableOpacity style={[styles.button, localStyles.leaveButton]} onPress={onLeave}>
          <Text style={localStyles.leaveText}>مغادرة اللقاء</Text>
        </TouchableOpacity>
      ) : null}
    </ScrollView>
  );
}
