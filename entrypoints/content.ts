import { defineContentScript } from 'wxt/utils/define-content-script';
import type { AnalyticsEvent } from '../types/analytics';

const MARKER = '__EVENTLENS_AMPLITUDE_V1__';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_start',
  main() {
    // The page-world bridge never directly accesses extension APIs.
    const updateCapture = async () => {
      const { recording = false } = await chrome.storage.local.get('recording');
      window.postMessage({ marker: MARKER, type: 'SET_RECORDING', recording }, '*');
    };
    void updateCapture();
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.recording) void updateCapture();
    });
    window.addEventListener('message', (event: MessageEvent) => {
      if (event.source !== window || event.data?.marker !== MARKER || event.data?.type !== 'AMPLITUDE_EVENT') return;
      const payload = event.data.event as AnalyticsEvent;
      if (typeof payload?.name !== 'string' || !payload.name) return;
      void chrome.runtime.sendMessage({ type: 'EVENT_CAPTURED', event: payload }).catch(() => {});
    });
  },
});
