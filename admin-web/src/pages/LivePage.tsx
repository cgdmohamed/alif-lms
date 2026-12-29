import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Settings2 } from 'lucide-react';
import { api, courseRunsApi, formatDate, formatTime } from '../api/client';
import { fetchAllPages } from '../api/pagination';
import { canManageLiveSession } from '../api/live';
import { useAuth } from '../auth/AuthProvider';
import type { PageActionProps } from '../components/Layout';
import { useCourseOptions, useSchoolOptions } from '../api/hooks';
import type { BulkLiveScheduleResult, CourseRunSummary, LiveDeliverySource, LiveSession, Member, Paginated, PlatformInstructor } from '../api/types';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { dateKey, dayLabel, LiveCalendar, monthTitle } from '../components/LiveCalendar';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge, Button, Card, Empty, ErrorBanner, errorText, Field, Input, Modal, Pagination, SearchableSelect, SegmentedToggle, SuccessBanner, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui';
import { StatusBadge } from '../components/StatusBadge';

type SessionAudience = { courseRunId: string; visibleToIndividuals: boolean };

type FormState = SessionAudience & {
  schoolId: string;
  courseId: string;
  instructorId: string;
  scheduledAt: string;
  durationMinutes: string;
  deliverySource: LiveDeliverySource;
  deliveryException: boolean;
};

type BulkFormState = Omit<FormState, 'scheduledAt' | 'deliveryException'> & {
  slots: string[];
};

/** datetime-local inputs need local wall-clock time, while the API carries ISO UTC. */
function toLocalInput(iso: string): string {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function SessionAudienceFields({
  schoolId, courseId, value, onChange, canShareWithIndividuals,
}: {
  schoolId: string;
  courseId: string;
  value: SessionAudience;
  onChange: (value: SessionAudience) => void;
  canShareWithIndividuals: boolean;
}) {
  const [runs, setRuns] = useState<CourseRunSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!schoolId || !courseId) return;
    let current = true;
    setLoading(true);
    void fetchAllPages((page) => courseRunsApi.list(schoolId, { courseId, page, pageSize: 100 }))
      .then((items) => { if (current) setRuns(items); })
      .catch((err) => { if (current) setError(errorText(err)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [schoolId, courseId]);
  const options = runs
    .filter((run) => run.status !== 'CANCELLED' || run.id === value.courseRunId)
    .map((run) => ({ value: run.id, label: run.name, hint: run.leadInstructor.name }));
  if (value.courseRunId && !options.some((option) => option.value === value.courseRunId)) {
    options.push({ value: value.courseRunId, label: 'المجموعة الحالية', hint: '' });
  }
  return (
    <>
      <Field label="المجموعة التدريبية (اختياري)" hint={error ?? 'يقتصر دخول الطلاب على أعضاء المجموعة الذين لديهم وصول للدورة.'}>
        <SearchableSelect
          value={value.courseRunId}
          options={options}
          placeholder="بدون مجموعة"
          disabled={!schoolId || !courseId || loading || Boolean(error)}
          clearable
          onValueChange={(courseRunId) => onChange({
            courseRunId,
            visibleToIndividuals: !courseRunId && value.visibleToIndividuals,
          })}
        />
      </Field>
      {canShareWithIndividuals && !value.courseRunId && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={value.visibleToIndividuals}
            onChange={(event) => onChange({ ...value, visibleToIndividuals: event.target.checked })}
          />
          إتاحة اللقاء للأفراد الذين لديهم وصول للدورة
        </label>
      )}
    </>
  );
}

type LivePageProps = PageActionProps & {
  onManage?: (session: LiveSession) => void;
};

export function LivePage({ initialAction, onActionConsumed, onManage }: LivePageProps) {
  const { me, session: authSession } = useAuth();
  const canShareWithIndividuals = (me?.globalRole ?? authSession?.user.globalRole) === 'PLATFORM_OWNER';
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
  const [calendarPage, setCalendarPage] = useState(1);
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
  const [error, setError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<FormState>({
    schoolId: '',
    courseId: '',
    courseRunId: '',
    visibleToIndividuals: false,
    instructorId: '',
    scheduledAt: '',
    durationMinutes: '60',
    deliverySource: 'PLATFORM',
    deliveryException: false,
  });
  const [showBulk, setShowBulk] = useState(false);
  const [bulkForm, setBulkForm] = useState<BulkFormState>({
    schoolId: '',
    courseId: '',
    courseRunId: '',
    visibleToIndividuals: false,
    instructorId: '',
    durationMinutes: '60',
    deliverySource: 'PLATFORM',
    slots: ['', ''],
  });
  const [bulkMembers, setBulkMembers] = useState<Member[]>([]);
  const [bulkResult, setBulkResult] = useState<BulkLiveScheduleResult | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [editing, setEditing] = useState<LiveSession | null>(null);
  const [editForm, setEditForm] = useState({ scheduledAt: '', durationMinutes: '60', courseRunId: '', visibleToIndividuals: false });
  const [editError, setEditError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<LiveSession | null>(null);
  const [cancelReason, setCancelReason] = useState('');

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

  const loadCalendar = useCallback((targetPage = calendarPage) => {
    api<Paginated<LiveSession>>(`/live/sessions?${sessionQuery(targetPage, 100).toString()}`)
      .then((data) => setCalendarResult(data))
      .catch((err: unknown) => setError(errorText(err)));
  }, [calendarPage, sessionQuery]);

  useEffect(() => {
    load();
    loadCalendar();
  }, [load, loadCalendar]);

  useEffect(() => {
    setPage(1);
    setCalendarPage(1);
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
    if (!showBulk || !bulkForm.schoolId) {
      setBulkMembers([]);
      return;
    }
    api<Paginated<Member>>(`/schools/${bulkForm.schoolId}/members?pageSize=100`)
      .then((data) => setBulkMembers(data.items))
      .catch(() => setBulkMembers([]));
  }, [showBulk, bulkForm.schoolId]);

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
          courseRunId: form.courseRunId || undefined,
          visibleToIndividuals: form.visibleToIndividuals,
          instructorId: form.instructorId,
          scheduledAt: new Date(form.scheduledAt).toISOString(),
          durationMinutes: Number(form.durationMinutes),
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
      courseRunId: '',
      visibleToIndividuals: false,
      instructorId: '',
      scheduledAt: '',
      durationMinutes: '60',
      deliverySource: 'PLATFORM',
      deliveryException: false,
    });
    setCreateError(null);
    setShowCreate(true);
  };

  const refresh = () => {
    setPage(1);
    load(1);
    loadCalendar();
  };

  const bulkTrainers = bulkMembers.filter(
    (member) =>
      member.status === 'ACTIVE' &&
      (member.role === 'SCHOOL_TEACHER' || member.role === 'SCHOOL_ADMIN'),
  );

  const openBulk = () => {
    setBulkForm({
      schoolId: schools[0]?.id ?? '',
      courseId: courses[0]?.id ?? '',
      courseRunId: '',
      visibleToIndividuals: false,
      instructorId: '',
      durationMinutes: '60',
      deliverySource: 'PLATFORM',
      slots: ['', ''],
    });
    setBulkResult(null);
    setBulkError(null);
    setShowBulk(true);
  };

  const submitBulk = async (event: FormEvent) => {
    event.preventDefault();
    const slots = bulkForm.slots.map((slot) => slot.trim()).filter(Boolean);
    if (slots.length === 0) {
      setBulkError('أضف موعداً واحداً على الأقل.');
      return;
    }
    setBusy(true);
    setBulkError(null);
    setBulkResult(null);
    try {
      const result = await api<BulkLiveScheduleResult>('/live/sessions/bulk', {
        method: 'POST',
        body: {
          sessions: slots.map((slot) => ({
            schoolId: bulkForm.schoolId || undefined,
            courseId: bulkForm.courseId,
            courseRunId: bulkForm.courseRunId || undefined,
            visibleToIndividuals: bulkForm.visibleToIndividuals,
            instructorId: bulkForm.instructorId,
            scheduledAt: new Date(slot).toISOString(),
            durationMinutes: Number(bulkForm.durationMinutes),
            deliverySource: bulkForm.deliverySource,
            deliveryException: false,
            visibleSchoolIds: [],
          })),
        },
      });
      setBulkResult(result);
      if (result.committed) {
        setNotice(`تمت جدولة ${result.succeeded} لقاءات.`);
        setShowBulk(false);
        refresh();
      }
    } catch (err) {
      setBulkError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const openEdit = (session: LiveSession) => {
    setEditing(session);
    setEditForm({
      scheduledAt: toLocalInput(session.scheduledAt),
      durationMinutes: String(session.durationMinutes ?? 60),
      courseRunId: session.courseRunId ?? '',
      visibleToIndividuals: session.visibleToIndividuals ?? false,
    });
    setEditError(null);
  };

  const saveEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    setBusy(true);
    setEditError(null);
    try {
      await api<LiveSession>(`/live/sessions/${editing.id}`, {
        method: 'PATCH',
        body: {
          scheduledAt: new Date(editForm.scheduledAt).toISOString(),
          durationMinutes: Number(editForm.durationMinutes),
          ...(editing.status === 'SCHEDULED' ? { courseRunId: editForm.courseRunId || null } : {}),
          ...(editing.status === 'SCHEDULED' && canShareWithIndividuals ? { visibleToIndividuals: editForm.visibleToIndividuals } : {}),
        },
      });
      setEditing(null);
      setNotice('تم تحديث موعد اللقاء');
      refresh();
    } catch (err) {
      setEditError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const confirmCancel = async () => {
    if (!cancelling) return;
    setBusy(true);
    try {
      await api<LiveSession>(`/live/sessions/${cancelling.id}/cancel`, {
        method: 'POST',
        body: cancelReason.trim() ? { reason: cancelReason.trim() } : {},
      });
      setCancelling(null);
      setCancelReason('');
      setNotice('تم إلغاء اللقاء');
      refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (initialAction === 'create-live') {
      openCreate();
      onActionConsumed?.();
    }
    // `openCreate` is recreated on every render; only the incoming action should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAction, onActionConsumed]);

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
          <StatusBadge status={session.status} domain="live" />
        </div>
        <p className="muted mt-1 text-xs">
          {withDate ? formatDate(session.scheduledAt) : formatTime(session.scheduledAt)} ·{' '}
          {session.durationMinutes ?? 60} د · {session.instructor?.name ?? '—'}
          {session.school ? ` · ${session.school.name}` : ''}
        </p>
        <div className="mt-1 flex items-center gap-1 text-xs">
          <span className="muted">التسجيل:</span>
          <Badge tone={session.hasRecording ? 'success' : 'neutral'}>
            {session.hasRecording ? 'متوفر' : 'غير متوفر'}
          </Badge>
        </div>
      </div>
      {onManage && canManageLiveSession(session, me, authSession) ? (
        <div className="row wrap">
          {session.status === 'SCHEDULED' || session.status === 'LIVE' ? (
            <Button type="button" size="sm" variant="outline" onClick={() => openEdit(session)}>
              تعديل الموعد
            </Button>
          ) : null}
          {session.status === 'SCHEDULED' ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setCancelling(session);
                setCancelReason('');
              }}
            >
              إلغاء
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onManage(session)}
          >
            <Settings2 className="size-4" aria-hidden />
            إدارة اللقاء
          </Button>
        </div>
      ) : null}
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
        <div className="row wrap">
          <Button type="button" variant="outline" onClick={openBulk}>
            جدولة دفعات
          </Button>
          <Button
            type="button"
            onClick={openCreate}
          >
            <Plus className="size-4" aria-hidden />
            لقاء جديد
          </Button>
        </div>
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
          <div className="table-wrap overflow-x-auto" tabIndex={0} role="region" aria-label="جدول اللقاءات">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>الدورة</TableHead>
                  <TableHead>المدرسة</TableHead>
                  <TableHead>المحاضر</TableHead>
                  <TableHead>المصدر</TableHead>
                  <TableHead>الموعد</TableHead>
                  <TableHead>المدة</TableHead>
                  <TableHead>الحالة</TableHead>
                  <TableHead>التسجيل</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sessions.map((session) => (
                  <TableRow key={session.id}>
                     <TableCell>
                       {session.course?.title ?? '—'}
                       {session.courseRun && <div className="text-xs text-muted-foreground">{session.courseRun.name}</div>}
                       {session.visibleToIndividuals && <Badge tone="info" className="mt-1">متاح للأفراد</Badge>}
                     </TableCell>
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
                    <TableCell>{session.durationMinutes ?? 60} د</TableCell>
                    <TableCell><StatusBadge status={session.status} domain="live" /></TableCell>
                    <TableCell>
                      <Badge tone={session.hasRecording ? 'success' : 'neutral'}>
                        {session.hasRecording ? 'متوفر' : 'غير متوفر'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {onManage && canManageLiveSession(session, me, authSession) ? (
                        <div className="row wrap">
                          {session.status === 'SCHEDULED' || session.status === 'LIVE' ? (
                            <Button type="button" size="sm" variant="outline" onClick={() => openEdit(session)}>
                              تعديل الموعد
                            </Button>
                          ) : null}
                          {session.status === 'SCHEDULED' ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setCancelling(session);
                                setCancelReason('');
                              }}
                            >
                              إلغاء
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => onManage(session)}
                          >
                            <Settings2 className="size-4" aria-hidden />
                            إدارة اللقاء
                          </Button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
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
          {calendarResult.total > calendarResult.items.length && (
            <Alert className="border-primary/30 bg-primary/5 text-primary">
              <AlertDescription>
                يُعرض {calendarResult.items.length} لقاء من أصل {calendarResult.total} في هذه
                الصفحة. أقسام اليوم والقادمة والسابقة مبنية على الصفحة الحالية فقط؛ تنقّل بين
                الصفحات أو استخدم تصفية المدرسة للوصول إلى بقية اللقاءات.
              </AlertDescription>
            </Alert>
          )}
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
          <Pagination {...calendarResult} onPageChange={setCalendarPage} />

          <Card title="اللقاءات القادمة" subtitle="مرتّبة حسب الموعد" size="sm">
            {upcomingSessions.length === 0 ? (
              <Empty>لا توجد لقاءات قادمة.</Empty>
            ) : (
              <div className="space-y-1.5">
                {upcomingSessions.map((session) => <div key={session.id}>{scheduleRow(session, true)}</div>)}
              </div>
            )}
          </Card>

          <Card title="اللقاءات السابقة" subtitle="الأحدث أولاً" size="sm">
            {pastSessions.length === 0 ? (
              <Empty>لا توجد لقاءات سابقة.</Empty>
            ) : (
              <div className="space-y-1.5">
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
                onValueChange={(schoolId) => setForm({ ...form, schoolId, instructorId: '', courseRunId: '', visibleToIndividuals: false })}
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
                onValueChange={(courseId) => setForm({ ...form, courseId, courseRunId: '', visibleToIndividuals: false })}
                options={courses.map((course) => ({
                  value: course.id,
                  label: course.name,
                }))}
              />
            </Field>
            <SessionAudienceFields
              key={`${form.schoolId}:${form.courseId}`}
              schoolId={form.schoolId}
              courseId={form.courseId}
              value={form}
              onChange={(audience) => setForm((current) => ({ ...current, ...audience }))}
              canShareWithIndividuals={canShareWithIndividuals}
            />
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
                hint="اختر محاضراً من القائمة."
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
              hint="اختر وقتاً لا يتداخل مع لقاء آخر للمحاضر أو للمدرسة."
            >
              <Input
                required
                type="datetime-local"
                value={form.scheduledAt}
                onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })}
              />
            </Field>
            <Field
              label="المدة (بالدقائق)"
              hint="من 5 إلى 480 دقيقة؛ الافتراضي 60 دقيقة."
            >
              <Input
                required
                type="number"
                min={5}
                max={480}
                value={form.durationMinutes}
                onChange={(e) => setForm({ ...form, durationMinutes: e.target.value })}
              />
            </Field>
            <ErrorBanner error={createError} />
            <Field label="تقديم هذا اللقاء بطريقة مختلفة" hint="لمدير المدرسة أو مدير المنصة فقط">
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

      {showBulk && (
        <Modal title="جدولة دفعات" onClose={() => setShowBulk(false)} wide>
          <form className="form-grid" onSubmit={(event) => void submitBulk(event)}>
            <Field label="المدرسة">
              <SearchableSelect
                required
                label="المدرسة"
                placeholder="اختر مدرسة"
                searchPlaceholder="ابحث عن مدرسة"
                emptyMessage="لا توجد مدارس"
                value={bulkForm.schoolId}
                onValueChange={(schoolId) => setBulkForm({ ...bulkForm, schoolId, instructorId: '', courseRunId: '', visibleToIndividuals: false })}
                options={schools.map((school) => ({ value: school.id, label: school.name }))}
              />
            </Field>
            <Field label="الدورة">
              <SearchableSelect
                required
                label="الدورة"
                placeholder="اختر دورة"
                searchPlaceholder="ابحث عن دورة"
                emptyMessage="لا توجد دورات"
                value={bulkForm.courseId}
                onValueChange={(courseId) => setBulkForm({ ...bulkForm, courseId, courseRunId: '', visibleToIndividuals: false })}
                options={courses.map((course) => ({ value: course.id, label: course.name }))}
              />
            </Field>
            <SessionAudienceFields
              key={`${bulkForm.schoolId}:${bulkForm.courseId}`}
              schoolId={bulkForm.schoolId}
              courseId={bulkForm.courseId}
              value={bulkForm}
              onChange={(audience) => setBulkForm((current) => ({ ...current, ...audience }))}
              canShareWithIndividuals={canShareWithIndividuals}
            />
            <div className="mb-3 flex flex-col gap-1.5">
              <span className="text-sm font-medium leading-none">نوع المحاضر</span>
              <SegmentedToggle<LiveDeliverySource>
                value={bulkForm.deliverySource}
                onChange={(value) => setBulkForm({ ...bulkForm, deliverySource: value, instructorId: '' })}
                label="نوع المحاضر"
                options={[
                  { value: 'PLATFORM', label: 'مدرسو المنصة' },
                  { value: 'SCHOOL', label: 'معلمو المدرسة' },
                ]}
              />
            </div>
            <Field label="المحاضر">
              <SearchableSelect
                required
                label="المحاضر"
                placeholder="اختر محاضراً"
                searchPlaceholder="ابحث عن محاضر"
                emptyMessage="لا يوجد محاضرون متاحون"
                value={bulkForm.instructorId}
                onValueChange={(instructorId) => setBulkForm({ ...bulkForm, instructorId })}
                options={bulkForm.deliverySource === 'SCHOOL'
                  ? bulkTrainers.map((member) => ({ value: member.user.id, label: member.user.name }))
                  : platformInstructors.map((instructor) => ({ value: instructor.id, label: instructor.name }))}
              />
            </Field>
            <Field label="مدة كل لقاء (بالدقائق)" hint="تُطبَّق المدة نفسها على كل موعد في الدفعة.">
              <Input
                required
                type="number"
                min={5}
                max={480}
                value={bulkForm.durationMinutes}
                onChange={(e) => setBulkForm({ ...bulkForm, durationMinutes: e.target.value })}
              />
            </Field>
            <div className="mb-3 flex flex-col gap-1.5">
              <span className="text-sm font-medium leading-none">المواعيد</span>
              {bulkForm.slots.map((slot, index) => (
                <div key={index} className="row wrap">
                  <Input
                    required
                    type="datetime-local"
                    className="min-w-[16rem] flex-1"
                    aria-label={`الموعد ${index + 1}`}
                    value={slot}
                    onChange={(e) => {
                      const slots = [...bulkForm.slots];
                      slots[index] = e.target.value;
                      setBulkForm({ ...bulkForm, slots });
                    }}
                  />
                  {bulkForm.slots.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setBulkForm({
                        ...bulkForm,
                        slots: bulkForm.slots.filter((_, row) => row !== index),
                      })}
                    >
                      إزالة
                    </Button>
                  )}
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={bulkForm.slots.length >= 50}
                onClick={() => setBulkForm({ ...bulkForm, slots: [...bulkForm.slots, ''] })}
              >
                إضافة موعد
              </Button>
            </div>
            <ErrorBanner error={bulkError} />
            {bulkResult && !bulkResult.committed && (
              <Alert className="border-destructive/30 bg-destructive/5 text-destructive">
                <AlertDescription>
                  <p>لم تُجدول أي لقاءات؛ أُلغيت الدفعة بالكامل.</p>
                  <ul className="mt-1 list-disc pr-5 text-xs">
                    {bulkResult.results.filter((row) => !row.ok).map((row) => (
                      <li key={row.index}>الصف {row.index + 1}: {row.error?.message}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            )}
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setShowBulk(false)}>إلغاء</Button>
              <Button type="submit" disabled={busy}>جدولة الكل</Button>
            </div>
          </form>
        </Modal>
      )}

      {editing && (
        <Modal title="تعديل موعد اللقاء" onClose={() => setEditing(null)}>
          <form className="form-grid" onSubmit={(event) => void saveEdit(event)}>
            <p className="muted text-xs">
              {editing.course?.title ?? 'لقاء'} · {formatDate(editing.scheduledAt)}
            </p>
            <Field label="الموعد الجديد">
              <Input
                required
                type="datetime-local"
                value={editForm.scheduledAt}
                onChange={(e) => setEditForm({ ...editForm, scheduledAt: e.target.value })}
              />
            </Field>
            <Field label="المدة (بالدقائق)" hint="من 5 إلى 480 دقيقة.">
              <Input
                required
                type="number"
                min={5}
                max={480}
                value={editForm.durationMinutes}
                onChange={(e) => setEditForm({ ...editForm, durationMinutes: e.target.value })}
              />
            </Field>
            {editing.status === 'SCHEDULED' && (
              <SessionAudienceFields
                key={editing.id}
                schoolId={editing.schoolId}
                courseId={editing.courseId}
                value={editForm}
                onChange={(audience) => setEditForm((current) => ({ ...current, ...audience }))}
                canShareWithIndividuals={canShareWithIndividuals}
              />
            )}
            <ErrorBanner error={editError} />
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>إلغاء</Button>
              <Button type="submit" disabled={busy}>حفظ</Button>
            </div>
          </form>
        </Modal>
      )}

      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(open) => {
          if (!open) {
            setCancelling(null);
            setCancelReason('');
          }
        }}
        title="إلغاء اللقاء"
        description={
          <div className="space-y-2">
            <p>سيُلغى اللقاء المحدد ويزول من جدول المحاضر والمدرسة. لا يمكن التراجع عن ذلك.</p>
            <Input
              placeholder="سبب الإلغاء (اختياري)"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
          </div>
        }
        confirmLabel="إلغاء اللقاء"
        busy={busy}
        onConfirm={() => void confirmCancel()}
      />
    </div>
  );
}
