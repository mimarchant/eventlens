// Render the production UI offline with synthetic storage, never a real browsing profile.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = resolve('.output/chrome-mv3');
const manifest = JSON.parse(await readFile(root + '/manifest.json', 'utf8'));
const server = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true },
});
async function fixture() {
  const { append } = await server.ssrLoadModule('/core/session.ts');
  const { beginFlow, parseFlow } = await server.ssrLoadModule('/core/flow.ts');
  const { beginValidation, parsePlan } = await server.ssrLoadModule('/core/tracking.ts');
  const { makeSnapshot } = await server.ssrLoadModule('/core/comparison.ts');
  const steps = [
    ['amplitude', 'quote_started'], ['gtm', 'view_item_list'], ['ga4', 'view_item_list'],
    ['amplitude', 'plan_selected'], ['gtm', 'begin_checkout'], ['ga4', 'begin_checkout'],
    ['amplitude', 'payment_started'], ['amplitude', 'quote_completed'],
  ].map(([provider, name]) => ({ provider, name }));
  const plan = parsePlan({ version: 1, events: steps.map(step => ({
    ...step, fields: [{ key: 'step', type: 'number' }],
  })) });
  const start = {
    origin: 'https://demo.example', recording: true, events: [], includeLayer: true, sampledLayer: true,
    validation: { ...beginValidation(plan), started: true, sampledLayer: true },
    flow: { ...beginFlow(parseFlow({ name: 'Checkout', steps })), started: true, sampledLayer: true },
  };
  const events = [0, 1, 2, 3, 3, 4, 5, 6, 6, 6].map((i, id) => {
    const { name, provider } = steps[i];
    const layer = provider === 'gtm';
    return {
      name, provider, id: 'demo-' + id, timestamp: Date.UTC(2026, 0, 1, 12, 34, i * 2, id * 72),
      source: layer ? 'dataLayer' : 'network', status: 'captured',
      transport: layer ? 'dataLayer' : 'Fetch / XHR',
      format: layer ? 'Object' : provider === 'ga4' ? 'Collect' : 'JSON',
      properties: { section: i < 4 ? 'plans' : 'checkout', button_name: id === 9 ? 'confirm' : 'continue' },
      fieldTypes: { step: i === 3 ? 'string' : 'number' },
    };
  });
  const session = { ...append(start, start.origin, events), recording: false };
  const seed = Array.from(crypto.getRandomValues(new Uint8Array(32)));
  const previous = events.filter((_, i) => ![4, 7, 8, 9].includes(i));
  const snapshots = [
    await makeSnapshot(session, 'Checkout B', seed),
    await makeSnapshot({ ...session, events: previous }, 'Checkout A', seed),
  ];
  return { session, archive: { seed, snapshots }, version: manifest.version };
}
const fixtureData = await fixture().finally(() => server.close());
const browser = await chromium.launch({ channel: 'chromium', executablePath: process.env.CHROMIUM_PATH });
try {
  for (const lang of ['en', 'es']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: lang, timezoneId: 'UTC' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'http://localhost:4166') return route.abort();
      return route.fulfill({ path: root + url.pathname });
    });
    await page.addInitScript(({ lang, session, archive, version }) => {
      const tab = { id: 2, url: session.origin };
      const listener = { addListener() {}, removeListener() {} };
      Object.assign(window.chrome ??= {}, {
        i18n: { getUILanguage: () => lang },
        runtime: { getManifest: () => ({ version }), onMessage: listener },
        tabs: { get: async () => tab, onActivated: listener, onUpdated: listener, onRemoved: listener },
        storage: {
          onChanged: listener, session: { get: async () => ({ 'capture:2': session }) },
          local: { get: async () => ({ language: lang, welcomeSeen: true, sessionComparisonsV1: archive }) },
        },
      });
    }, { lang, ...fixtureData });
    await mkdir('store/screenshots/' + lang, { recursive: true });
    if (process.env.REFRESH_PREVIEWS) await mkdir('docs/' + lang, { recursive: true });
    await page.goto('http://localhost:4166/sidepanel.html?source=2');
    await page.locator('article').first().waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'), lang);
    for (const view of ['Live', 'Inspector', 'Validator', 'Flows', 'Compare']) {
      await page.locator('#tab-' + view).click();
      const panel = page.locator('#view-' + view);
      await panel.waitFor();
      assert.match(await panel.textContent(), /payment_started|quote_started|Checkout B/);
      await page.mouse.move(0, 0);
      await page.screenshot({ path: 'store/screenshots/' + lang + '/' + view + '.png' });
      if (process.env.REFRESH_PREVIEWS) {
        await page.screenshot({ path: 'docs/' + lang + '/' + view + '.jpg', quality: 87 });
      }
      console.log(lang, view, '1280 × 800');
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  const promo = await browser.newPage();
  for (const [width, height] of [[440, 280], [1400, 560]]) {
    await promo.setViewportSize({ width, height });
    await promo.goto(pathToFileURL(resolve('store/promo.html')).href);
    await promo.locator('img').evaluate(image => image.decode());
    await promo.screenshot({ path: 'store/screenshots/promo-' + width + '.png' });
  }
  const site = await browser.newPage({ locale: 'es' });
  await site.goto(pathToFileURL(resolve('docs/index.html')).href);
  for (const lang of ['es', 'en']) {
    assert.equal(await site.locator('html').getAttribute('lang'), lang);
    for (const width of [360, 1366]) {
      await site.setViewportSize({ width, height: 820 });
      for (const button of await site.locator('[data-view]').all()) {
        await button.click();
        await site.locator('#zoom img').evaluate(img => img.decode());
        assert.equal(await button.getAttribute('aria-pressed'), 'true');
        assert.ok(await site.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
    }
    await site.locator('#locale').click();
  }
  console.log('Promo tiles and bilingual landing page passed');
} finally {
  await browser.close();
}
