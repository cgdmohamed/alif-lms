import { useState } from 'react';
import { useAuth } from './auth/AuthProvider';
import { Layout, visibleTabs, type TabKey } from './components/Layout';
import { BillingPage } from './pages/BillingPage';
import { LibraryPage } from './pages/LibraryPage';
import { LivePage } from './pages/LivePage';
import { LoginPage } from './pages/LoginPage';
import { MembersPage } from './pages/MembersPage';
import { OverviewPage } from './pages/OverviewPage';
import { School360Page } from './pages/School360Page';
import { SchoolsPage } from './pages/SchoolsPage';
import { Student360Page } from './pages/Student360Page';

export default function App() {
  const { session, me, checking } = useAuth();
  const [tab, setTab] = useState<TabKey>('overview');
  const [schoolId, setSchoolId] = useState('');
  const [membershipId, setMembershipId] = useState('');

  if (checking) return <div className="loading-screen">جارٍ تحميل الجلسة...</div>;
  if (!session) return <LoginPage />;

  const allowed = visibleTabs(me, session);
  const current: TabKey = allowed.includes(tab) ? tab : 'overview';

  const openStudent = (id: string, studentMembershipId: string) => {
    setSchoolId(id);
    setMembershipId(studentMembershipId);
    setTab('student360');
  };

  return (
    <Layout active={current} onChange={setTab}>
      {current === 'overview' && <OverviewPage onNavigate={setTab} />}
      {current === 'schools' && (
        <SchoolsPage
          onManage={(id, next) => {
            setSchoolId(id);
            setTab(next);
          }}
          onProfile={(id) => {
            setSchoolId(id);
            setTab('school360');
          }}
        />
      )}
      {current === 'school360' && (
        <School360Page
          schoolId={schoolId}
          onSchoolChange={setSchoolId}
          onStudent={openStudent}
        />
      )}
      {current === 'library' && <LibraryPage />}
      {current === 'billing' && <BillingPage />}
      {current === 'live' && <LivePage />}
      {current === 'members' && (
        <MembersPage
          schoolId={schoolId}
          onSchoolChange={setSchoolId}
          onStudentProfile={openStudent}
        />
      )}
      {current === 'student360' && (
        <Student360Page
          schoolId={schoolId}
          onSchoolChange={setSchoolId}
          initialMembershipId={membershipId}
          onStudentChange={setMembershipId}
        />
      )}
    </Layout>
  );
}
