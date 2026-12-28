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
    await page.goto(origin);
    await page.bringToFront();
    const cdp = await context.newCDPSession(page);
    const { targetInfo } = await cdp.send('Target.getTargetInfo');
    await browser.send('Extensions.triggerAction', { id, targetId: targetInfo.targetId });
    await cdp.detach();
    await panel.getByText(origin, { exact: true }).waitFor();
  }
  async function count(expected) {
    await panel.waitForFunction(n => document.querySelector('[data-count]')?.textContent === String(n), expected);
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
  console.log('Chromium passed: legacy + v2, Beacon, gzip, redaction, per-tab controls, reload and cleanup.');
} finally {
  await context?.close();
  server.close();
}
