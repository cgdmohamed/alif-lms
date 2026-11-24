import { useState } from 'react';
import { I18nManager, StatusBar, Text, TouchableOpacity, View } from 'react-native';
import { api } from './src/api/client';
import { AuthProvider, useAuth } from './src/auth/AuthProvider';
import { AssignmentsScreen } from './src/screens/AssignmentsScreen';
import { CourseDetailScreen } from './src/screens/CourseDetailScreen';
import { CoursesScreen } from './src/screens/CoursesScreen';
import { QuizzesScreen } from './src/screens/QuizzesScreen';
import { LiveRoomScreen } from './src/screens/LiveRoomScreen';
import { LiveScreen } from './src/screens/LiveScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { ScheduleScreen } from './src/screens/ScheduleScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { styles } from './src/theme';
import type { LiveSession, RtcToken } from './src/api/types';

// The whole app is Arabic RTL. A restart is required on first launch.
I18nManager.allowRTL(true);
I18nManager.forceRTL(true);

type Route =
  | { key: 'courses' }
  | { key: 'quizzes' }
  | { key: 'assignments' }
  | { key: 'course'; courseId: string; lessonId?: string }
  | { key: 'live' }
  | { key: 'schedule' }
  | { key: 'room'; session: LiveSession; token: RtcToken }
  | { key: 'profile' };

const TITLES: Record<Route['key'], string> = {
  courses: 'الدورات',
  quizzes: 'الاختبارات',
  assignments: 'التكليفات',
  course: 'تفاصيل الدورة',
  live: 'اللقاءات',
  schedule: 'جدول اللقاءات',
  room: 'غرفة اللقاء',
  profile: 'حسابي',
};

const TAB_TITLES = {
  courses: 'الدورات',
  quizzes: 'اختبارات',
  assignments: 'تكليفات',
  schedule: 'الجدول',
  live: 'اللقاءات',
  profile: 'حسابي',
} as const;

function Navigator() {
  const { session, ready } = useAuth();
  const [route, setRoute] = useState<Route>({ key: 'courses' });
  const [previous, setPrevious] = useState<Route>({ key: 'courses' });

  if (!ready) {
    return (
      <View style={[styles.screen, styles.centered]}>
        <Text style={styles.muted}>جارٍ تحميل اللقاء...</Text>
      </View>
    );
  }
  if (!session) return <LoginScreen />;

  const push = (next: Route) => {
    setPrevious(route);
    setRoute(next);
  };
  const back = () => setRoute(previous);
  const leaveRoom = () => {
    if (route.key === 'room') {
      // Token issuance joined/heartbeatted attendance; leaving stamps leftAt.
      // Best-effort: navigation must never wait on the network, and staff calls
      // are harmless no-ops on the server.
      void api(`/live/sessions/${route.session.id}/attendance/leave`, { method: 'POST' }).catch(
        () => undefined,
      );
    }
    back();
  };
  const isStackRoute = route.key === 'course' || route.key === 'room';

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" />
      <View style={[styles.header, { paddingTop: 34 }]}>
        {isStackRoute ? (
          <TouchableOpacity
            style={styles.backButton}
            onPress={route.key === 'room' ? leaveRoom : back}
          >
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
        {route.key === 'quizzes' && (
          <QuizzesScreen
            onOpenQuiz={(courseId, lessonId) => push({ key: 'course', courseId, lessonId })}
          />
        )}
        {route.key === 'assignments' && (
          <AssignmentsScreen
            onOpenAssignment={(courseId, lessonId) => push({ key: 'course', courseId, lessonId })}
          />
        )}
        {route.key === 'course' && (
          <CourseDetailScreen
            courseId={route.courseId}
            initialLessonId={route.lessonId}
            onJoinLive={(liveSession, token) => push({ key: 'room', session: liveSession, token })}
          />
        )}
        {route.key === 'live' && (
          <LiveScreen onJoin={(liveSession, token) => push({ key: 'room', session: liveSession, token })} />
        )}
        {route.key === 'schedule' && (
          <ScheduleScreen
            onJoin={(liveSession, token) => push({ key: 'room', session: liveSession, token })}
          />
        )}
        {route.key === 'room' && (
          <LiveRoomScreen session={route.session} token={route.token} onLeave={leaveRoom} />
        )}
        {route.key === 'profile' && <ProfileScreen />}
      </View>

      {!isStackRoute ? (
        <View style={styles.tabBar}>
          {(['courses', 'quizzes', 'assignments', 'schedule', 'live', 'profile'] as const).map((key) => (
            <TouchableOpacity
              key={key}
              style={[styles.tab, route.key === key && styles.tabActive]}
              onPress={() => setRoute({ key })}
            >
              <Text style={styles.tabText}>{TAB_TITLES[key]}</Text>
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
