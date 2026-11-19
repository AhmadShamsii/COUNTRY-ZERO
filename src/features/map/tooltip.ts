import { countryName, type Country } from '@/features/countries/registry';

/**
 * Positions a map tooltip (flag + name) next to the pointer. Written with DOM calls so hovering
 * never re-renders React; the name is set with textContent (no HTML injection).
 */
export function showMapTip(el: HTMLElement | null, c: Country | null, point: { x: number; y: number } | undefined, lang: string, extra?: string) {
  if (!el) return;
  if (!c || !point) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  el.replaceChildren();
  if (c.iso2) {
    const img = document.createElement('img');
    img.src = `/flags/${c.iso2.toLowerCase()}.svg`;
    img.alt = '';
    img.width = 20;
    img.height = 15;
    img.className = 'inline-block h-[15px] w-5 rounded-[2px] object-cover';
    el.appendChild(img);
  }
  const name = document.createElement('span');
  name.textContent = countryName(c.id, lang);
  el.appendChild(name);
  if (extra) {
    const x = document.createElement('span');
    x.className = 'text-[10px] font-normal opacity-70';
    x.textContent = extra;
    el.appendChild(x);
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
  'pointer-events-none absolute z-20 flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/10 bg-black/80 px-2.5 py-1.5 text-xs font-semibold text-white shadow-lg';
