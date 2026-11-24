import type { ReactNode } from 'react';
import {
  LayoutDashboard,
  LibraryBig,
  LogOut,
  Plus,
  Radio,
  ReceiptText,
  School,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import type { Me, SearchSelection, Session } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { GlobalSearch, type SearchIntent } from './GlobalSearch';
import { ActionsMenuButton, Badge, Button } from './ui';

export type TabKey = 'overview' | 'schools' | 'library' | 'billing' | 'live';

export type NavAction =
  | 'manage-school'
  | 'create-school'
  | 'create-course'
  | 'create-invoice'
  | 'create-live'
  | 'create-student'
  | 'create-class'
  | 'import-students';

export type SchoolContext = { schoolId: string; schoolName: string };

export type PageActionProps = {
  initialAction?: NavAction | null;
  onActionConsumed?: () => void;
};

const TABS: Array<{ key: TabKey; label: string; icon: LucideIcon }> = [
  { key: 'overview', label: 'نظرة عامة', icon: LayoutDashboard },
  { key: 'schools', label: 'المدارس', icon: School },
  { key: 'library', label: 'مكتبة الدورات', icon: LibraryBig },
  { key: 'billing', label: 'الفوترة والتراخيص', icon: ReceiptText },
  { key: 'live', label: 'اللقاءات', icon: Radio },
];

const NAV_SECTIONS: Array<{ label: string; keys: TabKey[] }> = [
  { label: 'الرئيسية', keys: ['overview'] },
  { label: 'الإدارة', keys: ['schools', 'billing'] },
  { label: 'المحتوى واللقاءات', keys: ['library', 'live'] },
];

const ACTION_ITEMS: Record<NavAction, string> = {
  'manage-school': 'إدارة مدرستي',
  'create-school': 'مدرسة جديدة',
  'create-course': 'دورة جديدة',
  'create-invoice': 'فاتورة جديدة',
  'create-live': 'لقاء جديد',
  'create-student': 'طالب جديد',
  'create-class': 'صف جديد',
  'import-students': 'استيراد طلاب من CSV',
};

export const TAB_LABELS: Record<TabKey, string> = Object.fromEntries(
  TABS.map((tab) => [tab.key, tab.label]),
) as Record<TabKey, string>;

export const ROLE_LABELS: Record<string, string> = {
  PLATFORM_OWNER: 'مدير المنصة',
  PLATFORM_INSTRUCTOR: 'مدرس المنصة',
  SCHOOL_ADMIN: 'أدمن المدرسة',
  SCHOOL_TEACHER: 'معلم',
  STUDENT: 'طالب',
  NONE: 'مستخدم',
};

function resolveContext(me: Me | null, session: Session | null) {
  const globalRole = me?.globalRole ?? session?.user.globalRole;
  const membership =
    me?.memberships.find((row) => row.role === 'SCHOOL_ADMIN') ??
    me?.memberships.find((row) => row.role !== 'STUDENT') ??
    me?.memberships[0] ??
    null;
  const schoolRole = membership?.role ?? session?.user.schoolRole;
  return { globalRole, membership, schoolRole };
}

export function visibleTabs(me: Me | null, session: Session | null): TabKey[] {
  const { globalRole, schoolRole } = resolveContext(me, session);
  if (globalRole === 'PLATFORM_OWNER') {
    return ['overview', 'schools', 'library', 'billing', 'live'];
  }
  if (schoolRole === 'SCHOOL_ADMIN') {
    return ['overview', 'library', 'billing', 'live'];
  }
  if (schoolRole === 'SCHOOL_TEACHER' || globalRole === 'PLATFORM_INSTRUCTOR') {
    return ['overview', 'library', 'live'];
  }
  return ['overview'];
}

/** The school a non-owner staff member manages, used by sidebar shortcuts. */
export function managedSchool(me: Me | null, session: Session | null): SchoolContext | null {
  const { globalRole, membership } = resolveContext(me, session);
  if (globalRole === 'PLATFORM_OWNER') return null;
  if (membership && membership.role !== 'STUDENT') {
    return { schoolId: membership.schoolId, schoolName: membership.school.name };
  }
  if (session?.user.schoolId) {
    return { schoolId: session.user.schoolId, schoolName: 'مدرستي' };
  }
  return null;
}

export function navActions(me: Me | null, session: Session | null): NavAction[] {
  const { globalRole, schoolRole } = resolveContext(me, session);
  if (globalRole === 'PLATFORM_OWNER') {
    return ['create-school', 'create-course', 'create-invoice', 'create-live'];
  }
  if (schoolRole === 'SCHOOL_ADMIN') {
    return ['manage-school', 'create-student', 'create-class', 'import-students', 'create-live'];
  }
  if (schoolRole === 'SCHOOL_TEACHER' || globalRole === 'PLATFORM_INSTRUCTOR') {
    return ['create-live'];
  }
  return [];
}

export function Layout({
  active,
  onChange,
  onAction,
  onOpenProfile,
  onSearchResult,
  children,
}: {
  active: TabKey;
  onChange: (tab: TabKey) => void;
  onAction: (action: NavAction) => void;
  onOpenProfile: () => void;
  onSearchResult: (selection: SearchSelection, intent?: SearchIntent) => void;
  children: ReactNode;
}) {
  const { me, session, logout } = useAuth();
  const tabs = visibleTabs(me, session);
  const actions = navActions(me, session);
  const { globalRole, membership } = resolveContext(me, session);
  const contextLabel = membership
    ? `${membership.school.name} — ${ROLE_LABELS[membership.role] ?? membership.role}`
    : (ROLE_LABELS[globalRole ?? ''] ?? 'مستخدم');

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
        <div className="flex min-w-0 flex-1 items-center justify-end gap-2 sm:gap-4">
          <div className="w-full max-w-xs md:max-w-sm">
            <GlobalSearch onResult={onSearchResult} />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="justify-start gap-2 text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
            onClick={onOpenProfile}
            aria-label="فتح حسابي"
          >
            <UserRound className="size-4" aria-hidden />
            <span className="hidden leading-tight text-start sm:block">
              <strong className="block text-sm">{me?.name ?? session?.user.name}</strong>
              <small className="block text-xs text-primary-foreground/70">{contextLabel}</small>
            </span>
            <span className="sm:hidden">حسابي</span>
          </Button>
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
          <Badge tone="info" className="hidden max-w-full truncate md:inline-flex">
            {contextLabel}
          </Badge>

          {NAV_SECTIONS.map((section) => {
            const sectionTabs = TABS.filter(
              (tab) => section.keys.includes(tab.key) && tabs.includes(tab.key),
            );
            if (sectionTabs.length === 0) return null;
            return (
              <div key={section.label} className="flex shrink-0 items-center gap-1 md:block">
                <p className="hidden px-2 pb-1 pt-3 text-[11px] font-semibold text-muted-foreground md:block">
                  {section.label}
                </p>
                {sectionTabs.map((tab) => (
                  <Button
                    key={tab.key}
                    type="button"
                    variant={active === tab.key ? 'secondary' : 'ghost'}
                    className={
                      'w-full shrink-0 justify-start text-start ' +
                      (active === tab.key ? 'border-s-2 border-primary bg-primary/10 text-primary' : '')
                    }
                    aria-current={active === tab.key ? 'page' : undefined}
                    onClick={() => onChange(tab.key)}
                  >
                    <tab.icon className="size-4 shrink-0" aria-hidden />
                    {tab.label}
                  </Button>
                ))}
              </div>
            );
          })}

          {actions.length > 0 && (
            <div className="shrink-0 md:pt-3">
              <p className="hidden px-2 pb-1 text-[11px] font-semibold text-muted-foreground md:block">
                إجراءات سريعة
              </p>
              <ActionsMenuButton
                label="إجراء سريع"
                items={actions.map((action) => ({
                  label: ACTION_ITEMS[action],
                  onSelect: () => onAction(action),
                }))}
                className="w-full justify-start"
              >
                <Plus className="size-4" aria-hidden />
              </ActionsMenuButton>
            </div>
          )}
        </nav>
        <main className="min-w-0 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
