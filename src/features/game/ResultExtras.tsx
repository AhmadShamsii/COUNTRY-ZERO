import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { api, type AttemptView } from '@/services/api';
import { Button } from '@/components/ui';
import { Link } from 'react-router-dom';
import { countryName, PLAYABLE } from '@/features/countries/registry';
import { Flag } from '@/components/Flag';
import { atlasPath } from '@/features/atlas/atlasData';
import { placeLabel } from '@/features/daily/label';
import { useTomorrow } from '@/features/reminders/RemindButton';
import { track } from '@/lib/analytics';
import { NextPuzzle } from './NextPuzzle';
import { shareOrigin } from './shareCard';

/** Playable countries in a region (World = all of them), for "Can you clear all 54?". */
export function regionCount(mode: string, continent: string | null): number {
  return mode === 'world' ? PLAYABLE.length : PLAYABLE.filter((c) => c.continent === continent).length;
}

/**
 * "Tomorrow: Africa 🌍 Can you clear all 54 countries?" with the countdown to the next puzzle
 * (Ahmad 2026-12-16: a reason to come back tomorrow on every results screen).
 */
export function TomorrowTeaser() {
  const { t } = useTranslation();
  const tomorrow = useTomorrow().data;
  if (!tomorrow) return <NextPuzzle className="text-sm font-semibold text-[var(--muted)]" />;
  const due = tomorrow.due;
  const place = placeLabel(t, due);
  return (
    <div className="rounded-2xl bg-[var(--chip)] px-3 py-2.5 text-center ring-1 ring-fg/10" data-testid="tomorrow-teaser">
      <p className="font-game text-base font-extrabold">
        {t('teaser.tomorrow', { place })}{' '}
        <span className="text-[var(--primary)]">
          {due.mystery ? t('teaser.mystery') : t('teaser.clear', { count: regionCount(due.mode, due.continent) })}
        </span>
      </p>
      <NextPuzzle className="mt-0.5 text-sm font-semibold text-[var(--muted)]" />
    </div>
  );
}

/** Countries the player eliminated, and how many the puzzle started with (null when unknown). */
export function eliminatedOf(a: AttemptView): { done: number; total: number } | null {
  const done = a.history.reduce((n, h) => n + (h.eliminated ?? h.correct).length, 0);
  return done > 0 && a.initial_count > 0 ? { done: Math.min(done, a.initial_count), total: a.initial_count } : null;
}

/** The round fewest other players aced (lost no point in), among the rounds this player reached. */
export function toughestRound(a: AttemptView, pct: Record<string, number> | null | undefined): { round: number; pct: number } | null {
  if (!pct) return null;
  let best: { round: number; pct: number } | null = null;
  for (const h of a.history) {
    const p = pct[String(h.round_no)];
    if (p != null && (!best || p < best.pct)) best = { round: h.round_no, pct: p };
  }
  return best && best.pct <= 50 ? best : null;
}

/**
 * After a loss: progress instead of a dead end. "You eliminated 31 of 47 countries" and
 * "Round 3 was today's toughest: only 22% aced it" (Ahmad 2026-12-16: motivate players who lose).
 */
export function LossProgress({ a, roundPct }: { a: AttemptView; roundPct: Record<string, number> | null | undefined }) {
  const { t } = useTranslation();
  if (a.status !== 'lost') return null;
  const e = eliminatedOf(a);
  const hard = a.kind === 'daily' ? toughestRound(a, roundPct) : null;
  if (!e && !hard) return null;
  return (
    <div className="relative mt-2 space-y-0.5 text-sm" data-testid="loss-progress">
      {e && <p className="font-bold">{t('lossHelp.progress', { done: e.done, total: e.total })}</p>}
      {hard && <p className="text-[var(--muted)]">{t('lossHelp.toughest', { round: hard.round, pct: hard.pct })}</p>}
      <p className="text-[var(--muted)]">{t('lossHelp.keepGoing')}</p>
    </div>
  );
}

/** Monday of the week (ISO date) that contains the given date. */
function mondayOf(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** 🟩 won, 🟥 lost, ⬛ not played, for each day Mon..Sun of the week. */
export function weekStrip(monday: string, results: Record<string, 'won' | 'lost'>): string {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${monday}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    const r = results[d.toISOString().slice(0, 10)];
    return r === 'won' ? '🟩' : r === 'lost' ? '🟥' : '⬛';
  }).join('');
}

/**
 * Sunday's weekly recap on the results screen: "My week: 🟩🟩🟥⬛🟩🟩🟩 6/7 🔥12" with a share button.
 * Only after the Sunday daily puzzle is finished.
 */
export function WeeklyRecap({ a, streak }: { a: AttemptView; streak: number }) {
  const { t } = useTranslation();
  const sunday = a.kind === 'daily' && !a.is_recovery && !!a.schedule_date && new Date(`${a.schedule_date}T12:00:00Z`).getUTCDay() === 0;
  const hist = useQuery({ queryKey: ['history', 'week', a.schedule_date], queryFn: () => api.myHistory(0, 30), enabled: sunday, staleTime: 60_000 });
  const [copied, setCopied] = useState(false);
  if (!sunday || !hist.data || !a.schedule_date) return null;
  const monday = mondayOf(a.schedule_date);
  const results: Record<string, 'won' | 'lost'> = {};
  for (const h of hist.data.items) {
    if (h.kind !== 'daily' || h.practice || !h.schedule_date || h.schedule_date < monday || h.schedule_date > a.schedule_date) continue;
    if (h.status === 'won') results[h.schedule_date] = 'won';
    else if (h.status === 'lost' && results[h.schedule_date] !== 'won') results[h.schedule_date] = 'lost';
  }
  const days = Object.keys(results).length;
  const strip = weekStrip(monday, results);
  const text = `${t('recap.share', { days })}\n${strip}${streak > 0 ? ` 🔥${streak}` : ''}\n${shareOrigin()}/?ref=recap`;
  const share = async () => {
    track('result_shared', { method: 'recap', status: a.status, kind: 'recap' });
    try {
      if (typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ text });
        return;
      }
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      /* nothing to do */
    }
  };
  return (
    <div className="relative mt-3 rounded-2xl bg-[var(--chip)] px-3 py-2.5 ring-1 ring-[var(--gold)]/40" data-testid="weekly-recap">
      <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">{t('recap.title')}</p>
      <p className="mt-0.5 text-xl tracking-wider">{strip}</p>
      <p className="text-sm font-bold">
        {t('recap.days', { days })}
        {streak > 0 ? ` · 🔥 ${t('home.streak', { count: streak })}` : ''}
      </p>
      <Button size="sm" variant="outline" className="mt-2" onClick={() => void share()} data-testid="share-recap">
        {copied ? t('results.copied') : t('recap.button')}
      </Button>
    </div>
  );
}

/** Countries the player got wrong (missed or wrongly picked), most recent round first, without repeats. */
export function mistakesOf(a: Pick<AttemptView, 'history'>, max = 6): string[] {
  const out: string[] = [];
  for (const r of [...a.history].reverse()) for (const id of [...r.missed, ...r.incorrect]) if (!out.includes(id)) out.push(id);
  return out.slice(0, max);
}

/**
 * Atlas links on the end screen: "Learn about Peru" for the hidden country, and after a loss
 * "Learn the countries you missed" (Ahmad 2026-12-16: motivate players who lost).
 */
export function LearnLinks({ a, hidden }: { a: AttemptView; hidden: string | null | undefined }) {
  const { t, i18n } = useTranslation();
  const missed = a.status === 'lost' ? mistakesOf(a) : [];
  if (!hidden && !missed.length) return null;
  return (
    <div className="relative mt-3 rounded-2xl bg-[var(--chip)] px-3 py-2 text-start" data-testid="learn-links">
      <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">🗺️ {t('atlas.learnTitle')}</p>
      <div className="mt-1 flex flex-wrap gap-1">
        {hidden && (
          <Link to={atlasPath(hidden)} className="rounded-full bg-[var(--primary)] px-2.5 py-1 text-xs font-bold text-[var(--primary-ink)]" data-testid="learn-hidden">
            {t('atlas.learnAbout', { name: countryName(hidden, i18n.language) })}
          </Link>
        )}
        {missed.map((id) => (
          <Link key={id} to={atlasPath(id)} className="flex items-center gap-1 rounded-full bg-[var(--bg)] px-2 py-1 text-xs font-semibold hover:bg-fg/10">
            <Flag id={id} size={14} /> {countryName(id, i18n.language)}
          </Link>
        ))}
      </div>
      {missed.length > 0 && <p className="mt-1 text-[11px] text-[var(--muted)]">{t('atlas.learnMissed')}</p>}
    </div>
  );
}
