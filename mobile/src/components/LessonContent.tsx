import RenderHtml from '@native-html/render';
import { useState } from 'react';
import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { colors, font, radius, space } from '../theme';

/**
 * Renders sanitized rich-text lesson HTML as native views with Arabic RTL
 * typography. The server guarantees only the supported tag set reaches here.
 */
export function LessonContent({
  html,
  style,
}: {
  html?: string | null;
  style?: StyleProp<ViewStyle>;
}) {
  const [width, setWidth] = useState(0);

  if (!html?.trim()) return null;

  return (
    <View style={[localStyles.surface, style]}>
      <View onLayout={event => setWidth(event.nativeEvent.layout.width)}>
      {width > 0 ? <RenderHtml
        contentWidth={width}
        systemFonts={[font.light, font.regular, font.medium, font.bold, font.black]}
        source={{ html }}
        baseStyle={{
          writingDirection: 'rtl',
          textAlign: 'right',
          color: colors.text,
          fontFamily: font.regular,
          fontSize: 15,
          lineHeight: 26,
        }}
        tagsStyles={{
          h2: { fontFamily: font.bold, fontSize: 20, fontWeight: 'bold', color: colors.text },
          h3: { fontFamily: font.bold, fontSize: 17, fontWeight: 'bold', color: colors.text },
          strong: { fontFamily: font.bold, fontWeight: 'bold' },
          b: { fontFamily: font.bold, fontWeight: 'bold' },
          em: { fontFamily: font.regular },
          i: { fontFamily: font.regular },
          p: { fontFamily: font.regular, marginBottom: 8 },
          ul: { marginBottom: 8 },
          ol: { marginBottom: 8 },
          li: { fontFamily: font.regular, marginBottom: 2 },
          blockquote: {
            fontFamily: font.regular,
            borderLeftColor: colors.accent,
            borderLeftWidth: 3,
            paddingLeft: 10,
            color: colors.muted,
          },
          a: { fontFamily: font.regular, color: colors.accent, textDecorationLine: 'underline' },
          code: { fontFamily: font.regular, backgroundColor: colors.primaryLight, color: colors.primary },
          pre: { fontFamily: font.regular, backgroundColor: colors.primaryLight, padding: 8, borderRadius: 6 },
        }}
      /> : null}
      </View>
    </View>
  );
}

const localStyles = StyleSheet.create({
  surface: {
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    padding: space.md,
  },
});
