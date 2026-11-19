import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { api, type AttemptView, type HistoryRound } from '@/services/api';
import { accuracy, bandFloors, performanceBand } from '@/lib/engine/scoring';
import { BY_ID, countryName } from '@/features/countries/registry';
import { Badge, Button, Card, ErrorBox, PageSpinner } from '@/components/ui';
import { Flag } from '@/components/Flag';
import { formatDate, formatDuration, formatTime, localized } from '@/utils/format';
import { track } from '@/lib/analytics';
import { modeLabel, usePlayGate } from '@/features/challenges/shared';
import { renderCard, roundStrip, shareText } from './shareCard';
import { CountryGroup, RoundFacts } from './ReviewPanel';
import { ReportDialog } from './ReportDialog';

const BANDS = ['cartographer', 'navigator', 'explorer', 'voyager', 'wanderer', 'stranded'] as const;

export default function ResultsPage() {
  const { attemptId = '' } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const q = useQuery({ queryKey: ['attempt', attemptId], queryFn: () => api.attempt(attemptId) });
  const home = useQuery({ queryKey: ['home'], queryFn: api.home });
  const { startDaily, startContinent, busy, error } = usePlayGate();
  const [note, setNote] = useState<string | null>(null);

  if (q.isLoading) return <PageSpinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const a = q.data;
  if (a.status === 'in_progress')
    return (
      <Card>
        <Link to={`/play/${a.id}`}>
          <Button>{t('home.resume')}</Button>
        </Link>
      </Card>
    );
  const won = a.status === 'won';
  const daily = a.kind === 'daily';
  const band = performanceBand(won, a.mistakes_remaining, a.starting_points);
  const floors = bandFloors(a.starting_points);
  const acc = accuracy(a.correct_count, a.missed_count, a.incorrect_count);
  const hidden = won && a.hidden_country_id ? BY_ID.get(a.hidden_country_id) : null;
  const mode = modeLabel(t, a.mode, a.continent);
  const challengeUrl = daily ? `${window.location.origin}/c/${a.challenge_id}` : null;
  const next = home.data?.next;
  const cooldown = home.data?.cooldown_until;
  const subtitle = daily
    ? `${a.schedule_date ? formatDate(a.schedule_date, lang) : ''} · ${t('home.challengeN', { n: a.slot })} · ${mode}`
    : `${t('modes.continent')} · ${mode}`;

  const share = async () => {
    const text = shareText(a, (k, o) => String(t(k, o as never)), challengeUrl, mode);
    track('result_shared', { method: 'navigator' in window && 'share' in navigator ? 'native' : 'clipboard', status: a.status });
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        setNote(t('results.copied'));
      }
    } catch {
      try {
        await navigator.clipboard.writeText(text);
        setNote(t('results.copied'));
      } catch {
        /* user cancelled */
      }
    }
  };
  const download = async () => {
    const blob = await renderCard({
      title: won ? t('results.won') : t('results.lost'),
      subtitle,
      score: a.score ?? 0,
      max: a.starting_points,
      band: t(`results.bands.${band}`),
      lines: [`${t('results.accuracy')}: ${Math.round(acc * 100)}%  ·  ${t('results.rounds')}: ${a.history.length}/${a.round_count}`],
      strip: roundStrip(a),
    });
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = daily ? `country-zero-${a.schedule_date}-${a.slot}.png` : `country-zero-${a.continent}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    track('result_shared', { method: 'image', status: a.status });
  };

  const stats: [string, string][] = [
    [t('results.pointsLeft'), `${a.mistakes_remaining}/${a.starting_points}`],
    [t('results.correct'), String(a.correct_count)],
    [t('results.missed'), String(a.missed_count)],
    [t('results.incorrect'), String(a.incorrect_count)],
    [t('results.rounds'), `${a.history.length}/${a.round_count}`],
    [t('results.accuracy'), `${Math.round(acc * 100)}%`],
    [t('results.time'), a.completion_ms != null ? formatDuration(a.completion_ms, lang) : '—'],
  ];
  const scale = BANDS.map((b) => {
    if (b === 'stranded') return [b, t('results.bandLost')] as const;
    const lo = floors[b];
    const i = BANDS.indexOf(b);
    const hi = i === 0 ? a.starting_points : floors[BANDS[i - 1] as keyof typeof floors] - 1;
    return [b, lo === hi ? String(lo) : `${lo}–${hi}`] as const;
  });

  return (
    <div className="space-y-6 cz-fade" data-testid="results">
      <Card className="relative overflow-hidden">
        <div aria-hidden className={`pointer-events-none absolute -end-20 -top-20 h-72 w-72 rounded-full blur-3xl ${won ? 'bg-[var(--teal)]/25' : 'bg-[var(--danger)]/25'}`} />
        <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
          {subtitle}
          {a.is_recovery && <> · {t('game.recovery')}</>}
        </p>
        <h1 className="mt-2 font-display text-4xl font-extrabold" data-testid="result-title">
          {won ? t('results.won') : t('results.lost')}
        </h1>
        <p className="mt-1 text-[var(--muted)]">{won ? t('results.wonBody') : a.mistakes_remaining > 0 ? t('results.lostWrongSurvivor') : t('results.lostBody')}</p>
        <div className="mt-6 flex flex-wrap items-end gap-8">
          <div>
            <p className="text-xs uppercase tracking-wider text-[var(--muted)]">{t('results.score')}</p>
            <p className="font-display text-7xl font-extrabold text-[var(--coral)] tabular-nums" data-testid="final-score">
              {a.score ?? 0}
              <span className="text-2xl text-[var(--muted)]">/{a.starting_points}</span>
            </p>
          </div>
          {hidden && (
            <div data-testid="hidden-country">
              <p className="text-xs uppercase tracking-wider text-[var(--muted)]">{t('results.hiddenWas')}</p>
              <p className="flex items-center gap-2 font-display text-3xl font-bold">
                <Flag id={hidden.id} size={36} />
                {countryName(hidden.id, lang)}
              </p>
            </div>
          )}
          <div>
            <p className="text-xs uppercase tracking-wider text-[var(--muted)]">{t('results.band')}</p>
            <Badge tone={won ? 'good' : 'bad'} className="mt-1 text-sm">
              {t(`results.bands.${band}`)}
            </Badge>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap gap-2">
          {daily && next && !next.block_reason && !cooldown && (
            <Button onClick={() => void startDaily(next.challenge_id)} disabled={!!busy} data-testid="next-challenge">
              {t('results.nextChallenge')} · {t('home.challengeN', { n: next.slot })}
            </Button>
          )}
          {!daily && a.continent && (
            <Button onClick={() => void startContinent(a.continent!)} disabled={!!busy} data-testid="play-again">
              {t('results.playAgain', { mode })}
            </Button>
          )}
          <Button variant="secondary" onClick={share} data-testid="share-btn">
            {t('results.share')}
          </Button>
          <Button variant="secondary" onClick={download}>
            {t('results.downloadCard')}
          </Button>
          <Link to="/">
            <Button variant="ghost">{t('results.backHome')}</Button>
          </Link>
        </div>
        {note && (
          <p role="status" className="mt-2 text-sm text-[var(--teal)]">
            {note}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-2 text-sm text-[#ff8fa6]">
            {error}
          </p>
        )}
        {daily && cooldown && home.data && (
          <p className="mt-3 text-sm text-[var(--gold)]" data-testid="cooldown-note">
            {t('results.cooldownStarted', { time: formatTime(cooldown, lang) })} {t('lobby.cooldownContinents')}
          </p>
        )}
        {!daily && <p className="mt-3 text-xs text-[var(--muted)]">{t('results.continentNote')}</p>}
      </Card>

      <div className="grid gap-4 md:grid-cols-[2fr_1fr]">
        <Card>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {stats.map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-[var(--muted)]">{k}</dt>
                <dd className="font-display text-2xl font-bold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card>
          <h2 className="mb-2 text-sm font-bold">{t('results.scale', { max: a.starting_points })}</h2>
          <ul className="space-y-1 text-sm">
            {scale.map(([b, range]) => (
              <li key={b} className={clsx('flex justify-between gap-3', b === band ? 'font-bold text-[var(--coral)]' : 'text-[var(--muted)]')}>
                <span>{t(`results.bands.${b}`)}</span>
                <span className="tabular-nums opacity-80">{range}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card>
        <h2 className="mb-1 font-display text-lg font-bold">{t('results.roundBreakdown')}</h2>
        <p className="mb-3 text-xs text-[var(--muted)]">{t('results.breakdownHint')}</p>
        <ol className="space-y-2" data-testid="round-breakdown">
          {a.history.map((h) => (
            <RoundDetails key={h.round_no} a={a} h={h} />
          ))}
        </ol>
        {challengeUrl && (
          <p className="mt-4 text-xs text-[var(--muted)]">
            {t('results.challengeLink')}: <a className="underline" href={challengeUrl}>{challengeUrl}</a>
          </p>
        )}
      </Card>
    </div>
  );
}

/** One round, collapsed to a summary line with labelled counts; expands to every country, the explanation, the source and a report link. */
function RoundDetails({ a, h }: { a: AttemptView; h: HistoryRound }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const statement = localized(h.statement_i18n, h.statement, i18n.language);
  const id = `round-${h.round_no}`;
  return (
    <li className="rounded-xl border border-white/10 bg-white/[0.03]" data-testid={`round-${h.round_no}`}>
      <button type="button" className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 text-start text-sm" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <span className="w-16 shrink-0 text-xs font-bold uppercase tracking-wider text-[var(--muted)]">{t('game.roundN', { n: h.round_no })}</span>
        <span className="min-w-0 flex-1">{statement}</span>
        <span className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
          <Chip tone="good">{t('results.chip.correct', { count: h.correct.length })}</Chip>
          <Chip tone="warn">{t('results.chip.missed', { count: h.missed.length })}</Chip>
          <Chip tone="bad">{t('results.chip.wrong', { count: h.incorrect.length })}</Chip>
        </span>
        <span className={clsx('w-20 shrink-0 text-end font-bold tabular-nums', h.points_lost ? 'text-[#ff8fa6]' : 'text-[var(--teal)]')}>
          {t('results.pointsDelta', { count: h.points_lost })}
        </span>
        <span aria-hidden className={clsx('transition-transform', open ? 'rotate-90' : 'rtl:rotate-180')}>
          ▸
        </span>
      </button>
      {open && (
        <div id={id} className="space-y-3 border-t border-white/10 px-3 py-3">
          <p className="text-xs text-[var(--muted)]">
            {t('results.roundCounts', { before: h.active_before_count ?? h.correct.length + h.missed.length + (h.remaining_count ?? 0), after: h.remaining_count ?? '—', points: h.remaining_after })}
          </p>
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
