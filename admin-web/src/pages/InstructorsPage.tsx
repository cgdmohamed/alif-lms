import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Pencil, Plus, Search, Trash2, UserRound } from 'lucide-react';
import { formatDate, instructorApi } from '../api/client';
import type {
  InstructorAvailabilityWindow,
  InstructorDto,
  InstructorListQuery,
  Paginated,
  PlatformPermission,
} from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { hasPlatformPermission } from '../components/Layout';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import {
  Badge,
  Button,
  ErrorBanner,
  errorText,
  Field,
  Input,
  Modal,
  NativeSelect,
  Pagination,
  SuccessBanner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui';
import { PageHeader, PageSection, LoadingState, EmptyState, BusyButton } from '@/components/system';

const DAY_LABELS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

type InstructorForm = {
  name: string;
  email: string;
  password: string;
  specializations: string;
  blackoutDates: string;
  availability: InstructorAvailabilityWindow[];
};

const EMPTY_FORM: InstructorForm = {
  name: '',
  email: '',
  password: '',
  specializations: '',
  blackoutDates: '',
  availability: [],
};

function splitList(value: string): string[] {
  return value
    .split(/[،,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function availabilityLabel(windows: InstructorAvailabilityWindow[]): string {
  if (windows.length === 0) return 'دون قيود';
  return windows
    .map((window) => `${DAY_LABELS[window.day] ?? window.day} ${window.start}–${window.end}`)
    .join('، ');
}

export function InstructorsPage({ onProfile }: { onProfile: (id: string, name: string) => void }) {
  const { me } = useAuth();
  const can = (permission: PlatformPermission) => hasPlatformPermission(me, permission);
  const canRead = can('STAFF_READ');
  const canCreate = can('STAFF_CREATE');
  const canUpdate = can('STAFF_UPDATE');
  const canDeactivate = can('STAFF_DEACTIVATE');

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [result, setResult] = useState<Paginated<InstructorDto>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1,
  });
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [specialization, setSpecialization] = useState('');
  const [status, setStatus] = useState<InstructorListQuery['status'] | ''>('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<InstructorDto | null>(null);
  const [form, setForm] = useState<InstructorForm>(EMPTY_FORM);
  const [pendingDeactivate, setPendingDeactivate] = useState<InstructorDto | null>(null);

  const load = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    const query: InstructorListQuery = {
      page,
      pageSize,
      ...(search ? { q: search } : {}),
      ...(specialization ? { specialization } : {}),
      ...(status ? { status } : {}),
    };
    try {
      const data = await instructorApi.list(query);
      setResult(data);
      if (data.totalPages > 0 && page > data.totalPages) setPage(data.totalPages);
      setError(null);
    } catch (err) {
      setResult({ items: [], total: 0, page, pageSize, totalPages: 1 });
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [canRead, page, pageSize, search, specialization, status]);

  useEffect(() => {
    void load();
  }, [load]);

  const setField = <K extends keyof InstructorForm>(key: K, value: InstructorForm[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const setWindow = (index: number, patch: Partial<InstructorAvailabilityWindow>) =>
    setForm((current) => ({
      ...current,
      availability: current.availability.map((window, position) =>
        position === index ? { ...window, ...patch } : window,
      ),
    }));

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setShowForm(true);
  };

  const openEdit = (instructor: InstructorDto) => {
    setEditing(instructor);
    setForm({
      name: instructor.name,
      email: instructor.email,
      password: '',
      specializations: instructor.specializations.join('، '),
      blackoutDates: instructor.blackoutDates.join('، '),
      availability: instructor.availability.map((window) => ({ ...window })),
    });
    setFormError(null);
    setShowForm(true);
  };

  const clearFilters = () => {
    setSearchInput('');
    setSearch('');
    setSpecialization('');
    setStatus('');
    setPage(1);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (editing ? !canUpdate : !canCreate) return;
    setBusy(true);
    try {
      const context = {
        specializations: splitList(form.specializations),
        availability: form.availability,
        blackoutDates: splitList(form.blackoutDates),
      };
      if (editing) {
        await instructorApi.updateContext(editing.id, context);
        setNotice('تم تحديث سياق المحاضر.');
      } else {
        await instructorApi.create({
          email: form.email.trim(),
          name: form.name.trim(),
          password: form.password,
          ...context,
        });
        setNotice('تمت إضافة محاضر جديد.');
      }
      setShowForm(false);
      setForm(EMPTY_FORM);
      setEditing(null);
      setError(null);
      await load();
    } catch (err) {
      setFormError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const confirmDeactivate = async () => {
    if (!pendingDeactivate || !canDeactivate) return;
    setBusy(true);
    setError(null);
    try {
      const deactivated = await instructorApi.deactivate(pendingDeactivate.id);
      setPendingDeactivate(null);
      setNotice(`تم إيقاف المحاضر — أُلغيت ${deactivated.revokedSessions} جلسة.`);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (!canRead) {
    return (
      <div className="page-stack">
        <PageHeader title="المحاضرون" />
        <ErrorBanner error="لا تملك صلاحية عرض دليل المحاضرين." />
      </div>
    );
  }

  return (
    <div className="page-stack">
      <PageHeader
        title="المحاضرون"
        description="دليل محاضري المنصة وتخصصاتهم وأوقات متاحهم وسجل تعييناتهم."
        actions={
          <Button type="button" disabled={!canCreate} onClick={openCreate}>
            <Plus className="size-4" aria-hidden />
            محاضر جديد
          </Button>
        }
      />

      <SuccessBanner message={notice} />
      <ErrorBanner error={error} />

      <form
        className="filter-bar mb-3"
        onSubmit={(event) => {
          event.preventDefault();
          setSearch(searchInput.trim());
          setPage(1);
        }}
      >
        <Field label="بحث في المحاضرين">
          <Input
            placeholder="الاسم أو البريد الإلكتروني"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </Field>
        <Field label="التخصص">
          <Input
            placeholder="مثال: رياضيات"
            value={specialization}
            onChange={(event) => {
              setSpecialization(event.target.value.trim());
              setPage(1);
            }}
          />
        </Field>
        <Field label="الحالة">
          <NativeSelect
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as InstructorListQuery['status'] | '');
              setPage(1);
            }}
          >
            <option value="">كل الحالات</option>
            <option value="ACTIVE">نشط</option>
            <option value="INACTIVE">غير نشط</option>
          </NativeSelect>
        </Field>
        <div className="row pb-1">
          <Button type="submit" variant="outline" size="sm">
            <Search className="size-4" aria-hidden />
            بحث
          </Button>
          {(searchInput || search || specialization || status) && (
            <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
              مسح
            </Button>
          )}
        </div>
      </form>

      <PageSection title="دليل المحاضرين" description={`${result.total} محاضر`}>
        {loading ? (
          <LoadingState label="جارٍ تحميل المحاضرين..." />
        ) : result.items.length === 0 ? (
          <EmptyState title="لا يوجد محاضرون يطابقون الفلاتر الحالية." />
        ) : (
          <div className="table-wrap">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>الاسم</TableHead>
                  <TableHead>البريد الإلكتروني</TableHead>
                  <TableHead>التخصصات</TableHead>
                  <TableHead>الأوقات المتاحة</TableHead>
                  <TableHead>الحالة</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.items.map((instructor) => (
                  <TableRow key={instructor.id}>
                    <TableCell>{instructor.name}</TableCell>
                    <TableCell dir="ltr">{instructor.email}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {instructor.specializations.length === 0 ? (
                          <span className="muted">—</span>
                        ) : (
                          instructor.specializations.map((item) => (
                            <Badge key={item} tone="info">{item}</Badge>
                          ))
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm">{availabilityLabel(instructor.availability)}</span>
                      {instructor.blackoutDates.length > 0 && (
                        <small className="muted block">
                          إجازات: {instructor.blackoutDates.join('، ')}
                        </small>
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge
                        status={instructor.active ? 'ACTIVE' : 'INACTIVE'}
                        domain="member"
                      />
                      <small className="muted block">{formatDate(instructor.createdAt)}</small>
                    </TableCell>
                    <TableCell>
                      <div className="row">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => onProfile(instructor.id, instructor.name)}
                        >
                          <UserRound className="size-4" aria-hidden />
                          ملف المحاضر
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={!canUpdate || busy}
                          onClick={() => openEdit(instructor)}
                        >
                          <Pencil className="size-4" aria-hidden />
                          تعديل
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={!canDeactivate || !instructor.active || busy}
                          onClick={() => setPendingDeactivate(instructor)}
                        >
                          إيقاف
                        </Button>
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
      </PageSection>

      {showForm && (
        <Modal
          title={editing ? `تعديل سياق ${editing.name}` : 'إضافة محاضر'}
          onClose={() => {
            if (!busy) setShowForm(false);
          }}
        >
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
            {!editing && (
              <>
                <Field label="الاسم">
                  <Input
                    required
                    value={form.name}
                    onChange={(event) => setField('name', event.target.value)}
                  />
                </Field>
                <Field label="البريد الإلكتروني">
                  <Input
                    required
                    type="email"
                    dir="ltr"
                    value={form.email}
                    onChange={(event) => setField('email', event.target.value)}
                  />
                </Field>
                <Field label="كلمة المرور">
                  <Input
                    required
                    type="password"
                    dir="ltr"
                    autoComplete="new-password"
                    value={form.password}
                    onChange={(event) => setField('password', event.target.value)}
                  />
                </Field>
              </>
            )}
            <Field label="التخصصات" hint="افصل بينها بفاصلة">
              <Input
                value={form.specializations}
                onChange={(event) => setField('specializations', event.target.value)}
              />
            </Field>
            <Field label="تواريخ الإجازة" hint="بصيغة YYYY-MM-DD ومفصولة بفاصلة">
              <Input
                dir="ltr"
                placeholder="2030-01-01, 2030-01-02"
                value={form.blackoutDates}
                onChange={(event) => setField('blackoutDates', event.target.value)}
              />
            </Field>
            <Field
              label="أوقات متاحة أسبوعياً (UTC)"
              hint="اتركها فارغة للسماح بكل الأوقات"
            >
              <div className="flex flex-col gap-2">
                {form.availability.map((window, index) => (
                  <div key={index} className="flex flex-wrap items-center gap-2">
                    <NativeSelect
                      aria-label={`يوم النافذة ${index + 1}`}
                      className="w-auto"
                      value={window.day}
                      onChange={(event) => setWindow(index, { day: Number(event.target.value) })}
                    >
                      {DAY_LABELS.map((label, day) => (
                        <option key={label} value={day}>{label}</option>
                      ))}
                    </NativeSelect>
                    <Input
                      aria-label={`بداية النافذة ${index + 1}`}
                      type="time"
                      className="w-auto"
                      dir="ltr"
                      value={window.start}
                      onChange={(event) => setWindow(index, { start: event.target.value })}
                    />
                    <Input
                      aria-label={`نهاية النافذة ${index + 1}`}
                      type="time"
                      className="w-auto"
                      dir="ltr"
                      value={window.end}
                      onChange={(event) => setWindow(index, { end: event.target.value })}
                    />
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`إزالة النافذة ${index + 1}`}
                      onClick={() =>
                        setField(
                          'availability',
                          form.availability.filter((_, position) => position !== index),
                        )
                      }
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  </div>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setField('availability', [
                      ...form.availability,
                      { day: 1, start: '09:00', end: '17:00' },
                    ])
                  }
                >
                  <Plus className="size-4" aria-hidden />
                  نافذة جديدة
                </Button>
              </div>
            </Field>
            <ErrorBanner error={formError} />
            <div className="form-actions">
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setShowForm(false)}>
                إلغاء
              </Button>
              <BusyButton type="submit" busy={busy} busyLabel="جارٍ الحفظ...">
                حفظ
              </BusyButton>
            </div>
          </form>
        </Modal>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeactivate)}
        onOpenChange={(open) => {
          if (!open && !busy) setPendingDeactivate(null);
        }}
        title="إيقاف محاضر"
        description={`سيُوقف ${pendingDeactivate?.name ?? ''} وتُلغى جلساته، وتبقى سجلاته وتاريخه متاحين.`}
        confirmLabel="إيقاف المحاضر"
        busy={busy}
        onConfirm={() => void confirmDeactivate()}
      />
    </div>
  );
}
