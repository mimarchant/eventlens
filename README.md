# EventLens 0.2.0

Inspect Amplitude uploads locally in a Chrome side panel. The extension runs without accounts, telemetry, or a backend.

## Install

Use Node 24 with npm and Chrome 116 or newer.

```sh
npm ci
npm run check
npm test
npm run build
```

In `chrome://extensions`, enable **Developer mode**, select **Load unpacked** and choose `.output/chrome-mv3`. Reload the extension there after rebuilding. Pin EventLens to the toolbar.

1. On the site under test, click the EventLens toolbar icon to grant temporary access to that tab.
2. Press **Start recording**, then interact with the page. Reload after starting to include page-load events.
3. Expand an event to inspect the filtered JSON. Search matches event names. **Clear** removes the current history and keeps the recording state.
4. Use **Pause recording** to stop. Closing the panel leaves recording on for that tab. Click the toolbar icon again for each new site or tab.

## Local capture lab

Run `npm run demo` and open http://127.0.0.1:4173 in two tabs. Start recording in the first. **Run both formats** should add one legacy XHR event and two JSON events. **Page exit** and **Compressed JSON** should add one each. The second tab starts paused with zero events. Start it independently, pause it, and check that clearing one history leaves the other intact.

The fixture sends synthetic HTTP requests to a loopback endpoint that discards their bodies. It mimics the two wire formats without loading a live SDK or contacting Amplitude. The extension labels this traffic **Demo**.

## Capture and privacy

- Chrome's read-only webRequest listener observes top-frame POST requests from the recorded origin. No scripts run in the inspected page. The activeTab permission covers the initiating site. Host access covers only api.amplitude.com, api2.amplitude.com and api.eu.amplitude.com over HTTPS. The local fixture uses the temporary tab grant.
- Supports legacy form fields e/events and JSON event arrays on /, /httpapi, /2/httpapi and /batch. Fetch and XHR share a transport label. Beacon uploads are observed as ping requests. Gzip is detected by its header bytes. Input and decompressed bodies are each bounded to 1 MiB. Chrome must expose the request body. Custom proxies, file uploads, subframes and background workers are outside this release.
- A capture indicates an attempted upload. It cannot confirm delivery, identify the exact SDK version or reliably distinguish retries. Repeated events stay visible.
- Stores the site origin, recording state and up to 300 normalized events per tab in chrome.storage.session. Same-origin reloads and service worker restarts preserve data. Origin changes, closing a tab or restarting the browser clear it. Session storage is shared and subject to Chrome's quota.
- Only the event name and selected scalar fields (button_name, section, page, event_category, action, label) are kept with local metadata. Query strings and fragments are stripped. Redaction is heuristic. Names, origins and allowed values can still contain private information. Use synthetic data and authorized test environments.
- Chrome can expose matching request bodies to the worker even while paused. The worker checks the recording state before decoding and storing any event. It never forwards traffic.

## Verification

```sh
npm audit
npm audit --omit=dev
npx --no-install playwright-core install --with-deps --no-shell chromium
npm run build
npm run smoke
```

Stop the manual demo before running the smoke test. It starts its own local server, loads the built extension in Chromium, invokes the toolbar action and exercises the panel document with two tabs. It does not test the native panel layout or live Amplitude ingestion.

CI uses the committed lockfile and runs both audits with no severity exemptions. The scoped linkedom override selects htmlparser2 12 so the build tool uses a patched domutils. Reassess it when linkedom updates its dependency range.

MIT licensed.
