import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { api, ApiError } from '../api/client';
import type { User } from '../api/types';
import { useI18n } from '../i18n/i18n-context';
import { AuthContext, type Auth } from './auth-context';

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { setLocale } = useI18n();
  const me = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api.get<User>('/auth/me');
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return null;
        throw error;
      }
    },
    staleTime: Infinity,
  });
  const user = me.data ?? null;

  useEffect(() => {
    if (user) setLocale(user.locale);
  }, [user, setLocale]);

  // Another user's data must not stay in the cache, but the 'me' query must: clear() would remove
  // it too, and the useQuery above would stay on the removed query and never see the new user.
  const switchUser = (next: User | null) => {
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
    queryClient.setQueryData(['me'], next);
  };

  const value: Auth = {
    user,
    loading: me.isPending,
    signIn: async (email, password) => {
      const signedIn = await api.post<User>('/auth/sign-in', { email, password });
      switchUser(signedIn);
      return signedIn;
    },
    signOut: async () => {
      await api.post('/auth/sign-out');
      switchUser(null);
    },
    refresh: () => queryClient.invalidateQueries({ queryKey: ['me'] }),
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
