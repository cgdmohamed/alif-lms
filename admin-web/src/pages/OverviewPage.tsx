import { useCallback, useEffect, useState } from 'react';
import { ArrowUpLeft, CircleAlert, LibraryBig, Mail, Radio, ReceiptText, School as SchoolIcon, ShieldCheck, UsersRound, type LucideIcon } from 'lucide-react';
import { api, monitoringApi } from '../api/client';
import type {
  Course,
  Invoice,
  LiveSession,
  MonitoringStatus,
  Paginated,
  School,
} from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { Badge, Button } from '../components/ui';
import { PageSection, StatGrid, LoadingState, ErrorState } from '@/components/system';
import { ROLE_LABELS, visibleTabs, type TabKey } from '../components/Layout';
import { BrandArtwork } from '../components/BrandArtwork';

type MetricKey = 'schools' | 'courses' | 'invoices' | 'liveNow';
type MetricState = { status: 'loading' | 'ready' | 'failed'; value: number };
type Stats = Record<MetricKey, MetricState>;

const initialStats = (): Stats => ({
  schools: { status: 'loading', value: 0 },
  courses: { status: 'loading', value: 0 },
  invoices: { status: 'loading', value: 0 },
  liveNow: { status: 'loading', value: 0 },
});

function extractCount(value: Paginated<unknown> | unknown[]): number {
  if (Array.isArray(value)) return value.length;
  if (typeof value.total === 'number' && Number.isFinite(value.total) && value.total >= 0) return value.total;
  throw new Error('Count unavailable');
}

export function OverviewPage({
  onNavigate,
  onManageSchool,
}: {
  onNavigate: (tab: TabKey) => void;
  onManageSchool: (schoolId: string, schoolName: string, initialTab?: string) => void;
}) {
  const { me, session } = useAuth();
  const [stats, setStats] = useState<Stats>(initialStats);
  const [monitoring, setMonitoring] = useState<MonitoringStatus | null>(null);
  const [monitoringError, setMonitoringError] = useState(false);
  const [monitoringRefresh, setMonitoringRefresh] = useState(0);
  const allowedTabs = visibleTabs(me, session);
  const canSchools = allowedTabs.includes('schools');
  const canCourses = allowedTabs.includes('library');
  const canInvoices = allowedTabs.includes('billing');
  const canLive = allowedTabs.includes('live');

  const isOwner = me?.globalRole === 'PLATFORM_OWNER';
  const managedSchool = isOwner
    ? null
    : (me?.memberships.find((membership) => membership.role === 'SCHOOL_ADMIN') ?? null);

  const fetchMetric = useCallback(
    (key: MetricKey): Promise<Paginated<unknown> | unknown[]> => {
      switch (key) {
        case 'schools':
          return isOwner
            ? api<Paginated<School>>('/schools?pageSize=1')
            : Promise.resolve([] as School[]);
        case 'courses':
          return api<Paginated<Course>>('/library/courses?pageSize=1');
        case 'invoices':
          return api<Paginated<Invoice>>('/billing/invoices?pageSize=1');
        case 'liveNow':
          return api<Paginated<LiveSession>>('/live/sessions?status=LIVE&pageSize=1');
      }
    },
    [isOwner],
  );

  const loadMetric = useCallback(
    async (key: MetricKey) => {
      setStats((current) => ({
        ...current,
        [key]: { status: 'loading', value: current[key].value },
      }));
      try {
        const value = await fetchMetric(key);
        setStats((current) => ({
          ...current,
          [key]: { status: 'ready', value: extractCount(value) },
        }));
      } catch {
        setStats((current) => ({
          ...current,
          [key]: { status: 'failed', value: 0 },
        }));
      }
    },
    [fetchMetric],
  );

  useEffect(() => {
    setStats(initialStats());
    const keys: MetricKey[] = [
      ...(isOwner && canSchools ? ['schools' as const] : []),
      ...(canCourses ? ['courses' as const] : []),
      ...(canInvoices ? ['invoices' as const] : []),
      ...(canLive ? ['liveNow' as const] : []),
    ];
    keys.forEach((key) => {
      void loadMetric(key);
    });
  }, [loadMetric, isOwner, canSchools, canCourses, canInvoices, canLive]);

  useEffect(() => {
    if (!isOwner) return;
    let active = true;
    const load = () => {
      monitoringApi
        .status()
        .then((data) => {
          if (active) {
            setMonitoring(data);
            setMonitoringError(false);
          }
        })
        .catch(() => {
          if (active) setMonitoringError(true);
        });
    };
    load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isOwner, monitoringRefresh]);

  const tiles: Array<{
    key: MetricKey;
    label: string;
    tab: TabKey;
    icon: LucideIcon;
  }> = [
    ...(isOwner && canSchools ? [{ key: 'schools' as const, label: 'المدارس', tab: 'schools' as TabKey, icon: SchoolIcon }] : []),
    ...(canCourses ? [{ key: 'courses' as const, label: 'الدورات', tab: 'library' as TabKey, icon: LibraryBig }] : []),
    ...(canInvoices ? [{ key: 'invoices' as const, label: 'الفواتير', tab: 'billing' as TabKey, icon: ReceiptText }] : []),
    ...(canLive ? [{ key: 'liveNow' as const, label: 'لقاءات مباشرة الآن', tab: 'live' as TabKey, icon: Radio }] : []),
  ];

  return (
    <div className="page-stack">
      <section className="brand-hero relative isolate overflow-hidden rounded-hero px-6 py-8 md:px-8">
        <BrandArtwork className="pointer-events-none absolute -bottom-20 end-0 -z-10 hidden w-72 opacity-80 sm:block" />
        <div className="max-w-xl sm:pe-16">
          <p className="mb-2 text-sm text-white/85">لوحة الإدارة · {ROLE_LABELS[me?.globalRole ?? ''] ?? 'حسابك'}</p>
          <h1>مرحباً، {me?.name ?? 'أهلاً بك'}</h1>
          <p className="mt-3 text-sm leading-relaxed text-white/85">تابع بياناتك وانتقل إلى المهام المتاحة لحسابك من مكان واحد.</p>
          {managedSchool && (
            <Button
              type="button"
              variant="secondary"
              className="mt-5"
              onClick={() =>
                onManageSchool(managedSchool.schoolId, managedSchool.school.name, 'members')
              }
            >
              <SchoolIcon className="size-4" aria-hidden />
              إدارة مدرستي
            </Button>
          )}
        </div>
      </section>

      {tiles.length > 0 && <section aria-label="ملخص البيانات">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">نظرة سريعة</h2>
        <p className="text-xs text-muted-foreground">الأعداد الحالية ضمن صلاحيات حسابك</p>
      </div>
      <StatGrid className="min-[360px]:grid-cols-2">
        {tiles.map((tile) => {
          const state = stats[tile.key];
          const failed = state.status === 'failed';
          return (
            <div key={tile.key} className="min-w-0 rounded-xl border bg-card p-4 md:p-5" aria-busy={state.status === 'loading'}>
              <div className="mb-4 flex items-center justify-between gap-2">
                <h3 className="m-0 text-sm font-medium text-muted-foreground">{tile.label}</h3>
                <span className="grid size-10 place-items-center rounded-md bg-secondary text-primary"><tile.icon className="size-5" aria-hidden /></span>
              </div>
              <strong className="block text-4xl font-bold leading-[1.3]" aria-live="polite">
                {failed ? '—' : state.status === 'loading' ? <span className="inline-block h-10 w-16 animate-pulse rounded-md bg-muted" aria-label="جارٍ التحميل" /> : state.value}
              </strong>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                   className="h-auto min-h-10 w-full min-w-0 justify-start whitespace-normal px-3 py-2 text-start leading-normal text-primary"
                  onClick={() => onNavigate(tile.tab)}
                >
                   <span className="min-w-0 flex-1 wrap-anywhere">عرض {tile.label}</span>
                   <ArrowUpLeft className="size-4 ltr:-rotate-90" aria-hidden />
                </Button>
                 {failed ? (<>
                   <span className="text-xs text-destructive" role="alert">تعذر التحميل</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void loadMetric(tile.key)}
                  >
                    إعادة المحاولة
                   </Button></>
                ) : null}
              </div>
            </div>
          );
        })}
      </StatGrid>
      </section>}

      {isOwner && (
        <PageSection
          title="الحالة التشغيلية"
          description={
            monitoring
              ? `آخر تحديث: ${new Date(monitoring.timestamp).toLocaleTimeString()} · فحص الجدولة كل ${Math.round(monitoring.scheduler.intervalMs / 1000).toLocaleString()} ثانية`
              : undefined
          }
        >
          {monitoringError ? (
            <ErrorState message="تعذر قراءة حالة الخدمة. لم تُستبدل البيانات المفقودة بأصفار." onRetry={() => { setMonitoringError(false); setMonitoringRefresh((value) => value + 1); }} />
          ) : !monitoring ? (
            <LoadingState label="جارٍ التحميل..." />
          ) : (
            <dl className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 lg:grid-cols-3">
              {[
                { label: 'إعلانات مجدولة', value: monitoring.scheduler.announcements.SCHEDULED },
                { label: 'قيد الإرسال', value: monitoring.scheduler.announcements.SENDING },
                { label: 'إرسال متأخر', value: monitoring.scheduler.staleSending, warn: true },
                { label: 'قائمة إعادة المحاولة', value: monitoring.scheduler.outboxPending },
                { label: 'تراخيص منتهية', value: monitoring.recovery.expiredLicenses, warn: true },
                { label: 'عقود منتهية', value: monitoring.recovery.expiredContracts, warn: true },
              ].map(({ label, value, warn }) => {
                const attention = warn && value > 0;
                return (
                  <div key={label} className={`flex min-w-0 flex-col justify-between gap-2 rounded-lg border p-3 sm:p-4 ${attention ? 'border-status-warning/30 bg-status-warning/10' : 'bg-muted/35'}`}>
                    <dt className="flex items-start justify-between gap-2 text-sm text-muted-foreground">
                      {label}
                      {attention && <CircleAlert className="size-4 shrink-0 text-status-warning" aria-hidden />}
                    </dt>
                    <dd className="m-0 text-2xl font-semibold tabular-nums">{value}</dd>
                  </div>
                );
              })}
            </dl>
          )}
        </PageSection>
      )}

      <PageSection title="حسابك">
        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="min-w-0 space-y-2 rounded-lg border bg-muted/35 p-3 sm:p-4">
            <dt className="flex items-center gap-2 text-sm text-muted-foreground">
              <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden /> الدور
            </dt>
            <dd className="m-0 font-semibold wrap-anywhere">{ROLE_LABELS[me?.globalRole ?? ''] ?? me?.globalRole ?? '—'}</dd>
          </div>
          <div className="min-w-0 space-y-2 rounded-lg border bg-muted/35 p-3 sm:p-4">
            <dt className="flex items-center gap-2 text-sm text-muted-foreground">
              <Mail className="size-4 shrink-0 text-primary" aria-hidden /> البريد
            </dt>
            <dd className="m-0 font-semibold wrap-anywhere"><bdi dir="ltr">{me?.email ?? '—'}</bdi></dd>
          </div>
          <div className="min-w-0 space-y-3 rounded-lg border bg-muted/35 p-3 sm:col-span-2 sm:p-4">
            <dt className="flex items-center gap-2 text-sm text-muted-foreground">
              <UsersRound className="size-4 shrink-0 text-primary" aria-hidden /> العضويات النشطة
            </dt>
            <dd className="m-0 flex flex-wrap items-center gap-2">
              {me?.memberships.length ? (
                me.memberships.map((membership) => (
                  <Badge key={membership.schoolId} tone="info" className="h-auto min-w-0 max-w-full whitespace-normal py-1 text-start wrap-anywhere">
                    {membership.school.name} — {ROLE_LABELS[membership.role] ?? membership.role}
                  </Badge>
                ))
              ) : (
                <span className="text-sm text-muted-foreground">لا توجد عضويات</span>
              )}
            </dd>
          </div>
        </dl>
      </PageSection>
    </div>
  );
}
