import { memo, useCallback, useState, type ReactElement } from 'react';
import { Linking, Text, View } from 'react-native';
import { AppButton, Banner } from '../components/ui';
import { styles } from '../theme';

export type VideoPlayerProps = {
  src: string;
  live?: boolean;
  title?: string;
};

/** Native builds keep LiveKit RTC for live sessions and hand recordings to the device player. */
export const VideoPlayer = memo(function VideoPlayer({
  src,
  live = false,
  title,
}: VideoPlayerProps): ReactElement {
  const [failed, setFailed] = useState(false);

  const openExternally = useCallback(async () => {
    setFailed(false);
    try {
      await Linking.openURL(src);
    } catch {
      setFailed(true);
    }
  }, [src]);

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
      <Text style={styles.text}>
        {title
          ? `لمشاهدة «${title}»، سيفتح التسجيل في تطبيق الفيديو على جهازك.`
          : 'سيفتح التسجيل في تطبيق الفيديو على جهازك.'}
      </Text>
      <AppButton
        label="فتح في مشغّل الجهاز"
        icon="play"
        hint="يغادر التطبيق إلى مشغّل الفيديو الافتراضي"
        onPress={() => void openExternally()}
      />
      {failed ? (
        <Banner
          tone="error"
          message="تعذّر فتح مشغّل الجهاز. تحقق من الرابط ثم أعد المحاولة."
          actionLabel="إعادة المحاولة"
          onAction={() => void openExternally()}
        />
      ) : null}
    </View>
  );
});
