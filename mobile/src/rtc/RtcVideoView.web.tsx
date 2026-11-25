import type { VideoTrack } from 'livekit-client';
import { useEffect, useRef } from 'react';
import { View, type ViewInstance, type ViewStyle } from 'react-native';

/** Browser renderer: LiveKit owns the video element; this view is only its host. */
export function RtcVideoView({ track, style }: { track: VideoTrack | null; style?: ViewStyle }) {
  const hostRef = useRef<ViewInstance | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !track) return;
    const container = host as unknown as HTMLElement;
    const element = document.createElement('video');
    element.autoplay = true;
    element.playsInline = true;
    element.style.width = '100%';
    element.style.height = '100%';
    element.style.objectFit = 'cover';
    container.appendChild(element);
    track.attach(element);
    return () => {
      track.detach(element);
      element.remove();
    };
  }, [track]);

  if (!track) return null;
  return <View ref={hostRef} style={style} />;
}
