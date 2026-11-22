import RenderHtml from '@native-html/render';
import { useWindowDimensions } from 'react-native';
import { colors } from '../theme';

/**
 * Renders sanitized rich-text lesson HTML as native views with Arabic RTL
 * typography. The server guarantees only the supported tag set reaches here.
 */
export function LessonContent({ html }: { html?: string | null }) {
  const { width } = useWindowDimensions();

  if (!html?.trim()) return null;

  return (
    <RenderHtml
      contentWidth={Math.max(width - 60, 120)}
      source={{ html }}
      baseStyle={{
        direction: 'rtl',
        textAlign: 'right',
        color: colors.text,
        fontSize: 15,
        lineHeight: 26,
      }}
      tagsStyles={{
        h2: { fontSize: 20, fontWeight: 'bold', color: colors.text },
        h3: { fontSize: 17, fontWeight: 'bold', color: colors.text },
        p: { marginBottom: 8 },
        ul: { marginBottom: 8 },
        ol: { marginBottom: 8 },
        li: { marginBottom: 2 },
        blockquote: {
          borderLeftColor: colors.accent,
          borderLeftWidth: 3,
          paddingLeft: 10,
          color: colors.muted,
        },
        a: { color: colors.accent, textDecorationLine: 'underline' },
        code: { backgroundColor: colors.primaryLight, color: colors.primary },
        pre: { backgroundColor: colors.primaryLight, padding: 8, borderRadius: 6 },
      }}
    />
  );
}
