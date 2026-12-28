import { expect, it } from 'vitest';
import { destination } from '../endpoints';
import { parseGA4 } from './ga4';
import { MAX_BYTES } from './shared';

const base = 'https://www.google-analytics.com/g/collect?v=2&tid=G-DEMO&cid=secret';
const raw = (text: string) => ({ raw: [{ bytes: new TextEncoder().encode(text).buffer }] });

it('limits Google traffic to exact ingestion hosts and paths', () => {
  const site = 'https://example.com';
  expect(destination(base, site)).toBe('ga4');
  expect(destination('https://region1.google-analytics.com/mp/collect', site)).toBe('ga4');
  for (const path of ['https://www.google-analytics.com.invalid/g/collect',
    'https://www.google-analytics.com/g/collect-extra', 'https://www.google-analytics.com:444/g/collect',
    'http://www.google-analytics.com/g/collect', 'http://127.0.0.1:4173/__eventlens/g/collect']) {
    expect(destination(path, site)).toBeUndefined();
  }
});

it('decodes GET parameters and keeps only allowed fields', async () => {
  expect(await parseGA4(new URL(base + '&en=quote&ep.label=cl%C3%A1sico&ep.email=secret&epn.action=3')))
    .toEqual([{ name: 'quote', properties: { label: 'clásico', action: 3 } }]);
});

it('reads newline batches and does not manufacture an extra event from the query', async () => {
  expect(await parseGA4(new URL(base + '&en=ignored&ep.section=hero'),
    raw('en=view_item\r\nen=add_to_cart&ep.section=shop\n'))).toEqual([
    { name: 'view_item', properties: { section: 'hero' } },
    { name: 'add_to_cart', properties: { section: 'shop' } },
  ]);
});

it('supports parsed form fields and redacts direct email values', async () => {
  expect(await parseGA4(new URL(base), { formData: { en: ['clicked'], 'ep.label': ['user@example.org'] } }))
    .toEqual([{ name: 'clicked', properties: { label: '[redacted]' } }]);
});

it('filters Measurement Protocol secrets, client IDs, and nested values', async () => {
  const url = new URL('https://region1.google-analytics.com/mp/collect?api_secret=secret');
  const json = JSON.stringify({ client_id: 'secret', events: [null, { name: 'buy',
    params: { action: 'submit', label: { email: 'secret' }, user_id: 'secret' } }] });
  expect(await parseGA4(url, raw(json))).toEqual([{ name: 'buy', properties: { action: 'submit' } }]);
  expect(await parseGA4(url, raw('bad'))).toEqual([]);
});

it('skips invalid, oversized and non-GA4 requests', async () => {
  for (const url of [base, base.replace('G-DEMO', 'UA-123') + '&en=test', base.replace('v=2', 'v=1') + '&en=test']) {
    expect(await parseGA4(new URL(url))).toEqual([]);
  }
  expect(await parseGA4(new URL(base + '&en=ignored'), raw('x'.repeat(MAX_BYTES + 1)))).toEqual([]);
});
