import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { api, type AttemptView, type HistoryRound } from '@/services/api';
import { bandFloors, performanceBand } from '@/lib/engine/scoring';
import { BY_ID, countryName } from '@/features/countries/registry';
import { Badge, Button, buttonClass, Card, ErrorBox, PageSpinner } from '@/components/ui';
import { Flag } from '@/components/Flag';
import { formatDate, formatDuration, formatTime, localized } from '@/utils/format';
import { track } from '@/lib/analytics';
import { modeLabel } from '@/features/challenges/shared';
import { endReasonKey, gameStats, usePlayAnother } from './outcome';
import { renderCard, roundStrip } from './shareCard';
import { FriendCompare, RematchShareButton } from './FriendCompare';
import { DiscordInvite } from '@/components/DiscordInvite';
import { NextPuzzle } from './NextPuzzle';
import { CountryGroup, RoundFacts } from './ReviewPanel';
import { ReportDialog } from './ReportDialog';

const BANDS = ['cartographer', 'navigator', 'explorer', 'voyager', 'wanderer', 'stranded'] as const;

export default function ResultsPage() {
  const { attemptId = '' } = useParams();
  const [params] = useSearchParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const q = useQuery({ queryKey: ['attempt', attemptId], queryFn: () => api.attempt(attemptId) });
  const home = useQuery({ queryKey: ['home'], queryFn: api.home });
  const another = usePlayAnother(q.data ?? null);
  // Same query as the Share button, so it is fetched once; it also carries the per-round stats.
  const share = useQuery({ queryKey: ['share', attemptId], queryFn: () => api.shareAttempt(attemptId), enabled: !!q.data && q.data.status !== 'in_progress', staleTime: 60_000, retry: 1 });
  const roundPct = share.data?.round_pct;
  const [details, setDetails] = useState(params.get('details') === '1');
  const detailsRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (details && params.get('details') === '1') detailsRef.current?.scrollIntoView({ block: 'start' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data]);

  if (q.isLoading) return <PageSpinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const a = q.data;
  if (a.status === 'in_progress')
    return (
      <Card>
        <Link to={`/play/${a.id}`} className={buttonClass('primary', 'md')}>
          {t('home.resume')}
        </Link>
      </Card>
    );
  const won = a.status === 'won';
  const daily = a.kind === 'daily';
  const st = gameStats(a);
  const band = performanceBand(won, a.mistakes_remaining, a.starting_points);
  const floors = bandFloors(a.starting_points);
  const hidden = a.hidden_country_id ? BY_ID.get(a.hidden_country_id) : null;
  const mode = modeLabel(t, a.mode, a.continent);
  const cooldown = home.data?.cooldown_until;
  const subtitle = daily
    ? `${a.puzzle_no ? `#${a.puzzle_no} · ` : ''}${mode} · ${a.schedule_date ? formatDate(a.schedule_date, lang) : ''}`
    : `${t('modes.continent')} · ${mode}`;

  const download = async () => {
    const blob = await renderCard({
      title: won ? t('results.won') : t('results.lost'),
      subtitle,
      score: st.score,
      max: st.max,
      band: t(`results.bands.${band}`),
      lines: [`${t('results.accuracy')}: ${st.accuracy}%  ·  ${t('results.rounds')}: ${st.rounds}/${st.roundCount}`],
      strip: roundStrip(a),
    });
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = daily ? `kliminate-${a.puzzle_no ?? a.schedule_date}.png` : `kliminate-${a.continent}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    track('result_shared', { method: 'image', status: a.status });
  };

  const scale = BANDS.map((b) => {
    if (b === 'stranded') return [b, t('results.bandLost')] as const;
    const lo = floors[b];
    const i = BANDS.indexOf(b);
    const hi = i === 0 ? a.starting_points : floors[BANDS[i - 1] as keyof typeof floors] - 1;
    return [b, lo === hi ? String(lo) : `${lo}–${hi}`] as const;
  });
  const openDetails = () => {
    setDetails(true);
    window.setTimeout(() => detailsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
  };

  return (
    <div className="space-y-6 cz-fade" data-testid="results">
      <section className="relative overflow-hidden rounded-[2rem] bg-[var(--panel-solid)] px-5 py-7 text-center ring-1 ring-fg/10 sm:px-10">
        <div aria-hidden className={`pointer-events-none absolute inset-x-0 -top-28 mx-auto h-64 w-[110%] rounded-full blur-3xl ${won ? 'bg-[var(--gold)]/30' : 'bg-[var(--danger)]/18'}`} />
        <p className="relative text-xs font-bold uppercase tracking-[0.18em] text-[var(--muted)]">
          {subtitle}
          {a.is_recovery && <> · {t('game.recovery')}</>}
        </p>
        <h1 className={clsx('relative mt-2 font-display text-5xl sm:text-6xl', won ? 'text-[var(--gold)]' : 'text-[var(--danger)]')} data-testid="result-title">
          {won ? t('results.won') : t('results.lost')}
        </h1>
        <p className="relative mt-1 text-[var(--muted)]" data-testid="result-reason">
          {t(endReasonKey(a), { country: a.final_country_id ? countryName(a.final_country_id, lang) : '' })}
        </p>
        {daily && !!share.data?.streak && (
          <p className="relative mt-1 font-bold text-[var(--gold)]" data-testid="result-streak">
            🔥 {t('home.streak', { count: share.data.streak })}
          </p>
        )}

        <div className="relative mt-6 flex flex-col items-center justify-center gap-6 sm:flex-row sm:gap-12">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">{t('results.score')}</p>
            <p className={clsx('cz-num text-8xl leading-none sm:text-9xl', won ? 'text-[var(--primary)]' : 'text-[var(--text)]')} data-testid="final-score">
              {st.score}
              <span className="text-3xl text-[var(--muted)]">/{st.max}</span>
            </p>
            <Badge tone={won ? 'good' : 'bad'} className="mt-2 text-sm">
              {t(`results.bands.${band}`)}
            </Badge>
          </div>
          {hidden && (
            <div data-testid="hidden-country">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">{t('results.hiddenWas')}</p>
              <div className="mt-2 flex flex-col items-center gap-2">
                <Flag id={hidden.id} size={88} className="rounded-md" eager />
                <p className="font-game text-2xl font-black">{countryName(hidden.id, lang)}</p>
              </div>
            </div>
          )}
        </div>

        <div className="mx-auto max-w-md">
          <FriendCompare a={a} />
        </div>

        <dl className="relative mx-auto mt-7 grid max-w-2xl grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4" data-testid="result-stats">
          {(
            [
              [t('results.rounds'), `${st.rounds}/${st.roundCount}`, 'stat-rounds'],
              [t('outcome.mistakes'), String(st.mistakes), 'stat-mistakes'],
              [t('results.accuracy'), `${st.accuracy}%`, 'stat-accuracy'],
              [t('results.time'), st.ms != null ? formatDuration(st.ms, lang) : '—', 'stat-time'],
            ] as const
          ).map(([k, v, id]) => (
            <div key={id}>
              <dt className="text-xs font-semibold text-[var(--muted)]">{k}</dt>
              <dd className="cz-num text-4xl" data-testid={id}>
                {v}
              </dd>
            </div>
          ))}
        </dl>

        <div className="relative mx-auto mt-8 grid max-w-md gap-2">
          <RematchShareButton a={a} />
          {daily && <NextPuzzle className="text-center text-sm font-semibold text-[var(--muted)]" />}
          <Button size="lg" variant="secondary" onClick={another.run} disabled={another.busy || !another.ready} data-testid="play-another">
            {another.busy && <span className="cz-spinner" aria-hidden />}
            {another.label}
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={openDetails} aria-expanded={details} aria-controls="round-details" data-testid="view-details">
              {t('outcome.details')}
            </Button>
            <Link to="/" className={buttonClass('outline', 'md')} data-testid="back-home">
              {t('results.backHome')}
            </Link>
          </div>
          {another.error && (
            <p role="alert" className="text-sm font-semibold text-[var(--danger)]">
              {another.error}
            </p>
          )}
        </div>
        <div className="relative mt-5 flex flex-wrap justify-center gap-2">
          <Button size="sm" variant="ghost" onClick={download}>
            {t('results.downloadCard')}
          </Button>
          {daily && <DiscordInvite className={buttonClass('ghost', 'sm')} />}
        </div>
        {daily && cooldown && home.data && (
          <p className="relative mt-3 text-sm font-semibold text-[var(--gold)]" data-testid="cooldown-note">
            {t('results.cooldownStarted', { time: formatTime(cooldown, lang) })} {t('lobby.cooldownContinents')}
          </p>
        )}
        {!daily && <p className="relative mt-3 text-xs text-[var(--muted)]">{t('results.continentNote')}</p>}
      </section>

      <section ref={detailsRef} id="round-details" className={clsx('scroll-mt-20 space-y-4', !details && 'hidden')} data-testid="details-section">
        <Card>
          <h2 className="mb-1 font-display text-xl">{t('results.roundBreakdown')}</h2>
          <p className="mb-2 text-sm text-[var(--muted)]">{t('results.breakdownHint')}</p>
          <ul className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--muted)]" aria-label={t('results.legend')}>
            <li><Chip tone="good">✓</Chip> {t('results.legendCorrect')}</li>
            <li><Chip tone="warn">○</Chip> {t('results.legendMissed')}</li>
            <li><Chip tone="bad">✕</Chip> {t('results.legendWrong')}</li>
          </ul>
          <ol className="space-y-2" data-testid="round-breakdown">
            {a.history.map((h) => (
              <RoundDetails key={h.round_no} a={a} h={h} final={h.round_no === a.round_count} pct={roundPct?.[String(h.round_no)]} />
            ))}
          </ol>
        </Card>
        <Card>
          <h2 className="mb-2 text-sm font-bold">{t('results.scale', { max: a.starting_points })}</h2>
          <ul className="grid gap-1 text-sm sm:grid-cols-2">
            {scale.map(([b, range]) => (
              <li key={b} className={clsx('flex justify-between gap-3 rounded-lg px-2 py-1', b === band ? 'bg-[var(--primary)]/12 font-bold text-[var(--primary)]' : 'text-[var(--muted)]')}>
                <span>{t(`results.bands.${b}`)}</span>
                <span className="tabular-nums opacity-80">{range}</span>
              </li>
            ))}
          </ul>
        </Card>
      </section>
    </div>
  );
}

/** One round, collapsed to a summary line with labelled counts; expands to every country, the explanation, the source and a report link. */
function RoundDetails({ a, h, final, pct }: { a: AttemptView; h: HistoryRound; final: boolean; pct?: number }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const statement = localized(h.statement_i18n, h.statement, i18n.language);
  const id = `round-${h.round_no}`;
  return (
    <li className="rounded-xl border border-fg/10 bg-[var(--chip)]" data-testid={`round-${h.round_no}`}>
      <button type="button" className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 text-start text-sm" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <span className={clsx('shrink-0 text-xs font-bold uppercase tracking-wider sm:w-16', final ? 'text-[var(--gold)]' : 'text-[var(--muted)]')}>{final ? t('game.finalRound') : t('game.roundN', { n: h.round_no })}</span>
        <span className="order-last w-full min-w-0 sm:order-none sm:w-auto sm:flex-1">{statement}</span>
        <span className="order-last flex w-full flex-wrap gap-1.5 text-[11px] font-semibold sm:order-none sm:w-auto">
          <Chip tone="good">{t('results.chip.correct', { count: h.correct.length })}</Chip>
          <Chip tone="warn">{t('results.chip.missed', { count: h.missed.length })}</Chip>
          <Chip tone="bad">{t('results.chip.wrong', { count: h.incorrect.length })}</Chip>
          {pct != null && (
            <span className="rounded-full px-2 py-0.5 text-[var(--muted)]" data-testid={`round-pct-${h.round_no}`}>
              {pct <= 25 ? t('results.roundPctLow', { pct }) : t('results.roundPct', { pct })}
            </span>
          )}
        </span>
        <span className={clsx('ms-auto shrink-0 whitespace-nowrap text-end font-bold tabular-nums sm:ms-0 sm:w-28', h.points_lost ? 'text-[var(--danger)]' : 'text-[var(--teal)]')}>
          {t('results.pointsDelta', { count: h.points_lost })}
        </span>
        <span aria-hidden className={clsx('transition-transform', open ? 'rotate-90' : 'rtl:rotate-180')}>
          ▸
        </span>
      </button>
      {open && (
        <div id={id} className="space-y-3 border-t border-fg/10 px-3 py-3">
          <p className="text-xs text-[var(--muted)]">
            {t('results.roundCounts', { before: h.active_before_count ?? h.correct.length + h.missed.length + (h.remaining_count ?? 0), after: h.remaining_count ?? '—', points: h.remaining_after })}
          </p>
          {final && a.final_country_id && (
            <p className="text-sm" data-testid="final-left">
              {t('results.finalLeft')} <strong>{countryName(a.final_country_id, i18n.language)}</strong>
              {a.hidden_country_id && a.final_country_id !== a.hidden_country_id && <> · {t('results.finalHidden')} <strong>{countryName(a.hidden_country_id, i18n.language)}</strong></>}
            </p>
          )}
          <CountryGroup ids={h.correct} tone="correct" label={t('game.review.correct')} />
          <CountryGroup ids={h.missed} tone="missed" label={t('game.review.missed')} />
          <CountryGroup ids={h.incorrect} tone="incorrect" label={t('game.review.incorrect')} />
          <RoundFacts h={h} />
          <button type="button" className="text-sm text-[var(--muted)] underline-offset-2 hover:text-[var(--text)] hover:underline" onClick={() => setReporting(true)}>
            {t('report.open')}
          </button>
          <ReportDialog open={reporting} onOpenChange={setReporting} attemptId={a.id} roundNo={h.round_no} statement={statement} />
        </div>
      )}
    </li>
  );
}

function Chip({ tone, children }: { tone: 'good' | 'warn' | 'bad'; children: React.ReactNode }) {
  return <Badge tone={tone}>{children}</Badge>;
}
