import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download, Pencil, Plus, Search } from 'lucide-react';
import { apiDownload, formatDate, staffApi } from '../api/client';
import type {
  GlobalRole,
  Paginated,
  PlatformPermission,
  StaffDto,
  StaffListQuery,
  StaffStatus,
} from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { hasPlatformPermission, ROLE_LABELS } from '../components/Layout';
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

/** NONE is a server-side fallback role and is never assignable in the form. */
const ASSIGNABLE_ROLES: GlobalRole[] = [
  'PLATFORM_OWNER',
  'PLATFORM_OPERATIONS',
  'PLATFORM_CONTENT_MANAGER',
  'PLATFORM_FINANCE',
  'PLATFORM_INSTRUCTOR',
];
const FILTER_ROLES: GlobalRole[] = ASSIGNABLE_ROLES;

type StaffForm = { email: string; name: string; password: string; roles: GlobalRole[] };
const EMPTY_FORM: StaffForm = { email: '', name: '', password: '', roles: [] };

const roleLabel = (role: GlobalRole): string => ROLE_LABELS[role] ?? role;
const roleBadges = (staff: StaffDto): GlobalRole[] =>
  staff.globalRoles?.length ? staff.globalRoles : [staff.globalRole];

export function StaffPage() {
  const { me, refreshMe } = useAuth();
  const can = (permission: PlatformPermission) => hasPlatformPermission(me, permission);
  const canRead = can('STAFF_READ');
  const canCreate = can('STAFF_CREATE');
  const canUpdate = can('STAFF_UPDATE');
  const canDeactivate = can('STAFF_DEACTIVATE');

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [result, setResult] = useState<Paginated<StaffDto>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1,
  });
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<GlobalRole | ''>('');
  const [status, setStatus] = useState<StaffStatus | ''>('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<StaffDto | null>(null);
  const [form, setForm] = useState<StaffForm>(EMPTY_FORM);
  const [pendingDeactivate, setPendingDeactivate] = useState<StaffDto | null>(null);

  const load = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    const query: StaffListQuery = {
      page,
      pageSize,
      ...(search ? { q: search } : {}),
      ...(role ? { role } : {}),
      ...(status ? { status } : {}),
    };
    try {
      const data = await staffApi.list(query);
      setResult(data);
      if (data.totalPages > 0 && page > data.totalPages) setPage(data.totalPages);
      setError(null);
    } catch (err) {
      setResult({ items: [], total: 0, page, pageSize, totalPages: 1 });
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [canRead, page, pageSize, search, role, status]);

  useEffect(() => {
    void load();
  }, [load]);

  const downloadCsv = async () => {
    const params = new URLSearchParams();
    if (search) params.set('q', search);
    if (role) params.set('role', role);
    if (status) params.set('status', status);
    const suffix = params.toString();
    try {
      await apiDownload(`/exports/staff.csv${suffix ? `?${suffix}` : ''}`, 'staff.csv');
      setNotice(null);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  };

  /** Keep the list and the permission-driven tab in sync after each successful change. */
  const afterMutation = async (message: string) => {
    setNotice(message);
    setError(null);
    await load();
    await refreshMe();
  };

  const setField = <K extends keyof StaffForm>(key: K, value: StaffForm[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const toggleRole = (item: GlobalRole) =>
    setForm((current) => ({
      ...current,
      roles: current.roles.includes(item)
        ? current.roles.filter((selected) => selected !== item)
        : [...current.roles, item],
    }));

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setShowForm(true);
  };

  const openEdit = (staff: StaffDto) => {
    setEditing(staff);
    setForm({
      email: staff.email,
      name: staff.name,
      password: '',
      roles: roleBadges(staff).filter((item) => item !== 'NONE'),
    });
    setFormError(null);
    setShowForm(true);
  };

  const clearFilters = () => {
    setSearchInput('');
    setSearch('');
    setRole('');
    setStatus('');
    setPage(1);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (editing ? !canUpdate : !canCreate) return;
    if (form.roles.length === 0) {
      setFormError('اختر دوراً واحداً على الأقل.');
      return;
    }
    setBusy(true);
    try {
      if (editing) {
        await staffApi.update(editing.id, {
          name: form.name.trim(),
          email: form.email.trim(),
          ...(form.password ? { password: form.password } : {}),
          roles: form.roles,
        });
        await afterMutation('تم تحديث بيانات عضو الفريق.');
      } else {
        await staffApi.create({
          email: form.email.trim(),
          name: form.name.trim(),
          password: form.password,
          roles: form.roles,
        });
        await afterMutation('تمت إضافة عضو جديد إلى فريق المنصة.');
      }
      setShowForm(false);
      setForm(EMPTY_FORM);
      setEditing(null);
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
      const deactivated = await staffApi.deactivate(pendingDeactivate.id);
      setPendingDeactivate(null);
      await afterMutation(`تم إيقاف العضو — أُلغيت ${deactivated.revokedSessions} جلسة.`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (!canRead) {
    return (
      <div className="page-stack">
        <PageHeader title="فريق المنصة" />
        <ErrorBanner error="لا تملك صلاحية عرض فريق المنصة." />
      </div>
    );
  }

  return (
    <div className="page-stack">
      <PageHeader
        title="فريق المنصة"
        description="إدارة حسابات موظفي المنصة وأدوارهم."
        actions={
          <div className="row">
            <Button type="button" variant="outline" onClick={() => void downloadCsv()}>
              <Download className="size-4" aria-hidden />
              {search || role || status ? 'تصدير الموظفين المطابقين (CSV)' : 'تصدير جميع الموظفين (CSV)'}
            </Button>
            <Button type="button" disabled={!canCreate} onClick={openCreate}>
              <Plus className="size-4" aria-hidden />
              عضو جديد
            </Button>
          </div>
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
        <Field label="بحث في الفريق">
          <Input
            placeholder="الاسم أو البريد الإلكتروني"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </Field>
        <Field label="الدور">
          <NativeSelect
            value={role}
            onChange={(event) => {
              setRole(event.target.value as GlobalRole | '');
              setPage(1);
            }}
          >
            <option value="">كل الأدوار</option>
            {FILTER_ROLES.map((item) => (
              <option key={item} value={item}>{roleLabel(item)}</option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="الحالة">
          <NativeSelect
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as StaffStatus | '');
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
          {(searchInput || search || role || status) && (
            <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
              مسح
            </Button>
          )}
        </div>
      </form>

      <PageSection title="أعضاء الفريق" description={`${result.total} عضو`}>
        {loading ? (
          <LoadingState label="جارٍ تحميل الفريق..." />
        ) : result.items.length === 0 ? (
          <EmptyState title="لا يوجد أعضاء يطابقون الفلاتر الحالية." />
        ) : (
          <div className="table-wrap">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>الاسم</TableHead>
                  <TableHead>البريد الإلكتروني</TableHead>
                  <TableHead>الأدوار</TableHead>
                  <TableHead>الحالة</TableHead>
                  <TableHead>تاريخ الإضافة</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.items.map((staff) => (
                  <TableRow key={staff.id}>
                    <TableCell>{staff.name}</TableCell>
                    <TableCell dir="ltr">{staff.email}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {roleBadges(staff).map((item) => (
                          <Badge key={item} tone="info">{roleLabel(item)}</Badge>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell>
                      <StatusBadge
                        status={staff.active ? 'ACTIVE' : 'INACTIVE'}
                        domain="member"
                      />
                      {staff.deactivatedAt && (
                        <small className="muted block">منذ {formatDate(staff.deactivatedAt)}</small>
                      )}
                    </TableCell>
                    <TableCell>{formatDate(staff.createdAt)}</TableCell>
                    <TableCell>
                      <div className="row">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!canUpdate || busy}
                          onClick={() => openEdit(staff)}
                        >
                          <Pencil className="size-4" aria-hidden />
                          تعديل
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={!canDeactivate || !staff.active || busy}
                          onClick={() => setPendingDeactivate(staff)}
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
          title={editing ? `تعديل ${editing.name}` : 'إضافة عضو للفريق'}
          onClose={() => {
            if (!busy) setShowForm(false);
          }}
        >
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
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
            <Field
              label={editing ? 'كلمة مرور جديدة (اختياري)' : 'كلمة المرور'}
              hint={editing ? 'اتركها فارغة للاحتفاظ بكلمة المرور الحالية' : undefined}
            >
              <Input
                required={!editing}
                type="password"
                dir="ltr"
                autoComplete="new-password"
                value={form.password}
                onChange={(event) => setField('password', event.target.value)}
              />
            </Field>
            <Field label="الأدوار" hint="يمكن اختيار أكثر من دور">
              <div role="group" aria-label="الأدوار" className="flex flex-wrap gap-x-5 gap-y-2">
                {ASSIGNABLE_ROLES.map((item) => (
                  <label key={item} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={form.roles.includes(item)}
                      onChange={() => toggleRole(item)}
                      className="size-4 accent-primary"
                    />
                    <span>{roleLabel(item)}</span>
                  </label>
                ))}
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
        title="إيقاف عضو الفريق"
        description={
          <>
            {pendingDeactivate
              ? `سيُوقف «${pendingDeactivate.name}» وتُلغى جميع جلساته. لا يمكن التراجع عن هذا الإجراء.`
              : null}
            {error && <span className="mt-2 block text-destructive">{error}</span>}
          </>
        }
        confirmLabel="إيقاف العضو"
        busy={busy}
        onConfirm={() => void confirmDeactivate()}
      />
    </div>
  );
}
