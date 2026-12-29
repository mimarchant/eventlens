<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue';
import Welcome from './Welcome.vue';
import Icon from './Icon.vue';
import { language, theme, t, preferenceIssue, setPreference, loadPreferences, syncPreferences } from './i18n';
import { sections, shortcut, sourceId, type Section } from '../../core/workspace';
import ComparisonPanel from './ComparisonPanel.vue';
import FlowPanel from './FlowPanel.vue';
import type { Flow } from '../../types/flow';
import TrackingPanel from './TrackingPanel.vue';
import type { Plan } from '../../types/tracking';
import EventDetails from './EventDetails.vue';
import { burstSize, groupEvents, windows } from '../../core/analysis';
import { forOrigin } from '../../core/session';
import { labels, sessionKey, type Provider, type Session } from '../../types/analytics';

const pinned = sourceId(location.search);
const page = ref<Section>('Live');
const help = ref(false);
const tour = ref(false);

async function finishTour() {
  tour.value = false;
  try { await chrome.storage.local.set({ welcomeSeen: true }); }
  catch { preferenceIssue.value = true; }
}
const searchBox = ref<HTMLInputElement>();
const session = ref<Session>(forOrigin(undefined, ''));
const tabId = ref<number>();
const selected = ref('');
const search = ref('');
const error = ref('');
const busy = ref(false);
const version = chrome.runtime.getManifest().version;
const providers: Provider[] = ['amplitude', 'ga4', 'gtm'];
const filter = ref<Provider | 'all'>('all');
const includeLayer = ref(false);
const layerError = ref(false);
const windowMs = ref(500);
const repeatsOnly = ref(false);
const preferenceError = ref(false);
const activity = computed(() => session.value.events.filter(e =>
  (filter.value === 'all' || e.provider === filter.value) &&
  e.name.toLowerCase().includes(search.value.trim().toLowerCase())));
const groups = computed(() => groupEvents(activity.value, windowMs.value));
const rows = computed(() => repeatsOnly.value ? groups.value.filter(g => g.events.length > 1) : groups.value);
const current = computed(() => rows.value.find(g => g.first.id === selected.value) ?? rows.value[0]);
const duplicates = computed(() => groupEvents(session.value.events, windowMs.value).reduce((n, g) => n + g.duplicates, 0));
const unique = computed(() => new Set(session.value.events.map(e => e.name)).size);
let generation = 0;

async function restoreWindow() {
  try {
    const { repeatWindow, welcomeSeen } = await chrome.storage.local.get(['repeatWindow', 'welcomeSeen']);
    if (pinned === undefined && !welcomeSeen) tour.value = true;
    if (windows.includes(repeatWindow)) windowMs.value = repeatWindow;
  } catch {
    preferenceError.value = true;
  }
}

async function changeWindow(event: Event) {
  selected.value = '';
  windowMs.value = Number((event.target as HTMLSelectElement).value);
  if (!windowMs.value) repeatsOnly.value = false;
  try {
    await chrome.storage.local.set({ repeatWindow: windowMs.value });
    preferenceError.value = false;
  } catch {
    preferenceError.value = true;
  }
}

async function sync() {
  const request = ++generation;
  const tab = pinned === undefined
    ? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]
    : await chrome.tabs.get(pinned).catch(() => undefined);
  const origin = tab?.url && /^https?:\/\//.test(tab.url) ? new URL(tab.url).origin : '';
  const key = tab?.id === undefined ? '' : sessionKey(tab.id);
  const state = forOrigin(key && origin ? (await chrome.storage.session.get(key))[key] : undefined, origin);
  if (request !== generation) return;
  if (tabId.value !== tab?.id || origin !== session.value.origin) {
    selected.value = search.value = error.value = '';
    page.value = 'Live';
    filter.value = 'all';
    repeatsOnly.value = false;
    includeLayer.value = state.includeLayer === true;
    layerError.value = false;
  }
  tabId.value = tab?.id;
  session.value = state;
  if (state.recording) includeLayer.value = state.includeLayer === true;
}

async function send(type: 'START' | 'PAUSE' | 'CLEAR' | 'PLAN' | 'FLOW', data?: Plan | Flow | null) {
  busy.value = true;
  error.value = '';
  try {
    const payload = type === 'FLOW' ? { flow: data } : type === 'PLAN' ? { plan: data } : {};
    const result = await chrome.runtime.sendMessage({
      type, ...payload, tabId: tabId.value, origin: session.value.origin, includeLayer: includeLayer.value,
    });
    if (!result?.ok) throw Error();
    layerError.value = false;
    if (type === 'CLEAR') {
      selected.value = search.value = '';
      filter.value = 'all';
      repeatsOnly.value = false;
    }
    return true;
  } catch {
    error.value = 'Could not update this tab. Click the EventLens toolbar icon and try again.';
    return false;
  } finally {
    busy.value = false;
    await sync();
  }
}

let sampling = false;
let timer: number;
async function sample() {
  const { origin, recording, includeLayer } = session.value;
  const id = tabId.value;
  if (sampling || busy.value || !recording || !includeLayer || id === undefined) return;
  sampling = true;
  try {
    const result = await chrome.runtime.sendMessage({ type: 'SAMPLE', tabId: id, origin });
    if (id === tabId.value && origin === session.value.origin) layerError.value = !result?.ok;
  } catch {
    if (id === tabId.value) layerError.value = true;
  } finally {
    sampling = false;
  }
}

function storageChanged(changes: Record<string, chrome.storage.StorageChange>, area: string) {
  if (area === 'local') {
    syncPreferences(changes);
    const interval = changes.repeatWindow?.newValue;
    if (windows.includes(interval)) {
      windowMs.value = interval;
      if (!interval) repeatsOnly.value = false;
    }
  }
  if (area === 'session' && tabId.value !== undefined && sessionKey(tabId.value) in changes) void sync();
}
function tabChanged(id: number) {
  if (id === tabId.value) void sync();
}
function accessChanged(message: { type?: string }) {
  if (message.type === 'ACCESS_CHANGED') void sync();
}
async function openTab() {
  const id = tabId.value;
  if (id === undefined) return;
  try {
    if (pinned !== undefined) await chrome.tabs.update(pinned, { active: true });
    else await chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel.html?source=' + id), openerTabId: id });
  } catch { error.value = 'Could not open the tab.'; }
}

function navigate(key: Section) {
  page.value = key;
  help.value = false;
  window.scrollTo(0, 0);
}
function inspect(id: string) {
  selected.value = id;
  navigate('Inspector');
  void nextTick(() => document.getElementById('event-picker')?.focus());
}
function onKeys(e: KeyboardEvent) {
  if (document.querySelector('dialog[open]') || e.defaultPrevented || e.isComposing || e.repeat) return;
  if (e.key === 'Escape') { help.value = false; return; }
  const element = e.target as HTMLElement;
  const action = shortcut(e.key, element.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(element.tagName),
    e.ctrlKey || e.metaKey || e.altKey);
  if (!action || !session.value.origin) return;
  e.preventDefault();
  if (action === 'help') help.value = !help.value;
  else if (action === 'record') {
    if (!busy.value) void send(session.value.recording ? 'PAUSE' : 'START');
  } else if (action === 'search') {
    navigate('Live');
    void nextTick(() => searchBox.value?.focus());
  } else {
    navigate(action);
    document.getElementById('tab-' + action)?.focus();
  }
}
function moveTab(e: KeyboardEvent) {
  const i = sections.indexOf(page.value);
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? sections.length - 1
    : (e.key === 'ArrowLeft' || e.key === 'ArrowUp') ? (i + sections.length - 1) % sections.length
    : (e.key === 'ArrowRight' || e.key === 'ArrowDown') ? (i + 1) % sections.length : -1;
  if (next < 0) return;
  e.preventDefault();
  navigate(sections[next]!);
  document.getElementById('tab-' + page.value)?.focus();
}
function refresh() { void sync(); }
onMounted(() => {
  void restoreWindow();
  void loadPreferences();
  window.addEventListener('keydown', onKeys);
  chrome.tabs.onRemoved.addListener(tabChanged);
  timer = window.setInterval(sample, 800);
  chrome.tabs.onActivated.addListener(refresh);
  chrome.tabs.onUpdated.addListener(tabChanged);
  chrome.storage.onChanged.addListener(storageChanged);
  chrome.runtime.onMessage.addListener(accessChanged);
  refresh();
});
onUnmounted(() => {
  window.clearInterval(timer);
  window.removeEventListener('keydown', onKeys);
  chrome.tabs.onRemoved.removeListener(tabChanged);
  chrome.tabs.onActivated.removeListener(refresh);
  chrome.tabs.onUpdated.removeListener(tabChanged);
  chrome.storage.onChanged.removeListener(storageChanged);
  chrome.runtime.onMessage.removeListener(accessChanged);
});
</script>

<template>
  <main :class="{ expanded: pinned !== undefined }">
    <Welcome v-if="tour && session.origin" @finish="finishTour" />
    <aside>
      <header>
        <h1><img src="/icon/mark.svg" width="30" height="30" alt="" />EventLens</h1>
        <div class="tools">
          <button :title="t('Keyboard shortcuts')" :aria-expanded="help" @click="help = !help"><Icon name="keys" /></button>
          <button :title="t('Change language')" @click="setPreference('language', language === 'en' ? 'es' : 'en')">{{ language.toUpperCase() }}</button>
          <button :title="t(theme === 'dark' ? 'Light mode' : 'Dark mode')" @click="setPreference('theme', theme === 'dark' ? 'light' : 'dark')">
            <Icon :name="theme === 'dark' ? 'sun' : 'moon'" />
          </button>
          <button v-if="session.origin" :title="t(pinned === undefined ? 'Open in new tab' : 'Return to site')" @click="openTab">
            <Icon :name="pinned === undefined ? 'expand' : 'back'" />
          </button>
        </div>
      </header>
      <div v-if="help" class="help">
        <b>{{ t('Keyboard shortcuts') }}</b>
        <div><kbd>1–5</kbd>{{ t('Switch tabs') }}</div>
        <div><kbd>R</kbd>{{ t('Start or pause recording') }}</div>
        <div><kbd>/</kbd>{{ t('Search events') }}</div>
        <button v-if="session.origin" @click="tour = true">{{ t('Quick tour') }}</button>
        <div><kbd>?</kbd>{{ t('Keyboard shortcuts') }}</div>
      </div>
      <p v-if="preferenceIssue" role="alert">{{ t('Could not save preferences.') }}</p>
      <div class="site">
        <span class="origin" :title="session.origin">{{ session.origin || t('No site access') }}</span>
        <span class="state" :class="{ live: session.recording }">{{ t(session.recording ? 'Recording' : 'Paused') }}</span>
      </div>
      <template v-if="session.origin">
        <section class="toolbar">
          <button class="primary record" :class="{ stop: session.recording }" :disabled="busy" @click="send(session.recording ? 'PAUSE' : 'START')">
            {{ t(session.recording ? 'Pause recording' : 'Start recording') }}
          </button>
          <button :disabled="busy || (!session.events.length && !session.validation?.started && !session.flow?.started)" @click="send('CLEAR')"><Icon name="trash" />{{ t('Clear') }}</button>
        </section>
        <label class="layer">
          <input type="checkbox" v-model="includeLayer" :disabled="busy || session.recording" />{{ t('Include GTM dataLayer') }}
        </label>
        <p v-if="error" role="alert">{{ t(error) }}</p>
        <p v-if="layerError && session.recording" role="alert">{{ t('Cannot read dataLayer right now. Network capture continues.') }}</p>
        <div class="stats">
          <div><strong data-count>{{ session.events.length }}</strong>{{ t('Events') }}</div>
          <div><strong>{{ unique }}</strong>{{ t('Unique names') }}</div>
          <div><strong :class="{ caution: duplicates }">{{ windowMs ? duplicates : '—' }}</strong>{{ t('Possible duplicates') }}</div>
        </div>
        <div class="sections" role="tablist" :aria-label="t('Workspace')" @keydown="moveTab">
          <button v-for="(key, i) in sections" :key="key" role="tab" :id="'tab-' + key" :aria-controls="'view-' + key"
            :aria-selected="page === key" :aria-keyshortcuts="String(i + 1)" :tabindex="page === key ? 0 : -1" @click="navigate(key)">
            <Icon :name="key" />{{ t(key) }}
          </button>
        </div>
      </template>
    </aside>
    <div class="workspace">
      <p v-if="!session.origin" class="empty">{{ t(pinned === undefined ? 'Click the EventLens toolbar icon on an HTTP or HTTPS page to enable access for this tab.' : 'Source tab closed or access expired. Reopen EventLens from the site.') }}</p>
      <template v-else>
        <section id="view-Live" role="tabpanel" aria-labelledby="tab-Live" v-show="page === 'Live'">
          <div class="search">
            <Icon name="search" />
            <input ref="searchBox" v-model="search" type="search" :aria-label="t('Search events')" :placeholder="t('Search events')" />
            <kbd v-if="!search">/</kbd>
          </div>
          <nav :aria-label="t('Filter by provider')">
            <button :aria-pressed="filter === 'all'" @click="filter = 'all'">{{ t('All') }}</button>
            <button v-for="id in providers" :key="id" :aria-pressed="filter === id"
              :class="id" @click="filter = id">{{ labels[id] }}</button>
          </nav>
          <div class="settings">
            <label>{{ t('Group within') }}
              <select :value="windowMs" @change="changeWindow">
                <option v-for="ms in windows" :key="ms" :value="ms">{{ ms ? ms + ' ms' : t('Off') }}</option>
              </select>
            </label>
            <label class="layer"><input v-model="repeatsOnly" type="checkbox" :disabled="!windowMs" />{{ t('Repeats only') }}</label>
          </div>
          <p v-if="preferenceError" role="alert">{{ t('Cannot access the saved time window. Changes apply here only.') }}</p>
          <h2>{{ t('Activity') }} <span>{{ rows.length }} {{ t(rows.length === 1 ? 'row' : 'rows') }}</span></h2>
          <div v-if="!rows.length" class="empty">
            <Icon name="Live" />
            <p>{{ t(repeatsOnly ? 'No repetitions in this window.' : search ? 'No matching events.' : filter === 'gtm' && !includeLayer ? 'Enable dataLayer before starting a recording.' : session.recording ? 'Waiting for events from this tab.' : 'Start recording to inspect events from this tab.') }}</p>
          </div>
          <article v-for="group in rows" :key="group.first.id">
            <button class="event" :data-provider="group.first.provider" @click="inspect(group.first.id)">
              <span class="row"><b>{{ group.first.name }}</b><time>{{ new Date(group.latest.timestamp).toLocaleTimeString() }}</time></span>
              <small>
                <span :class="group.first.provider">{{ labels[group.first.provider] }}</span>
                <template v-if="group.events.length === 1"> · {{ group.first.transport }} · {{ t(group.first.format) }}</template>
                <template v-else> · {{ group.events.length }} {{ t('events') }} · {{ group.latest.timestamp - group.first.timestamp }} ms</template>
                {{ group.first.source === 'demo' ? ' · Demo' : '' }}
              </small>
              <span v-if="group.duplicates || group.events.length >= burstSize" class="warning">
                <span v-if="group.events.length >= burstSize">{{ t('High volume') }}</span>
                <span v-if="group.duplicates">{{ group.duplicates }} {{ t(group.duplicates === 1 ? 'possible duplicate' : 'possible duplicates') }}</span>
              </span>
              <Icon name="arrow" />
            </button>
          </article>
        </section>
        <section id="view-Inspector" role="tabpanel" aria-labelledby="tab-Inspector" v-show="page === 'Inspector'">
          <h2>{{ t('Inspector') }}<button @click="navigate('Live')"><Icon name="back" />{{ t('Live') }}</button></h2>
          <template v-if="current">
            <select id="event-picker" :value="current.first.id" :aria-label="t('Select event')" @change="selected = ($event.target as HTMLSelectElement).value">
              <option v-for="g in rows" :key="g.first.id" :value="g.first.id">{{ labels[g.first.provider] }} · {{ g.first.name }} · {{ new Date(g.first.timestamp).toLocaleTimeString() }} ×{{ g.events.length }}</option>
            </select>
            <EventDetails v-if="page === 'Inspector'" :key="current.first.id" :group="current" :activity="activity" />
          </template>
          <p v-else class="empty">{{ t('No events match the current Live filters.') }}</p>
        </section>
        <TrackingPanel v-show="page === 'Validator'" role="tabpanel" id="view-Validator" aria-labelledby="tab-Validator"
          :key="tabId + ':' + session.origin" :session="session" :busy="busy" :save="plan => send('PLAN', plan)" />
        <FlowPanel v-show="page === 'Flows'" role="tabpanel" id="view-Flows" aria-labelledby="tab-Flows"
          :key="'flow:' + tabId + ':' + session.origin" :session="session" :busy="busy" :include-layer="includeLayer" :apply="flow => send('FLOW', flow)" />
        <ComparisonPanel v-show="page === 'Compare'" role="tabpanel" id="view-Compare" aria-labelledby="tab-Compare"
          :key="'compare:' + tabId + ':' + session.origin" :session="session" :busy="busy" />
      </template>
      <footer>v{{ version }} · {{ t('Last 300 events per tab. Network capture continues when this view closes.') }}</footer>
    </div>
  </main>
</template>
