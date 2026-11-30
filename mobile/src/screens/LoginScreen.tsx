import { useState } from 'react';
import {
  Image,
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
import { isValidStudentCode, normalizeStudentCode } from '../auth/code';
import { useAuth } from '../auth/AuthProvider';
import {
  colors,
  font,
  fontSize,
  lineHeight,
  primaryTouch,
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
          <View style={localStyles.brand}>
            <Image
              source={require('../../assets/images/alif-logo.png')}
              style={localStyles.logo}
              resizeMode="contain"
              accessible
              accessibilityLabel="شعار ألف"
            />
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
  brand: {
    width: '100%',
    alignItems: 'center',
    marginBottom: space.lg,
  },
  logo: {
    width: 96,
    height: 96,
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
    textAlign: 'center',
  },
  helper: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.muted,
    textAlign: 'center',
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
