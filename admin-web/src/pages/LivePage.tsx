import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, formatDate } from '../api/client';
import { useCourseOptions, useSchoolOptions } from '../api/hooks';
import type { LiveDeliverySource, LiveSession, LiveSessionStatus, Member, RtcToken } from '../api/types';
import { Badge, Button, Card, Empty, ErrorBanner, errorText, Field, Input, Modal, NativeSelect, SuccessBanner, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea } from '../components/ui';

const STATUS_TONE: Record<LiveSessionStatus, string> = {
  LIVE: 'danger',
  SCHEDULED: 'info',
  ENDED: 'neutral',
  CANCELLED: 'neutral',
};

type FormState = {
  schoolId: string;
  courseId: string;
  instructorId: string;
  scheduledAt: string;
  deliverySource: LiveDeliverySource;
  deliveryException: boolean;
};

export function LivePage() {
  const { schools } = useSchoolOptions();
  const { courses } = useCourseOptions();
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [filterSchool, setFilterSchool] = useState('');
  const [members, setMembers] = useState<Member[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [token, setToken] = useState<RtcToken | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<FormState>({
    schoolId: '',
    courseId: '',
    instructorId: '',
    scheduledAt: '',
    deliverySource: 'PLATFORM',
    deliveryException: false,
  });

  const load = useCallback(() => {
    const params = new URLSearchParams();
    if (filterSchool) params.set('schoolId', filterSchool);
    api<LiveSession[]>(`/live/sessions?${params.toString()}`)
      .then((rows) => {
        setSessions(rows);
        setError(null);
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, [filterSchool]);

  useEffect(load, [load]);

  useEffect(() => {
    if (!form.schoolId) {
      setMembers([]);
      return;
    }
    api<Member[]>(`/schools/${form.schoolId}/members`)
      .then(setMembers)
      .catch(() => setMembers([]));
  }, [form.schoolId]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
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
      setNotice('تم إنشاء الجلسة');
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = async (session: LiveSession, action: 'start' | 'end') => {
    try {
      await api(`/live/sessions/${session.id}/${action}`, { method: 'POST' });
      setNotice(action === 'start' ? 'تم بدء الجلسة' : 'تم إنهاء الجلسة');
      load();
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

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <h1>جلسات اللايف</h1>
          <p className="muted">الجلسات تخضع لنمط تسليم المدرسة، وتتطلب ترخيصاً فعّالاً للدورة.</p>
        </div>
        <Button
          type="button"
          
          onClick={() => {
            setForm({
              schoolId: schools[0]?.id ?? '',
              courseId: courses[0]?.id ?? '',
              instructorId: '',
              scheduledAt: '',
              deliverySource: 'PLATFORM',
              deliveryException: false,
            });
            setShowCreate(true);
          }}
        >
          جلسة جديدة
        </Button>
      </div>

      <SuccessBanner message={notice} />
      <ErrorBanner error={error} />

      <div className="filter-bar">
        <Field label="المدرسة">
          <NativeSelect value={filterSchool} onChange={(e) => setFilterSchool(e.target.value)}>
            <option value="">كل المدارس</option>
            {schools.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}
          </NativeSelect>
        </Field>
      </div>

      <Card title="الجلسات" subtitle={`${sessions.length} جلسة`}>
        {sessions.length === 0 ? (
          <Empty>لا توجد جلسات.</Empty>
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
                    <TableCell><Badge tone={STATUS_TONE[session.status]}>{session.status}</Badge></TableCell>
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
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      {showCreate && (
        <Modal title="جلسة جديدة" onClose={() => setShowCreate(false)} wide>
          <form className="form-grid" onSubmit={(event) => void create(event)}>
            <Field label="المدرسة">
              <NativeSelect required value={form.schoolId} onChange={(e) => setForm({ ...form, schoolId: e.target.value })}>
                {schools.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="الدورة">
              <NativeSelect required value={form.courseId} onChange={(e) => setForm({ ...form, courseId: e.target.value })}>
                <option value="">اختر دورة</option>
                {courses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="معرّف المحاضر" hint="اختر معلمو المدرسة أو الصق معرّف مدرس المنصة">
              <Input
                required
                dir="ltr"
                list="live-instructors"
                value={form.instructorId}
                onChange={(e) => setForm({ ...form, instructorId: e.target.value })}
              />
              <datalist id="live-instructors">
                {members
                  .filter((member) => member.role === 'SCHOOL_TEACHER' || member.role === 'SCHOOL_ADMIN')
                  .map((member) => (
                    <option key={member.user.id} value={member.user.id}>{member.user.name}</option>
                  ))}
              </datalist>
            </Field>
            <Field label="الموعد">
              <Input
                required
                type="datetime-local"
                value={form.scheduledAt}
                onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })}
              />
            </Field>
            <Field label="مصدر الجلسة">
              <NativeSelect
                value={form.deliverySource}
                onChange={(e) => setForm({ ...form, deliverySource: e.target.value as LiveDeliverySource })}
              >
                <option value="PLATFORM">مدرسو المنصة</option>
                <option value="SCHOOL">معلمو المدرسة</option>
              </NativeSelect>
            </Field>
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
        <Modal title="توكن الانضمام" onClose={() => setToken(null)}>
          {!token.credentialsConfigured && (
            <ErrorBanner error="بيانات Agora لا تزال placeholders. حدّث `AGORA_APP_ID` و`AGORA_APP_CERTIFICATE` في `.env`." />
          )}
          <div className="kv-list">
            <div><span className="muted">الدور</span><strong>{token.role === 'publisher' ? 'محاضر' : 'مشاهد'}</strong></div>
            <div><span className="muted">المعرّف الرقمي (uid)</span><strong dir="ltr">{token.uid}</strong></div>
            <div><span className="muted">القناة</span><strong dir="ltr">{token.channel}</strong></div>
            <div><span className="muted">App ID</span><strong dir="ltr">{token.appId}</strong></div>
            <div><span className="muted">ينتهي في</span><strong>{formatDate(token.expiresAt)}</strong></div>
          </div>
          <Field label="التوكن">
            <Textarea dir="ltr" readOnly rows={5} value={token.token} onFocus={(e) => e.target.select()} />
          </Field>
          <div className="form-actions">
            <Button
              type="button"
              
              onClick={() => void navigator.clipboard?.writeText(token.token)}
            >
              نسخ التوكن
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
