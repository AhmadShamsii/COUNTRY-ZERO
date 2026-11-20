/**
 * The compact form of a researched question, as kept in data/library/initial/<category>.json and loaded by the
 * database's research_load(). expandCompact() mirrors public.research_expand_item() exactly.
 *
 *   k   topic key (unique)            s   statement                     d   difficulty 1..4
 *   def definition                    inc inclusion criteria            exc exclusion criteria
 *   x   explanation (optional)        ids answer codes, space-separated (ISO alpha-3)
 *   f   'static' | 'stable' | 'historical' | ['periodic' | 'volatile', data year, update interval in months]
 *   t   temporal scope (default 'current')                              rp  reference period
 *   fw  final round, World (optional) fc  final round, continents (optional)
 *   a   date the sources were read (default 2026-11-20)
 *   e   sources: [name, url, type, 'L' (lists every answer) | 'S' (supports some), excerpt?, codes? (default: all answers)]
 *       The first source is the question's main source; "Org: page" names give the organisation before the colon.
 */
import type { ResearchedEvidence, ResearchedQuestion } from '../build-library-sql';

export type CompactSource = [string, string, ResearchedEvidence['source_type'], 'L' | 'S', string?, string?];
export interface CompactQuestion {
  k: string;
  s: string;
  d: 1 | 2 | 3 | 4;
  def: string;
  inc: string;
  exc: string;
  x?: string;
  ids: string;
  f: 'static' | 'stable' | 'historical' | ['periodic' | 'volatile', number, number];
  t?: 'current' | 'as_of_date' | 'period' | 'ever';
  rp: string;
  fw?: boolean;
  fc?: string[];
  a?: string;
  e: CompactSource[];
}

const codes = (s: string | undefined) => (s ?? '').trim().split(/\s+/).filter(Boolean);

export function expandCompact(c: CompactQuestion): ResearchedQuestion {
  const ids = codes(c.ids);
  const dyn = Array.isArray(c.f);
  return {
    topic_key: c.k,
    statement: c.s,
    difficulty: c.d,
    definition: c.def,
    inclusion_criteria: c.inc,
    exclusion_criteria: c.exc,
    explanation: c.x,
    explicit_country_ids: ids,
    freshness_class: dyn ? (c.f as [ResearchedQuestion['freshness_class'], number, number])[0] : (c.f as ResearchedQuestion['freshness_class']),
    data_reference_year: dyn ? (c.f as unknown[])[1] as number : undefined,
    update_interval_months: dyn ? (c.f as unknown[])[2] as number : undefined,
    temporal_scope: c.t ?? 'current',
    reference_period: c.rp,
    final_world: c.fw ?? false,
    final_continents: c.fc ?? [],
    source_name: c.e[0]?.[0] ?? '',
    source_organization: (c.e[0]?.[0] ?? '').split(':')[0],
    source_url: c.e[0]?.[1] ?? '',
    evidence: c.e.map(([name, url, type, stance, excerpt, list]) => ({
      source_name: name,
      url,
      source_type: type,
      stance: stance === 'L' ? 'lists_all' : 'supports',
      excerpt: excerpt ?? '',
      country_ids: list ? codes(list) : ids,
      accessed_on: c.a ?? '2026-11-20',
    })),
  };
}

/** Full form to compact form (used once to convert the first hand-written files). */
export function toCompact(q: ResearchedQuestion): CompactQuestion {
  const ids = q.explicit_country_ids;
  const same = (a: string[]) => a.length === ids.length && a.every((x) => ids.includes(x));
  const out: CompactQuestion = {
    k: q.topic_key,
    s: q.statement,
    d: q.difficulty,
    def: q.definition,
    inc: q.inclusion_criteria,
    exc: q.exclusion_criteria,
    ...(q.explanation ? { x: q.explanation } : {}),
    ids: ids.join(' '),
    f: ['static', 'stable', 'historical'].includes(q.freshness_class)
      ? (q.freshness_class as 'static')
      : [q.freshness_class as 'periodic', q.data_reference_year ?? 2026, q.update_interval_months ?? 12],
    ...(q.temporal_scope && q.temporal_scope !== 'current' ? { t: q.temporal_scope } : {}),
    rp: q.reference_period,
    ...(q.final_world ? { fw: true } : {}),
    ...((q.final_continents ?? []).length ? { fc: q.final_continents } : {}),
    e: q.evidence.map((e) => {
      const s: CompactSource = [e.source_name, e.url, e.source_type, e.stance === 'lists_all' ? 'L' : 'S'];
      if (e.excerpt || !same(e.country_ids)) s.push(e.excerpt ?? '');
      if (!same(e.country_ids)) s.push(e.country_ids.join(' '));
      return s;
    }),
  };
  return out;
}
