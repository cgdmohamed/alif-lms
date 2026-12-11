import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  findNodeHandle,
  I18nManager,
  KeyboardAvoidingView,
  Linking,
  Platform,
  StatusBar,
  StyleSheet,
  View,
  type TextInstance,
} from 'react-native';
import { Text } from './src/components/ui/Typography';
import { NavigationBar } from 'expo-navigation-bar';
import {
  initialWindowMetrics,
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import {
  api,
  getUnreadCount,
  markNotificationRead,
} from './src/api/client';
import type {
  LiveSession,
  Me,
  RealtimeEvent,
  RtcToken,
  Session,
} from './src/api/types';
import { AuthProvider, useAuth } from './src/auth/AuthProvider';
import { isLearnerSession } from './src/auth/roles';
import { AmbientBackground } from './src/components/AmbientBackground';
import { ErrorBoundary, ScreenHeader } from './src/components/ui';
import { useScreenEntry, type ScreenEntryMode } from './src/components/ui/motion';
import { TabBar, tabBarHeight, MOBILE_TAB_TITLES, type MobileTabKey } from './src/components/TabBar';
import { forwardLiveActivityEvent } from './src/live/liveActivityEvents';
import {
  asRecord,
  notificationIdFromData,
  resolveAppLink,
  resolveNotificationTarget,
  type NotificationTarget,
} from './src/notifications/routes';
import { useExpoPush } from './src/notifications/useExpoPush';
import { useNotificationSocket } from './src/notifications/useNotificationSocket';
import { useNotificationTaps } from './src/notifications/useNotificationTaps';
import { AssignmentsScreen } from './src/screens/AssignmentsScreen';
import { CourseDetailScreen } from './src/screens/CourseDetailScreen';
import { CoursesScreen } from './src/screens/CoursesScreen';
import { DesignLab } from './src/screens/DesignLab';
import { LessonScreen } from './src/screens/LessonScreen';
import { NotificationsScreen } from './src/screens/NotificationsScreen';
import { QuizzesScreen } from './src/screens/QuizzesScreen';
import { LiveRoomScreen } from './src/screens/LiveRoomScreen';
import { LiveScreen } from './src/screens/LiveScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { ScheduleScreen } from './src/screens/ScheduleScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { colors, layout, space, styles } from './src/theme';
import { loadAlifFonts } from './src/theme/fonts';
import { centeredContent, useResponsive } from './src/hooks/useResponsive';
import { rtlViewProps } from './src/webRtl';

// The whole app is Arabic RTL. A restart is required on first launch.
I18nManager.allowRTL(true);
I18nManager.forceRTL(true);

type Route =
  | { key: 'courses' }
  | { key: 'quizzes' }
  | { key: 'assignments' }
  | { key: 'course'; courseId: string }
  | { key: 'lesson'; courseId: string; lessonId: string }
  | { key: 'live' }
  | { key: 'designLab' }
  | { key: 'schedule' }
  | { key: 'notifications' }
  | { key: 'room'; session: LiveSession; token: RtcToken }
  | { key: 'profile' };

const TITLES: Record<Route['key'], string> = {
  ...MOBILE_TAB_TITLES,
  course: 'تفاصيل الدورة',
  lesson: 'الدرس',
  room: 'غرفة اللقاء',
  designLab: 'مختبر التصميم',
};

function isStackRoute(route: Route): boolean {
  return route.key === 'course' || route.key === 'lesson' || route.key === 'room' || route.key === 'designLab';
}

function BootSplash() {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.screen,
        styles.centered,
        {
          backgroundColor: colors.surface,
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
        },
      ]}
    >
      <Text style={styles.muted}>جارٍ تحميل التطبيق...</Text>
    </View>
  );
}

/** Every tab-like route the role may open, including header-only destinations. */
function visibleMobileRoutes(me: Me | null, session: Session | null): MobileTabKey[] {
  // Both school students and individual learners consume content the same way.
  if (isLearnerSession(me, session)) {
    return ['courses', 'quizzes', 'assignments', 'schedule', 'live', 'notifications', 'profile'];
  }
  return ['courses', 'schedule', 'live', 'notifications', 'profile'];
}

/** Bottom pill excludes profile/notifications (header) and the standalone live page. */
function visibleMobileTabs(me: Me | null, session: Session | null): MobileTabKey[] {
  return visibleMobileRoutes(me, session).filter(
    (key) => key !== 'profile' && key !== 'notifications' && key !== 'live',
  );
}

function Navigator() {
  const { session, me, ready } = useAuth();
  const insets = useSafeAreaInsets();
  const { fontScale, compact, content } = useResponsive();
  // Detail screens use a real stack. Main-tab history stays separate so Android
  // back can revisit tabs without leaving stale detail routes on a deep link.
  const [stack, setStack] = useState<Route[]>([{ key: 'courses' }]);
  const [tabHistory, setTabHistory] = useState<MobileTabKey[]>([]);
  const [transition, setTransition] = useState<ScreenEntryMode>('tab');
  const route = stack[stack.length - 1];
  const screenEntry = useScreenEntry(
    route.key === 'lesson' ? route.lessonId : route.key === 'course' ? route.courseId : route.key,
    route.key === 'room' || !session,
    transition,
  );
  const [courseTitle, setCourseTitle] = useState('');
  const [unread, setUnread] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);
  const [pending, setPending] = useState<{
    target: NotificationTarget;
    data: Record<string, unknown>;
  } | null>(null);
  const headerRef = useRef<TextInstance>(null);

  const pushRoute = useCallback((next: Route) => {
    setTransition('push');
    setStack((current) => [...current, next]);
  }, []);

  const switchTab = useCallback((key: MobileTabKey) => {
    setTransition('tab');
    if (!isStackRoute(route) && route.key !== key) {
      const currentTab = route.key as MobileTabKey;
      setTabHistory((current) => [...current, currentTab]);
    }
    setStack([{ key }]);
  }, [route]);

  /** Deep links enter on top of their logical back target, never on a stale route. */
  const openLinkedRoute = useCallback((next: Route, backTarget: MobileTabKey) => {
    setTransition('push');
    setStack([{ key: backTarget }, next]);
  }, []);

  const back = useCallback(() => {
    setTransition('pop');
    if (stack.length > 1) {
      setStack((current) => current.slice(0, -1));
      return;
    }
    const previousTab = tabHistory[tabHistory.length - 1];
    if (previousTab) {
      setTabHistory((current) => current.slice(0, -1));
      setStack([{ key: previousTab }]);
      return;
    }
    if (route.key !== 'courses') setStack([{ key: 'courses' }]);
  }, [route.key, stack.length, tabHistory]);

  const leaveRoom = useCallback(() => {
    if (route.key === 'room') {
      // Attendance is best-effort; leaving never waits on the network.
      void api(`/live/sessions/${route.session.id}/attendance/leave`, { method: 'POST' })
        .catch(() => undefined);
    }
    back();
  }, [back, route]);

  const replaceLesson = useCallback((lessonId: string, courseId: string) => {
    setTransition('push');
    setStack((current) => [...current.slice(0, -1), { key: 'lesson', courseId, lessonId }]);
  }, []);

  const refreshUnread = useCallback(async () => {
    if (!session?.accessToken) return;
    try {
      const result = await getUnreadCount();
      setUnread(Math.max(0, result.count));
    } catch {
      // Keep the last known count when offline.
    }
  }, [session?.accessToken]);

  const navigateToTarget = useCallback(
    (target: NotificationTarget) => {
      const routes = visibleMobileRoutes(me, session);
      if (target.kind === 'tab') {
        const key: MobileTabKey = routes.includes(target.tab) ? target.tab : 'notifications';
        switchTab(key);
        return;
      }
      if (target.kind === 'course') {
        if (target.lessonId) {
          openLinkedRoute(
            { key: 'lesson', courseId: target.courseId, lessonId: target.lessonId },
            'notifications',
          );
        } else {
          openLinkedRoute({ key: 'course', courseId: target.courseId }, 'notifications');
        }
        return;
      }
      // Live payloads carry only an id and no status/expiry. Token issuance stamps
      // attendance, so never preflight it from a notification: open the live tab
      // and let its existing availability rules decide whether joining is valid.
      switchTab('live');
    },
    [me, session, openLinkedRoute, switchTab],
  );

  const applyNotification = useCallback(
    (target: NotificationTarget, data?: Record<string, unknown>) => {
      if (!ready || !session?.accessToken) {
        setPending({ target, data: data ?? {} });
        return;
      }
      const notificationId = data ? notificationIdFromData(data) : null;
      if (notificationId) {
        void markNotificationRead(notificationId)
          .then(() => refreshUnread())
          .catch(() => undefined);
      }
      navigateToTarget(target);
    },
    [ready, session?.accessToken, refreshUnread, navigateToTarget],
  );

  const handleRealtime = useCallback(
    (event: RealtimeEvent) => {
      const data = asRecord(event.data);
      forwardLiveActivityEvent(event);
      if (event.type === 'notification:unread-count') {
        const count = data?.count;
        if (typeof count === 'number' && Number.isFinite(count)) {
          setUnread(Math.max(0, Math.trunc(count)));
        }
        return;
      }
      if (event.type === 'notification:new' || event.type === 'notification:read') {
        setRefreshKey((value) => value + 1);
        void refreshUnread();
      }
    },
    [refreshUnread],
  );

  const handlePushReceived = useCallback(() => {
    setRefreshKey((value) => value + 1);
    void refreshUnread();
  }, [refreshUnread]);

  const pushAccess = useExpoPush(Boolean(session?.accessToken));
  useNotificationSocket(session?.accessToken ?? null, handleRealtime);
  useNotificationTaps({
    enabled: Boolean(ready && session?.accessToken),
    onTarget: applyNotification,
    onReceived: handlePushReceived,
  });

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let active = true;
    let receivedEvent = false;
    const openLink = (url: string) => {
      if (__DEV__ && url === 'alif://design-lab') {
        pushRoute({ key: 'designLab' });
        return;
      }
      const target = resolveAppLink(url);
      if (target) setPending({ target, data: {} });
    };
    const subscription = Linking.addEventListener('url', ({ url }) => {
      receivedEvent = true;
      openLink(url);
    });
    void Linking.getInitialURL().then(url => {
      if (active && !receivedEvent && url) openLink(url);
    }).catch(() => undefined);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!session?.accessToken) {
      setUnread(0);
      return;
    }
    void refreshUnread();
  }, [session?.accessToken, refreshUnread]);

  useEffect(() => {
    if (!ready || !session?.accessToken || !pending) return;
    setPending(null);
    applyNotification(pending.target, pending.data);
  }, [ready, session?.accessToken, pending, applyNotification]);

  useEffect(() => {
    if (!ready || !session || isStackRoute(route)) return;
    const routes = visibleMobileRoutes(me, session);
    if (!routes.includes(route.key as MobileTabKey)) {
      setTabHistory([]);
      setStack([{ key: visibleMobileTabs(me, session)[0] }]);
    }
  }, [ready, session, me, route.key]);

  // Never carry one signed-in user's tab history into another user's session.
  useEffect(() => setTabHistory([]), [session?.user.id]);

  // Sheets and room-local chrome handle back first. The app then pops detail
  // routes, revisits main tabs, and only lets Android exit at the Courses root.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (route.key === 'room') {
        leaveRoom();
        return true;
      }
      if (isStackRoute(route) || tabHistory.length > 0 || route.key !== 'courses') {
        back();
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [back, leaveRoom, route, tabHistory.length]);

  useEffect(() => {
    setCourseTitle('');
  }, [
    route.key,
    route.key === 'course' ? route.courseId : undefined,
    route.key === 'lesson' ? `${route.courseId}:${route.lessonId}` : undefined,
  ]);

  const headerTitle =
    route.key === 'course' || route.key === 'lesson'
      ? courseTitle || TITLES[route.key]
      : route.key === 'room'
        ? route.session.course?.title ?? TITLES.room
        : TITLES[route.key];
  // Home keeps its greeting; the inbox header owns its own unread/action row.
  const showHeaderTitle = route.key !== 'courses' && route.key !== 'notifications';

  // Move screen-reader focus to the visible header after every navigation.
  useEffect(() => {
    if (Platform.OS !== 'web' && showHeaderTitle && route.key !== 'room') {
      const handle = findNodeHandle(headerRef.current);
      if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
    }
    AccessibilityInfo.announceForAccessibility(headerTitle);
  }, [route.key, headerTitle, showHeaderTitle]);

  if (!ready) return <BootSplash />;
  if (!session) return <LoginScreen />;

  const tabs = visibleMobileTabs(me, session);
  const inRoom = route.key === 'room';
  // Header-only routes have no bottom destination, so the pill shows no active tab.
  const activeTab: MobileTabKey | null = tabs.includes(route.key as MobileTabKey)
    ? (route.key as MobileTabKey)
    : null;

  const stacked = isStackRoute(route);

  return (
    <View {...rtlViewProps} style={[styles.screen, {
      backgroundColor: inRoom ? '#080b10' : colors.surface,
      paddingLeft: insets.left,
      paddingRight: insets.right,
    }]}>
      <AmbientBackground />
      <StatusBar barStyle={inRoom ? 'light-content' : 'dark-content'} />
      {!inRoom ? (
        <View {...rtlViewProps} style={[localStyles.headerShell, { paddingTop: insets.top }]}>
          <ScreenHeader
            ref={headerRef}
            style={!compact && [centeredContent(1120), content]}
            title={showHeaderTitle ? headerTitle : undefined}
            back={stacked}
            onBack={back}
            onProfile={
              !stacked && route.key !== 'profile' && route.key !== 'notifications'
                ? () => switchTab('profile')
                : undefined
            }
            onNotifications={
              !stacked && route.key !== 'notifications' ? () => switchTab('notifications') : undefined
            }
            unreadCount={unread}
          />
        </View>
      ) : null}

      <KeyboardAvoidingView
        style={localStyles.stage}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={insets.top}
      >
        <Animated.View
          style={[{
            flex: 1,
            // Reserve exactly the floating pill's occupied area plus breathing room.
            paddingBottom: inRoom
              ? 0
              : stacked
                ? insets.bottom
                : tabBarHeight(fontScale) + layout.tabBottomGap + insets.bottom + space.sm,
          }, !inRoom && screenEntry]}
        >
        {route.key === 'courses' && (
          <CoursesScreen
            onSelect={(courseId) => pushRoute({ key: 'course', courseId })}
            onQuickNavigate={(key) => switchTab(key)}
          />
        )}
        {route.key === 'quizzes' && (
          <QuizzesScreen
            onOpenQuiz={(courseId, lessonId) => pushRoute({ key: 'lesson', courseId, lessonId })}
          />
        )}
        {route.key === 'assignments' && (
          <AssignmentsScreen
            onOpenAssignment={(courseId, lessonId) =>
              lessonId
                ? pushRoute({ key: 'lesson', courseId, lessonId })
                : pushRoute({ key: 'course', courseId })
            }
          />
        )}
        {route.key === 'course' && (
          <CourseDetailScreen
            courseId={route.courseId}
            onTitleChange={setCourseTitle}
            onOpenLesson={(courseId, lessonId) => pushRoute({ key: 'lesson', courseId, lessonId })}
            onJoinLive={(liveSession, token) => pushRoute({ key: 'room', session: liveSession, token })}
          />
        )}
        {route.key === 'lesson' && (
          <LessonScreen
            key={`${route.courseId}:${route.lessonId}`}
            onNavigateLesson={lessonId => replaceLesson(lessonId, route.courseId)}
            courseId={route.courseId}
            lessonId={route.lessonId}
            onTitleChange={setCourseTitle}
            onJoinLive={(liveSession, token) => pushRoute({ key: 'room', session: liveSession, token })}
          />
        )}
        {route.key === 'live' && (
          <LiveScreen onJoin={(liveSession, token) => pushRoute({ key: 'room', session: liveSession, token })} />
        )}
        {route.key === 'schedule' && (
          <ScheduleScreen
            onJoin={(liveSession, token) => pushRoute({ key: 'room', session: liveSession, token })}
            onOpenCourse={(courseId) => pushRoute({ key: 'course', courseId })}
            onOpenLesson={(courseId, lessonId) => pushRoute({ key: 'lesson', courseId, lessonId })}
          />
        )}
        {route.key === 'room' && (
          <LiveRoomScreen session={route.session} token={route.token} onLeave={leaveRoom} />
        )}
        {__DEV__ && route.key === 'designLab' && <DesignLab onClose={back} />}
        {route.key === 'notifications' && (
          <NotificationsScreen
            refreshKey={refreshKey}
            unreadCount={unread}
            pushAccess={pushAccess}
            onUnreadChange={setUnread}
            onUnreadRefresh={() => void refreshUnread()}
            onOpen={(notification) => applyNotification(resolveNotificationTarget(notification.payload))}
            onNavigateProfile={() => switchTab('profile')}
          />
        )}
        {route.key === 'profile' && <ProfileScreen />}
        </Animated.View>
      </KeyboardAvoidingView>

      {!inRoom && !stacked ? (
        <TabBar
          tabs={tabs}
          active={activeTab}
          onChange={switchTab}
          bottomInset={insets.bottom}
        />
      ) : null}
    </View>
  );
}

export default function App() {
  const [fontsReady, setFontsReady] = useState(false);

  useEffect(() => {
    // V2 keyboard affordance: web only, and only for keyboard-visible focus.
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const id = 'alif-web-focus-visible';
    if (document.getElementById(id)) return;
    const style = document.createElement('style');
    style.id = id;
    style.textContent = `
      button:focus-visible,
      input:focus-visible,
      textarea:focus-visible,
      select:focus-visible,
      a[href]:focus-visible,
      [role='button']:focus-visible,
      [role='tab']:focus-visible,
      [role='checkbox']:focus-visible,
      [role='radio']:focus-visible,
      [role='switch']:focus-visible {
        outline: 3px solid ${colors.lavender};
        outline-offset: 3px;
      }
    `;
    document.head.appendChild(style);
  }, []);

  useEffect(() => {
    // Real Tajarib faces load before branded UI; failure falls back safely.
    void loadAlifFonts().finally(() => setFontsReady(true));
  }, []);

  return (
    <ErrorBoundary>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
            {Platform.OS === 'android' && <NavigationBar hidden />}

        {fontsReady ? (
          <AuthProvider>
            <Navigator />
          </AuthProvider>
        ) : (
          <BootSplash />
        )}
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

const localStyles = StyleSheet.create({
  headerShell: {
    paddingHorizontal: layout.screenPadding,
    paddingBottom: space.xs,
    backgroundColor: 'transparent',
  },
  stage: { flex: 1, overflow: 'hidden' },
});
