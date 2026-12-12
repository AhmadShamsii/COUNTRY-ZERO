import { memo, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useGameStore } from '@/store/gameStore';
import { type Country } from '@/features/countries/registry';
import { preloadFlagSprite, showMapTip, TIP_CLASS } from './tooltip';
import { MapController, PALETTES, webglSupported } from './MapController';
import { useTheme } from '@/lib/theme';
import { useMapStatus, type MapStatus } from './mapStatus';
import { assetUrl } from '@/lib/portal';

/** Module-level instance so the map survives round transitions without remounting. */
export const mapController = new MapController();

declare global {
  interface Window {
    __czMap?: { project: (id: string) => { x: number; y: number } | null; ready: () => Promise<void> };
  }
}

interface Props {
  onDisabled: (c: Country) => void;
}

function WorldMapImpl({ onDisabled }: Props) {
  const { t, i18n } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [status, setStatusLocal] = useState<MapStatus>(() => (webglSupported() ? 'loading' : 'unsupported'));
  const [attemptNo, setAttemptNo] = useState(0);
  const setStatus = (s: MapStatus) => {
    setStatusLocal(s);
    useMapStatus.getState().set(s);
  };
  useEffect(() => {
    useMapStatus.getState().set(status);
    return () => useMapStatus.getState().set('loading');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const langRef = useRef(i18n.language);
  langRef.current = i18n.language;
  const tipNotPlayable = useRef('');
  tipNotPlayable.current = t('map.legend.disabled');
  const tipEliminated = useRef('');
  tipEliminated.current = t('map.legend.eliminated');
  const onDisabledRef = useRef(onDisabled);
  onDisabledRef.current = onDisabled;

  useEffect(() => {
    if (!webglSupported() || !ref.current) return;
    preloadFlagSprite();
    const ctl = mapController;
    let cancelled = false;
    const tilesUrl = assetUrl('map/world.pmtiles');
    ctl
      .mount(ref.current, tilesUrl, {
        onCountryClick: (c) => {
          const s = useGameStore.getState();
          if (s.active.has(c.id)) s.toggle(c.id);
        },
        onDisabledClick: (c) => onDisabledRef.current(c),
        onHover: (c, point) => {
          const s = useGameStore.getState();
          // Countries outside this challenge (continent mode) get no tooltip.
          if (c && c.playable && s.pool && !s.pool.has(c.id)) return showMapTip(tipRef.current, null, undefined, langRef.current);
          const extra = c && !c.playable ? tipNotPlayable.current : c && s.eliminated.has(c.id) ? tipEliminated.current : undefined;
          showMapTip(tipRef.current, c, point, langRef.current, extra);
        },
      }, useTheme.getState().theme)
      .then(() => {
        if (cancelled) return;
        const s = useGameStore.getState();
        ctl.syncAll({ pool: s.pool, eliminated: s.eliminated, selected: s.selected, winner: s.attempt?.hidden_country_id });
        if (s.pool) ctl.fitToIds(s.pool);
        setStatus('ready');
      })
      .catch(() => !cancelled && setStatus('error'));

    if (import.meta.env.VITE_E2E_HOOKS === '1') {
      window.__czMap = { project: (id) => ctl.project(id), ready: () => ctl.whenReady() };
    }

    // Push store changes to the map as minimal feature-state diffs.
    const unsub = useGameStore.subscribe((s, prev) => {
      if (s.selected !== prev.selected) {
        for (const id of s.selected) if (!prev.selected.has(id)) ctl.setById(id, { sel: true });
        for (const id of prev.selected) if (!s.selected.has(id)) ctl.setById(id, { sel: false });
      }
      if (s.attempt?.id !== prev.attempt?.id || s.pool !== prev.pool) {
        ctl.syncAll({ pool: s.pool, eliminated: s.eliminated, selected: s.selected, winner: s.attempt?.hidden_country_id });
        if (s.pool && s.pool !== prev.pool) ctl.fitToIds(s.pool, true);
      }
      if (s.lastOutcome && s.lastOutcome !== prev.lastOutcome) {
        const o = s.lastOutcome;
        for (const id of o.correct) ctl.setById(id, { rev: 'c', sel: false });
        for (const id of o.missed) ctl.setById(id, { rev: 'm' });
        for (const id of o.incorrect) ctl.setById(id, { rev: 'i', sel: false });
      }
      if (s.phase !== prev.phase && prev.phase === 'review') {
        // Review finished: matching countries become eliminated, marks cleared.
        const o = prev.lastOutcome;
        if (o) {
          for (const id of [...o.correct, ...o.missed]) ctl.setById(id, { rev: '', elim: true, sel: false });
          for (const id of o.incorrect) ctl.setById(id, { rev: '', sel: false });
        }
        if (s.phase === 'finished' && s.attempt?.hidden_country_id) ctl.setById(s.attempt.hidden_country_id, { win: true });
      }
      if (s.focusId && s.focusId !== prev.focusId) ctl.focusCountry(s.focusId);
    });

    // Theme changes repaint the existing map in place (no new map, no tile reload).
    const unsubTheme = useTheme.subscribe((s) => ctl.setTheme(s.theme));

    const ro = new ResizeObserver(() => ctl.resize());
    ro.observe(ref.current);
    return () => {
      cancelled = true;
      unsub();
      unsubTheme();
      ro.disconnect();
      ctl.destroy();
      delete window.__czMap;
    };
  }, [attemptNo]);

  const retry = () => {
    setStatus('loading');
    setAttemptNo((n) => n + 1);
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[var(--ocean)]" data-testid="map-shell">
      {status !== 'unsupported' && (
        <div
          ref={ref}
          className="absolute inset-0"
          // Inline so MapLibre's unlayered `.maplibregl-map { position: relative }` cannot override it.
          style={{ position: 'absolute', inset: 0 }}
          role="application"
          aria-label={t('game.listTitle')}
          data-testid="world-map"
          data-map-status={status}
        />
      )}
      <div ref={tipRef} hidden className={TIP_CLASS} style={{ left: 0, top: 0 }} aria-hidden data-testid="map-tooltip" />
      {status === 'loading' && (
        <div className="absolute inset-0 grid place-items-center" role="status" aria-live="polite">
          <div className="flex items-center gap-3 rounded-full bg-[var(--panel)] px-4 py-2 text-sm text-[var(--muted)]">
            <span className="cz-spinner" aria-hidden />
            {t('game.mapLoading')}
          </div>
        </div>
      )}
      {(status === 'error' || status === 'unsupported') && (
        <div className="absolute inset-0 grid place-items-center p-6 text-center" role="alert">
          <div className="max-w-sm rounded-xl bg-[var(--panel)] p-4 text-sm text-[var(--text)]">
            <p>{status === 'error' ? t('game.mapUnavailable') : t('game.mapUnsupported')}</p>
            {status === 'error' && (
              <button type="button" onClick={retry} className="mt-3 rounded-lg bg-[var(--primary)] px-4 py-2 font-bold text-[var(--primary-ink)]" data-testid="map-retry">
                {t('common.retry')}
              </button>
            )}
          </div>
        </div>
      )}
      {status === 'ready' && (
        <div className="absolute bottom-20 end-2 z-10 flex flex-col gap-1 sm:bottom-24 sm:end-3">
          <MapButton label={t('map.zoomIn')} onClick={() => mapController.zoomBy(1)}>+</MapButton>
          <MapButton label={t('map.zoomOut')} onClick={() => mapController.zoomBy(-1)}>−</MapButton>
          <MapButton label={t('map.resetView')} onClick={() => mapController.resetView()}>⟲</MapButton>
        </div>
      )}
      <Legend />
    </div>
  );
}

function MapButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid h-8 w-8 place-items-center rounded-lg border border-fg/10 bg-[var(--panel)] text-base sm:h-9 sm:w-9 sm:text-lg font-bold text-[var(--text)] shadow-lg hover:bg-fg/10 focus-visible:outline-2 focus-visible:outline-[var(--primary)]">
      {children}
    </button>
  );
}

function Legend() {
  const { t } = useTranslation();
  const P = PALETTES[useTheme((s) => s.theme)];
  const items: [string, string][] = [
    [P.land[0], t('map.legend.active')],
    [P.selected, t('map.legend.selected')],
    [P.eliminated, t('map.legend.eliminated')],
    [`repeating-linear-gradient(45deg,${P.hatch[0]} 0 2px,${P.hatch[1]} 2px 6px)`, t('map.legend.disabled')],
  ];
  return (
    <ul className="absolute bottom-3 start-3 z-10 hidden gap-3 rounded-lg bg-[var(--panel)] px-3 py-2 text-[11px] text-[var(--muted)] 2xl:flex" aria-label="Legend">
      {items.map(([bg, label]) => (
        <li key={label} className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-sm" style={{ background: bg }} aria-hidden />
          {label}
        </li>
      ))}
    </ul>
  );
}

export const WorldMap = memo(WorldMapImpl);
