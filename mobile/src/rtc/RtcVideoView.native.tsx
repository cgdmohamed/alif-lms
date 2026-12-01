import { VideoView } from '@livekit/react-native';
import type { VideoTrack } from 'livekit-client';
import type { ViewStyle } from 'react-native';

/** Native LiveKit renderer; the track is opaque and carries no participant label. */
export function RtcVideoView({ track, style, fit = 'cover' }: {
  track: VideoTrack | null;
  style?: ViewStyle;
  fit?: 'cover' | 'contain';
}) {
  if (!track) return null;
  return <VideoView videoTrack={track} style={style} objectFit={fit} />;
}
