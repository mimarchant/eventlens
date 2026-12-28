import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnalyticsEvent } from '../types/analytics';
import { append, forOrigin } from './session';
import { parseAmplitude } from './adapters/amplitude';
import { parseGA4 } from './adapters/ga4';
import { snapshot, sampleLayer } from './adapters/gtm';
import { normalize } from './adapters/shared';
import { beginValidation, parsePlan, report, rulesFor, validateBatch } from './tracking';
import fixture from '../demo/tracking-plan.json';

const plan = parsePlan(fixture);
const rules = rulesFor(plan, 'amplitude');
const name = 'cotizacion_iniciada';
const good = { button_name: 'continue', product: 'demo-product', step: 0, renewal: false };
function capture(raw: unknown): AnalyticsEvent {
  return {
    ...normalize(name, raw, rules)!, id: 'test-id', provider: 'amplitude', format: 'JSON',
    source: 'network', timestamp: 123, status: 'captured', transport: 'Fetch / XHR',
  };
}

describe('tracking plan import', () => {
  it('round trips without sharing editable objects', () => {
    const copy = parsePlan(JSON.parse(JSON.stringify(plan)));
    expect(copy).toEqual(plan);
    expect(parsePlan(plan).events[0]?.fields).not.toBe(plan.events[0]?.fields);
  });
  it('rejects malformed, oversized and ambiguous plans', () => {
    const rule = plan.events[0]!;
    for (const input of [null, {}, { ...plan, version: 2 }, { ...plan, events: [] }, { ...plan, unexpected: true },
      { version: 1, events: [rule, rule] }, { version: 1, events: Array(31).fill(rule) }]) {
      expect(() => parsePlan(input)).toThrow();
    }
    for (const override of [{ name: '' }, { name: 'test@example.org' }, { provider: 'other' },
      { fields: [rule.fields[0], rule.fields[0]] }, { fields: [{ key: 'step', type: 'float' }] },
      { fields: Array(13).fill(rule.fields[0]) }]) {
      expect(() => parsePlan({ version: 1, events: [{ ...rule, ...override }] })).toThrow();
    }
  });
  it('rejects reserved, sensitive and nested property names', () => {
    for (const key of ['__proto__', 'constructor', 'email', 'user_id', 'deviceId', 'session_token', 'user.name', 'rut']) {
      expect(() => parsePlan({ version: 1, events: [{ provider: 'ga4', name, fields: [{ key, type: 'string' }] }] })).toThrow();
    }
  });
});

describe('field type capture', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('keeps only types for additional properties and detects redacted strings as present', () => {
    const input = [{ event_type: name, event_properties: { ...good, button_name: 'demo@example.org' } }];
    const events = parseAmplitude(new URLSearchParams({ e: JSON.stringify(input) }).toString(), rules);
    expect(events).toEqual([{ name, properties: { button_name: '[redacted]' },
      fieldTypes: { button_name: 'string', product: 'string', step: 'number', renewal: 'boolean' } }]);
    expect(normalize('other', good, rules)).not.toHaveProperty('fieldTypes');
  });
  it('distinguishes absence, null and unsupported types', () => {
    expect(capture({ button_name: null, product: [], step: {} }).fieldTypes)
      .toEqual({ button_name: 'null', product: 'array', step: 'object', renewal: 'missing' });
  });
  it('reads GA4 numeric and text parameters without storing values or coercing strings', async () => {
    const ga = rulesFor(plan, 'ga4');
    const url = new URL('https://www.google-analytics.com/g/collect?v=2&tid=G-X&en=begin_checkout');
    for (const [key, value, kind] of [['epn.step', '0', 'number'], ['ep.step', '0', 'string'], ['epn.step', 'bad', 'invalid']] as const) {
      const hit = new URL(url);
      hit.searchParams.set(key, value);
      expect((await parseGA4(hit, undefined, ga))[0]).toMatchObject({ properties: {}, fieldTypes: { step: kind } });
    }
  });
  it('reads only own data properties from GTM and validates the page response', async () => {
    const getter = vi.fn(() => 'private');
    const layer = [{ event: 'begin_checkout', step: 'demo-product' },
      Object.defineProperty({ event: 'begin_checkout' }, 'step', { get: getter })];
    const origin = 'https://example.org';
    vi.stubGlobal('window', { dataLayer: layer });
    vi.stubGlobal('location', { origin });
    const data = snapshot(origin, { documentTime: 0, index: 0 }, [], ['step'])!;
    expect(getter).not.toHaveBeenCalled();
    expect(JSON.stringify(data)).not.toContain('demo-product');
    expect(data.events.map(e => e.fieldTypes?.step)).toEqual(['string', 'missing']);
    vi.stubGlobal('chrome', { scripting: { executeScript: async () => [{ result: {
      ...data, events: [{ name: 'begin_checkout', properties: {}, fieldTypes: { step: 'private' } }],
    } }] } });
    const read = await sampleLayer(1, origin, undefined, rulesFor(plan, 'gtm'));
    expect(read.events[0]?.fieldTypes).toEqual({ step: 'invalid' });
  });
});

describe('validation sessions', () => {
  it('counts one failed observation for multiple issues and omits raw data from QA exports', () => {
    const initial = { ...beginValidation(plan), started: true, sampledLayer: true };
    const bad = capture({ button_name: 'back', step: '1', renewal: false });
    const stats = validateBatch(initial, [capture(good), bad, { ...bad, provider: 'gtm' }]);
    const qa = report(stats, false);
    expect(initial.counts[0]?.seen).toBe(0);
    expect(qa).toMatchObject({ checked: 2, failed: 1, unseen: 3 });
    expect(qa.events[0]?.fields.map(f => f.observed)).toEqual([
      { string: 2 }, { string: 1, missing: 1 }, { number: 1, string: 1 }, { boolean: 2 },
    ]);
    expect(JSON.stringify(qa)).not.toMatch(/continue|demo-product|test-id|back|https:/);
  });
  it('separates providers and distinguishes pending, unsampled and unseen events', () => {
    const initial = beginValidation(plan);
    expect(report(initial, false).unseen).toBe(0);
    initial.started = true;
    expect(report(initial, true).unseen).toBe(0);
    expect(report(initial, true).events[1]?.status).toBe('Not sampled');
    const stats = validateBatch(initial, [{ ...capture(good), provider: 'ga4', name: 'begin_checkout' }]);
    expect(report(stats, false).events.map(e => e.status)).toEqual(['Not seen', 'Not sampled', 'Passed', 'Not seen']);
    expect(report(stats, false).unseen).toBe(2);
  });
  it('retains validation totals after eviction but resets them for a different origin', () => {
    const origin = 'https://example.org';
    const session = { origin, events: [], recording: true, validation: { ...beginValidation(plan), started: true } };
    const once = append(session, origin, [capture({})]);
    const next = append(once, origin, Array.from({ length: 300 }, () => capture(good)));
    expect(next.events).toHaveLength(300);
    expect(report(next.validation!, false)).toMatchObject({ checked: 301, failed: 1 });
    expect(forOrigin(next, 'https://other.org').validation).toBeUndefined();
  });
});
