import { memo } from 'react';
import '@videojs/react/video/skin.css';
import './video-player.css';
import '@videojs/react/i18n/locales/ar/register';
import { HlsJsVideo } from '@videojs/react/media/hlsjs-video';
import { Video, VideoPlayer as VjsPlayer, VideoSkin } from '@videojs/react/video';

export type VideoPlayerProps = {
  src: string;
  live?: boolean;
  title?: string;
  poster?: string;
  className?: string;
};

function safeUrl(value: string): URL | null {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
}

/** Reusable Video.js player for uploaded, external, live, and recorded streams. */
export const VideoPlayer = memo(function VideoPlayer({
  src,
  live = false,
  title,
  poster,
  className,
}: VideoPlayerProps) {
  const url = safeUrl(src);
  if (!url) {
    return <p className="muted tiny">رابط الفيديو غير صالح.</p>;
  }

  const wrapperClass = ['alif-video-player', className].filter(Boolean).join(' ');
  const isHls = url.pathname.toLowerCase().endsWith('.m3u8');
  const shared = {
    src: url.toString(),
    playsInline: true,
    autoPlay: live,
    muted: live,
    ...(poster ? { poster } : {}),
  };

  return (
    <div dir="ltr" className={wrapperClass} aria-label={title ?? 'مشغّل الفيديو'}>
      <VjsPlayer title={title ?? 'فيديو الدرس'}>
        <VideoSkin style={{ width: '100%', aspectRatio: '16 / 9' }}>
          {isHls ? (
            <HlsJsVideo {...shared} streamType={live ? 'live' : undefined} />
          ) : (
            <Video {...shared} />
          )}
        </VideoSkin>
      </VjsPlayer>
    </div>
  );
});
