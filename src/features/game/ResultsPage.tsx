import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import { accuracy, performanceBand } from '@/lib/engine/scoring';
import { BY_ID, countryName, flagEmoji } from '@/features/countries/registry';
import { Badge, Button, Card, ErrorBox, PageSpinner } from '@/components/ui';
import { formatDate, formatDuration, formatTime, localized } from '@/utils/format';
import { track } from '@/lib/analytics';
import { modeLabel, useStartChallenge } from '@/features/challenges/shared';
import { renderCard, roundStrip, shareText } from './shareCard';

const BANDS = ['cartographer', 'navigator', 'explorer', 'voyager', 'wanderer', 'stranded'] as const;

export default function ResultsPage() {
  const { attemptId = '' } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const q = useQuery({ queryKey: ['attempt', attemptId], queryFn: () => api.attempt(attemptId) });
  const home = useQuery({ queryKey: ['home'], queryFn: api.home });
  const { start, busy, error } = useStartChallenge();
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
  const band = performanceBand(won, a.mistakes_remaining);
  const acc = accuracy(a.correct_count, a.missed_count, a.incorrect_count);
  const hidden = won && a.hidden_country_id ? BY_ID.get(a.hidden_country_id) : null;
  const challengeUrl = `${window.location.origin}/c/${a.challenge_id}`;
  const next = home.data?.next;
  const cooldown = home.data?.cooldown_until;

  const share = async () => {
    const text = shareText(a, (k, o) => String(t(k, o as never)), challengeUrl);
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
      subtitle: `${formatDate(a.schedule_date, lang)} · ${t('home.challengeN', { n: a.slot })} · ${modeLabel(t, a.mode, a.continent)}`,
      score: a.score ?? 0,
      band: t(`results.bands.${band}`),
      lines: [`${t('results.accuracy')}: ${Math.round(acc * 100)}%  ·  ${t('results.rounds')}: ${a.history.length}/${a.round_count}`],
      strip: roundStrip(a),
    });
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `country-zero-${a.schedule_date}-${a.slot}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    track('result_shared', { method: 'image', status: a.status });
  };

  const stats: [string, string][] = [
    [t('results.pointsLeft'), String(a.mistakes_remaining)],
    [t('results.mistakes'), String(a.missed_count + a.incorrect_count)],
    [t('results.correct'), String(a.correct_count)],
    [t('results.missed'), String(a.missed_count)],
    [t('results.incorrect'), String(a.incorrect_count)],
    [t('results.rounds'), `${a.history.length}/${a.round_count}`],
    [t('results.accuracy'), `${Math.round(acc * 100)}%`],
    [t('results.time'), a.completion_ms != null ? formatDuration(a.completion_ms, lang) : '—'],
  ];

  return (
    <div className="space-y-6 cz-fade" data-testid="results">
      <Card className="relative overflow-hidden">
        <div aria-hidden className={`pointer-events-none absolute -end-20 -top-20 h-72 w-72 rounded-full blur-3xl ${won ? 'bg-[var(--teal)]/25' : 'bg-[var(--danger)]/25'}`} />
        <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
          {formatDate(a.schedule_date, lang)} · {t('home.challengeN', { n: a.slot })} · {modeLabel(t, a.mode, a.continent)}
          {a.is_recovery && <> · {t('game.recovery')}</>}
        </p>
        <h1 className="mt-2 font-display text-4xl font-extrabold" data-testid="result-title">
          {won ? t('results.won') : t('results.lost')}
        </h1>
        <p className="mt-1 text-[var(--muted)]">{won ? t('results.wonBody') : t('results.lostBody')}</p>
        <div className="mt-6 flex flex-wrap items-end gap-8">
          <div>
            <p className="text-xs uppercase tracking-wider text-[var(--muted)]">{t('results.pointsLeft')}</p>
            <p className="font-display text-7xl font-extrabold text-[var(--coral)] tabular-nums" data-testid="final-score">
              {a.score ?? 0}
              <span className="text-2xl text-[var(--muted)]">/100</span>
            </p>
          </div>
          {hidden && (
            <div data-testid="hidden-country">
              <p className="text-xs uppercase tracking-wider text-[var(--muted)]">{t('results.hiddenWas')}</p>
              <p className="flex items-center gap-2 font-display text-3xl font-bold">
                <span aria-hidden>{flagEmoji(hidden.iso2)}</span>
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
          <Button onClick={share} data-testid="share-btn">
            {t('results.share')}
          </Button>
          <Button variant="secondary" onClick={download}>
            {t('results.downloadCard')}
          </Button>
          {next && !next.block_reason && !a.is_recovery && (
            <Button variant="secondary" onClick={() => start(next.challenge_id)} disabled={!!busy} data-testid="next-challenge">
              {t('results.nextChallenge')}
            </Button>
          )}
          <Link to="/">
            <Button variant="ghost">{t('results.backHome')}</Button>
          </Link>
          <Link to={`/archive/${a.schedule_date}`}>
            <Button variant="ghost">{t('results.viewDay')}</Button>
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
        {cooldown && home.data && (
          <p className="mt-3 text-sm text-[var(--gold)]" data-testid="cooldown-note">
            {t('results.cooldownStarted', { time: formatTime(cooldown, lang) })}
          </p>
        )}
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
          <h2 className="mb-2 text-sm font-bold">{t('results.scale')}</h2>
          <ul className="space-y-1 text-sm">
            {BANDS.map((b, i) => (
              <li key={b} className={b === band ? 'font-bold text-[var(--coral)]' : 'text-[var(--muted)]'}>
                {t(`results.bands.${b}`)} <span className="opacity-70">{['95–100', '85–94', '70–84', '50–69', '1–49', '0'][i]}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card>
        <h2 className="mb-3 font-display text-lg font-bold">{t('results.roundBreakdown')}</h2>
        <ol className="space-y-2">
          {a.history.map((h) => (
            <li key={h.round_no} className="flex flex-wrap items-center gap-3 rounded-lg bg-white/[0.03] px-3 py-2 text-sm">
              <span className="w-8 font-bold text-[var(--muted)]">{t('game.roundShort', { n: h.round_no })}</span>
              <span className="min-w-0 flex-1">{localized(h.statement_i18n, h.statement, lang)}</span>
              <span className="text-xs text-[var(--teal)]">✓{h.correct.length}</span>
              <span className="text-xs text-[var(--gold)]">○{h.missed.length}</span>
              <span className="text-xs text-[#ff8fa6]">✗{h.incorrect.length}</span>
              <span className="w-14 text-end font-bold tabular-nums">{h.points_lost ? `−${h.points_lost}` : '0'}</span>
            </li>
          ))}
        </ol>
        <p className="mt-4 text-xs text-[var(--muted)]">
          {t('results.challengeLink')}: <a className="underline" href={challengeUrl}>{challengeUrl}</a>
        </p>
      </Card>
    </div>
  );
}
