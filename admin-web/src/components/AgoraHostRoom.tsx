import AgoraRTC, {
  type IAgoraRTCClient,
  type IAgoraRTCRemoteUser,
  type ICameraVideoTrack,
  type IMicrophoneAudioTrack,
  type UID,
} from 'agora-rtc-sdk-ng';
import { Mic, MicOff, PhoneOff, Video, VideoOff } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, formatDate } from '../api/client';
import type { RtcToken } from '../api/types';
import { Badge, Button, ErrorBanner } from './ui';

type HostStatus = 'connecting' | 'connected' | 'reconnecting' | 'refreshing' | 'error' | 'left';

const STATUS_LABELS: Record<HostStatus, string> = {
  connecting: 'جارٍ الاتصال بالبث…',
  connected: 'البث متصل',
  reconnecting: 'إعادة الاتصال بالبث…',
  refreshing: 'تحديث بيانات الاتصال…',
  error: 'تعذر الاتصال بالبث',
  left: 'تم إيقاف البث',
};

const REFRESH_LEAD_MS = 60_000;
const MIN_REFRESH_DELAY_MS = 5_000;
const RETRY_DELAY_MS = 15_000;

/**
 * Browser-only Agora host for a live session. The token, channel and uid arrive
 * from the server at runtime and are never rendered or logged here.
 */
export function AgoraHostRoom({
  sessionId,
  token,
  onClose,
}: {
  sessionId: string;
  token: RtcToken;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<HostStatus>('connecting');
  const [notice, setNotice] = useState<string | null>(null);
  const [deviceWarning, setDeviceWarning] = useState<string | null>(null);
  const [micEnabled, setMicEnabled] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [remoteUids, setRemoteUids] = useState<UID[]>([]);
  const [expiresAt, setExpiresAt] = useState(token.expiresAt);

  const clientRef = useRef<IAgoraRTCClient | null>(null);
  const audioTrackRef = useRef<IMicrophoneAudioTrack | null>(null);
  const videoTrackRef = useRef<ICameraVideoTrack | null>(null);
  const tokenRef = useRef(token);
  const expiresAtRef = useRef(Date.parse(token.expiresAt) || Number.MAX_SAFE_INTEGER);
  const roleRef = useRef(token.role);
  const localVideoRef = useRef<HTMLDivElement | null>(null);
  const remoteNodesRef = useRef(new Map<UID, HTMLDivElement>());
  const remoteUsersRef = useRef(new Map<UID, IAgoraRTCRemoteUser>());
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshFnRef = useRef<() => Promise<void>>(async () => {});
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const mountedRef = useRef(true);
  const leavingRef = useRef(false);

  const clearRefreshTimer = useCallback(() => {
    if (refreshTimerRef.current !== null) {
      clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  }, []);

  const playLocalVideo = useCallback(() => {
    const node = localVideoRef.current;
    const track = videoTrackRef.current;
    if (!node || !track) return;
    try {
      track.play(node);
    } catch {
      // Preview is optional; publishing is unaffected.
    }
  }, []);

  const ensureLocalTracks = useCallback(async () => {
    const tracks: Array<IMicrophoneAudioTrack | ICameraVideoTrack> = [];
    const warnings: string[] = [];

    if (!audioTrackRef.current) {
      try {
        audioTrackRef.current = await AgoraRTC.createMicrophoneAudioTrack();
      } catch {
        warnings.push('تعذر الوصول إلى الميكروفون. سيستمر البث دون صوت محلي.');
      }
    }
    if (!videoTrackRef.current) {
      try {
        videoTrackRef.current = await AgoraRTC.createCameraVideoTrack();
      } catch {
        warnings.push('تعذر الوصول إلى الكاميرا. سيستمر البث دون فيديو محلي.');
      }
    }
    if (warnings.length) setDeviceWarning(warnings.join(' '));

    if (audioTrackRef.current) tracks.push(audioTrackRef.current);
    if (videoTrackRef.current) tracks.push(videoTrackRef.current);
    setMicEnabled(Boolean(audioTrackRef.current));
    setCameraEnabled(Boolean(videoTrackRef.current));
    return tracks;
  }, []);

  const leaveClient = useCallback(async () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    clearRefreshTimer();

    const client = clientRef.current;
    if (client) {
      try {
        await client.leave();
      } catch {
        // Leaving an already-closed channel is harmless.
      }
      try {
        client.removeAllListeners();
      } catch {
        // Cleanup is best-effort.
      }
    }
    clientRef.current = null;

    for (const track of [audioTrackRef.current, videoTrackRef.current]) {
      try {
        track?.stop();
        track?.close();
      } catch {
        // Cleanup is best-effort.
      }
    }
    audioTrackRef.current = null;
    videoTrackRef.current = null;
    remoteUsersRef.current.clear();
    remoteNodesRef.current.clear();

    if (mountedRef.current) {
      setMicEnabled(false);
      setCameraEnabled(false);
      setRemoteUids([]);
      setStatus('left');
    }
  }, [clearRefreshTimer]);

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
        if (!mountedRef.current || leavingRef.current || !clientRef.current) return;
        setStatus('refreshing');
        const next = await api<RtcToken>(`/live/sessions/${sessionId}/token`, { method: 'POST' });
        if (!mountedRef.current || leavingRef.current || !clientRef.current) return;

        tokenRef.current = next;
        expiresAtRef.current = Date.parse(next.expiresAt) || Number.MAX_SAFE_INTEGER;
        setExpiresAt(next.expiresAt);
        await clientRef.current.renewToken(next.token);

        if (roleRef.current !== next.role) {
          if (next.role !== 'publisher') {
            await clientRef.current.unpublish();
            audioTrackRef.current?.setEnabled(false);
            videoTrackRef.current?.setEnabled(false);
            setMicEnabled(false);
            setCameraEnabled(false);
            setNotice('تم تغيير دورك إلى مشاهد؛ توقف البث.');
          } else {
            const tracks = await ensureLocalTracks();
            if (tracks.length) await clientRef.current.publish(tracks);
            playLocalVideo();
            setNotice(null);
          }
          roleRef.current = next.role;
        }

        setStatus('connected');
        scheduleRefresh();
      } catch {
        if (!mountedRef.current || leavingRef.current) return;
        setNotice('تعذر تحديث بيانات الاتصال تلقائياً. ستتم إعادة المحاولة.');
        setStatus('error');
        clearRefreshTimer();
        refreshTimerRef.current = setTimeout(() => {
          void refreshFnRef.current();
        }, RETRY_DELAY_MS);
      }
    })();

    refreshInFlightRef.current = task;
    try {
      await task;
    } finally {
      refreshInFlightRef.current = null;
    }
  }, [clearRefreshTimer, ensureLocalTracks, playLocalVideo, scheduleRefresh, sessionId]);

  useEffect(() => {
    refreshFnRef.current = refreshToken;
  }, [refreshToken]);

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;

    if (token.role !== 'publisher' || !token.credentialsConfigured) {
      setStatus('left');
      setNotice(
        token.credentialsConfigured
          ? 'البث مقتصر على المحاضر المُسند لهذا اللقاء.'
          : 'بيانات الانضمام غير مكتملة حالياً. تواصل مع مسؤول المنصة.',
      );
      return () => {
        mountedRef.current = false;
      };
    }

    const client = AgoraRTC.createClient({ mode: 'live', codec: 'vp8' });
    clientRef.current = client;
    setStatus('connecting');

    const handlePublished = async (
      user: IAgoraRTCRemoteUser,
      mediaType: 'audio' | 'video' | 'datachannel',
    ) => {
      if (cancelled || mediaType === 'datachannel') return;
      try {
        await client.subscribe(user, mediaType);
        if (cancelled) return;
        remoteUsersRef.current.set(user.uid, user);
        setRemoteUids((previous) => (previous.includes(user.uid) ? previous : [...previous, user.uid]));
        if (mediaType === 'audio') user.audioTrack?.play();
        else {
          const node = remoteNodesRef.current.get(user.uid);
          if (node) user.videoTrack?.play(node);
        }
      } catch {
        if (!cancelled) setNotice('تعذر الاشتراك في بث مشارك باللقاء.');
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
      if (!cancelled) setRemoteUids((previous) => previous.filter((uid) => uid !== user.uid));
    });
    client.on('token-privilege-will-expire', () => {
      if (!cancelled) void refreshFnRef.current();
    });
    client.on('connection-state-change', (nextState) => {
      if (cancelled || leavingRef.current) return;
      if (nextState === 'CONNECTED') setStatus('connected');
      else if (nextState === 'RECONNECTING' || nextState === 'DISCONNECTING') {
        setStatus('reconnecting');
      } else if (nextState === 'DISCONNECTED') setStatus('left');
    });
    client.on('exception', () => {
      if (cancelled || leavingRef.current) return;
      setNotice('تعذر الاتصال باللقاء. تحقق من الشبكة.');
      setStatus('error');
    });

    const join = async () => {
      try {
        try {
          await client.setClientRole('host');
        } catch {
          // A failed privilege hint should not prevent the join attempt.
        }
        await client.join(token.appId, token.channel, token.token, token.uid);
        if (cancelled) {
          await leaveClient();
          return;
        }
        const tracks = await ensureLocalTracks();
        if (tracks.length) await client.publish(tracks);
        playLocalVideo();
        if (!cancelled) {
          setStatus('connected');
          scheduleRefresh();
        }
      } catch {
        if (!cancelled) {
          setNotice('تعذر الانضمام إلى اللقاء. تحقق من الأذونات أو بيانات الاتصال.');
          setStatus('error');
        }
      }
    };
    void join();

    return () => {
      cancelled = true;
      mountedRef.current = false;
      void leaveClient();
    };
  }, [ensureLocalTracks, leaveClient, playLocalVideo, scheduleRefresh, token]);

  useEffect(() => {
    playLocalVideo();
  }, [cameraEnabled, playLocalVideo]);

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
    const track = audioTrackRef.current;
    if (!track) return;
    const next = !micEnabled;
    track.setEnabled(next);
    setMicEnabled(next);
  };

  const toggleCamera = () => {
    const track = videoTrackRef.current;
    if (!track) return;
    const next = !cameraEnabled;
    track.setEnabled(next);
    setCameraEnabled(next);
  };

  const stopBroadcast = async () => {
    await leaveClient();
    onClose();
  };

  const active = status !== 'left' && status !== 'error';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge tone={status === 'connected' ? 'success' : status === 'error' ? 'danger' : 'info'}>
          {STATUS_LABELS[status]}
        </Badge>
        <span className="text-xs text-muted-foreground">
          ينتهي الاتصال في {formatDate(expiresAt)}
        </span>
      </div>

      {notice && <ErrorBanner error={notice} />}
      {deviceWarning && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800">
          {deviceWarning}
        </p>
      )}

      <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-black">
        <div ref={localVideoRef} className="absolute inset-0" />
        {!cameraEnabled && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-white/70">
            لا توجد كاميرا محلية
          </div>
        )}
      </div>

      {remoteUids.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {remoteUids.map((uid) => (
            <div
              key={String(uid)}
              ref={(node) => {
                if (node) remoteNodesRef.current.set(uid, node);
                else remoteNodesRef.current.delete(uid);
              }}
              className="aspect-video overflow-hidden rounded-lg bg-black"
            />
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant={micEnabled ? 'secondary' : 'outline'} onClick={toggleMic} disabled={!audioTrackRef.current || !active}>
          {micEnabled ? <Mic className="size-4" aria-hidden /> : <MicOff className="size-4" aria-hidden />}
          {micEnabled ? 'إيقاف المايك' : 'تشغيل المايك'}
        </Button>
        <Button type="button" variant={cameraEnabled ? 'secondary' : 'outline'} onClick={toggleCamera} disabled={!videoTrackRef.current || !active}>
          {cameraEnabled ? <Video className="size-4" aria-hidden /> : <VideoOff className="size-4" aria-hidden />}
          {cameraEnabled ? 'إيقاف الكاميرا' : 'تشغيل الكاميرا'}
        </Button>
        <Button type="button" variant="destructive" onClick={() => void stopBroadcast()}>
          <PhoneOff className="size-4" aria-hidden />
          إيقاف البث
        </Button>
      </div>
    </div>
  );
}
