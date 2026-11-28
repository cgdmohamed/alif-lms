import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSyncExternalStore } from 'react';
import { api, authStore, notificationsApi } from '../api/client';
import type { Me, Session } from '../api/types';
import { currentWebPushToken } from '../notifications/webPush';

type AuthValue = {
  session: Session | null;
  me: Me | null;
  checking: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

const subscribe = (listener: () => void) => authStore.subscribe(listener);
const getSnapshot = () => authStore.get();

export function AuthProvider({ children }: { children: ReactNode }) {
  const session = useSyncExternalStore(subscribe, getSnapshot);
  const [me, setMe] = useState<Me | null>(null);
  const [checking, setChecking] = useState(Boolean(session));

  const refreshMe = useCallback(async () => {
    if (!authStore.get()) {
      setMe(null);
      setChecking(false);
      return;
    }
    try {
      setMe(await api<Me>('/auth/me'));
    } catch {
      // The client already cleared an expired session on 401.
      setMe(null);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void refreshMe();
  }, [session?.accessToken, refreshMe]);

  const login = useCallback(async (email: string, password: string) => {
    const next = await api<Session>('/auth/login', {
      method: 'POST',
      body: { email, password },
      auth: false,
    });
    authStore.set(next);
  }, []);

  const logout = useCallback(async () => {
    const current = authStore.get();
    if (current) {
      // The browser subscription outlives the web session, so release the
      // server-side registration while this account still owns it. Otherwise
      // the next account on the same browser gets 403 from enablePush().
      try {
        const pushToken = await currentWebPushToken();
        if (pushToken) await notificationsApi.unsubscribePush(pushToken);
      } catch {
        // A failed push revocation must not prevent local logout.
      }
      try {
        await api('/auth/logout', {
          method: 'POST',
          body: { refreshToken: current.refreshToken },
          auth: false,
        });
      } catch {
        // Local logout must succeed even if the server is unreachable.
      }
    }
    authStore.set(null);
    setMe(null);
  }, []);

  const value = useMemo(
    () => ({ session, me, checking, login, logout, refreshMe }),
    [session, me, checking, login, logout, refreshMe],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
