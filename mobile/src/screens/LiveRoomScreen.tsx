import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { api, formatDate, getLiveSessionToken } from '../api/client';
import type { LivePlaybackSource, LiveSession, RtcToken } from '../api/types';
import { RtcVideoView } from '../rtc/RtcVideoView';
import { useLiveKitRoom, type RtcStatus } from '../rtc/useLiveKitRoom';
import { LiveInteractionPanel } from '../components/LiveInteractionPanel';
import { AppButton, Badge, Banner } from '../components/ui';
import { colors, styles } from '../theme';
import { VideoPlayer } from '../video/VideoPlayer';

const STATUS_TEXT: Record<RtcStatus, string> = {
  connecting: 'جارٍ تجهيز الاتصال باللقاء...',
  connected: 'تم الاتصال باللقاء.',
  reconnecting: 'جارٍ إعادة الاتصال باللقاء...',
  refreshing: 'جارٍ تحديث بيانات الاتصال تلقائياً...',
  error: 'تعذر الاتصال باللقاء. تحقق من الشبكة وحاول مرة أخرى.',
  left: 'تم مغادرة اللقاء.',
  unsupported: 'الاتصال الصوتي والمرئي غير متاح لهذا اللقاء حالياً.',
};

type Credentials = {
  serverUrl: string;
  token: string;
  expiresAt: string;
  canPublish: boolean;
};

function credentialsFrom(token: RtcToken): Credentials {
  return {
    serverUrl: token.serverUrl,
    token: token.token,
    expiresAt: token.expiresAt,
    canPublish: token.canPublish,
  };
}

const localStyles = StyleSheet.create({
  room: { gap: 12 },
  video: {
    width: '100%',
    height: 220,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: colors.text,
  },
  videoLabel: { marginBottom: -6 },
  controls: { flexDirection: 'row', gap: 10 },
  fallback: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 12,
  },
});

/** One live notice at a time: exact-copy priority replaces stacked banners. */
function currentNotice(
  status: RtcStatus,
  error: string,
  refreshing: boolean,
): { tone: 'error' | 'success' | 'warning' | 'info'; text: string } | null {
  if (error) return { tone: 'error', text: STATUS_TEXT.error };
  if (refreshing) return { tone: 'warning', text: STATUS_TEXT.refreshing };
  if (status === 'error') return { tone: 'error', text: STATUS_TEXT.error };
  if (status === 'left') return { tone: 'info', text: STATUS_TEXT.left };
  if (status === 'connected') return { tone: 'success', text: STATUS_TEXT.connected };
  if (status === 'connecting' || status === 'reconnecting' || status === 'unsupported') {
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
  const [credentials, setCredentials] = useState(() => credentialsFrom(token));
  const [role, setRole] = useState(token.role);
  const [participantRole, setParticipantRole] = useState(token.participantRole);
  const [credentialsConfigured, setCredentialsConfigured] = useState(token.credentialsConfigured);
  const [status, setStatus] = useState<RtcStatus>('connecting');
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [playbackUrl, setPlaybackUrl] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const tokenRef = useRef(token);

  const handleStatusChange = useCallback((next: RtcStatus) => setStatus(next), []);
  const handleError = useCallback((message: string) => setError(message), []);
  const rtc = useLiveKitRoom({ onStatusChange: handleStatusChange, onError: handleError });
  const { connect, disconnect } = rtc;

  // A new token from the parent (deep link or fresh join) replaces the local copy.
  useEffect(() => {
    if (tokenRef.current === token) return;
    tokenRef.current = token;
    setCredentials(credentialsFrom(token));
    setRole(token.role);
    setParticipantRole(token.participantRole);
    setCredentialsConfigured(token.credentialsConfigured);
  }, [token]);

  useEffect(() => {
    if (!credentialsConfigured) {
      setStatus('unsupported');
      setError('');
      return;
    }
    void connect({
      serverUrl: credentials.serverUrl,
      token: credentials.token,
      canPublish: credentials.canPublish,
    });
    return () => {
      void disconnect();
    };
  }, [credentials, credentialsConfigured, connect, disconnect]);

  // Refresh before expiry with the same device-scoped endpoint, then reconnect.
  useEffect(() => {
    if (!credentialsConfigured) return;
    let cancelled = false;
    const expiresAt = Date.parse(credentials.expiresAt);
    const delay = Number.isFinite(expiresAt)
      ? Math.max(expiresAt - Date.now() - 60_000, 5_000)
      : 5 * 60_000;
    const timer = setTimeout(() => {
      void (async () => {
        if (cancelled) return;
        setRefreshing(true);
        try {
          const next = await getLiveSessionToken(session.id);
          if (cancelled) return;
          setCredentials(credentialsFrom(next));
          setRole(next.role);
          setParticipantRole(next.participantRole);
          setCredentialsConfigured(next.credentialsConfigured);
          setError('');
        } catch {
          if (cancelled) return;
          setError('تعذر تحديث بيانات الاتصال تلقائياً. ستتم إعادة المحاولة.');
          setRetryTick((value) => value + 1);
        } finally {
          if (!cancelled) setRefreshing(false);
        }
      })();
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [credentials.expiresAt, credentialsConfigured, session.id, retryTick]);

  useEffect(() => {
    if (credentialsConfigured && status !== 'error') return;
    let active = true;
    api<LivePlaybackSource>(`/live/sessions/${session.id}/playback`)
      .then((source) => {
        if (active) setPlaybackUrl(source.url);
      })
      .catch(() => {
        if (active) setPlaybackUrl(null);
      });
    return () => {
      active = false;
    };
  }, [credentialsConfigured, session.id, status]);

  const notice = currentNotice(status, error, refreshing);
  const showFallback = !credentialsConfigured || status === 'error';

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
          {role === 'publisher' ? 'محاضر' : 'مشاهد'}
        </Text>
        <Text style={styles.tiny}>
          المصدر: {session.deliverySource === 'PLATFORM' ? 'مدرسو المنصة' : 'معلمو المدرسة'}
          {session.deliveryException ? ' · استثناء' : ''}
        </Text>
      </View>

      {!credentialsConfigured ? (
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

      {showFallback ? (
        <View style={localStyles.fallback}>
          <Text style={styles.text}>
            تعذر الانضمام إلى اللقاء المباشر. يمكنك متابعة البث المتاح من هنا.
          </Text>
          {playbackUrl ? (
            <VideoPlayer src={playbackUrl} live title="البث المباشر" />
          ) : (
            <Text style={styles.muted}>لا يوجد رابط مشاهدة مضبوط لهذا اللقاء.</Text>
          )}
        </View>
      ) : (
        <View style={localStyles.room}>
          {rtc.canPublish ? (
            <>
              <View>
                <Text style={[styles.tiny, localStyles.videoLabel]}>بثك المباشر</Text>
                <RtcVideoView track={rtc.localVideoTrack} style={localStyles.video} />
              </View>
              <View style={localStyles.controls}>
                <AppButton
                  label={rtc.micEnabled ? 'إيقاف الميكروفون' : 'تشغيل الميكروفون'}
                  variant="secondary"
                  onPress={() => void rtc.toggleMic()}
                />
                <AppButton
                  label={rtc.cameraEnabled ? 'إيقاف الكاميرا' : 'تشغيل الكاميرا'}
                  variant="secondary"
                  onPress={() => void rtc.toggleCamera()}
                />
              </View>
            </>
          ) : (
            <View style={styles.bannerWarning}>
              <Text style={styles.bannerWarningText}>
                أنت مشاهد في هذا اللقاء. يمكنك متابعة البث من المشاركين أدناه.
              </Text>
            </View>
          )}

          {rtc.remoteVideoTracks.length > 0 ? (
            <Text style={styles.tiny}>المشاركون في اللقاء ({rtc.remoteVideoTracks.length})</Text>
          ) : null}
          {rtc.remoteVideoTracks.map((track, index) => (
            <View key={`remote-${index}`}>
              <Text style={[styles.tiny, localStyles.videoLabel]}>مشارك في اللقاء</Text>
              <RtcVideoView track={track} style={localStyles.video} />
            </View>
          ))}
        </View>
      )}

      <Text style={styles.tiny}>
        تُدار بيانات الاتصال وتُجدَّد تلقائياً من السيرفر، ولا حاجة لإدخال أي بيانات يدوياً.
      </Text>

      <LiveInteractionPanel
        sessionId={session.id}
        canModerate={participantRole !== 'LEARNER'}
        onRemoved={onLeave}
      />

      {onLeave ? (
        <AppButton label="مغادرة اللقاء" variant="danger" icon="close" onPress={onLeave} />
      ) : null}
    </ScrollView>
  );
}
