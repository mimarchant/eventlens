import { defineBackground } from 'wxt/utils/define-background';
import type { AnalyticsEvent } from '../types/analytics';

const events = new Map<number, AnalyticsEvent[]>();
const MAX_EVENTS = 300;

export default defineBackground(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);

  chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (!message || typeof message !== 'object' || !('type' in message)) return;
    const msg = message as { type: string; event?: AnalyticsEvent; tabId?: number };
    if (msg.type === 'EVENT_CAPTURED' && sender.tab?.id !== undefined && msg.event) {
      const tabId = sender.tab.id;
      const entry = { ...msg.event, tabId };
      const current = events.get(tabId) ?? [];
      current.push(entry);
      if (current.length > MAX_EVENTS) current.splice(0, current.length - MAX_EVENTS);
      events.set(tabId, current);
      return;
    }
    if (msg.type === 'GET_EVENTS' && typeof msg.tabId === 'number') {
      sendResponse(events.get(msg.tabId) ?? []);
      return;
    }
    if (msg.type === 'CLEAR_EVENTS' && typeof msg.tabId === 'number') {
      events.delete(msg.tabId);
      sendResponse({ ok: true });
    }
  });
  chrome.tabs.onRemoved.addListener((tabId) => events.delete(tabId));
});
