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
import { useResponsive } from '../hooks/useResponsive';
import { rtlViewProps } from '../webRtl';

export function LoginScreen() {
  const r = useResponsive();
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
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={insets.top}
      >
        <ScrollView
          {...rtlViewProps}
          contentContainerStyle={[
            localStyles.content,
            !r.compact && localStyles.tabletContent,
            r.split && localStyles.splitContent,
            {
              paddingTop: insets.top,
              paddingBottom: insets.bottom + space.xl,
              paddingLeft: insets.left + (r.compact ? space.lg : space.xxl),
              paddingRight: insets.right + (r.compact ? space.lg : space.xxl),
            },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[localStyles.brand, r.split && localStyles.splitBrand]}>
            <Image
              source={require('../../assets/images/alif-logo.png')}
              style={[localStyles.logo, !r.compact && localStyles.tabletLogo]}
              resizeMode="contain"
              accessible
              accessibilityLabel="شعار الف المستقبل"
            />
          </View>

          <View style={[localStyles.form, !r.compact && localStyles.tabletForm, r.split && localStyles.splitForm]}>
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
  },
  tabletContent: { alignItems: 'center' },
  splitContent: { flexDirection: 'row', gap: space.xxl },
  splitBrand: { width: 220, marginBottom: 0 },
  tabletLogo: { width: 144, height: 144 },
  tabletForm: { maxWidth: 440 },
  splitForm: { flex: 1, minWidth: 0 },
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
