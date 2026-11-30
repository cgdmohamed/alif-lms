import { StyleSheet, View } from 'react-native';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { colors, font, fontSize, lineHeight, minTouch, radius, space } from '../../theme';
import { Text } from './Typography';

/** One compact section label shared by the course and lesson learning screens. */
export function SectionHeading({ icon, title }: { icon: IconName; title: string }) {
  return (
    <View style={localStyles.row}>
      <View style={localStyles.iconWrap}>
        <Icon name={icon} size={18} color={colors.primary} />
      </View>
      <Text style={localStyles.title} accessibilityRole="header">
        {title}
      </Text>
    </View>
  );
}

const localStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  iconWrap: {
    width: minTouch - 12,
    height: minTouch - 12,
    borderRadius: radius.sm,
    backgroundColor: colors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    fontFamily: font.bold,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
});
