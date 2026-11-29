import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '../components/ui/Typography';
import { AppButton, ErrorBanner } from '../components/ui';
import { AccessCodeInput } from '../components/auth/AccessCodeInput';
import { AmbientBackground } from '../components/AmbientBackground';
import { Arch, Sphere } from '../components/art/GeometricShapes';
import { Icon } from '../components/Icon';
import { isValidStudentCode, normalizeStudentCode } from '../auth/code';
import { useAuth } from '../auth/AuthProvider';
import {
  colors,
  font,
  fontSize,
  lineHeight,
  primaryTouch,
  radius,
  space,
  styles,
} from '../theme';

export function LoginScreen() {
  const { login } = useAuth();
  const insets = useSafeAreaInsets();
  const [code, setCode] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const valid = isValidStudentCode(code);

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      // Lowercase letters and spaces are accepted and normalized before login.
      await login(normalizeStudentCode(code));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.screen}>
      <AmbientBackground />
      <KeyboardAvoidingView
        style={styles.screen}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={insets.top}
      >
        <ScrollView
          contentContainerStyle={[
            localStyles.content,
            {
              paddingTop: insets.top,
              paddingBottom: insets.bottom + space.xl,
            },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={localStyles.hero}>
            <View style={localStyles.heroArt} pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants">
              <Arch size={132} opacity={0.5} />
              <Sphere size={52} opacity={0.85} style={localStyles.sphere} />
            </View>
            <View style={localStyles.brand} accessible={false} importantForAccessibility="no-hide-descendants">
              <Icon name="brand" size={26} color="#ffffff" />
            </View>
            <Text style={localStyles.heroTitle} accessibilityRole="header">منصة ألف</Text>
            <Text style={localStyles.heroLine}>ادخل إلى مساحة تعلمك</Text>
          </View>

          <View style={localStyles.form}>
            <Text style={localStyles.label} accessibilityRole="header">رمز الدخول</Text>
            <AccessCodeInput
              value={code}
              onChange={(next) => {
                setCode(next);
                setError(null);
              }}
              onSubmit={() => void submit()}
              disabled={busy}
              invalid={Boolean(error)}
            />
            <Text style={localStyles.helper}>
              الرمز مكوّن من ALF ثم ٨ أحرف. يمكنك لصقه أو كتابته بحروف صغيرة أو بمسافات.
            </Text>

            {error ? (
              <ErrorBanner error={error} fallback="تعذر الدخول. حاول مرة أخرى." onRetry={() => void submit()} />
            ) : null}

            <View accessible accessibilityLiveRegion="polite">
              <AppButton
                label={busy ? 'جارٍ الدخول...' : 'دخول'}
                icon={busy ? undefined : 'send'}
                onPress={() => void submit()}
                disabled={!valid}
                busy={busy}
                hint={!valid ? 'أكمل رمز الدخول أولاً' : 'تسجيل الدخول إلى حساب الطالب'}
                style={localStyles.submit}
              />
            </View>

            <Text style={localStyles.footnote}>
              سنطلب إذن الإشعارات بعد الدخول لتنبيهك باللقاءات والتكليفات.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const localStyles = StyleSheet.create({
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: space.lg,
  },
  hero: {
    width: '100%',
    minHeight: 212,
    borderRadius: radius.sheet,
    backgroundColor: colors.deep,
    overflow: 'hidden',
    paddingHorizontal: space.xl,
    paddingTop: space.xl,
    paddingBottom: space.xl,
    marginBottom: space.xl,
    justifyContent: 'flex-end',
    gap: space.xs,
  },
  heroArt: {
    position: 'absolute',
    top: -space.md,
    left: -space.lg,
    alignItems: 'center',
  },
  sphere: {
    position: 'absolute',
    top: 4,
    right: -space.xl,
  },
  brand: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.sm,
  },
  heroTitle: {
    fontFamily: font.black,
    fontSize: fontSize.section,
    lineHeight: lineHeight.section,
    fontWeight: '900',
    color: '#ffffff',
    textAlign: 'right',
  },
  heroLine: {
    fontFamily: font.regular,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    color: colors.neutral,
    textAlign: 'right',
  },
  form: {
    width: '100%',
    gap: space.md,
  },
  label: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: '500',
    color: colors.deep,
    textAlign: 'right',
  },
  helper: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.muted,
    textAlign: 'right',
  },
  footnote: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'center',
  },
  submit: {
    minHeight: primaryTouch,
    width: '100%',
  },
});
