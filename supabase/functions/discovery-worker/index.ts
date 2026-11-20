// Supabase Edge Function: question research and batch discovery jobs (admin only, or the cron secret).
//
//   POST { action: "research", text }         Add Question > "Enter a question or topic": creates a one-item job and
//                                              researches it now. Returns { job_id, item, question_id? }.
//   POST { action: "process", job_id?, limit? } Works through due job items (at most 5 per call, ~110 s budget).
//
// The AI (Claude, with web search and web fetch) only PROPOSES: wording, a rule over the game's cited datasets, or
// countries with a source URL and a quoted sentence. The server then checks each quoted sentence on the live page
// (supabase/functions/_shared/research.ts). Candidates are stored for review; nothing is verified or published here.
//
// Secrets: ANTHROPIC_API_KEY (required), DISCOVERY_CRON_SECRET (optional, for scheduled runs).
// Limits come from game_config: discovery_daily_item_limit, discovery_max_batch_size, discovery_max_active_jobs.
// Deploy: supabase functions deploy discovery-worker
import Anthropic from 'npm:@anthropic-ai/sdk';
import { zodOutputFormat } from 'npm:@anthropic-ai/sdk/helpers/zod';
import { z } from 'npm:zod';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { OPERATORS, processItem, SOURCE_TYPES, type AiPlan, type AttributeInfo, type JobItem, type JobStore, type RegistryEntry, type Researcher } from '../_shared/research.ts';

const MODEL = 'claude-opus-5-5';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const URL_ = Deno.env.get('SUPABASE_URL')!;
const service = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const Plan = z.object({
  kind: z.enum(['dataset_rule', 'evidence_set', 'not_suitable']),
  statement: z.string().describe('"Eliminate countries that ..." under 200 characters, unambiguous.'),
  definition: z.string(),
  inclusion_criteria: z.string(),
  exclusion_criteria: z.string(),
  temporal_scope: z.enum(['current', 'as_of_date', 'period', 'ever']),
  reference_period: z.string(),
  category_group: z.string(),
  difficulty: z.number().int(),
  rule: z.object({ attribute: z.string(), operator: z.enum(OPERATORS), value: z.union([z.number(), z.string()]).nullable() }).nullable(),
  countries: z.array(z.object({ name: z.string(), source_url: z.string(), excerpt: z.string().describe('A sentence copied word for word from that page that shows this country qualifies.') })),
  sources: z.array(z.object({ name: z.string(), url: z.string(), source_type: z.enum(SOURCE_TYPES) })),
  ambiguities: z.array(z.string()),
  reason_not_suitable: z.string().nullable(),
});
const Topics = z.object({ topics: z.array(z.string()) });

const SYSTEM = `You research questions for Country Zero, a geography elimination game. Each question eliminates the
countries that match a precise, verifiable definition. You PROPOSE; a server and a human verify.
- If the request can be answered from one of the game's own dataset attributes (listed), return kind "dataset_rule" with
  that attribute, an operator and a value. Do not list countries for dataset rules: the database computes them.
- Otherwise return kind "evidence_set": use web search and web fetch to find authoritative pages (international
  organisations, governments, official sports bodies, official company or event pages). For every country that qualifies,
  give the page URL and copy, word for word, a sentence from that page that names the country and shows it qualifies.
  The server will look for that exact sentence on the page; paraphrases are rejected. Never invent URLs or quotes.
- List only UN member or observer states. Note any doubt (disputed status, partial membership, dates) in ambiguities.
- Use kind "not_suitable" when the topic cannot be made precise and verifiable, depends on spelling of names, or would
  reveal answers too easily; explain why in reason_not_suitable.
- Prefer topics beyond population and GDP; difficulty is 1 (familiar) to 5 (specialist).`;

function anthropicResearcher(): Researcher {
  const client = new Anthropic({ timeout: 100_000, maxRetries: 2 });
  async function parseWithTools<T>(format: ReturnType<typeof zodOutputFormat>, user: string, tools: boolean): Promise<T> {
    // deno-lint-ignore no-explicit-any
    const messages: any[] = [{ role: 'user', content: user }];
    for (let i = 0; i < 4; i++) {
      const res = await client.messages.parse({
        model: MODEL,
        max_tokens: 16000,
        system: SYSTEM,
        output_config: { effort: 'medium', format },
        ...(tools
          ? { tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 6 }, { type: 'web_fetch_20260209', name: 'web_fetch', max_uses: 8 }] }
          : {}),
        messages,
      // deno-lint-ignore no-explicit-any
      } as any);
      if (res.stop_reason === 'pause_turn') {
        messages.push({ role: 'assistant', content: res.content });
        continue;
      }
      if (res.stop_reason === 'refusal') throw new Error('ai_refused');
      if (!res.parsed_output) throw new Error('ai_output_invalid');
      return res.parsed_output as T;
    }
    throw new Error('ai_incomplete');
  }
  return {
    model: MODEL,
    plan: (topic, ctx) =>
      parseWithTools<AiPlan>(
        zodOutputFormat(Plan),
        `Request: ${topic}\n\nGame dataset attributes (id: label [unit, period]):\n${ctx.attributes
          .map((a) => `${a.id}: ${a.label} [${a.unit ?? a.value_type}, ${a.reference_period ?? 'n/a'}]`)
          .join('\n')}\n\nAllowed category_group ids: ${ctx.groups.join(', ')}`,
        true,
      ),
    proposeTopics: async (prompt, ctx) =>
      (
        await parseWithTools<{ topics: string[] }>(
          zodOutputFormat(Topics),
          `Propose ${ctx.count} distinct, verifiable question topics for: ${prompt}${ctx.group ? ` (category group: ${ctx.group})` : ''}.\nAvoid these existing questions:\n${ctx.existing.slice(0, 300).join('\n')}`,
          false,
        )
      ).topics.slice(0, ctx.count),
  };
}

const store: JobStore = {
  async job(jobId) {
    const { data, error } = await service.from('discovery_jobs').select('category_group, batch_size').eq('id', jobId).single();
    if (error) throw new Error('job_not_found');
    return data;
  },
  async existingStatements() {
    const { data } = await service.from('questions').select('statement').not('status', 'in', '(rejected,archived)').limit(1000);
    return (data ?? []).map((r: { statement: string }) => r.statement);
  },
  async storeCandidate(itemId, payload) {
    const { data, error } = await service.rpc('discovery_store_candidate', { p_item_id: itemId, p_data: payload });
    if (error) throw new Error(`store_failed: ${error.message}`);
    return data as string;
  },
  async complete(itemId, r) {
    const { data, error } = await service.rpc('discovery_complete_item', {
      p_id: itemId, p_ok: r.ok, p_error: r.error ?? null, p_permanent: !!r.permanent, p_question_id: r.questionId ?? null, p_new_topics: r.newTopics ?? null,
    });
    if (error) throw new Error('complete_failed');
    return data as string;
  },
};

async function context() {
  const [attrs, countries, groups] = await Promise.all([
    service.from('fact_attributes').select('id, label, value_type, unit, reference_period'),
    service.from('countries').select('id, name, aliases, playable'),
    service.from('question_category_groups').select('id'),
  ]);
  return {
    attributes: (attrs.data ?? []) as AttributeInfo[],
    registry: (countries.data ?? []) as RegistryEntry[],
    groups: (groups.data ?? []).map((g: { id: string }) => g.id),
  };
}

async function runItems(items: JobItem[]) {
  const ctx = await context();
  const researcher = anthropicResearcher();
  const started = Date.now();
  const out = [];
  for (const item of items) {
    if (Date.now() - started > 110_000) break; // leave the rest locked items to expire and be retried
    out.push(await processItem(item, store, { researcher, fetchFn: fetch, ...ctx }));
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  const auth = req.headers.get('Authorization') ?? '';
  const asCaller = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const cron = Deno.env.get('DISCOVERY_CRON_SECRET');
  const viaCron = !!cron && req.headers.get('x-cron-secret') === cron;
  if (!viaCron) {
    const { data: isAdmin, error } = await asCaller.rpc('is_admin');
    if (error || isAdmin !== true) return json({ error: 'forbidden' }, 403);
  }
  if (!Deno.env.get('ANTHROPIC_API_KEY')) return json({ error: 'ai_not_configured' }, 503);

  if (body.action === 'research') {
    if (viaCron) return json({ error: 'forbidden' }, 403);
    const { data: jobId, error } = await asCaller.rpc('admin_create_discovery_job', { p_kind: 'single', p_prompt: String(body.text ?? ''), p_group: null, p_batch_size: 1 });
    if (error) return json({ error: /too_many_active_jobs|prompt_invalid/.exec(error.message)?.[0] ?? 'job_failed' }, 400);
    const { data: items, error: claimErr } = await service.rpc('discovery_claim_items', { p_limit: 1, p_job_id: jobId });
    if (claimErr) return json({ error: 'claim_failed' }, 500);
    if (!items?.length) return json({ job_id: jobId, error: 'daily_limit_reached' }, 429);
    const [r] = await runItems(items as JobItem[]);
    return json({ job_id: jobId, item: r });
  }
  if (body.action === 'process') {
    const limit = Math.min(5, Math.max(1, Number(body.limit) || 3));
    const { data: items, error } = await service.rpc('discovery_claim_items', { p_limit: limit, p_job_id: body.job_id ?? null });
    if (error) return json({ error: 'claim_failed' }, 500);
    return json({ processed: await runItems((items ?? []) as JobItem[]) });
  }
  return json({ error: 'bad_request' }, 400);
});
