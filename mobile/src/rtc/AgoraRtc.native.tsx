import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import {
  PermissionsAndroid,
  type Permission as AndroidPermission,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  ChannelMediaOptions,
  ChannelProfileType,
  ClientRoleType,
  ConnectionStateType,
  RtcEngineContext,
  RtcSurfaceView,
  VideoSourceType,
  createAgoraRtcEngine,
  type IRtcEngine,
  type IRtcEngineEventHandler,
  type VideoCanvas,
} from 'react-native-agora';
import { api } from '../api/client';
import type { RtcToken } from '../api/types';
import { AppButton } from '../components/ui';
import { styles } from '../theme';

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
  video: { width: '100%', height: 220, borderRadius: 12, overflow: 'hidden' },
  videoLabel: { marginBottom: -6 },
  controls: { flexDirection: 'row', gap: 10 },
  controlButton: { flex: 1 },
});

function safeTimestamp(value: string): number {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Date.now() + 10 * 60_000;
}

/**
 * Audience members only receive media, so they need no capture permissions.
 * Publishers always request both tracks together because the room can publish
 * audio and video immediately after joining.
 */
function androidPermissionsForRole(role: RtcToken['role']): AndroidPermission[] {
  if (role !== 'publisher') return [];
  return [
    PermissionsAndroid.PERMISSIONS.CAMERA,
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
  ];
}

async function ensureAndroidPermissions(role: RtcToken['role']): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const needed = androidPermissionsForRole(role);
  if (needed.length === 0) return true;
  const granted = await PermissionsAndroid.requestMultiple(needed);
  return needed.every(
    (permission) => granted[permission] === PermissionsAndroid.RESULTS.GRANTED,
  );
}

/** Native Agora room. All credentials come from the server-provided token prop. */
export function AgoraRtc({
  sessionId,
  token,
  onStatusChange,
  onError,
}: AgoraRtcProps): ReactElement {
  const engineRef = useRef<IRtcEngine | null>(null);
  const tokenRef = useRef(token);
  const expiresAtRef = useRef(safeTimestamp(token.expiresAt));
  const mountedRef = useRef(true);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const refreshFnRef = useRef<() => Promise<void>>(async () => undefined);

  const [role, setRole] = useState<RtcToken['role']>(token.role);
  const [remoteUids, setRemoteUids] = useState<number[]>([]);
  const [micEnabled, setMicEnabled] = useState(token.role === 'publisher');
  const [cameraEnabled, setCameraEnabled] = useState(token.role === 'publisher');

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

  const refreshToken = useCallback(async () => {
    if (refreshInFlightRef.current) return refreshInFlightRef.current;

    const task = (async () => {
      try {
        onStatusChange?.('refreshing');
        const next = await api<RtcToken>(`/live/sessions/${sessionId}/token`, { method: 'POST' });
        if (!mountedRef.current) return;

        const previousRole = tokenRef.current.role;
        tokenRef.current = next;
        expiresAtRef.current = safeTimestamp(next.expiresAt);

        const engine = engineRef.current;
        engine?.renewToken(next.token);

        if (engine && previousRole !== next.role) {
          const publisher = next.role === 'publisher';
          engine.setClientRole(
            publisher ? ClientRoleType.ClientRoleBroadcaster : ClientRoleType.ClientRoleAudience,
          );
          engine.muteLocalAudioStream(!publisher);
          engine.muteLocalVideoStream(!publisher);
          setMicEnabled(publisher);
          setCameraEnabled(publisher);
          setRole(next.role);
        }

        onStatusChange?.('connected');
        scheduleRefresh();
      } catch {
        // Never surface server/SDK payloads (which may include credentials) to the UI.
        if (!mountedRef.current) return;
        onError?.('تعذر تحديث بيانات الاتصال تلقائياً. ستتم إعادة المحاولة.');
        onStatusChange?.('error');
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
  }, [clearRefreshTimer, onError, onStatusChange, scheduleRefresh, sessionId]);

  useEffect(() => {
    refreshFnRef.current = refreshToken;
  }, [refreshToken]);

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    let handler: IRtcEngineEventHandler | null = null;

    const start = async () => {
      const currentToken = tokenRef.current;
      onStatusChange?.('connecting');

      const permissionsOk = await ensureAndroidPermissions(currentToken.role);
      if (cancelled) return;
      if (!permissionsOk) {
        onError?.('يلزم السماح بالكاميرا والميكروفون للانضمام إلى اللقاء.');
        onStatusChange?.('error');
        return;
      }

      const engine = createAgoraRtcEngine();
      engineRef.current = engine;

      const context = new RtcEngineContext();
      context.appId = currentToken.appId;
      context.channelProfile = ChannelProfileType.ChannelProfileLiveBroadcasting;
      if (engine.initialize(context) < 0) {
        onError?.('تعذر تهيئة محرك الاتصال.');
        onStatusChange?.('error');
        return;
      }

      const publisher = currentToken.role === 'publisher';
      handler = {
        onJoinChannelSuccess: () => {
          if (!cancelled) onStatusChange?.('connected');
        },
        onUserJoined: (_connection, remoteUid) => {
          if (cancelled) return;
          setRemoteUids((previous) =>
            previous.includes(remoteUid) ? previous : [...previous, remoteUid],
          );
        },
        onUserOffline: (_connection, remoteUid) => {
          if (cancelled) return;
          setRemoteUids((previous) => previous.filter((uid) => uid !== remoteUid));
        },
        onTokenPrivilegeWillExpire: () => {
          if (!cancelled) void refreshFnRef.current();
        },
        onRequestToken: () => {
          if (!cancelled) void refreshFnRef.current();
        },
        onConnectionStateChanged: (_connection, state) => {
          if (cancelled) return;
          if (state === ConnectionStateType.ConnectionStateConnected) {
            onStatusChange?.('connected');
          } else if (state === ConnectionStateType.ConnectionStateReconnecting) {
            onStatusChange?.('reconnecting');
          } else if (state === ConnectionStateType.ConnectionStateFailed) {
            onError?.('تعذر الاتصال باللقاء. تحقق من الشبكة.');
            onStatusChange?.('error');
          }
        },
        onPermissionError: () => {
          if (cancelled) return;
          onError?.('تم رفض إذن الكاميرا أو الميكروفون.');
          onStatusChange?.('error');
        },
        onError: () => {
          if (cancelled) return;
          onError?.('حدث خطأ في محرك الاتصال.');
          onStatusChange?.('error');
        },
      };
      engine.registerEventHandler(handler);

      engine.enableVideo();
      engine.enableAudio();

      const options = new ChannelMediaOptions();
      options.clientRoleType = publisher
        ? ClientRoleType.ClientRoleBroadcaster
        : ClientRoleType.ClientRoleAudience;
      options.publishCameraTrack = publisher;
      options.publishMicrophoneTrack = publisher;
      options.autoSubscribeAudio = true;
      options.autoSubscribeVideo = true;

      if (
        engine.joinChannel(currentToken.token, currentToken.channel, currentToken.uid, options) < 0
      ) {
        onError?.('تعذر الانضمام إلى اللقاء.');
        onStatusChange?.('error');
        return;
      }

      scheduleRefresh();
    };

    void start();

    return () => {
      cancelled = true;
      mountedRef.current = false;
      clearRefreshTimer();
      const engine = engineRef.current;
      if (engine) {
        if (handler) engine.unregisterEventHandler(handler);
        engine.leaveChannel();
        engine.release();
      }
      engineRef.current = null;
    };
  }, [clearRefreshTimer, onError, onStatusChange, scheduleRefresh]);

  const toggleMic = () => {
    const next = !micEnabled;
    engineRef.current?.muteLocalAudioStream(!next);
    setMicEnabled(next);
  };

  const toggleCamera = () => {
    const next = !cameraEnabled;
    engineRef.current?.muteLocalVideoStream(!next);
    setCameraEnabled(next);
  };

  const localCanvas: VideoCanvas = {
    uid: 0,
    sourceType: VideoSourceType.VideoSourceCamera,
  };

  return (
    <View style={localStyles.room}>
      {role === 'publisher' ? (
        <View>
          <Text style={[styles.tiny, localStyles.videoLabel]}>بثك المباشر</Text>
          <RtcSurfaceView style={localStyles.video} canvas={localCanvas} />
        </View>
      ) : null}

      {remoteUids.map((uid) => {
        const canvas: VideoCanvas = {
          uid,
          sourceType: VideoSourceType.VideoSourceRemote,
        };
        return (
          <View key={uid}>
            <Text style={[styles.tiny, localStyles.videoLabel]}>مشارك في اللقاء</Text>
            <RtcSurfaceView style={localStyles.video} canvas={canvas} />
          </View>
        );
      })}

      {role === 'publisher' ? (
        <View style={localStyles.controls}>
          <AppButton
            label={micEnabled ? 'إيقاف الميكروفون' : 'تشغيل الميكروفون'}
            variant="secondary"
            onPress={toggleMic}
          />
          <AppButton
            label={cameraEnabled ? 'إيقاف الكاميرا' : 'تشغيل الكاميرا'}
            variant="secondary"
            onPress={toggleCamera}
          />
        </View>
      ) : null}
    </View>
  );
}
