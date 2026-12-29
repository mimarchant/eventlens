import { readFile } from 'node:fs/promises';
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
    locale: 'en-US',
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
  const section = name => panel.getByRole('tab', { name, exact: true }).click();
  const click = name => panel.getByRole('button', { name, exact: true }).click();
  await activate(first);
  const tour = panel.getByRole('dialog');
  await tour.getByText('Welcome to EventLens').waitFor();
  await panel.keyboard.press('r');
  await click('Next');
  await click('Back');
  await click('Next');
  await click('Next');
  await click('Get started');
  await panel.waitForFunction(async () => (await chrome.storage.local.get('welcomeSeen')).welcomeSeen);
  await panel.reload();
  await panel.getByText(origin, { exact: true }).waitFor();
  await panel.getByTitle('Keyboard shortcuts').click();
  await click('Quick tour');
  await click('Skip tour');
  await panel.getByTitle('Keyboard shortcuts').click();
  console.log('Onboarding, persistence and replay passed');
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
  await section('Live');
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
  await section('Live');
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
  await section('Live');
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
  // Test the actual edit, file import and browser download paths.
  async function exported(button, filename) {
    const pending = panel.waitForEvent('download');
    await click(button);
    const download = await pending;
    assert.equal(download.suggestedFilename(), filename);
    return JSON.parse(await readFile(await download.path(), 'utf8'));
  }
  const validator = panel.locator('.validator');
  await section('Validator');
  await click('Create plan');
  await panel.getByLabel('Event name').fill('cotizacion_iniciada');
  await section('Live');
  await section('Validator');
  assert.equal(await panel.getByLabel('Event name').inputValue(), 'cotizacion_iniciada');
  await click('Add property');
  await panel.getByLabel('Property name').fill('step');
  await panel.getByLabel('Expected type').selectOption('number');
  await click('Apply plan');
  await validator.getByText('Ready', { exact: true }).waitFor();
  const saved = await exported('Export plan', 'eventlens-plan.json');
  assert.deepEqual(saved, { version: 1, events: [
    { provider: 'amplitude', name: 'cotizacion_iniciada', fields: [{ key: 'step', type: 'number' }] },
  ] });
  const upload = validator.locator('input[type=file]');
  await upload.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await validator.getByRole('alert').waitFor();
  assert.equal(await validator.locator('.rule').count(), 1);
  await upload.setInputFiles(resolve('demo/tracking-plan.json'));
  await click('Apply plan');
  await validator.locator('.rule').nth(3).waitFor();
  assert.deepEqual(await exported('Export plan', 'eventlens-plan.json'),
    JSON.parse(await readFile('demo/tracking-plan.json', 'utf8')));
  await click('Start recording');
  await first.locator('#validate').click();
  await count(2);
  await first.locator('#compare').click();
  await count(4);
  await validator.getByText('4 checked · 1 failed · 0 not seen', { exact: true }).waitFor();
  assert.equal(await validator.getByText('Passed', { exact: true }).count(), 2);
  await click('Pause recording');
  await validator.getByText('4 checked · 1 failed · 1 not seen', { exact: true }).waitFor();
  await validator.getByText('missing × 1', { exact: true }).waitFor();
  const qa = await exported('Export QA report', 'eventlens-qa.json');
  assert.deepEqual(qa.events.map(row => row.status), ['Failed', 'Passed', 'Passed', 'Not seen']);
  assert.deepEqual(qa.events[0].fields[2].observed, { number: 1, string: 1 });
  assert.doesNotMatch(JSON.stringify(qa), /demo-product|127\.0\.0\.1|continue|demo-user|example.invalid|timestamp/);
  assert.doesNotMatch(JSON.stringify(await panel.evaluate(() => chrome.storage.session.get(null))), /demo-product|demo-user|example.invalid/);
  await click('Clear');
  await count(0);
  assert.equal(await validator.getByText('Ready', { exact: true }).count(), 4);
  const inspector = panel.locator('.flow');
  await section('Flows');
  await click('From tracking plan');
  assert.equal(await inspector.locator('.edit-step').count(), 4);
  assert.equal(await inspector.getByLabel('Step 2 provider').inputValue(), 'gtm');
  await inspector.getByRole('button', { name: 'Cancel' }).click();
  await section('Validator');
  await click('Edit plan');
  for (let i = 0; i < 4; i++) await validator.getByRole('button', { name: 'Remove event' }).first().click();
  await click('Remove plan and counts');
  await validator.getByText('Set up a plan').waitFor();
  await section('Flows');
  await click('New flow');
  await inspector.getByLabel('Flow name').fill('New checkout');
  await inspector.getByLabel('Step 1 event').fill('one');
  await inspector.getByLabel('Step 2 event').fill('one');
  await click('Apply flow');
  await inspector.getByRole('alert').waitFor();
  await inspector.getByLabel('Step 2 event').fill('two');
  await click('Move step 2 up');
  assert.equal(await inspector.getByLabel('Step 1 event').inputValue(), 'two');
  await inspector.getByRole('button', { name: 'Cancel' }).click();
  await click('Use demo flow');
  await click('Apply flow');
  await inspector.getByText('Insurance checkout', { exact: true }).waitFor();
  await click('Start recording');
  await first.locator('#flow').click();
  await count(5);
  assert.match(await inspector.locator('.path').innerText(), /Pending/);
  await click('Pause recording');
  await inspector.getByText(/4\/5 steps · 1 repeat · 1 out of order · 1 not seen/).waitFor();
  assert.deepEqual(await inspector.locator('.trace .number').allTextContents(), ['1', '3', '3', '2', '5']);
  const flowQA = await exported('Export flow QA', 'eventlens-flow-qa.json');
  assert.deepEqual(flowQA.steps.map(s => s.status), ['Seen', 'Out of order', 'Seen', 'Not seen', 'Seen']);
  assert.equal(flowQA.timeline[2].gapMs, 0);
  assert.equal(flowQA.timeline[2].repeat, true);
  assert.doesNotMatch(JSON.stringify(flowQA), /127\.0\.0\.1|continue|demo-user|timestamp|lastTime|properties/);
  await click('Save locally');
  await inspector.getByText('Flow saved on this device.').waitFor();
  const local = await panel.evaluate(() => chrome.storage.local.get('flow:Insurance checkout'));
  const definition = local['flow:Insurance checkout'];
  assert.deepEqual(Object.keys(definition).sort(), ['name', 'steps']);
  assert.deepEqual(Object.keys(definition.steps[0]).sort(), ['name', 'provider']);
  await click('Clear');
  await count(0);
  await click('Detach flow');
  await inspector.getByText('Check event order').waitFor();
  await panel.reload();
  await count(0);
  await section('Flows');
  await inspector.locator('.library select').selectOption('Insurance checkout');
  await click('Load flow');
  await click('Apply flow');
  await click('Start recording');
  await first.locator('#complete').click();
  await count(5);
  await click('Pause recording');
  const clean = await exported('Export flow QA', 'eventlens-flow-qa.json');
  assert.equal(clean.seen, 5);
  assert.equal(clean.repeats + clean.outOfOrder + clean.missing, 0);
  assert.deepEqual(clean.timeline.map(t => t.step), [1, 2, 3, 4, 5]);
  await click('Delete saved copy');
  await click('Confirm delete');
  await inspector.getByText('Saved copy deleted.').waitFor();
  assert.deepEqual(await panel.evaluate(() => chrome.storage.local.get('flow:Insurance checkout')), {});
  await click('Clear');
  await count(0);
  const comparison = panel.locator('.comparison');
  const sessionName = comparison.getByLabel('Session name');
  await section('Compare');
  for (const [name, button, size] of [['QA', '#baseline', 4], ['Production', '#candidate', 6]]) {
    await click('Start recording');
    await first.locator(button).click();
    await count(size);
    await sessionName.fill(name);
    assert.ok(await comparison.getByRole('button', { name: 'Save session' }).isDisabled());
    await click('Pause recording');
    await click('Save session');
    await comparison.getByText('Saved ' + name + ' locally.', { exact: true }).waitFor();
    if (name === 'QA') {
      await sessionName.fill(name);
      await click('Save session');
      await comparison.getByText(/already saved/).waitFor();
    }
    await click('Clear');
    await count(0);
  }
  const savedSessions = await panel.evaluate(() => chrome.storage.local.get('sessionComparisonsV1'));
  assert.equal(savedSessions.sessionComparisonsV1.snapshots.length, 2);
  assert.doesNotMatch(JSON.stringify(savedSessions), /127\.0\.0\.1|pay-now|continue|new-checkout|demo-payment|timestamp|demo-user/);
  await panel.reload();
  await count(0);
  await section('Compare');
  await comparison.getByText('2 changed', { exact: true }).waitFor();
  assert.equal(await comparison.locator('.difference').count(), 4);
  await comparison.getByLabel('Hide unchanged').uncheck();
  assert.equal(await comparison.locator('.difference').count(), 5);
  await comparison.getByText('pago_iniciado', { exact: true }).click();
  await comparison.getByText(/Value changed/).waitFor();
  await comparison.getByText(/Type changed/).waitFor();
  const diff = await exported('Export comparison', 'eventlens-comparison.json');
  assert.deepEqual(diff.totals, { added: 1, removed: 1, changed: 2, unchanged: 1, unverified: 0 });
  assert.equal(diff.baseline.label, 'QA');
  assert.equal(diff.events.find(e => e.name === 'cotizacion_iniciada').delta, 2);
  assert.equal(diff.events.find(e => e.name === 'plan_seleccionado').status, 'Removed');
  assert.doesNotMatch(JSON.stringify(diff), /fingerprint|seed|127\.0\.0\.1|pay-now|continue|new-checkout|demo-payment|timestamp|demo-user/);
  await click('Swap sessions');
  const reversed = await exported('Export comparison', 'eventlens-comparison.json');
  assert.equal(reversed.baseline.label, 'Production');
  assert.equal(reversed.events.find(e => e.name === 'cotizacion_iniciada').delta, -2);
  for (const name of ['QA', 'Production']) {
    await comparison.locator('.manage summary').click();
    await click('Delete session ' + name);
    await click('Confirm deletion');
    await comparison.getByText('Deleted ' + name + '.', { exact: true }).waitFor();
  }
  assert.deepEqual(await panel.evaluate(() => chrome.storage.local.get('sessionComparisonsV1')), {});
  await panel.setViewportSize({ width: 320, height: 780 });
  await panel.getByTitle('Light mode', { exact: true }).click();
  await panel.getByTitle('Change language', { exact: true }).click();
  await panel.waitForFunction(async () => {
    const prefs = await chrome.storage.local.get(['theme', 'language']);
    return prefs.theme === 'light' && prefs.language === 'es';
  });
  await panel.reload();
  await count(0);
  await panel.getByText('Iniciar grabación', { exact: true }).waitFor();
  assert.equal(await panel.locator('html').getAttribute('data-theme'), 'light');
  for (const name of ['En vivo', 'Inspector', 'Validador', 'Flujos', 'Comparar']) {
    await section(name);
    assert.ok(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name);
  }
  await panel.keyboard.press('ArrowRight');
  assert.equal(await panel.locator('[aria-selected=true]').innerText(), 'En vivo');
  await panel.keyboard.press('3');
  assert.equal(await panel.locator('[aria-selected=true]').innerText(), 'Validador');
  await panel.keyboard.press('/');
  await panel.keyboard.type('r123');
  assert.equal(await panel.getByRole('searchbox').inputValue(), 'r123');
  await panel.getByRole('searchbox').fill('');
  await panel.getByTitle('Cambiar idioma').click();
  await panel.getByTitle('Dark mode').click();
  await section('Live');
  await panel.keyboard.press('r');
  await panel.getByRole('button', { name: 'Pause recording' }).waitFor();
  const target = await panel.evaluate(async () => (await chrome.tabs.query({active:true, currentWindow:true}))[0].id);
  async function badge(value) {
    await panel.waitForFunction(async ([tabId, expected]) => (await chrome.action.getBadgeText({ tabId })) === expected, [target, value]);
  }
  await badge('0');
  await first.locator('#legacy').click();
  await count(1);
  await badge('1');
  const opening = context.waitForEvent('page');
  await panel.getByTitle('Open in new tab').click();
  const full = await opening;
  await full.waitForURL('chrome-extension://' + id + '/sidepanel.html?source=' + target);
  await full.bringToFront();
  await full.getByText('legacy_quote', { exact: true }).waitFor();
  await full.getByRole('button', { name: 'Pause recording' }).click();
  await full.getByRole('button', { name: 'Start recording' }).waitFor();
  await full.locator('button.event').click();
  await full.getByRole('button', { name: 'Copy JSON' }).click();
  await full.getByText('Copied to clipboard', { exact: true }).waitFor();
  await full.getByRole('button', { name: 'Clear', exact: true }).click();
  await badge('');
  await full.getByTitle('Return to site').click();
  await count(0);
  await first.close();
  await full.getByText(/Source tab closed/).waitFor();
  await full.close();
  console.log('Workspace passed: five tabs, drafts, shortcuts, Spanish, light mode, badge, standalone source binding and clipboard.');
  console.log('Session comparison passed: save, reload, compare, value and type changes, swap, private JSON and deletion.');
  console.log('Flow inspector passed: editor, saved templates, ordering, repeats, omissions, timing, export and reset.');
  console.log('Validator passed: editor, JSON round trip, invalid import, three providers, missing events, QA privacy and reset.');
  console.log('Duplicate checks passed: Amplitude burst, property comparison, filters and saved window.');
  console.log('GA4 and dataLayer passed: opt-in, independent signals, provider filters, search, pause/resume and clear.');
  console.log('Chromium passed: legacy + v2, Beacon, gzip, redaction, per-tab controls, worker restart, reload and cleanup.');
} finally {
  await context?.close();
  server.close();
}
