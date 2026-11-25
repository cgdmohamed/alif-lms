import '@videojs/react/video/skin.css';
import './videojs-controls.css';
import '@videojs/react/i18n/locales/ar/register';
import { HlsJsVideo } from '@videojs/react/media/hlsjs-video';
import { Video, VideoPlayer as VjsPlayer, VideoSkin } from '@videojs/react/video';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { Banner } from '../components/ui';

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

const localStyles = StyleSheet.create({
  container: {
    width: '100%',
    overflow: 'hidden',
    borderRadius: 12,
  },
});

function safeUrl(value: string): URL | null {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
}

/** Video.js web player with a poster and a real retry surface for media errors. */
export function VideoPlayer({ src, live = false, title }: VideoPlayerProps): ReactElement {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const url = safeUrl(src);

  useEffect(() => {
    setFailed(false);
    setAttempt(0);
  }, [src]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((value) => value + 1);
  }, []);

  if (!url) {
    return (
      <View style={localStyles.container}>
        <Banner
          tone="warning"
          message="رابط الفيديو غير متاح حالياً. حدّث الدورة أو تواصل مع المعلم."
        />
      </View>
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

  return (
    <View style={localStyles.container} accessibilityLabel={title ?? 'مشغّل الفيديو'}>
      {failed ? (
        <Banner
          tone="error"
          message="تعذّر تشغيل الفيديو. تحقق من اتصالك ثم أعد المحاولة."
          actionLabel="إعادة المحاولة"
          onAction={retry}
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
    </View>
  );
}
