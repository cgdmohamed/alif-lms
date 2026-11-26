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
} from 'react';
import { Banner } from '../components/ui';
import { playbackExpiresAt, playbackSourceIdentity } from './playbackSource';

export type VideoPlayerProps = {
  src: string;
  live?: boolean;
  title?: string;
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

const wrapperStyle: CSSProperties = {
  width: '100%',
  overflow: 'hidden',
  borderRadius: 12,
  backgroundColor: '#000',
};

function safeUrl(value: string): URL | null {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
}

/** Video.js web player with a poster and a real retry surface for media errors. */
export const VideoPlayer = memo(function VideoPlayer({
  src,
  live = false,
  title,
}: VideoPlayerProps): ReactElement {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [stableSrc, setStableSrc] = useState(src);
  const sourceKey = playbackSourceIdentity(src);
  const url = safeUrl(stableSrc);

  // A refreshed signature for the same object must not replace the player src.
  useEffect(() => {
    setStableSrc((current) => {
      if (playbackSourceIdentity(current) !== playbackSourceIdentity(src)) return src;
      const expiresAt = playbackExpiresAt(current);
      if (expiresAt !== null && expiresAt <= Date.now()) return src;
      return current;
    });
  }, [src]);

  useEffect(() => {
    setFailed(false);
    setAttempt(0);
  }, [sourceKey]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((value) => value + 1);
  }, []);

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
    src: url.toString(),
    poster: POSTER,
    playsInline: true,
    autoPlay: live,
    muted: live,
    onError: () => setFailed(true),
  };
  const playerKey = `${sourceKey ?? url.toString()}:${attempt}`;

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
          onAction={retry}
        />
      ) : (
        <VjsPlayer key={playerKey} title={title ?? 'فيديو الدرس'}>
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
