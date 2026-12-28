import { defineContentScript } from 'wxt/utils/define-content-script';
import { parseAmplitudePayload } from '../core/adapters/amplitude';

const MARKER = '__EVENTLENS_AMPLITUDE_V1__';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    let recording = false;
    window.addEventListener('message', (event: MessageEvent) => {
      if (event.source === window && event.data?.marker === MARKER && event.data?.type === 'SET_RECORDING') {
        recording = event.data.recording === true;
      }
    });

    const inspect = (url: string, body: unknown) => {
      if (!recording || !/https:\/\/[^/]*amplitude\.com\/(?:2\/httpapi|batch|httpapi)/i.test(url)) return;
      for (const event of parseAmplitudePayload(body)) {
        window.postMessage({ marker: MARKER, type: 'AMPLITUDE_EVENT', event: {
          id: crypto.randomUUID(), provider: 'amplitude', name: event.name,
          timestamp: Date.now(), tabId: -1, url: location.href,
          properties: event.properties, status: 'captured', source: 'network',
        } }, '*');
      }
    };

    const originalFetch = window.fetch;
    window.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
      if (recording) {
        try {
          const request = new Request(input, init);
          if (request.method === 'POST') {
            void request.clone().text().then(body => inspect(request.url, body)).catch(() => {});
          }
        } catch { /* Never interfere with the page's request. */ }
      }
      return originalFetch.apply(this, [input, init]);
    };

    const xhrOpen = XMLHttpRequest.prototype.open;
    const xhrSend = XMLHttpRequest.prototype.send;
    const urls = new WeakMap<XMLHttpRequest, string>();
    XMLHttpRequest.prototype.open = function (method: string, url: string | URL, ...rest: any[]) {
      urls.set(this, String(url));
      return xhrOpen.apply(this, [method, url, ...rest] as Parameters<typeof xhrOpen>);
    };
    XMLHttpRequest.prototype.send = function (body?: Document | XMLHttpRequestBodyInit | null) {
      if (recording && typeof body === 'string') inspect(urls.get(this) ?? '', body);
      return xhrSend.call(this, body);
    };
  },
});
