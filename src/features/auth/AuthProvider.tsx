import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import i18n, { normalizeLang } from '@/i18n';

interface Profile {
  display_name: string;
  language: string;
  timezone: string;
}
interface AuthState {
  session: Session | null;
  loading: boolean;
  profile: Profile | null;
  isAdmin: boolean;
  refreshProfile: () => void;
}
const Ctx = createContext<AuthState>({ session: null, loading: true, profile: null, isAdmin: false, refreshProfile: () => undefined });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();

  useEffect(() => {
    // Session restoration from storage, then live updates.
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      if (!s) qc.clear();
    });
    return () => data.subscription.unsubscribe();
  }, [qc]);

  const uid = session?.user.id;
  const profileQ = useQuery({
    queryKey: ['profile', uid],
    enabled: !!uid,
    staleTime: 60_000,
    queryFn: async () => {
      const [p, r] = await Promise.all([
        supabase.from('profiles').select('display_name, language, timezone').eq('user_id', uid!).maybeSingle(),
        supabase.from('user_roles').select('role').eq('user_id', uid!),
      ]);
      if (p.error) throw p.error;
      return { profile: p.data as Profile | null, isAdmin: (r.data ?? []).some((x) => x.role === 'admin') };
    },
  });

  // Apply the stored language preference after login.
  useEffect(() => {
    const lang = profileQ.data?.profile?.language;
    if (lang && normalizeLang(i18n.language) !== lang) void i18n.changeLanguage(lang);
  }, [profileQ.data?.profile?.language]);

  const value = useMemo<AuthState>(
    () => ({
      session,
      loading: loading || (!!uid && profileQ.isLoading),
      profile: profileQ.data?.profile ?? null,
      isAdmin: profileQ.data?.isAdmin ?? false,
      refreshProfile: () => void profileQ.refetch(),
    }),
    [session, loading, uid, profileQ],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
