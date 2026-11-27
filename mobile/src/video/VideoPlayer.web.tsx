import '@videojs/react/video/skin.css';
import './videojs-controls.css';
import '@videojs/react/i18n/locales/ar/register';
import { HlsJsVideo } from '@videojs/react/media/hlsjs-video';
import { Video, VideoPlayer as VjsPlayer, VideoSkin } from '@videojs/react/video';
import {
  memo,
  useCallback,
  useEffect,
  useState,
  type CSSProperties,
  type ReactElement,
  type SyntheticEvent,
} from 'react';
import { Banner } from '../components/ui';

export type VideoPlayerProps = {
  src: string;
  live?: boolean;
  title?: string;
  /** Requests a freshly authorized URL; the player remounts only on explicit retry. */
  onRetry?: () => void | Promise<void>;
};

/** Branded RTL-friendly poster; avoids an empty black box before media loads. */
const POSTER_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0f5132"/>
      <stop offset="1" stop-color="#0a3522"/>
    </linearGradient>
  </defs>
  <rect width="640" height="360" fill="url(#g)"/>
  <circle cx="320" cy="180" r="56" fill="#ffffff" fill-opacity="0.18"/>
  <path d="M302 148 L358 180 L302 212 Z" fill="#ffffff"/>
</svg>`;
const POSTER = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(POSTER_SVG)}`;
const DEV =
  typeof globalThis !== 'undefined' &&
  Boolean((globalThis as typeof globalThis & { __DEV__?: boolean }).__DEV__);

const wrapperStyle: CSSProperties = {
  width: '100%',
  overflow: 'hidden',
  borderRadius: 12,
  backgroundColor: '#000',
};

type MediaEvent = SyntheticEvent<HTMLVideoElement, Event>;

function safeUrl(value: string): URL | null {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
}

function mediaState(video: HTMLVideoElement): Record<string, unknown> {
  const buffered: number[][] = [];
  for (let index = 0; index < video.buffered.length; index += 1) {
    buffered.push([
      Number(video.buffered.start(index).toFixed(2)),
      Number(video.buffered.end(index).toFixed(2)),
    ]);
  }
  return {
    errorCode: video.error?.code ?? null,
    networkState: video.networkState,
    readyState: video.readyState,
    currentTime: Number(video.currentTime.toFixed(2)),
    duration: Number.isFinite(video.duration) ? Number(video.duration.toFixed(2)) : null,
    paused: video.paused,
    buffered,
  };
}

/** Video.js web player matching the dashboard, with dev-only media diagnostics. */
export const VideoPlayer = memo(function VideoPlayer({
  src,
  live = false,
  title,
  onRetry,
}: VideoPlayerProps): ReactElement {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const url = safeUrl(src);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const logMedia = useCallback((name: string, event: MediaEvent) => {
    if (!DEV) return;
    // Never log currentSrc: signed URL query parameters must stay out of logs.
    console.info(`[alif-video] ${name}`, JSON.stringify(mediaState(event.currentTarget)));
  }, []);

  const onError = useCallback(
    (event: MediaEvent) => {
      logMedia('error', event);
      setFailed(true);
    },
    [logMedia],
  );
  const onLoadStart = useCallback((event: MediaEvent) => logMedia('loadstart', event), [logMedia]);
  const onLoadedMetadata = useCallback(
    (event: MediaEvent) => logMedia('loadedmetadata', event),
    [logMedia],
  );
  const onCanPlay = useCallback((event: MediaEvent) => logMedia('canplay', event), [logMedia]);
  const onPlaying = useCallback((event: MediaEvent) => logMedia('playing', event), [logMedia]);
  const onWaiting = useCallback((event: MediaEvent) => logMedia('waiting', event), [logMedia]);
  const onStalled = useCallback((event: MediaEvent) => logMedia('stalled', event), [logMedia]);
  const onSuspend = useCallback((event: MediaEvent) => logMedia('suspend', event), [logMedia]);
  const onAbort = useCallback((event: MediaEvent) => logMedia('abort', event), [logMedia]);
  const onPause = useCallback((event: MediaEvent) => logMedia('pause', event), [logMedia]);

  const retry = useCallback(async () => {
    setFailed(false);
    setAttempt((value) => value + 1);
    try {
      await onRetry?.();
    } catch {
      // The caller reports API failures; this banner only covers media errors.
    }
  }, [onRetry]);

  if (!url) {
    return (
      <div dir="ltr" className="alif-video-player" style={wrapperStyle}>
        <Banner
          tone="warning"
          message="رابط الفيديو غير متاح حالياً. حدّث الدورة أو تواصل مع المعلم."
        />
      </div>
    );
  }

  const isHls = url.pathname.toLowerCase().endsWith('.m3u8');
  const shared = {
    // Preserve the signed URL exactly as returned by the authorized API.
    src,
    poster: POSTER,
    playsInline: true,
    autoPlay: live,
    muted: live,
    // Keep playback on this screen: no PiP or remote/cast handoff.
    disablePictureInPicture: true,
    disableRemotePlayback: true,
    onError,
    onLoadStart,
    onLoadedMetadata,
    onCanPlay,
    onPlaying,
    onWaiting,
    onStalled,
    onSuspend,
    onAbort,
    onPause,
  };

  return (
    <div
      dir="ltr"
      className="alif-video-player"
      style={wrapperStyle}
      aria-label={title ?? 'مشغّل الفيديو'}
    >
      {failed ? (
        <Banner
          tone="error"
          message="تعذّر تشغيل الفيديو. تحقق من اتصالك ثم أعد المحاولة."
          actionLabel="إعادة المحاولة"
          onAction={() => void retry()}
        />
      ) : (
        <VjsPlayer key={attempt} title={title ?? 'فيديو الدرس'}>
          <VideoSkin style={{ width: '100%', aspectRatio: '16 / 9' }}>
            {isHls ? (
              <HlsJsVideo {...shared} streamType={live ? 'live' : undefined} />
            ) : (
              <Video {...shared} />
            )}
          </VideoSkin>
        </VjsPlayer>
      )}
    </div>
  );
});
