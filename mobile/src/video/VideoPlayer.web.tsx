import '@videojs/react/video/skin.css';
import './videojs-controls.css';
import '@videojs/react/i18n/locales/ar/register';
import { HlsJsVideo } from '@videojs/react/media/hlsjs-video';
import { Video, VideoPlayer as VjsPlayer, VideoSkin } from '@videojs/react/video';
import { type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';

export type VideoPlayerProps = {
  src: string;
  live?: boolean;
  title?: string;
};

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

/** Video.js web player. Native builds resolve VideoPlayer.native.tsx instead. */
export function VideoPlayer({ src, live = false, title }: VideoPlayerProps): ReactElement {
  const url = safeUrl(src);
  if (!url) {
    return <View style={localStyles.container} />;
  }

  const isHls = url.pathname.toLowerCase().endsWith('.m3u8');
  const shared = {
    src: url.toString(),
    playsInline: true,
    autoPlay: live,
    muted: live,
  };

  return (
    <View style={localStyles.container} accessibilityLabel={title ?? 'مشغّل الفيديو'}>
      <VjsPlayer title={title ?? 'فيديو الدرس'}>
        <VideoSkin style={{ width: '100%', aspectRatio: '16 / 9' }}>
          {isHls ? (
            <HlsJsVideo {...shared} streamType={live ? 'live' : undefined} />
          ) : (
            <Video {...shared} />
          )}
        </VideoSkin>
      </VjsPlayer>
    </View>
  );
}
