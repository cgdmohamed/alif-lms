import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ConnectionQuality,
  ConnectionState,
  LogLevel,
  Room,
  RoomEvent,
  Track,
  setLogLevel,
  type VideoTrack,
} from 'livekit-client';

export type RtcStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'refreshing'
  | 'error'
  | 'left'
  | 'unsupported';

export type RtcQuality = 'excellent' | 'good' | 'poor' | 'lost' | 'unknown';

export type LiveKitConnection = {
  /** WSS URL issued by the server; never assembled on the device. */
  serverUrl: string;
  /** Opaque server token; never rendered or logged. */
  token: string;
  canPublish?: boolean;
};

export type UseLiveKitRoomOptions = {
  onStatusChange?: (status: RtcStatus) => void;
  onError?: (message: string) => void;
};

const MESSAGE = {
  join: 'تعذر الانضمام إلى اللقاء. تحقق من الشبكة والأذونات.',
  mic: 'تعذر تشغيل الميكروفون. سيستمر الاتصال دون صوت محلي.',
  camera: 'تعذر تشغيل الكاميرا. سيستمر الاتصال دون فيديو محلي.',
  micOff: 'تعذر إيقاف الميكروفون.',
  cameraOff: 'تعذر إيقاف الكاميرا.',
} as const;

function qualityLabel(value: ConnectionQuality): RtcQuality {
  switch (value) {
    case ConnectionQuality.Excellent:
      return 'excellent';
    case ConnectionQuality.Good:
      return 'good';
    case ConnectionQuality.Poor:
      return 'poor';
    case ConnectionQuality.Lost:
      return 'lost';
    default:
      return 'unknown';
  }
}

/**
 * Room lifecycle for both platforms. Media setup happens after `connect`, and
 * only when the server token allows publishing; students stay subscribe-only.
 * SDK/server payloads are never passed through to the UI.
 */
export function useLiveKitRoom(options: UseLiveKitRoomOptions = {}) {
  const onStatusChangeRef = useRef(options.onStatusChange);
  const onErrorRef = useRef(options.onError);
  const roomRef = useRef<Room | null>(null);
  const generationRef = useRef(0);
  const canPublishRef = useRef(false);
  const mountedRef = useRef(true);

  const [status, setStatus] = useState<RtcStatus>('connecting');
  const [error, setError] = useState('');
  const [canPublish, setCanPublish] = useState(false);
  const [micEnabled, setMicEnabled] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [localVideoTrack, setLocalVideoTrack] = useState<VideoTrack | null>(null);
  const [remoteVideoTracks, setRemoteVideoTracks] = useState<VideoTrack[]>([]);
  const [screenShareTrack, setScreenShareTrack] = useState<VideoTrack | null>(null);
  const [participantCount, setParticipantCount] = useState(0);
  const [quality, setQuality] = useState<RtcQuality>('unknown');

  useEffect(() => {
    onStatusChangeRef.current = options.onStatusChange;
    onErrorRef.current = options.onError;
  }, [options.onStatusChange, options.onError]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const reportStatus = useCallback((next: RtcStatus) => {
    if (!mountedRef.current) return;
    setStatus(next);
    onStatusChangeRef.current?.(next);
  }, []);

  const reportError = useCallback((message: string) => {
    if (!mountedRef.current) return;
    setError(message);
    onErrorRef.current?.(message);
  }, []);

  const clearError = useCallback(() => {
    if (!mountedRef.current) return;
    setError('');
    onErrorRef.current?.('');
  }, []);

  const clearTracks = useCallback(() => {
    if (!mountedRef.current) return;
    setMicEnabled(false);
    setCameraEnabled(false);
    setLocalVideoTrack(null);
    setRemoteVideoTracks([]);
    setScreenShareTrack(null);
    setParticipantCount(0);
    setQuality('unknown');
  }, []);

  const syncTracks = useCallback((room: Room) => {
    if (!mountedRef.current) return;
    const local = room.localParticipant;
    const publishing = canPublishRef.current;
    setMicEnabled(publishing && local.isMicrophoneEnabled);
    setCameraEnabled(publishing && local.isCameraEnabled);
    setLocalVideoTrack(
      publishing ? (local.getTrackPublication(Track.Source.Camera)?.videoTrack ?? null) : null,
    );

    // Only opaque track objects leave the hook: no participant name, identity or SID.
    const cameras: VideoTrack[] = [];
    let shared: VideoTrack | null = null;
    room.remoteParticipants.forEach((participant) => {
      participant.getTrackPublications().forEach((publication) => {
        const track = publication.videoTrack;
        if (!track || publication.isMuted) return;
        if (publication.source === Track.Source.ScreenShare) {
          shared ??= track;
        } else if (publication.source === Track.Source.Camera) {
          cameras.push(track);
        }
      });
    });
    setScreenShareTrack(shared);
    setRemoteVideoTracks(cameras);
    setParticipantCount(room.remoteParticipants.size + 1);
    setQuality(qualityLabel(room.localParticipant.connectionQuality));
  }, []);

  const teardown = useCallback(async () => {
    const room = roomRef.current;
    roomRef.current = null;
    if (!room) return;
    room.removeAllListeners();
    try {
      await room.disconnect();
    } catch {
      // Leaving an already-closed room is harmless.
    }
  }, []);

  const connect = useCallback(
    async ({ serverUrl, token, canPublish = false }: LiveKitConnection) => {
      const generation = ++generationRef.current;
      canPublishRef.current = canPublish;
      setCanPublish(canPublish);
      await teardown();
      if (generation !== generationRef.current || !mountedRef.current) return;

      // Warn level keeps short-lived join tokens out of Metro/device logs.
      // The SDK exposes this as a module-level setting, not a Room option.
      setLogLevel(LogLevel.warn);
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

      room.on(RoomEvent.ConnectionStateChanged, (state) => {
        if (generation !== generationRef.current) return;
        if (state === ConnectionState.Connected) {
          syncTracks(room);
          reportStatus('connected');
        } else if (
          state === ConnectionState.Reconnecting ||
          state === ConnectionState.SignalReconnecting
        ) {
          reportStatus('reconnecting');
        } else if (state === ConnectionState.Disconnected) {
          clearTracks();
          reportStatus('left');
        }
      });
      room.on(RoomEvent.Reconnecting, () => {
        if (generation === generationRef.current) reportStatus('reconnecting');
      });
      room.on(RoomEvent.Reconnected, () => {
        if (generation === generationRef.current) {
          syncTracks(room);
          reportStatus('connected');
        }
      });
      room.on(RoomEvent.Disconnected, () => {
        if (generation !== generationRef.current) return;
        clearTracks();
        reportStatus('left');
      });
      room.on(RoomEvent.MediaDevicesError, () => {
        if (generation === generationRef.current) reportError(MESSAGE.mic);
      });

      const onTracksChanged = () => {
        if (generation === generationRef.current) syncTracks(room);
      };
      room.on(RoomEvent.TrackSubscribed, onTracksChanged);
      room.on(RoomEvent.TrackUnsubscribed, onTracksChanged);
      room.on(RoomEvent.TrackMuted, onTracksChanged);
      room.on(RoomEvent.TrackUnmuted, onTracksChanged);
      room.on(RoomEvent.LocalTrackPublished, onTracksChanged);
      room.on(RoomEvent.LocalTrackUnpublished, onTracksChanged);
      room.on(RoomEvent.ParticipantConnected, onTracksChanged);
      room.on(RoomEvent.ParticipantDisconnected, onTracksChanged);
      room.on(RoomEvent.ConnectionQualityChanged, (next) => {
        if (generation === generationRef.current) setQuality(qualityLabel(next));
      });

      reportStatus('connecting');
      clearError();
      try {
        await room.connect(serverUrl, token, { autoSubscribe: true });
        if (generation !== generationRef.current || !mountedRef.current) {
          await room.disconnect().catch(() => undefined);
          return;
        }
        if (canPublish) {
          try {
            await room.localParticipant.setMicrophoneEnabled(true);
          } catch {
            reportError(MESSAGE.mic);
          }
          try {
            await room.localParticipant.setCameraEnabled(true);
          } catch {
            reportError(MESSAGE.camera);
          }
        }
        syncTracks(room);
        reportStatus('connected');
      } catch {
        if (generation !== generationRef.current || !mountedRef.current) return;
        reportError(MESSAGE.join);
        reportStatus('error');
      }
    },
    [clearError, clearTracks, reportError, reportStatus, syncTracks, teardown],
  );

  const disconnect = useCallback(async () => {
    generationRef.current += 1;
    const room = roomRef.current;
    roomRef.current = null;
    canPublishRef.current = false;
    setCanPublish(false);
    clearTracks();
    if (!room) return;
    room.removeAllListeners();
    try {
      await room.disconnect();
    } catch {
      // Best-effort cleanup.
    }
    reportStatus('left');
  }, [clearTracks, reportStatus]);

  const toggleMic = useCallback(async () => {
    const room = roomRef.current;
    if (!room || !canPublishRef.current) return;
    const next = !room.localParticipant.isMicrophoneEnabled;
    try {
      await room.localParticipant.setMicrophoneEnabled(next);
      syncTracks(room);
    } catch {
      reportError(next ? MESSAGE.mic : MESSAGE.micOff);
    }
  }, [reportError, syncTracks]);

  const toggleCamera = useCallback(async () => {
    const room = roomRef.current;
    if (!room || !canPublishRef.current) return;
    const next = !room.localParticipant.isCameraEnabled;
    try {
      await room.localParticipant.setCameraEnabled(next);
      syncTracks(room);
    } catch {
      reportError(next ? MESSAGE.camera : MESSAGE.cameraOff);
    }
  }, [reportError, syncTracks]);

  return {
    status,
    error,
    canPublish,
    micEnabled,
    cameraEnabled,
    localVideoTrack,
    remoteVideoTracks,
    screenShareTrack,
    participantCount,
    quality,
    connect,
    disconnect,
    toggleMic,
    toggleCamera,
  };
}
