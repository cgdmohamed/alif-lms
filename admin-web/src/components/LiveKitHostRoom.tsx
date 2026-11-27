import {
  ConnectionState,
  Room,
  RoomEvent,
  Track,
  createLocalAudioTrack,
  createLocalScreenTracks,
  createLocalVideoTrack,
  type LocalAudioTrack,
  type LocalTrack,
  type LocalVideoTrack,
  type RemoteVideoTrack,
} from 'livekit-client';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { LiveKitToken } from '../api/types';
import { LiveStudioStage } from './LiveStudioStage';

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

/** Media controls and connection state shared with the studio sidebar. */
export type LiveHostState = {
  status: HostStatus;
  statusLabel: string;
  notice: string | null;
  deviceWarning: string | null;
  micEnabled: boolean;
  micAvailable: boolean;
  cameraEnabled: boolean;
  cameraAvailable: boolean;
  screenEnabled: boolean;
  expiresAt: string;
  active: boolean;
  toggleMic: () => void;
  toggleCamera: () => void;
  toggleScreen: () => void;
  stopBroadcast: () => void;
};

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
  toolbarActions,
  stageNotice,
  onStateChange,
}: {
  token: LiveKitToken;
  refreshToken: () => Promise<LiveKitToken>;
  onClose: () => void;
  /** Extra toolbar buttons, such as recording, injected by the studio page. */
  toolbarActions?: ReactNode;
  /** Contextual notice rendered inside the stage instead of a page-wide banner. */
  stageNotice?: ReactNode;
  /** Publishes non-sensitive connection state so the settings dialog can render diagnostics. */
  onStateChange?: (state: LiveHostState | null) => void;
}) {
  const [status, setStatus] = useState<HostStatus>('connecting');
  const [notice, setNotice] = useState<string | null>(null);
  const [deviceWarning, setDeviceWarning] = useState<string | null>(null);
  const [micEnabled, setMicEnabled] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [screenEnabled, setScreenEnabled] = useState(false);
  const [remoteTiles, setRemoteTiles] = useState<RemoteTile[]>([]);
  const [expiresAt, setExpiresAt] = useState(token.expiresAt);

  const roomRef = useRef<Room | null>(null);
  const audioTrackRef = useRef<LocalAudioTrack | null>(null);
  const videoTrackRef = useRef<LocalVideoTrack | null>(null);
  const screenTrackRef = useRef<LocalVideoTrack | null>(null);
  const localVideoRef = useRef<HTMLDivElement | null>(null);
  const remoteAudioRef = useRef<HTMLDivElement | null>(null);
  const nextTileIdRef = useRef(1);
  const expiresAtRef = useRef(Date.parse(token.expiresAt) || Number.MAX_SAFE_INTEGER);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshFnRef = useRef<() => Promise<void>>(async () => {});
  const refreshTokenRef = useRef(refreshToken);
  const onCloseRef = useRef(onClose);
  const onStateChangeRef = useRef(onStateChange);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const refreshingRef = useRef(false);
  const mountedRef = useRef(true);
  const stoppedRef = useRef(false);

  // Keep mutable props out of memoized state; inline callbacks from a parent
  // must not create a new state object and drive an infinite update loop.
  useEffect(() => {
    refreshTokenRef.current = refreshToken;
    onCloseRef.current = onClose;
    onStateChangeRef.current = onStateChange;
  }, [refreshToken, onClose, onStateChange]);

  const clearRefreshTimer = useCallback(() => {
    if (refreshTimerRef.current !== null) {
      clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  }, []);

  const playLocalVideo = useCallback(() => {
    const node = localVideoRef.current;
    const track = screenTrackRef.current ?? videoTrackRef.current;
    if (!node || !track) return;
    try {
      const element = track.attach();
      element.autoplay = true;
      element.setAttribute('playsinline', '');
      element.muted = true;
      element.className = 'h-full w-full object-contain';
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

  const stopScreenShare = useCallback(async () => {
    const track = screenTrackRef.current;
    if (!track) return;
    screenTrackRef.current = null;
    setScreenEnabled(false);
    try {
      roomRef.current?.localParticipant.unpublishTrack(track);
    } catch {
      // Unpublish is best-effort; the local track is always stopped below.
    }
    try {
      track.stop();
    } catch {
      // The browser may already have ended the capture.
    }
    playLocalVideo();
  }, [playLocalVideo]);

  const closeRoom = useCallback(async (room: Room | null) => {
    clearRefreshTimer();
    const shouldUpdate = mountedRef.current;
    const audioTrack = audioTrackRef.current;
    const videoTrack = videoTrackRef.current;
    const screenTrack = screenTrackRef.current;

    if (room) {
      try {
        room.removeAllListeners();
      } catch {
        // Cleanup is best-effort.
      }
    }
    if (audioTrackRef.current === audioTrack) audioTrackRef.current = null;
    if (videoTrackRef.current === videoTrack) videoTrackRef.current = null;
    if (screenTrackRef.current === screenTrack) screenTrackRef.current = null;
    if (remoteAudioRef.current) remoteAudioRef.current.replaceChildren();
    for (const track of [audioTrack, videoTrack, screenTrack]) {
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
      setScreenEnabled(false);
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
        const next = await refreshTokenRef.current();
        if (!mountedRef.current || stoppedRef.current || !roomRef.current) return;

        expiresAtRef.current = Date.parse(next.expiresAt) || Number.MAX_SAFE_INTEGER;
        setExpiresAt(next.expiresAt);

        if (!next.canPublish || next.role !== 'publisher') {
          audioTrackRef.current?.mute().catch(() => {});
          videoTrackRef.current?.mute().catch(() => {});
          await stopScreenShare();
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
  }, [clearRefreshTimer, publishLocalTracks, scheduleRefresh, stopScreenShare]);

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

    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      audioCaptureDefaults: {
        autoGainControl: true,
        echoCancellation: true,
        noiseSuppression: true,
      },
    });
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
      if (publication.source === Track.Source.ScreenShare) setScreenEnabled(false);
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
  }, [cameraEnabled, playLocalVideo, screenEnabled]);

  const toggleMic = useCallback(async () => {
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
  }, [micEnabled]);

  const toggleCamera = useCallback(async () => {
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
  }, [cameraEnabled, playLocalVideo]);

  const toggleScreen = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    if (screenTrackRef.current) {
      await stopScreenShare();
      return;
    }
    try {
      const tracks = await createLocalScreenTracks({ audio: false });
      const track = tracks.find(
        (candidate): candidate is LocalVideoTrack => candidate.kind === Track.Kind.Video,
      );
      if (!track) throw new Error('No screen video track');
      await room.localParticipant.publishTrack(track, { source: Track.Source.ScreenShare });
      screenTrackRef.current = track;
      setScreenEnabled(true);
      track.mediaStreamTrack.addEventListener('ended', () => {
        void stopScreenShare();
      });
      playLocalVideo();
    } catch {
      setNotice('تعذر بدء مشاركة الشاشة على هذا الجهاز.');
    }
  }, [playLocalVideo, stopScreenShare]);

  const stopBroadcast = useCallback(async () => {
    stoppedRef.current = true;
    await leaveRoom();
    onCloseRef.current();
  }, [leaveRoom]);

  const active = status !== 'left' && status !== 'error';
  const state = useMemo<LiveHostState>(
    () => ({
      status,
      statusLabel: STATUS_LABELS[status],
      notice,
      deviceWarning,
      micEnabled,
      micAvailable: micEnabled || Boolean(audioTrackRef.current),
      cameraEnabled,
      cameraAvailable: cameraEnabled || Boolean(videoTrackRef.current),
      screenEnabled,
      expiresAt,
      active,
      toggleMic: () => void toggleMic(),
      toggleCamera: () => void toggleCamera(),
      toggleScreen: () => void toggleScreen(),
      stopBroadcast: () => void stopBroadcast(),
    }),
    [
      active,
      cameraEnabled,
      deviceWarning,
      expiresAt,
      micEnabled,
      notice,
      screenEnabled,
      status,
      stopBroadcast,
      toggleCamera,
      toggleMic,
      toggleScreen,
    ],
  );

  useEffect(() => {
    onStateChangeRef.current?.(state);
  }, [state]);

  useEffect(() => () => onStateChangeRef.current?.(null), []);

  return (
    <LiveStudioStage actions={toolbarActions} host={state} stageNotice={stageNotice}>
      <div
        ref={localVideoRef}
        className="absolute inset-0 [&_video]:h-full [&_video]:w-full [&_video]:object-contain"
      />
      {!screenEnabled && !cameraEnabled && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center px-6 text-center text-sm text-white/70">
          لا توجد كاميرا أو مشاركة شاشة حالياً
        </div>
      )}
      {remoteTiles.length > 0 && (
        <div className="absolute bottom-3 start-3 flex max-w-[70%] gap-2 overflow-x-auto">
          {remoteTiles.map((tile, index) => (
            <div key={tile.id} className="w-28 shrink-0 space-y-1">
              <RemoteVideoTile track={tile.track} />
              <span className="block text-center text-[11px] text-white/80">
                مشارك {index + 1}
              </span>
            </div>
          ))}
        </div>
      )}
      <div ref={remoteAudioRef} className="hidden" aria-hidden />
    </LiveStudioStage>
  );
}
