import { useEffect, useRef, type ReactNode } from 'react';
import {
  AccessibilityInfo, Animated, Easing, findNodeHandle, KeyboardAvoidingView,
  Modal, Platform, Pressable, ScrollView, StyleSheet, View, type TextInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fontSize, motion, space } from '../../theme';
import { rtlViewProps } from '../../webRtl';
import { IconButton } from './IconButton';
import { useReducedMotion } from './motion';
import { Text } from './Typography';

export function BottomSheet({
  visible,
  title,
  close,
  children,
  centerTitle = false,
  ghostClose = false,
  backdropColor,
}: {
  visible: boolean;
  title: string;
  close: () => void;
  children: ReactNode;
  centerTitle?: boolean;
  ghostClose?: boolean;
  backdropColor?: string;
}) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const entry = useRef(new Animated.Value(1)).current;
  const heading = useRef<TextInstance>(null);

  useEffect(() => {
    if (!visible || reduced) { entry.setValue(1); return; }
    entry.setValue(0);
    const animation = Animated.timing(entry, {
      toValue: 1, duration: motion.moderate, easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    });
    animation.start();
    return () => animation.stop();
  }, [entry, reduced, visible]);

  const headingFocusProps = Platform.OS === 'web' ? { tabIndex: -1 as const } : {};

  return <Modal visible={visible} transparent onRequestClose={close} statusBarTranslucent
    onShow={() => {
      if (Platform.OS === 'web') {
        (heading.current as unknown as { focus?: () => void })?.focus?.();
      } else {
        const node = findNodeHandle(heading.current);
        if (node) AccessibilityInfo.sendAccessibilityEvent(heading.current!, 'focus');
      }
    }}
  >
    <KeyboardAvoidingView style={[styles.overlay, backdropColor && { backgroundColor: backdropColor }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Pressable style={StyleSheet.absoluteFill} accessible={false} focusable={false} onPress={close} />
      <Animated.View {...rtlViewProps} accessibilityViewIsModal aria-modal accessibilityRole="dialog"
        accessibilityLabel={title} style={[styles.sheet, { paddingBottom: insets.bottom + space.lg,
          opacity: entry, transform: [{ translateY: entry.interpolate({ inputRange: [0, 1], outputRange: [32, 0] }) }],
        }]}>
        <View style={styles.handle} accessible={false} />
        <View style={[styles.header, centerTitle && styles.headerCentered]}>
          <View style={[styles.titleSlot, centerTitle && styles.titleSlotCentered]}
            pointerEvents={centerTitle ? 'none' : undefined}>
            <Text ref={heading} accessibilityRole="header" {...headingFocusProps}
              style={[styles.title, centerTitle && styles.titleCentered]}>{title}</Text>
          </View>
          <IconButton icon="close" label="إغلاق" onPress={close} tone="muted"
            style={[
              ghostClose && styles.ghostClose,
              centerTitle && styles.closeCenteredSheet,
            ]} />
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" style={styles.body} contentContainerStyle={styles.content}>
          {children}
        </ScrollView>
      </Animated.View>
    </KeyboardAvoidingView>
  </Modal>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(5,4,94,0.35)' },
  sheet: { width: '100%', maxWidth: 680, maxHeight: '88%', alignSelf: 'center', backgroundColor: colors.surface,
    borderTopStartRadius: 28, borderTopEndRadius: 28, paddingHorizontal: space.lg },
  handle: { alignSelf: 'center', width: 44, height: 4, borderRadius: 2, backgroundColor: colors.border, marginTop: space.sm },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginVertical: space.sm },
  headerCentered: { position: 'relative' },
  titleSlot: { flex: 1 },
  titleSlotCentered: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  title: { color: colors.deep, fontSize: fontSize.card, fontWeight: '700', textAlign: 'right' },
  titleCentered: { textAlign: 'center' },
  ghostClose: { borderColor: 'transparent', backgroundColor: 'transparent' },
  closeCenteredSheet: { marginStart: 'auto' },
  body: { flexGrow: 0, flexShrink: 1 },
  content: { gap: space.sm },
});
