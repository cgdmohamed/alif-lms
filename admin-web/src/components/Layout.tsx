import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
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
  Menu,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Radio,
  ReceiptText,
  School,
  Settings,
  MessageSquareText,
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
import { Button } from './ui';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
import { DropdownMenu } from 'radix-ui';
import alifLogo from '../../../mobile/assets/images/alif-logo.png';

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
  | 'reports'
  | 'direct-individuals'
  | 'settings'
  | 'inquiries';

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
  { key: 'audit', label: 'سجل إجراءات الإدارة', icon: ShieldCheck },
  { key: 'reports', label: 'التقارير', icon: BarChart3 },
  { key: 'direct-individuals', label: 'الأفراد', icon: UserPlus },
  { key: 'settings', label: 'الإعدادات العامة', icon: Settings },
  { key: 'inquiries', label: 'طلبات التواصل', icon: MessageSquareText },
];

const NAV_SECTIONS: Array<{ label: string; keys: TabKey[] }> = [
  { label: 'الرئيسية', keys: ['overview'] },
  { label: 'الإدارة', keys: ['schools', 'billing', 'announcements', 'staff', 'instructors', 'audit', 'reports'] },
  { label: 'المحتوى واللقاءات', keys: ['library', 'live'] },
  { label: 'الأفراد', keys: ['direct-individuals'] },
  { label: 'النظام', keys: ['inquiries', 'settings'] },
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
  // Individuals workspace: visible to anyone with INDIVIDUALS_READ.
  const directTabs: TabKey[] = hasPlatformPermission(me, 'INDIVIDUALS_READ') ? ['direct-individuals'] : [];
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
      ...directTabs,
      'inquiries',
      'settings',
    ];
  }
  // Operations can inspect and manage schools through SCHOOL_MANAGE; the rest
  // of the platform tabs remain owner-only.
  if (globalRole === 'PLATFORM_OPERATIONS') {
    return ['overview', ...schoolManageTab, ...financeTab, ...staffTabs, ...reportsTab, ...directTabs];
  }
  if (hasPlatformPermission(me, 'FINANCE_MANAGE')) {
    return ['overview', ...financeTab, ...staffTabs, ...reportsTab, ...directTabs];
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
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const mobileNavTrigger = useRef<HTMLButtonElement>(null);
  const tabs = visibleTabs(me, session);
  const actions = navActions(me, session);
  const { globalRole, membership } = resolveContext(me, session);
  const contextLabel = membership
    ? `${membership.school.name} — ${ROLE_LABELS[membership.role] ?? membership.role}`
    : (ROLE_LABELS[globalRole ?? ''] ?? 'مستخدم');

  const navigation = (compact: boolean) => (
    <nav aria-label="القائمة الرئيسية" className="app-nav flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
      {NAV_SECTIONS.map((section) => {
        const sectionTabs = TABS.filter((tab) => section.keys.includes(tab.key) && tabs.includes(tab.key));
        if (!sectionTabs.length) return null;
        return (
          <div key={section.label} className="min-w-0">
            {!compact && <p className="px-3 pb-2 pt-3 text-xs font-medium text-muted-foreground">{section.label}</p>}
            <div className="flex flex-col gap-1">
              {sectionTabs.map((tab) => (
                <Button
                  key={tab.key}
                  type="button"
                  variant={active === tab.key ? 'secondary' : 'ghost'}
                  className={'min-h-11 w-full font-medium ' + (compact ? 'justify-center px-0' : 'justify-start px-3') +
                    (active === tab.key ? ' bg-accent text-primary' : ' text-muted-foreground')}
                  aria-label={tab.label}
                  title={compact ? tab.label : undefined}
                  aria-current={active === tab.key ? 'page' : undefined}
                  onClick={() => { onChange(tab.key); setMobileNavOpen(false); }}
                >
                  <tab.icon className="size-5 shrink-0" strokeWidth={1.75} aria-hidden />
                  {!compact && tab.label}
                </Button>
              ))}
            </div>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="app-shell flex min-h-screen flex-col">
      <a href="#main-content" className="sr-only z-50 bg-card p-3 focus:not-sr-only focus:fixed focus:start-4 focus:top-4">تجاوز إلى المحتوى</a>
      <header className="app-header text-foreground">
        <div className="flex min-h-[72px] flex-wrap items-center gap-3 px-4 py-3 lg:flex-nowrap lg:px-6">
          <Button ref={mobileNavTrigger} type="button" variant="ghost" size="icon" className="lg:hidden" aria-label="فتح القائمة الرئيسية" onClick={() => setMobileNavOpen(true)}>
            <Menu className="size-5" aria-hidden />
          </Button>
          <div className="flex min-w-0 items-center gap-3">
            <img src={alifLogo} alt="ألف المستقبل" className="size-11 shrink-0 rounded-md bg-white object-contain" />
            <div className="min-w-0 leading-tight">
              <strong className="block truncate text-sm">منصة ألف</strong>
              <small className="block truncate text-xs text-muted-foreground">لوحة الإدارة</small>
            </div>
          </div>

          <div className="order-3 flex w-full min-w-0 items-center gap-2 lg:order-none lg:ms-4 lg:w-auto lg:flex-1">
            <div className="min-w-0 flex-1 lg:max-w-md">
              <GlobalSearch onResult={onSearchResult} />
            </div>
          </div>

          <div className="ms-auto flex min-w-0 items-center gap-1 sm:gap-2">
            {actions.length > 0 && (
              <DropdownMenu.Root dir="rtl">
                <DropdownMenu.Trigger asChild>
                  <Button type="button" size="sm" className="min-h-10" aria-label="إجراءات سريعة">
                    <Plus className="size-4" aria-hidden /><span className="hidden sm:inline">إنشاء جديد</span>
                  </Button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content align="end" sideOffset={8} className="z-50 min-w-56 max-w-[calc(100vw-2rem)] rounded-xl border bg-popover p-2 text-popover-foreground shadow-floating">
                    {actions.map((action) => {
                      const Icon = ACTION_ICONS[action];
                      return <DropdownMenu.Item key={action} onSelect={() => onAction(action)} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm outline-none focus:bg-accent focus:text-primary">
                        <Icon className="size-4" aria-hidden />{ACTION_ITEMS[action]}
                      </DropdownMenu.Item>;
                    })}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            )}
            <NotificationBell onDeepLink={onNotificationDeepLink} />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-10 justify-start gap-2 px-2 text-foreground hover:bg-primary/10 hover:text-primary"
              onClick={onOpenProfile}
              aria-label="فتح حسابي"
            >
              <UserRound className="size-4" aria-hidden />
              <span className="hidden leading-tight text-start lg:block">
                <strong className="block truncate text-sm">{me?.name ?? session?.user.name}</strong>
                <small className="block truncate text-xs text-muted-foreground">{contextLabel}</small>
              </span>
              <span className="hidden sm:inline lg:hidden">حسابي</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-10 min-w-9 gap-2 px-2 text-foreground hover:bg-destructive/10 hover:text-destructive"
              onClick={() => void logout()}
              aria-label="تسجيل الخروج"
            >
              <LogOut className="size-4" aria-hidden />
              <span className="hidden sm:inline">خروج</span>
            </Button>
          </div>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[var(--nav-width)_minmax(0,1fr)]" style={{ '--nav-width': collapsed ? '72px' : '256px' } as CSSProperties}>
        <aside className="sticky top-[72px] hidden h-[calc(100dvh-72px)] min-h-0 flex-col border-e bg-card lg:flex">
          {navigation(collapsed)}
          <div data-slot="sidebar-footer" className="mt-auto flex shrink-0 justify-end border-t p-3">
            <Button type="button" variant="ghost" size="icon" aria-label={collapsed ? 'توسيع القائمة الرئيسية' : 'طي القائمة الرئيسية'} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
              {collapsed ? <PanelRightOpen aria-hidden /> : <PanelRightClose aria-hidden />}
            </Button>
          </div>
        </aside>
        <main className="app-main ambient-surface" id="main-content" tabIndex={-1}>
          <div className="app-container">{children}</div>
        </main>
      </div>
      <Dialog open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <DialogContent
          className="!inset-y-0 !start-0 !end-auto !mx-0 !h-dvh !max-h-dvh !w-[min(320px,90vw)] !max-w-none !translate-x-0 !translate-y-0 !rounded-none !p-0"
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            mobileNavTrigger.current?.focus();
          }}
        >
          <DialogHeader className="border-b ps-5 pe-16 py-5"><DialogTitle>القائمة الرئيسية</DialogTitle></DialogHeader>
          {navigation(false)}
        </DialogContent>
      </Dialog>
    </div>
  );
}
