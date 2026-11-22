import * as Clipboard from 'expo-clipboard';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { formatDate } from '../api/client';
import type { LiveSession, RtcToken } from '../api/types';
import { styles } from '../theme';

export function LiveRoomScreen({
  session,
  token,
}: {
  session: LiveSession;
  token: RtcToken;
}) {
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <Text style={styles.title}>الانضمام إلى الجلسة</Text>
      <Text style={styles.text}>{session.course?.title ?? 'جلسة لايف'}</Text>

      {!token.credentialsConfigured ? (
        <View style={styles.bannerWarning}>
          <Text style={styles.bannerWarningText}>
            بيانات Agora على السيرفر ما زالت قيماً تجريبية. حدّث المتغيرات في `server/.env` قبل البث الفعلي.
          </Text>
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>بيانات الاتصال</Text>
        <Text style={styles.text}>الدور: {token.role === 'publisher' ? 'محاضر' : 'مشاهد'}</Text>
        <Text style={styles.text}>المعرّف الرقمي: {token.uid}</Text>
        <Text style={styles.tiny} selectable>
          القناة: {token.channel}
        </Text>
        <Text style={styles.tiny} selectable>
          App ID: {token.appId}
        </Text>
        <Text style={styles.tiny}>ينتهي التوكن: {formatDate(token.expiresAt)}</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>توكنRTC</Text>
        <Text style={[styles.tiny, { writingDirection: 'ltr' }]} selectable>
          {token.token}
        </Text>
        <TouchableOpacity
          style={styles.button}
          onPress={() => void Clipboard.setStringAsync(token.token)}
        >
          <Text style={styles.buttonText}>نسخ التوكن</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.bannerWarning}>
        <Text style={styles.bannerWarningText}>
          الاتصال الصوتي/المرئي يحتاج وحدة Agora الأصلية داخل Expo dev build (EAS). بيانات الاعتماد لا تُحفظ في التطبيق.
        </Text>
      </View>
    </ScrollView>
  );
}
