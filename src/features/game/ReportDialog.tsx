import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '@/services/api';
import { toAppError } from '@/lib/errors';
import { Button, Dialog } from '@/components/ui';
import { Flag } from '@/components/Flag';
import { countryName, matchesQuery, normalizeSearch, PLAYABLE } from '@/features/countries/registry';

const MAX_COUNTRIES = 25;

/**
 * "Should something else count?" A player suggests countries that should (or should not) have
 * matched a round's statement. Reports go to a moderation queue; they never change a question
 * or any score by themselves.
 */
export function ReportDialog({
  open,
  onOpenChange,
  attemptId,
  roundNo,
  statement,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  attemptId: string;
  roundNo: number;
  statement: string;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [explanation, setExplanation] = useState('');
  const [url, setUrl] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setState('idle');
    setError(null);
    setQuery('');
    setPicked([]);
    setExplanation('');
    setUrl('');
  }, [open, roundNo]);

  const matches = useMemo(() => {
    const q = normalizeSearch(query);
    if (!q) return [];
    return PLAYABLE.filter((c) => matchesQuery(c, q) && !picked.includes(c.id)).slice(0, 8);
  }, [query, picked]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const exp = explanation.trim();
    if (exp.length < 10) return setError(t('report.explanationShort'));
    const u = url.trim();
    if (u && !/^https?:\/\/\S+\.\S+/.test(u)) return setError(t('errors.report_url_invalid'));
    setState('busy');
    try {
      await api.submitReport(attemptId, roundNo, picked, exp, u || null);
      setState('sent');
    } catch (err) {
      setState('idle');
      const code = toAppError(err).code;
      setError(t(`errors.${code}`, { defaultValue: t('errors.unknown') }));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('report.title')} wide testId="report-dialog">
      {state === 'sent' ? (
        <div role="status" className="space-y-4">
          <p>{t('report.thanks')}</p>
          <Button onClick={() => onOpenChange(false)}>{t('common.close')}</Button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4">
          <p className="rounded-lg bg-fg/5 p-3 text-sm">
            <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">{t('game.roundN', { n: roundNo })}</span>
            <br />
            {statement}
          </p>
          <div>
            <label htmlFor="rep-country" className="mb-1 block text-sm font-semibold">
              {t('report.countries')}
            </label>
            <input
              id="rep-country"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('game.searchPlaceholder')}
              autoComplete="off"
              disabled={picked.length >= MAX_COUNTRIES}
              className="w-full rounded-lg border border-fg/15 bg-[var(--input)] px-3 py-2 text-sm focus:border-[var(--primary)] focus:outline-none"
              data-testid="report-country-search"
            />
            {matches.length > 0 && (
              <ul className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-fg/10 bg-[var(--panel-strong)] p-1">
                {matches.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm hover:bg-fg/10"
                      onClick={() => {
                        setPicked((p) => [...p, c.id]);
                        setQuery('');
                      }}
                    >
                      <Flag id={c.id} size={18} />
                      {countryName(c.id, lang)}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {picked.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={t('report.selectedCountries')}>
                {picked.map((id) => (
                  <li key={id} className="flex items-center gap-1.5 rounded-full bg-fg/10 py-0.5 pe-1 ps-2 text-xs">
                    <Flag id={id} size={14} />
                    {countryName(id, lang)}
                    <button type="button" className="rounded-full px-1 text-[var(--muted)] hover:text-[var(--text)]" aria-label={t('report.remove', { name: countryName(id, lang) })} onClick={() => setPicked((p) => p.filter((x) => x !== id))}>
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-1 text-xs text-[var(--muted)]">{t('report.countriesHint')}</p>
          </div>
          <div>
            <label htmlFor="rep-exp" className="mb-1 block text-sm font-semibold">
              {t('report.explanation')}
            </label>
            <textarea
              id="rep-exp"
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              rows={4}
              maxLength={1000}
              className="w-full rounded-lg border border-fg/15 bg-[var(--input)] p-3 text-sm focus:border-[var(--primary)] focus:outline-none"
              data-testid="report-explanation"
            />
          </div>
          <div>
            <label htmlFor="rep-url" className="mb-1 block text-sm font-semibold">
              {t('report.source')}
            </label>
            <input
              id="rep-url"
              type="url"
              inputMode="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              maxLength={500}
              placeholder="https://"
              className="w-full rounded-lg border border-fg/15 bg-[var(--input)] px-3 py-2 text-sm focus:border-[var(--primary)] focus:outline-none"
            />
          </div>
          <p className="text-xs text-[var(--muted)]">{t('report.note')}</p>
          {error && (
            <p role="alert" className="text-sm text-[var(--danger)]">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={state === 'busy'} data-testid="report-submit">
              {t('report.send')}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
