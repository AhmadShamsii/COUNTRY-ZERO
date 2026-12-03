import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FeedbackError, sendFeedback, type FeedbackCategory } from '@/services/feedback';
import { useAuth } from '@/features/auth/AuthProvider';
import { ArchiveCalendar } from '@/features/calendar/ArchivePage';
import { DayDetail } from '@/features/calendar/DayPage';
import { Button, Dialog, PageSpinner } from '@/components/ui';
import { toAppError } from '@/lib/errors';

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
