# EventLens 1.0.0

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
3. Filter by **All**, **Amplitude**, **GA4** or **GTM**. Select an event to open the Inspector and its filtered JSON. Search matches event names. **Clear** removes the current history and keeps the recording state.
4. Use **Pause recording** to stop. Closing the panel leaves network recording on for that tab. Layer sampling requires the panel on that tab or a linked expanded view. Click the toolbar icon again for each new site or tab.

## Workspace

Use **Live** for searches, provider filters and grouping. Open **Inspector** to review the selected event, compare properties and copy the filtered JSON for event A or B. **Validator**, **Flows** and **Compare** open the tracking plan, journey and saved-session tools. Switching sections keeps unsaved edits in the same view. Apply them before changing sites, opening another view or reloading.

Use the header controls to switch between English and Spanish, change the theme, show keyboard help or open the larger workspace. The initial language follows Chrome when Spanish is selected. Other locales default to English. Language and theme preferences stay in Chrome local storage. Event names, field keys and JSON report schemas remain unchanged. The clipboard can contain sensitive information even after filtering. Copy only data you intend to share.

The expanded tab stays tied to its original source tab. Select **Return to site** to interact with the page again. Both views use the same tab session. Closing the source tab or losing its temporary grant disables the linked view. On wide screens the controls move to a left sidebar. The toolbar badge counts retained events per tab, up to 300, including repeats. Green indicates recording and purple indicates paused activity. Clearing a paused recording removes the badge.

| Key | Action when EventLens has focus |
| --- | --- |
| 1–5 | Select Live, Inspector, Validator, Flows or Compare |
| R | Start or pause recording |
| / | Focus the Live search box |
| ? or Escape | Toggle or close keyboard help |
| Arrows, Home, End | Move between focused tabs |

Typing in a field or using browser modifier keys keeps application shortcuts inactive. Shortcuts do not run on the inspected website.

## Compare two sessions

Use **Compare sessions** to check the same journey in QA and production or before and after a deployment. Record one run, pause, give it a non-sensitive label and choose **Save session**. Select **Clear** before the second run. Save it under a different label. Use the same tracking plan and GTM sampling settings in both runs for comparable coverage.

- **A** is the baseline. **B** is the candidate. Swap them to reverse the comparison. The comparison matches exact normalized names within each provider, regardless of capture order. It includes all retained observations, even when search or grouping hides them.
- **Added** and **Removed** mean observed only in B or only in A. **Changed** covers count differences, visible property presence rates, observed type sets and distinct sets of comparable values. Expand a row to see its evidence. A count increase can result from a different test path or a retry. It does not establish duplicate tagging.
- **Unverified** flags missing GTM sampling or limited field coverage when no other change is confirmed. Untracked custom properties differ from properties explicitly checked and absent. Custom plan keys compare types and presence only. The six standard fields compare filtered values when available. Hidden or filtered data can mask differences. Comparisons ignore value order, frequency within a set and correlations between fields.
- **Hide unchanged** affects only the view. **Export comparison** downloads all results as JSON with labels, event and property names, counts, types and change indicators. Reports exclude actual values, fingerprints, local keys, URLs of recorded tabs, IDs and timestamps. Review the names before sharing.

### Local retention

Snapshots summarize the latest 300 retained events per tab. The panel flags full buffers and reports skipped names, including redacted names and URLs. Each device can hold up to 12 named summaries within a 4 MiB budget in Chrome local storage. **Clear** leaves saved sessions intact. Use **Manage sessions** to delete a saved copy. Removing the last one also removes the local comparison key.

The extension computes a keyed fingerprint of each visible value set, scoped to its provider, event and property. The random key and fingerprints stay in the same local browser profile. This avoids storing original property values in saved summaries. Someone with access to the profile could test guesses about those values. Use authorized test data and non-sensitive names.

### Try a comparison

Run `npm run demo`, open http://127.0.0.1:4173 and use **Session A · QA** and **Session B · Production** in separate recordings. Both use synthetic loopback traffic. Save each recording as described above. Expect one added, one removed, two changed and one unchanged event.

| Event | A | B | Expected result |
| --- | --- | --- | --- |
| `landing_view` | 1 | 1 | Unchanged |
| `cotizacion_iniciada` | 1 | 3 | Count increased by two |
| `plan_seleccionado` | 1 | 0 | Removed |
| `pago_iniciado` | 1 | 1 | Changed action type, button value and visible fields |
| `confirmacion` | 0 | 1 | Added |

## Inspect an event flow

Open **Flow inspector** while paused. Choose **New flow** or use **From tracking plan** to copy the order of two or more existing rules. Enter 2–30 steps, move them with the arrows and choose **Apply flow**. Each step needs a unique provider and exact event name. A GTM entry and a GA4 hit with the same name can occupy different steps. Flow checks run independently of search, grouping and property validation.

1. Start recording and perform one journey. The numbered path shows expected steps. **Capture order** shows matching observations in arrival order. Events outside the flow are ignored.
2. Pause to see which steps were **Not seen**. A step first observed after a later step is **Out of order**. Subsequent observations count as repeats without changing the first observation. Repeats can be intentional. A GTM step without any layer sampling is **Not sampled**.
3. **Export flow QA** downloads a JSON summary of the full run and the last 100 matches including step numbers, repeat flags and time gaps. It reports how many older observations were omitted. It excludes raw parameters, page origins, IDs and absolute timestamps. Review custom names before sharing.
4. **Save locally** remembers a named definition on this device across browser restarts. Choose it under **Saved flows**, load it, then apply it. Deleting a saved copy leaves the active run alone. **Detach flow** removes the active run without deleting the saved template.

Pause and resume continue the run. **Clear** resets the run and the tracking validator while retaining their definitions. Applying a flow starts fresh counts for future observations. Run statistics live in tab session storage and outlast activity list eviction. A change of origin, closing the tab or restarting Chrome ends the run.

Times measure the gap between consecutive matching captures, including pauses. Events in a single batch may share a timestamp and appear in payload order. A dash indicates no previous observation or a clock reversal. Layer sampling and upload batching can affect observed order. Confirm suspected tracking issues on the site.

### Try the insurance checkout

Run `npm run demo` and open http://127.0.0.1:4173. Select **Use demo flow**, **Apply flow**, then **Start recording**. Click **Inspect checkout** once, wait for five captures and pause.

| Expected step | Result |
| --- | --- |
| 1. `landing_view` | Seen |
| 2. `cotizacion_iniciada` | Out of order, first observed after step 3 |
| 3. `plan_seleccionado` | Seen twice |
| 4. `datos_completados` | Not seen |
| 5. `pago_iniciado` | Seen |

Choose **Clear**, start recording again and click **Complete checkout**. All five steps should appear in order.

## Validate a tracking plan

Open **Tracking validator** while paused. Use **Create plan** to add an event name and provider. Add required properties and select their expected types, or leave the list empty to check only that the event occurs. Use **Import plan** to preview a JSON file in the editor. **Apply plan** starts fresh counts for future captures in this tab and leaves the activity list intact. A failed import leaves the active plan unchanged.

1. Run `npm run demo` and open http://127.0.0.1:4173. Import [the example plan](demo/tracking-plan.json) and apply it.
2. Enable **Include GTM dataLayer**, start recording, then click **Validate a quote** and **Compare one checkout** once each. Wait for four captures. One quote lacks `product` and uses a string for `step`. It counts as one failure with two field issues. GTM and GA4 count as separate rules.
3. Pause. Expect **4 checked · 1 failed · 1 not seen**. The unmatched `quote_completed` rule is now marked **Not seen**. Resume and click **Both Amplitude formats** to satisfy it.
4. Choose **Export QA report** to download JSON containing rule names, expected types, observed type counts and outcomes. It omits captured values, URLs, identifiers and timestamps. Review rule names before sharing. **Export plan** saves a reusable plan. To remove a plan, edit it, remove all rules and confirm **Remove plan and counts**.

### Plan format and limits

```json
{
  "version": 1,
  "events": [
    {
      "provider": "amplitude",
      "name": "cotizacion_iniciada",
      "fields": [
        { "key": "product", "type": "string" },
        { "key": "step", "type": "number" },
        { "key": "renewal", "type": "boolean" }
      ]
    }
  ]
}
```

- Import up to 64 KiB, 30 unique provider/name pairs, 12 fields per event and 40 distinct keys. Providers are `amplitude`, `ga4` and `gtm`. Matching is exact and case-sensitive after normalization. Use top-level keys starting with a letter and up to 40 ASCII letters, digits or underscores. Sensitive and reserved names are restricted.
- Fields support `string`, `number` and `boolean` without conversion. Null, arrays and objects count as type mismatches. GA4 Collect uses `ep.` for strings and `epn.` for numbers. Unlisted events and extra properties do not cause failures.
- Property checks use type information before value redaction. Additional keys retain only their types for matching rules. Custom values stay out of history and property comparison. For GTM, only configured field names and the default capture keys are passed to the page reader. The reader skips getters.
- Each matching observation counts once, even inside a group. Counts span pause/resume and outlive history eviction. **Clear** resets counts and history, keeping the plan. Plans and counts live in tab session storage and expire on origin change, tab close or browser restart.
- Rules without captures are **Pending** during recording and **Not seen** after pausing. GTM rules show **Not sampled** if layer sampling was never enabled for the run. Missing observations can also result from capture limits or sampling gaps. The report cannot prove delivery or that a tag never fired.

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
| Session A · QA | Four synthetic baseline observations |
| Session B · Production | Six synthetic candidate observations |
| Inspect checkout | Five Amplitude events in step order 1, 3, 3, 2, 5 |
| Complete checkout | Five Amplitude events in expected order |
| Validate a quote | Two Amplitude entries with different property types |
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
- While enabled, a panel samples its active tab or a linked expanded view samples its source about every 800 ms. Delayed samples can recover retained entries when switching back. Rapid navigations, array replacement, clipping or more than 300 new entries between samples can cause gaps. Custom layer names and nested ecommerce payloads are outside this release.

## Capture and privacy

- Chrome's read-only webRequest listener observes top-frame requests from the recorded origin. The activeTab permission covers the initiating site. HTTPS host access covers api.amplitude.com, api2.amplitude.com, api.eu.amplitude.com, www.google-analytics.com, region1.google-analytics.com and analytics.google.com. The local fixture uses the temporary tab grant.
- Amplitude supports legacy form fields e/events and JSON event arrays on /, /httpapi, /2/httpapi and /batch. Fetch and XHR share a transport label. Beacon uploads are observed as ping requests. Gzip is detected by its header bytes. Input and decompressed bodies are each bounded to 1 MiB. Chrome must expose the request body. Custom proxies, file uploads, subframes and background workers are outside this release.
- A network capture indicates an attempted upload. It cannot confirm delivery, identify the exact SDK version or reliably distinguish retries. Repeated events stay visible.
- Stores the site origin, recording state and up to 300 normalized events per tab in chrome.storage.session. Same-origin reloads and service worker restarts preserve data. Origin changes, closing a tab or restarting the browser clear it. Session storage is shared and subject to Chrome's quota.
- Only the event name, configured property types and selected scalar fields (button_name, section, page, event_category, action, label) are kept with local metadata. Query strings and fragments are stripped. Redaction is heuristic. Names, origins and allowed values can still contain private information. Use synthetic data and authorized test environments.
- Chrome can expose matching request bodies to the worker even while paused. The worker checks the recording state before decoding and storing any event. It never forwards traffic.

## Verification

```sh
npm audit
npm audit --omit=dev
npx --no-install playwright-core install --with-deps --no-shell chromium
npm run build
npm run smoke
```

Stop the manual demo before running the smoke test. It starts its own local server, loads the built extension in Chromium, invokes the toolbar action and exercises the panel document, linked workspace, badge and clipboard with local tabs. It does not test the native panel layout or live provider ingestion.

CI uses the committed lockfile and runs both audits with no severity exemptions. The scoped linkedom override selects htmlparser2 12 so the build tool uses a patched domutils. Reassess it when linkedom updates its dependency range.

MIT licensed.

## Release preparation

The first visit to an authorized site opens a short tour. Reopen it from Keyboard shortcuts. The tour never starts recording.

See the [privacy policy in Spanish and English](PRIVACY.md), [store kit and permissions review](store/README.md) and [listing copy](store/listing.md). Open `docs/index.html` locally for the bilingual product preview. CI builds a Chrome ZIP and a separate store kit after checks. It does not deploy the website or publish the extension.
