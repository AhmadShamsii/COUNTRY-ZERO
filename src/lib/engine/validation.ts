import { attributeRuleSchema, OPERATORS_BY_TYPE, type ValueType } from './rules';
import type { AttributeRule, CountryId, LeakageRisk } from './types';

export type AnswerType = 'explicit_country_set' | 'attribute_rule';

export interface QuestionDraft {
  statement: string;
  categoryId: string;
  difficulty: number;
  answerType: AnswerType;
  rule?: AttributeRule | null;
  explicitCountryIds?: CountryId[] | null;
  definition: string;
  sourceName: string;
  sourceUrl: string;
  referencePeriod: string;
  isHistorical: boolean;
  isDisputed: boolean;
  answerComplete: boolean;
  leakageRisk: LeakageRisk;
}

export interface AttributeMeta {
  id: string;
  valueType: ValueType;
  unit: string | null;
  referencePeriod: string | null;
}

export interface ValidationContext {
  playableIds: ReadonlySet<CountryId>;
  allIds: ReadonlySet<CountryId>;
  categoryIds: ReadonlySet<string>;
  attributes: ReadonlyMap<string, AttributeMeta>;
  /** Resolved answer (for rules) – computed by the caller. */
  resolved?: { matching: CountryId[]; unknown: CountryId[] } | null;
  /** Other existing questions for duplicate detection. */
  others?: { id: string; statement: string; matching: CountryId[] }[];
}

export interface ValidationIssue {
  code: string;
  severity: 'error' | 'warning';
  detail?: string;
}

const NAME_BASED = /\b(letter|letters|alphabet|alphabetical|vowels?|spelled|spelling)\b|\bnames?\b.*\b(starts?|begins?|ends?) with\b/i;
const VISUAL = /\b(north(ern)? hemisphere|south(ern)? hemisphere|east of|west of|north of|south of|on the map|located in (africa|europe|asia|the americas|oceania)|continent)\b/i;

export function normalizeText(s: string) {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function tokens(s: string) {
  const stop = new Set(['the', 'a', 'an', 'of', 'with', 'that', 'countries', 'country', 'eliminate', 'in', 'is', 'are', 'than', 'its', 'their', 'and', 'or', 'which', 'where']);
  return new Set(normalizeText(s).split(' ').filter((t) => t && !stop.has(t)));
}
export function statementSimilarity(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / (ta.size + tb.size - inter);
}

export function validateQuestion(d: QuestionDraft, ctx: ValidationContext): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const err = (code: string, detail?: string) => issues.push({ code, severity: 'error', detail });
  const warn = (code: string, detail?: string) => issues.push({ code, severity: 'warning', detail });

  const statement = d.statement?.trim() ?? '';
  if (!statement) err('statement_empty');
  else if (statement.length < 12) err('statement_too_short');
  else if (statement.length > 220) err('statement_too_long');
  if (statement && NAME_BASED.test(statement)) err('name_based');
  if (statement && VISUAL.test(statement)) warn('visual_leakage_wording');

  if (!ctx.categoryIds.has(d.categoryId)) err('category_invalid');
  if (!Number.isInteger(d.difficulty) || d.difficulty < 1 || d.difficulty > 4) err('difficulty_invalid');
  if ((d.definition?.trim().length ?? 0) < 20) err('definition_unclear');
  if (!d.sourceName?.trim()) err('source_missing');
  if (!/^https:\/\/[^\s]+\.[^\s]+/.test(d.sourceUrl ?? '')) err('source_url_invalid');
  if (d.isHistorical && !d.referencePeriod?.trim()) err('historical_period_missing');
  if (d.leakageRisk === 'high') err('leakage_high');
  if (d.isDisputed) warn('disputed_requires_manual_review');

  let matching: CountryId[] = [];
  if (d.answerType === 'explicit_country_set') {
    const ids = d.explicitCountryIds ?? [];
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) err('country_duplicate', id);
      seen.add(id);
      if (!ctx.allIds.has(id)) err('country_unknown', id);
      else if (!ctx.playableIds.has(id)) err('country_not_playable', id);
    }
    if (!d.answerComplete) err('answer_not_confirmed_complete');
    if (!d.referencePeriod?.trim()) err('reference_period_missing');
    matching = [...seen].filter((id) => ctx.playableIds.has(id));
  } else if (d.answerType === 'attribute_rule') {
    const parsed = attributeRuleSchema.safeParse(d.rule);
    if (!parsed.success) err('rule_invalid');
    else {
      const rule = parsed.data as AttributeRule;
      const meta = ctx.attributes.get(rule.attribute);
      if (!meta) err('attribute_unknown', rule.attribute);
      else {
        if (!OPERATORS_BY_TYPE[meta.valueType].includes(rule.operator)) err('operator_invalid_for_type', `${rule.operator}/${meta.valueType}`);
        if (meta.valueType === 'number') {
          if (typeof rule.value !== 'number' || !Number.isFinite(rule.value)) err('rule_value_invalid');
          if (rule.operator === 'between' && (typeof rule.value2 !== 'number' || (rule.value2 as number) <= (rule.value as number))) err('rule_value_invalid');
          if (!meta.unit) err('unit_missing');
        }
        if (meta.valueType === 'list' && (typeof rule.value !== 'string' || !rule.value)) err('rule_value_invalid');
        if (!d.referencePeriod?.trim() && !meta.referencePeriod) err('reference_period_missing');
      }
    }
    if (ctx.resolved) {
      matching = ctx.resolved.matching;
      if (ctx.resolved.unknown.length) warn('missing_data', `${ctx.resolved.unknown.length}`);
    }
  } else {
    err('answer_type_invalid');
  }

  if (!issues.some((i) => i.severity === 'error' && i.code.startsWith('rule'))) {
    if (matching.length === 0) err('answer_empty');
    else if (matching.length >= ctx.playableIds.size) err('answer_all');
  }

  for (const o of ctx.others ?? []) {
    if (statement && statementSimilarity(statement, o.statement) >= 0.8) warn('near_duplicate_statement', o.id);
    if (matching.length && o.matching.length === matching.length) {
      const s = new Set(o.matching);
      if (matching.every((m) => s.has(m))) warn('duplicate_answer_set', o.id);
    }
  }
  return issues;
}

export const hasErrors = (issues: ValidationIssue[]) => issues.some((i) => i.severity === 'error');
