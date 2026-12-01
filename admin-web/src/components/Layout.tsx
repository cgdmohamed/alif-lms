import type { ReactNode } from 'react';
import {
  BarChart3,
  BookPlus,
  Building2,
  FileUp,
  GraduationCap,
  LayoutDashboard,
  LibraryBig,
  LogOut,
  Megaphone,
  Radio,
  ReceiptText,
  School,
  ShieldCheck,
  UserPlus,
  UserRound,
  UsersRound,
  Video,
  type LucideIcon,
} from 'lucide-react';
import type { GlobalRole, Me, PlatformPermission, SearchSelection, Session } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { GlobalSearch, type SearchIntent } from './GlobalSearch';
import { NotificationBell } from './NotificationPanel';
import { Badge, Button } from './ui';

export type TabKey =
  | 'overview'
  | 'schools'
  | 'library'
  | 'billing'
  | 'live'
  | 'announcements'
  | 'staff'
  | 'instructors'
  | 'audit'
  | 'reports';

export type NavAction =
  | 'manage-school'
  | 'create-school'
  | 'create-course'
  | 'create-invoice'
  | 'create-live'
  | 'create-student'
  | 'create-class'
  | 'create-run'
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
  { key: 'announcements', label: 'الإعلانات', icon: Megaphone },
  { key: 'staff', label: 'فريق المنصة', icon: ShieldCheck },
  { key: 'instructors', label: 'المحاضرون', icon: GraduationCap },
  { key: 'audit', label: 'سجل التدقيق', icon: ShieldCheck },
  { key: 'reports', label: 'التقارير', icon: BarChart3 },
];

const NAV_SECTIONS: Array<{ label: string; keys: TabKey[] }> = [
  { label: 'الرئيسية', keys: ['overview'] },
  { label: 'الإدارة', keys: ['schools', 'billing', 'announcements', 'staff', 'instructors', 'audit', 'reports'] },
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
  'create-run': 'مجموعة تدريبية جديدة',
  'import-students': 'استيراد طلاب من CSV',
};

const ACTION_ICONS: Record<NavAction, LucideIcon> = {
  'manage-school': School,
  'create-school': Building2,
  'create-course': BookPlus,
  'create-invoice': ReceiptText,
  'create-live': Video,
  'create-student': UserPlus,
  'create-class': UsersRound,
  'create-run': GraduationCap,
  'import-students': FileUp,
};

export const TAB_LABELS: Record<TabKey, string> = Object.fromEntries(
  TABS.map((tab) => [tab.key, tab.label]),
) as Record<TabKey, string>;

export const ROLE_LABELS: Record<string, string> = {
  PLATFORM_OWNER: 'مدير المنصة',
  PLATFORM_OPERATIONS: 'عمليات المنصة',
  PLATFORM_CONTENT_MANAGER: 'مدير محتوى المنصة',
  PLATFORM_FINANCE: 'مالية المنصة',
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

const STAFF_ROLES: GlobalRole[] = ['PLATFORM_OWNER', 'PLATFORM_OPERATIONS'];

/** Staff UI is permission-driven; session roles are only a fallback before /auth/me resolves. */
export function canViewStaff(me: Me | null, session: Session | null): boolean {
  if (me) return Boolean(me.permissions?.includes('STAFF_READ'));
  return Boolean(session?.user.globalRoles?.some((role) => STAFF_ROLES.includes(role)));
}

export function hasPlatformPermission(me: Me | null, permission: PlatformPermission): boolean {
  return Boolean(me?.permissions?.includes(permission));
}

/** Reports reuse existing static roles; the server repeats every check. */
export function canViewReports(me: Me | null, session: Session | null): boolean {
  const { globalRole, schoolRole } = resolveContext(me, session);
  return (
    globalRole === 'PLATFORM_OWNER' ||
    hasPlatformPermission(me, 'SCHOOL_MANAGE') ||
    hasPlatformPermission(me, 'FINANCE_MANAGE') ||
    schoolRole === 'SCHOOL_ADMIN' ||
    schoolRole === 'SCHOOL_TEACHER'
  );
}

export function visibleTabs(me: Me | null, session: Session | null): TabKey[] {
  const { globalRole, schoolRole } = resolveContext(me, session);
  const staffTabs: TabKey[] = canViewStaff(me, session) ? ['staff', 'instructors'] : [];
  const schoolManageTab: TabKey[] = hasPlatformPermission(me, 'SCHOOL_MANAGE') ? ['schools'] : [];
  const financeTab: TabKey[] = hasPlatformPermission(me, 'FINANCE_MANAGE') ? ['billing'] : [];
  // Audit is not a new static permission: only the owner and school admins may
  // read the log, and the server scopes school admins to their own schoolId.
  const auditTab: TabKey[] =
    globalRole === 'PLATFORM_OWNER' || schoolRole === 'SCHOOL_ADMIN' ? ['audit'] : [];
  const reportsTab: TabKey[] = canViewReports(me, session) ? ['reports'] : [];
  if (globalRole === 'PLATFORM_OWNER') {
    return [
      'overview',
      'schools',
      'library',
      'billing',
      'live',
      'announcements',
      ...staffTabs,
      ...auditTab,
      ...reportsTab,
    ];
  }
  // Operations can inspect and manage schools through SCHOOL_MANAGE; the rest
  // of the platform tabs remain owner-only.
  if (globalRole === 'PLATFORM_OPERATIONS') {
    return ['overview', ...schoolManageTab, ...financeTab, ...staffTabs, ...reportsTab];
  }
  if (hasPlatformPermission(me, 'FINANCE_MANAGE')) {
    return ['overview', ...financeTab, ...staffTabs, ...reportsTab];
  }
  if (schoolRole === 'SCHOOL_ADMIN') {
    return [
      'overview',
      'library',
      'billing',
      'live',
      'announcements',
      ...staffTabs,
      ...auditTab,
      ...reportsTab,
    ];
  }
  if (schoolRole === 'SCHOOL_TEACHER' || globalRole === 'PLATFORM_INSTRUCTOR') {
    return ['overview', 'library', 'live', ...staffTabs, ...reportsTab];
  }
  return ['overview', ...staffTabs];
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
  if (hasPlatformPermission(me, 'FINANCE_MANAGE')) {
    return ['create-invoice'];
  }
  if (schoolRole === 'SCHOOL_ADMIN') {
    return [
      'manage-school',
      'create-student',
      'create-class',
      'create-run',
      'import-students',
      'create-live',
    ];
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
  onNotificationDeepLink,
  children,
}: {
  active: TabKey;
  onChange: (tab: TabKey) => void;
  onAction: (action: NavAction) => void;
  onOpenProfile: () => void;
  onSearchResult: (selection: SearchSelection, intent?: SearchIntent) => void;
  onNotificationDeepLink: (route: unknown) => void;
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
    <div className="app-shell flex min-h-screen flex-col">
      <header className="app-header text-foreground">
        <div className="app-container flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 md:flex-nowrap md:px-6 md:py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="glass-surface grid size-10 shrink-0 place-items-center rounded-lg text-base font-semibold text-primary">
              أ
            </span>
            <div className="min-w-0 leading-tight">
              <strong className="block truncate text-sm">منصة ألف</strong>
              <small className="block truncate text-xs text-muted-foreground">لوحة الإدارة</small>
            </div>
          </div>

          <div className="order-3 flex w-full min-w-0 items-center gap-2 md:order-none md:w-auto md:flex-1 md:justify-start">
            <div className="min-w-0 flex-1 md:max-w-xs lg:max-w-md">
              <GlobalSearch onResult={onSearchResult} />
            </div>
          </div>

          <div className="order-2 flex min-w-0 flex-wrap items-center justify-start gap-2 md:order-none md:justify-end">
            {actions.length > 0 && (
              <div
                role="group"
                aria-label="إجراءات سريعة"
                className="flex min-w-0 flex-wrap items-center gap-1"
              >
                {actions.map((action) => {
                  const Icon = ACTION_ICONS[action];
                  return (
                    <Button
                      key={action}
                      type="button"
                      variant="ghost"
                      size="sm"
                      title={ACTION_ITEMS[action]}
                      aria-label={ACTION_ITEMS[action]}
                      onClick={() => onAction(action)}
                      className="min-w-9 gap-2 px-2 text-foreground hover:bg-primary/10 hover:text-primary"
                    >
                      <Icon className="size-4" aria-hidden />
                      <span className="hidden xl:inline">{ACTION_ITEMS[action]}</span>
                    </Button>
                  );
                })}
              </div>
            )}
            <NotificationBell onDeepLink={onNotificationDeepLink} />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-9 justify-start gap-2 rounded-md px-3 py-2 text-foreground hover:bg-primary/10 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
              onClick={onOpenProfile}
              aria-label="فتح حسابي"
            >
              <UserRound className="size-4" aria-hidden />
              <span className="hidden leading-tight text-start lg:block">
                <strong className="block truncate text-sm">{me?.name ?? session?.user.name}</strong>
                <small className="block truncate text-xs text-muted-foreground">{contextLabel}</small>
              </span>
              <span className="lg:hidden">حسابي</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-w-9 gap-2 px-2 text-foreground hover:bg-destructive/10 hover:text-destructive"
              onClick={() => void logout()}
              aria-label="تسجيل الخروج"
            >
              <LogOut className="size-4" aria-hidden />
              خروج
            </Button>
          </div>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[240px_minmax(0,1fr)]">
        <nav
          aria-label="القائمة الرئيسية"
          className="app-nav flex snap-x snap-mandatory gap-2 overflow-x-auto md:sticky md:top-16 md:h-[calc(100vh-4rem)] md:flex-col md:overflow-visible md:overflow-y-auto"
        >
          <Badge tone="info" className="hidden max-w-full shrink-0 truncate md:inline-flex">
            {contextLabel}
          </Badge>

          {NAV_SECTIONS.map((section) => {
            const sectionTabs = TABS.filter(
              (tab) => section.keys.includes(tab.key) && tabs.includes(tab.key),
            );
            if (sectionTabs.length === 0) return null;
            return (
              <div key={section.label} className="flex shrink-0 snap-start items-center gap-2 md:block">
                <p className="hidden px-2 pb-2 pt-4 text-xs font-medium text-muted-foreground md:block">
                  {section.label}
                </p>
                <div className="flex items-center gap-2 md:flex-col md:items-stretch">
                  {sectionTabs.map((tab) => (
                    <Button
                      key={tab.key}
                      type="button"
                      variant={active === tab.key ? 'secondary' : 'ghost'}
                      className={
                        'min-w-max shrink-0 justify-start text-start md:w-full ' +
                        (active === tab.key
                          ? 'border-s-2 border-primary bg-primary/10 text-primary'
                          : '')
                      }
                      aria-current={active === tab.key ? 'page' : undefined}
                      onClick={() => onChange(tab.key)}
                    >
                      <tab.icon className="size-4 shrink-0" aria-hidden />
                      {tab.label}
                    </Button>
                  ))}
                </div>
              </div>
            );
          })}
        </nav>
        <main className="app-main" id="main-content">
          <div className="app-container">{children}</div>
        </main>
      </div>
    </div>
  );
}
