/** Kept free of app imports so it can be unit-tested under the node config. */
export type GlossaryEntries = { term: string; meaning: string }[];
type Glossary = GlossaryEntries;

export interface Part {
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
