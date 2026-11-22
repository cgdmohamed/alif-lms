import { useState } from 'react';
import { useAuth } from './auth/AuthProvider';
import { Layout, visibleTabs, type TabKey } from './components/Layout';
import { BillingPage } from './pages/BillingPage';
import { LibraryPage } from './pages/LibraryPage';
import { LivePage } from './pages/LivePage';
import { LoginPage } from './pages/LoginPage';
import { MembersPage } from './pages/MembersPage';
import { OverviewPage } from './pages/OverviewPage';
import { SchoolsPage } from './pages/SchoolsPage';

export default function App() {
  const { session, me, checking } = useAuth();
  const [tab, setTab] = useState<TabKey>('overview');
  const [schoolId, setSchoolId] = useState('');

  if (checking) return <div className="loading-screen">جارٍ تحميل الجلسة...</div>;
  if (!session) return <LoginPage />;

  const allowed = visibleTabs(me, session);
  const current: TabKey = allowed.includes(tab) ? tab : 'overview';

  return (
    <Layout active={current} onChange={setTab}>
      {current === 'overview' && <OverviewPage onNavigate={setTab} />}
      {current === 'schools' && (
        <SchoolsPage
          onManage={(id, next) => {
            setSchoolId(id);
            setTab(next);
          }}
        />
      )}
      {current === 'library' && <LibraryPage />}
      {current === 'billing' && <BillingPage />}
      {current === 'live' && <LivePage />}
      {current === 'members' && <MembersPage schoolId={schoolId} onSchoolChange={setSchoolId} />}
    </Layout>
  );
}
