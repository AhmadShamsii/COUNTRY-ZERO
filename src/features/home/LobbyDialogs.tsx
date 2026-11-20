import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import { FeedbackError, sendFeedback, type FeedbackCategory } from '@/services/feedback';
import { useAuth } from '@/features/auth/AuthProvider';
import { ArchiveCalendar } from '@/features/calendar/ArchivePage';
import { DayDetail } from '@/features/calendar/DayPage';
import { usePlayGate } from '@/features/challenges/shared';
import { Button, Dialog, PageSpinner } from '@/components/ui';
import { toAppError } from '@/lib/errors';
import { track } from '@/lib/analytics';
import { continentPointsFromRegistry, ScoringGuide } from '@/components/ScoringGuide';
import { CONTINENT_ORDER, PLAYABLE } from '@/features/countries/registry';

/** The archive as a centered modal. It keeps every calendar function: month navigation, statuses, day details, start, resume and results. */
export function ArchiveDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation();
  const { session, ensureSession } = useAuth();
  const [date, setDate] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open) {
      setDate(null);
      return;
    }
    if (!session) ensureSession().catch(() => setFailed(true));
  }, [open, session, ensureSession]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('archive.title')} wide="xl" testId="archive-dialog">
      <p className="-mt-2 mb-4 text-sm text-[var(--muted)]">{t('archive.subtitle')}</p>
      {failed ? (
        <p role="alert" className="text-sm">{t('guest.unavailable')}</p>
      ) : !session ? (
        <PageSpinner />
      ) : date ? (
        <DayDetail date={date} onBack={() => setDate(null)} />
      ) : (
        <ArchiveCalendar onPick={setDate} />
      )}
    </Dialog>
  );
}

const CONTINENT_ICON: Record<string, string> = { africa: '🌍', americas: '🌎', asia_oceania: '🌏', europe: '🏰' };

/** Pick one of the four continent groups. Unlimited play, no cooldown. */
export function ContinentDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation();
  const { session } = useAuth();
  const { startContinent, busy, error, clearError } = usePlayGate();
  const home = useQuery({ queryKey: ['home'], queryFn: api.home, enabled: open && !!session });
  const active = home.data?.active_continent_attempt ?? null;
  useEffect(() => {
    if (open) clearError();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const counts = Object.fromEntries(CONTINENT_ORDER.map((c) => [c, PLAYABLE.filter((x) => x.continent === c).length]));
  // Starting points: the server's values when loaded (authoritative), else the same formula over the registry.
  const points = home.data?.budgets?.continents ?? continentPointsFromRegistry();
  const pick = (c: string) => {
    track('continent_selected', { continent: c });
    void startContinent(c);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('continents.title')} wide testId="continent-dialog">
      <p className="-mt-2 mb-4 text-sm text-[var(--muted)]">{t('continents.body2')}</p>
      <ul className="grid gap-3 sm:grid-cols-2">
        {CONTINENT_ORDER.map((c) => {
          const resuming = active?.continent === c;
          return (
            <li key={c}>
              <button
                type="button"
                onClick={() => pick(c)}
                disabled={!!busy}
                className="flex w-full items-center gap-3 rounded-2xl border border-fg/10 bg-[var(--chip)] p-4 text-start transition hover:border-[var(--primary)]/60 hover:bg-fg/10 disabled:opacity-60"
                data-testid={`continent-${c}`}
              >
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[var(--primary)]/15 text-2xl" aria-hidden>
                  {CONTINENT_ICON[c]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-lg">{t(`modes.${c}`)}</span>
                  <span className="block text-xs text-[var(--muted)]">
                    {resuming ? t('continents.resume', { current: active!.current_round, total: active!.round_count }) : t('common.countries', { count: counts[c] })}
                  </span>
                </span>
                <span className="shrink-0 text-end" data-testid={`continent-points-${c}`}>
                  <span className="cz-num block text-2xl leading-none text-[var(--primary)]">{points[c]}</span>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">{t('scoring.pointsShort')}</span>
                </span>
                {busy === c && <span className="cz-spinner" aria-hidden />}
              </button>
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="mt-3 text-sm text-[var(--danger)]">
          {error}
        </p>
      )}
      <p className="mt-4 text-xs text-[var(--muted)]">{t('continents.note')}</p>
      <details className="mt-3 rounded-2xl bg-[var(--chip)] p-3 text-sm" data-testid="continent-scoring">
        <summary className="cursor-pointer font-semibold">{t('scoring.title')}</summary>
        <div className="mt-3">
          <ScoringGuide compact />
        </div>
      </details>
    </Dialog>
  );
}

export function AboutDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('about.title')} wide testId="about-dialog">
      <div className="space-y-3 text-sm leading-relaxed text-[var(--muted)]">
        <p>{t('about.p1')}</p>
        <p>{t('about.p2')}</p>
        <p>{t('about.p3')}</p>
      </div>
    </Dialog>
  );
}

/**
 * Feedback and contact. The message is stored on the server first, then emailed to the admin inbox
 * (see src/services/feedback.ts). Success is shown only once the server has stored it.
 */
const CATEGORIES: FeedbackCategory[] = ['bug', 'idea', 'question', 'content', 'account', 'other'];
export function FeedbackDialog({ open, onOpenChange, kind }: { open: boolean; onOpenChange: (o: boolean) => void; kind: 'feedback' | 'contact' }) {
  const { t, i18n } = useTranslation();
  const { ensureSession } = useAuth();
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [category, setCategory] = useState<FeedbackCategory>(kind === 'contact' ? 'question' : 'idea');
  const [honeypot, setHoneypot] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | 'stored'>('idle');
  const [error, setError] = useState<string | null>(null);
  const openedAt = useRef(0);
  const requestId = useRef('');
  useEffect(() => {
    if (open) {
      setState('idle');
      setError(null);
      openedAt.current = Date.now();
      requestId.current = crypto.randomUUID();
    }
  }, [open]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const msg = message.trim();
    const mail = email.trim();
    if (msg.length < 5) return setError(t('feedback.tooShort'));
    if (msg.length > 2000) return setError(t('feedback.tooLong'));
    if (mail && !/^[^\s@<>",;:()[\]\\]+@[^\s@<>",;:()[\]\\]+\.[A-Za-z]{2,}$/.test(mail)) return setError(t('feedback.emailInvalid'));
    setState('busy');
    try {
      await ensureSession();
      const r = await sendFeedback({
        kind,
        category,
        message: msg,
        email: mail || null,
        context: { page: window.location.pathname.slice(0, 80), language: i18n.language },
        requestId: requestId.current,
        honeypot,
        elapsedMs: Date.now() - openedAt.current,
      });
      setState(r.delivered ? 'sent' : 'stored');
      setMessage('');
      setEmail('');
      requestId.current = crypto.randomUUID();
    } catch (err) {
      setState('idle');
      const code = err instanceof FeedbackError ? err.message : toAppError(err).code;
      const key = { feedback_too_short: 'feedback.tooShort', feedback_too_long: 'feedback.tooLong', email_invalid: 'feedback.emailInvalid', rate_limited: 'errors.rate_limited' }[code];
      setError(key ? t(key) : t('feedback.failed'));
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={kind === 'contact' ? t('feedback.contactTitle') : t('feedback.title')} testId="feedback-dialog">
      {state === 'sent' || state === 'stored' ? (
        <div role="status" className="space-y-4" data-testid="feedback-result" data-state={state}>
          <p>{state === 'sent' ? t('feedback.thanks') : t('feedback.thanksPending')}</p>
          <Button onClick={() => onOpenChange(false)}>{t('common.close')}</Button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3" noValidate>
          <label className="block text-sm font-semibold" htmlFor="fb-cat">
            {t('feedback.category')}
          </label>
          <select
            id="fb-cat"
            value={category}
            onChange={(e) => setCategory(e.target.value as FeedbackCategory)}
            className="w-full rounded-lg border border-fg/15 bg-[var(--input)] px-3 py-2 text-sm focus:border-[var(--primary)] focus:outline-none"
            data-testid="feedback-category"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`feedback.categories.${c}`)}
              </option>
            ))}
          </select>
          <label className="block text-sm font-semibold" htmlFor="fb-msg">
            {kind === 'contact' ? t('feedback.contactMessage') : t('feedback.message')}
          </label>
          <textarea
            id="fb-msg"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={2000}
            rows={5}
            className="w-full rounded-lg border border-fg/15 bg-[var(--input)] p-3 text-sm focus:border-[var(--primary)] focus:outline-none"
            data-testid="feedback-message"
          />
          <p className="-mt-2 text-end text-[11px] text-[var(--muted)]" aria-live="polite">
            {message.length}/2000
          </p>
          <label className="block text-sm font-semibold" htmlFor="fb-contact">
            {t('feedback.email')}
          </label>
          <input
            id="fb-contact"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            maxLength={254}
            className="w-full rounded-lg border border-fg/15 bg-[var(--input)] px-3 py-2 text-sm focus:border-[var(--primary)] focus:outline-none"
            data-testid="feedback-email"
          />
          <p className="text-xs text-[var(--muted)]">{t('feedback.emailHint')}</p>
          {/* Honeypot: hidden from people and screen readers; bots that fill every field are ignored. */}
          <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
            <label htmlFor="fb-website">Website</label>
            <input id="fb-website" tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} />
          </div>
          {error && (
            <p role="alert" className="text-sm text-[var(--danger)]">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={state === 'busy'} data-testid="feedback-submit">
              {state === 'busy' && <span className="cz-spinner" aria-hidden />}
              {t('feedback.send')}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

export function LeaderboardLink({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <Link to="/leaderboard" className={className}>
      {t('nav.leaderboard')}
    </Link>
  );
}
