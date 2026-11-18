import { z } from 'zod';
import type { AttributeRule, CountryId, FactTable, FactValue } from './types';

export const RULE_OPERATORS = ['gt', 'gte', 'lt', 'lte', 'between', 'eq', 'neq', 'is_true', 'is_false', 'contains', 'not_contains'] as const;

export const attributeRuleSchema = z.object({
  attribute: z.string().min(1).max(64).regex(/^[a-z0-9_]+$/),
  operator: z.enum(RULE_OPERATORS),
  value: z.union([z.number(), z.string().max(64)]).nullable().optional(),
  value2: z.number().nullable().optional(),
});

export type ValueType = 'number' | 'boolean' | 'list' | 'text';
export const OPERATORS_BY_TYPE: Record<ValueType, readonly AttributeRule['operator'][]> = {
  number: ['gt', 'gte', 'lt', 'lte', 'between', 'eq', 'neq'],
  boolean: ['is_true', 'is_false'],
  list: ['contains', 'not_contains'],
  text: ['eq', 'neq'],
};

/** Returns true/false, or null when the value is missing or of the wrong type (unknown ≠ false). */
export function evaluateRule(rule: AttributeRule, value: FactValue | undefined): boolean | null {
  if (value === undefined || value === null) return null;
  switch (rule.operator) {
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte':
    case 'between': {
      if (typeof value !== 'number' || typeof rule.value !== 'number') return null;
      if (rule.operator === 'gt') return value > rule.value;
      if (rule.operator === 'gte') return value >= rule.value;
      if (rule.operator === 'lt') return value < rule.value;
      if (rule.operator === 'lte') return value <= rule.value;
      if (typeof rule.value2 !== 'number') return null;
      return value >= rule.value && value <= rule.value2;
    }
    case 'eq':
    case 'neq': {
      if (typeof value === 'number' && typeof rule.value === 'number')
        return rule.operator === 'eq' ? value === rule.value : value !== rule.value;
      if (Array.isArray(value) || typeof value === 'boolean') return null;
      return null;
    }
    case 'is_true':
    case 'is_false':
      if (typeof value !== 'boolean') return null;
      return rule.operator === 'is_true' ? value : !value;
    case 'contains':
    case 'not_contains':
      if (!Array.isArray(value) || typeof rule.value !== 'string') return null;
      return rule.operator === 'contains' ? value.includes(rule.value) : !value.includes(rule.value);
  }
}

export interface ResolvedAnswer {
  matching: CountryId[];
  unknown: CountryId[];
}

/** Resolve an attribute rule against the playable registry. */
export function resolveAttributeRule(rule: AttributeRule, countryIds: readonly CountryId[], facts: FactTable): ResolvedAnswer {
  const matching: CountryId[] = [];
  const unknown: CountryId[] = [];
  for (const id of countryIds) {
    const r = evaluateRule(rule, facts[id]?.[rule.attribute]?.v);
    if (r === null) unknown.push(id);
    else if (r) matching.push(id);
  }
  return { matching: matching.sort(), unknown: unknown.sort() };
}

/** Explicit sets are complete by definition for the playable registry: no unknowns. */
export function resolveExplicitSet(ids: readonly CountryId[]): ResolvedAnswer {
  return { matching: [...new Set(ids)].sort(), unknown: [] };
}
