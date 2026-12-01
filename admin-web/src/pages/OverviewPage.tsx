import { useCallback, useEffect, useState } from 'react';
import { LibraryBig, Radio, ReceiptText, School as SchoolIcon, type LucideIcon } from 'lucide-react';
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
import { Badge, Button, StatCard } from '../components/ui';
import { PageHeader, PageSection, StatGrid, LoadingState, ErrorState } from '@/components/system';
import { ROLE_LABELS, type TabKey } from '../components/Layout';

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
  return typeof value.total === 'number' ? value.total : 0;
}

export function OverviewPage({
  onNavigate,
  onManageSchool,
}: {
  onNavigate: (tab: TabKey) => void;
  onManageSchool: (schoolId: string, schoolName: string, initialTab?: string) => void;
}) {
  const { me } = useAuth();
  const [stats, setStats] = useState<Stats>(initialStats);
  const [monitoring, setMonitoring] = useState<MonitoringStatus | null>(null);
  const [monitoringError, setMonitoringError] = useState(false);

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
    (['schools', 'courses', 'invoices', 'liveNow'] as MetricKey[]).forEach((key) => {
      void loadMetric(key);
    });
  }, [loadMetric]);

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
  }, [isOwner]);

  const tiles: Array<{
    key: MetricKey;
    label: string;
    tab: TabKey;
    icon: LucideIcon;
  }> = [
    ...(isOwner ? [{ key: 'schools' as const, label: 'المدارس', tab: 'schools' as TabKey, icon: SchoolIcon }] : []),
    { key: 'courses', label: 'الدورات', tab: 'library', icon: LibraryBig },
    { key: 'invoices', label: 'الفواتير', tab: 'billing', icon: ReceiptText },
    { key: 'liveNow', label: 'لقاءات مباشرة الآن', tab: 'live', icon: Radio },
  ];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={`مرحباً، ${me?.name ?? 'أهلاً بك'}`}
        description="من هنا يمكنك إدارة المدارس والمكتبة والفوترة واللقاءات."
        actions={
          managedSchool ? (
            <Button
              type="button"
              onClick={() =>
                onManageSchool(managedSchool.schoolId, managedSchool.school.name, 'members')
              }
            >
              <SchoolIcon className="size-4" aria-hidden />
              إدارة مدرستي
            </Button>
          ) : undefined
        }
      />

      <StatGrid>
        {tiles.map((tile) => {
          const state = stats[tile.key];
          const failed = state.status === 'failed';
          return (
            <div key={tile.key} className="flex flex-col gap-2" aria-busy={state.status === 'loading'}>
              <StatCard
                label={tile.label}
                value={
                  failed ? '—' : state.status === 'loading' ? '...' : state.value
                }
                icon={<tile.icon className="size-4" aria-hidden />}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-w-0 flex-1 justify-start"
                  onClick={() => onNavigate(tile.tab)}
                >
                  فتح
                </Button>
                {failed ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void loadMetric(tile.key)}
                  >
                    إعادة المحاولة
                  </Button>
                ) : null}
              </div>
            </div>
          );
        })}
      </StatGrid>

      {isOwner && (
        <PageSection
          title="الحالة التشغيلية"
          description={
            monitoring
              ? `آخر تحديث: ${new Date(monitoring.timestamp).toLocaleTimeString('ar')} · فحص الجدولة كل ${Math.round(monitoring.scheduler.intervalMs / 1000)} ثانية`
              : undefined
          }
        >
          {monitoringError ? (
            <ErrorState message="تعذر قراءة حالة الخدمة." />
          ) : !monitoring ? (
            <LoadingState label="جارٍ التحميل..." />
          ) : (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
              <div className="flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">إعلانات مجدولة</span>
                <strong>{monitoring.scheduler.announcements.SCHEDULED}</strong>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">قيد الإرسال</span>
                <strong>{monitoring.scheduler.announcements.SENDING}</strong>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">إرسال متأخر</span>
                <strong>{monitoring.scheduler.staleSending}</strong>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">قائمة إعادة المحاولة</span>
                <strong>{monitoring.scheduler.outboxPending}</strong>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">تراخيص منتهية</span>
                <strong>{monitoring.recovery.expiredLicenses}</strong>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">عقود منتهية</span>
                <strong>{monitoring.recovery.expiredContracts}</strong>
              </div>
            </div>
          )}
        </PageSection>
      )}

      <PageSection title="حسابك">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-sm text-muted-foreground">الدور</span>
            <strong>{ROLE_LABELS[me?.globalRole ?? ''] ?? me?.globalRole ?? '—'}</strong>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-sm text-muted-foreground">البريد</span>
            <strong dir="ltr">{me?.email ?? '—'}</strong>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-sm text-muted-foreground">العضويات النشطة</span>
            <div className="flex flex-wrap items-center gap-2">
              {me?.memberships.length ? (
                me.memberships.map((membership) => (
                  <Badge key={membership.schoolId} tone="info">
                    {membership.school.name} — {ROLE_LABELS[membership.role] ?? membership.role}
                  </Badge>
                ))
              ) : (
                <span className="text-sm text-muted-foreground">لا توجد عضويات</span>
              )}
            </div>
          </div>
        </div>
      </PageSection>
    </div>
  );
}
