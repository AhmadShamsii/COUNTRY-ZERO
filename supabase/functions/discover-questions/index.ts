// Supabase Edge Function: AI-assisted question discovery (admin only).
//
// The Anthropic key lives only in the function's secrets (ANTHROPIC_API_KEY); it is never sent to the browser.
// Output is a set of UNVERIFIED suggestions. Nothing is written to the database here: the admin UI stores a
// chosen suggestion as an 'ai_discovered' candidate, which still needs evidence, completeness checks and
// manual approval before it can ever reach players.
//
// Deploy:  supabase functions deploy discover-questions
// Secret:  supabase secrets set ANTHROPIC_API_KEY=...
import Anthropic from 'npm:@anthropic-ai/sdk';
import { zodOutputFormat } from 'npm:@anthropic-ai/sdk/helpers/zod';
import { z } from 'npm:zod';
import { createClient } from 'npm:@supabase/supabase-js@2';

const MODEL = 'claude-opus-5-5';

const Candidate = z.object({
  statement: z.string().describe('Elimination statement, e.g. "Eliminate countries that ...". Under 200 characters.'),
  alternative_wordings: z.array(z.string()),
  category_group: z.string(),
  difficulty: z.number().int(),
  definition: z.string().describe('Exactly what qualifies a country.'),
  inclusion_criteria: z.string(),
  exclusion_criteria: z.string(),
  temporal_scope: z.enum(['current', 'as_of_date', 'period', 'ever']),
  reference_period: z.string(),
  proposed_countries: z.array(z.string()).describe('English short names of countries that may qualify. Unverified.'),
  source_candidates: z.array(z.object({ name: z.string(), url: z.string(), why: z.string() })),
  ambiguities: z.array(z.string()),
  missing_evidence: z.array(z.string()),
  completeness_risks: z.array(z.string()),
});
const Output = z.object({ candidates: z.array(Candidate) });

const SYSTEM = `You help the editor of Country Zero, a geography elimination game, discover new questions.
Each question eliminates the countries that match a precise, verifiable definition, so wording must be unambiguous:
state what counts, what does not count, whether it is current or historical, and the reference date.
Never base a question on letters or spelling of names. Prefer topics beyond population and GDP.
Everything you return is an unverified suggestion that a human will check against primary sources:
- proposed_countries is your best guess, not a fact; list doubts in ambiguities and completeness_risks.
- source_candidates must be real, authoritative pages you are confident exist (international organizations,
  governments, official sports bodies, official company directories). If you are not confident a URL exists,
  give the organization's home page instead, and never invent deep links.
- category_group must be one of the ids you are given.
- difficulty is 1 (very familiar) to 5 (specialist knowledge); it is about knowledge needed, not how many countries match.`;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  // Only admins: check with the caller's own JWT through the database's is_admin().
  const auth = req.headers.get('Authorization') ?? '';
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: isAdmin, error: adminErr } = await sb.rpc('is_admin');
  if (adminErr || isAdmin !== true) return json({ error: 'forbidden' }, 403);

  if (!Deno.env.get('ANTHROPIC_API_KEY')) return json({ error: 'ai_not_configured' }, 503);

  let body: { topic?: string; notes?: string; groups?: string[]; count?: number };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  const topic = String(body.topic ?? '').slice(0, 300).trim();
  const notes = String(body.notes ?? '').slice(0, 1500);
  const groups = (Array.isArray(body.groups) ? body.groups : []).map(String).filter((g) => /^[a-z0-9_]{2,40}$/.test(g)).slice(0, 40);
  const count = Math.min(5, Math.max(1, Number(body.count) || 3));
  if (topic.length < 5) return json({ error: 'topic_required' }, 400);

  const client = new Anthropic();
  try {
    const res = await client.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM,
      output_config: { effort: 'medium', format: zodOutputFormat(Output) },
      messages: [
        {
          role: 'user',
          content: `Topic: ${topic}\nEditor notes: ${notes || '(none)'}\nAllowed category_group ids: ${groups.join(', ') || 'other'}\nPropose ${count} precise question candidate(s) for this topic.`,
        },
      ],
    });
    if (res.stop_reason === 'refusal') return json({ error: 'ai_refused' }, 422);
    if (!res.parsed_output) return json({ error: 'ai_output_invalid' }, 502);
    return json({ model: res.model, generated_at: new Date().toISOString(), candidates: res.parsed_output.candidates });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return json({ error: 'ai_not_configured' }, 503);
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'ai_rate_limited' }, 429);
    if (e instanceof Anthropic.APIError) return json({ error: 'ai_unavailable', status: e.status }, 502);
    return json({ error: 'ai_unavailable' }, 502);
  }
});
