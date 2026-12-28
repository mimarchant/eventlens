import { describe, expect, it } from 'vitest';
import type { AnalyticsEvent } from '../types/analytics';
import { compareProperties, groupEvents } from './analysis';

let sequence = 0;
function event(timestamp: number, extra: Partial<AnalyticsEvent> = {}): AnalyticsEvent {
  return {
    timestamp, id: String(sequence++), name: 'click', provider: 'amplitude', source: 'network',
    format: 'JSON', transport: 'Fetch / XHR', status: 'captured', properties: { section: 'cart' }, ...extra,
  };
}

describe('repeat windows', () => {
  it('includes the boundary, never chains, and orders by latest observation without mutating input', () => {
    const input = [event(500), event(0), event(250, { name: 'other' }), event(501)];
    const rows = groupEvents(input, 500);
    expect(rows.map(x => x.events.map(e => e.timestamp))).toEqual([[501], [0, 500], [250]]);
    expect(input[0]?.timestamp).toBe(500);
    expect(groupEvents(input, 1000)).toHaveLength(2);
  });

  it('separates providers, sources, case and redacted names', () => {
    const events = [
      event(0), event(0, { provider: 'gtm', source: 'demo' }), event(0, { provider: 'ga4', source: 'demo' }),
      event(0, { source: 'demo' }), event(0, { name: 'Click' }),
      event(0, { name: '[redacted]' }), event(0, { name: '[redacted]' }),
    ];
    expect(groupEvents(events, 500)).toHaveLength(events.length);
  });

  it('counts extras per matching property set across formats, preserving types', () => {
    const a = { section: 'cart', action: 0 };
    const b = { action: '0', section: 'cart' };
    const events = [event(0, { properties: a }), event(1, { properties: b }),
      event(2, { properties: { action: 0, section: 'cart' }, format: 'Legacy form' }),
      event(3, { properties: b })];
    expect(groupEvents(events, 500)[0]).toMatchObject({ duplicates: 2, events });
  });

  it('does not use missing or redacted fields as evidence of duplication', () => {
    const events = [event(0, { properties: {} }), event(0, { properties: {} }),
      event(1, { properties: { label: '[redacted]' } }), event(1, { properties: { label: '[redacted]' } })];
    expect(groupEvents(events, 100)[0]).toMatchObject({ duplicates: 0, events });
  });

  it('retains every entry in a 300-event batch and supports turning grouping off', () => {
    const events = Array.from({ length: 300 }, () => event(123));
    expect(groupEvents(events, 500)[0]).toMatchObject({ duplicates: 299, events });
    expect(groupEvents(events, 0).map(row => row.first)).toEqual([...events].reverse());
    expect(groupEvents([], 500)).toEqual([]);
  });
});

describe('property comparison', () => {
  it('distinguishes missing keys, falsy values, and value type changes', () => {
    expect(compareProperties({ action: false, label: '', section: 0 }, { section: '0', action: false, page: 0 }))
      .toEqual([
        { key: 'action', before: false, after: false, status: 'unchanged' },
        { key: 'label', before: '', after: undefined, status: 'removed' },
        { key: 'page', before: undefined, after: 0, status: 'added' },
        { key: 'section', before: 0, after: '0', status: 'changed' },
      ]);
    expect(compareProperties({}, {})).toEqual([]);
  });
});
