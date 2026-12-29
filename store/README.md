# Chrome Web Store preparation

The release is free. CI prepares files only. There is no deployment, tag, submission or automatic publication.

## Package and artwork

1. Use a green CI run for the reviewed commit. Download the eventlens-VERSION-chrome artifact as a ZIP. Its root contains manifest.json. For a local build use `npm run zip` and `python3 scripts/check-package.py` after installing dependencies. The test compares the WXT ZIP with the unpacked directory used for smoke tests and the Actions artifact.
2. Unpack the separate store-kit artifact. Use public/icon/128.png and listing.md in store. The two manifest locales contain the short descriptions. Use the PNGs in store/screenshots/en and es in order Live, Inspector, Validator, Flows, Compare. The two promotional tiles are language neutral. The JPEGs in docs are for the website.
3. To regenerate media after a production build, install Chromium as in the repository README and run `node scripts/store-media.mjs`. Set REFRESH_PREVIEWS=1 to also update the website images. The script renders the compiled workspace with synthetic local storage and simulated Chrome APIs. The separate smoke test uses the real extension. Open docs/index.html to preview the static site.
4. After merge, check that [the privacy page](https://github.com/mimarchant/eventlens/blob/main/PRIVACY.md) and [support](https://github.com/mimarchant/eventlens/issues) are publicly accessible while signed out. Use a published website URL only after hosting the site. Confirm the publisher account, contact details, geographic distribution and disclosures in the dashboard before submission.

## Single purpose and access review

Help developers and QA teams inspect and validate analytics events from a user-selected tab.

| Access | Reason |
| --- | --- |
| sidePanel | Display controls and results beside the site under test. |
| activeTab | Authorize the selected site's origin after the toolbar action. Also allows the same-origin loopback fixture. |
| webRequest | Observe matching attempted uploads and parse supported analytics payloads without blocking or modifying requests. |
| scripting | Read new entries from the top frame's default dataLayer when the user enables GTM. Runs bundled code in MAIN without patching page functions. |
| storage | Isolate temporary recordings by tab and origin. Retain preferences and explicitly saved flows and summaries locally. |
| HTTPS api.amplitude.com, api2.amplitude.com, api.eu.amplitude.com | Observe Amplitude ingestion on /, /httpapi, /2/httpapi and /batch. |
| HTTPS www.google-analytics.com, region1.google-analytics.com, analytics.google.com | Observe GA4 /g/collect and /mp/collect. |

Chrome host grants cover paths on each host. The worker checks destination, frame, method, initiating origin and recording state before parsing. Chrome can expose matching bodies even while paused. No all-sites grant, persistent content script, remote code, remote analytics or extension backend. Production extension pages restrict scripts to self and disable network connections, objects and frames. The GTM reader runs in the page's environment. Treat page data as untrusted.

## Privacy review

Reconcile the dashboard with the bilingual policy and actual build. Consider browsing history (origin and request URLs), website content, user activity and personal or sensitive fields that may be present in request bodies, layer entries or labels. Processing occurs locally for the stated purpose. Review local retention, user-directed exports and clipboard behavior. Do not assert that filtering removes every identifier. The publisher must verify all answers and certifications before submitting.

## Reviewer instructions

No account is required. From the repository run `npm run demo`, visit http://127.0.0.1:4173 and click the toolbar icon. Complete or skip the tour. Enable GTM dataLayer and start recording. Use the fixture controls to generate network and layer events. Select a row to inspect properties, pause, save a session and clear the history. Repeat with different events and compare the summaries. Delete them in Compare. The demo sends requests to loopback only.

[Listing](https://developer.chrome.com/docs/webstore/cws-dashboard-listing) · [Images](https://developer.chrome.com/docs/webstore/images) · [Privacy](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) · [User data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)
