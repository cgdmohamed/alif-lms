import { StyleSheet, View } from 'react-native';
import { BottomSheet } from '../ui/BottomSheet';
import { SelectableOption } from '../ui/SelectableOption';
import { AppButton } from '../ui/AppButton';
import { Text } from '../ui/Typography';
import { colors, font, fontSize, lineHeight, primaryTouch, space } from '../../theme';
import { rtlViewProps } from '../../webRtl';

export type LearnerProfileOption = {
  id: string;
  name: string;
  grade?: string | null;
};

/**
 * BottomSheet picker for parents choosing which learner profile to enter
 * as. Composed from the existing BottomSheet + SelectableOption kit.
 */
export function LearnerPickerSheet({
  visible,
  profiles,
  onSelect,
  close,
  busy = false,
}: {
  visible: boolean;
  profiles: LearnerProfileOption[];
  onSelect: (profileId: string) => void;
  close: () => void;
  busy?: boolean;
}) {
  return (
    <BottomSheet visible={visible} title="اختر ملف التعلم" close={close}>
      <View {...rtlViewProps} style={localStyles.list}>
        {profiles.map((profile) => (
          <SelectableOption
            key={profile.id}
            label={profile.name}
            detail={profile.grade ?? 'طالب فردي'}
            icon="profile"
            role="button"
            selected={false}
            disabled={busy}
            onPress={() => onSelect(profile.id)}
          />
        ))}
        {profiles.length === 0 ? (
          <Text style={localStyles.empty}>لا يوجد طلاب في حسابك بعد. أضف طالباً من صفحة «حسابي» في موقع ألف، ثم سجّل الدخول من جديد.</Text>
        ) : null}
      </View>
      <View style={localStyles.footer}>
        <AppButton
          label="إلغاء"
          variant="quiet"
          onPress={close}
          disabled={busy}
          style={localStyles.cancel}
        />
      </View>
    </BottomSheet>
  );
}

const localStyles = StyleSheet.create({
  list: {
    gap: space.sm,
    paddingBottom: space.md,
  },
  empty: {
    fontFamily: font.regular,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    color: colors.muted,
    textAlign: 'center',
    paddingVertical: space.xl,
  },
  footer: {
    paddingTop: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  cancel: {
    minHeight: primaryTouch,
    width: '100%',
  },
});
