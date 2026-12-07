import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import {
  AccessibilityInfo,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type TextStyle,
} from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Text } from '../components/ui/Typography';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LIVE_ACTIVITY_EVENT, type ActivityAnswer, type LiveActivitySummary } from '@alif/activities';
import { api, formatDate, getLiveSessionToken } from '../api/client';
import type {
  LiveActivityLaunchView,
  LivePlaybackSource,
  LiveSession,
  RealtimeEvent,
  RtcToken,
} from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { ActivityPlayer } from '../components/ActivityPlayer';
import { Icon } from '../components/Icon';
import { LiveInteractionPanel } from '../components/LiveInteractionPanel';
import { IconButton } from '../components/ui/IconButton';
import { useResponsive } from '../hooks/useResponsive';
import { AppButton } from '../components/ui';
import { BottomSheet } from '../components/ui/BottomSheet';
import { subscribeLiveActivity } from '../live/liveActivityEvents';
import { RtcVideoView } from '../rtc/RtcVideoView';
import { useLiveKitRoom, type RtcQuality, type RtcStatus } from '../rtc/useLiveKitRoom';
import { colors, font, fontSize, lineHeight, minTouch, radius, space } from '../theme';
import { rtlViewProps } from '../webRtl';
import { VideoPlayer } from '../video/VideoPlayer';

type Credentials = {
  serverUrl: string;
  token: string;
  expiresAt: string;
  canPublish: boolean;
};

type Sheet = 'none' | 'questions' | 'dockedQuestions' | 'participants' | 'info' | 'recording' | 'activity';

const QUALITY_TEXT: Record<RtcQuality, string> = {
  excellent: 'ممتاز',
  good: 'جيد',
  poor: 'ضعيف',
  lost: 'منقطع',
  unknown: '',
};

/** Tagged keep-awake holder so the room releases exactly what it took. */
const KEEP_AWAKE_TAG = 'alif-live-room';

function credentialsFrom(token: RtcToken): Credentials {
  return {
    serverUrl: token.serverUrl,
    token: token.token,
    expiresAt: token.expiresAt,
    canPublish: token.canPublish,
  };
}

function elapsedText(milliseconds: number): string {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

/** Keeps the one-second clock local so the recording modal is not re-rendered by it. */
function ElapsedText({
  startedAt,
  style,
}: {
  startedAt?: string | null;
  style?: TextStyle;
}): ReactElement {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  void tick;
  const started = startedAt ? Date.parse(startedAt) : NaN;
  return <Text style={style}>{Number.isFinite(started) ? elapsedText(Date.now() - started) : '--:--'}</Text>;
}

function waitingText(status: RtcStatus, canPublish: boolean): string {
  if (status === 'connecting') return 'جارٍ الاتصال باللقاء…';
  if (status === 'reconnecting' || status === 'refreshing') return 'جارٍ إعادة الاتصال…';
  if (status === 'error' || status === 'left' || status === 'unsupported') {
    return 'انقطع الاتصال باللقاء';
  }
  return canPublish ? 'بثك جاهز — في انتظار المشاركين' : 'في انتظار بدء بث المحاضر';
}

const localStyles = StyleSheet.create({
  room: { flex: 1, backgroundColor: '#080b10' },
  roomSplit: { flexDirection: 'row' },
  dock: { width: '36%', maxWidth: 440, backgroundColor: colors.surface, paddingHorizontal: space.lg },
  dockStack: { width: '100%', maxWidth: undefined, flex: 1 },
  dockHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: space.sm },
  dockTitle: { flex: 1, color: colors.deep, fontFamily: font.bold, fontSize: fontSize.card },
  stage: { flex: 1, backgroundColor: '#080b10' },
  stageVideo: { position: 'absolute', inset: 0 },
  stageTap: { position: 'absolute', inset: 0 },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    alignContent: 'flex-start',
    justifyContent: 'flex-start',
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingBottom: space.md,
  },
  announcement: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
    overflow: 'hidden',
  },
  topShade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 110,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  topContent: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.xs,
  },
  titleBlock: { flexGrow: 1, flexBasis: 150, minWidth: 0, gap: 2 },
  titleBlockCompact: { flexBasis: 0 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexShrink: 0 },
  statusRowCompact: { width: '100%', minHeight: 32, justifyContent: 'flex-start' },
  title: {
    fontFamily: font.bold,
    color: '#fff',
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    fontWeight: '700',
    textAlign: 'right',
  },
  meta: {
    fontFamily: font.regular,
    color: 'rgba(255,255,255,0.75)',
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    textAlign: 'right',
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    backgroundColor: 'rgba(220,38,38,0.9)',
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#fff' },
  liveText: {
    fontFamily: font.bold,
    color: '#fff',
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    fontWeight: '700',
  },
  quality: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  qualityText: {
    fontFamily: font.medium,
    color: '#fff',
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
  },
  elapsed: {
    fontFamily: font.medium,
    color: '#fff',
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    fontVariant: ['tabular-nums'],
  },
  topAction: {
    minWidth: minTouch,
    minHeight: minTouch,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  topActionWide: { width: 56, height: 56, borderRadius: radius.md },
  waiting: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl },
  waitingIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  waitingText: {
    fontFamily: font.medium,
    color: 'rgba(255,255,255,0.85)',
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    textAlign: 'center',
  },
  waitingSubText: {
    fontFamily: font.regular,
    color: 'rgba(255,255,255,0.65)',
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    textAlign: 'center',
  },
  endedActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm },
  watchButton: {
    minHeight: minTouch,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  watchText: {
    fontFamily: font.bold,
    color: '#fff',
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    fontWeight: '700',
  },
  pip: {
    position: 'absolute',
    bottom: 96,
    left: space.md,
    width: 116,
    height: 84,
    borderRadius: radius.sm,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    backgroundColor: '#1f2937',
  },
  pipVideo: { width: '100%', height: '100%' },
  controlsShade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 130,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  controlsShadeWide: { height: 172 },
  controls: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  controlsContent: {
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: space.xs,
    paddingHorizontal: space.sm,
    paddingBottom: space.md,
  },
  control: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minWidth: minTouch,
    minHeight: 56,
  },
  controlIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  controlCompact: { width: 58, minWidth: minTouch, paddingHorizontal: 2 },
  controlWide: { minWidth: 72, minHeight: 80 },
  controlIconWide: { width: 56, height: 56, borderRadius: 28 },
  controlIconOn: { backgroundColor: '#fff' },
  controlIconDanger: { backgroundColor: colors.danger },
  controlLabel: {
    fontFamily: font.medium,
    color: 'rgba(255,255,255,0.85)',
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    textAlign: 'center',
  },
  controlLabelWide: { fontSize: fontSize.label, lineHeight: lineHeight.label },
  infoRow: { paddingVertical: space.sm, borderBottomWidth: 1, borderColor: colors.border, gap: 2 },
  infoLabel: {
    fontFamily: font.regular,
    color: colors.muted,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    textAlign: 'right',
  },
  infoValue: {
    fontFamily: font.regular,
    color: colors.text,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    textAlign: 'right',
  },
  participantCard: {
    backgroundColor: colors.primaryLight,
    borderRadius: radius.md,
    padding: space.lg,
    alignItems: 'center',
    gap: space.xs,
  },
  participantCount: {
    fontFamily: font.black,
    color: colors.primary,
    fontSize: 34,
    lineHeight: 42,
    fontWeight: '900',
  },
});

function Control({
  icon,
  label,
  active = false,
  danger = false,
  disabled = false,
  onPress,
}: {
  icon: Parameters<typeof Icon>[0]['name'];
  label: string;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { compact } = useResponsive();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected: active }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        localStyles.control,
        compact ? localStyles.controlCompact : localStyles.controlWide,
        pressed && { opacity: 0.7 },
        disabled && { opacity: 0.4 },
      ]}
    >
      <View
        style={[
          localStyles.controlIcon,
          !compact && localStyles.controlIconWide,
          active && localStyles.controlIconOn,
          danger && localStyles.controlIconDanger,
        ]}
      >
        <Icon name={icon} size={compact ? 21 : 28} color={active && !danger ? colors.deep : '#fff'} />
      </View>
      <Text numberOfLines={2} style={[localStyles.controlLabel, !compact && localStyles.controlLabelWide]}>{label}</Text>
    </Pressable>
  );
}

export function LiveRoomScreen({
  session,
  token,
  onLeave,
}: {
  session: LiveSession;
  token: RtcToken;
  onLeave?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { me } = useAuth();
  const { width, height, fontScale, compact, split } = useResponsive();
  const landscape = width > height;

  const [credentials, setCredentials] = useState(() => credentialsFrom(token));
  const [role, setRole] = useState(token.role);
  const [participantRole, setParticipantRole] = useState(token.participantRole);
  const [credentialsConfigured, setCredentialsConfigured] = useState(token.credentialsConfigured);
  const [status, setStatus] = useState<RtcStatus>('connecting');
  const [refreshing, setRefreshing] = useState(false);
  const [playbackUrl, setPlaybackUrl] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [sessionState, setSessionState] = useState(session);
  const [announcement, setAnnouncement] = useState('');
  const previousStatus = useRef(sessionState.status);
  const [sheet, setSheet] = useState<Sheet>('none');
  const activityDraft = useRef<{ launchId: string; answer: ActivityAnswer } | null>(null);
  const [liveActivity, setLiveActivity] = useState<LiveActivityLaunchView | null>(null);
  const [chromeHidden, setChromeHidden] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [handBusy, setHandBusy] = useState(false);
  const tokenRef = useRef(token);

  // One /ws connection belongs to the app shell; this room only listens for
  // signaling scoped to its own session and refetches public details via REST.
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const current = await api<LiveActivityLaunchView | null>(
          `/live/sessions/${session.id}/activities/current`,
        );
        if (!active) return;
        setLiveActivity(current);
        if (current && !current.closedAt) setSheet('activity');
      } catch {
        // A missed refresh is retried on the next event; no private data is cached.
      }
    };
    void refresh();
    const unsubscribe = subscribeLiveActivity((event: RealtimeEvent) => {
      const data = event.data as { sessionId?: unknown; launchId?: unknown };
      if (data?.sessionId !== session.id) return;
      if (event.type === LIVE_ACTIVITY_EVENT.SUMMARY && data.launchId) {
        const summary = event.data as Partial<LiveActivitySummary>;
        if (
          typeof summary.participantCount !== 'number' ||
          typeof summary.submissionCount !== 'number' ||
          typeof summary.gradedCount !== 'number' ||
          !Array.isArray(summary.groups)
        ) {
          void refresh();
          return;
        }
        setLiveActivity((current) =>
          current && current.launchId === data.launchId
            ? { ...current, summary: summary as LiveActivitySummary }
            : current,
        );
        return;
      }
      void refresh();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [session.id]);

  const sessionEnded = sessionState.status === 'ENDED' || sessionState.status === 'CANCELLED';

  // A live meeting is watched, not touched: without an explicit holder the OS
  // screen timeout dims and locks the student's screen mid-lesson. Hold the
  // screen awake for the whole room (waiting state included) and hand the
  // timer back on unmount or once the meeting reaches a terminal status, so
  // the ended screen never needlessly drains the battery.
  useEffect(() => {
    if (sessionEnded) return;
    void activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
    return () => {
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
    };
  }, [sessionEnded]);

  // Announce terminal/live transitions politely; the room chrome stays visual only.
  useEffect(() => {
    const previous = previousStatus.current;
    if (previous === sessionState.status) return;
    previousStatus.current = sessionState.status;
    const message =
      sessionState.status === 'LIVE' ? 'اللقاء بدأ الآن'
        : sessionState.status === 'ENDED' ? 'انتهى اللقاء'
          : sessionState.status === 'CANCELLED' ? 'أُلغي اللقاء' : '';
    if (!message) return;
    setAnnouncement(message);
    AccessibilityInfo.announceForAccessibility(message);
  }, [sessionState.status]);

  const handleStatusChange = useCallback((next: RtcStatus) => setStatus(next), []);
  const rtc = useLiveKitRoom({ onStatusChange: handleStatusChange });
  const { connect, disconnect } = rtc;

  useEffect(() => {
    if (tokenRef.current === token) return;
    tokenRef.current = token;
    setCredentials(credentialsFrom(token));
    setRole(token.role);
    setParticipantRole(token.participantRole);
    setCredentialsConfigured(token.credentialsConfigured);
  }, [token]);

  useEffect(() => {
    if (!credentialsConfigured) {
      setStatus('unsupported');
      return;
    }
    if (sessionEnded) return;
    void connect({
      serverUrl: credentials.serverUrl,
      token: credentials.token,
      canPublish: credentials.canPublish,
    });
    return () => {
      void disconnect();
    };
  }, [credentials, credentialsConfigured, connect, disconnect, sessionEnded]);

  // The room prop is captured at join time; refresh it so a session started
  // afterwards stops showing the stale "upcoming" status.
  useEffect(() => {
    let active = true;
    const load = () => {
      api<LiveSession>(`/live/sessions/${session.id}`)
        .then((next) => {
          if (active) setSessionState(next);
        })
        .catch(() => undefined);
    };
    load();
    // Poll faster while live so an ended session is reflected within seconds,
    // then slow down again once the terminal status is known.
    const timer = setInterval(load, sessionState.status === 'LIVE' ? 3_000 : 10_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [session.id, sessionState.status]);

  useEffect(() => {
    if (sessionEnded) {
      void disconnect();
    }
  }, [sessionEnded, disconnect]);

  useEffect(() => {
    if (!credentialsConfigured || sessionEnded) return;
    let cancelled = false;
    const expiresAt = Date.parse(credentials.expiresAt);
    const delay = Number.isFinite(expiresAt)
      ? Math.max(expiresAt - Date.now() - 60_000, 5_000)
      : 5 * 60_000;
    const timer = setTimeout(() => {
      void (async () => {
        if (cancelled) return;
        setRefreshing(true);
        try {
          const next = await getLiveSessionToken(session.id);
          if (cancelled) return;
          setCredentials(credentialsFrom(next));
          setRole(next.role);
          setParticipantRole(next.participantRole);
          setCredentialsConfigured(next.credentialsConfigured);
        } catch {
          if (!cancelled) setRetryTick((value) => value + 1);
        } finally {
          if (!cancelled) setRefreshing(false);
        }
      })();
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [credentials.expiresAt, credentialsConfigured, session.id, sessionEnded, retryTick]);

  useEffect(() => {
    if (credentialsConfigured && status !== 'error' && status !== 'left') return;
    let active = true;
    api<LivePlaybackSource>(`/live/sessions/${session.id}/playback`)
      .then((source) => {
        if (active) setPlaybackUrl(source.url);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [credentialsConfigured, session.id, status]);

  const stageTrack = rtc.screenShareTrack ?? rtc.remoteVideoTracks[0] ?? rtc.localVideoTrack;
  const showLocalPip = Boolean(
    rtc.localVideoTrack && stageTrack && rtc.localVideoTrack !== stageTrack && rtc.canPublish,
  );

  const closeSheet = useCallback(() => setSheet('none'), []);
  const docked = sheet === 'dockedQuestions';
  useEffect(() => {
    if (!docked && !chromeHidden) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (chromeHidden) setChromeHidden(false);
      else closeSheet();
      return true;
    });
    return () => subscription.remove();
  }, [chromeHidden, closeSheet, docked]);
  const leave = useCallback(() => {
    onLeave?.();
  }, [onLeave]);

  // Playback URLs are short-lived, so request a fresh one when the learner
  // actually opens the recording instead of reusing the URL fetched at exit.
  const openRecording = useCallback(async () => {
    try {
      const source = await api<LivePlaybackSource>(`/live/sessions/${session.id}/playback`);
      setPlaybackUrl(source.url);
      setSheet('recording');
    } catch {
      setSheet('info');
    }
  }, [session.id]);

  const refreshPlayback = useCallback(async () => {
    try {
      const source = await api<LivePlaybackSource>(
        `/live/sessions/${session.id}/playback?refresh=1`,
      );
      setPlaybackUrl(source.url);
    } catch {
      // The embedded player keeps its last good URL and shows its own error banner.
    }
  }, [session.id]);
  const retryPlayback = useCallback(() => void refreshPlayback(), [refreshPlayback]);

  // The toolbar hand must reach the server; the admin panel reads this row.
  const toggleHand = useCallback(async () => {
    if (handBusy) return;
    const next = !handRaised;
    setHandBusy(true);
    try {
      await api(`/live/sessions/${session.id}/hands`, { method: next ? 'POST' : 'DELETE' });
      setHandRaised(next);
    } catch {
      setHandRaised((current) => current);
    } finally {
      setHandBusy(false);
    }
  }, [handBusy, handRaised, session.id]);

  const canModerate = participantRole !== 'LEARNER' || me?.globalRole === 'PLATFORM_OWNER';
  const liveNow = !sessionEnded && (sessionState.status === 'LIVE' || rtc.status === 'connected');
  const pipStyle = landscape || !compact
    ? { width: 160, height: 92, bottom: insets.bottom + 156 }
    : { width: 116, height: 84, bottom: insets.bottom + 90 };
  const topPadding = insets.top + space.sm;
  const compactChrome = compact || fontScale > 1.3;
  const shadeHeight = topPadding + (compactChrome ? 150 : 124);
  const infoAction = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="معلومات اللقاء"
      onPress={() => setSheet('info')}
      style={[localStyles.topAction, !compact && localStyles.topActionWide]}
    >
      <Icon name="info" size={compact ? 20 : 24} color="#fff" />
    </Pressable>
  );
  const sessionStatus = (
    <View style={[localStyles.statusRow, compact && localStyles.statusRowCompact]}>
      <View style={[localStyles.livePill, !liveNow && { backgroundColor: 'rgba(255,255,255,0.18)' }]}>
        <View style={[localStyles.liveDot, sessionEnded && { backgroundColor: 'rgba(255,255,255,0.55)' }]} />
        <Text style={localStyles.liveText}>
          {sessionEnded ? 'انتهى' : liveNow ? 'مباشر' : 'قريباً'}
        </Text>
      </View>
      {QUALITY_TEXT[rtc.quality] ? (
        <View style={localStyles.quality}>
          <Icon name="signal" size={compact ? 14 : 16} color="#fff" />
          <Text style={localStyles.qualityText}>{QUALITY_TEXT[rtc.quality]}</Text>
        </View>
      ) : null}
      <ElapsedText style={localStyles.elapsed} startedAt={sessionState.startedAt} />
    </View>
  );

  return (
    <View {...rtlViewProps} style={[localStyles.room, docked && !chromeHidden && split && localStyles.roomSplit]}>
      <Text accessible accessibilityLiveRegion="polite" style={localStyles.announcement}>
        {announcement}
      </Text>
      <View style={localStyles.stage}>
        {sessionEnded ? (
          <View style={localStyles.waiting}>
            <View style={localStyles.waitingIcon}>
              <Icon name="offline" size={32} color="rgba(255,255,255,0.8)" />
            </View>
            <Text style={localStyles.waitingText}>انتهى اللقاء</Text>
            <Text style={localStyles.waitingSubText}>
              {playbackUrl
                ? 'تم حفظ التسجيل ويمكنك مشاهدته الآن.'
                : 'تم إنهاء البث المباشر. سيكون التسجيل متاحاً قريباً.'}
            </Text>
            <View style={localStyles.endedActions}>
              {playbackUrl ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="مشاهدة التسجيل"
                  onPress={() => void openRecording()}
                  style={localStyles.watchButton}
                >
                  <Text style={localStyles.watchText}>مشاهدة التسجيل</Text>
                </Pressable>
              ) : null}
              {onLeave ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="العودة"
                  onPress={leave}
                  style={localStyles.watchButton}
                >
                  <Text style={localStyles.watchText}>العودة</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : stageTrack ? (
          <RtcVideoView track={stageTrack} style={localStyles.stageVideo} fit="contain" />
        ) : (
          <View style={localStyles.waiting}>
            <View style={localStyles.waitingIcon}>
              <Icon
                name={status === 'error' || status === 'left' ? 'offline' : 'live'}
                size={32}
                color="rgba(255,255,255,0.8)"
              />
            </View>
            <Text style={localStyles.waitingText}>
              {waitingText(status, rtc.canPublish)}
            </Text>
            {playbackUrl && (status === 'error' || status === 'left') ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="مشاهدة البث المتاح"
                onPress={() => void openRecording()}
                style={localStyles.watchButton}
              >
                <Text style={localStyles.watchText}>مشاهدة البث المتاح</Text>
              </Pressable>
            ) : null}
          </View>
        )}

        {chromeHidden ? (
          <Pressable accessibilityRole="button" accessibilityLabel="إظهار أدوات اللقاء"
            style={localStyles.stageTap} onPress={() => setChromeHidden(false)} />
        ) : null}

        {showLocalPip && rtc.localVideoTrack ? (
          <View style={[localStyles.pip, pipStyle]}>
            <RtcVideoView track={rtc.localVideoTrack} style={localStyles.pipVideo} />
          </View>
        ) : null}

        {!chromeHidden ? (
          <>
            <View style={[localStyles.topShade, { height: shadeHeight }]} />
            <View {...rtlViewProps} style={[localStyles.topBar, { paddingTop: topPadding }]}>
              <View {...rtlViewProps} style={localStyles.topContent}>
                {onLeave ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="مغادرة اللقاء"
                    onPress={leave}
                    style={[localStyles.topAction, !compact && localStyles.topActionWide]}
                  >
                    <Icon name="back" size={compact ? 20 : 24} color="#fff" />
                  </Pressable>
                ) : null}
                <View style={[localStyles.titleBlock, compact && localStyles.titleBlockCompact]}>
                  <Text numberOfLines={1} style={localStyles.title}>
                    {sessionState.course?.title ?? 'لقاء مباشر'}
                  </Text>
                  <Text style={localStyles.meta}>
                    {role === 'publisher' ? 'محاضر' : 'مشاهد'} · {rtc.participantCount} مشارك
                    {refreshing ? ' · جارٍ التحديث…' : ''}
                  </Text>
                </View>
                {compact ? infoAction : null}
                {sessionStatus}
                {!compact ? infoAction : null}
              </View>
            </View>

            <View style={[localStyles.controlsShade, !compact && localStyles.controlsShadeWide]} />
            <ScrollView
              {...rtlViewProps}
              horizontal
              showsHorizontalScrollIndicator={false}
              style={localStyles.controls}
              contentContainerStyle={[
                localStyles.controlsContent,
                {
                  paddingBottom: insets.bottom + space.sm,
                  paddingHorizontal: compact ? space.sm : space.xl,
                  gap: compact ? 0 : space.xl,
                  justifyContent: compact
                    ? !rtc.canPublish && width >= 348 ? 'space-between' : 'flex-start'
                    : 'center',
                },
              ]}
            >
              {sessionEnded ? (
                <Control icon="leave" label="العودة" danger onPress={leave} />
              ) : (
                <>
                  {rtc.canPublish ? (
                    <>
                      <Control
                        icon={rtc.micEnabled ? 'mic' : 'micOff'}
                        label="مايك"
                        active={rtc.micEnabled}
                        onPress={() => void rtc.toggleMic()}
                      />
                      <Control
                        icon={rtc.cameraEnabled ? 'video' : 'cameraOff'}
                        label="كاميرا"
                        active={rtc.cameraEnabled}
                        onPress={() => void rtc.toggleCamera()}
                      />
                    </>
                  ) : null}
                  <Control
                    icon="quiz"
                    label="النشاط"
                    active={Boolean(liveActivity && !liveActivity.closedAt && sheet === 'activity')}
                    disabled={!liveActivity || Boolean(liveActivity.closedAt)}
                    onPress={() => setSheet('activity')}
                  />
                  <Control
                    icon="hand"
                    label={handRaised ? 'إنزال اليد' : 'رفع اليد'}
                    active={handRaised}
                    disabled={handBusy}
                    onPress={() => void toggleHand()}
                  />
                  <Control
                    icon="question"
                    label="الأسئلة"
                    active={docked || sheet === 'questions'}
                    onPress={() => setSheet(docked ? 'none' : split ? 'dockedQuestions' : 'questions')}
                  />
                  <Control
                    icon="users"
                    label="المشاركون"
                    onPress={() => setSheet('participants')}
                  />
                  <Control
                    icon="fullscreen"
                    label="ملء الشاشة"
                    onPress={() => setChromeHidden(true)}
                  />
                  <Control icon="leave" label="مغادرة" danger onPress={leave} />
                </>
              )}
            </ScrollView>
          </>
        ) : null}
      </View>

      {docked ? (
        <View {...rtlViewProps} style={[
          localStyles.dock,
          !split && localStyles.dockStack,
          chromeHidden && { display: 'none' },
          { paddingTop: split ? insets.top : 0, paddingBottom: insets.bottom },
        ]}>
          <View style={localStyles.dockHeading}>
            <Text accessibilityRole="header" style={localStyles.dockTitle}>الأسئلة والمشاركة</Text>
            <IconButton icon="close" label="إغلاق" onPress={closeSheet} />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled">
            <LiveInteractionPanel sessionId={session.id} canModerate={canModerate} onRemoved={leave} embedded />
          </ScrollView>
        </View>
      ) : null}

      <BottomSheet visible={sheet !== 'none' && !docked} close={closeSheet} fullWidth={!compact}
        title={sheet === 'questions' ? 'الأسئلة والمشاركة'
          : sheet === 'participants' ? 'المشاركون'
          : sheet === 'recording' ? 'تسجيل اللقاء'
          : sheet === 'activity' ? 'النشاط المباشر' : 'معلومات اللقاء'}
      >
        {sheet === 'questions' ? (
          <LiveInteractionPanel
            sessionId={session.id}
            canModerate={canModerate}
            onRemoved={leave}
            embedded
          />
        ) : null}
        {sheet === 'activity' && liveActivity ? (
          <ActivityPlayer key={liveActivity.launchId} liveLaunch={liveActivity}
            initialAnswer={activityDraft.current?.launchId === liveActivity.launchId ? activityDraft.current.answer : undefined}
            onAnswerChange={answer => { activityDraft.current = { launchId: liveActivity.launchId, answer }; }}
          />
        ) : null}
        {sheet === 'participants' ? (
          <View style={localStyles.participantCard}>
            <Icon name="users" size={28} color={colors.primary} />
            <Text style={localStyles.participantCount}>{rtc.participantCount}</Text>
            <Text style={localStyles.infoValue}>
              {rtc.canPublish ? 'أنت المحاضر' : 'أنت مشاهد'} · جودة الاتصال:{' '}
              {QUALITY_TEXT[rtc.quality] || 'غير معروفة'}
            </Text>
          </View>
        ) : null}
        {sheet === 'recording' && playbackUrl ? (
          <VideoPlayer
            src={playbackUrl}
            title={sessionState.course?.title ?? 'اللقاء'}
            onRetry={retryPlayback}
          />
        ) : null}
        {sheet === 'info' ? (
          <View>
            <View style={localStyles.infoRow}>
              <Text style={localStyles.infoLabel}>الحالة</Text>
              <Text style={localStyles.infoValue}>
                {sessionEnded ? 'انتهى اللقاء' : liveNow ? 'مباشر' : 'قريباً'}
              </Text>
            </View>
            <View style={localStyles.infoRow}>
              <Text style={localStyles.infoLabel}>المادة</Text>
              <Text style={localStyles.infoValue}>{sessionState.course?.title ?? '—'}</Text>
            </View>
            <View style={localStyles.infoRow}>
              <Text style={localStyles.infoLabel}>المدرس</Text>
              <Text style={localStyles.infoValue}>{sessionState.instructor?.name ?? '—'}</Text>
            </View>
            <View style={localStyles.infoRow}>
              <Text style={localStyles.infoLabel}>المدرسة</Text>
              <Text style={localStyles.infoValue}>{sessionState.school?.name ?? '—'}</Text>
            </View>
            <View style={localStyles.infoRow}>
              <Text style={localStyles.infoLabel}>الموعد</Text>
              <Text style={localStyles.infoValue}>{formatDate(sessionState.scheduledAt)}</Text>
            </View>
            {playbackUrl ? (
              <AppButton
                label="مشاهدة التسجيل"
                icon="play"
                variant="secondary"
                onPress={() => void openRecording()}
              />
            ) : null}
          </View>
        ) : null}
      </BottomSheet>
    </View>
  );
}
