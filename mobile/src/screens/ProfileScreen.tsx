import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { styles } from '../theme';

const ROLE_LABELS: Record<string, string> = {
  PLATFORM_OWNER: 'مدير المنصة',
  PLATFORM_INSTRUCTOR: 'مدرس المنصة',
  SCHOOL_ADMIN: 'أدمن المدرسة',
  SCHOOL_TEACHER: 'معلم',
  STUDENT: 'طالب',
  NONE: 'مستخدم',
};

export function ProfileScreen() {
  const { me, session, logout } = useAuth();

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <Text style={styles.title}>حسابي</Text>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>{me?.name ?? session?.user.name}</Text>
        <Text style={styles.muted} selectable>
          {me?.email ?? session?.user.email}
        </Text>
        <Text style={styles.text}>
          الدور: {ROLE_LABELS[me?.globalRole ?? ''] ?? me?.globalRole ?? '—'}
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>المدارس</Text>
        {me?.memberships.length ? (
          me.memberships.map((membership) => (
            <View key={membership.schoolId} style={{ marginBottom: 8 }}>
              <Text style={styles.text}>
                {membership.school.name} — {ROLE_LABELS[membership.role] ?? membership.role}
              </Text>
              <Text style={styles.tiny}>نمط اللايف: {membership.school.liveDeliveryMode}</Text>
              {membership.role === 'STUDENT' && membership.studentCode ? (
                <Text style={styles.tiny} selectable>
                  رمز الدخول: {membership.studentCode}
                </Text>
              ) : null}
            </View>
          ))
        ) : (
          <Text style={styles.muted}>لا توجد عضويات نشطة.</Text>
        )}
      </View>

      <TouchableOpacity style={styles.button} onPress={() => void logout()}>
        <Text style={styles.buttonText}>تسجيل الخروج</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}
