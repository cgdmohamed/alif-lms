import { useCallback, useEffect, useRef, useState } from 'react';
import type { LiveSession, SearchSelection, TrainerSearchHit } from './api/types';
import { useAuth } from './auth/AuthProvider';
import { notificationDeepLink } from './notifications/deepLink';
import {
  Layout,
  TAB_LABELS,
  managedSchool,
  visibleTabs,
  type NavAction,
  type TabKey,
} from './components/Layout';
import type { SearchIntent } from './components/GlobalSearch';
import { AccountPage } from './pages/AccountPage';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { AnnouncementMessagePage } from './pages/AnnouncementMessagePage';
import { AnnouncementsPage } from './pages/AnnouncementsPage';
import { BillingPage } from './pages/BillingPage';
import { CourseDetailsPage } from './pages/CourseDetailsPage';
import { Instructor360Page } from './pages/Instructor360Page';
import { InstructorsPage } from './pages/InstructorsPage';
import { LibraryPage } from './pages/LibraryPage';
import { LivePage } from './pages/LivePage';
import { LiveSessionPage } from './pages/LiveSessionPage';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { ReportsPage } from './pages/ReportsPage';
import { PageFrame, type PageArchetype } from './components/system';
import { School360Page } from './pages/School360Page';
import { SchoolsPage } from './pages/SchoolsPage';
import { StaffPage } from './pages/StaffPage';
import { Student360Page } from './pages/Student360Page';
import { DirectIndividualsPage } from './pages/DirectIndividualsPage';
import { SettingsPage } from './pages/SettingsPage';
import { InquiriesPage } from './pages/InquiriesPage';

/** Profile detail views, not sidebar tabs; keep a small back stack. */
type ProfileView =
  | { kind: 'account'; origin: TabKey }
  | { kind: 'announcement'; announcementId: string; origin: TabKey }
  | { kind: 'live'; sessionId: string; origin: TabKey }
  | { kind: 'student'; schoolId: string; membershipId: string; origin: TabKey }
  | { kind: 'instructor'; instructorId: string; instructorName: string; origin: TabKey }
  | {
      kind: 'school';
      schoolId: string;
      schoolName: string;
      initialTab: string;
      origin: TabKey;
      initialStaff?: TrainerSearchHit;
    }
  | { kind: 'course'; courseId: string; origin: TabKey };

function readAdminLocation(): { tab: TabKey; profile?: ProfileView } {
  const [, , tabKey, kind, ...parts] = window.location.pathname.replace(/\/+$/, '').split('/');
  const tab = tabKey && Object.hasOwn(TAB_LABELS, tabKey) ? tabKey as TabKey : 'overview';
  try {
    const [id, extra] = parts.map(decodeURIComponent);
    if (kind === 'account' && parts.length === 0) return { tab, profile: { kind, origin: tab } };
    if (!id || parts.length > 2) return { tab };
    if (kind === 'student' && extra) return { tab, profile: { kind, schoolId: id, membershipId: extra, origin: tab } };
    if (kind === 'school') return { tab, profile: { kind, schoolId: id, schoolName: 'المدرسة', initialTab: extra || 'overview', origin: tab } };
    if (parts.length !== 1) return { tab };
    switch (kind) {
      case 'announcement': return { tab, profile: { kind, announcementId: id, origin: tab } };
      case 'live': return { tab, profile: { kind, sessionId: id, origin: 'live' } };
      case 'course': return { tab, profile: { kind, courseId: id, origin: tab } };
      case 'instructor': return { tab, profile: { kind, instructorId: id, instructorName: '', origin: tab } };
    }
  } catch {
    // Malformed URL segments still allow the dashboard tab to open.
  }
  return { tab };
}

function adminPath(tab: TabKey, profile?: ProfileView): string {
  const base = tab === 'overview' && !profile ? '/admin' : `/admin/${tab}`;
  if (!profile) return base;
  const encode = encodeURIComponent;
  const prefix = `${base}/${profile.kind}`;
  switch (profile.kind) {
    case 'account': return prefix;
    case 'announcement': return `${prefix}/${encode(profile.announcementId)}`;
    case 'live': return `${prefix}/${encode(profile.sessionId)}`;
    case 'student': return `${prefix}/${encode(profile.schoolId)}/${encode(profile.membershipId)}`;
    case 'school': return `${prefix}/${encode(profile.schoolId)}/${encode(profile.initialTab)}`;
    case 'course': return `${prefix}/${encode(profile.courseId)}`;
    case 'instructor': return `${prefix}/${encode(profile.instructorId)}`;
  }
}

/** Routes coming from a service-worker notification click are base64url-encoded. */
function decodeNotificationParam(encoded: string): unknown {
  try {
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

export default function App() {
  const { session, me, checking } = useAuth();
  const [tab, setTab] = useState(() => readAdminLocation().tab);
  const [profiles, setProfiles] = useState<ProfileView[]>(() => {
    const { profile } = readAdminLocation();
    return profile ? [profile] : [];
  });
  const [pendingAction, setPendingAction] = useState<NavAction | null>(null);
  const [pendingInvoiceId, setPendingInvoiceId] = useState<string | null>(null);
  const sessionUserId = session?.user.id ?? '';
  const previousUserId = useRef('');
  const path = adminPath(tab, profiles.at(-1));
  const lastPath = useRef(path);
  const clearAction = useCallback(() => setPendingAction(null), []);
  const clearInvoice = useCallback(() => setPendingInvoiceId(null), []);
  const deepLinkRef = useRef<(route: unknown) => void>(() => {});

  useEffect(() => {
    const restoreLocation = () => {
      const { tab, profile } = readAdminLocation();
      lastPath.current = adminPath(tab, profile);
      setTab(tab);
      setProfiles(profile ? [profile] : []);
      setPendingAction(null);
      setPendingInvoiceId(null);
    };
    window.addEventListener('popstate', restoreLocation);
    return () => window.removeEventListener('popstate', restoreLocation);
  }, []);

  useEffect(() => {
    if (lastPath.current === path) return;
    lastPath.current = path;
    if (window.location.pathname !== path) window.history.pushState(null, '', path);
  }, [path]);

  // Service-worker clicks focus an existing tab and post the route here.
  useEffect(() => {
    const onMessage = (event: MessageEvent<unknown>) => {
      const data = event.data;
      if (typeof data !== 'object' || data === null) return;
      if ((data as { type?: unknown }).type !== 'alif:notification') return;
      const route = (data as { route?: unknown }).route;
      if (checking || !session?.accessToken) {
        sessionStorage.setItem('alif.admin.pendingNotificationRoute', JSON.stringify(route ?? null));
        return;
      }
      deepLinkRef.current(route);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [checking, session?.accessToken]);

  // Cold start from a notification: the worker opens `/admin?notification=<route>`.
  useEffect(() => {
    if (checking || !session?.accessToken) return;
    const encoded = new URLSearchParams(window.location.search).get('notification');
    const route = encoded ? decodeNotificationParam(encoded) : null;
    if (route) deepLinkRef.current(route);
    const pending = sessionStorage.getItem('alif.admin.pendingNotificationRoute');
    if (!route && pending) {
      try {
        deepLinkRef.current(JSON.parse(pending));
      } catch {
        // Ignore malformed queued routes.
      }
    }
    sessionStorage.removeItem('alif.admin.pendingNotificationRoute');
    if (!encoded) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('notification');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  }, [checking, session?.accessToken]);

  // A different login must not inherit the previous user's detail stack or school context.
  useEffect(() => {
    const previous = previousUserId.current;
    previousUserId.current = sessionUserId;
    if (!previous || previous === sessionUserId) return;
    setProfiles([]);
    setPendingAction(null);
    setPendingInvoiceId(null);
    setTab('overview');
  }, [sessionUserId]);

  if (checking) {
    return (
      <div className="loading-screen" role="status" aria-live="polite">
        جارٍ تحميل الجلسة...
      </div>
    );
  }
  if (!session) return <LoginPage />;

  const allowed = visibleTabs(me, session);
  const current: TabKey = allowed.includes(tab) ? tab : 'overview';
  const profile = profiles[profiles.length - 1];
  // Keep the originating list highlighted while a detail view is open.
  const activeTab: TabKey = profiles[0]?.origin ?? current;

  const goTab = (next: TabKey) => {
    setProfiles([]);
    setPendingAction(null);
    setPendingInvoiceId(null);
    setTab(next);
  };
  const popProfile = () => setProfiles((previous) => previous.slice(0, -1));

  const openStudent = (id: string, studentMembershipId: string, origin: TabKey = 'schools') => {
    setProfiles((previous) => [
      ...previous,
      { kind: 'student', schoolId: id, membershipId: studentMembershipId, origin },
    ]);
  };
  const openOwnSchool = (initialTab = 'members') => {
    const school = managedSchool(me, session);
    if (!school) return;
    setProfiles([
      {
        kind: 'school',
        schoolId: school.schoolId,
        schoolName: school.schoolName,
        initialTab,
        origin: current,
      },
    ]);
  };
  const openSchool = (
    id: string,
    schoolName: string,
    initialTab = 'overview',
    initialStaff?: TrainerSearchHit,
  ) => {
    setProfiles((previous) => [
      ...previous,
      { kind: 'school', schoolId: id, schoolName, initialTab, origin: current, initialStaff },
    ]);
  };
  const renameSchool = (id: string, schoolName: string) => {
    setProfiles((previous) =>
      previous.map((view) =>
        view.kind === 'school' && view.schoolId === id ? { ...view, schoolName } : view,
      ),
    );
  };
  const openCourse = (id: string) => {
    setPendingAction(null);
    setProfiles((previous) => [...previous, { kind: 'course', courseId: id, origin: 'library' }]);
  };
  const openInstructor = (instructorId: string, instructorName: string) => {
    setProfiles((previous) => [
      ...previous,
      { kind: 'instructor', instructorId, instructorName, origin: current },
    ]);
  };
  const openLive = (session: LiveSession) => {
    setPendingAction(null);
    setProfiles([{ kind: 'live', sessionId: session.id, origin: 'live' }]);
  };
  const openAccount = () => {
    setPendingAction(null);
    setProfiles([{ kind: 'account', origin: current }]);
  };

  const runAction = (action: NavAction) => {
    setPendingInvoiceId(null);
    if (action === 'manage-school') {
      setPendingAction(null);
      openOwnSchool('members');
      return;
    }
    if (
      action === 'create-student' ||
      action === 'create-class' ||
      action === 'create-run' ||
      action === 'import-students'
    ) {
      setPendingAction(action);
      openOwnSchool(action === 'create-run' ? 'course-runs' : 'members');
      return;
    }
    const target: TabKey =
      action === 'create-school'
        ? 'schools'
        : action === 'create-course'
          ? 'library'
          : action === 'create-invoice'
            ? 'billing'
            : 'live';
    setProfiles([]);
    setPendingAction(action);
    setTab(target);
  };

  const handleSearchResult = (selection: SearchSelection, intent?: SearchIntent) => {
    setProfiles([]);
    setPendingAction(null);
    setPendingInvoiceId(null);
    switch (selection.group) {
      case 'courses':
        setProfiles([{ kind: 'course', courseId: selection.item.id, origin: current }]);
        break;
      case 'students':
        setProfiles([
          {
            kind: 'student',
            schoolId: selection.item.schoolId,
            membershipId: selection.item.membershipId,
            origin: current,
          },
        ]);
        break;
      case 'schools':
        setProfiles([
          {
            kind: 'school',
            schoolId: selection.item.id,
            schoolName: selection.item.name,
            initialTab: 'overview',
            origin: current,
          },
        ]);
        break;
      case 'trainers':
        setProfiles([
          {
            kind: 'school',
            schoolId: selection.item.schoolId,
            schoolName: selection.item.schoolName,
            initialTab: intent === 'live' ? 'live' : 'staff',
            origin: current,
            initialStaff: intent === 'live' ? undefined : selection.item,
          },
        ]);
        break;
      case 'invoices':
        setTab('billing');
        setPendingInvoiceId(selection.item.id);
        break;
    }
  };

  const handleNotificationDeepLink = (input: unknown) => {
    const route = notificationDeepLink(input);
    setProfiles([]);
    setPendingAction(null);
    setPendingInvoiceId(null);
    const target: TabKey = allowed.includes(route.tab) ? route.tab : 'overview';

    // Announcement receipts work for every role, so open the message before
    // applying tab permissions or school-scoped route hints.
    if (route.announcementId) {
      setProfiles([
        {
          kind: 'announcement',
          announcementId: route.announcementId,
          origin: current,
        },
      ]);
      return;
    }
    if (route.openProfile) {
      setProfiles([{ kind: 'account', origin: current }]);
      return;
    }
    if (route.sessionId) {
      setTab('live');
      setProfiles([{ kind: 'live', sessionId: route.sessionId, origin: 'live' }]);
      return;
    }
    if (route.tab === 'schools' && route.schoolId) {
      setTab('schools');
      setProfiles([
        {
          kind: 'school',
          schoolId: route.schoolId,
          schoolName: route.schoolName ?? 'المدرسة',
          initialTab: route.tabKey ?? 'overview',
          origin: 'schools',
        },
      ]);
      return;
    }
    if (route.tab === 'billing' && route.invoiceId) {
      setTab('billing');
      setPendingInvoiceId(route.invoiceId);
      return;
    }
    if (route.tab === 'library' && route.courseId) {
      setTab('library');
      setProfiles([{ kind: 'course', courseId: route.courseId, origin: 'library' }]);
      return;
    }
    // Unknown hints (or ids without a dedicated view) just open the tab.
    setTab(target);
  };
  deepLinkRef.current = handleNotificationDeepLink;

  // The live studio owns the full viewport; the admin layout and sessions table stay hidden.
  if (profile?.kind === 'live') {
    return (
      <LiveSessionPage
        key={profile.sessionId}
        sessionId={profile.sessionId}
        backLabel={TAB_LABELS[profile.origin]}
        onBack={popProfile}
      />
    );
  }

  const backLabel = (index: number): string => {
    const parent = profiles[index - 1];
    if (parent?.kind === 'school') return parent.schoolName;
    if (parent?.kind === 'student') return 'ملف الطالب';
    if (parent?.kind === 'instructor') return 'ملف المحاضر';
    if (parent?.kind === 'course') return 'تفاصيل الدورة';
    return TAB_LABELS[profiles[index]?.origin ?? current];
  };
  const archetype: PageArchetype = profile
    ? profile.kind === 'course' ? 'focus' : 'profile'
    : current === 'overview' ? 'dashboard'
      : current === 'reports' ? 'analytics'
        : current === 'library' ? 'catalog' : 'data';

  return (
    <Layout
      active={activeTab}
      onChange={goTab}
      onAction={runAction}
      onOpenProfile={openAccount}
      onSearchResult={handleSearchResult}
      onNotificationDeepLink={handleNotificationDeepLink}
    >
      <PageFrame archetype={archetype}>
      {profile?.kind === 'instructor' ? (
        <Instructor360Page
          key={profile.instructorId}
          instructorId={profile.instructorId}
          instructorName={profile.instructorName}
          backLabel={backLabel(profiles.length - 1)}
          onBack={popProfile}
        />
      ) : profile?.kind === 'account' ? (
        <AccountPage
          backLabel={backLabel(profiles.length - 1)}
          onBack={popProfile}
        />
      ) : profile?.kind === 'announcement' ? (
        <AnnouncementMessagePage
          announcementId={profile.announcementId}
          backLabel={backLabel(profiles.length - 1)}
          onBack={popProfile}
        />
      ) : profile?.kind === 'course' ? (
        <CourseDetailsPage
          courseId={profile.courseId}
          backLabel={backLabel(profiles.length - 1)}
          onBack={popProfile}
          onOpenSession={openLive}
        />
      ) : profile?.kind === 'student' ? (
        <Student360Page
          schoolId={profile.schoolId}
          initialMembershipId={profile.membershipId}
          backLabel={backLabel(profiles.length - 1)}
          onBack={popProfile}
        />
      ) : profile?.kind === 'school' ? (
        <School360Page
          key={`${profile.schoolId}-${profile.initialTab}-${profile.initialStaff?.membershipId ?? ''}`}
          schoolId={profile.schoolId}
          initialTab={profile.initialTab}
          initialStaff={profile.initialStaff}
          backLabel={backLabel(profiles.length - 1)}
          onBack={popProfile}
          onStudent={(id, studentMembershipId) => openStudent(id, studentMembershipId, 'schools')}
          onNameChange={renameSchool}
          initialAction={pendingAction}
          onActionConsumed={clearAction}
        />
      ) : (
        <>
          {current === 'overview' && (
            <OverviewPage onNavigate={goTab} onManageSchool={openSchool} />
          )}
          {current === 'schools' && (
            <SchoolsPage
              onProfile={openSchool}
              initialAction={pendingAction}
              onActionConsumed={clearAction}
            />
          )}
          {current === 'library' && (
            <LibraryPage
              onOpenCourse={openCourse}
              initialAction={pendingAction}
              onActionConsumed={clearAction}
            />
          )}
          {current === 'billing' && (
            <BillingPage
              initialAction={pendingAction}
              onActionConsumed={clearAction}
              initialInvoiceId={pendingInvoiceId}
              onInvoiceConsumed={clearInvoice}
            />
          )}
          {current === 'announcements' && <AnnouncementsPage />}
          {current === 'live' && (
            <LivePage
              initialAction={pendingAction}
              onActionConsumed={clearAction}
              onManage={openLive}
            />
          )}
          {current === 'staff' && <StaffPage />}
          {current === 'instructors' && <InstructorsPage onProfile={openInstructor} />}
          {current === 'audit' && <AuditLogsPage />}
          {current === 'reports' && <ReportsPage />}
          {current === 'direct-individuals' && <DirectIndividualsPage />}
          {current === 'settings' && <SettingsPage />}
          {current === 'inquiries' && <InquiriesPage />}
        </>
      )}
      </PageFrame>
    </Layout>
  );
}
