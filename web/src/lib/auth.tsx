import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { z } from 'zod';
import { getJson, postJson, setUnauthorizedHandler } from './api';
import { personaDraft } from './persona-draft';
import { sessionStateSchema, type SessionState } from './schemas';

/** The browser's view of the session. The CSRF token lives in memory only. */
export interface Auth {
  state: SessionState | null;
  /** True while the first session check runs. */
  loading: boolean;
  csrfToken: string | undefined;
  login(password: string): Promise<void>;
  logout(): Promise<void>;
  logoutAll(): Promise<void>;
  /** Re-reads the session state. */
  refresh(): Promise<void>;
}

const AuthContext = createContext<Auth | null>(null);

const loggedOutSchema = z.object({ state: z.string() });

/** Provides {@link Auth} to the app. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState | null>(null);
  const [loading, setLoading] = useState(true);
  const queryClient = useQueryClient();

  const refresh = useCallback(async () => {
    try {
      setState(await getJson('/auth/session', sessionStateSchema));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      queryClient.clear();
      personaDraft.clear();
      setState((s) => (s?.state === 'authenticated' ? { state: 'anonymous' } : s));
    });
    return () => {
      setUnauthorizedHandler(null);
    };
  }, [queryClient]);

  const csrfToken = state?.state === 'authenticated' ? state.csrfToken : undefined;

  const value = useMemo<Auth>(
    () => ({
      state,
      loading,
      csrfToken,
      login: async (password) => {
        setState(await postJson('/auth/login', { password }, sessionStateSchema));
      },
      logout: async () => {
        await postJson('/auth/logout', {}, loggedOutSchema, csrfToken);
        queryClient.clear();
        personaDraft.clear();
        setState({ state: 'anonymous' });
      },
      logoutAll: async () => {
        await postJson('/auth/logout-all', {}, loggedOutSchema, csrfToken);
        queryClient.clear();
        personaDraft.clear();
        setState({ state: 'anonymous' });
      },
      refresh,
    }),
    [state, loading, csrfToken, queryClient, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** The current {@link Auth}. */
export function useAuth(): Auth {
  const ctx = useContext(AuthContext);
  if (ctx === null) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
