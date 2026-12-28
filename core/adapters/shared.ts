import type { Rule, ObservedType } from '../../types/tracking';
import type { ParsedEvent } from '../../types/analytics';

export const MAX_BYTES = 1024 * 1024;
export const allowed = ['button_name', 'section', 'page', 'event_category', 'action', 'label'];

export function clean(value: string) {
  const text = value.trim().split(/[?#]/, 1)[0] ?? '';
  if (/@|\b\d{7,}\b|\b(?:bearer|token|password|secret)\b|[a-z0-9_-]{32,}/i.test(text)) {
    return '[redacted]';
  }
  return text.replace(/[\u0000-\u001f]/g, '').slice(0, 120);
}

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function observed(raw: unknown, key: string): ObservedType {
  if (!record(raw) || !Object.hasOwn(raw, key)) return 'missing';
  const value = raw[key];
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'object') return 'object';
  if (typeof value === 'number' && Number.isFinite(value)) return 'number';
  if (typeof value === 'string') return 'string';
  if (typeof value === 'boolean') return 'boolean';
  return 'invalid';
}

export function normalize(rawName: unknown, raw: unknown, rules: Rule[] = []): ParsedEvent | undefined {
  if (typeof rawName !== 'string') return;
  const name = clean(rawName);
  if (!name) return;
  const properties: ParsedEvent['properties'] = {};
  if (record(raw)) {
    for (const key of allowed) {
      const value = raw[key];
      if (typeof value === 'string') properties[key] = clean(value);
      else if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e6)) {
        properties[key] = value;
      }
    }
  }
  const rule = rules.find(item => item.name === name);
  if (!rule?.fields.length) return { name, properties };
  const fieldTypes = Object.fromEntries(rule.fields.map(({ key }) => [key, observed(raw, key)]));
  return { name, properties, fieldTypes };
}

// Keep both the compressed input and the expanded body bounded.
export async function readBody(body: chrome.webRequest.OnBeforeRequestDetails['requestBody']) {
  if (!body || body.error) return;
  const field = (body.formData?.e ?? body.formData?.events)?.[0];
  if (typeof field === 'string' && field.length <= MAX_BYTES) {
    return { text: field, format: 'Legacy form' as const };
  }
  if (!body.raw?.length) return;
  let length = 0;
  const parts: ArrayBuffer[] = [];
  for (const part of body.raw) {
    if (!part.bytes || (length += part.bytes.byteLength) > MAX_BYTES) return;
    parts.push(part.bytes);
  }
  const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
  let text: string;
  if (bytes[0] === 31 && bytes[1] === 139) {
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const decoder = new TextDecoder();
    let total = 0;
    text = '';
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if ((total += chunk.value.byteLength) > MAX_BYTES) {
        await reader.cancel();
        return;
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
  } else text = new TextDecoder().decode(bytes);
  const format = /^[\s]*[\[{]/.test(text) ? 'JSON' : 'Legacy form';
  return { text, format } as const;
}
