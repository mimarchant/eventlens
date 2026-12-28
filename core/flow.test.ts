import { describe, expect, it } from 'vitest';
import { advanceFlow, beginFlow, flowReport, parseFlow, timelineLimit } from './flow';
import { append, forOrigin } from './session';
import { beginValidation, parsePlan } from './tracking';
import type { AnalyticsEvent, Provider } from '../types/analytics';

const definition = parseFlow({ name: 'Checkout', steps: ['view', 'quote', 'pay'].map(name => ({ name, provider: 'amplitude' })) });
const start = () => ({ ...beginFlow(definition), started: true });
function hit(name: string, timestamp: number, provider: Provider = 'amplitude'): AnalyticsEvent {
  return {
    name, timestamp, provider, id: 'private-id', properties: { label: 'private-label' },
    source: 'network', transport: 'Fetch / XHR', format: 'JSON', status: 'captured',
  };
}

describe('flow definitions', () => {
  it('copies only reusable names and providers from a plan', () => {
    const flow = parseFlow({ ...definition, steps: definition.steps.map(step => ({ ...step, fields: ['label'] })), matches: 2 });
    expect(flow).toEqual(definition);
    expect(flow.steps[0]).not.toBe(definition.steps[0]);
  });
  it('rejects ambiguous steps, oversized flows, sensitive labels and invalid providers', () => {
    for (const item of [null, {}, { ...definition, name: 'test@example.org' }, { ...definition, steps: [] },
      { ...definition, steps: definition.steps.slice(0, 1) }, { ...definition, steps: Array(31).fill(definition.steps[0]) },
      { ...definition, steps: [...definition.steps, definition.steps[0]] },
      ...['', ' ', '[redacted]', 'payment?token=abc'].map(name => ({ ...definition, steps: [...definition.steps, { name, provider: 'ga4' }] })),
      { ...definition, steps: [...definition.steps, { name: 'end', provider: 'unknown' }] }]) {
      expect(() => parseFlow(item)).toThrow();
    }
  });
});

describe('flow runs', () => {
  it('keeps batch order, measures gaps between matches and ignores unrelated captures', () => {
    const previous = start();
    const run = advanceFlow(previous, [hit('view', 10), hit('other', 12), hit('quote', 40), hit('pay', 40)]);
    const result = flowReport(run, false);
    expect(result).toMatchObject({ seen: 3, repeats: 0, missing: 0, outOfOrder: 0 });
    expect(result.timeline.map(t => t.gapMs)).toEqual([null, 30, 0]);
    expect(previous.timeline).toHaveLength(0);
    expect(previous.counts[0]?.hits).toBe(0);
  });
  it('keeps skips provisional and detects a late first appearance after resuming', () => {
    const previous = advanceFlow(start(), [hit('view', 0), hit('pay', 20)]);
    expect(flowReport(previous, true).steps[1]?.status).toBe('Pending');
    expect(flowReport(previous, false)).toMatchObject({ missing: 1, outOfOrder: 0 });
    const run = advanceFlow(previous, [hit('quote', 30), hit('pay', 31), hit('view', 40)]);
    expect(flowReport(run, false)).toMatchObject({ missing: 0, outOfOrder: 1, repeats: 2, seen: 3 });
    expect(flowReport(run, false).steps[1]).toMatchObject({ status: 'Out of order', first: 3 });
    expect(run.timeline.map(t => t.repeat)).toEqual([false, false, false, true, true]);
  });
  it('separates same-name providers and avoids false missing steps for unsampled GTM', () => {
    const flow = parseFlow({ name: 'Two signals', steps: ['gtm', 'ga4'].map(provider => ({ provider, name: 'buy' })) });
    const run = beginFlow(flow);
    expect(flowReport(run, false).missing).toBe(0);
    run.started = true;
    const first = advanceFlow(run, [hit('buy', 0, 'ga4'), hit('buy', 10), hit('Buy', 11, 'gtm')]);
    expect(flowReport(first, false)).toMatchObject({ matched: 1, unsampled: 1, missing: 0 });
    first.sampledLayer = true;
    expect(flowReport(first, false).missing).toBe(1);
    expect(flowReport(advanceFlow(first, [hit('buy', 20, 'gtm')]), false).outOfOrder).toBe(1);
  });
  it('limits the trace and preserves counts without exporting IDs, values or wall times', () => {
    const events = Array.from({ length: 340 }, (_, i) => hit('view', 1700000000000 + i));
    const report = flowReport(advanceFlow(start(), events), false);
    expect(report.timeline).toHaveLength(timelineLimit);
    expect(report).toMatchObject({ matched: 340, repeats: 339, omitted: 340 - timelineLimit, missing: 2 });
    expect(report.timeline[0]?.position).toBe(341 - timelineLimit);
    expect(JSON.stringify(report)).not.toMatch(/170000000|private|timestamp|lastTime|properties/);
  });
  it('does not display negative durations when a clock moves backwards', () => {
    const run = advanceFlow(start(), [hit('view', 8), hit('quote', 2)]);
    expect(run.timeline[1]?.gapMs).toBeNull();
  });
  it('isolates runs by tab session, honors pause and keeps the validator independent', () => {
    const origin = 'https://example.org';
    const plan = parsePlan({ version: 1, events: [{ provider: 'amplitude', name: 'pay', fields: [] }] });
    const session = { recording: true, origin, events: [], flow: start(), validation: beginValidation(plan) };
    const first = append(session, origin, [hit('pay', 1)]);
    const next = append(first, origin, Array.from({ length: 300 }, () => hit('other', 2)));
    expect(next.events.every(e => e.name === 'other')).toBe(true);
    expect(next.flow?.matched).toBe(1);
    expect(next.validation?.counts[0]?.seen).toBe(1);
    expect(append({ ...next, recording: false }, origin, [hit('pay', 3)]).flow?.matched).toBe(1);
    expect(forOrigin(next, 'https://other.org').flow).toBeUndefined();
    expect(beginFlow(next.flow!.definition).matched).toBe(0);
  });
});
