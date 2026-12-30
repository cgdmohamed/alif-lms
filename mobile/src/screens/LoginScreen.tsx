import { useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '../components/ui/Typography';
import { AppButton, ErrorBanner } from '../components/ui';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { AccessCodeInput } from '../components/auth/AccessCodeInput';
import { LearnerPickerSheet, type LearnerProfileOption } from '../components/auth/LearnerPickerSheet';
import { AmbientBackground } from '../components/AmbientBackground';
import { isValidStudentCode, normalizeStudentCode } from '../auth/code';
import { useAuth } from '../auth/AuthProvider';
import { saveSession, api, apiWithToken } from '../api/client';
import type { Session } from '../api/types';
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
import { useResponsive } from '../hooks/useResponsive';
import { rtlViewProps } from '../webRtl';

/** Build-time feature flag; absent/false hides the individual mode. */
const INDIVIDUAL_AUTH_ENABLED = process.env.EXPO_PUBLIC_INDIVIDUAL_AUTH === 'true';

type AuthMode = 'school' | 'individual';

type IndividualLoginResult = {
  session: Session;
  profiles: LearnerProfileOption[];
};

export function LoginScreen() {
  const r = useResponsive();
  const { login } = useAuth();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<AuthMode>('school');
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [pendingCustomerSession, setPendingCustomerSession] = useState<Session | null>(null);
  const [pendingProfiles, setPendingProfiles] = useState<LearnerProfileOption[]>([]);

  const valid = mode === 'school' ? isValidStudentCode(code) : email.trim().length > 3 && password.length > 0;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === 'school') {
        // Lowercase letters and spaces are accepted and normalized before login.
        await login(normalizeStudentCode(code));
      } else {
        await submitIndividual();
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  /** The reset link opens on the website; the reply never says whether the account exists. */
  const requestPasswordReset = async () => {
    if (busy) return;
    setError(null);
    setResetNotice(null);
    if (email.trim().length <= 3) {
      setResetNotice('اكتب بريدك الإلكتروني أولاً.');
      return;
    }
    setBusy(true);
    try {
      await api('/storefront/auth/forgot-password', {
        method: 'POST',
        body: { email: email.trim().toLowerCase() },
        auth: false,
      });
      setResetNotice('إذا كان البريد مسجّلاً فستصلك رسالة لتعيين كلمة المرور.');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  /** Individual flow: login → auto-select or picker → learner session. */
  const submitIndividual = async () => {
    const result = await api<IndividualLoginResult>('/auth/individual/login', {
      method: 'POST',
      body: { email: email.trim().toLowerCase(), password },
      auth: false,
    });
    if (result.profiles.length === 1) {
      // Auto-select: the customer token is used inline, never published.
      // Publishing it would trigger /auth/me (401), the school refresh
      // path, and isStudentSession on a session without `user`.
      const learnerSession = await apiWithToken<Session>(
        '/auth/individual/select-profile',
        result.session.accessToken,
        { method: 'POST', body: { learnerProfileId: result.profiles[0].id } },
      );
      await saveSession(learnerSession);
    } else {
      // Store the customer session for the picker's use after selection.
      setPendingCustomerSession(result.session);
      setPendingProfiles(result.profiles);
      setPickerVisible(true);
    }
  };

  /** Called by the LearnerPickerSheet when the parent picks a profile. */
  const handleProfileSelect = async (profileId: string) => {
    if (!pendingCustomerSession) return;
    setBusy(true);
    setPickerVisible(false);
    try {
      // The customer token is used inline via apiWithToken — never saveSession'd,
      // because publishing it would trigger the school /auth/me + refresh path
      // on a session the server would reject.
      const learnerSession = await apiWithToken<Session>(
        '/auth/individual/select-profile',
        pendingCustomerSession.accessToken,
        { method: 'POST', body: { learnerProfileId: profileId } },
      );
      await saveSession(learnerSession);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
      setPendingCustomerSession(null);
      setPendingProfiles([]);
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
            {INDIVIDUAL_AUTH_ENABLED ? (
              <SegmentedControl<AuthMode>
                options={[
                  { value: 'school', label: 'طالب مدرسة' },
                  { value: 'individual', label: 'طالب مستقل' },
                ]}
                value={mode}
                onChange={(next) => {
                  setMode(next);
                  setError(null);
                  setResetNotice(null);
                }}
                accessibilityLabel="طريقة تسجيل الدخول"
                style={localStyles.modeSwitch}
              />
            ) : null}

            {mode === 'school' ? (
              <>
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
                  الرمز مكوّن من ALF ثم {(8).toLocaleString()} أحرف. يمكنك لصقه أو كتابته بحروف صغيرة أو بمسافات.
                </Text>
              </>
            ) : (
              <>
                <Text style={localStyles.label} accessibilityRole="header">حساب «ألف للأفراد»</Text>
                <View style={localStyles.inputGroup}>
                  <Text style={localStyles.inputLabel}>البريد الإلكتروني</Text>
                  <TextInput
                    style={[localStyles.input, Boolean(error) && localStyles.inputError]}
                    value={email}
                    onChangeText={(next) => {
                      setEmail(next);
                      setError(null);
                      setResetNotice(null);
                    }}
                    autoCapitalize="none"
                    autoComplete="email"
                    keyboardType="email-address"
                    placeholder="you@example.com"
                    placeholderTextColor={colors.muted}
                    editable={!busy}
                    accessibilityLabel="البريد الإلكتروني"
                  />
                </View>
                <View style={localStyles.inputGroup}>
                  <Text style={localStyles.inputLabel}>كلمة المرور</Text>
                  <TextInput
                    style={[localStyles.input, Boolean(error) && localStyles.inputError]}
                    value={password}
                    onChangeText={(next) => {
                      setPassword(next);
                      setError(null);
                    }}
                    secureTextEntry
                    placeholder="••••••••"
                    placeholderTextColor={colors.muted}
                    editable={!busy}
                    accessibilityLabel="كلمة المرور"
                  />
                </View>
                <Text style={localStyles.helper}>
                  سجّل الدخول بحسابك الذي اشتريت به، ثم اختر ملف التعلم.
                </Text>
                <AppButton
                  label="نسيت كلمة المرور؟"
                  variant="quiet"
                  onPress={() => void requestPasswordReset()}
                  disabled={busy}
                />
                {resetNotice ? (
                  <Text style={localStyles.helper} accessibilityLiveRegion="polite">{resetNotice}</Text>
                ) : null}
              </>
            )}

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
                hint={!valid ? (mode === 'school' ? 'أكمل رمز الدخول أولاً' : 'أدخل البريد وكلمة المرور') : 'تسجيل الدخول'}
                style={localStyles.submit}
              />
            </View>

            <Text style={localStyles.footnote}>
              سنطلب إذن الإشعارات بعد الدخول لتنبيهك باللقاءات والتكليفات.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <LearnerPickerSheet
        visible={pickerVisible}
        profiles={pendingProfiles}
        onSelect={(profileId) => void handleProfileSelect(profileId)}
        close={() => {
          setPickerVisible(false);
          setPendingCustomerSession(null);
          setPendingProfiles([]);
        }}
        busy={busy}
      />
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
  modeSwitch: {
    marginBottom: space.sm,
  },
  label: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: '500',
    color: colors.deep,
    textAlign: 'center',
  },
  inputGroup: {
    gap: space.xs,
  },
  inputLabel: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
  },
  input: {
    fontFamily: font.regular,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    color: colors.deep,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    minHeight: primaryTouch,
  },
  inputError: {
    borderColor: colors.danger,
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
