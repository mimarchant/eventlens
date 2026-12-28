import { describe, expect, it } from 'vitest';
import { parseAmplitudePayload } from './amplitude';
import { MAX_BYTES, readBody } from './shared';
import { destination, demoOrigin } from '../endpoints';

const legacy = [{ event_type: 'quote_created', user_id: 'secret' }];
const payload = { api_key: 'private', events: [{
  event_type: 'cotización', device_id: '12345',
  event_properties: { button_name: 'buy', email: 'private@example.org', label: 'user@example.com',
    action: false, section: { nested: 'secret' }, page: '/buy?token=secret#id' },
}] };
const json = JSON.stringify(payload);

describe('Amplitude request parsing', () => {
  it('keeps only selected fields and removes obvious sensitive values', () => {
    expect(parseAmplitudePayload(json)).toEqual([{ name: 'cotización',
      properties: { button_name: 'buy', label: '[redacted]', page: '/buy', action: false } }]);
  });
  it('supports legacy forms and v2 batches on one page without deduplicating real events', () => {
    const form = new URLSearchParams({ e: JSON.stringify(legacy) });
    const v2 = { events: [null, ...payload.events, ...payload.events] };
    expect([form.toString(), v2].flatMap(parseAmplitudePayload).map(e => e.name))
      .toEqual(['quote_created', 'cotización', 'cotización']);
  });
  it('reads parsed form data from Chrome', async () => {
    const result = await readBody({ formData: { e: [JSON.stringify(legacy)] } });
    expect(result?.format).toBe('Legacy form');
    expect(parseAmplitudePayload(result?.text)).toEqual([{ name: 'quote_created', properties: {} }]);
  });
  it('reads multiple byte ranges and gzip', async () => {
    const bytes = new TextEncoder().encode(json);
    const raw = [{ bytes: bytes.slice(0, 3).buffer }, { bytes: bytes.slice(3).buffer }];
    expect((await readBody({ raw }))?.text).toBe(json);
    const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
    const compressed = await new Response(stream).arrayBuffer();
    expect((await readBody({ raw: [{ bytes: compressed }] }))?.text).toBe(json);
  });
  it('rejects oversized and unavailable bodies', async () => {
    const bytes = new ArrayBuffer(MAX_BYTES + 1);
    expect(await readBody({ raw: [{ bytes }] })).toBeUndefined();
    expect(await readBody({ error: 'unavailable' })).toBeUndefined();
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    const compressed = await new Response(stream).arrayBuffer();
    expect(await readBody({ raw: [{ bytes: compressed }] })).toBeUndefined();
  });
  it('ignores malformed messages and blank names', () => {
    for (const body of [null, 'bad', 'e=%', {}, {events:[{event_type:' '}, 12]}]) {
      expect(parseAmplitudePayload(body)).toEqual([]);
    }
  });
});

describe('destination selection', () => {
  it('accepts ingestion endpoints', () => {
    for (const url of ['https://api.amplitude.com/', 'https://api2.amplitude.com/2/httpapi?x=1',
      'https://api.eu.amplitude.com/batch', 'https://api.amplitude.com/httpapi']) {
      expect(destination(url, 'https://example.org')).toBe('amplitude');
    }
  });
  it('rejects lookalikes, invalid paths, and unrelated loopback requests', () => {
    for (const url of ['https://notamplitude.com/batch', 'https://api2.amplitude.com/2/httpapi-other',
      'https://api2.amplitude.com.evil.test/batch', 'http://api.amplitude.com/', 'invalid',
      demoOrigin + '/__eventlens/collect']) expect(destination(url, 'https://example.org')).toBeUndefined();
    expect(destination(demoOrigin + '/__eventlens/collect', demoOrigin)).toBe('amplitude');
  });
});
