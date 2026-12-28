import { afterEach, expect, it, vi } from 'vitest';
import { snapshot } from './gtm';
import { allowed } from './shared';

const origin = 'https://example.com';
function page(dataLayer: unknown[]) {
  vi.stubGlobal('window', { dataLayer });
  vi.stubGlobal('location', { origin });
}
afterEach(() => { vi.unstubAllGlobals(); });

it('baselines existing events, keeps repetitions, and skips non-event commands', () => {
  const layer: unknown[] = [{ event: 'before' }];
  page(layer);
  const start = snapshot(origin, null, allowed)!;
  expect(start.events).toEqual([]);
  const push = layer.push;
  layer.push({ event: 'buy', section: 'hero', user_id: 'private' }, { event: 'buy' },
    ['config', 'G-DEMO'], ['event', 'quote', { label: 'plan' }]);
  const current = snapshot(origin, start.cursor, allowed)!;
  expect(current.events).toEqual([
    { name: 'buy', properties: { section: 'hero' }, format: 'Object' },
    { name: 'buy', properties: {}, format: 'Object' },
    { name: 'quote', properties: { label: 'plan' }, format: 'gtag' },
  ]);
  expect(snapshot(origin, current.cursor, allowed)?.events).toEqual([]);
  expect(layer.push).toBe(push);
});

it('does not evaluate property getters or read another origin', () => {
  const getter = vi.fn(() => 'private');
  page([Object.defineProperty({}, 'event', { get: getter })]);
  expect(snapshot(origin, { documentTime: 0, index: 0 }, allowed)?.events).toEqual([]);
  expect(snapshot('https://other.example', null, allowed)).toBeNull();
  expect(getter).not.toHaveBeenCalled();
});

it('handles shifted entries with GTM IDs and a new document', () => {
  const layer = [{ event: 'one', 'gtm.uniqueEventId': 1 }, { event: 'two', 'gtm.uniqueEventId': 2 }];
  page(layer);
  const cursor = snapshot(origin, null, allowed)!.cursor;
  layer.shift();
  layer.push({ event: 'three', 'gtm.uniqueEventId': 3 });
  expect(snapshot(origin, cursor, allowed)?.events.map(e => e.name)).toEqual(['three']);
  expect(snapshot(origin, { ...cursor, documentTime: 0 }, allowed)?.events.length).toBe(2);
});
