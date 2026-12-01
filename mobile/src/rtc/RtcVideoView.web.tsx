import type { VideoTrack } from 'livekit-client';
import { useEffect, useRef } from 'react';
import { View, type ViewInstance, type ViewStyle } from 'react-native';

/** Browser renderer: LiveKit owns the video element; this view is only its host. */
export function RtcVideoView({ track, style, fit = 'cover' }: {
  track: VideoTrack | null;
  style?: ViewStyle;
  fit?: 'cover' | 'contain';
}) {
  const hostRef = useRef<ViewInstance | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !track) return;
    const container = host as unknown as HTMLElement;
    const element = document.createElement('video');
    element.autoplay = true;
    element.playsInline = true;
    element.style.width = '100%';
    element.style.height = '100%';
    videoRef.current = element;
    container.appendChild(element);
    track.attach(element);
    return () => {
      track.detach(element);
      element.remove();
      videoRef.current = null;
    };
  }, [track]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.style.objectFit = fit;
  }, [fit, track]);

  if (!track) return null;
  return <View ref={hostRef} style={style} />;
}
