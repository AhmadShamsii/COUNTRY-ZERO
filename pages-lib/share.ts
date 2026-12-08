/** Server-side helpers for shared links (Cloudflare Pages Functions). Public data only. */

// Public by design (the same values ship in the browser bundle). Pages env vars override them.
export const SUPABASE_URL = 'https://rpfjxndnedltqajxoweu.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_ereKyjpZN8ExFEASe34Orw_pcGg-pyL';

export interface Env {
  ASSETS: { fetch: (req: Request | string) => Promise<Response> };
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
}

export interface SharePublic {
  share_id: string | null;
  kind: string;
  mode: string;
  continent: string | null;
  slot: number | null;
  last_slot: number;
  puzzle_no: number | null;
  round_count: number;
  sharer: { name: string | null; status: string; score: number; starting_points: number; rounds_played: number; strip: number[] } | null;
}

const MODES: Record<string, string> = { world: 'World', asia: 'Asia', europe: 'Europe', africa: 'Africa', americas_oceania: 'Americas & Oceania' };

export const validId = (id: string) => /^[a-z0-9]{7}$/i.test(id) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

export async function fetchShare(env: Env, id: string): Promise<SharePublic | null> {
  if (!validId(id)) return null;
  const url = (env.VITE_SUPABASE_URL || SUPABASE_URL).replace(/\/$/, '');
  const key = env.VITE_SUPABASE_ANON_KEY || SUPABASE_KEY;
  try {
    const r = await fetch(`${url}/rest/v1/rpc/get_share_public`, {
      method: 'POST',
      headers: { apikey: key, 'content-type': 'application/json' },
      body: JSON.stringify({ p_id: id }),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as (SharePublic & { retired?: boolean }) | null;
    return j && !j.retired ? j : null; // a retired puzzle gets the generic preview
  } catch {
    return null;
  }
}

/** Published daily dates in [from, to] with their puzzle numbers, or null when the lookup fails (callers then list none). */
export async function fetchPublishedDates(env: Env, from: string, to: string): Promise<Map<string, number> | null> {
  const url = (env.VITE_SUPABASE_URL || SUPABASE_URL).replace(/\/$/, '');
  const key = env.VITE_SUPABASE_ANON_KEY || SUPABASE_KEY;
  try {
    const r = await fetch(`${url}/rest/v1/rpc/public_published_days`, {
      method: 'POST',
      headers: { apikey: key, 'content-type': 'application/json' },
      body: JSON.stringify({ p_from: from, p_to: to }),
    });
    if (!r.ok) return null;
    return new Map(Object.entries((await r.json()) as Record<string, number>));
  } catch {
    return null;
  }
}

export function modeName(s: SharePublic): string {
  return s.mode === 'continent' && s.continent ? (MODES[s.continent] ?? 'Continents') : 'World';
}

export function headLine(s: SharePublic): string {
  const mode = modeName(s);
  return s.kind === 'daily' && s.puzzle_no ? `#${s.puzzle_no} · ${mode}` : mode;
}

export function squareCodes(s: SharePublic): ('g' | 'y' | 'r' | 'n')[] {
  const strip = s.sharer?.strip ?? [];
  const lost = s.sharer?.status === 'lost';
  return Array.from({ length: Math.max(s.round_count, strip.length) }, (_, i) => {
    if (i >= strip.length) return 'n';
    if (lost && i === strip.length - 1) return 'r';
    const p = strip[i];
    return p === 0 ? 'g' : p <= 3 ? 'y' : 'r';
  });
}

export function emojiGrid(s: SharePublic): string {
  const m = { g: '🟩', y: '🟨', r: '🟥', n: '⬛' };
  return squareCodes(s)
    .map((c) => m[c])
    .join('');
}

/** "Can you beat 87/100 on Kliminate #42?" */
export function previewTitle(s: SharePublic): string {
  const where = s.kind === 'daily' && s.puzzle_no ? `Kliminate #${s.puzzle_no}` : `Kliminate ${modeName(s)}`;
  const sh = s.sharer;
  if (!sh) return `Can you survive all ${s.round_count} rounds of ${where}?`;
  if (sh.status === 'won') return `Can you beat ${sh.score}/${sh.starting_points} on ${where}?`;
  return `Can you get past round ${sh.rounds_played} of ${s.round_count} on ${where}?`;
}

export function previewDescription(s: SharePublic): string {
  const who = s.sharer?.name ? `${s.sharer.name}: ` : '';
  const grid = s.sharer ? `${who}${emojiGrid(s)}. ` : '';
  return `${grid}Play the same ${modeName(s)} puzzle free, no sign-up. Eliminate countries round by round and find the last one standing.`;
}

