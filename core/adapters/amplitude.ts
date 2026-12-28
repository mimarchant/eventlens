import type { ParsedEvent } from '../../types/analytics';

export const MAX_BYTES = 1024 * 1024;
const allowed = ['button_name', 'section', 'page', 'event_category', 'action', 'label'];

function clean(value: string) {
  const text = value.trim().split(/[?#]/, 1)[0] ?? '';
  if (/@|\b\d{7,}\b|\b(?:bearer|token|password|secret)\b|[a-z0-9_-]{32,}/i.test(text)) {
    return '[redacted]';
  }
  return text.replace(/[\u0000-\u001f]/g, '').slice(0, 120);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseAmplitudePayload(input: unknown): ParsedEvent[] {
  try {
    let data = input;
    if (typeof data === 'string') {
      if (data.length > MAX_BYTES) return [];
      const text = data.trim();
      if (text.startsWith('{') || text.startsWith('[')) data = JSON.parse(text);
      else {
        const form = new URLSearchParams(text);
        data = JSON.parse(form.get('e') ?? form.get('events') ?? 'null');
      }
    }
    const events = record(data) ? data.events : data;
    if (!Array.isArray(events)) return [];
    const result: ParsedEvent[] = [];
    for (const event of events.slice(-300)) {
      if (!record(event) || typeof event.event_type !== 'string') continue;
      const name = clean(event.event_type);
      if (!name) continue;
      const properties: ParsedEvent['properties'] = {};
      if (record(event.event_properties)) {
        for (const key of allowed) {
          const value = event.event_properties[key];
          if (typeof value === 'string') properties[key] = clean(value);
          else if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e6)) {
            properties[key] = value;
          }
        }
      }
      result.push({ name, properties });
    }
    return result;
  } catch {
    return [];
  }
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
