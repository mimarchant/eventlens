import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { once } from 'node:events';
import { chromium } from 'playwright-core';
import { serve, origin } from '../demo/server.mjs';

const path = resolve('.output/chrome-mv3');
const server = serve();
await once(server, 'listening');
let context;
try {
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
    args: ['--enable-unsafe-extension-debugging', '--disable-extensions-except=' + path, '--load-extension=' + path],
  });
  context.setDefaultTimeout(10000);
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const id = new URL(worker.url()).hostname;
  const browser = await context.browser().newBrowserCDPSession();
  const panel = await context.newPage();
  await panel.goto('chrome-extension://' + id + '/sidepanel.html');
  const first = await context.newPage();
  const second = await context.newPage();
  async function activate(page) {
    // CDP exposes separate page and tab targets. The action needs the latter.
    await page.goto(origin + (page === first ? '/#first' : '/#second'));
    await page.bringToFront();
    const { targetInfos } = await browser.send('Target.getTargets', { filter: [{ type: 'tab' }] });
    const tab = targetInfos.find(t => t.type === 'tab' && t.url === page.url());
    assert.ok(tab, 'No tab target for ' + page.url() + ' in ' + JSON.stringify(targetInfos.map(t => t.url)));
    await browser.send('Extensions.triggerAction', { id, targetId: tab.targetId });
    await panel.getByText(origin, { exact: true }).waitFor();
  }
  async function count(expected) {
    try {
      await panel.waitForFunction(n => document.querySelector('[data-count]')?.textContent === String(n), expected);
    } catch (error) {
      console.error('Expected', expected, 'events. Panel text:', await panel.locator('main').textContent());
      throw error;
    }
  }
  const click = name => panel.getByRole('button', { name, exact: true }).click();
  await activate(first);
  await click('Start recording');
  await first.locator('#both').click();
  await count(3);
  await first.locator('#beacon').click();
  await count(4);
  await first.locator('#gzip').click();
  await count(5);
  assert.deepEqual((await panel.locator('article b').allTextContents()).sort(),
    ['compressed_quote', 'legacy_quote', 'page_exit', 'plan_selected', 'quote_completed']);
  const state = await panel.evaluate(() => chrome.storage.session.get(null));
  assert.doesNotMatch(JSON.stringify(state), /demo-user|example.invalid|email/);
  await activate(second);
  await count(0);
  await second.locator('#both').click();
  await second.getByText(/both dispatched/).waitFor();
  await click('Start recording');
  await second.locator('#legacy').click();
  await count(1);
  await click('Pause recording');
  await second.locator('#v2').click();
  await second.getByText(/v2 dispatched/).waitFor();
  await first.bringToFront();
  await count(5);
  // Stop the worker in this isolated profile and let the next upload wake it.
  const cdp = await context.newCDPSession(first);
  await cdp.send('ServiceWorker.enable');
  const stopped = new Promise((done, fail) => {
    const timer = setTimeout(() => fail(Error('Extension worker did not stop')), 10000);
    cdp.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
      if (versions.some(v => v.scriptURL === worker.url() && v.runningStatus === 'stopped')) {
        clearTimeout(timer);
        done();
      }
    });
  });
  await cdp.send('ServiceWorker.stopAllWorkers');
  await stopped;
  await cdp.detach();
  await first.reload();
  await first.locator('#legacy').click();
  await count(6);
  await click('Clear');
  await count(0);
  await second.bringToFront();
  await count(1);
  await second.close();
  await count(0);
  await panel.waitForFunction(async () => Object.keys(await chrome.storage.session.get(null)).filter(k => k.startsWith('capture:')).length === 1);
  await click('Pause recording');
  await first.locator('#layer').click();
  await panel.getByLabel('Include GTM dataLayer').check();
  await click('Start recording');
  await first.locator('#compare').click();
  await count(2);
  assert.deepEqual(await panel.locator('article b').allTextContents(), ['begin_checkout', 'begin_checkout']);
  await panel.locator('[data-provider=gtm]').click();
  await panel.getByLabel('Compare with').selectOption({ index: 1 });
  assert.match(await panel.locator('tbody').innerText(), /unchanged/);
  await panel.locator('[data-provider=gtm]').click();
  await click('GTM');
  assert.equal(await panel.locator('[data-provider=gtm]').count(), 1);
  assert.equal(await panel.locator('article').count(), 1);
  await click('GA4');
  assert.equal(await panel.locator('[data-provider=ga4]').count(), 1);
  await first.locator('#layer').click();
  await count(4);
  assert.equal(await panel.locator('article').count(), 1);
  await first.locator('#ga4').click();
  await count(6);
  assert.deepEqual((await panel.locator('article b').allTextContents()).sort(),
    ['add_to_cart', 'begin_checkout', 'view_item']);
  await click('GTM');
  assert.deepEqual((await panel.locator('article b').allTextContents()).sort(),
    ['begin_checkout', 'cart_opened', 'shipping_selected']);
  await panel.getByRole('searchbox').fill('shipping');
  assert.equal(await panel.locator('article').count(), 1);
  await panel.locator('article button').click();
  assert.match(await panel.locator('pre').innerText(), /express/);
  assert.doesNotMatch(JSON.stringify(await panel.evaluate(() => chrome.storage.session.get(null))),
    /demo-user|example.invalid|email|G-DEMO|before_recording/);
  await click('Clear');
  await count(0);
  await first.locator('#layer').click();
  await count(2);
  await click('Pause recording');
  await first.locator('#layer').click();
  await click('Start recording');
  await first.locator('#compare').click();
  await count(4);
  await click('Pause recording');
  await count(4);
  await click('Clear');
  await count(0);
  await click('Start recording');
  await first.locator('#burst').click();
  await count(101);
  assert.equal(await panel.locator('article').count(), 1);
  await panel.getByText('High volume', { exact: true }).waitFor();
  await panel.getByText('99 possible duplicates', { exact: true }).waitFor();
  await panel.locator('button.event').click();
  const change = panel.locator('tr.changed');
  assert.match(await change.innerText(), /button_name.*continue.*back/s);
  await panel.getByLabel('Event A', { exact: true }).selectOption({ index: 1 });
  await panel.getByLabel('Compare with').selectOption({ index: 1 });
  assert.equal(await change.count(), 0);
  assert.equal(await panel.locator('tr.unchanged').count(), 2);
  await first.locator('#legacy').click();
  await count(102);
  await panel.getByLabel('Repeats only').check();
  assert.equal(await panel.locator('article').count(), 1);
  await panel.getByLabel('Group within').selectOption('0');
  assert.equal(await panel.locator('article').count(), 102);
  await panel.getByLabel('Group within').selectOption('250');
  await panel.waitForFunction(async () => (await chrome.storage.local.get('repeatWindow')).repeatWindow === 250);
  await panel.reload();
  await count(102);
  await panel.waitForFunction(() => document.querySelector('.settings select')?.value === '250');
  assert.equal(await panel.locator('article').count(), 2);
  await click('Pause recording');
  await click('Clear');
  await count(0);
  assert.equal(await panel.locator('article').count(), 0);
  console.log('Duplicate checks passed: Amplitude burst, property comparison, filters and saved window.');
  console.log('GA4 and dataLayer passed: opt-in, independent signals, provider filters, search, pause/resume and clear.');
  console.log('Chromium passed: legacy + v2, Beacon, gzip, redaction, per-tab controls, worker restart, reload and cleanup.');
} finally {
  await context?.close();
  server.close();
}
