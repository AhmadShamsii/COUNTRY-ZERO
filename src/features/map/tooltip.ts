import { countryName, type Country } from '@/features/countries/registry';
import sprite from '@/data/flag-sprite.json';
import { asset } from '@/lib/portal';

/**
 * Map tooltip: the country name first, then its flag. Flags come from one small sprite
 * (public/flags/sprite.webp, ~75 KB, built by scripts/build-flag-sprite.mjs) that is fetched once when
 * a map mounts, so hovering never starts a network request and the flag appears with the name.
 * Written with DOM calls so hovering never re-renders React; text is set with textContent (no HTML injection).
 */
const SPRITE_URL = asset('flags/sprite.webp');
const SHOW_W = 20;
const SHOW_H = 15;
let spriteState: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';

/** Starts loading the flag sprite (idempotent). Called when a map mounts, before the first hover. */
export function preloadFlagSprite() {
  if (spriteState !== 'idle' || typeof Image === 'undefined') return;
  spriteState = 'loading';
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => (spriteState = 'ready');
  img.onerror = () => (spriteState = 'failed');
  img.src = SPRITE_URL;
}

/** A sprite-backed flag element, or a neutral placeholder when the flag is unknown or the sprite failed. */
export function spriteFlag(iso2: string | null | undefined): HTMLElement {
  const el = document.createElement('span');
  el.setAttribute('aria-hidden', 'true');
  el.className = 'inline-block shrink-0 rounded-[2px] ring-1 ring-fg/15';
  el.style.width = `${SHOW_W}px`;
  el.style.height = `${SHOW_H}px`;
  const i = iso2 ? (sprite.index as Record<string, number>)[iso2.toLowerCase()] : undefined;
  if (i === undefined || spriteState === 'failed') {
    el.dataset.flag = 'fallback';
    el.style.background = 'var(--chip)';
    return el;
  }
  const [cw] = sprite.cell;
  const scale = SHOW_W / cw;
  el.dataset.flag = iso2!.toLowerCase();
  el.style.backgroundImage = `url(${SPRITE_URL})`;
  el.style.backgroundSize = `${sprite.cols * SHOW_W}px ${sprite.rows * SHOW_H}px`;
  el.style.backgroundPosition = `-${(i % sprite.cols) * cw * scale}px -${Math.floor(i / sprite.cols) * SHOW_H}px`;
  return el;
}

export function showMapTip(el: HTMLElement | null, c: Country | null, point: { x: number; y: number } | undefined, lang: string, extra?: string) {
  if (!el) return;
  if (!c || !point) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  // Only rebuild the content when the country changes; moving within one country just repositions.
  const key = `${c.id}|${lang}|${extra ?? ''}`;
  if (el.dataset.key !== key) {
    el.dataset.key = key;
    el.replaceChildren();
    const name = document.createElement('span');
    name.dataset.part = 'name';
    name.textContent = countryName(c.id, lang);
    el.appendChild(name);
    el.appendChild(spriteFlag(c.iso2));
    if (extra) {
      const x = document.createElement('span');
      x.className = 'rounded-md bg-fg/10 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--muted)]';
      x.textContent = extra;
      el.appendChild(x);
    }
  }
  const parent = el.parentElement;
  const w = parent?.clientWidth ?? 0;
  const h = parent?.clientHeight ?? 0;
  // Keep the tip inside the map: flip to the other side of the pointer near the edges.
  const left = point.x + 14 + el.offsetWidth > w ? point.x - 14 - el.offsetWidth : point.x + 14;
  const top = point.y + 16 + el.offsetHeight > h ? point.y - 12 - el.offsetHeight : point.y + 16;
  el.style.left = `${Math.max(4, left)}px`;
  el.style.top = `${Math.max(4, top)}px`;
}

export const TIP_CLASS =
  'pointer-events-none absolute z-20 flex items-center gap-2 whitespace-nowrap rounded-xl bg-[var(--panel-solid)] px-3 py-1.5 font-game text-sm font-extrabold text-[var(--text)] shadow-[0_8px_24px_-8px_rgba(10,25,40,0.45)] ring-1 ring-fg/15';
