# EventLens 0.4.0

Inspect Amplitude and GA4 requests alongside Google Tag Manager data layer events in a Chrome side panel. The extension runs without accounts, telemetry, or a backend.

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
2. Optionally enable **Include GTM dataLayer** before starting. Press **Start recording**, then interact with the page. Reload after starting to include page-load events.
3. Filter by **All**, **Amplitude**, **GA4** or **GTM**. Expand an event to inspect the filtered JSON. Search matches event names. **Clear** removes the current history and keeps the recording state.
4. Use **Pause recording** to stop. Closing the panel leaves network recording on for that tab. Layer sampling requires the panel to be open on that tab. Click the toolbar icon again for each new site or tab.

## Investigate repeated events

**Group within** uses a 500 ms window by default. Select 100–5000 ms to regroup existing observations, or **Off** to see every entry separately. Only the window preference is saved in chrome.storage.local. **Repeats only** hides single observations. The event total always counts individual captures for the tab.

- Each group starts with the earliest matching observation and includes observations through the end of that window. Later observations start a new group. Matching requires the same provider, source and case-sensitive event name. Redacted names stay separate. GTM and GA4 remain separate even when the names match.
- **High volume** means at least 10 captures in one group. **Possible duplicates** counts extra copies of each set of matching visible properties, including value types. Empty property sets and sets containing redacted values are excluded from this count. A repeated name alone is still grouped.
- Open a group to compare the first and last captures. Change **Event A** or **Compare with** to inspect other entries, including different providers when both are visible under **All**. The table distinguishes added, removed, changed and unchanged fields. Expand either JSON view for the capture format and metadata.
- These are clues for investigating repeated handlers or retries. The extension cannot prove that a user action fired twice. Filtered fields can hide differences. Network batches and dataLayer samples can assign one capture time to many events.

## Local capture lab

Run `npm run demo` and open http://127.0.0.1:4173 in two tabs. In the first tab select **Include GTM dataLayer** and start recording. Try each button once.

| Control | Expected entries |
| --- | --- |
| Compare one checkout | One GTM entry and one GA4 request named `begin_checkout` |
| Layer only | Two GTM entries, one object and one gtag command |
| GA4 batch | Two GA4 events from a single request |
| Amplitude burst | 101 entries in one group, 99 possible duplicates and a change from `continue` to `back` on the last entry |
| Both Amplitude formats | One legacy XHR event and two JSON events |
| Page exit and Compressed JSON | One Amplitude event each |

The second tab starts paused with zero events. Start it independently, pause it, and check that clearing one history leaves the other intact. The fixture uses an in-page array and loopback requests. It does not contact Google or Amplitude. The extension labels these entries **Demo**.

## How to interpret the activity list

- **GA4** shows attempted network uploads. Supports `/g/collect` with version 2 and a G- measurement ID, including query parameters, form bodies and newline batches, plus JSON `/mp/collect`. Only event names and selected parameters are shown. Measurement IDs, API secrets and client IDs are excluded.
- **GTM** shows event objects and gtag event commands observed in the default `window.dataLayer`. A layer entry alone cannot prove that GTM is installed, a tag fired or GA4 received it. A checkout visible once in each filter can be a single action. The list preserves both observations.
- Layer sampling uses Chrome's scripting API with a temporary tab grant. The reader checks the top frame's origin and reads own data properties without replacing push or altering the page. It skips pre-existing entries at start and resume. Clear resets the cursor. The visible time reflects observation, so a network entry can appear before its layer event.
- While enabled, the open panel samples the active tab about every 800 ms. Delayed samples can recover retained entries when switching back. Rapid navigations, array replacement, clipping or more than 300 new entries between samples can cause gaps. Custom layer names and nested ecommerce payloads are outside this release.

## Capture and privacy

- Chrome's read-only webRequest listener observes top-frame requests from the recorded origin. The activeTab permission covers the initiating site. HTTPS host access covers api.amplitude.com, api2.amplitude.com, api.eu.amplitude.com, www.google-analytics.com, region1.google-analytics.com and analytics.google.com. The local fixture uses the temporary tab grant.
- Amplitude supports legacy form fields e/events and JSON event arrays on /, /httpapi, /2/httpapi and /batch. Fetch and XHR share a transport label. Beacon uploads are observed as ping requests. Gzip is detected by its header bytes. Input and decompressed bodies are each bounded to 1 MiB. Chrome must expose the request body. Custom proxies, file uploads, subframes and background workers are outside this release.
- A network capture indicates an attempted upload. It cannot confirm delivery, identify the exact SDK version or reliably distinguish retries. Repeated events stay visible.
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

Stop the manual demo before running the smoke test. It starts its own local server, loads the built extension in Chromium, invokes the toolbar action and exercises the panel document with two tabs. It does not test the native panel layout or live provider ingestion.

CI uses the committed lockfile and runs both audits with no severity exemptions. The scoped linkedom override selects htmlparser2 12 so the build tool uses a patched domutils. Reassess it when linkedom updates its dependency range.

MIT licensed.
