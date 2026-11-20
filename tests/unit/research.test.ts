import { describe, expect, it } from 'vitest';
import { excerptFound, fetchSource, htmlToText, PermanentError, researchTopic, resolveName, safeUrl, type AiPlan, type Researcher } from '../../supabase/functions/_shared/research';

const registry = [
  { id: 'FRA', name: 'France', aliases: ['French Republic'], playable: true },
  { id: 'DEU', name: 'Germany', aliases: ['Deutschland'], playable: true },
  { id: 'ITA', name: 'Italy', aliases: [], playable: true },
  { id: 'ESP', name: 'Spain', aliases: [], playable: true },
];
const attributes = [{ id: 'population', label: 'Population', value_type: 'number', unit: 'people', reference_period: '2025' }];
const groups = ['sports', 'other'];
const base: Omit<AiPlan, 'kind'> = {
  statement: 'Eliminate countries that have hosted the Example Games.',
  definition: 'Hosted at least one edition.',
  inclusion_criteria: '',
  exclusion_criteria: '',
  temporal_scope: 'ever',
  reference_period: '1990–2026',
  category_group: 'sports',
  difficulty: 3,
  ambiguities: [],
};
const researcher = (plan: AiPlan): Researcher => ({ model: 'test-model', plan: async () => plan, proposeTopics: async () => [] });
const PAGE = '<html><body><script>var x="Spain hosted";</script><h1>Hosts</h1><p>The 1998 Games were hosted by France in Paris.</p><p>Germany hosted the Games in 2006 &amp; again in 2014.</p></body></html>';
const fetchFn = (async (url: string) => {
  if (url.includes('hosts')) return new Response(PAGE, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
  return new Response('gone', { status: 404, headers: { 'content-type': 'text/plain' } });
}) as unknown as typeof fetch;

describe('RES question research', () => {
  it('RES-01 only countries whose quoted sentence is on the live page and names them become answers', async () => {
    const plan: AiPlan = {
      ...base,
      kind: 'evidence_set',
      countries: [
        { name: 'France', source_url: 'https://example.org/hosts', excerpt: 'The 1998 Games were hosted by France in Paris.' },
        { name: 'Deutschland', source_url: 'https://example.org/hosts', excerpt: 'Germany hosted the Games in 2006 & again in 2014.' },
        { name: 'Italy', source_url: 'https://example.org/hosts', excerpt: 'Italy hosted the Games in 2010.' }, // not on the page
        { name: 'Spain', source_url: 'https://example.org/missing', excerpt: 'Spain hosted the Games in 1992.' }, // page gone
        { name: 'Atlantis', source_url: 'https://example.org/hosts', excerpt: 'Atlantis hosted nothing at all.' }, // not a country
        { name: 'Spain', source_url: 'https://example.org/hosts', excerpt: 'The 1998 Games were hosted by France in Paris.' }, // real sentence, wrong country
      ],
      sources: [{ name: 'Example Games official site', url: 'https://example.org/hosts', source_type: 'sports_body' }],
    };
    const c = await researchTopic('countries that hosted the Example Games', { researcher: researcher(plan), fetchFn, registry, attributes, groups });
    expect(c.kind).toBe('evidence_set');
    expect(c.verified_country_ids).toEqual(['DEU', 'FRA']);
    expect(c.unverified_country_ids).toEqual(['ESP', 'ITA']);
    expect(c.evidence.map((e) => [e.country_ids[0], e.check])).toEqual([
      ['FRA', 'found'],
      ['DEU', 'found'],
      ['ITA', 'not_found'],
      ['ESP', 'unavailable'],
      ['ESP', 'not_found'],
    ]);
    expect(c.ai).toMatchObject({ model: 'test-model', unresolved: ['Atlantis'], proposed_count: 6, verified_count: 2 });
    expect(c.source_name).toBe('Example Games official site');
  });

  it('RES-02 dataset rules are passed to the database to resolve; unknown attributes and unsuitable topics are refused', async () => {
    const ok = await researchTopic('more than 30 million people', {
      researcher: researcher({ ...base, kind: 'dataset_rule', rule: { attribute: 'population', operator: 'gt', value: '30000000' } }),
      fetchFn, registry, attributes, groups,
    });
    expect(ok).toMatchObject({ kind: 'dataset_rule', rule: { attribute: 'population', operator: 'gt', value: 30_000_000 }, reference_period: '2025', verified_country_ids: [] });
    await expect(researchTopic('x', { researcher: researcher({ ...base, kind: 'dataset_rule', rule: { attribute: 'made_up', operator: 'gt', value: 1 } }), fetchFn, registry, attributes, groups })).rejects.toThrow('attribute_unknown');
    const ns = researchTopic('x', { researcher: researcher({ ...base, kind: 'not_suitable', reason_not_suitable: 'depends on spelling' }), fetchFn, registry, attributes, groups });
    await expect(ns).rejects.toBeInstanceOf(PermanentError);
  });

  it('RES-03 the server never fetches local or non-https addresses', async () => {
    for (const bad of ['http://example.org/a', 'https://localhost/a', 'https://127.0.0.1/a', 'https://[::1]/a', 'https://user:pw@example.org/', 'https://example.org:8443/', 'https://intranet/']) {
      expect(safeUrl(bad), bad).toBeNull();
      expect((await fetchSource(bad, fetchFn)).status).toBe('blocked');
    }
    expect(safeUrl('https://www.fifa.com/en/tournaments')).not.toBeNull();
  });

  it('RES-04 text helpers: page text, excerpt matching and country names', () => {
    expect(htmlToText(PAGE)).not.toContain('var x');
    expect(excerptFound(htmlToText(PAGE), '“Germany hosted the Games in 2006 & again in 2014.”')).toBe(true);
    expect(excerptFound(htmlToText(PAGE), 'hosted')).toBe(false); // too short to prove anything
    expect(resolveName('french republic', registry)).toBe('FRA');
    expect(resolveName('Freedonia', registry)).toBeNull();
  });
});
