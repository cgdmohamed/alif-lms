import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, getSession, initSession, saveSession, subscribeSession } from '../api/client';
import type { Me, Session } from '../api/types';
import { revokeExpoPushToken } from '../notifications/useExpoPush';

type AuthValue = {
  session: Session | null;
  me: Me | null;
  ready: boolean;
  login: (code: string) => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSessionState] = useState<Session | null>(getSession());
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeSession(() => setSessionState(getSession()));
    void initSession().finally(() => setReady(true));
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!session?.accessToken) {
      setMe(null);
      return;
    }
    let active = true;
    api<Me>('/auth/me')
      .then((value) => {
        if (active) setMe(value);
      })
      .catch(() => {
        if (active) setMe(null);
      });
    return () => {
      active = false;
    };
  }, [session?.accessToken]);

  const login = useCallback(async (code: string) => {
    const next = await api<Session>('/auth/student-login', {
      method: 'POST',
      body: { code },
      auth: false,
    });
    await saveSession(next);
  }, []);

  const logout = useCallback(async () => {
    // Revoke while the access token is still valid; failures are non-fatal.
    await revokeExpoPushToken();
    const current = getSession();
    if (current) {
      try {
        await api('/auth/logout', {
          method: 'POST',
          body: { refreshToken: current.refreshToken },
          auth: false,
        });
      } catch {
        // Always clear locally.
      }
    }
    await saveSession(null);
  }, []);

  const value = useMemo(
    () => ({ session, me, ready, login, logout }),
    [session, me, ready, login, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
