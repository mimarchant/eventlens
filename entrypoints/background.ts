import { defineBackground } from 'wxt/utils/define-background';
import { parseAmplitudePayload, readBody } from '../core/adapters/amplitude';
import { accepts, demoOrigin, filters } from '../core/endpoints';
import { append, createQueue, forOrigin } from '../core/session';
import { sessionKey, type Session, type AnalyticsEvent } from '../types/analytics';

const enqueue = createQueue();
async function read(tabId: number): Promise<Session | undefined> {
  const key = sessionKey(tabId);
  return (await chrome.storage.session.get(key))[key];
}

function originOf(tab: chrome.tabs.Tab) {
  return tab.url && /^https?:\/\//.test(tab.url) ? new URL(tab.url).origin : '';
}

async function capture(request: chrome.webRequest.OnBeforeRequestDetails) {
  const { tabId, initiator, requestBody } = request;
  const session = await read(tabId);
  if (!initiator || !session?.recording || session.origin !== initiator) return;
  const body = await readBody(requestBody);
  if (!body) return;
  const events = parseAmplitudePayload(body.text).map<AnalyticsEvent>(event => ({
    ...event,
    id: crypto.randomUUID(),
    provider: 'amplitude',
    timestamp: Math.round(request.timeStamp),
    source: initiator === demoOrigin && new URL(request.url).origin === demoOrigin ? 'demo' : 'network',
    status: 'captured',
    format: body.format,
    transport: request.type === 'ping' ? 'Beacon' : 'Fetch / XHR',
  }));
  const updated = append(session, initiator, events);
  if (updated !== session) await chrome.storage.session.set({ [sessionKey(tabId)]: updated });
}

export default defineBackground(() => {
  chrome.action.onClicked.addListener(tab => {
    if (tab.id !== undefined) {
      void chrome.sidePanel.open({ windowId: tab.windowId }).catch(console.error);
      void chrome.runtime.sendMessage({ type: 'ACCESS_CHANGED' }).catch(() => {});
    }
  });

  chrome.webRequest.onBeforeRequest.addListener(request => {
    if (request.method === 'POST' && request.tabId >= 0 && request.frameId === 0 &&
        request.initiator && accepts(request.url, request.initiator)) {
      void enqueue(request.tabId, () => capture(request)).catch(() => {
        console.warn('EventLens could not decode or store a batch.');
      });
    }
    return undefined;
  }, { urls: filters, types: ['xmlhttprequest', 'ping'] }, ['requestBody']);

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.url !== chrome.runtime.getURL('sidepanel.html') ||
        !Number.isInteger(message?.tabId) || !['START', 'PAUSE', 'CLEAR'].includes(message.type)) return;
    const { type, tabId, origin } = message;
    void enqueue(tabId, async () => {
      const tab = await chrome.tabs.get(tabId);
      if (!tab.active || !origin || originOf(tab) !== origin) throw Error('Tab changed');
      const session = forOrigin(await read(tabId), origin);
      if (type === 'CLEAR') session.events = [];
      else session.recording = type === 'START';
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
