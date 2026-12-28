import { describe, expect, it } from 'vitest';
import { compareSessions, makeSnapshot, type Snapshot } from './comparison';
import type { AnalyticsEvent, Session } from '../types/analytics';

const seed = Array.from(crypto.getRandomValues(new Uint8Array(32)));
function hit(name: string, properties: AnalyticsEvent['properties'] = {}, extra: Partial<AnalyticsEvent> = {}): AnalyticsEvent {
  return {
    id: 'private-id', name, provider: 'amplitude', source: 'network', status: 'captured',
    timestamp: 1730000000000, format: 'JSON', transport: 'Fetch / XHR', properties, ...extra,
  };
}
const session = (events: AnalyticsEvent[]): Session => ({ events, recording: false, origin: 'https://private.test' });
const snapshot = (events: AnalyticsEvent[], label = 'QA') => makeSnapshot(session(events), label, seed);
async function compare(a: AnalyticsEvent[], b: AnalyticsEvent[]) {
  return compareSessions(await snapshot(a), await snapshot(b, 'Production'));
}

describe('saved sessions', () => {
  it('saves aggregates only and never includes fingerprints or values in exports', async () => {
    const data = [hit('quote', { button_name: 'private-caption' }), hit('quote', { button_name: 'other-caption' })];
    const saved = await snapshot(data);
    expect(saved.events[0]?.fields[0]?.fingerprint).toBeTruthy();
    expect(JSON.stringify(saved)).not.toMatch(/private|other-caption|1730000000000|timestamp|origin|properties/);
    const qa = await compare(data, [hit('quote', { button_name: 'after-caption' })]);
    expect(JSON.stringify(qa)).not.toMatch(/caption|fingerprint|seed|private|timestamp|origin/);
    expect(qa.events[0]?.fields[0]?.reasons).toEqual(['Value changed']);
  });
  it('excludes unsafe event names, flags the history cap and rejects unusable snapshots', async () => {
    const saved = await snapshot([hit('[redacted]'), hit('person@example.com'), ...Array.from({ length: 298 }, () => hit('safe'))]);
    expect(saved).toMatchObject({ atLimit: true, count: 298, excluded: 2 });
    await expect(snapshot([hit('[redacted]')])).rejects.toThrow();
    await expect(snapshot([])).rejects.toThrow();
    await expect(makeSnapshot({ ...session([hit('a')]), recording: true }, 'QA', seed)).rejects.toThrow();
    for (const name of ['', ' ', 'a@b.com', 'https://example.org', '[redacted]', 'x'.repeat(61)]) {
      await expect(snapshot([hit('a')], name)).rejects.toThrow();
    }
  });
  it('avoids inferring changes from redacted values', async () => {
    const qa = await compare([hit('a', { label: '[redacted]' })], [hit('a', { label: 'visible' })]);
    expect(qa.events[0]).toMatchObject({ status: 'Unverified', fields: [{ valuesCompared: false, reasons: ['Values hidden'] }] });
  });
});

describe('A/B comparison', () => {
  it('counts every observation and reverses added and removed events on swap', async () => {
    const a = await snapshot([hit('old'), hit('quote'), hit('view')]);
    const b = await snapshot([hit('new'), hit('quote'), hit('quote'), hit('view')], 'Production');
    const find = (first: Snapshot, second: Snapshot, name: string) => compareSessions(first, second).events.find(e => e.name === name);
    expect(compareSessions(a, b).totals).toEqual({ added: 1, removed: 1, changed: 1, unverified: 0, unchanged: 1 });
    expect(find(a, b, 'old')?.status).toBe('Removed');
    expect(find(b, a, 'old')?.status).toBe('Added');
    expect(find(a, b, 'quote')).toMatchObject({ before: 1, after: 2, delta: 1 });
    expect(find(b, a, 'quote')?.delta).toBe(-1);
  });
  it('does not confuse provider changes with duplicates or unsampled GTM with a missing event', async () => {
    const a = [hit('view', {}, { provider: 'gtm' }), hit('view', {}, { provider: 'ga4' })];
    const b = [hit('view', {}, { provider: 'ga4' }), hit('View', {}, { provider: 'ga4' })];
    expect((await compare(a, b)).totals).toMatchObject({ added: 1, unchanged: 1, unverified: 1, removed: 0 });
    const sampled = await makeSnapshot({ ...session(b), sampledLayer: true }, 'B', seed);
    expect(compareSessions(await snapshot(a), sampled).totals.removed).toBe(1);
  });
  it('checks types, additions and removals including false, zero and empty strings', async () => {
    const result = await compare([hit('buy', { action: 0, label: '', page: false })],
      [hit('buy', { action: '0', page: true, section: 'test' })]);
    expect(result.events[0]?.fields.map(f => [f.key, ...f.reasons])).toEqual([
      ['action', 'Type changed'], ['label', 'No longer visible'], ['page', 'Value changed'], ['section', 'Newly visible'],
    ]);
  });
  it('compares distinct values independent of order, key order and repetitions', async () => {
    const first = hit('view', { page: '/home', action: 1 });
    const second = hit('view', { action: 1, page: '/next' });
    const result = await compare([first, second], [second, first]);
    expect(result.totals.unchanged).toBe(1);
    const doubled = await compare([first, second], [second, first, second, first]);
    expect(doubled.events[0]?.fields.flatMap(f => f.reasons)).toEqual([]);
  });
  it('distinguishes a missing custom field from an untracked one', async () => {
    const tracked = hit('view', {}, { fieldTypes: { step: 'number' } });
    const missing = hit('view', {}, { fieldTypes: { step: 'missing' } });
    const unknown = hit('view');
    expect((await compare([tracked], [missing])).events[0]?.fields[0]?.reasons).toEqual(['No longer visible']);
    expect((await compare([tracked], [unknown])).events[0]?.status).toBe('Unverified');
    expect((await compare([tracked, unknown], [tracked, missing])).events[0]?.fields[0]?.reasons).toEqual(['Tracking differs']);
    expect((await compare([tracked, tracked], [tracked, missing])).events[0]?.fields[0]?.reasons).toEqual(['Presence changed']);
    const asString = hit('view', {}, { fieldTypes: { step: 'string' } });
    expect((await compare([tracked], [asString])).events[0]?.fields[0]?.reasons).toEqual(['Type changed']);
  });
});
