/**
 * Stands in for '@/components/Flag' in the Reddit build. Loading ~200 separate flag SVGs one by one from Reddit's
 * asset host was slow, so small flags come from the single flag sprite (one ~75 KB image, preloaded when the app
 * opens). Big flags (the hidden-country reveal) still use the crisp SVG, loaded eagerly.
 */
import { BY_ID } from '@/features/countries/registry';
import { asset } from '@/lib/portal';
import sprite from '@/data/flag-sprite.json';

const SPRITE_URL = asset('flags/sprite.webp');
const INDEX = sprite.index as Record<string, number>;

let preloaded = false;
export function preloadFlags() {
  if (preloaded || typeof Image === 'undefined') return;
  preloaded = true;
  const img = new Image();
  img.src = SPRITE_URL;
}

export function Flag({ id, iso2, className = '', size = 18 }: { id?: string; iso2?: string | null; className?: string; size?: number; eager?: boolean }) {
  const code = (iso2 ?? (id ? BY_ID.get(id)?.iso2 : null))?.toLowerCase();
  const h = Math.round((size * 3) / 4);
  const i = code ? INDEX[code] : undefined;
  const base = `inline-block shrink-0 rounded-[2px] shadow-[0_0_0_1px_var(--line)] ${className}`;
  if (!code) return <span aria-hidden className={`${base} bg-fg/15`} style={{ width: size, height: h }} />;
  if (size > 32 || i === undefined) {
    return <img src={asset(`flags/${code}.svg`)} alt="" aria-hidden width={size} height={h} loading="eager" decoding="async" draggable={false} className={`${base} object-cover`} style={{ width: size, height: h }} />;
  }
  const [cw, ch] = sprite.cell as [number, number];
  const sx = size / cw;
  const sy = h / ch;
  return (
    <span
      aria-hidden
      className={base}
      style={{
        width: size,
        height: h,
        backgroundImage: `url(${SPRITE_URL})`,
        backgroundSize: `${sprite.cols * size}px ${sprite.rows * h}px`,
        backgroundPosition: `-${(i % sprite.cols) * cw * sx}px -${Math.floor(i / sprite.cols) * ch * sy}px`,
      }}
    />
  );
}
