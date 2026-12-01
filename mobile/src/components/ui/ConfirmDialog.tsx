import { useEffect, useRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  findNodeHandle,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from './Typography';
import { Icon } from '../Icon';
import { colors, fontSize, radius, space } from '../../theme';
import { useModalEntrance, useReducedMotion } from './motion';
import { AppButton } from './AppButton';

/**
 * The one Arabic confirmation surface for every destructive or irreversible
 * mobile action. The safe action is first, focused, and used by Escape/back.
 */
export function ConfirmDialog({
  visible,
  title,
  message,
  consequence,
  confirmLabel,
  cancelLabel = 'إلغاء',
  destructive = true,
  busy = false,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  message: string;
  consequence?: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const reduced = useReducedMotion();
  const entrance = useModalEntrance(visible);
  const insets = useSafeAreaInsets();
  const safeRef = useRef<ViewInstance>(null);

  useEffect(() => {
    if (!visible || Platform.OS === 'web') return;
    const handle = findNodeHandle(safeRef.current);
    if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
  }, [visible]);

  if (!visible) return null;

  return (
    <Modal
      visible
      transparent
      animationType={reduced ? 'none' : 'fade'}
      onRequestClose={onCancel}
      accessibilityViewIsModal
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={['portrait', 'landscape-left', 'landscape-right']}
    >
      <View style={[localStyles.backdrop, {
        paddingTop: insets.top + space.lg,
        paddingBottom: insets.bottom + space.lg,
        paddingLeft: insets.left + space.lg,
        paddingRight: insets.right + space.lg,
      }]}>
        <Pressable
          accessible={false}
          focusable={false}
          onPress={onCancel}
          style={localStyles.backdropPress}
        />
        <Animated.View
          style={[localStyles.card, entrance]}
          accessibilityRole="alertdialog"
          accessibilityLabel={title}
        >
          <ScrollView contentContainerStyle={localStyles.cardContent} bounces={false}>
            <View style={localStyles.heading}>
              <Icon name={destructive ? 'warning' : 'info'} size={22} color={destructive ? colors.danger : colors.primary} />
              <Text style={localStyles.title}>{title}</Text>
            </View>
            <Text style={localStyles.message}>{message}</Text>
            {consequence ? <Text style={localStyles.consequence}>{consequence}</Text> : null}
            <View style={localStyles.actions}>
              <View ref={safeRef} collapsable={false}>
                <AppButton label={cancelLabel} variant="secondary" onPress={onCancel} disabled={busy} />
              </View>
              <AppButton
                label={confirmLabel}
                variant={destructive ? 'danger' : 'primary'}
                onPress={onConfirm}
                busy={busy}
              />
            </View>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const localStyles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: space.lg,
  },
  backdropPress: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  card: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '100%',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    zIndex: 1,
  },
  cardContent: { padding: space.lg + 2, gap: space.md },
  heading: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  title: { color: colors.text, fontSize: fontSize.section, fontWeight: 'bold', textAlign: 'right', flex: 1 },
  message: { color: colors.text, fontSize: fontSize.body, textAlign: 'right', lineHeight: 22 },
  consequence: { color: colors.muted, fontSize: fontSize.tiny, textAlign: 'right' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, justifyContent: 'space-between', marginTop: space.sm },
});
