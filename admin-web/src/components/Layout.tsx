import type { ReactNode } from 'react';
import type { Me, Session } from '../api/types';
import { useAuth } from '../auth/AuthProvider';

export type TabKey = 'overview' | 'schools' | 'library' | 'billing' | 'live' | 'members';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'overview', label: 'نظرة عامة' },
  { key: 'schools', label: 'المدارس' },
  { key: 'library', label: 'مكتبة الدورات' },
  { key: 'billing', label: 'الفوترة والتراخيص' },
  { key: 'live', label: 'جلسات اللايف' },
  { key: 'members', label: 'الأعضاء والصفوف' },
];

export function visibleTabs(me: Me | null, session: Session | null): TabKey[] {
  const globalRole = me?.globalRole ?? session?.user.globalRole;
  const schoolRole = me?.memberships[0]?.role ?? session?.user.schoolRole;
  if (globalRole === 'PLATFORM_OWNER') {
    return ['overview', 'schools', 'library', 'billing', 'live', 'members'];
  }
  if (schoolRole === 'SCHOOL_ADMIN') {
    return ['overview', 'billing', 'live', 'members'];
  }
  if (schoolRole === 'SCHOOL_TEACHER' || globalRole === 'PLATFORM_INSTRUCTOR') {
    return ['overview', 'live'];
  }
  return ['overview'];
}

export const ROLE_LABELS: Record<string, string> = {
  PLATFORM_OWNER: 'مدير المنصة',
  PLATFORM_INSTRUCTOR: 'مدرس المنصة',
  SCHOOL_ADMIN: 'أدمن المدرسة',
  SCHOOL_TEACHER: 'معلم',
  STUDENT: 'طالب',
  NONE: 'مستخدم',
};

export function Layout({
  active,
  onChange,
  children,
}: {
  active: TabKey;
  onChange: (tab: TabKey) => void;
  children: ReactNode;
}) {
  const { me, session, logout } = useAuth();
  const tabs = visibleTabs(me, session);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">أ</span>
          <div>
            <strong>منصة ألف</strong>
            <small>لوحة الإدارة</small>
          </div>
        </div>
        <div className="topbar-user">
          <div>
            <strong>{me?.name ?? session?.user.name}</strong>
            <small className="muted">
              {me?.memberships[0]
                ? `${ROLE_LABELS[me.memberships[0].role] ?? me.memberships[0].role} · ${me.memberships[0].school.name}`
                : (ROLE_LABELS[session?.user.globalRole ?? ''] ?? '')}
            </small>
          </div>
          <button type="button" className="button ghost" onClick={() => void logout()}>
            خروج
          </button>
        </div>
      </header>

      <div className="body-grid">
        <nav className="sidebar" aria-label="القائمة الرئيسية">
          {TABS.filter((tab) => tabs.includes(tab.key)).map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={`nav-item ${active === tab.key ? 'active' : ''}`}
              onClick={() => onChange(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </nav>
        <main className="main">{children}</main>
      </div>
    </div>
  );
}
