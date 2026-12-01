import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Circle,
  Hourglass,
  Pause,
  Play,
  Radio,
  Settings2,
  Square,
  type LucideIcon,
} from 'lucide-react';
import { api, formatDate } from '../api/client';
import { canManageLiveSession, requestJoinToken } from '../api/live';
import type {
  LiveActivityLaunchView,
  LiveActivityLessonOption,
  LiveKitToken,
  LivePlaybackSource,
  LiveSession,
  RecordingControlState,
  RecordingPauseResult,
  RecordingStartResult,
  RecordingStatusResult,
  RecordingStopResult,
} from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { Button, errorText, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../components/ui';
import { LiveKitHostRoom, type LiveHostState } from '../components/LiveKitHostRoom';
import { LiveStudioSettingsDialog } from '../components/LiveStudioSettingsDialog';
import { LiveStudioSidebar } from '../components/LiveStudioSidebar';
import { LiveStudioStage, StudioNotice } from '../components/LiveStudioStage';
import { StatusBadge } from '../components/StatusBadge';
import { VideoPlayer } from '../components/VideoPlayer';
import { statusInfo } from '../i18n/status';

type RecordingAction = 'start' | 'pause' | 'resume' | 'stop' | 'status';

const RECORDING_TITLES: Record<RecordingAction, string> = {
  start: 'بدء التسجيل',
  pause: 'إيقاف مؤقت للتسجيل',
  resume: 'استئناف التسجيل',
  stop: 'إيقاف التسجيل',
  status: 'حالة التسجيل',
};

const ACTIVE_RECORDING_STATES = new Set([
  'started',
  'already_active',
  'EGRESS_STARTING',
  'EGRESS_ACTIVE',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function recordingStatusOf(value: unknown): string | null {
  if (!isRecord(value)) return null;
  if (isRecord(value.state) && typeof value.state.status === 'string') return value.state.status;
  return typeof value.status === 'string' ? value.status : null;
}

function recordingStateOf(value: unknown): RecordingControlState | null {
  if (!isRecord(value) || !isRecord(value.state)) return null;
  return value.state as unknown as RecordingControlState;
}

function isFreshToken(token: LiveKitToken | null): boolean {
  if (!token) return false;
  const expiresAt = Date.parse(token.expiresAt);
  return Number.isFinite(expiresAt) && expiresAt > Date.now() + 120_000;
}

/** Distraction-free classroom workspace: fixed stage, persistent toolbar, tabbed tools. */
export function LiveSessionPage({
  sessionId,
  backLabel,
  onBack,
}: {
  sessionId: string;
  backLabel: string;
  onBack: () => void;
}) {
  const { me, session: authSession } = useAuth();
  const [session, setSession] = useState<LiveSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [hostToken, setHostToken] = useState<LiveKitToken | null>(null);
  const [hostState, setHostState] = useState<LiveHostState | null>(null);
  const [tokenInfo, setTokenInfo] = useState<LiveKitToken | null>(null);
  const [playback, setPlayback] = useState<LivePlaybackSource | null>(null);
  const [recordingView, setRecordingView] = useState<{ title: string; result: unknown } | null>(null);
  const [activityLessons, setActivityLessons] = useState<LiveActivityLessonOption[]>([]);
  const [liveActivity, setLiveActivity] = useState<LiveActivityLaunchView | null>(null);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [activityBusy, setActivityBusy] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const autoJoinedRef = useRef('');

  const currentSessionId = session?.id ?? null;
  const canManage = session ? canManageLiveSession(session, me, authSession) : false;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setSession(await api<LiveSession>(`/live/sessions/${sessionId}`));
    } catch (err) {
      setSession(null);
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const runRecording = useCallback(
    async (action: RecordingAction, silent = false) => {
      if (!currentSessionId) return;
      if (!silent) {
        setBusy(`recording:${action}`);
        setError('');
      }
      try {
        const result = await api<
          RecordingStartResult | RecordingPauseResult | RecordingStopResult | RecordingStatusResult
        >(
          `/live/sessions/${currentSessionId}/recording/${action}`,
          { method: action === 'status' ? 'GET' : 'POST' },
        );
        setRecordingView({ title: RECORDING_TITLES[action], result });
        const status =
          action === 'status'
            ? recordingStatusOf(result)
            : typeof result.status === 'string'
              ? result.status
              : recordingStatusOf(result);
        if (!silent && status) setNotice(statusInfo(status, 'recording').label);
      } catch (err) {
        setRecordingView({ title: RECORDING_TITLES[action], result: { error: errorText(err) } });
        if (!silent) setError(errorText(err));
      } finally {
        if (!silent) setBusy(null);
      }
    },
    [currentSessionId],
  );

  const loadTokenInfo = useCallback(async () => {
    if (!sessionId) return null;
    const token = await requestJoinToken(sessionId);
    setTokenInfo(token);
    return token;
  }, [sessionId]);

  const loadPlayback = useCallback(async () => {
    if (!sessionId) return null;
    const source = await api<LivePlaybackSource>(`/live/sessions/${sessionId}/playback`);
    setPlayback(source);
    return source;
  }, [sessionId]);

  const refreshLiveActivity = useCallback(async () => {
    if (!currentSessionId) return;
    const [lessons, current] = await Promise.all([
      api<LiveActivityLessonOption[]>(`/live/sessions/${currentSessionId}/activities/lessons`),
      api<LiveActivityLaunchView | null>(`/live/sessions/${currentSessionId}/activities/current`),
    ]);
    setActivityLessons(lessons);
    setLiveActivity(current);
  }, [currentSessionId]);

  useEffect(() => {
    if (!canManage || session?.status !== 'LIVE') return;
    void refreshLiveActivity().catch((err) => setActivityError(errorText(err)));
  }, [canManage, refreshLiveActivity, session?.status]);

  // The launch response has no summary; refresh the host-only aggregate so the
  // answer-free canvas keeps showing live results while the activity is open.
  useEffect(() => {
    if (
      !canManage ||
      session?.status !== 'LIVE' ||
      !liveActivity ||
      liveActivity.closedAt
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      void refreshLiveActivity().catch((err) => setActivityError(errorText(err)));
    }, 4000);
    return () => window.clearInterval(timer);
  }, [canManage, session?.status, liveActivity?.launchId, liveActivity?.closedAt, refreshLiveActivity]);

  const launchActivity = useCallback(
    async (lessonId: string, groupKey?: string) => {
      if (!currentSessionId) return;
      setActivityBusy(true);
      setActivityError(null);
      try {
        setLiveActivity(
          await api<LiveActivityLaunchView>(`/live/sessions/${currentSessionId}/activities`, {
            method: 'POST',
            body: { lessonId, ...(groupKey?.trim() ? { groupKey: groupKey.trim() } : {}) },
          }),
        );
        setNotice('تم إطلاق النشاط على شاشة البث');
      } catch (err) {
        setActivityError(errorText(err));
      } finally {
        setActivityBusy(false);
      }
    },
    [currentSessionId],
  );

  const closeActivity = useCallback(async () => {
    if (!currentSessionId) return;
    setActivityBusy(true);
    setActivityError(null);
    try {
      await api(`/live/sessions/${currentSessionId}/activities/current`, { method: 'DELETE' });
      setLiveActivity(null);
      setNotice('تم إنهاء النشاط');
    } catch (err) {
      setActivityError(errorText(err));
    } finally {
      setActivityBusy(false);
    }
  }, [currentSessionId]);

  // Join as soon as the class is live. The server grants publisher only to the
  // assigned instructor; everyone else falls back to the playback source.
  useEffect(() => {
    if (!session || session.status !== 'LIVE') return;
    const key = `${session.id}:${session.status}`;
    if (autoJoinedRef.current === key) return;
    autoJoinedRef.current = key;

    let cancelled = false;
    setBusy('join');
    void (async () => {
      try {
        const token = await loadTokenInfo();
        if (cancelled || !token) return;
        if (
          token.canPublish &&
          token.role === 'publisher' &&
          token.credentialsConfigured &&
          token.serverUrl &&
          token.token
        ) {
          setHostToken(token);
          return;
        }
        await loadPlayback();
      } catch (err) {
        if (!cancelled) setError(errorText(err));
      } finally {
        if (!cancelled) setBusy(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [session?.id, session?.status, loadTokenInfo, loadPlayback]);

  useEffect(() => {
    if (!session || !canManage || session.status !== 'LIVE') return;
    void runRecording('status', true);
  }, [canManage, runRecording, session?.status]);

  // Finalization runs ffmpeg after the webhook, so the toolbar reflects the
  // paused/finalized phase without requiring a page reload.
  useEffect(() => {
    if (!session || !canManage || session.status !== 'LIVE') return;
    const timer = window.setInterval(() => void runRecording('status', true), 4000);
    return () => window.clearInterval(timer);
  }, [canManage, runRecording, session?.id, session?.status]);

  // The settings surface loads its own data silently on open; no refresh actions.
  useEffect(() => {
    if (!settingsOpen || !session) return;
    let active = true;
    setSettingsLoading(true);
    const tasks: Promise<unknown>[] = [loadPlayback()];
    if (
      !isFreshToken(tokenInfo) &&
      session.status !== 'ENDED' &&
      session.status !== 'CANCELLED'
    ) {
      tasks.push(loadTokenInfo());
    }
    if (canManage) tasks.push(runRecording('status', true));
    void Promise.allSettled(tasks).finally(() => {
      if (active) setSettingsLoading(false);
    });
    return () => {
      active = false;
    };
  }, [canManage, loadPlayback, loadTokenInfo, runRecording, session, settingsOpen, tokenInfo]);

  useEffect(() => {
    if (!hostToken) setHostState(null);
  }, [hostToken]);

  const handleHostStateChange = useCallback((next: LiveHostState | null) => {
    setHostState(next);
  }, []);

  // Stable callbacks keep LiveKitHostRoom's published state from changing on
  // every parent render (which would feed straight back into this state update).
  const refreshHostToken = useCallback(() => {
    if (!session?.id) return Promise.reject(new Error('لا يوجد لقاء نشط'));
    return requestJoinToken(session.id);
  }, [session?.id]);
  const closeHost = useCallback(() => setHostToken(null), []);

  const changeStatus = async (action: 'start' | 'end') => {
    if (!session) return;
    setBusy(`status:${action}`);
    setError('');
    try {
      const updated = await api<LiveSession>(`/live/sessions/${session.id}/${action}`, {
        method: 'POST',
      });
      setSession(updated);
      setNotice(action === 'start' ? 'تم بدء اللقاء' : 'تم إنهاء اللقاء');
      if (action === 'end') {
        autoJoinedRef.current = '';
        setHostToken(null);
        setHostState(null);
        setTokenInfo(null);
        setPlayback(null);
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const startBroadcast = async () => {
    if (!session) return;
    setBusy('host');
    setError('');
    try {
      const next = await loadTokenInfo();
      if (!next) return;
      if (!next.canPublish || next.role !== 'publisher') {
        setNotice('البث مقتصر على المحاضر المُسند لهذا اللقاء.');
        return;
      }
      if (!next.credentialsConfigured || !next.serverUrl || !next.token) {
        setError('بيانات الانضمام غير مكتملة حالياً. تواصل مع مسؤول المنصة.');
        return;
      }
      setHostToken(next);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const watch = async () => {
    if (!session) return;
    setBusy('watch');
    setError('');
    try {
      const source = await loadPlayback();
      if (!source?.url) setNotice('لم يتم ضبط رابط المشاهدة لهذا اللقاء على السيرفر بعد.');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const recordingStatus = useMemo(
    () => recordingStatusOf(recordingView?.result),
    [recordingView?.result],
  );
  const recordingState = useMemo(
    () => recordingStateOf(recordingView?.result),
    [recordingView?.result],
  );
  const recordingPhase = recordingState?.phase ?? null;
  const recordingActive = Boolean(recordingStatus && ACTIVE_RECORDING_STATES.has(recordingStatus));
  const isRecording = recordingPhase === 'RECORDING' || recordingActive;
  const isPaused = recordingPhase === 'PAUSED';
  const isFinalizing = recordingPhase === 'FINALIZING';
  // One final MP4 per session: a finalized recording cannot be restarted here.
  const canStart = !recordingPhase || recordingPhase === 'IDLE';

  const recordingButton = (
    label: string,
    action: RecordingAction,
    Icon: LucideIcon,
    filled = false,
    destructive = false,
    forceDisabled = false,
  ) => (
    <Button
      key={action}
      type="button"
      size="lg"
      variant={destructive ? 'destructive' : 'outline'}
      aria-label={label}
      aria-pressed={action === 'pause' ? isRecording : undefined}
      className={
        'h-16 flex-col gap-1 px-2 text-[11px] leading-none ' +
        (destructive ? 'text-destructive' : '')
      }
      disabled={forceDisabled || !canManage || session?.status !== 'LIVE' || busy !== null}
      onClick={() => void runRecording(action)}
    >
      <Icon className={'size-5' + (filled ? ' fill-current' : '')} aria-hidden />
      <span className="whitespace-nowrap">{label}</span>
    </Button>
  );

  const recordingControl = (
    <>
      {canStart && recordingButton('بدء التسجيل', 'start', Circle, true)}
      {isRecording && recordingButton('إيقاف مؤقت', 'pause', Pause)}
      {isPaused && recordingButton('استئناف', 'resume', Play, true)}
      {(isRecording || isPaused) && recordingButton('إيقاف التسجيل', 'stop', Square, true, true)}
      {isFinalizing && recordingButton('جارٍ التجهيز', 'status', Hourglass, false, false, true)}
    </>
  );

  const hostIssue = hostState?.notice ?? hostState?.deviceWarning ?? null;
  const stageMessage = error || hostIssue || notice;
  const stageTone: 'error' | 'success' | 'info' = error || hostIssue ? 'error' : notice ? 'success' : 'info';
  const stageNotice = (
    <StudioNotice
      tone={stageTone}
      message={stageMessage}
      onDismiss={() => {
        setError('');
        setNotice('');
        hostState?.dismissNotice();
      }}
    />
  );

  return (
    <TooltipProvider>
      <div className="flex h-screen h-dvh min-h-0 flex-col overflow-hidden bg-background">
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b bg-card px-3 md:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={backLabel}
              onClick={onBack}
            >
              <ArrowRight className="size-4" aria-hidden />
            </Button>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold">
                {session?.course?.title ?? 'لقاء مباشر'}
              </h1>
              <p className="truncate text-[11px] text-muted-foreground">
                {session ? formatDate(session.scheduledAt) : 'جارٍ التحميل…'}
              </p>
            </div>
            {session && <StatusBadge status={session.status} domain="live" />}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {session && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-lg"
                    aria-label="إعدادات اللقاء"
                    className="size-10"
                    onClick={() => setSettingsOpen(true)}
                  >
                    <Settings2 className="size-5" aria-hidden />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>إعدادات اللقاء</TooltipContent>
              </Tooltip>
            )}
            {canManage && session?.status === 'SCHEDULED' && (
              <Button
                type="button"
                size="sm"
                disabled={busy !== null}
                onClick={() => void changeStatus('start')}
              >
                <Radio className="size-4" aria-hidden />
                بدء اللقاء
              </Button>
            )}
            {canManage && session?.status === 'LIVE' && (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={busy !== null}
                onClick={() => void changeStatus('end')}
              >
                <Square className="size-4" aria-hidden />
                إنهاء اللقاء
              </Button>
            )}
          </div>
        </header>

        {loading && !session ? (
          <div className="grid flex-1 place-items-center text-sm text-muted-foreground">
            جارٍ تحميل استوديو اللقاء…
          </div>
        ) : session ? (
          /* The studio layout is intentionally LTR so media controls and stage
             geometry stay stable; inner panels reset to RTL individually. */
          <div
            dir="ltr"
            className="grid min-h-0 flex-1 grid-rows-[minmax(0,3fr)_minmax(0,2fr)] lg:grid-cols-[minmax(0,4fr)_minmax(19rem,1fr)] lg:grid-rows-1"
          >
            <div dir="rtl" className="flex min-h-0 min-w-0 flex-col">
              {hostToken ? (
                <LiveKitHostRoom
                  token={hostToken}
                  refreshToken={refreshHostToken}
                  onClose={closeHost}
                  toolbarActions={recordingControl}
                  stageNotice={stageNotice}
                  onStateChange={handleHostStateChange}
                  activity={
                    liveActivity && !liveActivity.closedAt
                      ? {
                          launchId: liveActivity.launchId,
                          title: liveActivity.title,
                          config: liveActivity.config,
                          launchedAt: liveActivity.launchedAt,
                          summary: liveActivity.summary,
                        }
                      : null
                  }
                />
              ) : (
                <LiveStudioStage
                  actions={recordingControl}
                  host={null}
                  stageNotice={stageNotice}
                  label="معاينة اللقاء"
                >
                  {playback?.url ? (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <VideoPlayer
                        src={playback.url}
                        live={playback.kind === 'LIVE'}
                        title={session.course?.title ?? 'لقاء مباشر'}
                        className="max-h-full w-full"
                      />
                    </div>
                  ) : (
                    <div className="absolute inset-0 grid place-items-center px-4 text-center">
                      <div className="flex flex-col items-center gap-2 text-white/70">
                        <Radio className="size-7 opacity-70" aria-hidden />
                        <p className="text-sm">البث غير متصل</p>
                        {canManage && session.status === 'LIVE' && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={busy !== null}
                            onClick={() => void startBroadcast()}
                          >
                            <Radio className="size-4" aria-hidden />
                            بدء البث
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </LiveStudioStage>
              )}
            </div>

            <aside dir="rtl" className="min-h-0 min-w-0 border-t bg-card lg:border-s lg:border-t-0">
              <LiveStudioSidebar
                session={session}
                canManage={canManage}
                busy={busy}
                activityLessons={activityLessons}
                liveActivity={liveActivity}
                onLaunchActivity={(lessonId, groupKey) => void launchActivity(lessonId, groupKey)}
                onCloseActivity={() => void closeActivity()}
                activityBusy={activityBusy}
                activityError={activityError}
              />
            </aside>
          </div>
        ) : null}
      </div>

      {settingsOpen && session && (
        <LiveStudioSettingsDialog
          onClose={() => setSettingsOpen(false)}
          session={session}
          canManage={canManage}
          host={hostState}
          tokenInfo={tokenInfo}
          playback={playback}
          recordingView={recordingView}
          busy={busy}
          loading={settingsLoading}
          onStartBroadcast={() => void startBroadcast()}
          onWatch={() => void watch()}
        />
      )}
    </TooltipProvider>
  );
}
