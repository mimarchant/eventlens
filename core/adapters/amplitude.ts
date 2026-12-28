/** Parse only event names and a safe allowlist of non-identifying properties. */
export interface ParsedAmplitudeEvent { name: string; properties: Record<string, unknown> }
const ALLOWED = new Set(['button_name', 'section', 'page', 'event_category', 'action', 'label']);

export function parseAmplitudePayload(body: unknown): ParsedAmplitudeEvent[] {
  try {
    let value: unknown = body;
    if (typeof value === 'string') {
      const text = value.trim();
      if (text.startsWith('{')) value = JSON.parse(text);
      else {
        const params = new URLSearchParams(text);
        value = JSON.parse(params.get('e') || params.get('events') || '{}');
      }
    }
    const container = value as { events?: unknown };
    const candidates = Array.isArray(value) ? value : Array.isArray(container?.events) ? container.events : [];
    return candidates.flatMap((item: unknown) => {
      if (!item || typeof item !== 'object') return [];
      const event = item as Record<string, unknown>;
      if (typeof event.event_type !== 'string' || !event.event_type) return [];
      const props = event.event_properties;
      const properties: Record<string, unknown> = {};
      if (props && typeof props === 'object' && !Array.isArray(props)) {
        for (const [key, val] of Object.entries(props)) {
          if (ALLOWED.has(key) && (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean')) {
            properties[key] = val;
          }
        }
      }
      return [{ name: event.event_type, properties }];
    });
  } catch { return []; }
}
