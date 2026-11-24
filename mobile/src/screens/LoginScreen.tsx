import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { colors, styles } from '../theme';

export function LoginScreen() {
  const { login } = useAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await login(code.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر الدخول');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={[styles.centered, { padding: 24 }]} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: 'center', marginBottom: 28 }}>
          <View
            style={{
              width: 64,
              height: 64,
              borderRadius: 16,
              backgroundColor: colors.primary,
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 12,
            }}
          >
            <Text style={{ color: '#fff', fontSize: 32, fontWeight: 'bold' }}>أ</Text>
          </View>
          <Text style={styles.title}>منصة ألف</Text>
          <Text style={styles.muted}>دوراتك واختباراتك ولقاءاتك المباشرة</Text>
        </View>

        <View style={{ width: '100%', gap: 14 }}>
          <Text style={styles.text}>رمز الدخول</Text>
          <TextInput
            style={[styles.input, styles.inputLtr]}
            placeholder="ALF-XXXX-XXXX"
            placeholderTextColor={colors.muted}
            autoCapitalize="characters"
            autoCorrect={false}
            keyboardType="ascii-capable"
            maxLength={16}
            value={code}
            onChangeText={setCode}
            onSubmitEditing={() => void submit()}
          />
          <Text style={[styles.muted, { fontSize: 12, textAlign: 'center' }]}>
            أدخل الرمز الذي زوّدتك به المدرسة. لا تحتاج إلى إيميل أو كلمة مرور.
          </Text>

          {error ? (
            <View style={styles.bannerError}>
              <Text style={styles.bannerErrorText}>{error}</Text>
            </View>
          ) : null}

          <TouchableOpacity
            style={[styles.button, busy && { opacity: 0.6 }]}
            disabled={busy || code.trim().length < 8}
            onPress={() => void submit()}
          >
            <Text style={styles.buttonText}>{busy ? 'جارٍ الدخول...' : 'دخول'}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
