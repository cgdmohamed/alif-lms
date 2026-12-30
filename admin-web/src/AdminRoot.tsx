/**
 * Staff dashboard entry — extracted from main.tsx so both the admin and the
 * individuals sections are lazy chunks. The admin experience is identical.
 */
import { AuthProvider } from './auth/AuthProvider';
import { NotificationProvider } from './notifications/NotificationProvider';
import App from './App';
import { ResetPasswordPage } from './pages/ResetPasswordPage';

export default function AdminRoot() {
  if (window.location.pathname === '/admin/reset-password') return <ResetPasswordPage />;
  return (
    <AuthProvider>
      <NotificationProvider>
        <App />
      </NotificationProvider>
    </AuthProvider>
  );
}
