import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { formatDate } from '../api/client';
import type { LiveSession, RtcToken } from '../api/types';
// Metro resolves this to AgoraRtc.native.tsx on devices and AgoraRtc.web.tsx on
// web; the base module exists only to give TypeScript a concrete type.
import { AgoraRtc, type RtcStatus } from '../rtc/AgoraRtc';
import { LiveInteractionPanel } from '../components/LiveInteractionPanel';
import { AppButton, Badge, Banner } from '../components/ui';
import { styles } from '../theme';

const STATUS_TEXT: Record<RtcStatus, string> = {
  connecting: 'جارٍ تجهيز الاتصال باللقاء...',
  connected: 'تم الاتصال باللقاء.',
  reconnecting: 'جارٍ إعادة الاتصال باللقاء...',
  refreshing: 'جارٍ تحديث بيانات الاتصال تلقائياً...',
  error: 'تعذر الاتصال باللقاء. تحقق من الشبكة وحاول مرة أخرى.',
  left: 'تم مغادرة اللقاء.',
  unsupported: 'الاتصال الصوتي والمرئي متاح في تطبيق الأجهزة فقط.',
};

/** One live notice at a time: exact-copy priority replaces stacked banners. */
function currentNotice(status: RtcStatus, error: string): { tone: 'error' | 'success' | 'warning' | 'info'; text: string } | null {
  if (error) return { tone: 'error', text: 'تعذر الاتصال باللقاء. تحقق من الشبكة وحاول مرة أخرى.' };
  if (status === 'error') return { tone: 'error', text: STATUS_TEXT.error };
  if (status === 'left') return { tone: 'info', text: STATUS_TEXT.left };
  if (status === 'connected') return { tone: 'success', text: STATUS_TEXT.connected };
  if (status === 'connecting' || status === 'reconnecting' || status === 'refreshing' || status === 'unsupported') {
    return { tone: 'warning', text: STATUS_TEXT[status] };
  }
  return null;
}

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
  const notice = currentNotice(status, error);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.sectionTitle}>معلومات اللقاء</Text>
          <Badge status={session.status} icon />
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
        <Banner
          tone="warning"
          message="التسجيل والبث غير متاحين حالياً. تواصل مع مسؤول المنصة إذا احتجت إلى التسجيل."
        />
      ) : null}

      {notice ? (
        <Banner
          tone={notice.tone}
          message={notice.text}
          technical={error || undefined}
        />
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

      <LiveInteractionPanel
        sessionId={session.id}
        canModerate={token.participantRole !== 'LEARNER'}
        onRemoved={onLeave}
      />

      {onLeave ? (
        <AppButton label="مغادرة اللقاء" variant="danger" icon="close" onPress={onLeave} />
      ) : null}
    </ScrollView>
  );
}
