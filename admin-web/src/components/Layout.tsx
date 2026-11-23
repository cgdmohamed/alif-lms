import type { ReactNode } from 'react';
import type { Me, Session } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { Button } from './ui';

export type TabKey =
  | 'overview'
  | 'schools'
  | 'school360'
  | 'library'
  | 'billing'
  | 'live'
  | 'members'
  | 'student360';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'overview', label: 'نظرة عامة' },
  { key: 'schools', label: 'المدارس' },
  { key: 'school360', label: 'ملف المدرسة 360' },
  { key: 'library', label: 'مكتبة الدورات' },
  { key: 'billing', label: 'الفوترة والتراخيص' },
  { key: 'live', label: 'جلسات اللايف' },
  { key: 'members', label: 'الأعضاء والصفوف' },
  { key: 'student360', label: 'ملف الطالب 360' },
];

export function visibleTabs(me: Me | null, session: Session | null): TabKey[] {
  const globalRole = me?.globalRole ?? session?.user.globalRole;
  const schoolRole = me?.memberships[0]?.role ?? session?.user.schoolRole;
  if (globalRole === 'PLATFORM_OWNER') {
    return [
      'overview', 'schools', 'school360', 'library', 'billing', 'live', 'members', 'student360',
    ];
  }
  if (schoolRole === 'SCHOOL_ADMIN') {
    return ['overview', 'billing', 'live', 'members', 'school360', 'student360'];
  }
  if (schoolRole === 'SCHOOL_TEACHER') {
    return ['overview', 'live', 'student360'];
  }
  // Platform instructors can teach live sessions but have no school membership,
  // so the student profile API (which requires school staff context) is hidden.
  if (globalRole === 'PLATFORM_INSTRUCTOR') {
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
  const membership = me?.memberships[0];

  return (
    <div className="min-h-screen bg-background">
      <header className="flex h-16 items-center justify-between gap-4 bg-primary px-4 text-primary-foreground md:px-6">
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-lg bg-primary-foreground text-lg font-bold text-primary">
            أ
          </span>
          <div className="leading-tight">
            <strong className="block text-sm">منصة ألف</strong>
            <small className="block text-xs text-primary-foreground/70">لوحة الإدارة</small>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="hidden leading-tight sm:block">
            <strong className="block text-sm">{me?.name ?? session?.user.name}</strong>
            <small className="block text-xs text-primary-foreground/70">
              {membership
                ? `${ROLE_LABELS[membership.role] ?? membership.role} · ${membership.school.name}`
                : (ROLE_LABELS[session?.user.globalRole ?? ''] ?? '')}
            </small>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
            onClick={() => void logout()}
          >
            خروج
          </Button>
        </div>
      </header>

      <div className="grid min-h-[calc(100vh-4rem)] grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)]">
        <nav
          aria-label="القائمة الرئيسية"
          className="flex gap-1 overflow-x-auto border-b bg-card p-3 md:flex-col md:overflow-visible md:border-b-0 md:border-e"
        >
          {TABS.filter((tab) => tabs.includes(tab.key)).map((tab) => (
            <Button
              key={tab.key}
              type="button"
              variant={active === tab.key ? 'secondary' : 'ghost'}
              className="w-full shrink-0 justify-start text-start"
              onClick={() => onChange(tab.key)}
            >
              {tab.label}
            </Button>
          ))}
        </nav>
        <main className="min-w-0 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
