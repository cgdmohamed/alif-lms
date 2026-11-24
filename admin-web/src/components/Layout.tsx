import type { ReactNode } from 'react';
import {
  LayoutDashboard,
  LibraryBig,
  LogOut,
  Radio,
  ReceiptText,
  School,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import type { Me, Session } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { Button } from './ui';

export type TabKey = 'overview' | 'schools' | 'library' | 'billing' | 'live' | 'members';

const TABS: Array<{ key: TabKey; label: string; icon: LucideIcon }> = [
  { key: 'overview', label: 'نظرة عامة', icon: LayoutDashboard },
  { key: 'schools', label: 'المدارس', icon: School },
  { key: 'library', label: 'مكتبة الدورات', icon: LibraryBig },
  { key: 'billing', label: 'الفوترة والتراخيص', icon: ReceiptText },
  { key: 'live', label: 'اللقاءات', icon: Radio },
  { key: 'members', label: 'الأعضاء والصفوف', icon: UsersRound },
];

export const TAB_LABELS: Record<TabKey, string> = Object.fromEntries(
  TABS.map((tab) => [tab.key, tab.label]),
) as Record<TabKey, string>;

export function visibleTabs(me: Me | null, session: Session | null): TabKey[] {
  const globalRole = me?.globalRole ?? session?.user.globalRole;
  const schoolRole = me?.memberships[0]?.role ?? session?.user.schoolRole;
  if (globalRole === 'PLATFORM_OWNER') {
    return ['overview', 'schools', 'library', 'billing', 'live', 'members'];
  }
  if (schoolRole === 'SCHOOL_ADMIN') {
    return ['overview', 'library', 'billing', 'live', 'members'];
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
            <LogOut className="size-4" aria-hidden />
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
              <tab.icon className="size-4 shrink-0" aria-hidden />
              {tab.label}
            </Button>
          ))}
        </nav>
        <main className="min-w-0 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
