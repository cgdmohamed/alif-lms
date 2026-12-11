/**
 * Staff dashboard entry — extracted from main.tsx so both the admin and the
 * individuals sections are lazy chunks. The admin experience is identical.
 */
import { AuthProvider } from './auth/AuthProvider';
import { NotificationProvider } from './notifications/NotificationProvider';
import App from './App';

export default function AdminRoot() {
  return (
    <AuthProvider>
      <NotificationProvider>
        <App />
      </NotificationProvider>
    </AuthProvider>
  );
}
