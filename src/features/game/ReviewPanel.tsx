import { useState } from 'react';
import { GlossaryText } from './GlossaryText';
import { useTranslation } from 'react-i18next';
import { useGameStore } from '@/store/gameStore';
import { countryName } from '@/features/countries/registry';
import { localized } from '@/utils/format';
import { Button, Dialog } from '@/components/ui';
import { Flag } from '@/components/Flag';
import type { HistoryRound } from '@/services/api';
import { ReportDialog } from './ReportDialog';

const TONES = { correct: 'var(--res-correct)', missed: 'var(--res-missed)', incorrect: 'var(--res-incorrect)' } as const;

/** A labelled group of countries with flags (used in the round modal and on the results page). */
export function CountryGroup({ ids, tone, label, testId }: { ids: string[]; tone: keyof typeof TONES; label: string; testId?: string }) {
  const { t, i18n } = useTranslation();
  const sorted = [...ids].sort((a, b) => countryName(a, i18n.language).localeCompare(countryName(b, i18n.language), i18n.language));
  return (
    <div data-testid={testId}>
      <h3 className="mb-1.5 flex items-center gap-2 text-xs font-bold uppercase tracking-wider" style={{ color: TONES[tone] }}>
        <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: TONES[tone] }} aria-hidden />
        {label} <span className="tabular-nums">({ids.length})</span>
      </h3>
      {sorted.length ? (
        <ul className="flex flex-wrap gap-1.5 text-xs">
          {sorted.map((id) => (
            <li key={id} className="flex items-center gap-1.5 rounded-md bg-fg/5 px-2 py-1" title={countryName(id, i18n.language)}>
              <Flag id={id} size={16} />
              {countryName(id, i18n.language)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-[var(--muted)]">{t('game.review.none')}</p>
      )}
    </div>
  );
}

/** Explanation and source of a round. Source links come from the server and are only shown for informational pages. */
export function RoundFacts({ h }: { h: HistoryRound }) {
  const { t, i18n } = useTranslation();
  return (
    <>
      {h.explanation && <p className="rounded-lg bg-fg/5 p-3 text-sm">{localized(h.explanation_i18n, h.explanation, i18n.language)}</p>}
      {h.source_name && (
        <p className="text-xs text-[var(--muted)]">
          {t('game.review.source')}:{' '}
          {h.source_url ? (
            <a href={h.source_url} target="_blank" rel="noreferrer noopener" className="underline">
              {h.source_name}
            </a>
          ) : (
            h.source_name
          )}
          {h.reference_period ? ` (${h.reference_period})` : ''}
        </p>
      )}
    </>
  );
}

/** Centered round-results modal, built only from the server's scored outcome. */
export function RoundResultDialog({ onContinue }: { onContinue: () => void }) {
  const { t, i18n } = useTranslation();
  const o = useGameStore((s) => s.lastOutcome);
  const a = useGameStore((s) => s.attempt);
  const phase = useGameStore((s) => s.phase);
  const [reporting, setReporting] = useState(false);
  const open = phase === 'review' && !!o && !!a;
  const h = a?.history.find((x) => x.round_no === o?.round_no);
  const finished = a ? a.status !== 'in_progress' : false;
  const perfect = o?.points_lost === 0;
  const remaining = o?.remaining_count ?? a?.current?.active_ids.length ?? a?.remaining_ids?.length ?? 0;
  const statement = h ? localized(h.statement_i18n, h.statement, i18n.language) : '';

  return (
    <>
      <Dialog open={open && !reporting} onOpenChange={(v) => !v && onContinue()} title={o ? t('game.review.title', { n: o.round_no }) : ''} wide testId="review">
        {o && a && (
          <div className="space-y-4">
            {statement && (
              <p className="text-sm text-[var(--muted)]">
                <GlossaryText text={statement} glossary={h?.glossary} />
              </p>
            )}
            <div className="grid grid-cols-3 gap-2 text-center">
              <Summary label={t('game.review.pointsLostLabel')} value={perfect ? '0' : `−${o.points_lost}`} tone={perfect ? 'text-[var(--teal)]' : 'text-[var(--danger)]'} testId="points-lost" />
              <Summary label={t('game.pointsLeft')} value={`${a.mistakes_remaining}/${a.starting_points}`} tone="text-[var(--text)]" testId="review-points" />
              <Summary label={t('game.remaining')} value={String(remaining)} tone="text-[var(--text)]" testId="review-remaining" />
            </div>
            {perfect && <p className="text-center font-bold text-[var(--teal)]">{t('game.review.perfect')}</p>}
            <CountryGroup ids={o.correct} tone="correct" label={t('game.review.correct')} testId="review-correct" />
            <CountryGroup ids={o.missed} tone="missed" label={t('game.review.missed')} testId="review-missed" />
            <CountryGroup ids={o.incorrect} tone="incorrect" label={t('game.review.incorrect')} testId="review-incorrect" />
            {h && <RoundFacts h={h} />}
            <div className="flex flex-col-reverse gap-2 border-t border-fg/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <button type="button" className="text-sm text-[var(--muted)] underline-offset-2 hover:text-[var(--text)] hover:underline" onClick={() => setReporting(true)} data-testid="report-open">
                {t('report.open')}
              </button>
              <Button onClick={onContinue} autoFocus data-testid="review-continue">
                {finished ? t('game.review.finish') : t('game.review.next')}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
      {a && o && <ReportDialog open={reporting} onOpenChange={setReporting} attemptId={a.id} roundNo={o.round_no} statement={statement} />}
    </>
  );
}

function Summary({ label, value, tone, testId }: { label: string; value: string; tone: string; testId: string }) {
  return (
    <div className="rounded-xl bg-fg/5 px-2 py-2">
      <p className="text-[11px] text-[var(--muted)]">{label}</p>
      <p className={`cz-num text-2xl ${tone}`} data-testid={testId}>
        {value}
      </p>
    </div>
  );
}
