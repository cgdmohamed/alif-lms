import { useState } from 'react';
import { I18nManager, StatusBar, Text, TouchableOpacity, View } from 'react-native';
import { AuthProvider, useAuth } from './src/auth/AuthProvider';
import { CourseDetailScreen } from './src/screens/CourseDetailScreen';
import { CoursesScreen } from './src/screens/CoursesScreen';
import { LiveRoomScreen } from './src/screens/LiveRoomScreen';
import { LiveScreen } from './src/screens/LiveScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { styles } from './src/theme';
import type { LiveSession, RtcToken } from './src/api/types';

// The whole app is Arabic RTL. A restart is required on first launch.
I18nManager.allowRTL(true);
I18nManager.forceRTL(true);

type Route =
  | { key: 'courses' }
  | { key: 'course'; courseId: string }
  | { key: 'live' }
  | { key: 'room'; session: LiveSession; token: RtcToken }
  | { key: 'profile' };

const TITLES: Record<Route['key'], string> = {
  courses: 'الدورات',
  course: 'تفاصيل الدورة',
  live: 'جلسات اللايف',
  room: 'غرفة الجلسة',
  profile: 'حسابي',
};

function Navigator() {
  const { session, ready } = useAuth();
  const [route, setRoute] = useState<Route>({ key: 'courses' });
  const [previous, setPrevious] = useState<Route>({ key: 'courses' });

  if (!ready) {
    return (
      <View style={[styles.screen, styles.centered]}>
        <Text style={styles.muted}>جارٍ تحميل الجلسة...</Text>
      </View>
    );
  }
  if (!session) return <LoginScreen />;

  const push = (next: Route) => {
    setPrevious(route);
    setRoute(next);
  };
  const back = () => setRoute(previous);
  const isStackRoute = route.key === 'course' || route.key === 'room';

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" />
      <View style={[styles.header, { paddingTop: 34 }]}>
        {isStackRoute ? (
          <TouchableOpacity style={styles.backButton} onPress={back}>
            <Text style={styles.backText}>← رجوع</Text>
          </TouchableOpacity>
        ) : (
          <Text style={styles.tiny}>منصة ألف</Text>
        )}
        <Text style={styles.headerTitle}>{TITLES[route.key]}</Text>
      </View>

      <View style={{ flex: 1 }}>
        {route.key === 'courses' && (
          <CoursesScreen onSelect={(courseId) => push({ key: 'course', courseId })} />
        )}
        {route.key === 'course' && <CourseDetailScreen courseId={route.courseId} />}
        {route.key === 'live' && (
          <LiveScreen onJoin={(liveSession, token) => push({ key: 'room', session: liveSession, token })} />
        )}
        {route.key === 'room' && <LiveRoomScreen session={route.session} token={route.token} />}
        {route.key === 'profile' && <ProfileScreen />}
      </View>

      {!isStackRoute ? (
        <View style={styles.tabBar}>
          {(['courses', 'live', 'profile'] as const).map((key) => (
            <TouchableOpacity
              key={key}
              style={[styles.tab, route.key === key && styles.tabActive]}
              onPress={() => setRoute({ key })}
            >
              <Text style={styles.tabText}>{TITLES[key]}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Navigator />
    </AuthProvider>
  );
}
