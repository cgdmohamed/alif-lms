import AgoraRTC, {
  type IAgoraRTCClient,
  type ICameraVideoTrack,
  type IMicrophoneAudioTrack,
  type IAgoraRTCRemoteUser,
  type UID,
} from 'agora-rtc-sdk-ng';
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { api } from '../api/client';
import type { LivePlaybackSource, RtcToken } from '../api/types';
import { colors, styles } from '../theme';
import { VideoPlayer } from '../video/VideoPlayer';

export type RtcStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'refreshing'
  | 'error'
  | 'left'
  | 'unsupported';

export type AgoraRtcProps = {
  sessionId: string;
  token: RtcToken;
  onStatusChange?: (status: RtcStatus) => void;
  onError?: (message: string) => void;
};

const REFRESH_LEAD_MS = 60_000;
const MIN_REFRESH_DELAY_MS = 5_000;
const RETRY_DELAY_MS = 15_000;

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
  videoPlaceholder: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  videoPlaceholderText: { color: '#fff', textAlign: 'center' },
  fallback: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
  },
  controls: { flexDirection: 'row', gap: 10, marginTop: 10 },
  controlButton: { flex: 1 },
  controlButtonOff: { backgroundColor: colors.surface, borderColor: colors.danger },
  controlButtonOffText: { color: colors.danger },
  controlButtonDisabled: { opacity: 0.5 },
  participantLabel: { marginBottom: -6, marginTop: 4 },
});

function safeTimestamp(value: string): number {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Date.now() + 10 * 60_000;
}

/**
 * Browser Agora room. The Web SDK joins with the token issued by the server;
 * no app ID, channel, uid, or token is ever rendered in the UI.
 */
export function AgoraRtc({
  sessionId,
  token,
  onStatusChange,
  onError,
}: AgoraRtcProps): ReactElement {
  const clientRef = useRef<IAgoraRTCClient | null>(null);
  const tokenRef = useRef(token);
  const roleRef = useRef(token.role);
  const expiresAtRef = useRef(safeTimestamp(token.expiresAt));
  const mountedRef = useRef(true);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const refreshFnRef = useRef<() => Promise<void>>(async () => undefined);
  const audioTrackRef = useRef<IMicrophoneAudioTrack | null>(null);
  const videoTrackRef = useRef<ICameraVideoTrack | null>(null);
  const localVideoRef = useRef<HTMLElement | null>(null);
  const remoteNodesRef = useRef(new Map<UID, HTMLElement>());
  const remoteUsersRef = useRef(new Map<UID, IAgoraRTCRemoteUser>());

  const [remoteUids, setRemoteUids] = useState<UID[]>([]);
  const [micEnabled, setMicEnabled] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [localMedia, setLocalMedia] = useState({ mic: false, camera: false });
  const [role, setRole] = useState<RtcToken['role']>(token.role);
  const [connectionStatus, setConnectionStatus] = useState<RtcStatus>('connecting');
  const [playbackUrl, setPlaybackUrl] = useState<string | null>(null);

  const reportError = useCallback(
    (message: string) => {
      if (mountedRef.current) onError?.(message);
    },
    [onError],
  );

  const reportStatus = useCallback(
    (status: RtcStatus) => {
      if (!mountedRef.current) return;
      setConnectionStatus(status);
      onStatusChange?.(status);
    },
    [onStatusChange],
  );

  const clearRefreshTimer = useCallback(() => {
    if (refreshTimerRef.current) {
      clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  }, []);

  const scheduleRefresh = useCallback(() => {
    clearRefreshTimer();
    const delay = Math.max(expiresAtRef.current - Date.now() - REFRESH_LEAD_MS, MIN_REFRESH_DELAY_MS);
    refreshTimerRef.current = setTimeout(() => {
      void refreshFnRef.current();
    }, delay);
  }, [clearRefreshTimer]);

  const ensureLocalTracks = useCallback(async () => {
    const tracks: Array<IMicrophoneAudioTrack | ICameraVideoTrack> = [];
    if (!audioTrackRef.current) {
      try {
        audioTrackRef.current = await AgoraRTC.createMicrophoneAudioTrack();
      } catch {
        reportError('تعذر الوصول إلى الميكروفون. سيستمر الاتصال دون صوت محلي.');
      }
    }
    if (!videoTrackRef.current) {
      try {
        videoTrackRef.current = await AgoraRTC.createCameraVideoTrack();
      } catch {
        reportError('تعذر الوصول إلى الكاميرا. سيستمر الاتصال دون فيديو محلي.');
      }
    }
    if (audioTrackRef.current) tracks.push(audioTrackRef.current);
    if (videoTrackRef.current) tracks.push(videoTrackRef.current);
    // Media can be denied by the browser; keep the UI state in sync with what exists.
    setLocalMedia({
      mic: Boolean(audioTrackRef.current),
      camera: Boolean(videoTrackRef.current),
    });
    setMicEnabled(Boolean(audioTrackRef.current));
    setCameraEnabled(Boolean(videoTrackRef.current));
    return tracks;
  }, [reportError]);

  const playLocalVideo = useCallback(() => {
    const node = localVideoRef.current;
    const track = videoTrackRef.current;
    if (node && track) {
      try {
        track.play(node);
      } catch {
        // The room stays usable even if local preview cannot be attached.
      }
    }
  }, []);

  const refreshToken = useCallback(async () => {
    if (refreshInFlightRef.current) return refreshInFlightRef.current;

    const task = (async () => {
      try {
        reportStatus('refreshing');
        const next = await api<RtcToken>(`/live/sessions/${sessionId}/token`, { method: 'POST' });
        if (!mountedRef.current) return;

        tokenRef.current = next;
        expiresAtRef.current = safeTimestamp(next.expiresAt);
        const client = clientRef.current;
        if (!client) return;
        await client.renewToken(next.token);

        if (roleRef.current !== next.role) {
          if (next.role === 'publisher') {
            await client.setClientRole('host');
            const tracks = await ensureLocalTracks();
            if (tracks.length) await client.publish(tracks);
            playLocalVideo();
          } else {
            await client.unpublish();
            audioTrackRef.current?.setEnabled(false);
            videoTrackRef.current?.setEnabled(false);
            await client.setClientRole('audience');
            setMicEnabled(false);
            setCameraEnabled(false);
          }
          roleRef.current = next.role;
          setRole(next.role);
        }

        reportStatus('connected');
        scheduleRefresh();
      } catch {
        if (!mountedRef.current) return;
        // Never surface server/SDK payloads (which may include credentials) to the UI.
        reportError('تعذر تحديث بيانات الاتصال تلقائياً. ستتم إعادة المحاولة.');
        reportStatus('error');
        clearRefreshTimer();
        refreshTimerRef.current = setTimeout(() => {
          void refreshFnRef.current();
        }, RETRY_DELAY_MS);
      } finally {
        refreshInFlightRef.current = null;
      }
    })();

    refreshInFlightRef.current = task;
    return task;
  }, [
    clearRefreshTimer,
    ensureLocalTracks,
    playLocalVideo,
    reportError,
    reportStatus,
    scheduleRefresh,
    sessionId,
  ]);

  useEffect(() => {
    refreshFnRef.current = refreshToken;
  }, [refreshToken]);

  useEffect(() => {
    let active = true;
    api<LivePlaybackSource>(`/live/sessions/${sessionId}/playback`)
      .then((source) => {
        if (active) setPlaybackUrl(source.url);
      })
      .catch(() => {
        if (active) setPlaybackUrl(null);
      });
    return () => {
      active = false;
    };
  }, [sessionId]);

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    const current = tokenRef.current;
    // Live mode is required for setClientRole(host/audience); rtc mode rejects it.
    // This matches the native engine's clientRoleType behaviour.
    const client = AgoraRTC.createClient({ mode: 'live', codec: 'vp8' });
    clientRef.current = client;
    reportStatus('connecting');

    const handlePublished = async (
      user: IAgoraRTCRemoteUser,
      mediaType: 'audio' | 'video' | 'datachannel',
    ) => {
      if (cancelled || mediaType === 'datachannel') return;
      try {
        await client.subscribe(user, mediaType);
        if (cancelled) return;
        remoteUsersRef.current.set(user.uid, user);
        setRemoteUids((previous) =>
          previous.includes(user.uid) ? previous : [...previous, user.uid],
        );
        if (mediaType === 'audio') {
          user.audioTrack?.play();
        } else {
          const node = remoteNodesRef.current.get(user.uid);
          if (node && user.videoTrack) {
            try {
              user.videoTrack.play(node);
            } catch {
              // Remote preview is optional; audio and the session stay active.
            }
          }
        }
      } catch {
        reportError('تعذر الاشتراك في بث مشارك باللقاء.');
      }
    };

    client.on('user-published', handlePublished);
    client.on('user-unpublished', (user, mediaType) => {
      if (mediaType === 'audio') user.audioTrack?.stop();
      if (mediaType === 'video') user.videoTrack?.stop();
    });
    client.on('user-left', (user) => {
      remoteUsersRef.current.delete(user.uid);
      remoteNodesRef.current.delete(user.uid);
      user.audioTrack?.stop();
      user.videoTrack?.stop();
      setRemoteUids((previous) => previous.filter((uid) => uid !== user.uid));
    });
    client.on('token-privilege-will-expire', () => {
      if (!cancelled) void refreshFnRef.current();
    });
    client.on('connection-state-change', (nextState) => {
      if (cancelled) return;
      if (nextState === 'CONNECTED') reportStatus('connected');
      else if (nextState === 'RECONNECTING' || nextState === 'DISCONNECTING') {
        reportStatus('reconnecting');
      } else if (nextState === 'DISCONNECTED') {
        reportStatus('left');
      }
    });
    client.on('exception', () => {
      if (cancelled) return;
      reportError('تعذر الاتصال باللقاء. تحقق من الشبكة.');
      reportStatus('error');
    });

    const join = async () => {
      try {
        try {
          await client.setClientRole(current.role === 'publisher' ? 'host' : 'audience');
        } catch {
          // Role is a privilege detail; a join attempt is still worthwhile.
        }
        await client.join(current.appId, current.channel, current.token, current.uid);
        if (cancelled) {
          await client.leave();
          return;
        }
        if (current.role === 'publisher') {
          const tracks = await ensureLocalTracks();
          if (tracks.length) await client.publish(tracks);
          playLocalVideo();
        }
        if (!cancelled) {
          reportStatus('connected');
          scheduleRefresh();
        }
      } catch {
        if (!cancelled) {
          reportError('تعذر الانضمام إلى اللقاء. تحقق من الأذونات أو بيانات الاتصال.');
          reportStatus('error');
        }
      }
    };
    void join();

    return () => {
      cancelled = true;
      mountedRef.current = false;
      clearRefreshTimer();
      remoteUsersRef.current.clear();
      remoteNodesRef.current.clear();
      void (async () => {
        try {
          await client.leave();
        } catch {
          // Leaving an already-closed channel is harmless.
        }
        client.removeAllListeners();
        for (const track of [audioTrackRef.current, videoTrackRef.current]) {
          try {
            track?.stop();
            track?.close();
          } catch {
            // Track cleanup is best-effort.
          }
        }
        audioTrackRef.current = null;
        videoTrackRef.current = null;
      })();
      clientRef.current = null;
      setRemoteUids([]);
    };
  }, [
    clearRefreshTimer,
    ensureLocalTracks,
    playLocalVideo,
    reportError,
    reportStatus,
    scheduleRefresh,
  ]);

  useEffect(() => {
    for (const uid of remoteUids) {
      const node = remoteNodesRef.current.get(uid);
      const track = remoteUsersRef.current.get(uid)?.videoTrack;
      if (node && track) {
        try {
          track.play(node);
        } catch {
          // Remote preview is optional.
        }
      }
    }
  }, [remoteUids]);

  const toggleMic = () => {
    const next = !micEnabled;
    audioTrackRef.current?.setEnabled(next);
    setMicEnabled(next);
  };

  const toggleCamera = () => {
    const next = !cameraEnabled;
    videoTrackRef.current?.setEnabled(next);
    setCameraEnabled(next);
  };

  const showFallback =
    !token.credentialsConfigured ||
    connectionStatus === 'error' ||
    connectionStatus === 'left';

  return (
    <View style={localStyles.room}>
      {showFallback ? (
        <View style={localStyles.fallback}>
          <Text style={styles.text}>
            تعذر الانضمام عبر المتصفح. يمكنك متابعة البث المتاح من هنا.
          </Text>
          {playbackUrl ? (
            <View style={{ marginTop: 12 }}>
              <VideoPlayer src={playbackUrl} live title="البث المباشر" />
            </View>
          ) : (
            <Text style={styles.muted}>لا يوجد رابط مشاهدة مضبوط لهذا اللقاء.</Text>
          )}
        </View>
      ) : (
        <>
          {role === 'publisher' ? (
            <View>
              <Text style={[styles.tiny, localStyles.videoLabel]}>بثك المباشر</Text>
              <View
                ref={(node) => {
                  localVideoRef.current = node as unknown as HTMLElement | null;
                }}
                style={localStyles.video}
              >
                {!localMedia.camera ? (
                  <View style={localStyles.videoPlaceholder}>
                    <Text style={localStyles.videoPlaceholderText}>
                      الكاميرا غير متاحة. سيستمر الاتصال بالصوت فقط.
                    </Text>
                  </View>
                ) : null}
              </View>
              <View style={localStyles.controls}>
                <TouchableOpacity
                  style={[
                    styles.button,
                    localStyles.controlButton,
                    !micEnabled && localStyles.controlButtonOff,
                    !localMedia.mic && localStyles.controlButtonDisabled,
                  ]}
                  onPress={toggleMic}
                  disabled={!localMedia.mic}
                >
                  <Text style={[styles.buttonText, !micEnabled && localStyles.controlButtonOffText]}>
                    {!localMedia.mic
                      ? 'الميكروفون غير متاح'
                      : micEnabled
                        ? 'إيقاف الميكروفون'
                        : 'تشغيل الميكروفون'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.button,
                    styles.buttonSecondary,
                    localStyles.controlButton,
                    !cameraEnabled && localStyles.controlButtonOff,
                    !localMedia.camera && localStyles.controlButtonDisabled,
                  ]}
                  onPress={toggleCamera}
                  disabled={!localMedia.camera}
                >
                  <Text
                    style={[
                      styles.buttonSecondaryText,
                      !cameraEnabled && localStyles.controlButtonOffText,
                    ]}
                  >
                    {!localMedia.camera
                      ? 'الكاميرا غير متاحة'
                      : cameraEnabled
                        ? 'إيقاف الكاميرا'
                        : 'تشغيل الكاميرا'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={styles.bannerWarning}>
              <Text style={styles.bannerWarningText}>
                أنت مشاهد في هذا اللقاء. يمكنك متابعة البث من المشاركين أدناه.
              </Text>
            </View>
          )}

          {remoteUids.length > 0 ? (
            <Text style={[styles.tiny, localStyles.participantLabel]}>
              المشاركون في اللقاء ({remoteUids.length})
            </Text>
          ) : null}
          {remoteUids.map((uid) => (
            <View key={String(uid)}>
              <Text style={[styles.tiny, localStyles.videoLabel]}>مشارك في اللقاء</Text>
              <View
                ref={(node) => {
                  if (node) remoteNodesRef.current.set(uid, node as unknown as HTMLElement);
                  else remoteNodesRef.current.delete(uid);
                }}
                style={localStyles.video}
              />
            </View>
          ))}
        </>
      )}
    </View>
  );
}
