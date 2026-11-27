import { supabase } from './supabase';

type ClientEvent =
  | 'landing_viewed'
  | 'registration_completed'
  | 'archive_opened'
  | 'result_shared'
  | 'language_changed'
  | 'how_to_play_opened'
  | 'signin_prompt_shown'
  | 'signin_prompt_later'
  | 'continent_selected'
  | 'sound_toggled'
  | 'theme_changed'
  | 'audio_changed'
  | 'game_started'
  | 'round_completed'
  | 'game_finished'
  | 'share_link_opened'
  | 'guest_started_from_link'
  | 'returned_next_day';

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function safeSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

/** Random, non-identifying id used only to rate-limit anonymous events. */
export function anonId(): string {
  let id = safeGet('cz.anon');
  if (!id) {
    id = crypto.randomUUID();
    safeSet('cz.anon', id);
  }
  return id;
}

/** Captures ?utm_source= / ?ref= once so registration can record the acquisition source. */
export function captureAcquisitionSource(search: string) {
  const p = new URLSearchParams(search);
  const src = (p.get('utm_source') ?? p.get('ref') ?? '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64);
  if (src && !safeGet('cz.src')) safeSet('cz.src', src);
  // First outside site that sent this visitor (host only), for the admin traffic-sources chart.
  try {
    const ref = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : '';
    if (ref && ref !== window.location.hostname.replace(/^www\./, '') && !safeGet('cz.ref')) safeSet('cz.ref', ref.slice(0, 64));
  } catch {
    /* bad referrer */
  }
}
/** Where this visitor came from: ?utm_source / ?ref first, else the referring site. */
export const trafficSource = () => safeGet('cz.src') ?? safeGet('cz.ref') ?? '';
export const acquisitionSource = () => safeGet('cz.src');

export function track(event: ClientEvent, props: Record<string, string | number | boolean> = {}) {
  // Every event carries where the visitor came from (?ref / ?utm_source, else the referring site).
  const src = trafficSource();
  const all = src && props.src === undefined ? { ...props, src } : props;
  // Fire-and-forget: analytics must never break gameplay.
  void supabase.rpc('track_event', { p_event: event, p_props: all, p_anon_id: anonId() }).then(
    () => undefined,
    () => undefined,
  );
}

/** Once per day on app load: fires returned_next_day when the previous visit was exactly the day before. */
export function trackReturn(now = new Date()) {
  const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = day(now);
  const last = safeGet('cz.lastSeen');
  if (last === today) return;
  safeSet('cz.lastSeen', today);
  const yesterday = day(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  if (last === yesterday) track('returned_next_day');
}

/** Each finished game is reported once per device, however often its result screen opens. */
export function trackOnce(key: string, event: ClientEvent, props: Record<string, string | number | boolean> = {}) {
  const k = 'cz.sent';
  const seen = (safeGet(k) ?? '').split(',').filter(Boolean);
  if (seen.includes(key)) return;
  safeSet(k, [...seen, key].slice(-50).join(','));
  track(event, props);
}
