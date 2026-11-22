import { useEffect, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { api } from '../api/client';
import type { LivePlaybackSource, RtcToken } from '../api/types';
import { colors, styles } from '../theme';
import { VideoPlayer } from '../video/VideoPlayer';

export type RtcStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'refreshing'
  | 'error'
  | 'left'
  | 'unsupported';

export type AgoraRtcProps = {
  sessionId: string;
  token: RtcToken;
  onStatusChange?: (status: RtcStatus) => void;
  onError?: (message: string) => void;
};

const localStyles = StyleSheet.create({
  fallback: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
  },
});

/**
 * Web keeps the informational-only experience. The native Agora module is not
 * available on Expo web, and no credential values are ever rendered here.
 */
export function AgoraRtc({ sessionId, onStatusChange }: AgoraRtcProps): ReactElement {
  const [playbackUrl, setPlaybackUrl] = useState<string | null>(null);

  useEffect(() => {
    onStatusChange?.('unsupported');
  }, [onStatusChange]);

  useEffect(() => {
    let active = true;
    api<LivePlaybackSource>(`/live/sessions/${sessionId}/playback`)
      .then((source) => {
        if (active) setPlaybackUrl(source.url);
      })
      .catch(() => {
        if (active) setPlaybackUrl(null);
      });
    return () => {
      active = false;
    };
  }, [sessionId]);

  return (
    <View style={localStyles.fallback}>
      <Text style={styles.text}>الاتصال الصوتي والمرئي متاح في تطبيق الأجهزة المبني لهذه المنصة.</Text>
      {playbackUrl ? (
        <View style={{ marginTop: 12 }}>
          <VideoPlayer src={playbackUrl} live title="البث المباشر" />
        </View>
      ) : (
        <Text style={styles.muted}>يمكن متابعة تفاصيل الجلسة من هذه الصفحة على الويب.</Text>
      )}
    </View>
  );
}
