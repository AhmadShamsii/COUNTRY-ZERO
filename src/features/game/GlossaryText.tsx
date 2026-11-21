import { Fragment, useMemo, useState } from 'react';
import type { Glossary } from '@/services/api';

interface Part {
  text: string;
  entry?: Glossary[number];
}

/** Splits text into plain parts and the first occurrence of each glossary term (case-insensitive, longest terms first). */
export function splitGlossary(text: string, glossary: Glossary | undefined): Part[] {
  const entries = (glossary ?? []).filter((g) => g.term.trim().length > 1).sort((a, b) => b.term.length - a.term.length);
  if (!text || entries.length === 0) return [{ text }];
  const lower = text.toLowerCase();
  const hits: { start: number; end: number; entry: Glossary[number] }[] = [];
  for (const entry of entries) {
    const t = entry.term.trim().toLowerCase();
    let from = 0;
    while (from <= lower.length) {
      const at = lower.indexOf(t, from);
      if (at < 0) break;
      const end = at + t.length;
      if (!hits.some((h) => at < h.end && end > h.start)) {
        hits.push({ start: at, end, entry });
        break;
      }
      from = at + 1;
    }
  }
  hits.sort((a, b) => a.start - b.start);
  const parts: Part[] = [];
  let pos = 0;
  for (const h of hits) {
    if (h.start > pos) parts.push({ text: text.slice(pos, h.start) });
    parts.push({ text: text.slice(h.start, h.end), entry: h.entry });
    pos = h.end;
  }
  if (pos < text.length) parts.push({ text: text.slice(pos) });
  return parts;
}

/**
 * Text with hard words underlined. Tapping (or pressing Enter on) a word shows its one-sentence meaning
 * underneath; tapping it again hides it.
 */
export function GlossaryText({ text, glossary, className }: { text: string; glossary: Glossary | undefined; className?: string }) {
  const parts = useMemo(() => splitGlossary(text, glossary), [text, glossary]);
  const [open, setOpen] = useState<string | null>(null);
  const active = parts.find((p) => p.entry && p.entry.term === open)?.entry;
  return (
    <>
      <span className={className}>
        {parts.map((p, i) =>
          p.entry ? (
            <button
              key={i}
              type="button"
              className="cursor-help underline decoration-[var(--primary)] decoration-dotted decoration-2 underline-offset-4 hover:decoration-solid focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              aria-expanded={open === p.entry.term}
              onClick={(e) => {
                e.stopPropagation();
                setOpen((cur) => (cur === p.entry!.term ? null : p.entry!.term));
              }}
              data-testid="glossary-term"
            >
              {p.text}
            </button>
          ) : (
            <Fragment key={i}>{p.text}</Fragment>
          ),
        )}
      </span>
      {active && (
        <span
          role="note"
          className="mt-2 block rounded-xl bg-[var(--primary)]/10 px-3 py-2 font-sans text-sm font-medium leading-snug text-[var(--text)]"
          data-testid="glossary-meaning"
        >
          <b>{active.term}:</b> {active.meaning}
        </span>
      )}
    </>
  );
}
