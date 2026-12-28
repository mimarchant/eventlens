import type { Rule, ObservedType } from '../../types/tracking';
import { fieldKeys } from '../tracking';
import type { LayerCursor, ParsedEvent } from '../../types/analytics';
import { allowed, normalize, record } from './shared';

type LayerEvent = ParsedEvent & { format: 'Object' | 'gtag' };
type Snapshot = { cursor: LayerCursor; events: LayerEvent[] };

// Chrome serializes this function into the main frame. Keep it self-contained.
// Read only own data properties. Never call push, install hooks or invoke getters.
export function snapshot(origin: string, previous: LayerCursor | null, keys: string[], typeKeys: string[] = []): Snapshot | null {
  if (location.origin !== origin) return null;
  function own(target: unknown, key: string): unknown {
    if (!target || typeof target !== 'object') return;
    return Object.getOwnPropertyDescriptor(target, key)?.value;
  }
  const layer = own(window, 'dataLayer');
  const size = Array.isArray(layer) ? layer.length : 0;
  const documentTime = performance.timeOrigin;
  const cursor: LayerCursor = { documentTime, index: size };
  const lastId = own(own(layer, String(size - 1)), 'gtm.uniqueEventId');
  if (typeof lastId === 'number' && Number.isSafeInteger(lastId)) cursor.lastId = lastId;
  const events: LayerEvent[] = [];
  // Baseline at start, resume and clear. Do not import older user activity.
  if (!previous) return { cursor, events };
  let from = 0;
  if (previous.documentTime === documentTime && previous.index <= size) {
    from = previous.index;
    // Containers may shift older entries off a full array.
    if (previous.lastId !== undefined && cursor.lastId !== previous.lastId) {
      from = Math.max(0, size - 300);
      for (let i = size - 1; i >= from; i--) {
        if (own(own(layer, String(i)), 'gtm.uniqueEventId') === previous.lastId) {
          from = i + 1;
          break;
        }
      }
    }
  }
  for (let i = Math.max(from, size - 300); i < size; i++) {
    const item = own(layer, String(i));
    const command = own(item, '0') === 'event';
    const name = own(item, command ? '1' : 'event');
    if (typeof name !== 'string' || !name.trim()) continue;
    const source = command ? own(item, '2') : item;
    const properties: ParsedEvent['properties'] = {};
    for (const key of keys) {
      const value = own(source, key);
      if (typeof value === 'string') properties[key] = value.slice(0, 256);
      else if (typeof value === 'boolean' || typeof value === 'number') properties[key] = value;
    }
    const event: LayerEvent = { name: name.slice(0, 256), properties, format: command ? 'gtag' : 'Object' };
    if (typeKeys.length) {
      event.fieldTypes = {};
      for (const key of typeKeys) {
        const value = own(source, key);
        event.fieldTypes[key] = value === undefined ? 'missing' : value === null ? 'null'
          : Array.isArray(value) ? 'array' : typeof value === 'object' ? 'object'
          : typeof value === 'boolean' ? 'boolean' : typeof value === 'string' ? 'string'
          : typeof value === 'number' && Number.isFinite(value) ? 'number' : 'invalid';
      }
    }
    events.push(event);
  }
  return { cursor, events };
}

export async function sampleLayer(tabId: number, origin: string, previous?: LayerCursor, rules: Rule[] = []): Promise<Snapshot> {
  const [frame] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    world: 'MAIN',
    func: snapshot,
    args: [origin, previous ?? null, allowed, fieldKeys(rules)],
  });
  // Treat all values returned from a page as untrusted.
  const data = frame?.result;
  if (!data || !record(data.cursor) || !Array.isArray(data.events) ||
      !Number.isFinite(data.cursor.documentTime) || !Number.isSafeInteger(data.cursor.index) ||
      data.cursor.index < 0) throw Error('Layer unavailable');
  const { documentTime, index, lastId } = data.cursor;
  const cursor: LayerCursor = { documentTime, index };
  if (Number.isSafeInteger(lastId)) cursor.lastId = lastId;
  const events: LayerEvent[] = [];
  for (const event of data.events.slice(-300)) {
    if (!record(event)) continue;
    const value = normalize(event.name, event.properties);
    if (!value) continue;
    const rule = rules.find(item => item.name === value.name);
    if (rule?.fields.length) {
      const kinds: ObservedType[] = ['missing', 'string', 'number', 'boolean', 'object', 'array', 'null', 'invalid'];
      value.fieldTypes = {};
      for (const { key } of rule.fields) {
        const kind = event.fieldTypes?.[key];
        value.fieldTypes[key] = kind && kinds.includes(kind) ? kind : 'invalid';
      }
    }
    events.push({ ...value, format: event.format === 'gtag' ? 'gtag' : 'Object' });
  }
  return { cursor, events };
}
