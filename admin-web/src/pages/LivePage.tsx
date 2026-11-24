import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Activity, Eye, Play, Plus, Square } from 'lucide-react';
import { api, ApiError, formatDate, formatTime } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import type { PageActionProps } from '../components/Layout';
import { useCourseOptions, useSchoolOptions } from '../api/hooks';
import type { LiveDeliverySource, LivePlaybackSource, LiveSession, LiveSessionStatus, Member, Paginated, PlatformInstructor, RecordingAutomationResult, RecordingAutomationStatus, RecordingStartResult, RecordingStatusResult, RecordingStopResult, RtcToken } from '../api/types';
import { LIVE_STATUS_LABELS } from '../i18n/status';
import { dateKey, dayLabel, LiveCalendar, monthTitle } from '../components/LiveCalendar';
import { VideoPlayer } from '../components/VideoPlayer';
import { Badge, Button, Card, Empty, ErrorBanner, errorText, Field, Input, Modal, Pagination, SearchableSelect, SegmentedToggle, SuccessBanner, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea } from '../components/ui';

const STATUS_TONE: Record<LiveSessionStatus, string> = {
  LIVE: 'danger',
  SCHEDULED: 'info',
  ENDED: 'neutral',
  CANCELLED: 'neutral',
};

const RECORDING_TITLES = {
  start: 'بدء التسجيل',
  stop: 'إيقاف التسجيل',
  status: 'حالة التسجيل',
} as const;

type RecordingAction = keyof typeof RECORDING_TITLES;

const AUTOMATION_LABELS: Record<RecordingAutomationStatus, string> = {
  started: 'تم بدء التسجيل تلقائياً',
  already_active: 'التسجيل كان يعمل بالفعل',
  stopped: 'تم إيقاف التسجيل تلقائياً',
  already_stopped: 'التسجيل كان موقفاً بالفعل',
  no_recording: 'لا يوجد تسجيل نشط لإيقافه',
  skipped: 'تم تخطي التسجيل التلقائي',
  failed: 'تعذر التسجيل التلقائي؛ استخدم الأزرار اليدوية',
};

const AUTOMATION_REASON_LABELS: Record<string, string> = {
  AGORA_CREDENTIALS_NOT_CONFIGURED: 'بيانات Agora غير مضبوطة',
  AGORA_RECORDING_CALLBACK_URL_MISSING: 'عنوان callback العام غير مضبوط',
  AGORA_RECORDING_ERROR: 'تعذر الاتصال بخدمة تسجيل Agora',
  AGORA_RECORDING_UNAVAILABLE: 'خدمة تسجيل Agora غير متاحة',
  SESSION_NOT_FOUND: 'اللقاء غير موجود',
  UNEXPECTED_ERROR: 'خطأ غير متوقع',
};

function automationReasonText(reason?: string): string {
  if (!reason) return '';
  const code = reason.split(':')[0]?.trim() ?? reason;
  return AUTOMATION_REASON_LABELS[code] ?? reason.slice(0, 120);
}

function recordingAutomationNote(recording?: RecordingAutomationResult): string | null {
  if (!recording) return null;
  if (recording.status !== 'skipped' && recording.status !== 'failed') return null;
  return `${AUTOMATION_LABELS[recording.status]} — ${automationReasonText(recording.reason)}`;
}

const RECORDING_CREDENTIALS_NOTE =
  'بيانات Agora الخاصة بالتسجيل لا تزال placeholders. حدّث `AGORA_RECORDING_CUSTOMER_ID` و`AGORA_RECORDING_CUSTOMER_SECRET` و`AGORA_APP_ID` في `.env`.';
const RECORDING_CONFIG_ERROR_NOTE =
  'أعاد الخادم خطأً في إعدادات التسجيل. راجع متغيرات `AGORA_RECORDING_*` و`AGORA_RECORDING_STORAGE_CONFIG` في `.env`.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? 'null';
  } catch {
    return String(value);
  }
}

function readErrorPayload(err: unknown): Record<string, unknown> {
  if (err instanceof ApiError) {
    return {
      code: err.code,
      message: err.message,
      ...(err.details === undefined ? {} : { details: err.details }),
    };
  }
  return { message: errorText(err) };
}

/** Looks only at error-ish fields so arbitrary Agora payloads do not trigger a false note. */
function configErrorText(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = configErrorText(item);
      if (found) return found;
    }
    return null;
  }
  if (!isRecord(value)) return null;
  for (const key of ['code', 'message', 'reason', 'error', 'details'] as const) {
    if (!(key in value)) continue;
    const found = configErrorText(value[key]);
    if (found) return found;
  }
  return null;
}

function isConfigError(value: unknown): boolean {
  const text = configErrorText(value);
  return text !== null && /AGORA_RECORDING|STORAGE_CONFIG|CONFIGURATION|configur|إعدادات|تكوين/i.test(text);
}

function recordingStatusTone(status: string): string {
  if (status === 'ACTIVE' || status === 'started') return 'success';
  if (status === 'STOPPED' || status === 'stopped' || status === 'already_stopped') return 'neutral';
  return 'warning';
}

type FormState = {
  schoolId: string;
  courseId: string;
  instructorId: string;
  scheduledAt: string;
  deliverySource: LiveDeliverySource;
  deliveryException: boolean;
};

export function LivePage({ initialAction, onActionConsumed }: PageActionProps) {
  const { me, session: authSession } = useAuth();
  const { schools } = useSchoolOptions();
  const { courses } = useCourseOptions();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [result, setResult] = useState<Paginated<LiveSession>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1,
  });
  const [calendarResult, setCalendarResult] = useState<Paginated<LiveSession>>({
    items: [], total: 0, page: 1, pageSize: 100, totalPages: 1,
  });
  const [view, setView] = useState<'list' | 'calendar'>('list');
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = useState(() => dateKey(new Date()));
  const [filterSchool, setFilterSchool] = useState('');
  const [members, setMembers] = useState<Member[]>([]);
  const [platformInstructors, setPlatformInstructors] = useState<PlatformInstructor[]>([]);
  const [instructorsError, setInstructorsError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [token, setToken] = useState<RtcToken | null>(null);
  const [playback, setPlayback] = useState<{ title: string; source: LivePlaybackSource } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recordingBusy, setRecordingBusy] = useState<string | null>(null);
  const [recordingView, setRecordingView] = useState<{ title: string; result: unknown } | null>(null);
  const [form, setForm] = useState<FormState>({
    schoolId: '',
    courseId: '',
    instructorId: '',
    scheduledAt: '',
    deliverySource: 'PLATFORM',
    deliveryException: false,
  });

  const sessionQuery = useCallback((targetPage: number, size: number) => {
    const params = new URLSearchParams({ page: String(targetPage), pageSize: String(size) });
    if (filterSchool) params.set('schoolId', filterSchool);
    return params;
  }, [filterSchool]);

  const load = useCallback((targetPage = page) => {
    api<Paginated<LiveSession>>(`/live/sessions?${sessionQuery(targetPage, pageSize).toString()}`)
      .then((data) => {
        setResult(data);
        setError(null);
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, [page, pageSize, sessionQuery]);

  const loadCalendar = useCallback(() => {
    api<Paginated<LiveSession>>(`/live/sessions?${sessionQuery(1, 100).toString()}`)
      .then((data) => setCalendarResult(data))
      .catch((err: unknown) => setError(errorText(err)));
  }, [sessionQuery]);

  useEffect(() => {
    load();
    loadCalendar();
  }, [load, loadCalendar]);

  useEffect(() => {
    setPage(1);
  }, [filterSchool]);

  useEffect(() => {
    if (!form.schoolId) {
      setMembers([]);
      return;
    }
    api<Paginated<Member>>(`/schools/${form.schoolId}/members?pageSize=100`)
      .then((data) => setMembers(data.items))
      .catch(() => setMembers([]));
  }, [form.schoolId]);

  useEffect(() => {
    api<PlatformInstructor[]>('/live/instructors')
      .then((rows) => {
        setPlatformInstructors(rows);
        setInstructorsError(null);
      })
      .catch((err: unknown) => {
        setPlatformInstructors([]);
        setInstructorsError(errorText(err));
      });
  }, []);

  const schoolTrainers = members.filter(
    (member) =>
      member.status === 'ACTIVE' &&
      (member.role === 'SCHOOL_TEACHER' || member.role === 'SCHOOL_ADMIN'),
  );

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setCreateError(null);
    try {
      await api<LiveSession>('/live/sessions', {
        method: 'POST',
        body: {
          schoolId: form.schoolId || undefined,
          courseId: form.courseId,
          instructorId: form.instructorId,
          scheduledAt: new Date(form.scheduledAt).toISOString(),
          deliverySource: form.deliverySource,
          deliveryException: form.deliveryException,
          visibleSchoolIds: [],
        },
      });
      setShowCreate(false);
      setNotice('تم إنشاء اللقاء');
      setPage(1);
      load(1);
      loadCalendar();
    } catch (err) {
      setCreateError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const openCreate = () => {
    setForm({
      schoolId: schools[0]?.id ?? '',
      courseId: courses[0]?.id ?? '',
      instructorId: '',
      scheduledAt: '',
      deliverySource: 'PLATFORM',
      deliveryException: false,
    });
    setCreateError(null);
    setShowCreate(true);
  };

  useEffect(() => {
    if (initialAction === 'create-live') {
      openCreate();
      onActionConsumed?.();
    }
    // `openCreate` is recreated on every render; only the incoming action should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAction, onActionConsumed]);

  const changeStatus = async (session: LiveSession, action: 'start' | 'end') => {
    try {
      const updated = await api<LiveSession>(`/live/sessions/${session.id}/${action}`, {
        method: 'POST',
      });
      setError(recordingAutomationNote(updated.recording));
      setNotice(action === 'start' ? 'تم بدء اللقاء' : 'تم إنهاء اللقاء');
      load();
      loadCalendar();
    } catch (err) {
      setError(errorText(err));
    }
  };

  const getToken = async (session: LiveSession) => {
    try {
      setToken(await api<RtcToken>(`/live/sessions/${session.id}/token`, { method: 'POST' }));
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const watchSession = async (session: LiveSession) => {
    try {
      const source = await api<LivePlaybackSource>(`/live/sessions/${session.id}/playback`);
      if (!source.url) {
        setNotice('لم يتم ضبط رابط المشاهدة لهذا اللقاء على السيرفر بعد.');
        setPlayback(null);
        return;
      }
      setPlayback({
        title: session.course?.title ?? 'لقاء مباشر',
        source,
      });
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  };

  /** Mirrors recording-control.service.ts loadSession(); the server still enforces auth. */
  const canManage = (session: LiveSession): boolean => {
    if (me) {
      return (
        me.globalRole === 'PLATFORM_OWNER' ||
        me.id === session.instructorId ||
        me.memberships.some(
          (membership) =>
            membership.schoolId === session.schoolId && membership.role === 'SCHOOL_ADMIN',
        )
      );
    }
    return (
      authSession?.user.globalRole === 'PLATFORM_OWNER' ||
      authSession?.user.id === session.instructorId ||
      (authSession?.user.schoolId === session.schoolId &&
        authSession?.user.schoolRole === 'SCHOOL_ADMIN')
    );
  };

  const runRecordingAction = async (session: LiveSession, action: RecordingAction) => {
    setRecordingBusy(`${session.id}:${action}`);
    setError(null);
    try {
      const result = await api<RecordingStartResult | RecordingStopResult | RecordingStatusResult>(
        `/live/sessions/${session.id}/recording/${action}`,
        { method: action === 'status' ? 'GET' : 'POST' },
      );
      setRecordingView({ title: RECORDING_TITLES[action], result });
    } catch (err) {
      setRecordingView({
        title: RECORDING_TITLES[action],
        result: { error: readErrorPayload(err) },
      });
    } finally {
      setRecordingBusy(null);
    }
  };

  // Treat any unexpected payload shape as an empty object so the modal cannot crash.
  const resultData = recordingView && isRecord(recordingView.result) ? recordingView.result : null;
  const recordingStatus =
    resultData && typeof resultData.status === 'string' ? resultData.status : null;
  const credentialsConfigured =
    resultData && typeof resultData.credentialsConfigured === 'boolean'
      ? resultData.credentialsConfigured
      : null;
  const configError = recordingView ? isConfigError(recordingView.result) : false;

  const sessions = result.items;
  const sortedSessions = useMemo(
    () => [...calendarResult.items].sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime()),
    [calendarResult.items],
  );
  const selectedSessions = sortedSessions.filter(
    (session) => dateKey(new Date(session.scheduledAt)) === selectedDay,
  );
  const now = Date.now();
  const upcomingSessions: LiveSession[] = [];
  const pastSessions: LiveSession[] = [];
  for (const session of sortedSessions) {
    const upcoming = new Date(session.scheduledAt).getTime() >= now || session.status === 'LIVE';
    (upcoming ? upcomingSessions : pastSessions).push(session);
  }
  pastSessions.reverse();

  const shiftMonth = (delta: number) => {
    const next = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + delta, 1);
    setCalendarMonth(next);
    setSelectedDay(dateKey(next));
  };
  const goToday = () => {
    const today = new Date();
    setCalendarMonth(new Date(today.getFullYear(), today.getMonth(), 1));
    setSelectedDay(dateKey(today));
  };
  const selectDay = (day: string) => {
    setSelectedDay(day);
    const [year, month] = day.split('-').map(Number);
    if (year !== calendarMonth.getFullYear() || month - 1 !== calendarMonth.getMonth()) {
      setCalendarMonth(new Date(year, month - 1, 1));
    }
  };

  const scheduleRow = (session: LiveSession, withDate: boolean) => (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
      <div className="min-w-0">
        <div className="row wrap">
          <strong className="text-sm">{session.course?.title ?? 'لقاء'}</strong>
          <Badge tone={STATUS_TONE[session.status]}>{LIVE_STATUS_LABELS[session.status]}</Badge>
        </div>
        <p className="muted mt-1 text-xs">
          {withDate ? formatDate(session.scheduledAt) : formatTime(session.scheduledAt)} ·{' '}
          {session.instructor?.name ?? '—'}
          {session.school ? ` · ${session.school.name}` : ''}
        </p>
      </div>
      <div className="row wrap">
        {session.status === 'SCHEDULED' && (
          <Button type="button" size="sm" onClick={() => void changeStatus(session, 'start')}>بدء</Button>
        )}
        {session.status === 'LIVE' && (
          <Button type="button" size="sm" onClick={() => void changeStatus(session, 'end')}>إنهاء</Button>
        )}
        {(session.status === 'LIVE' || session.status === 'ENDED') && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title="مشاهدة"
            aria-label="مشاهدة"
            onClick={() => void watchSession(session)}
          >
            <Eye className="size-4" aria-hidden />
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <h1>اللقاءات</h1>
          <p className="muted">
            اللقاءات تخضع لنمط تسليم المدرسة، وتتطلب ترخيصاً فعّالاً للدورة. التسجيل يبدأ تلقائياً عند
            بدء اللقاء ويتوقف عند إنهائه؛ الأزرار اليدوية للطوارئ فقط.
          </p>
        </div>
        <Button
          type="button"
          onClick={openCreate}
        >
          <Plus className="size-4" aria-hidden />
          لقاء جديد
        </Button>
      </div>

      <SuccessBanner message={notice} />
      <ErrorBanner error={error} />

      <div className="filter-bar">
        <Field label="المدرسة">
          <SearchableSelect
            clearable
            label="المدرسة"
            placeholder="كل المدارس"
            searchPlaceholder="ابحث عن مدرسة"
            emptyMessage="لا توجد مدارس"
            value={filterSchool}
            onValueChange={setFilterSchool}
            options={schools.map((school) => ({
              value: school.id,
              label: school.name,
            }))}
          />
        </Field>
      </div>

      <div className="max-w-xs">
        <SegmentedToggle<'list' | 'calendar'>
          value={view}
          onChange={setView}
          label="طريقة عرض اللقاءات"
          options={[
            { value: 'list', label: 'القائمة' },
            { value: 'calendar', label: 'الجدول' },
          ]}
        />
      </div>

      {view === 'list' ? (
      <Card title="اللقاءات" subtitle={`${result.total} لقاء`}>
        {sessions.length === 0 ? (
          <Empty>لا توجد لقاءات.</Empty>
        ) : (
          <div className="table-wrap">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>الدورة</TableHead>
                  <TableHead>المدرسة</TableHead>
                  <TableHead>المحاضر</TableHead>
                  <TableHead>المصدر</TableHead>
                  <TableHead>الموعد</TableHead>
                  <TableHead>الحالة</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sessions.map((session) => (
                  <TableRow key={session.id}>
                    <TableCell>{session.course?.title ?? '—'}</TableCell>
                    <TableCell>{session.school?.name ?? '—'}</TableCell>
                    <TableCell>{session.instructor?.name ?? session.instructorId}</TableCell>
                    <TableCell>
                      <div className="row wrap">
                        <Badge tone={session.deliverySource === 'PLATFORM' ? 'info' : 'success'}>
                          {session.deliverySource === 'PLATFORM' ? 'المنصة' : 'المدرسة'}
                        </Badge>
                        {session.deliveryException && <Badge tone="warning">استثناء</Badge>}
                      </div>
                    </TableCell>
                    <TableCell>{formatDate(session.scheduledAt)}</TableCell>
                    <TableCell><Badge tone={STATUS_TONE[session.status]}>{LIVE_STATUS_LABELS[session.status]}</Badge></TableCell>
                    <TableCell>
                      <div className="row wrap">
                        {(session.status === 'SCHEDULED' || session.status === 'LIVE') && (
                          <>
                            {session.status === 'SCHEDULED' && (
                              <Button type="button" size="sm" onClick={() => void changeStatus(session, 'start')}>
                                بدء
                              </Button>
                            )}
                            {session.status === 'LIVE' && (
                              <Button type="button" size="sm" onClick={() => void changeStatus(session, 'end')}>
                                إنهاء
                              </Button>
                            )}
                            <Button type="button" variant="ghost" size="sm" onClick={() => void getToken(session)}>
                              توكن الانضمام
                            </Button>
                          </>
                        )}
                        {(session.status === 'LIVE' || session.status === 'ENDED') && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title="مشاهدة"
                            aria-label="مشاهدة"
                            onClick={() => void watchSession(session)}
                          >
                            <Eye className="size-4" aria-hidden />
                          </Button>
                        )}
                        {canManage(session) && (
                          <>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              title="بدء التسجيل"
                              aria-label="بدء التسجيل"
                              disabled={recordingBusy !== null}
                              onClick={() => void runRecordingAction(session, 'start')}
                            >
                              <Play className="size-4" aria-hidden />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              title="إيقاف التسجيل"
                              aria-label="إيقاف التسجيل"
                              disabled={recordingBusy !== null}
                              onClick={() => void runRecordingAction(session, 'stop')}
                            >
                              <Square className="size-4" aria-hidden />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              title="حالة التسجيل"
                              aria-label="حالة التسجيل"
                              disabled={recordingBusy !== null}
                              onClick={() => void runRecordingAction(session, 'status')}
                            >
                              <Activity className="size-4" aria-hidden />
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <Pagination
          {...result}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      </Card>
      ) : (
        <>
          <Card
            title="جدول اللقاءات"
            subtitle={monthTitle(calendarMonth)}
            actions={
              <>
                <Button type="button" variant="outline" size="sm" onClick={() => shiftMonth(-1)}>الشهر السابق</Button>
                <Button type="button" variant="outline" size="sm" onClick={goToday}>اليوم</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => shiftMonth(1)}>الشهر التالي</Button>
              </>
            }
          >
            <LiveCalendar
              month={calendarMonth}
              selectedDay={selectedDay}
              sessions={calendarResult.items}
              onSelectDay={selectDay}
            />
            <div className="mt-4 space-y-2 border-t pt-4">
              <h3 className="text-sm font-semibold">لقاءات {dayLabel(selectedDay)}</h3>
              {selectedSessions.length === 0 ? (
                <Empty>لا توجد لقاءات في هذا اليوم.</Empty>
              ) : (
                selectedSessions.map((session) => <div key={session.id}>{scheduleRow(session, false)}</div>)
              )}
            </div>
          </Card>

          <Card title="اللقاءات القادمة" subtitle="مرتّبة حسب الموعد">
            {upcomingSessions.length === 0 ? (
              <Empty>لا توجد لقاءات قادمة.</Empty>
            ) : (
              <div className="space-y-2">
                {upcomingSessions.map((session) => <div key={session.id}>{scheduleRow(session, true)}</div>)}
              </div>
            )}
          </Card>

          <Card title="اللقاءات السابقة" subtitle="الأحدث أولاً">
            {pastSessions.length === 0 ? (
              <Empty>لا توجد لقاءات سابقة.</Empty>
            ) : (
              <div className="space-y-2">
                {pastSessions.map((session) => <div key={session.id}>{scheduleRow(session, true)}</div>)}
              </div>
            )}
          </Card>
        </>
      )}

      {showCreate && (
        <Modal title="لقاء جديد" onClose={() => setShowCreate(false)} wide>
          <form className="form-grid" onSubmit={(event) => void create(event)}>
            <Field label="المدرسة">
              <SearchableSelect
                required
                label="المدرسة"
                placeholder="اختر مدرسة"
                searchPlaceholder="ابحث عن مدرسة"
                emptyMessage="لا توجد مدارس"
                value={form.schoolId}
                onValueChange={(schoolId) => setForm({ ...form, schoolId, instructorId: '' })}
                options={schools.map((school) => ({
                  value: school.id,
                  label: school.name,
                }))}
              />
            </Field>
            <Field label="الدورة">
              <SearchableSelect
                required
                label="الدورة"
                placeholder="اختر دورة"
                searchPlaceholder="ابحث عن دورة"
                emptyMessage="لا توجد دورات"
                value={form.courseId}
                onValueChange={(courseId) => setForm({ ...form, courseId })}
                options={courses.map((course) => ({
                  value: course.id,
                  label: course.name,
                }))}
              />
            </Field>
            <div className="mb-3 flex flex-col gap-1.5">
              <span className="text-sm font-medium leading-none">نوع المحاضر</span>
              <SegmentedToggle<LiveDeliverySource>
                value={form.deliverySource}
                onChange={(value) => setForm({ ...form, deliverySource: value, instructorId: '' })}
                label="نوع المحاضر"
                options={[
                  { value: 'PLATFORM', label: 'مدرسو المنصة' },
                  { value: 'SCHOOL', label: 'معلمو المدرسة' },
                ]}
              />
            </div>
            {form.deliverySource === 'SCHOOL' ? (
              <Field
                label="المحاضر من المدرسة"
                hint="يظهر معلمو المدرسة النشطون فقط؛ اختر واحداً من القائمة"
              >
                <SearchableSelect
                  required
                  label="المحاضر من المدرسة"
                  placeholder="اختر معلماً"
                  searchPlaceholder="ابحث عن معلم"
                  emptyMessage={form.schoolId ? 'لا يوجد معلمون نشطون في هذه المدرسة.' : 'اختر مدرسة أولاً.'}
                  value={form.instructorId}
                  onValueChange={(instructorId) => setForm({ ...form, instructorId })}
                  options={schoolTrainers.map((member) => ({
                    value: member.user.id,
                    label: `${member.user.name} — ${member.user.email}`,
                  }))}
                />
                {schoolTrainers.length === 0 && (
                  <span className="text-xs text-muted-foreground">
                    {form.schoolId ? 'لا يوجد معلمون نشطون في هذه المدرسة.' : 'اختر مدرسة أولاً.'}
                  </span>
                )}
              </Field>
            ) : (
              <Field
                label="المحاضر من المنصة"
                hint="اختر من طاقم المنصة؛ لا حاجة لإدخال أي معرّف يدوياً"
              >
                <SearchableSelect
                  required
                  label="المحاضر من المنصة"
                  placeholder="اختر مدرساً"
                  searchPlaceholder="ابحث عن مدرس"
                  emptyMessage={instructorsError ? 'تعذر تحميل مدرسي المنصة.' : 'لا يوجد مدرسون في المنصة بعد.'}
                  value={form.instructorId}
                  onValueChange={(instructorId) => setForm({ ...form, instructorId })}
                  options={platformInstructors.map((instructor) => ({
                    value: instructor.id,
                    label: `${instructor.name} — ${instructor.email}`,
                  }))}
                />
                {instructorsError && (
                  <span className="text-xs text-destructive">
                    تعذر تحميل مدرسي المنصة: {instructorsError}
                  </span>
                )}
                {!instructorsError && platformInstructors.length === 0 && (
                  <span className="text-xs text-muted-foreground">لا يوجد مدرسون في المنصة بعد.</span>
                )}
              </Field>
            )}
            <Field
              label="الموعد"
              hint="يحجز اللقاء ساعة كاملة؛ لا يمكن تعارض موعده مع لقاء آخر للمحاضر أو للمدرسة."
            >
              <Input
                required
                type="datetime-local"
                value={form.scheduledAt}
                onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })}
              />
            </Field>
            <ErrorBanner error={createError} />
            <Field label="استثناء لنمط المدرسة" hint="لأدمن المدرسة أو مدير المنصة فقط">
              <Input
                type="checkbox"
                checked={form.deliveryException}
                onChange={(e) => setForm({ ...form, deliveryException: e.target.checked })}
              />
            </Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setShowCreate(false)}>إلغاء</Button>
              <Button type="submit"  disabled={busy}>إنشاء</Button>
            </div>
          </form>
        </Modal>
      )}

      {token && (
        <Modal title="بيانات الانضمام" onClose={() => setToken(null)}>
          {!token.credentialsConfigured && (
            <ErrorBanner error="بيانات Agora لا تزال placeholders. حدّث `AGORA_APP_ID` و`AGORA_APP_CERTIFICATE` في `.env`." />
          )}
          <div className="kv-list">
            <div><span className="muted">الدور</span><strong>{token.role === 'publisher' ? 'محاضر' : 'مشاهد'}</strong></div>
            <div><span className="muted">ينتهي في</span><strong>{formatDate(token.expiresAt)}</strong></div>
          </div>
          <p className="muted">
            يتم تسليم بيانات الدخول إلى التطبيق تلقائياً من الخادم ولا تظهر هنا؛ لا حاجة لإدخال أو نسخ أي توكن أو معرّف يدوياً.
          </p>
          <div className="form-actions">
            <Button type="button" variant="ghost" onClick={() => setToken(null)}>
              إغلاق
            </Button>
          </div>
        </Modal>
      )}

      {playback?.source.url && (
        <Modal
          title={playback.source.kind === 'LIVE' ? 'مشاهدة البث المباشر' : 'مشاهدة تسجيل اللقاء'}
          onClose={() => setPlayback(null)}
          wide
        >
          <VideoPlayer
            src={playback.source.url}
            live={playback.source.kind === 'LIVE'}
            title={playback.title}
          />
          <div className="form-actions">
            <Button type="button" variant="ghost" onClick={() => setPlayback(null)}>
              إغلاق
            </Button>
          </div>
        </Modal>
      )}

      {recordingView && (
        <Modal title={recordingView.title} onClose={() => setRecordingView(null)} wide>
          <div className="row wrap">
            {recordingStatus && (
              <Badge tone={recordingStatusTone(recordingStatus)}>{recordingStatus}</Badge>
            )}
            {credentialsConfigured !== null && (
              <Badge tone={credentialsConfigured ? 'success' : 'danger'}>
                {credentialsConfigured ? 'بيانات التسجيل مضبوطة' : 'بيانات التسجيل غير مضبوطة'}
              </Badge>
            )}
          </div>
          {credentialsConfigured === false && <ErrorBanner error={RECORDING_CREDENTIALS_NOTE} />}
          {configError && <ErrorBanner error={RECORDING_CONFIG_ERROR_NOTE} />}
          <Card title="استجابة الخادم" subtitle="النتيجة كما عادت من الخادم (JSON)">
            <Field label="النتيجة">
              <Textarea
                dir="ltr"
                readOnly
                rows={10}
                value={formatJson(recordingView.result)}
                onFocus={(e) => e.target.select()}
              />
            </Field>
          </Card>
          <div className="form-actions">
            <Button type="button" variant="ghost" onClick={() => setRecordingView(null)}>
              إغلاق
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
