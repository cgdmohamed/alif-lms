import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  findNodeHandle,
  I18nManager,
  Platform,
  StatusBar,
  StyleSheet,
  View,
  type TextInstance,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
  useWindowDimensions,
} from 'react-native';
import { Text } from './src/components/ui/Typography';
import {
  initialWindowMetrics,
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import {
  api,
  getLiveSessionToken,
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
import { AmbientBackground } from './src/components/AmbientBackground';
import { ErrorBoundary, IconButton } from './src/components/ui';
import { useReducedMotion, useScreenEntry } from './src/components/ui/motion';
import { TabBar, tabBarHeight, MOBILE_TAB_TITLES, type MobileTabKey } from './src/components/TabBar';
import { forwardLiveActivityEvent } from './src/live/liveActivityEvents';
import {
  asRecord,
  notificationIdFromData,
  resolveNotificationTarget,
  type NotificationTarget,
} from './src/notifications/routes';
import { useExpoPush } from './src/notifications/useExpoPush';
import { useNotificationSocket } from './src/notifications/useNotificationSocket';
import { useNotificationTaps } from './src/notifications/useNotificationTaps';
import { AssignmentsScreen } from './src/screens/AssignmentsScreen';
import { CourseDetailScreen } from './src/screens/CourseDetailScreen';
import { CoursesScreen } from './src/screens/CoursesScreen';
import { LessonScreen } from './src/screens/LessonScreen';
import { NotificationsScreen } from './src/screens/NotificationsScreen';
import { QuizzesScreen } from './src/screens/QuizzesScreen';
import { LiveRoomScreen } from './src/screens/LiveRoomScreen';
import { LiveScreen } from './src/screens/LiveScreen';
import { DesignLab } from './src/screens/DesignLab';
import { AppButton } from './src/components/ui/AppButton';
import { LoginScreen } from './src/screens/LoginScreen';
import { ScheduleScreen } from './src/screens/ScheduleScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { colors, fontSize, lineHeight, radius, space, styles } from './src/theme';
import { loadAlifFonts } from './src/theme/fonts';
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
  | { key: 'schedule' }
  | { key: 'notifications' }
  | { key: 'room'; session: LiveSession; token: RtcToken }
  | { key: 'profile' };

const TITLES: Record<Route['key'], string> = {
  ...MOBILE_TAB_TITLES,
  course: 'تفاصيل الدورة',
  lesson: 'الدرس',
  room: 'غرفة اللقاء',
};

function isStackRoute(route: Route): boolean {
  return route.key === 'course' || route.key === 'lesson' || route.key === 'room';
}

/** Student login is code-only; staff links are kept ready for a staff session. */
function isStudentSession(me: Me | null, session: Session | null): boolean {
  return (
    session?.user.schoolRole === 'STUDENT' ||
    Boolean(me?.memberships.some((membership) => membership.role === 'STUDENT'))
  );
}

/** Every tab-like route the role may open, including header-only destinations. */
function visibleMobileRoutes(me: Me | null, session: Session | null): MobileTabKey[] {
  if (isStudentSession(me, session)) {
    return ['courses', 'quizzes', 'assignments', 'schedule', 'live', 'notifications', 'profile'];
  }
  return ['courses', 'schedule', 'live', 'notifications', 'profile'];
}

/** Bottom pill excludes schedule and notifications; they live in the header now. */
function visibleMobileTabs(me: Me | null, session: Session | null): MobileTabKey[] {
  return visibleMobileRoutes(me, session).filter(
    (key) => key !== 'schedule' && key !== 'notifications',
  );
}

function Navigator() {
  const { session, me, ready } = useAuth();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  // Keep the full scaled display line plus the original vertical breathing room.
  const expandedTitleHeight = Math.ceil(lineHeight.display * Math.max(1, fontScale)) + space.md;
  // A real stack: every entry keeps its own back target. Switching tabs resets
  // the stack so a deep link can never leave a stale previous screen behind.
  const [stack, setStack] = useState<Route[]>([{ key: 'courses' }]);
  const route = stack[stack.length - 1];
  const reducedMotion = useReducedMotion();
  const screenEntry = useScreenEntry(
    route.key === 'lesson' ? route.lessonId : route.key === 'course' ? route.courseId : route.key,
    route.key === 'room' || !session,
  );
  const [courseTitle, setCourseTitle] = useState('');
  const [unread, setUnread] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);
  const [pending, setPending] = useState<{
    target: NotificationTarget;
    data: Record<string, unknown>;
  } | null>(null);
  const headerRef = useRef<TextInstance>(null);
  const scrollY = useRef(new Animated.Value(0)).current;
  const onHeaderScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollY.setValue(Math.max(0, event.nativeEvent.contentOffset.y));
  }, [scrollY]);
  useEffect(() => { scrollY.setValue(0); }, [route.key, scrollY]);

  const pushRoute = useCallback((next: Route) => {
    setStack((current) => [...current, next]);
  }, []);

  const switchTab = useCallback((key: MobileTabKey) => {
    setStack([{ key }]);
  }, []);

  /** Deep links enter on top of their logical back target, never on a stale route. */
  const openLinkedRoute = useCallback((next: Route, backTarget: MobileTabKey) => {
    setStack([{ key: backTarget }, next]);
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
      // Live hints carry only an id: load the session and token, then fall back
      // to the live tab if the user cannot join it.
      const id = encodeURIComponent(target.sessionId);
      void Promise.all([
        api<LiveSession>(`/live/sessions/${id}`),
        getLiveSessionToken(target.sessionId),
      ])
        .then(([live, token]) => openLinkedRoute({ key: 'room', session: live, token }, 'live'))
        .catch(() => switchTab('live'));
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
    if (!routes.includes(route.key as MobileTabKey)) setStack([{ key: visibleMobileTabs(me, session)[0] }]);
  }, [ready, session, me, route.key]);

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

  // Move screen-reader focus to the new header after every navigation.
  useEffect(() => {
    if (Platform.OS !== 'web') {
      const handle = findNodeHandle(headerRef.current);
      if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
    }
    AccessibilityInfo.announceForAccessibility(headerTitle);
  }, [route.key, headerTitle]);

  if (!ready) {
    return (
      <View
        style={[styles.screen, styles.centered]}
        accessible
        accessibilityLiveRegion="polite"
        accessibilityLabel="جارٍ تحميل التطبيق..."
      >
        <Text style={styles.muted}>جارٍ تحميل التطبيق...</Text>
      </View>
    );
  }
  if (!session) return <LoginScreen />;

  const tabs = visibleMobileTabs(me, session);
  const inRoom = route.key === 'room';
  // Header-only routes have no bottom destination, so the pill shows no active tab.
  const activeTab: MobileTabKey | null = tabs.includes(route.key as MobileTabKey)
    ? (route.key as MobileTabKey)
    : null;

  const back = () => setStack((current) => (current.length > 1 ? current.slice(0, -1) : current));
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
  const expanded = !reducedMotion && (route.key === 'courses' || route.key === 'live');
  const collapse = scrollY.interpolate({ inputRange: [0, 88], outputRange: [1, 0], extrapolate: 'clamp' });
  const compact = scrollY.interpolate({ inputRange: [0, 88], outputRange: [0, 1], extrapolate: 'clamp' });

  return (
    <View {...rtlViewProps} style={[styles.screen, { backgroundColor: colors.surface }]}>
      <AmbientBackground />
      <StatusBar barStyle={inRoom ? 'light-content' : 'dark-content'} />
      {!inRoom ? (
        <Animated.View {...rtlViewProps} style={[localStyles.headerShell, { paddingTop: insets.top,
          backgroundColor: expanded ? scrollY.interpolate({
            inputRange: [0, 88], outputRange: ['rgba(255,255,255,0)', colors.surface], extrapolate: 'clamp',
          }) : colors.surface,
        }]}>
          <View style={localStyles.headerRow}>
            {stacked ? (
              <IconButton icon="back" label="رجوع" onPress={back} style={localStyles.action} tone="muted" />
            ) : null}
            <Animated.View style={[localStyles.titleSlot, expanded && { opacity: compact }]}>
              <Text ref={headerRef} accessibilityRole="header" numberOfLines={2}
                style={[localStyles.compactTitle, stacked && localStyles.focusTitle]}>
                {headerTitle}
              </Text>
            </Animated.View>
            {!stacked ? (
              <View style={localStyles.headerActions}>
                {route.key !== 'schedule' ? (
                  <IconButton icon="schedule" label="الجدول" onPress={() => switchTab('schedule')} style={localStyles.action} />
                ) : null}
                {route.key !== 'notifications' ? (
                  <View style={localStyles.actionWrap}>
                    <IconButton icon="notifications"
                      label={unread > 0 ? `الإشعارات، ${unread} إشعارات غير مقروءة` : 'الإشعارات'}
                      onPress={() => switchTab('notifications')} style={localStyles.action} />
                    {unread > 0 ? <View pointerEvents="none" style={localStyles.badge}><Text style={localStyles.badgeText}>{unread > 99 ? '99+' : String(unread)}</Text></View> : null}
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
          {expanded ? (
            <Animated.View style={{ height: scrollY.interpolate({ inputRange: [0, 88], outputRange: [expandedTitleHeight, 0], extrapolate: 'clamp' }), opacity: collapse, overflow: 'hidden' }}>
              <Text style={localStyles.largeTitle} accessible={false} importantForAccessibility="no">{headerTitle}</Text>
            </Animated.View>
          ) : null}
        </Animated.View>
      ) : null}

      <Animated.View
        style={[{
          flex: 1,
          // Reserve space so the floating pill never covers content or sticky actions.
          paddingBottom: inRoom ? 0 : stacked ? insets.bottom : tabBarHeight(fontScale) + 24 + insets.bottom,
        }, !inRoom && screenEntry]}
      >
        {route.key === 'courses' && (
          <CoursesScreen onScroll={onHeaderScroll} onSelect={(courseId) => pushRoute({ key: 'course', courseId })} />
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
            onNavigateLesson={lessonId => setStack(current => [...current.slice(0, -1), { key: 'lesson', courseId: route.courseId, lessonId }])}
            courseId={route.courseId}
            lessonId={route.lessonId}
            onTitleChange={setCourseTitle}
            onJoinLive={(liveSession, token) => pushRoute({ key: 'room', session: liveSession, token })}
          />
        )}
        {route.key === 'live' && (
          <LiveScreen onScroll={onHeaderScroll} onJoin={(liveSession, token) => pushRoute({ key: 'room', session: liveSession, token })} />
        )}
        {route.key === 'schedule' && (
          <ScheduleScreen
            onJoin={(liveSession, token) => pushRoute({ key: 'room', session: liveSession, token })}
          />
        )}
        {route.key === 'room' && (
          <LiveRoomScreen session={route.session} token={route.token} onLeave={leaveRoom} />
        )}
        {route.key === 'notifications' && (
          <NotificationsScreen
            refreshKey={refreshKey}
            unreadCount={unread}
            pushAccess={pushAccess}
            onUnreadChange={setUnread}
            onOpen={(notification) => applyNotification(resolveNotificationTarget(notification.payload))}
          />
        )}
        {route.key === 'profile' && <ProfileScreen />}
      </Animated.View>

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
  const [labOpen, setLabOpen] = useState(false);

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

  if (!fontsReady) {
    return (
      <View style={[styles.screen, styles.centered, { backgroundColor: colors.surface }]}>
        <Text style={styles.muted}>جارٍ تحميل التطبيق...</Text>
      </View>
    );
  }

  return (
    <ErrorBoundary>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <AuthProvider>
          {__DEV__ && labOpen ? <DesignLab onClose={() => setLabOpen(false)} /> : <Navigator />}
          {__DEV__ && !labOpen ? <View style={{ position: 'absolute', bottom: 110, left: 8 }}><AppButton label="Dev Lab" variant="quiet" onPress={() => setLabOpen(true)} /></View> : null}
        </AuthProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

const localStyles = StyleSheet.create({
  headerShell: { paddingHorizontal: space.lg, paddingBottom: space.xs },
  headerRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  titleSlot: { flex: 1, minWidth: 0 },
  compactTitle: { fontSize: fontSize.bodyLarge, lineHeight: lineHeight.bodyLarge, fontWeight: '700', color: colors.deep, textAlign: 'right' },
  focusTitle: { textAlign: 'center' },
  largeTitle: { fontSize: fontSize.display, lineHeight: lineHeight.display, fontWeight: '900', color: colors.deep, textAlign: 'right' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  actionWrap: { position: 'relative' },
  action: { backgroundColor: colors.surface, borderWidth: 0, borderRadius: radius.pill },
  badge: {
    position: 'absolute',
    top: 2,
    left: 2,
    minWidth: 18,
    minHeight: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.coral,
    paddingHorizontal: space.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: colors.deep, fontSize: fontSize.tiny, fontWeight: '700' },
});
