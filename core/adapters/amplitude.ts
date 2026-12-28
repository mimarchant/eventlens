import type { ParsedEvent } from '../../types/analytics';
import { MAX_BYTES, normalize, record } from './shared';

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
      if (!record(event)) continue;
      const parsed = normalize(event.event_type, event.event_properties);
      if (parsed) result.push(parsed);
    }
    return result;
  } catch {
    return [];
  }
}
