import { useEffect, useState } from 'react';
import { LibraryBig, Radio, ReceiptText, School as SchoolIcon, type LucideIcon } from 'lucide-react';
import { api } from '../api/client';
import type { Course, Invoice, LiveSession, Paginated, School } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { Badge, Button, Card } from '../components/ui';
import { ROLE_LABELS, type TabKey } from '../components/Layout';

type Stats = {
  schools: number;
  courses: number;
  invoices: number;
  liveNow: number;
};

export function OverviewPage({
  onNavigate,
  onManageSchool,
}: {
  onNavigate: (tab: TabKey) => void;
  onManageSchool: (schoolId: string, schoolName: string, initialTab?: string) => void;
}) {
  const { me } = useAuth();
  const [stats, setStats] = useState<Stats>({ schools: 0, courses: 0, invoices: 0, liveNow: 0 });

  const isOwner = me?.globalRole === 'PLATFORM_OWNER';
  const managedSchool = isOwner
    ? null
    : (me?.memberships.find((membership) => membership.role === 'SCHOOL_ADMIN') ?? null);

  useEffect(() => {
    const count = <T,>(value: PromiseSettledResult<Paginated<T> | T[]>): number => {
      if (value.status !== 'fulfilled') return 0;
      return Array.isArray(value.value) ? value.value.length : value.value.total;
    };
    Promise.allSettled([
      isOwner ? api<Paginated<School>>('/schools?pageSize=1') : Promise.resolve([] as School[]),
      api<Paginated<Course>>('/library/courses?pageSize=1'),
      api<Paginated<Invoice>>('/billing/invoices?pageSize=1'),
      api<Paginated<LiveSession>>('/live/sessions?status=LIVE&pageSize=1'),
    ]).then(([schools, courses, invoices, live]) =>
      setStats({
        schools: count(schools),
        courses: count(courses),
        invoices: count(invoices),
        liveNow: count(live),
      }),
    );
  }, [isOwner]);

  const tiles: Array<{ label: string; value: number; tab: TabKey; icon: LucideIcon }> = [
    ...(isOwner
      ? [{ label: 'المدارس', value: stats.schools, tab: 'schools' as TabKey, icon: SchoolIcon }]
      : []),
    { label: 'الدورات', value: stats.courses, tab: 'library', icon: LibraryBig },
    { label: 'الفواتير', value: stats.invoices, tab: 'billing', icon: ReceiptText },
    { label: 'لقاءات مباشرة الآن', value: stats.liveNow, tab: 'live', icon: Radio },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold">مرحباً، {me?.name ?? 'أهلاً بك'}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          من هنا يمكنك إدارة المدارس والمكتبة والفوترة واللقاءات.
        </p>
        {managedSchool && (
          <Button
            type="button"
            className="mt-3"
            onClick={() =>
              onManageSchool(managedSchool.schoolId, managedSchool.school.name, 'members')
            }
          >
            <SchoolIcon className="size-4" aria-hidden />
            إدارة مدرستي
          </Button>
        )}
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-4">
        {tiles.map((tile) => (
          <Button
            key={tile.tab}
            type="button"
            variant="outline"
            className="h-auto flex-col items-start gap-1 rounded-xl p-4 text-right"
            onClick={() => onNavigate(tile.tab)}
          >
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <tile.icon className="size-4 text-primary" aria-hidden />
              {tile.label}
            </span>
            <strong className="text-3xl text-primary">{tile.value}</strong>
          </Button>
        ))}
      </div>

      <Card title="حسابك">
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
      </Card>
    </div>
  );
}
