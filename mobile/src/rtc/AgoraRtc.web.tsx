import { useEffect, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { RtcToken } from '../api/types';
import { colors, styles } from '../theme';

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
export function AgoraRtc({ onStatusChange }: AgoraRtcProps): ReactElement {
  useEffect(() => {
    onStatusChange?.('unsupported');
  }, [onStatusChange]);

  return (
    <View style={localStyles.fallback}>
      <Text style={styles.text}>الاتصال الصوتي والمرئي متاح في تطبيق الأجهزة المبني لهذه المنصة.</Text>
      <Text style={styles.muted}>يمكن متابعة تفاصيل الجلسة من هذه الصفحة على الويب.</Text>
    </View>
  );
}
