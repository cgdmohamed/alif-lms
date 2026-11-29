import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  View,
} from 'react-native';
import { Text, TextInput } from '../components/ui/Typography';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppButton, ErrorBanner } from '../components/ui';
import { SignatureArt } from '../components/art/GeometricShapes';
import { Icon } from '../components/Icon';
import { isValidStudentCode, normalizeStudentCode } from '../auth/code';
import { useAuth } from '../auth/AuthProvider';
import {
  colors,
  elevation,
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
  const [focused, setFocused] = useState(false);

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
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={insets.top}
    >
      <ScrollView
        contentContainerStyle={[
          styles.centered,
          {
            paddingTop: insets.top + space.lg,
            paddingBottom: insets.bottom + space.xl,
          },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={localStyles.hero}>
          <View
            style={localStyles.art}
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            pointerEvents="none"
          >
            <SignatureArt width={220} />
          </View>
          <View style={localStyles.brand}>
            <Icon name="brand" size={36} color="#ffffff" accessibilityLabel="شعار منصة ألف" />
          </View>
          <Text style={localStyles.heading} accessibilityRole="header">منصة ألف</Text>
          <Text style={localStyles.subtitle}>دوراتك واختباراتك ولقاءاتك المباشرة</Text>
        </View>

        <View style={localStyles.formCard}>
          <Text style={localStyles.fieldLabel}>رمز الدخول</Text>
          <View style={[localStyles.field, focused && localStyles.fieldFocused]}>
            <TextInput
              style={localStyles.fieldInput}
              placeholder="ALF-XXXX-XXXX"
              placeholderTextColor={colors.muted}
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="off"
              keyboardType="ascii-capable"
              maxLength={24}
              returnKeyType="go"
              blurOnSubmit
              accessibilityLabel="رمز الدخول"
              accessibilityHint="أدخل الرمز بصيغة ALF-XXXX-XXXX. تقبل الحروف الصغيرة والمسافات."
              accessibilityState={{ disabled: busy }}
              value={code}
              onChangeText={setCode}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onSubmitEditing={() => void submit()}
            />
          </View>

          <Text style={localStyles.helper}>
            الرمز من 13 حرفاً بصيغة ALF-XXXX-XXXX. يمكنك كتابته بحروف صغيرة أو مع مسافات، وسنضبطه تلقائياً. لا تحتاج إلى إيميل أو كلمة مرور.
          </Text>
          <Text style={localStyles.helper}>
            بعد الدخول سنطلب إذن الإشعارات لتنبيهك باللقاءات والتكليفات. يمكنك تغيير القرار لاحقاً من إعدادات الجهاز.
          </Text>

          {error ? <ErrorBanner error={error} fallback="تعذر الدخول. حاول مرة أخرى." onRetry={() => void submit()} /> : null}

          <View accessible accessibilityLiveRegion="polite">
            <AppButton
              label={busy ? 'جارٍ الدخول...' : 'دخول'}
              icon={busy ? undefined : 'send'}
              onPress={() => void submit()}
              disabled={!valid}
              busy={busy}
              hint={!valid ? 'أدخل رمز دخول صالحاً أولاً' : 'تسجيل الدخول إلى حساب الطالب'}
              style={localStyles.submit}
            />
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const localStyles = {
  hero: {
    width: '100%',
    alignItems: 'center' as const,
    marginBottom: space.xl,
    overflow: 'hidden' as const,
  },
  art: {
    position: 'absolute' as const,
    top: -space.md,
    right: -space.xxl,
    opacity: 0.65,
  },
  brand: {
    width: 68,
    height: 68,
    borderRadius: radius.hero,
    backgroundColor: colors.primary,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginBottom: space.md,
    ...elevation.soft,
  },
  heading: {
    fontFamily: font.black,
    fontSize: fontSize.display,
    lineHeight: lineHeight.display,
    fontWeight: 900,
    color: colors.deep,
    textAlign: 'center' as const,
  },
  subtitle: {
    fontFamily: font.regular,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    color: colors.muted,
    textAlign: 'center' as const,
    marginTop: space.xs,
  },
  formCard: {
    width: '100%',
    backgroundColor: colors.surface,
    borderRadius: radius.hero,
    borderWidth: 1,
    borderColor: colors.neutral,
    padding: space.lg,
    gap: space.md,
    ...elevation.soft,
  },
  fieldLabel: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: 500,
    color: colors.deep,
    textAlign: 'right' as const,
  },
  field: {
    minHeight: 64,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.neutral,
    backgroundColor: colors.surface,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    justifyContent: 'center' as const,
  },
  fieldFocused: {
    borderColor: colors.primary,
    backgroundColor: colors.activeSurface,
  },
  fieldInput: {
    fontFamily: font.regular,
    minHeight: 40,
    color: colors.text,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    textAlign: 'left' as const,
    writingDirection: 'ltr' as const,
    paddingVertical: 0,
  },
  helper: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right' as const,
  },
  submit: {
    minHeight: primaryTouch,
    width: '100%',
  },
} as const;
