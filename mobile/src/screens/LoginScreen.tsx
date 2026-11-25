import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppButton, ErrorBanner } from '../components/ui';
import { Icon } from '../components/Icon';
import { isValidStudentCode, normalizeStudentCode } from '../auth/code';
import { useAuth } from '../auth/AuthProvider';
import { colors, radius, space, styles } from '../theme';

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
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={insets.top}
    >
      <ScrollView
        contentContainerStyle={[
          styles.centered,
          { paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.xl },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ alignItems: 'center', marginBottom: space.xl }}>
          <View style={localStyles.brand}>
            <Icon name="brand" size={36} color="#ffffff" accessibilityLabel="شعار منصة ألف" />
          </View>
          <Text style={styles.title} accessibilityRole="header">منصة ألف</Text>
          <Text style={styles.muted}>دوراتك واختباراتك ولقاءاتك المباشرة</Text>
        </View>

        <View style={{ width: '100%', gap: space.md + 2 }}>
          <Text style={styles.text}>رمز الدخول</Text>
          <TextInput
            style={[styles.input, styles.inputLtr, { minHeight: 48 }]}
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
            onSubmitEditing={() => void submit()}
          />
          <Text style={[styles.muted, { fontSize: 12, textAlign: 'center' }]}>
            الرمز من 13 حرفاً بصيغة ALF-XXXX-XXXX. يمكنك كتابته بحروف صغيرة أو مع مسافات، وسنضبطه تلقائياً. لا تحتاج إلى إيميل أو كلمة مرور.
          </Text>
          <Text style={[styles.muted, { fontSize: 12, textAlign: 'center' }]}>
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
            />
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const localStyles = {
  brand: {
    width: 64,
    height: 64,
    borderRadius: radius.lg,
    backgroundColor: colors.primary,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginBottom: space.md,
  },
};
