import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { api } from '@/services/api';
import i18n, { normalizeLang } from '@/i18n';
import { isPortal } from '@/lib/portal';
import { trafficSource } from '@/lib/analytics';

interface Profile {
  display_name: string;
  language: string;
  timezone: string;
  country: string | null;
  avatar?: string | null;
}
interface AuthState {
  session: Session | null;
  loading: boolean;
  profile: Profile | null;
  isAdmin: boolean;
  /** Playing without an account (Supabase anonymous session). */
  isGuest: boolean;
  refreshProfile: () => void;
  /** Returns a session, creating a guest session on first use. */
  ensureSession: () => Promise<Session>;
  /**
   * Call right before signing in or signing up from a guest session. Stores a one-time,
   * short-lived claim token so the guest's progress moves to the account afterwards
   * (also across the Google OAuth redirect).
   */
  prepareUpgrade: () => Promise<void>;
  /** Set once a guest's progress has been moved to the signed-in account. */
  claimedCount: number | null;
}

const CLAIM_KEY = 'cz.claim';
const noop = () => undefined;
const Ctx = createContext<AuthState>({
  session: null,
  loading: true,
  profile: null,
  isAdmin: false,
  isGuest: false,
  refreshProfile: noop,
  ensureSession: () => Promise.reject(new Error('not_authenticated')),
  prepareUpgrade: () => Promise.resolve(),
  claimedCount: null,
});

function readClaim(): { token: string; exp: number } | null {
  try {
    const v = JSON.parse(localStorage.getItem(CLAIM_KEY) ?? 'null') as { token: string; exp: number } | null;
    if (!v || typeof v.token !== 'string' || v.exp < Date.now()) return null;
    return v;
  } catch {
    return null;
  }
}
function clearClaim() {
  try {
    localStorage.removeItem(CLAIM_KEY);
  } catch {
    /* ignore */
  }
}

export const isAnonymous = (s: Session | null) => !!s?.user && (s.user as { is_anonymous?: boolean }).is_anonymous === true;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [claimedCount, setClaimed] = useState<number | null>(null);
  const qc = useQueryClient();
  const pendingGuest = useRef<Promise<Session> | null>(null);
  const lastUid = useRef<string | null>(null);

  // Moves a guest's progress to the account that just signed in, once.
  const runClaim = useCallback(
    async (s: Session) => {
      if (isAnonymous(s)) return;
      const claim = readClaim();
      if (!claim) return;
      clearClaim();
      try {
        const r = await api.claimGuestProgress(claim.token);
        setClaimed(r.moved);
        await qc.invalidateQueries();
      } catch {
        /* expired or already used: nothing to move */
      }
    },
    [qc],
  );

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      lastUid.current = data.session?.user.id ?? null;
      setLoading(false);
      if (data.session) void runClaim(data.session);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, s) => {
      const uid = s?.user.id ?? null;
      // A different player (sign-out, or guest -> account) must never see cached data of the previous one.
      if (uid !== lastUid.current) qc.clear();
      lastUid.current = uid;
      setSession(s);
      if (s) void runClaim(s);
    });
    return () => data.subscription.unsubscribe();
  }, [qc, runClaim]);

  const ensureSession = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session) return data.session;
    pendingGuest.current ??= supabase.auth
      .signInAnonymously({
        options: { data: { language: normalizeLang(i18n.language), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', ...(trafficSource() ? { acquisition_source: trafficSource() } : {}), ...(navigator.webdriver ? { automated: true } : {}) } },
      })
      .then(({ data: d, error }) => {
        if (error || !d.session) throw error ?? new Error('not_authenticated');
        return d.session;
      })
      .finally(() => {
        pendingGuest.current = null;
      });
    return pendingGuest.current;
  }, []);

  const prepareUpgrade = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    if (!isAnonymous(data.session)) return;
    try {
      const token = await api.createGuestClaim();
      localStorage.setItem(CLAIM_KEY, JSON.stringify({ token, exp: Date.now() + 2 * 3600_000 - 60_000 }));
    } catch {
      /* the sign-in still works; progress just stays with the guest */
    }
  }, []);

  const uid = session?.user.id;
  const guest = isAnonymous(session);
  const profileQ = useQuery({
    queryKey: ['profile', uid],
    enabled: !!uid,
    staleTime: 60_000,
    queryFn: async () => {
      const [p, r] = await Promise.all([
        supabase.from('profiles').select('display_name, language, timezone, country, avatar').eq('user_id', uid!).maybeSingle(),
        supabase.from('user_roles').select('role').eq('user_id', uid!),
      ]);
      if (p.error) throw p.error;
      return { profile: p.data as Profile | null, isAdmin: (r.data ?? []).some((x) => x.role === 'admin') };
    },
  });

  // Pre-fill the profile country once (guests and accounts) from the country Cloudflare sees for this visit.
  // Only an empty field is filled; failures (local dev, blocked request) just leave it empty.
  const detected = useRef<string | null>(null);
  const hasProfile = !!profileQ.data?.profile;
  const country = profileQ.data?.profile?.country ?? null;
  useEffect(() => {
    // Portal zips have no /api/geo (a kliminate.com Pages Function), so they skip country detection.
    if (isPortal || !uid || !hasProfile || country || detected.current === uid) return;
    detected.current = uid;
    fetch('/api/geo')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { country?: string | null } | null) => (j?.country ? api.setCountry(j.country, true) : null))
      .then((c) => c && void profileQ.refetch())
      .catch(() => undefined);
  }, [uid, hasProfile, country, profileQ]);

  // Apply the stored language preference after login (guests keep the browser choice).
  useEffect(() => {
    const lang = profileQ.data?.profile?.language;
    if (!guest && lang && normalizeLang(i18n.language) !== lang) void i18n.changeLanguage(lang);
  }, [profileQ.data?.profile?.language, guest]);

  const value = useMemo<AuthState>(
    () => ({
      session,
      loading: loading || (!!uid && profileQ.isLoading),
      profile: profileQ.data?.profile ?? null,
      isAdmin: !guest && (profileQ.data?.isAdmin ?? false),
      isGuest: guest,
      refreshProfile: () => void profileQ.refetch(),
      ensureSession,
      prepareUpgrade,
      claimedCount,
    }),
    [session, loading, uid, profileQ, guest, ensureSession, prepareUpgrade, claimedCount],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);

/** Starts Google sign-in. Requires the Google provider to be enabled in Supabase Auth. */
export async function signInWithGoogle(next: string, prepareUpgrade: () => Promise<void>) {
  await prepareUpgrade();
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${window.location.origin}${next.startsWith('/') ? next : '/'}` },
  });
  if (error) throw error;
}
