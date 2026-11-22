import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { Course, Invoice, LiveSession, School } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { Badge, Card } from '../components/ui';
import { ROLE_LABELS, type TabKey } from '../components/Layout';

type Stats = {
  schools: number;
  courses: number;
  invoices: number;
  liveNow: number;
};

export function OverviewPage({ onNavigate }: { onNavigate: (tab: TabKey) => void }) {
  const { me } = useAuth();
  const [stats, setStats] = useState<Stats>({ schools: 0, courses: 0, invoices: 0, liveNow: 0 });

  const isOwner = me?.globalRole === 'PLATFORM_OWNER';

  useEffect(() => {
    const count = <T,>(value: PromiseSettledResult<T[]>): number =>
      value.status === 'fulfilled' ? value.value.length : 0;
    Promise.allSettled([
      isOwner ? api<School[]>('/schools') : Promise.resolve([] as School[]),
      api<Course[]>('/library/courses'),
      api<Invoice[]>('/billing/invoices'),
      api<LiveSession[]>('/live/sessions?status=LIVE'),
    ]).then(([schools, courses, invoices, live]) =>
      setStats({
        schools: count(schools),
        courses: count(courses),
        invoices: count(invoices),
        liveNow: count(live),
      }),
    );
  }, [isOwner]);

  const tiles: Array<{ label: string; value: number; tab: TabKey }> = [
    ...(isOwner ? [{ label: 'المدارس', value: stats.schools, tab: 'schools' as TabKey }] : []),
    { label: 'الدورات', value: stats.courses, tab: 'library' },
    { label: 'الفواتير', value: stats.invoices, tab: 'billing' },
    { label: 'جلسات مباشرة الآن', value: stats.liveNow, tab: 'live' },
  ];

  return (
    <div className="page-stack">
      <div className="welcome">
        <h1>مرحباً، {me?.name ?? 'أهلاً بك'}</h1>
        <p className="muted">من هنا يمكنك إدارة المدارس والمكتبة والفوترة وجلسات اللايف.</p>
      </div>

      <div className="stat-grid">
        {tiles.map((tile) => (
          <button key={tile.tab} type="button" className="stat-card" onClick={() => onNavigate(tile.tab)}>
            <span className="muted">{tile.label}</span>
            <strong>{tile.value}</strong>
          </button>
        ))}
      </div>

      <Card title="حسابك">
        <div className="kv-list">
          <div>
            <span className="muted">الدور</span>
            <strong>{ROLE_LABELS[me?.globalRole ?? ''] ?? me?.globalRole ?? '—'}</strong>
          </div>
          <div>
            <span className="muted">البريد</span>
            <strong dir="ltr">{me?.email ?? '—'}</strong>
          </div>
          <div>
            <span className="muted">العضويات النشطة</span>
            <div className="row wrap">
              {me?.memberships.length ? (
                me.memberships.map((membership) => (
                  <Badge key={membership.schoolId}>
                    {membership.school.name} — {ROLE_LABELS[membership.role] ?? membership.role}
                  </Badge>
                ))
              ) : (
                <span className="muted">لا توجد عضويات</span>
              )}
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
