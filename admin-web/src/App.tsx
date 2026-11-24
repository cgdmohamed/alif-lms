import { useCallback, useEffect, useState } from 'react';
import type { SearchSelection, TrainerSearchHit } from './api/types';
import { useAuth } from './auth/AuthProvider';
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
import { BillingPage } from './pages/BillingPage';
import { CourseDetailsPage } from './pages/CourseDetailsPage';
import { LibraryPage } from './pages/LibraryPage';
import { LivePage } from './pages/LivePage';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { School360Page } from './pages/School360Page';
import { SchoolsPage } from './pages/SchoolsPage';
import { Student360Page } from './pages/Student360Page';

/** 360 profiles are detail views, not sidebar tabs; keep a small back stack. */
type ProfileView =
  | { kind: 'account'; origin: TabKey }
  | { kind: 'student'; schoolId: string; membershipId: string; origin: TabKey }
  | {
      kind: 'school';
      schoolId: string;
      schoolName: string;
      initialTab: string;
      origin: TabKey;
      initialStaff?: TrainerSearchHit;
    }
  | { kind: 'course'; courseId: string; origin: TabKey };

export default function App() {
  const { session, me, checking } = useAuth();
  const [tab, setTab] = useState<TabKey>('overview');
  const [profiles, setProfiles] = useState<ProfileView[]>([]);
  const [pendingAction, setPendingAction] = useState<NavAction | null>(null);
  const [pendingInvoiceId, setPendingInvoiceId] = useState<string | null>(null);
  const sessionUserId = session?.user.id ?? '';
  const clearAction = useCallback(() => setPendingAction(null), []);
  const clearInvoice = useCallback(() => setPendingInvoiceId(null), []);

  // A different login must not inherit the previous user's detail stack or school context.
  useEffect(() => {
    setProfiles([]);
    setPendingAction(null);
    setPendingInvoiceId(null);
    setTab('overview');
  }, [sessionUserId]);

  if (checking) return <div className="loading-screen">جارٍ تحميل الجلسة...</div>;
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
    if (action === 'create-student' || action === 'create-class' || action === 'import-students') {
      setPendingAction(action);
      openOwnSchool('members');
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

  const backLabel = (index: number): string => {
    const parent = profiles[index - 1];
    if (parent?.kind === 'school') return parent.schoolName;
    if (parent?.kind === 'student') return 'ملف الطالب 360';
    if (parent?.kind === 'course') return 'تفاصيل الدورة';
    return TAB_LABELS[profiles[index]?.origin ?? current];
  };

  return (
    <Layout
      active={activeTab}
      onChange={goTab}
      onAction={runAction}
      onOpenProfile={openAccount}
      onSearchResult={handleSearchResult}
    >
      {profile?.kind === 'account' ? (
        <AccountPage
          backLabel={backLabel(profiles.length - 1)}
          onBack={popProfile}
        />
      ) : profile?.kind === 'course' ? (
        <CourseDetailsPage
          courseId={profile.courseId}
          backLabel={backLabel(profiles.length - 1)}
          onBack={popProfile}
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
          {current === 'live' && (
            <LivePage initialAction={pendingAction} onActionConsumed={clearAction} />
          )}
        </>
      )}
    </Layout>
  );
}
