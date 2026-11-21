import { Fragment, useMemo, useState } from 'react';
import type { Glossary } from '@/services/api';
import { splitGlossary } from './glossary';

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
