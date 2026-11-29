import { useVideoPlayer, VideoView } from 'expo-video';
import { memo, useCallback, useEffect, useState, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../components/ui/Typography';
import { AppButton, Banner } from '../components/ui';
import { styles } from '../theme';

export type VideoPlayerProps = {
  src: string;
  live?: boolean;
  title?: string;
  /** Requests a freshly authorized URL before replaying after a media error. */
  onRetry?: () => void | Promise<void>;
};

const videoStyles = StyleSheet.create({
  surface: {
    width: '100%',
    aspectRatio: 16 / 9,
    overflow: 'hidden',
    borderRadius: 12,
    backgroundColor: '#000',
  },
});

/** Native builds keep LiveKit RTC for live sessions and embed recordings in-app. */
export const VideoPlayer = memo(function VideoPlayer({
  src,
  live = false,
  title,
  onRetry,
}: VideoPlayerProps): ReactElement {
  const [failed, setFailed] = useState(false);
  const player = useVideoPlayer(live ? null : src, (instance) => {
    instance.loop = false;
    instance.play();
  });

  useEffect(() => {
    const subscription = player.addListener('statusChange', ({ status }) => {
      if (status === 'error') setFailed(true);
    });
    return () => subscription.remove();
  }, [player]);

  const retry = useCallback(async () => {
    setFailed(false);
    try {
      await onRetry?.();
    } catch {
      setFailed(true);
    }
  }, [onRetry]);

  if (live) {
    return (
      <View style={styles.card}>
        <Text style={styles.text}>
          تابع البث المتاح لهذا اللقاء من هنا، ولا حاجة إلى مشغّل خارجي.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.card} accessibilityLabel={title ? `تسجيل ${title}` : 'تسجيل الدرس'}>
      <VideoView
        player={player}
        style={videoStyles.surface}
        nativeControls
        contentFit="contain"
      />
      {failed ? (
        <Banner
          tone="error"
          message="تعذّر تشغيل التسجيل. تحقق من اتصالك ثم أعد المحاولة."
          actionLabel="إعادة المحاولة"
          onAction={() => void retry()}
        />
      ) : null}
      {onRetry ? (
        <AppButton
          label="تحديث رابط التسجيل"
          variant="quiet"
          icon="refresh"
          onPress={() => void retry()}
        />
      ) : null}
    </View>
  );
});
