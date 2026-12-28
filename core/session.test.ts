import { expect, it } from 'vitest';
import { append, createQueue, forOrigin } from './session';
import type { AnalyticsEvent } from '../types/analytics';

const origin = 'https://example.org';
const first = forOrigin(undefined, origin);
const active = { ...first, recording: true };
const batch: AnalyticsEvent[] = Array.from({ length: 301 }, (_, i) => ({
  name: 'event', properties: {}, id: String(i), provider: 'amplitude', timestamp: i,
  status: 'captured', source: 'network', transport: 'Fetch / XHR', format: 'JSON',
}));

it('defaults to paused and refuses cross-origin or paused writes', () => {
  expect(append(first, origin, batch)).toBe(first);
  expect(append(active, 'https://other.org', batch)).toBe(active);
});
it('retains the newest 300 events and resets when leaving the origin', () => {
  const updated = append(active, origin, batch);
  expect(updated.events).toEqual(batch.slice(1));
  expect(forOrigin(updated, origin)).toBe(updated);
  expect(forOrigin(updated, 'https://other.org')).toMatchObject({ recording: false, events: [] });
});
it('serializes same-tab commands while other tabs remain independent', async () => {
  const queue = createQueue();
  const seen: string[] = [];
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const first = queue(1, async () => { await wait; seen.push('capture'); });
  const clear = queue(1, async () => { seen.push('clear'); });
  await queue(2, async () => { seen.push('pause'); });
  release();
  await Promise.all([first, clear]);
  expect(seen).toEqual(['pause', 'capture', 'clear']);
});
it('continues processing after a failed batch', async () => {
  const queue = createQueue();
  await expect(queue(1, async () => { throw Error('bad body'); })).rejects.toThrow();
  await expect(queue(1, async () => {})).resolves.toBeUndefined();
});
