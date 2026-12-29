import { badgeText, sourceId } from '../core/workspace';
import { beginFlow, parseFlow } from '../core/flow';
import { beginValidation, parsePlan, rulesFor } from '../core/tracking';
import { defineBackground } from 'wxt/utils/define-background';
import { parseAmplitude } from '../core/adapters/amplitude';
import { readBody } from '../core/adapters/shared';
import { parseGA4 } from '../core/adapters/ga4';
import { sampleLayer } from '../core/adapters/gtm';
import { destination, demoOrigin, filters } from '../core/endpoints';
import { append, createQueue, forOrigin } from '../core/session';
import { sessionKey, type Session, type AnalyticsEvent, type NetworkProvider } from '../types/analytics';

const enqueue = createQueue();
async function read(tabId: number): Promise<Session | undefined> {
  const key = sessionKey(tabId);
  return (await chrome.storage.session.get(key))[key];
}

function originOf(tab: chrome.tabs.Tab) {
  return tab.url && /^https?:\/\//.test(tab.url) ? new URL(tab.url).origin : '';
}

async function capture(request: chrome.webRequest.OnBeforeRequestDetails, provider: NetworkProvider) {
  const { tabId, initiator, requestBody } = request;
  const session = await read(tabId);
  if (!initiator || !session?.recording || session.origin !== initiator) return;
  const url = new URL(request.url);
  const body = provider === 'amplitude' ? await readBody(requestBody) : undefined;
  const rules = rulesFor(session.validation?.plan, provider);
  const parsed = provider === 'ga4' ? await parseGA4(url, requestBody, rules) : parseAmplitude(body?.text, rules);
  const events = parsed.map<AnalyticsEvent>(event => ({
    ...event,
    id: crypto.randomUUID(),
    provider,
    timestamp: Math.round(request.timeStamp),
    source: url.origin === demoOrigin ? 'demo' : 'network',
    status: 'captured',
    format: body?.format ?? (url.pathname.startsWith('/mp/') ? 'Measurement Protocol' : 'Collect'),
    transport: request.type === 'ping' ? 'Beacon' : request.type === 'image' ? 'Pixel' : 'Fetch / XHR',
  }));
  const updated = append(session, initiator, events);
  if (updated !== session) await chrome.storage.session.set({ [sessionKey(tabId)]: updated });
}

export default defineBackground(() => {
  void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  // A badge belongs to the inspected tab, including while the panel is closed.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'session') return;
    for (const [key, change] of Object.entries(changes)) {
      if (!/^capture:\d+$/.test(key)) continue;
      const tabId = Number(key.slice('capture:'.length));
      const state = change.newValue as Session | undefined;
      const text = state ? badgeText(state.events.length, state.recording) : '';
      void chrome.action.setBadgeText({ tabId, text }).catch(() => {});
      if (text) void chrome.action.setBadgeBackgroundColor({
        tabId, color: state?.recording ? '#067766' : '#565579',
      }).catch(() => {});
    }
  });

  chrome.action.onClicked.addListener(tab => {
    if (tab.id !== undefined) {
      void chrome.sidePanel.open({ windowId: tab.windowId }).catch(console.error);
      void chrome.runtime.sendMessage({ type: 'ACCESS_CHANGED' }).catch(() => {});
    }
  });

  chrome.webRequest.onBeforeRequest.addListener(request => {
    if (request.tabId < 0 || request.frameId !== 0 || !request.initiator) return undefined;
    const provider = destination(request.url, request.initiator);
    if (provider && (request.method === 'POST' || (provider === 'ga4' && request.method === 'GET'))) {
      void enqueue(request.tabId, () => capture(request, provider)).catch(() => {
        console.warn('EventLens could not decode or store a batch.');
      });
    }
    return undefined;
  }, { urls: filters, types: ['xmlhttprequest', 'ping', 'image'] }, ['requestBody']);

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    const panel = chrome.runtime.getURL('sidepanel.html');
    const pinned = sender.url && sourceId(new URL(sender.url).search);
    const expanded = pinned === message?.tabId && sender.url === panel + '?source=' + pinned;
    if ((!expanded && sender.url !== panel) ||
        !Number.isInteger(message?.tabId) || !['START', 'PAUSE', 'CLEAR', 'SAMPLE', 'PLAN', 'FLOW'].includes(message.type)) return;
    const { type, tabId, origin } = message;
    void enqueue(tabId, async () => {
      const tab = await chrome.tabs.get(tabId);
      if (expanded) {
        if (sender.tab?.id === undefined || (await chrome.tabs.get(sender.tab.id)).openerTabId !== tabId) {
          throw Error('Source unavailable');
        }
      }
      if ((!expanded && !tab.active) || !origin || originOf(tab) !== origin) throw Error('Tab changed');
      let session = forOrigin(await read(tabId), origin);
      if (type === 'PLAN') {
        if (session.recording) throw Error('Pause before editing rules');
        if (message.plan === null) delete session.validation;
        else session.validation = beginValidation(parsePlan(message.plan));
      }
      if (type === 'FLOW') {
        if (session.recording) throw Error('Pause before changing the flow');
        if (message.flow === null) delete session.flow;
        else session.flow = beginFlow(parseFlow(message.flow));
      }
      if (type === 'START') {
        session.includeLayer = message.includeLayer === true;
        session.recording = true;
      }
      if (type === 'CLEAR') {
        session.events = [];
        session.sampledLayer = false;
        if (session.flow) session.flow = beginFlow(session.flow.definition);
        if (session.validation) session.validation = beginValidation(session.validation.plan);
      }
      if (session.flow && session.recording) session.flow.started = true;
      if (session.validation && session.recording) session.validation.started = true;
      if (type === 'SAMPLE' && (!session.recording || !session.includeLayer)) {
        respond({ ok: true });
        return;
      }
      if (session.includeLayer && session.recording) {
        const previous = type === 'SAMPLE' || type === 'PAUSE' ? session.cursor : undefined;
        try {
          const { cursor, events } = await sampleLayer(tabId, origin, previous, rulesFor(session.validation?.plan, 'gtm'));
          session.sampledLayer = true;
          if (session.flow) session.flow.sampledLayer = true;
          if (session.validation) session.validation.sampledLayer = true;
          if (type === 'SAMPLE' && !events.length && previous?.index === cursor.index &&
              previous.documentTime === cursor.documentTime && previous.lastId === cursor.lastId) {
            respond({ ok: true });
            return;
          }
          session.cursor = cursor;
          session = append(session, origin, events.map<AnalyticsEvent>(event => ({
            ...event, id: crypto.randomUUID(), timestamp: Date.now(), provider: 'gtm',
            source: origin === demoOrigin ? 'demo' : 'dataLayer', status: 'captured', transport: 'dataLayer',
          })));
        } catch {
          // A restricted page must never prevent pause or clear.
          if (type === 'START' || type === 'SAMPLE') throw Error('Layer unavailable');
          delete session.cursor;
        }
      }
      if (type === 'PAUSE') session.recording = false;
      if (!session.includeLayer || !session.recording) delete session.cursor;
      await chrome.storage.session.set({ [sessionKey(tabId)]: session });
      respond({ ok: true });
    }).catch(() => respond({ ok: false }));
    return true;
  });

  chrome.tabs.onUpdated.addListener((id, change, tab) => {
    if (!change.url && change.status !== 'loading') return;
    void enqueue(id, async () => {
      const session = await read(id);
      if (session && session.origin !== originOf(tab)) await chrome.storage.session.remove(sessionKey(id));
    }).catch(console.error);
  });
  chrome.tabs.onRemoved.addListener(id => {
    void enqueue(id, () => chrome.storage.session.remove(sessionKey(id))).catch(console.error);
  });
  chrome.runtime.onInstalled.addListener(() => {
    void chrome.storage.local.remove('recording');
  });
});
