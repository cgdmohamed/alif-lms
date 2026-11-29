import { useEffect, useState } from 'react';
import { reportsApi } from '../api/client';
import type { ReportKind, ReportResult, ReportValue } from '../api/types';
import { useSchoolOptions } from '../api/hooks';
import { useAuth } from '../auth/AuthProvider';
import { hasPlatformPermission } from '../components/Layout';
import {
  Button,
  Card,
  Empty,
  ErrorBanner,
  Field,
  Input,
  NativeSelect,
  Pagination,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui';

const ALL_REPORT_KINDS: readonly ReportKind[] = [
  'students',
  'schools',
  'classes',
  'courses',
  'instructors',
  'sessions',
  'activities',
  'groups',
  'financial',
  'licensing',
];

/** Teachers may read educational reports only; the server enforces the same split. */
const EDUCATIONAL_REPORT_KINDS: readonly ReportKind[] = [
  'students',
  'classes',
  'courses',
  'instructors',
  'sessions',
  'activities',
  'groups',
];

const REPORT_LABELS: Record<ReportKind, string> = {
  students: 'الطلاب',
  schools: 'المدارس',
  classes: 'الصفوف',
  courses: 'الدورات',
  instructors: 'المحاضرون',
  sessions: 'اللقاءات',
  activities: 'الأنشطة',
  groups: 'المجموعات التدريبية',
  financial: 'الفواتير والتحصيل',
  licensing: 'التراخيص والعقود',
};

const emptyResult = (kind: ReportKind): ReportResult => ({
  kind,
  columns: [],
  items: [],
  total: 0,
  page: 1,
  pageSize: 10,
  totalPages: 1,
});

const numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

function display(value: ReportValue): string {
  if (value === null || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'نعم' : 'لا';
  if (typeof value === 'number') return numberFormat.format(value);
  return value;
}

export function ReportsPage() {
  const { me, session } = useAuth();
  const { schools, loading: schoolsLoading, error: schoolsError } = useSchoolOptions();

  const isOwner =
    me?.globalRole === 'PLATFORM_OWNER' || session?.user.globalRole === 'PLATFORM_OWNER';
  const isManagement =
    hasPlatformPermission(me, 'SCHOOL_MANAGE') || hasPlatformPermission(me, 'FINANCE_MANAGE');
  const roles = me?.memberships.map((membership) => membership.role) ?? [];
  const isSchoolAdmin =
    roles.includes('SCHOOL_ADMIN') || session?.user.schoolRole === 'SCHOOL_ADMIN';
  const isTeacher =
    roles.includes('SCHOOL_TEACHER') || session?.user.schoolRole === 'SCHOOL_TEACHER';
  const canSeeSensitive = isOwner || isManagement || isSchoolAdmin;
  const availableKinds = canSeeSensitive ? ALL_REPORT_KINDS : EDUCATIONAL_REPORT_KINDS;
  const canPickSchool = isOwner || isManagement;
  const mustPickSchool = !isOwner && isManagement;

  const [kind, setKind] = useState<ReportKind>('students');
  const [schoolId, setSchoolId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [result, setResult] = useState<ReportResult>(() => emptyResult('students'));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    if (!availableKinds.includes(kind)) setKind(availableKinds[0]);
  }, [availableKinds, kind]);

  useEffect(() => {
    if (mustPickSchool && !schoolId) {
      setResult(emptyResult(kind));
      setError(null);
      return;
    }
    let active = true;
    setLoading(true);
    reportsApi
      .get(kind, {
        page,
        pageSize,
        ...(canPickSchool && schoolId ? { schoolId } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
      })
      .then((data) => {
        if (!active) return;
        setResult(data);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'تعذر تحميل التقرير');
        setResult(emptyResult(kind));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [kind, schoolId, from, to, page, pageSize, canPickSchool, mustPickSchool]);

  const changeKind = (next: ReportKind) => {
    setKind(next);
    setPage(1);
  };

  const download = async () => {
    if (mustPickSchool && !schoolId) {
      setDownloadError('اختر المدرسة قبل تنزيل التقرير');
      return;
    }
    setDownloading(true);
    try {
      await reportsApi.download(kind, {
        ...(canPickSchool && schoolId ? { schoolId } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
      });
      setDownloadError(null);
    } catch (err: unknown) {
      setDownloadError(err instanceof Error ? err.message : 'تعذر تنزيل التقرير');
    } finally {
      setDownloading(false);
    }
  };

  const scopeHint = mustPickSchool
    ? 'يجب اختيار مدرسة لهذا الدور'
    : isOwner
      ? 'اتركها فارغة لعرض كل المدارس'
      : isTeacher
        ? 'تقتصر التقارير على مدرستك وبياناتك التعليمية'
        : 'تقتصر التقارير على مدرستك';

  return (
    <div dir="rtl" className="space-y-4">
      <Card
        title="التقارير"
        subtitle={`${numberFormat.format(result.total)} سجل · الأرقام لاتينية`}
        actions={
          <Button
            type="button"
            variant="outline"
            onClick={() => void download()}
            disabled={downloading || (mustPickSchool && !schoolId)}
          >
            {downloading ? 'جارٍ التنزيل...' : 'تنزيل CSV'}
          </Button>
        }
      >
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="نوع التقرير">
            <NativeSelect value={kind} onChange={(event) => changeKind(event.target.value as ReportKind)}>
              {availableKinds.map((option) => (
                <option key={option} value={option}>
                  {REPORT_LABELS[option]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          {canPickSchool && (
            <Field label="المدرسة" hint={schoolsError ?? scopeHint}>
              <NativeSelect
                value={schoolId}
                onChange={(event) => {
                  setSchoolId(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">{isOwner ? 'كل المدارس' : 'اختر المدرسة'}</option>
                {schools.map((school) => (
                  <option key={school.id} value={school.id}>
                    {school.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
          <Field label="من تاريخ">
            <Input
              type="date"
              value={from}
              max={to || undefined}
              onChange={(event) => {
                setFrom(event.target.value);
                setPage(1);
              }}
            />
          </Field>
          <Field label="إلى تاريخ">
            <Input
              type="date"
              value={to}
              min={from || undefined}
              onChange={(event) => {
                setTo(event.target.value);
                setPage(1);
              }}
            />
          </Field>
        </div>

        <ErrorBanner error={error ?? downloadError ?? (canPickSchool ? schoolsError : null)} />

        {loading ? (
          <p className="py-8 text-center text-sm text-muted-foreground">جارٍ تحميل التقرير...</p>
        ) : result.items.length === 0 ? (
          <Empty>لا توجد بيانات لهذا التقرير في النطاق المحدد</Empty>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  {result.columns.map((column) => (
                    <TableHead key={column.key} className="whitespace-nowrap text-start">
                      {column.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.items.map((row, index) => (
                  <TableRow key={`${result.kind}-${index}`}>
                    {result.columns.map((column) => (
                      <TableCell
                        key={column.key}
                        dir={column.numeric ? 'ltr' : undefined}
                        className={
                          column.numeric ? 'whitespace-nowrap font-mono tabular-nums' : 'whitespace-nowrap'
                        }
                      >
                        {display(row[column.key])}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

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
        {schoolsLoading && canPickSchool && (
          <p className="mt-2 text-xs text-muted-foreground">جارٍ تحميل قائمة المدارس...</p>
        )}
      </Card>
    </div>
  );
}
