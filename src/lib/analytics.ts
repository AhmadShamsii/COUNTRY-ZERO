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
  | 'returned_next_day'
  | 'page_ping'
  | 'atlas_opened'
  | 'atlas_ping';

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
  if (src && !safeGet('cz.src')) {
    safeSet('cz.src', src);
    const clean = (k: string) => (p.get(k) ?? '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64);
    if (clean('utm_medium')) safeSet('cz.utm_medium', clean('utm_medium'));
    if (clean('utm_campaign')) safeSet('cz.utm_campaign', clean('utm_campaign'));
  }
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

const timeZone = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
})();
/** Test runners and bots that announce themselves; the admin stats leave these out. */
export const isAutomatedBrowser = () => typeof navigator !== 'undefined' && navigator.webdriver === true;

export function track(event: ClientEvent, props: Record<string, string | number | boolean> = {}) {
  // Every event carries where the visitor came from (?ref / ?utm_source, else the referring site),
  // plus the time zone and an automated-browser flag so the admin stats can leave bots out.
  const src = trafficSource();
  const all: Record<string, string | number | boolean> = src && props.src === undefined ? { ...props, src } : { ...props };
  if (timeZone) all.tz = timeZone;
  if (isAutomatedBrowser()) all.bot = true;
  if (event === 'landing_viewed') {
    const medium = safeGet('cz.utm_medium');
    const campaign = safeGet('cz.utm_campaign');
    if (medium) all.utm_medium = medium;
    if (campaign) all.utm_campaign = campaign;
  }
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

/**
 * Time on site: while the tab is visible, sends a page_ping after 15 s and then every 30 s with the visible
 * seconds since the last ping. The admin stats add these up per visit (sid). Stops after 3 hours.
 */
export function startPagePings() {
  if (typeof document === 'undefined') return;
  const sid = crypto.randomUUID().slice(0, 12);
  let visibleMs = 0;
  let since = document.visibilityState === 'visible' ? Date.now() : 0;
  let sent = 0;
  const flush = () => {
    if (since) {
      visibleMs += Date.now() - since;
      since = document.visibilityState === 'visible' ? Date.now() : 0;
    }
    const sec = Math.round(visibleMs / 1000);
    if (sec < 5) return;
    visibleMs = 0;
    sent += 1;
    track('page_ping', { sid, sec: Math.min(sec, 60) });
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') since = Date.now();
    else flush();
  });
  const tick = () => {
    if (sent >= 360) return;
    if (document.visibilityState === 'visible') flush();
    window.setTimeout(tick, 30_000);
  };
  window.setTimeout(tick, 15_000);
}

/**
 * Time in "Learn about countries" (the atlas): one atlas_opened per visit, then atlas_ping with the visible
 * seconds every 30 s and when the tab hides or the page closes. Returns a stop function for unmount.
 */
export function startAtlasTracking(): () => void {
  if (typeof document === 'undefined') return () => undefined;
  const sid = crypto.randomUUID().slice(0, 12);
  track('atlas_opened', { sid });
  let visibleMs = 0;
  let since = document.visibilityState === 'visible' ? Date.now() : 0;
  let sent = 0;
  const flush = () => {
    if (since) {
      visibleMs += Date.now() - since;
      since = document.visibilityState === 'visible' ? Date.now() : 0;
    }
    const sec = Math.round(visibleMs / 1000);
    if (sec < 2 || sent >= 360) return;
    visibleMs = 0;
    sent += 1;
    track('atlas_ping', { sid, sec: Math.min(sec, 60) });
  };
  const onVis = () => {
    if (document.visibilityState === 'visible') since = Date.now();
    else flush();
  };
  document.addEventListener('visibilitychange', onVis);
  const timer = window.setInterval(() => {
    if (document.visibilityState === 'visible') flush();
  }, 30_000);
  return () => {
    document.removeEventListener('visibilitychange', onVis);
    window.clearInterval(timer);
    flush();
  };
}
