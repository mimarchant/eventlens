import type { Rule } from '../../types/tracking';
import { fieldKeys } from '../tracking';
import type { ParsedEvent } from '../../types/analytics';
import { allowed, MAX_BYTES, normalize, readBody, record } from './shared';

type Body = chrome.webRequest.OnBeforeRequestDetails['requestBody'];

function collect(query: URLSearchParams, row: URLSearchParams, rules: Rule[], keys: string[]) {
  const get = (key: string) => row.get(key) ?? query.get(key);
  if (get('v') !== '2' || !/^G-[A-Z0-9]+$/i.test(get('tid') ?? '')) return;
  const properties: Record<string, unknown> = {};
  for (const key of keys) {
    const field = get('ep.' + key);
    const number = get('epn.' + key);
    if (field !== null) properties[key] = field;
    else if (number !== null) properties[key] = number.trim() ? Number(number) : NaN;
  }
  return normalize(get('en'), properties, rules);
}

export async function parseGA4(url: URL, body?: Body, rules: Rule[] = []): Promise<ParsedEvent[]> {
  const keys = [...new Set([...allowed, ...fieldKeys(rules)])];
  if (url.search.length > MAX_BYTES || body?.error) return [];
  const query = url.searchParams;
  const raw = body?.raw?.length ? await readBody(body) : undefined;
  if (body?.raw?.length && !raw) return [];
  if (url.pathname.replace(/\/$/, '') === '/mp/collect') {
    try {
      const data: unknown = JSON.parse(raw?.text ?? '');
      if (!record(data) || !Array.isArray(data.events)) return [];
      return data.events.slice(-300).flatMap(item => {
        if (!record(item)) return [];
        return normalize(item.name, item.params, rules) ?? [];
      });
    } catch { return []; }
  }
  if (body?.formData) {
    const row = new URLSearchParams();
    let size = 0;
    for (const [key, values] of Object.entries(body.formData)) {
      const value = values[0];
      if (typeof value !== 'string') continue;
      if ((size += key.length + value.length) > MAX_BYTES) return [];
      row.set(key, value);
    }
    const event = collect(query, row, rules, keys);
    return event ? [event] : [];
  }
  const rows = raw?.text.trim().split(/\r?\n/).filter(Boolean) ?? [];
  // In a multi-event hit, common parameters stay in the URL. Each line is one hit.
  return (rows.length ? rows.slice(-300) : ['']).flatMap(line =>
    collect(query, new URLSearchParams(line), rules, keys) ?? []);
}
