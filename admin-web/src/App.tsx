import { useEffect, useState } from 'react';
import { useAuth } from './auth/AuthProvider';
import { Layout, TAB_LABELS, visibleTabs, type TabKey } from './components/Layout';
import { BillingPage } from './pages/BillingPage';
import { CourseDetailsPage } from './pages/CourseDetailsPage';
import { LibraryPage } from './pages/LibraryPage';
import { LivePage } from './pages/LivePage';
import { LoginPage } from './pages/LoginPage';
import { MembersPage } from './pages/MembersPage';
import { OverviewPage } from './pages/OverviewPage';
import { School360Page } from './pages/School360Page';
import { SchoolsPage } from './pages/SchoolsPage';
import { Student360Page } from './pages/Student360Page';

/** 360 profiles are detail views, not sidebar tabs; keep a small back stack. */
type ProfileView =
  | { kind: 'student'; schoolId: string; membershipId: string; origin: TabKey }
  | { kind: 'school'; schoolId: string; schoolName: string; origin: TabKey }
  | { kind: 'course'; courseId: string; origin: TabKey };

export default function App() {
  const { session, me, checking } = useAuth();
  const [tab, setTab] = useState<TabKey>('overview');
  const [schoolId, setSchoolId] = useState('');
  const [profiles, setProfiles] = useState<ProfileView[]>([]);
  const sessionUserId = session?.user.id ?? '';

  // A different login must not inherit the previous user's detail stack or school context.
  useEffect(() => {
    setProfiles([]);
    setTab('overview');
    setSchoolId('');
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
    setTab(next);
  };
  const popProfile = () => setProfiles((previous) => previous.slice(0, -1));

  const openStudent = (id: string, studentMembershipId: string, origin: TabKey = 'members') => {
    setSchoolId(id);
    setProfiles((previous) => [
      ...previous,
      { kind: 'student', schoolId: id, membershipId: studentMembershipId, origin },
    ]);
  };
  const openSchool = (id: string, schoolName: string) => {
    setSchoolId(id);
    setProfiles((previous) => [
      ...previous,
      { kind: 'school', schoolId: id, schoolName, origin: 'schools' },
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
    setProfiles((previous) => [...previous, { kind: 'course', courseId: id, origin: 'library' }]);
  };

  const backLabel = (index: number): string => {
    const parent = profiles[index - 1];
    if (parent?.kind === 'school') return parent.schoolName;
    if (parent?.kind === 'student') return 'ملف الطالب 360';
    if (parent?.kind === 'course') return 'تفاصيل الدورة';
    return TAB_LABELS[profiles[index]?.origin ?? current];
  };

  return (
    <Layout active={activeTab} onChange={goTab}>
      {profile?.kind === 'course' ? (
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
          schoolId={profile.schoolId}
          backLabel={backLabel(profiles.length - 1)}
          onBack={popProfile}
          onStudent={(id, studentMembershipId) => openStudent(id, studentMembershipId, 'schools')}
          onNameChange={renameSchool}
        />
      ) : (
        <>
          {current === 'overview' && <OverviewPage onNavigate={goTab} />}
          {current === 'schools' && (
            <SchoolsPage
              onManage={(id, next) => {
                setSchoolId(id);
                goTab(next);
              }}
              onProfile={openSchool}
            />
          )}
          {current === 'library' && <LibraryPage onOpenCourse={openCourse} />}
          {current === 'billing' && <BillingPage />}
          {current === 'live' && <LivePage />}
          {current === 'members' && (
            <MembersPage
              schoolId={schoolId}
              onSchoolChange={setSchoolId}
              onStudentProfile={openStudent}
            />
          )}
        </>
      )}
    </Layout>
  );
}
