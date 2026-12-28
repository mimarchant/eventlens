<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { forOrigin } from '../../core/session';
import { labels, sessionKey, type Provider, type Session } from '../../types/analytics';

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
const activity = computed(() => session.value.events.filter(e =>
  (filter.value === 'all' || e.provider === filter.value) &&
  e.name.toLowerCase().includes(search.value.trim().toLowerCase())).reverse());
const unique = computed(() => new Set(session.value.events.map(e => e.name)).size);
let generation = 0;

async function sync() {
  const request = ++generation;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const origin = tab?.url && /^https?:\/\//.test(tab.url) ? new URL(tab.url).origin : '';
  const key = tab?.id === undefined ? '' : sessionKey(tab.id);
  const state = forOrigin(key && origin ? (await chrome.storage.session.get(key))[key] : undefined, origin);
  if (request !== generation) return;
  if (tabId.value !== tab?.id || origin !== session.value.origin) {
    selected.value = search.value = error.value = '';
    filter.value = 'all';
    includeLayer.value = state.includeLayer === true;
    layerError.value = false;
  }
  tabId.value = tab?.id;
  session.value = state;
  if (state.recording) includeLayer.value = state.includeLayer === true;
}

async function send(type: 'START' | 'PAUSE' | 'CLEAR') {
  busy.value = true;
  error.value = '';
  try {
    const result = await chrome.runtime.sendMessage({ type, tabId: tabId.value, origin: session.value.origin, includeLayer: includeLayer.value });
    if (!result?.ok) throw Error();
    layerError.value = false;
    if (type === 'CLEAR') {
      selected.value = search.value = '';
      filter.value = 'all';
    }
  } catch {
    error.value = 'Could not update this tab. Click the EventLens toolbar icon and try again.';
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

function storageChanged(changes: Record<string, unknown>, area: string) {
  if (area === 'session' && tabId.value !== undefined && sessionKey(tabId.value) in changes) void sync();
}
function tabChanged(id: number) {
  if (id === tabId.value) void sync();
}
function accessChanged(message: { type?: string }) {
  if (message.type === 'ACCESS_CHANGED') void sync();
}
function refresh() { void sync(); }
onMounted(() => {
  timer = window.setInterval(sample, 800);
  chrome.tabs.onActivated.addListener(refresh);
  chrome.tabs.onUpdated.addListener(tabChanged);
  chrome.storage.onChanged.addListener(storageChanged);
  chrome.runtime.onMessage.addListener(accessChanged);
  refresh();
});
onUnmounted(() => {
  window.clearInterval(timer);
  chrome.tabs.onActivated.removeListener(refresh);
  chrome.tabs.onUpdated.removeListener(tabChanged);
  chrome.storage.onChanged.removeListener(storageChanged);
  chrome.runtime.onMessage.removeListener(accessChanged);
});
</script>

<template>
  <main>
    <header>
      <h1><span class="logo" aria-hidden="true">◎</span> EventLens</h1>
      <span class="state" :class="{ live: session.recording }">{{ session.recording ? 'Recording' : 'Paused' }}</span>
    </header>
    <p class="origin">{{ session.origin || 'No site access' }}</p>
    <p v-if="!session.origin" class="empty">Click the EventLens toolbar icon on an HTTP or HTTPS page to enable access for this tab.</p>
    <template v-else>
      <label class="layer">
        <input type="checkbox" v-model="includeLayer" :disabled="busy || session.recording" />
        Include GTM dataLayer
      </label>
      <section class="toolbar">
        <button class="primary" :disabled="busy" @click="send(session.recording ? 'PAUSE' : 'START')">
          {{ session.recording ? 'Pause recording' : 'Start recording' }}
        </button>
        <button :disabled="busy || !session.events.length" @click="send('CLEAR')">Clear</button>
      </section>
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-if="layerError && session.recording" role="alert">Cannot read dataLayer right now. Network capture continues.</p>
      <div class="stats">
        <div><strong data-count>{{ session.events.length }}</strong>Events</div>
        <div><strong>{{ unique }}</strong>Unique names</div>
      </div>
      <nav aria-label="Filter by provider">
        <button :aria-pressed="filter === 'all'" @click="filter = 'all'">All</button>
        <button v-for="id in providers" :key="id" :aria-pressed="filter === id"
          :class="id" @click="filter = id">{{ labels[id] }}</button>
      </nav>
      <input v-model="search" type="search" aria-label="Search events" placeholder="Search events" />
      <h2>Activity <span>{{ activity.length }}</span></h2>
      <p v-if="!activity.length" class="empty">
        {{ search ? 'No matching events.' : filter === 'gtm' && !includeLayer ? 'Enable dataLayer before starting a recording.' : session.recording ? 'Waiting for events from this tab.' : 'Start recording to inspect events from this tab.' }}
      </p>
      <article v-for="event in activity" :key="event.id">
        <button class="event" :data-provider="event.provider" :aria-expanded="selected === event.id" @click="selected = selected === event.id ? '' : event.id">
          <span class="row"><b>{{ event.name }}</b><time>{{ new Date(event.timestamp).toLocaleTimeString() }}</time></span>
          <small><span :class="event.provider">{{ labels[event.provider] }}</span> · {{ event.transport }} · {{ event.format }}{{ event.source === 'demo' ? ' · Demo' : '' }}</small>
        </button>
        <pre v-if="selected === event.id">{{ JSON.stringify(event, null, 2) }}</pre>
      </article>
    </template>
    <footer>v{{ version }} · Last 300 events per tab. Network capture continues with the panel closed. The active tab’s dataLayer is sampled while the panel is open.</footer>
  </main>
</template>
