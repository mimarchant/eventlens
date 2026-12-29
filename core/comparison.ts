import { allowed, clean } from './adapters/shared';
import type { AnalyticsEvent, Provider, Session } from '../types/analytics';

interface Field {
  key: string;
  types: string[];
  present: number;
  tracked: number;
  fingerprint?: string;
}

interface Summary {
  provider: Provider;
  name: string;
  count: number;
  fields: Field[];
}

export interface Snapshot {
  label: string;
  count: number;
  excluded: number;
  atLimit: boolean;
  sampledLayer: boolean;
  events: Summary[];
}

const identifier = (event: Pick<AnalyticsEvent, 'provider' | 'name'>) => JSON.stringify([event.provider, event.name]);
const safeName = (name: string) => name && name !== '[redacted]' && name === clean(name) && !name.includes('://');

export function checkLabel(label: string) {
  if (!safeName(label) || label.length > 60) throw Error('Use a short session name without URLs or sensitive data.');
}

// Compare sets, not arrival order. Bind each tag to its event and field so unrelated
// fields with equal values do not share a tag. Never include tags in a QA report.
async function summarizeField(events: AnalyticsEvent[], key: string, secret: CryptoKey): Promise<Field> {
  const types = new Set<string>();
  const values = new Set<string>();
  let present = 0;
  let tracked = 0;
  let comparable = allowed.includes(key);
  for (const event of events) {
    const known = event.fieldTypes && Object.hasOwn(event.fieldTypes, key) ? event.fieldTypes[key] : undefined;
    const value = Object.hasOwn(event.properties, key) ? event.properties[key] : undefined;
    if (known === undefined && !allowed.includes(key)) continue;
    tracked++;
    if (known === 'missing' || (known === undefined && value === undefined)) continue;
    present++;
    types.add(known ?? typeof value);
    if (value === undefined || value === '[redacted]') comparable = false;
    else values.add(JSON.stringify(value));
  }
  const field: Field = { key, present, tracked, types: [...types].sort() };
  if (comparable && values.size) {
    const data = JSON.stringify([identifier(events[0]!), key, [...values].sort()]);
    const tag = await crypto.subtle.sign('HMAC', secret, new TextEncoder().encode(data));
    field.fingerprint = btoa(String.fromCharCode(...new Uint8Array(tag)));
  }
  return field;
}

export async function makeSnapshot(session: Session, label: string, seed: number[]): Promise<Snapshot> {
  checkLabel(label);
  if (session.recording) throw Error('Pause recording to save a session.');
  const secret = await crypto.subtle.importKey('raw', new Uint8Array(seed), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const groups = new Map<string, AnalyticsEvent[]>();
  let excluded = 0;
  for (const event of session.events) {
    if (!safeName(event.name)) {
      excluded++;
      continue;
    }
    const id = identifier(event);
    const group = groups.get(id) ?? [];
    group.push(event);
    groups.set(id, group);
  }
  if (!groups.size) throw Error('No events with usable names to save.');
  const events = await Promise.all([...groups.values()].map(async group => {
    const keys = new Set(group.flatMap(e => [...Object.keys(e.properties), ...Object.keys(e.fieldTypes ?? {})]));
    const fields = await Promise.all([...keys].sort().map(key => summarizeField(group, key, secret)));
    const { provider, name } = group[0]!;
    return { provider, name, count: group.length, fields };
  }));
  return {
    label, events, count: session.events.length - excluded, excluded, atLimit: session.events.length >= 300,
    sampledLayer: !!session.sampledLayer || events.some(e => e.provider === 'gtm'),
  };
}

function view(event: Summary, key: string) {
  const field = event.fields.find(f => f.key === key);
  const tracked = field?.tracked ?? (allowed.includes(key) ? event.count : 0);
  return { present: field?.present ?? 0, types: field?.types ?? [], tracked };
}

function compareField(a: Summary, b: Summary, key: string) {
  const before = view(a, key);
  const after = view(b, key);
  const left = a.fields.find(f => f.key === key)?.fingerprint;
  const right = b.fields.find(f => f.key === key)?.fingerprint;
  const reasons: string[] = [];
  let incomplete = before.tracked !== a.count || after.tracked !== b.count;
  if (incomplete) reasons.push('Tracking differs');
  else if (!before.present && after.present) reasons.push('Newly visible');
  else if (before.present && !after.present) reasons.push('No longer visible');
  else if (before.present && after.present) {
    if (before.present * b.count !== after.present * a.count) reasons.push('Presence changed');
    if (before.types.join() !== after.types.join()) reasons.push('Type changed');
    else if (left && right && left !== right) reasons.push('Value changed');
    else if (allowed.includes(key) && (!left || !right) && !reasons.length) {
      incomplete = true;
      reasons.push('Values hidden');
    }
  }
  return { key, before, after, reasons, incomplete, valuesCompared: !!left && !!right };
}

function compareEvent(a: Summary | undefined, b: Summary | undefined, bothSampled: boolean) {
  const { provider, name } = (a ?? b)!;
  const keys = new Set([...(a?.fields ?? []), ...(b?.fields ?? [])].map(f => f.key));
  const fields = a && b ? [...keys].sort().map(key => compareField(a, b, key)) : [];
  const delta = (b?.count ?? 0) - (a?.count ?? 0);
  const changed = delta !== 0 || fields.some(f => !f.incomplete && f.reasons.length);
  const status = provider === 'gtm' && !bothSampled ? 'Unverified'
    : !a ? 'Added' : !b ? 'Removed' : changed ? 'Changed'
    : fields.some(f => f.incomplete) ? 'Unverified' : 'Unchanged';
  return { provider, name, status, before: a?.count ?? 0, after: b?.count ?? 0, delta, fields };
}

function metadata({ label, count, excluded, atLimit, sampledLayer }: Snapshot) {
  return { label, count, excluded, atLimit, sampledLayer };
}

export function compareSessions(a: Snapshot, b: Snapshot) {
  const left = new Map(a.events.map(e => [identifier(e), e]));
  const right = new Map(b.events.map(e => [identifier(e), e]));
  const keys = new Set([...left.keys(), ...right.keys()]);
  const events = [...keys].sort().map(key => compareEvent(left.get(key), right.get(key), a.sampledLayer && b.sampledLayer));
  const count = (status: string) => events.filter(e => e.status === status).length;
  const totals = {
    added: count('Added'), removed: count('Removed'), changed: count('Changed'),
    unverified: count('Unverified'), unchanged: count('Unchanged'),
  };
  return { version: 1, baseline: metadata(a), candidate: metadata(b), totals, events };
}
