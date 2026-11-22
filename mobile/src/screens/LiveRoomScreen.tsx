import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import type { LiveSession, RtcToken } from '../api/types';
// Metro resolves this to AgoraRtc.native.tsx on devices and AgoraRtc.web.tsx on
// web; the base module exists only to give TypeScript a concrete type.
import { AgoraRtc, type RtcStatus } from '../rtc/AgoraRtc';
import { styles } from '../theme';

const STATUS_LABELS: Record<RtcStatus, string> = {
  connecting: 'جارٍ تجهيز الاتصال بالجلسة...',
  connected: 'تم الاتصال بالجلسة.',
  reconnecting: 'جارٍ إعادة الاتصال بالجلسة...',
  refreshing: 'جارٍ تحديث بيانات الاتصال تلقائياً...',
  error: 'تعذر الاتصال بالجلسة.',
  left: 'تم مغادرة الجلسة.',
  unsupported: 'الاتصال الصوتي والمرئي متاح في تطبيق الأجهزة فقط.',
};

export function LiveRoomScreen({
  session,
  token,
}: {
  session: LiveSession;
  token: RtcToken;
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

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <Text style={styles.title}>الانضمام إلى الجلسة</Text>
      <Text style={styles.text}>{session.course?.title ?? 'جلسة لايف'}</Text>
      <Text style={styles.muted}>الدور: {token.role === 'publisher' ? 'محاضر' : 'مشاهد'}</Text>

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
    </ScrollView>
  );
}
