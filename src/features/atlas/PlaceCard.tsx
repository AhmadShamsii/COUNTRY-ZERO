import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BY_ID, COUNTRIES, countryName, normalizeSearch, type Country } from '@/features/countries/registry';
import { Flag } from '@/components/Flag';
import { currencyName, fmtNumber, fmtPeople, languageName, rankOf, type Atlas, type Place } from './atlasData';

/** Finds a place on the map by its English name (sovereign of a territory, Factbook neighbour names). */
function byName(name: string): Country | null {
  const q = normalizeSearch(name.replace(/^the\s+/i, ''));
  if (!q) return null;
  return COUNTRIES.find((c) => normalizeSearch(c.name) === q) ?? COUNTRIES.find((c) => c.search.split('|').includes(q)) ?? null;
}

/** The card a place pops out into: a side panel on wide screens, a bottom sheet on phones. */
export function PlaceCard({
  country,
  place,
  atlas,
  loading,
  onClose,
  onPick,
}: {
  country: Country;
  place: Place | undefined;
  atlas: Atlas | undefined;
  loading: boolean;
  onClose: () => void;
  onPick: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const p = place;
  const sov = p?.sv ? byName(p.sv) : null;
  const kind = p?.k ?? (country.playable ? 'country' : 'disputed');
  const badge = kind === 'territory' ? t('atlas.kind.territoryOf', { country: sov ? countryName(sov.id, lang) : p?.sv ?? '' }) : t(`atlas.kind.${kind}`);
  const popRank = atlas ? rankOf(atlas, country.id, 'pop') : null;
  const areaRank = atlas ? rankOf(atlas, country.id, 'area') : null;
  const neighbours: { id?: string; name: string }[] = p?.nb
    ? p.nb.map((id) => ({ id, name: countryName(id, lang) }))
    : (p?.nt ?? []).map((n) => {
        const c = byName(n);
        return c ? { id: c.id, name: countryName(c.id, lang) } : { name: n };
      });
  const languages = p?.lang ? p.lang.map((c) => languageName(c, lang)) : p?.lt;
  const currencies = p?.cur?.map((c) => currencyName(c, lang));

  const rows: [string, ReactNode, string][] = [];
  if (p?.cap) rows.push([t('atlas.f.capital'), p.cap, 'capital']);
  if (p?.pop) rows.push([t('atlas.f.population'), <>{fmtPeople(p.pop, lang)}{popRank && <Rank n={popRank} what={t('atlas.rank.pop')} />}</>, 'population']);
  if (p?.area) rows.push([t('atlas.f.area'), <>{t('atlas.km2', { n: fmtNumber(p.area, lang) })}{areaRank && <Rank n={areaRank} what={t('atlas.rank.area')} />}</>, 'area']);
  if (languages?.length) rows.push([t('atlas.f.languages'), languages.join(', '), 'languages']);
  if (currencies?.length) rows.push([t('atlas.f.currency'), currencies.join(', '), 'currency']);
  if (p?.hi) rows.push([t('atlas.f.highest'), p.hi, 'highest']);
  if (p?.sym) rows.push([t('atlas.f.symbol'), p.sym, 'symbol']);
  if (p?.ind) rows.push([t('atlas.f.independence'), p.ind, 'independence']);

  const sources = [
    p?.nb || p?.lang ? t('atlas.src.game') : null,
    p?.src === 'fb' ? t('atlas.src.factbook') : null,
    p?.src === 'hand' ? t('atlas.src.kliminate') : null,
  ].filter(Boolean);

  return (
    <article
      ref={ref}
      tabIndex={-1}
      aria-label={countryName(country.id, lang)}
      className="cz-place-card fixed inset-x-0 bottom-0 z-30 max-h-[72dvh] overflow-y-auto rounded-t-3xl border border-fg/10 bg-[var(--panel-solid)] p-4 shadow-2xl outline-none sm:absolute sm:inset-x-auto sm:bottom-auto sm:end-3 sm:top-3 sm:max-h-[calc(100%-1.5rem)] sm:w-96 sm:rounded-3xl"
      data-testid="atlas-card"
    >
      <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-fg/20 sm:hidden" aria-hidden />
      <div className="flex items-start gap-3">
        {country.iso2 ? (
          <Flag iso2={country.iso2} size={72} eager className="cz-place-flag rounded-md shadow-[0_8px_22px_-10px_rgba(0,0,0,0.6)]" />
        ) : (
          <span className="cz-place-flag grid h-[54px] w-[72px] shrink-0 place-items-center rounded-md bg-[var(--chip)] text-3xl" aria-hidden>
            {kind === 'antarctica' ? '🧊' : '🗺️'}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="font-game text-2xl font-black leading-tight" data-testid="atlas-card-name">
            {countryName(country.id, lang)}
          </h2>
          {sov ? (
            <button type="button" onClick={() => onPick(sov.id)} className="mt-1 inline-block rounded-full bg-[var(--chip)] px-2 py-0.5 text-[11px] font-bold hover:bg-fg/10" data-testid="atlas-card-kind">
              {badge}
            </button>
          ) : (
            <span className="mt-1 inline-block rounded-full bg-[var(--chip)] px-2 py-0.5 text-[11px] font-bold" data-testid="atlas-card-kind">
              {badge}
            </span>
          )}
          {p?.ll && <span className="ms-1 mt-1 inline-block rounded-full bg-[var(--chip)] px-2 py-0.5 text-[11px] font-bold">{t('atlas.landlocked')}</span>}
        </div>
        <button type="button" onClick={onClose} aria-label={t('common.close')} className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--chip)] text-lg hover:bg-fg/10" data-testid="atlas-card-close">
          ×
        </button>
      </div>

      {loading && <p className="mt-4 text-sm text-[var(--muted)]"><span className="cz-spinner" aria-hidden /> </p>}

      {p?.note && (
        <p className="mt-3 rounded-xl bg-[var(--chip)] px-3 py-2 text-sm" data-testid="atlas-card-note">
          {p.note}
        </p>
      )}

      {rows.length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
          {rows.map(([k, v, id], i) => (
            <div key={id} className={`cz-place-row ${id === 'population' || id === 'area' || id === 'capital' ? '' : 'col-span-2'}`} style={{ animationDelay: `${80 + i * 35}ms` }}>
              <dt className="text-[11px] font-bold uppercase tracking-wide text-[var(--muted)]">{k}</dt>
              <dd className="text-sm font-semibold" data-testid={`atlas-f-${id}`}>{v}</dd>
            </div>
          ))}
        </dl>
      )}

      {neighbours.length > 0 && (
        <div className="mt-3">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--muted)]">{t('atlas.f.neighbours', { count: neighbours.length })}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {neighbours.map((n) =>
              n.id ? (
                <button key={n.name} type="button" onClick={() => onPick(n.id!)} className="flex items-center gap-1 rounded-full bg-[var(--chip)] px-2 py-0.5 text-xs font-semibold hover:bg-fg/10">
                  <Flag iso2={BY_ID.get(n.id)?.iso2} size={14} /> {n.name}
                </button>
              ) : (
                <span key={n.name} className="rounded-full bg-[var(--chip)] px-2 py-0.5 text-xs font-semibold">{n.name}</span>
              ),
            )}
          </div>
        </div>
      )}
      {p && !neighbours.length && kind !== 'disputed' && kind !== 'antarctica' && <p className="mt-3 text-xs text-[var(--muted)]">{t('atlas.noNeighbours')}</p>}

      {p?.loc && (
        <div className="mt-3">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--muted)]">{t('atlas.f.where')}</p>
          <p className="text-sm">{p.loc}</p>
        </div>
      )}

      {sources.length > 0 && <p className="mt-4 text-[11px] text-[var(--muted)]">{t('atlas.sources', { list: sources.join(', ') })}</p>}
    </article>
  );
}

function Rank({ n, what }: { n: number; what: string }) {
  const { t } = useTranslation();
  if (n > 30) return null;
  return <span className="ms-1 text-[11px] font-bold text-[var(--primary)]">{t('atlas.rank.nth', { n, what })}</span>;
}
