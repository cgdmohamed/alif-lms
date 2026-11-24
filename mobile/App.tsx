import { useEffect, useState } from 'react';
import { I18nManager, StatusBar, Text, TouchableOpacity, View } from 'react-native';
import { api } from './src/api/client';
import type { Me, Session } from './src/api/types';
import { AuthProvider, useAuth } from './src/auth/AuthProvider';
import { TabBar, MOBILE_TAB_TITLES, type MobileTabKey } from './src/components/TabBar';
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
  ...MOBILE_TAB_TITLES,
  course: 'تفاصيل الدورة',
  room: 'غرفة اللقاء',
};

function isStackRoute(route: Route): boolean {
  return route.key === 'course' || route.key === 'room';
}

/** Student login is code-only; staff links are kept ready for a staff session. */
function isStudentSession(me: Me | null, session: Session | null): boolean {
  return (
    session?.user.schoolRole === 'STUDENT' ||
    Boolean(me?.memberships.some((membership) => membership.role === 'STUDENT'))
  );
}

function visibleMobileTabs(me: Me | null, session: Session | null): MobileTabKey[] {
  if (isStudentSession(me, session)) {
    return ['courses', 'quizzes', 'assignments', 'schedule', 'live', 'profile'];
  }
  return ['courses', 'schedule', 'live', 'profile'];
}

function Navigator() {
  const { session, me, ready } = useAuth();
  const [route, setRoute] = useState<Route>({ key: 'courses' });
  const [previous, setPrevious] = useState<Route>({ key: 'courses' });

  useEffect(() => {
    if (!ready || !session || isStackRoute(route)) return;
    const tabs = visibleMobileTabs(me, session);
    if (!tabs.includes(route.key as MobileTabKey)) setRoute({ key: tabs[0] });
  }, [ready, session, me, route.key]);

  if (!ready) {
    return (
      <View style={[styles.screen, styles.centered]}>
        <Text style={styles.muted}>جارٍ تحميل اللقاء...</Text>
      </View>
    );
  }
  if (!session) return <LoginScreen />;

  const tabs = visibleMobileTabs(me, session);
  const student = isStudentSession(me, session);
  const activeTab: MobileTabKey = tabs.includes(route.key as MobileTabKey)
    ? (route.key as MobileTabKey)
    : tabs[0];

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
  const stacked = isStackRoute(route);

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" />
      <View style={[styles.header, { paddingTop: 34 }]}>
        {stacked ? (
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
          <CoursesScreen
            onSelect={(courseId) => push({ key: 'course', courseId })}
            onQuickNavigate={student ? (key) => setRoute({ key }) : undefined}
          />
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

      {!stacked ? (
        <TabBar tabs={tabs} active={activeTab} onChange={(key) => setRoute({ key })} />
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
