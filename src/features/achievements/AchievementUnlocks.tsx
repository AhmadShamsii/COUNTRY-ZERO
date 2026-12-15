import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Achievement } from '@/services/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { supabase } from '@/lib/supabase';
import { sfx } from '@/lib/audio';
import { Button } from '@/components/ui';
import { BadgeArt } from './BadgeArt';
import { RARITY, unseenUnlocks } from './catalog';

/** E2E builds only: older end-to-end specs set cz.e2e.noBadgePopup so the popup does not cover what they click. */
function e2eMuted() {
  if (import.meta.env.VITE_E2E_HOOKS !== '1') return false;
  try {
    return localStorage.getItem('cz.e2e.noBadgePopup') === '1';
  } catch {
    return false;
  }
}

export const ACHIEVEMENTS_KEY = ['achievements'] as const;

/** Shared query for the player's badges (popup queue and profile). */
export function useAchievements(enabled = true) {
  const { session } = useAuth();
  return useQuery({ queryKey: ACHIEVEMENTS_KEY, queryFn: api.achievements, enabled: enabled && !!session, staleTime: 60_000 });
}

/**
 * Shows newly unlocked badges one at a time, never during a game. Unlocks are decided by the server when a
 * game finishes; this only displays them. Each popup can be dismissed, and "Skip all" clears the queue.
 */
export function AchievementUnlocks() {
  const loc = useLocation();
  const inGame = e2eMuted() || loc.pathname.startsWith('/play/') || loc.pathname === '/tutorial' || loc.pathname.startsWith('/admin');
  const q = useAchievements();
  const qc = useQueryClient();
  // A Supporter Pack bought while signed out is matched by email once the player signs in.
  const { session, isGuest } = useAuth();
  const uid = !isGuest ? session?.user.id : undefined;
  useEffect(() => {
    if (!uid) return;
    void supabase.rpc('claim_supporter_orders').then(({ data }) => {
      if (typeof data === 'number' && data > 0) void qc.invalidateQueries({ queryKey: ACHIEVEMENTS_KEY });
    });
  }, [uid, qc]);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const queue = useMemo(() => unseenUnlocks(q.data?.items ?? []).filter((i) => !dismissed.has(i.id)), [q.data, dismissed]);
  const current = inGame ? null : (queue[0] ?? null);

  const close = (ids: string[]) => {
    setDismissed((d) => new Set([...d, ...ids]));
    void api.markAchievementsSeen(ids).then(
      () => qc.setQueryData(ACHIEVEMENTS_KEY, (old: typeof q.data) => old && { ...old, items: old.items.map((i) => (ids.includes(i.id) ? { ...i, seen: true } : i)) }),
      () => undefined, // shown again next visit if this fails; never blocks the player
    );
  };
  if (!current) return null;
  return <UnlockPopup key={current.id} a={current} remaining={queue.length - 1} onNext={() => close([current.id])} onSkipAll={() => close(queue.map((i) => i.id))} />;
}

function UnlockPopup({ a, remaining, onNext, onSkipAll }: { a: Achievement; remaining: number; onNext: () => void; onSkipAll: () => void }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const btn = useRef<HTMLButtonElement>(null);
  const [skipped, setSkipped] = useState(false);
  const r = RARITY[a.rarity];
  useEffect(() => {
    sfx(r.sfx);
    btn.current?.focus();
  }, [r.sfx]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onNext]);
  const particles = Array.from({ length: r.particles }, (_, i) => i);
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-[var(--overlay)] p-4 cz-ach-backdrop" onClick={() => (skipped ? onNext() : setSkipped(true))} data-testid="achievement-popup">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ach-title"
        aria-describedby="ach-desc"
        className={`cz-ach-card relative w-full max-w-sm overflow-hidden rounded-3xl bg-[var(--panel-solid)] px-6 pb-6 pt-8 text-center shadow-2xl ring-1 ring-fg/15 ${skipped ? 'cz-ach-skip' : ''}`}
        style={{ ['--ach-glow' as string]: r.glow }}
        onClick={(e) => {
          e.stopPropagation();
          setSkipped(true);
        }}
      >
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--muted)]">{t('achievements.unlocked')}</p>
        <div className="relative mx-auto my-5 grid h-36 w-36 place-items-center">
          <span aria-hidden className="cz-ach-rays absolute inset-0 rounded-full" />
          <span aria-hidden className="cz-ach-glow absolute inset-4 rounded-full" />
          {particles.map((i) => (
            <span
              key={i}
              aria-hidden
              className="cz-ach-particle absolute start-1/2 top-1/2 h-1.5 w-1.5 rounded-full"
              style={{ ['--a' as string]: `${(360 / r.particles) * i}deg`, ['--d' as string]: `${60 + (i % 3) * 14}px`, background: i % 2 ? r.from : '#fff', animationDelay: `${0.25 + (i % 5) * 0.04}s` }}
            />
          ))}
          <BadgeArt id={a.id} rarity={a.rarity} size={112} className="cz-ach-badge relative drop-shadow-xl" />
        </div>
        <p className="mb-1">
          <span className="rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-white" style={{ background: r.to }} data-testid="achievement-rarity">
            {t(`achievements.rarity.${a.rarity}`)}
          </span>
        </p>
        <h2 id="ach-title" className="font-display text-2xl" data-testid="achievement-name">
          {t(`achievements.items.${a.id}.name`, { defaultValue: a.id })}
        </h2>
        <p id="ach-desc" className="mt-1 text-sm text-[var(--muted)]">
          {t(`achievements.items.${a.id}.desc`, { defaultValue: '' })}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button ref={btn} onClick={onNext} data-testid="achievement-next">
            {remaining > 0 ? t('achievements.next', { count: remaining }) : t('achievements.continue')}
          </Button>
          {remaining > 0 && (
            <Button variant="ghost" onClick={onSkipAll} data-testid="achievement-skip-all">
              {t('achievements.skipAll')}
            </Button>
          )}
          <Button
            variant="ghost"
            onClick={() => {
              onNext();
              nav('/profile#badges');
            }}
          >
            {t('achievements.viewAll')}
          </Button>
        </div>
      </div>
    </div>
  );
}
