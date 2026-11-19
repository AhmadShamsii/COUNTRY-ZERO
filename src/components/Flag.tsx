import { BY_ID } from '@/features/countries/registry';

/**
 * Real flag image (SVG from the flag-icons package, copied to /flags by scripts/copy-flags.mjs).
 * Emoji flags are not used because Windows does not render them.
 */
export function Flag({ id, iso2, className = '', size = 18 }: { id?: string; iso2?: string | null; className?: string; size?: number }) {
  const code = (iso2 ?? (id ? BY_ID.get(id)?.iso2 : null))?.toLowerCase();
  const h = Math.round((size * 3) / 4);
  if (!code) return <span aria-hidden className={`inline-block shrink-0 rounded-[2px] bg-white/15 ${className}`} style={{ width: size, height: h }} />;
  return (
    <img
      src={`/flags/${code}.svg`}
      alt=""
      aria-hidden
      width={size}
      height={h}
      loading="lazy"
      decoding="async"
      draggable={false}
      className={`inline-block shrink-0 rounded-[2px] object-cover shadow-[0_0_0_1px_rgba(255,255,255,0.12)] ${className}`}
      style={{ width: size, height: h }}
    />
  );
}
