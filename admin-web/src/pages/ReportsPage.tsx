import { useEffect, useState } from 'react';
import { reportsApi } from '../api/client';
import type { ReportKind, ReportResult, ReportSummary, ReportSummaryFormat, ReportValue } from '../api/types';
import { useSchoolOptions } from '../api/hooks';
import { useAuth } from '../auth/AuthProvider';
import { hasPlatformPermission } from '../components/Layout';
import {
  Button,
  ErrorBanner,
  Field,
  Input,
  NativeSelect,
  SearchableSelect,
  Pagination,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  StatCard,
} from '../components/ui';
import { EmptyState, ErrorState, LoadingState, PageHeader, PageSection } from '../components/system';
import { MetricBars } from '../components/MetricBars';
import { DistributionDonut } from '../components/DistributionDonut';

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

const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

function display(value: ReportValue): string {
  if (value === null || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'نعم' : 'لا';
  if (typeof value === 'number') return numberFormat.format(value);
  return value;
}

function summaryValue(value: number, format: ReportSummaryFormat): string {
  const formatted = numberFormat.format(value);
  if (format === 'currency') return `${formatted} ر.س`;
  if (format === 'percent') return `${formatted}%`;
  return formatted;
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
  const [summary, setSummary] = useState<ReportSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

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
  }, [kind, schoolId, from, to, page, pageSize, canPickSchool, mustPickSchool, refresh]);

  useEffect(() => {
    if (mustPickSchool && !schoolId) {
      setSummary(null);
      setSummaryLoading(false);
      setSummaryError(null);
      return;
    }
    let active = true;
    setSummary(null);
    setSummaryLoading(true);
    setSummaryError(null);
    reportsApi.summary(kind, {
      ...(canPickSchool && schoolId ? { schoolId } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    })
      .then((data) => { if (active) setSummary(data); })
      .catch((err: unknown) => {
        if (active) setSummaryError(err instanceof Error ? err.message : 'تعذر تحميل ملخص التقرير');
      })
      .finally(() => { if (active) setSummaryLoading(false); });
    return () => { active = false; };
  }, [kind, schoolId, from, to, canPickSchool, mustPickSchool, refresh]);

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
    <div className="page-stack">
      <PageHeader title="التقارير" description="استعرض البيانات ضمن نطاق محدد، ثم نزّل التقرير عند الحاجة."
        actions={<Button type="button" variant="outline" onClick={() => void download()} disabled={downloading || (mustPickSchool && !schoolId)}>
          {downloading ? 'جارٍ التنزيل...' : 'تنزيل CSV'}
        </Button>} />
      <PageSection
        title="نطاق التقرير"
        description={scopeHint}
      >
        <div className="grid items-end gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="نوع التقرير">
            <NativeSelect value={kind} onChange={(event) => changeKind(event.target.value as ReportKind)}>
              {availableKinds.map((option) => <option key={option} value={option}>{REPORT_LABELS[option]}</option>)}
            </NativeSelect>
          </Field>
          {canPickSchool && <Field label="المدرسة" hint={schoolsError ?? undefined}>
            <SearchableSelect
              options={schools.map((school) => ({ value: school.id, label: school.name }))}
              value={schoolId}
              onValueChange={(id) => { setSchoolId(id); setPage(1); }}
              placeholder={isOwner ? 'كل المدارس' : 'اختر المدرسة'}
              searchPlaceholder="ابحث عن مدرسة..."
              disabled={schoolsLoading}
              clearable
              clearLabel={isOwner ? 'كل المدارس' : 'مسح الاختيار'}
              label="المدرسة"
            />
          </Field>}
          <Field label="من تاريخ">
            <Input type="date" value={from} max={to || undefined} onChange={(event) => { setFrom(event.target.value); setPage(1); }} />
          </Field>
          <Field label="إلى تاريخ">
            <Input type="date" value={to} min={from || undefined} onChange={(event) => { setTo(event.target.value); setPage(1); }} />
          </Field>
        </div>
        <ErrorBanner error={downloadError ?? (canPickSchool ? schoolsError : null)} />
      </PageSection>
      {(summaryLoading || summaryError || (summary && summary.total > 0)) && (
        <PageSection
          title="الملخص البصري"
          description="مؤشرات من كامل البيانات في النطاق المفلتر، وليست من صفحة الجدول الحالية"
        >
          {summaryLoading ? (
            <LoadingState label="جارٍ حساب ملخص التقرير..." />
          ) : summaryError ? (
            <ErrorState message={summaryError} onRetry={() => setRefresh((value) => value + 1)} />
          ) : summary ? (
            <div className="space-y-6">
              <div className={`grid gap-3 sm:grid-cols-2 ${summary.metrics.length >= 5 ? 'xl:grid-cols-5' : 'xl:grid-cols-4'}`}>
                {summary.metrics.map((item) => (
                  <StatCard key={item.key} label={item.label} value={summaryValue(item.value, item.format)} />
                ))}
              </div>
              <div className="grid gap-6 lg:grid-cols-2">
                {summary.series.map((series) => {
                  const items = series.items.map((item) => ({
                    ...item,
                    formatted: summaryValue(item.value, series.format),
                  }));
                  return (
                    <section key={series.key} className="min-w-0 border-t pt-5" aria-label={series.title}>
                      <h3 className="mb-4 text-base font-bold">{series.title}</h3>
                      {series.style === 'donut' ? (
                        <DistributionDonut
                          description={series.description}
                          totalLabel={numberFormat.format(series.items.reduce((total, item) => total + item.value, 0))}
                          items={items}
                        />
                      ) : (
                        <MetricBars description={series.description} items={items} />
                      )}
                    </section>
                  );
                })}
              </div>
            </div>
          ) : null}
        </PageSection>
      )}
      <PageSection
        title={REPORT_LABELS[kind]}
        description={loading || error || (mustPickSchool && !schoolId) ? undefined : `${numberFormat.format(result.total)} سجل · الأرقام لاتينية`}
      >
        {mustPickSchool && !schoolId ? (
          <EmptyState title="اختر مدرسة لعرض التقرير" description="تُعرض البيانات بعد تحديد المدرسة ضمن الصلاحيات المتاحة لك." />
        ) : loading ? (
          <LoadingState label="جارٍ تحميل التقرير..." />
        ) : error ? (
          <ErrorState message={error} onRetry={() => setRefresh((value) => value + 1)} />
        ) : result.items.length === 0 ? (
          <EmptyState title="لا توجد بيانات في النطاق المحدد" description="جرّب تغيير التاريخ أو نوع التقرير." />
        ) : (
          <Table aria-label={REPORT_LABELS[kind]}>
            <TableHeader><TableRow>
              {result.columns.map((column) => <TableHead key={column.key}>{column.label}</TableHead>)}
            </TableRow></TableHeader>
            <TableBody>{result.items.map((row, index) => <TableRow key={`${result.kind}-${index}`}>
              {result.columns.map((column) => <TableCell key={column.key} dir={column.numeric ? 'ltr' : undefined} className={column.numeric ? 'font-mono tabular-nums' : undefined}>
                {display(row[column.key])}
              </TableCell>)}
            </TableRow>)}</TableBody>
          </Table>
        )}
        {!loading && !error && !(mustPickSchool && !schoolId) && <Pagination
          page={result.page} pageSize={result.pageSize} total={result.total} totalPages={result.totalPages}
          onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
        />}
      </PageSection>
    </div>
  );
}
