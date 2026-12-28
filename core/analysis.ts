import type { AnalyticsEvent, ParsedEvent } from '../types/analytics';

export const windows = [0, 100, 250, 500, 1000, 2000, 5000];
export const burstSize = 10;

export interface EventGroup {
  first: AnalyticsEvent;
  latest: AnalyticsEvent;
  events: AnalyticsEvent[];
  duplicates: number;
}

// Events are already normalized. Never compare or persist raw request data.
function countDuplicates(events: AnalyticsEvent[]) {
  const seen = new Set<string>();
  let count = 0;
  for (const { properties } of events) {
    const keys = Object.keys(properties).sort();
    if (!keys.length || Object.values(properties).includes('[redacted]')) continue;
    const signature = JSON.stringify(keys.map(key => [key, properties[key]]));
    if (seen.has(signature)) count++;
    seen.add(signature);
  }
  return count;
}

export function groupEvents(events: readonly AnalyticsEvent[], windowMs: number) {
  const active = new Map<string, EventGroup>();
  const groups = new Map<string, EventGroup>();
  for (const event of [...events].sort((a, b) => a.timestamp - b.timestamp)) {
    const key = JSON.stringify([event.provider, event.source, event.name]);
    let group = active.get(key);
    // Anchor each window at the first observation so a steady stream cannot extend it forever.
    if (!group || event.timestamp - group.first.timestamp > windowMs) {
      group = { first: event, latest: event, events: [], duplicates: 0 };
      if (windowMs > 0 && event.name !== '[redacted]') active.set(key, group);
    }
    group.events.push(event);
    group.latest = event;
    // Move the group to the end, preserving arrival order even within a single batch.
    groups.delete(group.first.id);
    groups.set(group.first.id, group);
  }
  const rows = Array.from(groups.values()).reverse();
  for (const row of rows) {
    if (row.events.length > 1) row.duplicates = countDuplicates(row.events);
  }
  return rows;
}

type Properties = ParsedEvent['properties'];

export function compareProperties(before: Properties, after: Properties) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].sort().map(key => ({
    key, before: before[key], after: after[key],
    status: !Object.hasOwn(before, key) ? 'added' : !Object.hasOwn(after, key) ? 'removed'
      : before[key] === after[key] ? 'unchanged' : 'changed',
  }));
}
