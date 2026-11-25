import {
  ConnectionState,
  Room,
  RoomEvent,
  Track,
  createLocalAudioTrack,
  createLocalVideoTrack,
  type LocalAudioTrack,
  type LocalTrack,
  type LocalVideoTrack,
  type RemoteVideoTrack,
} from 'livekit-client';
import { Mic, MicOff, PhoneOff, Video, VideoOff } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatDate } from '../api/client';
import type { LiveKitToken } from '../api/types';
import { Badge, Button, ErrorBanner } from './ui';

type HostStatus = 'connecting' | 'connected' | 'reconnecting' | 'refreshing' | 'error' | 'left';

type RemoteTile = { id: number; track: RemoteVideoTrack };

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

function RemoteVideoTile({ track }: { track: RemoteVideoTrack }) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    const element = track.attach();
    element.autoplay = true;
    element.setAttribute('playsinline', '');
    node.replaceChildren(element);
    return () => {
      track.detach(element);
      element.remove();
    };
  }, [track]);

  return <div ref={containerRef} className="aspect-video overflow-hidden rounded-lg bg-black" />;
}

/**
 * Browser-only LiveKit host for a live session. The server URL and token arrive
 * at runtime; neither the token nor the server-derived room/identity is rendered or logged.
 */
export function LiveKitHostRoom({
  token,
  refreshToken,
  onClose,
}: {
  token: LiveKitToken;
  refreshToken: () => Promise<LiveKitToken>;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<HostStatus>('connecting');
  const [notice, setNotice] = useState<string | null>(null);
  const [deviceWarning, setDeviceWarning] = useState<string | null>(null);
  const [micEnabled, setMicEnabled] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [remoteTiles, setRemoteTiles] = useState<RemoteTile[]>([]);
  const [expiresAt, setExpiresAt] = useState(token.expiresAt);

  const roomRef = useRef<Room | null>(null);
  const audioTrackRef = useRef<LocalAudioTrack | null>(null);
  const videoTrackRef = useRef<LocalVideoTrack | null>(null);
  const localVideoRef = useRef<HTMLDivElement | null>(null);
  const remoteAudioRef = useRef<HTMLDivElement | null>(null);
  const nextTileIdRef = useRef(1);
  const expiresAtRef = useRef(Date.parse(token.expiresAt) || Number.MAX_SAFE_INTEGER);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshFnRef = useRef<() => Promise<void>>(async () => {});
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const refreshingRef = useRef(false);
  const mountedRef = useRef(true);
  const stoppedRef = useRef(false);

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
      const element = track.attach();
      element.autoplay = true;
      element.setAttribute('playsinline', '');
      element.muted = true;
      node.replaceChildren(element);
    } catch {
      // Preview is optional; publishing is unaffected.
    }
  }, []);

  const ensureLocalTracks = useCallback(async (): Promise<LocalTrack[]> => {
    const tracks: LocalTrack[] = [];
    const warnings: string[] = [];

    if (!audioTrackRef.current) {
      try {
        audioTrackRef.current = await createLocalAudioTrack();
      } catch {
        warnings.push('تعذر الوصول إلى الميكروفون. سيستمر البث دون صوت محلي.');
      }
    }
    if (!videoTrackRef.current) {
      try {
        videoTrackRef.current = await createLocalVideoTrack();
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

  const publishLocalTracks = useCallback(async (room: Room) => {
    const tracks = await ensureLocalTracks();
    for (const track of tracks) {
      try {
        await room.localParticipant.publishTrack(track);
      } catch {
        // A denied permission should not tear down the rest of the session.
      }
    }
    playLocalVideo();
  }, [ensureLocalTracks, playLocalVideo]);

  const closeRoom = useCallback(async (room: Room | null) => {
    clearRefreshTimer();
    const shouldUpdate = mountedRef.current;
    const audioTrack = audioTrackRef.current;
    const videoTrack = videoTrackRef.current;

    if (room) {
      try {
        room.removeAllListeners();
      } catch {
        // Cleanup is best-effort.
      }
    }
    if (audioTrackRef.current === audioTrack) audioTrackRef.current = null;
    if (videoTrackRef.current === videoTrack) videoTrackRef.current = null;
    if (remoteAudioRef.current) remoteAudioRef.current.replaceChildren();
    for (const track of [audioTrack, videoTrack]) {
      try {
        track?.stop();
      } catch {
        // Cleanup is best-effort.
      }
    }

    if (room) {
      try {
        await room.disconnect(true);
      } catch {
        // Leaving an already-closed room is harmless.
      }
    }

    if (shouldUpdate) {
      setMicEnabled(false);
      setCameraEnabled(false);
      setRemoteTiles([]);
      setStatus('left');
    }
  }, [clearRefreshTimer]);

  const leaveRoom = useCallback(async () => {
    const room = roomRef.current;
    roomRef.current = null;
    await closeRoom(room);
  }, [closeRoom]);

  const scheduleRefresh = useCallback(() => {
    clearRefreshTimer();
    const delay = Math.max(expiresAtRef.current - Date.now() - REFRESH_LEAD_MS, MIN_REFRESH_DELAY_MS);
    refreshTimerRef.current = setTimeout(() => {
      void refreshFnRef.current();
    }, delay);
  }, [clearRefreshTimer]);

  const refreshSession = useCallback(async () => {
    if (refreshInFlightRef.current) return refreshInFlightRef.current;

    const task = (async () => {
      const room = roomRef.current;
      if (!mountedRef.current || stoppedRef.current || !room) return;
      refreshingRef.current = true;
      clearRefreshTimer();

      try {
        setStatus('refreshing');
        const next = await refreshToken();
        if (!mountedRef.current || stoppedRef.current || !roomRef.current) return;

        expiresAtRef.current = Date.parse(next.expiresAt) || Number.MAX_SAFE_INTEGER;
        setExpiresAt(next.expiresAt);

        if (!next.canPublish || next.role !== 'publisher') {
          audioTrackRef.current?.mute().catch(() => {});
          videoTrackRef.current?.mute().catch(() => {});
          setMicEnabled(false);
          setCameraEnabled(false);
          setNotice('تم تغيير دورك إلى مشاهد؛ توقف البث.');
          setStatus('connected');
          scheduleRefresh();
          return;
        }

        await room.disconnect(false);
        if (!mountedRef.current || stoppedRef.current || !roomRef.current) return;
        setRemoteTiles([]);
        await room.connect(next.serverUrl, next.token);
        if (!mountedRef.current || stoppedRef.current || !roomRef.current) return;
        await publishLocalTracks(room);
        setNotice(null);
        setStatus('connected');
        scheduleRefresh();
      } catch {
        if (!mountedRef.current || stoppedRef.current) return;
        setNotice('تعذر تحديث بيانات الاتصال تلقائياً. ستتم إعادة المحاولة.');
        setStatus('error');
        refreshTimerRef.current = setTimeout(() => {
          void refreshFnRef.current();
        }, RETRY_DELAY_MS);
      } finally {
        refreshingRef.current = false;
      }
    })();

    refreshInFlightRef.current = task;
    try {
      await task;
    } finally {
      refreshInFlightRef.current = null;
    }
  }, [clearRefreshTimer, publishLocalTracks, refreshToken, scheduleRefresh]);

  useEffect(() => {
    refreshFnRef.current = refreshSession;
  }, [refreshSession]);

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;

    if (
      token.role !== 'publisher' ||
      !token.canPublish ||
      !token.credentialsConfigured ||
      !token.serverUrl ||
      !token.token
    ) {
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

    const room = new Room({ adaptiveStream: true, dynacast: true });
    roomRef.current = room;
    setStatus('connecting');

    room.on(RoomEvent.ConnectionStateChanged, (state) => {
      if (cancelled || stoppedRef.current || refreshingRef.current) return;
      if (state === ConnectionState.Connected) setStatus('connected');
      else if (state === ConnectionState.Reconnecting || state === ConnectionState.SignalReconnecting) {
        setStatus('reconnecting');
      } else if (state === ConnectionState.Disconnected) setStatus('left');
    });
    room.on(RoomEvent.Reconnected, () => {
      if (!cancelled && !stoppedRef.current && !refreshingRef.current) setStatus('connected');
    });
    room.on(RoomEvent.Disconnected, () => {
      if (cancelled || stoppedRef.current || refreshingRef.current) return;
      setNotice('انقطع الاتصال باللقاء. تحقق من الشبكة.');
      setStatus('left');
    });
    room.on(RoomEvent.TrackSubscribed, (track) => {
      if (cancelled) return;
      if (track.kind === Track.Kind.Audio) {
        const node = remoteAudioRef.current;
        if (node) node.appendChild(track.attach());
        return;
      }
      if (track.kind !== Track.Kind.Video) return;
      const videoTrack = track as RemoteVideoTrack;
      const id = nextTileIdRef.current++;
      setRemoteTiles((previous) => [...previous, { id, track: videoTrack }]);
    });
    room.on(RoomEvent.TrackUnsubscribed, (track) => {
      if (track.kind === Track.Kind.Audio) {
        for (const element of track.detach()) element.remove();
        return;
      }
      setRemoteTiles((previous) => previous.filter((tile) => tile.track !== track));
    });
    room.on(RoomEvent.MediaDevicesError, () => {
      if (!cancelled) setDeviceWarning('تعذر الوصول إلى الكاميرا أو الميكروفون على هذا الجهاز.');
    });
    room.on(RoomEvent.LocalTrackUnpublished, (publication) => {
      if (publication.source === Track.Source.Camera) setCameraEnabled(false);
      if (publication.source === Track.Source.Microphone) setMicEnabled(false);
    });

    const join = async () => {
      try {
        await room.connect(token.serverUrl, token.token);
        if (cancelled) {
          await closeRoom(room);
          return;
        }
        await publishLocalTracks(room);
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
      void closeRoom(room);
    };
  }, [closeRoom, publishLocalTracks, scheduleRefresh, token]);

  useEffect(() => {
    playLocalVideo();
  }, [cameraEnabled, playLocalVideo]);

  const toggleMic = async () => {
    const track = audioTrackRef.current;
    if (!track) return;
    const next = !micEnabled;
    try {
      if (next) await track.unmute();
      else await track.mute();
      setMicEnabled(next);
    } catch {
      setNotice('تعذر تغيير حالة المايك على هذا الجهاز.');
    }
  };

  const toggleCamera = async () => {
    const track = videoTrackRef.current;
    if (!track) return;
    const next = !cameraEnabled;
    try {
      if (next) await track.unmute();
      else await track.mute();
      setCameraEnabled(next);
      playLocalVideo();
    } catch {
      setNotice('تعذر تغيير حالة الكاميرا على هذا الجهاز.');
    }
  };

  const stopBroadcast = async () => {
    stoppedRef.current = true;
    await leaveRoom();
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

      {remoteTiles.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {remoteTiles.map((tile, index) => (
            <div key={tile.id} className="space-y-1">
              <RemoteVideoTile track={tile.track} />
              <span className="block text-center text-xs text-muted-foreground">مشارك {index + 1}</span>
            </div>
          ))}
        </div>
      )}
      <div ref={remoteAudioRef} className="hidden" aria-hidden />

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant={micEnabled ? 'secondary' : 'outline'} onClick={() => void toggleMic()} disabled={!audioTrackRef.current || !active}>
          {micEnabled ? <Mic className="size-4" aria-hidden /> : <MicOff className="size-4" aria-hidden />}
          {micEnabled ? 'إيقاف المايك' : 'تشغيل المايك'}
        </Button>
        <Button type="button" variant={cameraEnabled ? 'secondary' : 'outline'} onClick={() => void toggleCamera()} disabled={!videoTrackRef.current || !active}>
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
