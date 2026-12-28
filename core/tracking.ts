import { clean, record } from './adapters/shared';
import type { AnalyticsEvent, Provider } from '../types/analytics';
import { fieldTypes, type Plan, type Rule, type Validation } from '../types/tracking';

export const maxPlanBytes = 65536;
export const maxRules = 30;
export const maxFields = 12;

function shape(input: unknown, keys: string[]): input is Record<string, unknown> {
  return record(input) && Object.keys(input).length === keys.length && keys.every(key => Object.hasOwn(input, key));
}

// Import and worker messages share one strict schema. Only copy validated fields.
export function parsePlan(input: unknown): Plan {
  if (!shape(input, ['version', 'events']) || input.version !== 1 || !Array.isArray(input.events)
      || !input.events.length || input.events.length > maxRules) {
    throw Error('Use a version 1 plan with 1–30 event rules.');
  }
  const names = new Set<string>();
  const allKeys = new Set<string>();
  const events = input.events.map((item, i): Rule => {
    const label = 'Rule ' + (i + 1);
    if (!shape(item, ['provider', 'name', 'fields']) ||
        (item.provider !== 'amplitude' && item.provider !== 'ga4' && item.provider !== 'gtm') ||
        typeof item.name !== 'string' || !item.name || item.name === '[redacted]' || clean(item.name) !== item.name ||
        !Array.isArray(item.fields) || item.fields.length > maxFields) {
      throw Error(label + ' needs a valid provider, a safe event name and up to 12 fields.');
    }
    const id = item.provider + '/' + item.name;
    if (names.has(id)) throw Error(label + ' repeats a provider and event name.');
    names.add(id);
    const keys = new Set<string>();
    const fields = item.fields.map((field, j) => {
      const where = label + ', field ' + (j + 1);
      if (!shape(field, ['key', 'type']) || typeof field.key !== 'string' ||
          !/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(field.key) ||
          /^(?:constructor|prototype|event)$|password|secret|token|email|phone|cookie|(?:^|_)(?:rut|id)(?:_|$)|(?:user|device|client)Id/i.test(field.key)) {
        throw Error(where + ' needs a non-sensitive key of 1–40 letters, numbers or underscores starting with a letter.');
      }
      if (keys.has(field.key)) throw Error(where + ' repeats a property.');
      keys.add(field.key);
      allKeys.add(field.key);
      const type = fieldTypes.find(t => t === field.type);
      if (!type) throw Error(where + ' must use string, number or boolean.');
      return { key: field.key, type };
    });
    return { name: item.name, provider: item.provider, fields };
  });
  if (allKeys.size > 40) throw Error('A plan can use up to 40 distinct property names.');
  return { version: 1, events };
}

export function beginValidation(plan: Plan): Validation {
  return {
    plan, started: false, sampledLayer: false,
    counts: plan.events.map(rule => ({ seen: 0, failed: 0, fields: rule.fields.map(() => ({})) })),
  };
}

export function rulesFor(plan: Plan | undefined, provider: Provider) {
  return plan?.events.filter(rule => rule.provider === provider) ?? [];
}

export function fieldKeys(rules: Rule[]) {
  return [...new Set(rules.flatMap(rule => rule.fields.map(field => field.key)))];
}

// Accumulate before history eviction. Only event and type counts survive the 300-event buffer.
export function validateBatch(previous: Validation, batch: AnalyticsEvent[]) {
  const counts = structuredClone(previous.counts);
  for (const event of batch) {
    const i = previous.plan.events.findIndex(rule => rule.provider === event.provider && rule.name === event.name);
    const count = counts[i];
    const rule = previous.plan.events[i];
    if (!count || !rule) continue;
    count.seen++;
    let failed = false;
    rule.fields.forEach(({ key, type }, j) => {
      const actual = event.fieldTypes?.[key] ?? 'missing';
      const histogram = count.fields[j]!;
      histogram[actual] = (histogram[actual] ?? 0) + 1;
      if (actual !== type) failed = true;
    });
    if (failed) count.failed++;
  }
  return { ...previous, counts };
}

export function report(validation: Validation, recording: boolean) {
  const events = validation.plan.events.map((rule, i) => {
    const { seen, failed, fields } = validation.counts[i]!;
    const status = seen ? (failed ? 'Failed' : 'Passed')
      : !validation.started ? 'Ready'
      : rule.provider === 'gtm' && !validation.sampledLayer ? 'Not sampled'
      : recording ? 'Pending' : 'Not seen';
    return {
      provider: rule.provider, name: rule.name, status, seen, failed,
      fields: rule.fields.map(({ key, type }, j) => ({ key, expected: type, observed: fields[j]! })),
    };
  });
  return {
    version: 1, recording, started: validation.started, sampledLayer: validation.sampledLayer,
    checked: events.reduce((total, e) => total + e.seen, 0),
    failed: events.reduce((total, e) => total + e.failed, 0),
    unseen: events.filter(e => e.status === 'Not seen').length,
    events,
  };
}
