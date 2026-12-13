/**
 * Stands in for '@/lib/supabase' in the Reddit build. Reddit posts can only talk to the app's own server, so the
 * shared game screen's RPC calls (supabase.rpc(fn, args)) go to /api/rpc/<fn> on the Devvit server instead.
 */
import { call } from '../anon';

type RpcResult = { data: unknown; error: { message: string } | null };

async function rpc(fn: string, args: Record<string, unknown> = {}): Promise<RpcResult> {
  try {
    const r = await call<{ data: unknown }>(`/api/rpc/${encodeURIComponent(fn)}`, { body: args });
    return { data: r.data, error: null };
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
  }
}

const noSession = async () => ({ data: { session: null }, error: null });
const query = {
  select: () => query,
  insert: async () => ({ data: null, error: null }),
  eq: () => query,
  maybeSingle: async () => ({ data: null, error: null }),
};

export const supabase = {
  rpc,
  from: () => query,
  auth: {
    getSession: noSession,
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
    signInAnonymously: async () => ({ data: { session: null }, error: { message: 'not_authenticated' } }),
    signOut: async () => ({ error: null }),
  },
};
