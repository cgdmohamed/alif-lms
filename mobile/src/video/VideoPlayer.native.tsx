import { type ReactElement } from 'react';
import { Linking, Text, TouchableOpacity, View } from 'react-native';
import { styles } from '../theme';

export type VideoPlayerProps = {
  src: string;
  live?: boolean;
  title?: string;
};

/** Native builds keep Agora RTC for live sessions and open recorded media externally. */
export function VideoPlayer({ src, live = false }: VideoPlayerProps): ReactElement {
  return (
    <View style={styles.card}>
      <Text style={styles.text}>
        {live
          ? 'تابع الجلسة المباشرة من اتصال Agora في التطبيق.'
          : 'افتح تسجيل الدرس في مشغّل الجهاز.'}
      </Text>
      <TouchableOpacity style={styles.option} onPress={() => void Linking.openURL(src)}>
        <Text style={styles.optionText}>▶ فتح الفيديو</Text>
      </TouchableOpacity>
    </View>
  );
}
