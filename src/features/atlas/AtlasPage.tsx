import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { BY_ID, COUNTRIES, countryName, matchesQuery, normalizeSearch, type Country } from '@/features/countries/registry';
import { MapController, webglSupported, type MapProjection } from '@/features/map/MapController';

const PROJ_KEY = 'cz.atlas.projection';
import { preloadFlagSprite, showMapTip, TIP_CLASS } from '@/features/map/tooltip';
import { useTheme } from '@/lib/theme';
import { sfx } from '@/lib/audio';
import { assetUrl } from '@/lib/portal';
import { startAtlasTracking } from '@/lib/analytics';
import { useAuth } from '@/features/auth/AuthProvider';
import { Flag } from '@/components/Flag';
import { atlasApi, ATLAS_TOTAL, FILTERS, loadAtlas, matchesFilter, placeBySlug, slugOf, useExplored, type AtlasFilter } from './atlasData';
import { PlaceCard } from './PlaceCard';

/**
 * "Learn about countries": every place on the game map (countries, territories, disputed areas).
 * Tap the map or search, and the place pops out into a card (Ahmad 2026-12-16).
 */
export default function AtlasPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const nav = useNavigate();
  const { slug } = useParams();
  const selected = placeBySlug(slug);
  const atlas = useQuery({ queryKey: ['atlas-data'], queryFn: loadAtlas, staleTime: Infinity });
  const explored = useExplored((s) => s.ids);
  const { session } = useAuth();
  const qc = useQueryClient();
  // The last place unlocks Cartographer: refresh badges so its popup shows.
  const afterExplore = (n: number) => {
    if (n >= ATLAS_TOTAL) void qc.invalidateQueries({ queryKey: ['achievements'] });
  };
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<AtlasFilter>('all');
  const [listOpen, setListOpen] = useState(false);
  // On phones the panel starts folded to a slim bar so the globe has the screen (Ahmad 2026-12-16).
  const [panelOpen, setPanelOpen] = useState(() => typeof window === 'undefined' || !window.matchMedia?.('(max-width: 639px)').matches);

  const pick = (c: Country) => {
    setListOpen(false);
    nav(`/atlas/${slugOf(c)}`, { replace: !!selected });
  };
  const close = () => {
    sfx('modalClose');
    nav('/atlas', { replace: true });
  };

  // Visits and time spent, for the admin dashboard.
  useEffect(() => startAtlasTracking(), []);

  // Title and description for search engines and shared links.
  useEffect(() => {
    const prev = document.title;
    document.title = selected ? t('atlas.docTitlePlace', { name: countryName(selected.id, lang) }) : t('atlas.docTitle');
    return () => {
      document.title = prev;
    };
  }, [selected, lang, t]);

  // Opening a place counts it as explored (kept in this browser, and on the account when signed in).
  useEffect(() => {
    if (!selected) return;
    const fresh = useExplored.getState().add(selected.id);
    // A new place gets the bright "correct" chime, one seen before a softer reveal.
    sfx(fresh ? 'correct' : 'reveal');
    if (fresh) {
      if (session) atlasApi.explore([selected.id]).then(afterExplore).catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, session]);
  // Once per visit: merge what the account and this browser explored.
  const synced = useRef(false);
  useEffect(() => {
    if (!session || synced.current) return;
    synced.current = true;
    atlasApi
      .mine()
      .then((mine) => {
        useExplored.getState().merge(mine);
        const missing = [...useExplored.getState().ids].filter((id) => !mine.includes(id));
        if (missing.length) return atlasApi.explore(missing.slice(0, 300)).then(afterExplore);
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  const results = useMemo(() => {
    const q = normalizeSearch(query);
    return COUNTRIES.filter((c) => matchesFilter(c, filter) && matchesQuery(c, q)).sort((a, b) =>
      countryName(a.id, lang).localeCompare(countryName(b.id, lang), lang),
    );
  }, [query, filter, lang]);

  const random = () => {
    const left = COUNTRIES.filter((c) => !explored.has(c.id));
    const pool = left.length ? left : COUNTRIES;
    pick(pool[Math.floor(Math.random() * pool.length)]);
  };

  const pct = Math.round((explored.size / ATLAS_TOTAL) * 100);
  return (
    <div className="relative flex min-h-0 flex-1" data-testid="atlas-page">
      <AtlasMap selected={selected?.id ?? null} explored={explored} onPick={pick} lang={lang} />

      {/* Search panel */}
      <section className="absolute inset-x-2 top-2 z-20 sm:inset-x-auto sm:start-3 sm:top-3 sm:w-80" aria-label={t('atlas.title')}>
        <div className={clsx('rounded-2xl border border-fg/10 bg-[var(--panel-solid)] shadow-xl', panelOpen ? 'p-3' : 'px-3 py-2')}>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setPanelOpen((o) => !o)}
              aria-expanded={panelOpen}
              aria-controls="atlas-panel-body"
              className="flex min-w-0 items-center gap-2 text-start"
              data-testid="atlas-panel-toggle"
            >
              <h1 className="font-game text-lg font-black leading-none">{t('atlas.title')}</h1>
              {!panelOpen && <span className="text-xs font-bold text-[var(--muted)]">{explored.size}/{ATLAS_TOTAL}</span>}
              <span aria-hidden className={clsx('text-xs text-[var(--muted)] transition-transform', panelOpen && 'rotate-180')}>▼</span>
              <span className="sr-only">{panelOpen ? t('atlas.collapse') : t('atlas.expand')}</span>
            </button>
            <div className="flex shrink-0 items-center gap-1">
              {!panelOpen && (
                <button
                  type="button"
                  onClick={() => {
                    setPanelOpen(true);
                    setListOpen(true);
                    window.requestAnimationFrame(() => document.querySelector<HTMLInputElement>('[data-testid=atlas-search]')?.focus());
                  }}
                  aria-label={t('atlas.search')}
                  className="grid h-7 w-7 place-items-center rounded-full bg-[var(--chip)] text-sm hover:bg-fg/10"
                  data-testid="atlas-search-open"
                >
                  🔍
                </button>
              )}
              <button type="button" onClick={random} className="rounded-full bg-[var(--chip)] px-3 py-1 text-xs font-bold hover:bg-fg/10" data-testid="atlas-random">
                🎲 {t('atlas.random')}
              </button>
            </div>
          </div>
          {panelOpen && (
          <div id="atlas-panel-body">
          <div className="mt-2" data-testid="atlas-progress">
            <div className="flex justify-between text-[11px] font-bold text-[var(--muted)]">
              <span>{t('atlas.explored', { done: explored.size, total: ATLAS_TOTAL })}</span>
              <span>{pct}%</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--chip)]">
              <div className="h-full rounded-full bg-[var(--primary)] transition-[width] duration-500" style={{ width: `${pct}%` }} />
            </div>
          </div>
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setListOpen(true);
            }}
            onFocus={() => setListOpen(true)}
            placeholder={t('atlas.search')}
            aria-label={t('atlas.search')}
            className="mt-2 w-full rounded-xl border border-fg/15 bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
            data-testid="atlas-search"
          />
          <div className="mt-2 flex gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none]" role="group" aria-label={t('atlas.filter')}>
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => {
                  setFilter(f);
                  setListOpen(f !== 'all' || !!query);
                }}
                className={clsx(
                  'shrink-0 rounded-full px-2.5 py-1 text-xs font-bold',
                  filter === f ? 'bg-[var(--primary)] text-[var(--primary-ink)]' : 'bg-[var(--chip)] hover:bg-fg/10',
                )}
                data-testid={`atlas-filter-${f}`}
              >
                {t(`atlas.filters.${f}`)}
              </button>
            ))}
          </div>
          {listOpen && (
            <ul className="mt-2 max-h-[38vh] overflow-y-auto rounded-xl bg-[var(--bg)] p-1 sm:max-h-[50vh]" data-testid="atlas-results">
              {results.length === 0 && <li className="px-2 py-2 text-sm text-[var(--muted)]">{t('atlas.noResults')}</li>}
              {results.slice(0, 80).map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => pick(c)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-sm hover:bg-fg/10">
                    <Flag iso2={c.iso2} size={20} />
                    <span className="flex-1 truncate">{countryName(c.id, lang)}</span>
                    {explored.has(c.id) && <span className="text-xs text-[var(--primary)]" aria-label={t('atlas.seen')}>✓</span>}
                  </button>
                </li>
              ))}
              <li>
                <button type="button" onClick={() => setListOpen(false)} className="w-full px-2 py-1 text-center text-xs font-bold text-[var(--muted)]">
                  {t('atlas.hideList')}
                </button>
              </li>
            </ul>
          )}
          {!listOpen && !selected && <p className="mt-2 text-xs text-[var(--muted)]">{t('atlas.hint')}</p>}
          </div>
          )}
        </div>
      </section>

      {selected && (
        <PlaceCard
          key={selected.id}
          country={selected}
          place={atlas.data?.[selected.id]}
          atlas={atlas.data}
          loading={atlas.isLoading}
          onClose={close}
          onPick={(id) => {
            const c = BY_ID.get(id);
            if (c) pick(c);
          }}
        />
      )}
    </div>
  );
}

/** The game's map in atlas mode: every place can be tapped, explored places are tinted. */
function AtlasMap({ selected, explored, onPick, lang }: { selected: string | null; explored: Set<string>; onPick: (c: Country) => void; lang: string }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const ctl = useRef<MapController | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(!webglSupported());
  // Bumped by the Retry button: mounts a fresh map.
  const [attempt, setAttempt] = useState(0);
  // Globe by default, flat map on request (Ahmad 2026-12-16); the choice is kept on this device.
  const [projection, setProjection] = useState<MapProjection>(() => {
    try {
      return localStorage.getItem(PROJ_KEY) === 'mercator' ? 'mercator' : 'globe';
    } catch {
      return 'globe';
    }
  });
  const projRef = useRef(projection);
  projRef.current = projection;
  const switchProjection = () => {
    const next: MapProjection = projection === 'globe' ? 'mercator' : 'globe';
    setProjection(next);
    ctl.current?.setProjection(next);
    try {
      localStorage.setItem(PROJ_KEY, next);
    } catch {
      /* not saved */
    }
  };
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const langRef = useRef(lang);
  langRef.current = lang;

  useEffect(() => {
    if (!webglSupported() || !ref.current) return;
    preloadFlagSprite();
    const map = new MapController();
    map.setProjection(projRef.current);
    ctl.current = map;
    let cancelled = false;
    let loaded = false;
    // A dialog closed by the navigation that brought us here (the results card) can leave the page
    // locked for a moment; make sure the map can take pointer events and has its real size.
    document.body.style.removeProperty('pointer-events');
    const fit = [60, 300, 900].map((ms) => window.setTimeout(() => !cancelled && map.resize(), ms));
    // If the map has not loaded after a while, offer a retry instead of an empty sea.
    const watchdog = window.setTimeout(() => !cancelled && !loaded && setFailed(true), 12_000);
    map
      .mount(
        ref.current,
        assetUrl('map/world.pmtiles'),
        {
          onCountryClick: (c) => pickRef.current(c),
          onDisabledClick: (c) => pickRef.current(c),
          onHover: (c, point) => showMapTip(tipRef.current, c, point, langRef.current),
        },
        useTheme.getState().theme,
      )
      .then(() => {
        loaded = true;
        if (cancelled) return;
        window.clearTimeout(watchdog);
        map.resize();
        setReady(true);
      })
      .catch(() => !cancelled && setFailed(true));
    const unsubTheme = useTheme.subscribe((s) => map.setTheme(s.theme));
    const ro = new ResizeObserver(() => map.resize());
    ro.observe(ref.current);
    return () => {
      cancelled = true;
      fit.forEach((id) => window.clearTimeout(id));
      window.clearTimeout(watchdog);
      unsubTheme();
      ro.disconnect();
      map.destroy();
      ctl.current = null;
      painted.current = new Set();
      prevSel.current = null;
    };
  }, [attempt]);

  // Explored places turn green.
  const painted = useRef(new Set<string>());
  useEffect(() => {
    const map = ctl.current;
    if (!ready || !map) return;
    for (const id of explored) if (!painted.current.has(id)) map.setById(id, { rev: 'c' });
    painted.current = new Set(explored);
  }, [explored, ready]);

  // The open place is outlined and framed.
  const prevSel = useRef<string | null>(null);
  useEffect(() => {
    const map = ctl.current;
    if (!ready || !map) return;
    if (prevSel.current) map.setById(prevSel.current, { sel: false });
    if (selected) {
      map.setById(selected, { sel: true });
      map.focusCountry(selected);
    }
    prevSel.current = selected;
  }, [selected, ready]);

  return (
    <div className={clsx('relative h-full min-h-[60vh] w-full flex-1 overflow-hidden transition-colors duration-500', projection === 'globe' ? 'bg-[radial-gradient(ellipse_at_center,#1d3557_0%,#0b1626_70%)]' : 'bg-[var(--ocean)]')}>
      {!failed && <div key={attempt} ref={ref} style={{ position: 'absolute', inset: 0 }} role="application" aria-label={t('atlas.mapLabel')} data-testid="atlas-map" />}
      <div ref={tipRef} hidden className={TIP_CLASS} style={{ left: 0, top: 0 }} aria-hidden />
      {failed && (
        <p className="absolute inset-0 grid place-items-center p-6 pt-48 text-center text-sm text-[var(--muted)]" role="status">
          <span>
            {t('atlas.noMap')}
            {webglSupported() && (
              <button
                type="button"
                className="mt-3 block w-full font-bold text-[var(--primary)] underline"
                onClick={() => {
                  setReady(false);
                  setFailed(false);
                  setAttempt((n) => n + 1);
                }}
                data-testid="atlas-map-retry"
              >
                {t('common.retry')}
              </button>
            )}
          </span>
        </p>
      )}
      {ready && (
        <div className="absolute bottom-4 end-2 z-10 flex flex-col gap-1 sm:end-3">
          <button
            type="button"
            onClick={switchProjection}
            aria-label={projection === 'globe' ? t('atlas.flatView') : t('atlas.globeView')}
            title={projection === 'globe' ? t('atlas.flatView') : t('atlas.globeView')}
            className="mb-1 grid h-9 w-9 place-items-center rounded-lg border border-fg/10 bg-[var(--panel)] text-lg shadow-lg hover:bg-fg/10"
            data-testid="atlas-projection"
          >
            <span aria-hidden>{projection === 'globe' ? '🗺️' : '🌍'}</span>
          </button>
          {(
            [
              ['+', t('map.zoomIn'), () => ctl.current?.zoomBy(1)],
              ['−', t('map.zoomOut'), () => ctl.current?.zoomBy(-1)],
              ['⟲', t('map.resetView'), () => ctl.current?.resetView()],
            ] as const
          ).map(([sym, label, fn]) => (
            <button key={label} type="button" aria-label={label} title={label} onClick={fn} className="grid h-9 w-9 place-items-center rounded-lg border border-fg/10 bg-[var(--panel)] text-lg font-bold shadow-lg hover:bg-fg/10">
              {sym}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
