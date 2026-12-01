import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Pencil, Send, Trash2 } from 'lucide-react';
import { api, announcementsApi, formatDate } from '../api/client';
import type {
  AnnouncementAudience,
  AnnouncementDto,
  AnnouncementInput,
  AnnouncementPreview,
  AnnouncementStatus,
  ClassGroup,
  CourseRunSummary,
  GlobalRole,
  Paginated,
  SchoolRole,
} from '../api/types';
import { useSchoolOptions } from '../api/hooks';
import { useAuth } from '../auth/AuthProvider';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { managedSchool, ROLE_LABELS } from '../components/Layout';
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  errorText,
  Field,
  Input,
  NativeSelect,
  Pagination,
  SuccessBanner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
} from '../components/ui';
import { EmptyState, ErrorState, LoadingState, PageHeader } from '../components/system';

type ComposerState = {
  audience: AnnouncementAudience;
  title: string;
  body: string;
  schoolId: string;
  platformRole: GlobalRole | '';
  schoolRole: SchoolRole | '';
  classGroupId: string;
  courseRunId: string;
  scheduledLocal: string;
};

const EMPTY_FORM: ComposerState = {
  audience: 'SCHOOL_ALL',
  title: '',
  body: '',
  schoolId: '',
  platformRole: '',
  schoolRole: 'STUDENT',
  classGroupId: '',
  courseRunId: '',
  scheduledLocal: '',
};

const AUDIENCE_LABELS: Record<AnnouncementAudience, string> = {
  PLATFORM_ALL: 'كل مستخدمي المنصة',
  PLATFORM_ROLE: 'حسب دور المنصة',
  SCHOOL_ALL: 'كل أعضاء المدرسة',
  SCHOOL_ROLE: 'حسب دور المدرسة',
  CLASS_GROUP: 'صف دراسي',
  COURSE_RUN: 'مجموعة تدريبية',
};

const STATUS_LABELS: Record<AnnouncementStatus, string> = {
  SCHEDULED: 'مجدول',
  SENDING: 'قيد الإرسال',
  SENT: 'تم الإرسال',
  CANCELLED: 'ملغي',
};

const STATUS_TONES: Record<AnnouncementStatus, string> = {
  SCHEDULED: 'info',
  SENDING: 'warning',
  SENT: 'success',
  CANCELLED: 'neutral',
};

const PLATFORM_ROLES: GlobalRole[] = [
  'PLATFORM_OWNER',
  'PLATFORM_INSTRUCTOR',
  'PLATFORM_OPERATIONS',
  'PLATFORM_CONTENT_MANAGER',
  'PLATFORM_FINANCE',
];

const SCHOOL_ROLES: SchoolRole[] = ['SCHOOL_ADMIN', 'SCHOOL_TEACHER', 'STUDENT'];

function toLocalInput(iso: string): string {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** Arabic RTL composer and history for owner/school-admin announcements. */
export function AnnouncementsPage() {
  const { me, session } = useAuth();
  const { schools } = useSchoolOptions();
  const isOwner = Boolean(
    me?.globalRole === 'PLATFORM_OWNER' || me?.globalRoles?.includes('PLATFORM_OWNER'),
  );
  const ownSchoolId = managedSchool(me, session)?.schoolId ?? '';

  const [form, setForm] = useState<ComposerState>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [preview, setPreview] = useState<AnnouncementPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [statusFilter, setStatusFilter] = useState<AnnouncementStatus | ''>('');
  const [schoolFilter, setSchoolFilter] = useState('');
  const [result, setResult] = useState<Paginated<AnnouncementDto>>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 10,
    totalPages: 1,
  });
  const [listError, setListError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<
    { kind: 'cancel' | 'delete'; row: AnnouncementDto } | null
  >(null);

  const audienceOptions: AnnouncementAudience[] = isOwner
    ? ['PLATFORM_ALL', 'PLATFORM_ROLE', 'SCHOOL_ALL', 'SCHOOL_ROLE', 'CLASS_GROUP', 'COURSE_RUN']
    : ['SCHOOL_ALL', 'SCHOOL_ROLE', 'CLASS_GROUP', 'COURSE_RUN'];

  useEffect(() => {
    if (!isOwner && form.audience.startsWith('PLATFORM_')) {
      setForm((current) => ({ ...current, audience: 'SCHOOL_ALL' }));
    }
  }, [isOwner, form.audience]);

  useEffect(() => {
    if (!isOwner && ownSchoolId && !form.schoolId) {
      setForm((current) => ({ ...current, schoolId: ownSchoolId }));
    }
  }, [isOwner, ownSchoolId, form.schoolId]);

  const [classes, setClasses] = useState<Array<{ id: string; name: string }>>([]);
  const [runs, setRuns] = useState<Array<{ id: string; name: string }>>([]);

  useEffect(() => {
    if (!form.schoolId) return;
    if (form.audience === 'CLASS_GROUP') {
      api<Paginated<ClassGroup>>(`/schools/${form.schoolId}/classes?pageSize=100`)
        .then((data) => setClasses(data.items.map((row) => ({ id: row.id, name: row.name }))))
        .catch(() => setClasses([]));
    }
    if (form.audience === 'COURSE_RUN') {
      api<Paginated<CourseRunSummary>>(`/schools/${form.schoolId}/course-runs?pageSize=100`)
        .then((data) => setRuns(data.items.map((row) => ({ id: row.id, name: row.name }))))
        .catch(() => setRuns([]));
    }
  }, [form.schoolId, form.audience]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await announcementsApi.list({
        page,
        pageSize,
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(isOwner && schoolFilter ? { schoolId: schoolFilter } : {}),
      });
      setResult(data);
      setListError(null);
      if (data.totalPages > 0 && page > data.totalPages) setPage(data.totalPages);
    } catch (err) {
      setListError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, statusFilter, schoolFilter, isOwner]);

  useEffect(() => {
    void load();
  }, [load]);

  const setField = <K extends keyof ComposerState>(key: K, value: ComposerState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  function buildInput(): AnnouncementInput {
    const base: AnnouncementInput = {
      audience: form.audience,
      title: form.title.trim(),
      body: form.body.trim(),
    };
    if (form.audience === 'PLATFORM_ROLE' && form.platformRole) {
      return { ...base, platformRole: form.platformRole };
    }
    if (form.audience === 'SCHOOL_ALL') {
      return { ...base, schoolId: form.schoolId };
    }
    if (form.audience === 'SCHOOL_ROLE') {
      return { ...base, schoolId: form.schoolId, schoolRole: form.schoolRole || 'STUDENT' };
    }
    if (form.audience === 'CLASS_GROUP') {
      return { ...base, schoolId: form.schoolId, classGroupId: form.classGroupId };
    }
    if (form.audience === 'COURSE_RUN') {
      return { ...base, schoolId: form.schoolId, courseRunId: form.courseRunId };
    }
    return base;
  }

  async function refreshPreview() {
    setFormError(null);
    setPreview(null);
    try {
      setPreview(await announcementsApi.preview(buildInput()));
    } catch (err) {
      setFormError(errorText(err));
    }
  }

  function resetComposer() {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, schoolId: isOwner ? '' : ownSchoolId });
    setPreview(null);
    setFormError(null);
  }

  function openEdit(row: AnnouncementDto) {
    setEditingId(row.id);
    setForm({
      ...EMPTY_FORM,
      audience: row.audience,
      title: row.title,
      body: row.body,
      schoolId: row.schoolId ?? (isOwner ? '' : ownSchoolId),
      platformRole: row.platformRole ?? '',
      schoolRole: row.schoolRole ?? 'STUDENT',
      classGroupId: row.classGroupId ?? '',
      courseRunId: row.courseRunId ?? '',
      scheduledLocal: row.scheduledAt ? toLocalInput(row.scheduledAt) : '',
    });
    setPreview(null);
    setFormError(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setNotice(null);
    if (!form.title.trim() || !form.body.trim()) {
      setFormError('أدخل العنوان والنص قبل الإرسال.');
      return;
    }
    if (!form.schoolId && form.audience.startsWith('SCHOOL_')) {
      setFormError('اختر المدرسة أولاً.');
      return;
    }
    if (!isOwner && form.audience.startsWith('PLATFORM_')) {
      setFormError('الجمهور العام للمنصة مخصص لمدير المنصة.');
      return;
    }
    const input = buildInput();
    if (form.scheduledLocal) {
      input.scheduledAt = new Date(form.scheduledLocal).toISOString();
    }
    setBusy(true);
    try {
      if (editingId) {
        await announcementsApi.update(editingId, input);
        setNotice('تم تحديث الإعلان المجدول.');
      } else {
        await announcementsApi.create(input);
        setNotice(input.scheduledAt ? 'تم جدولة الإعلان.' : 'تم إرسال الإعلان.');
      }
      resetComposer();
      await load();
    } catch (err) {
      setFormError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function runPending() {
    if (!pending) return;
    setBusy(true);
    try {
      if (pending.kind === 'cancel') await announcementsApi.cancel(pending.row.id);
      else await announcementsApi.remove(pending.row.id);
      setNotice(pending.kind === 'cancel' ? 'تم إلغاء الإعلان.' : 'تم حذف الإعلان.');
      setPending(null);
      await load();
    } catch (err) {
      setFormError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const showSchoolAudience = !form.audience.startsWith('PLATFORM_');

  return (
    <div className="space-y-5">
      <PageHeader
        title="الإعلانات"
        description="إرسال إعلانات فورية أو مجدولة، ومتابعة التسليم والقراءة."
      />
      <Card
        title={editingId ? 'تعديل إعلان مجدول' : 'إعلان جديد'}
        subtitle="يُرسل الإعلان فوراً أو يُجدَّل، ويُحفظ لكل مستلم إشعار واحد قابل للقراءة."
      >
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="العنوان">
              <Input
                value={form.title}
                maxLength={200}
                onChange={(event) => setField('title', event.target.value)}
                placeholder="عنوان الإعلان"
              />
            </Field>
            <Field label="الجمهور">
              <NativeSelect
                value={form.audience}
                onChange={(event) =>
                  setField('audience', event.target.value as AnnouncementAudience)
                }
              >
                {audienceOptions.map((audience) => (
                  <option key={audience} value={audience}>
                    {AUDIENCE_LABELS[audience]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>

          <Field label="النص">
            <Textarea
              value={form.body}
              rows={4}
              maxLength={5000}
              onChange={(event) => setField('body', event.target.value)}
              placeholder="نص الإعلان"
            />
          </Field>

          <div className="grid gap-3 md:grid-cols-2">
            {showSchoolAudience && (
              <Field label="المدرسة">
                <NativeSelect
                  value={form.schoolId}
                  disabled={!isOwner}
                  onChange={(event) => setField('schoolId', event.target.value)}
                >
                  <option value="">اختر المدرسة</option>
                  {schools.map((school) => (
                    <option key={school.id} value={school.id}>
                      {school.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            )}
            {form.audience === 'PLATFORM_ROLE' && (
              <Field label="دور المنصة">
                <NativeSelect
                  value={form.platformRole}
                  onChange={(event) => setField('platformRole', event.target.value as GlobalRole)}
                >
                  <option value="">اختر الدور</option>
                  {PLATFORM_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {ROLE_LABELS[role] ?? role}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            )}
            {form.audience === 'SCHOOL_ROLE' && (
              <Field label="دور المدرسة">
                <NativeSelect
                  value={form.schoolRole}
                  onChange={(event) => setField('schoolRole', event.target.value as SchoolRole)}
                >
                  {SCHOOL_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            )}
            {form.audience === 'CLASS_GROUP' && (
              <Field label="الصف">
                <NativeSelect
                  value={form.classGroupId}
                  onChange={(event) => setField('classGroupId', event.target.value)}
                >
                  <option value="">اختر الصف</option>
                  {classes.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            )}
            {form.audience === 'COURSE_RUN' && (
              <Field label="المجموعة التدريبية">
                <NativeSelect
                  value={form.courseRunId}
                  onChange={(event) => setField('courseRunId', event.target.value)}
                >
                  <option value="">اختر المجموعة</option>
                  {runs.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            )}
            <Field label="موعد الإرسال (اختياري)" hint="اتركه فارغاً للإرسال الفوري.">
              <Input
                type="datetime-local"
                value={form.scheduledLocal}
                onChange={(event) => setField('scheduledLocal', event.target.value)}
              />
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" onClick={() => void refreshPreview()}>
              معاينة المستلمين
            </Button>
            <Button type="submit" disabled={busy}>
              <Send />
              {editingId ? 'حفظ التعديلات' : form.scheduledLocal ? 'جدولة الإعلان' : 'إرسال فوري'}
            </Button>
            {editingId && (
              <Button type="button" variant="ghost" onClick={resetComposer}>
                إلغاء التعديل
              </Button>
            )}
          </div>

          {preview && (
            <p className="rounded-lg bg-muted/50 p-3 text-sm">
              {preview.audienceLabel}: <strong>{preview.count}</strong> مستلم.
              {preview.sample.length > 0 &&
                ` منهم: ${preview.sample.map((item) => item.name).join('، ')}`}
            </p>
          )}
          <ErrorBanner error={formError} />
          <SuccessBanner message={notice} />
        </form>
      </Card>

      <Card
        title="سجل الإعلانات"
        subtitle="التسليم والقراءة محسوبان من إشعارات المستلمين نفسها."
        actions={
          <div className="flex flex-wrap items-end gap-3">
            {isOwner && (
              <Field label="تصفية المدرسة">
                <NativeSelect
                  className="w-auto"
                  value={schoolFilter}
                  onChange={(event) => {
                    setSchoolFilter(event.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">كل المدارس</option>
                  {schools.map((school) => (
                    <option key={school.id} value={school.id}>
                      {school.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            )}
            <Field label="تصفية الحالة">
              <NativeSelect
                className="w-auto"
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(event.target.value as AnnouncementStatus | '');
                  setPage(1);
                }}
              >
                <option value="">كل الحالات</option>
                {(Object.keys(STATUS_LABELS) as AnnouncementStatus[]).map((status) => (
                  <option key={status} value={status}>
                    {STATUS_LABELS[status]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
        }
      >
        {loading ? (
          <LoadingState label="جارٍ تحميل الإعلانات..." />
        ) : listError ? (
          <ErrorState message={listError} onRetry={() => void load()} />
        ) : result.items.length === 0 ? (
          <EmptyState title="لا توجد إعلانات بعد." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>الإعلان</TableHead>
                    <TableHead>الجمهور</TableHead>
                    <TableHead>الحالة</TableHead>
                    <TableHead>التسليم / القراءة</TableHead>
                    <TableHead>الموعد</TableHead>
                    <TableHead>إجراءات</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.items.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>
                        <div className="font-medium">{row.title}</div>
                        <div className="text-xs text-muted-foreground">{row.authorName}</div>
                      </TableCell>
                      <TableCell>{row.audienceLabel}</TableCell>
                      <TableCell>
                        <Badge tone={STATUS_TONES[row.status] as 'neutral' | 'success' | 'info' | 'warning' | 'danger'}>{STATUS_LABELS[row.status]}</Badge>
                      </TableCell>
                      <TableCell>
                        {row.stats.delivered} / {row.stats.read} ({row.stats.readRate}%)
                      </TableCell>
                      <TableCell>
                        {formatDate(row.sentAt ?? row.scheduledAt ?? row.createdAt)}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {row.status === 'SCHEDULED' && (
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label="تعديل الإعلان"
                                onClick={() => openEdit(row)}
                              >
                                <Pencil />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label="إلغاء الإعلان"
                                onClick={() => setPending({ kind: 'cancel', row })}
                              >
                                <span className="text-xs">إلغاء</span>
                              </Button>
                            </>
                          )}
                          {(row.status === 'SCHEDULED' || row.status === 'CANCELLED') && (
                            <Button
                              type="button"
                              variant="destructive"
                              size="icon"
                              aria-label="حذف الإعلان"
                              onClick={() => setPending({ kind: 'delete', row })}
                            >
                              <Trash2 />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <Pagination
              page={result.page}
              pageSize={result.pageSize}
              total={result.total}
              totalPages={result.totalPages}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </>
        )}
      </Card>

      <ConfirmDialog
        open={Boolean(pending)}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        title={pending?.kind === 'delete' ? 'حذف الإعلان' : 'إلغاء الإعلان'}
        description={
          pending?.kind === 'delete'
            ? 'سيُحذف السجل المجدول أو الملغي نهائياً.'
            : 'لن يُرسل الإعلان المجدول.'
        }
        confirmLabel={pending?.kind === 'delete' ? 'حذف' : 'إلغاء الإعلان'}
        busy={busy}
        onConfirm={() => void runPending()}
      />
    </div>
  );
}
