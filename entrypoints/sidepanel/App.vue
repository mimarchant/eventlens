<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { forOrigin } from '../../core/session';
import { sessionKey, type Session } from '../../types/analytics';

const session = ref<Session>(forOrigin(undefined, ''));
const tabId = ref<number>();
const selected = ref('');
const search = ref('');
const error = ref('');
const busy = ref(false);
const version = chrome.runtime.getManifest().version;
const activity = computed(() => session.value.events.filter(e =>
  e.name.toLowerCase().includes(search.value.trim().toLowerCase())).reverse());
const unique = computed(() => new Set(session.value.events.map(e => e.name)).size);
let generation = 0;

async function sync() {
  const request = ++generation;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const origin = tab?.url && /^https?:\/\//.test(tab.url) ? new URL(tab.url).origin : '';
  const key = tab?.id === undefined ? '' : sessionKey(tab.id);
  const state = key && origin ? (await chrome.storage.session.get(key))[key] : undefined;
  if (request !== generation) return;
  if (tabId.value !== tab?.id || origin !== session.value.origin) {
    selected.value = search.value = error.value = '';
  }
  tabId.value = tab?.id;
  session.value = forOrigin(state, origin);
}

async function send(type: 'START' | 'PAUSE' | 'CLEAR') {
  busy.value = true;
  error.value = '';
  try {
    const result = await chrome.runtime.sendMessage({ type, tabId: tabId.value, origin: session.value.origin });
    if (!result?.ok) throw Error();
    if (type === 'CLEAR') selected.value = search.value = '';
  } catch {
    error.value = 'Could not update this tab. Click the EventLens toolbar icon and try again.';
  } finally {
    busy.value = false;
    await sync();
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
  chrome.tabs.onActivated.addListener(refresh);
  chrome.tabs.onUpdated.addListener(tabChanged);
  chrome.storage.onChanged.addListener(storageChanged);
  chrome.runtime.onMessage.addListener(accessChanged);
  refresh();
});
onUnmounted(() => {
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
      <section class="toolbar">
        <button class="primary" :disabled="busy" @click="send(session.recording ? 'PAUSE' : 'START')">
          {{ session.recording ? 'Pause recording' : 'Start recording' }}
        </button>
        <button :disabled="busy || !session.events.length" @click="send('CLEAR')">Clear</button>
      </section>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="stats">
        <div><strong data-count>{{ session.events.length }}</strong>Events</div>
        <div><strong>{{ unique }}</strong>Unique names</div>
      </div>
      <input v-model="search" type="search" aria-label="Search events" placeholder="Search events" />
      <h2>Activity <span>{{ activity.length }}</span></h2>
      <p v-if="!activity.length" class="empty">
        {{ search ? 'No matching events.' : session.recording ? 'Waiting for an Amplitude request from this tab.' : 'Start recording to inspect Amplitude requests from this tab.' }}
      </p>
      <article v-for="event in activity" :key="event.id">
        <button class="event" :aria-expanded="selected === event.id" @click="selected = selected === event.id ? '' : event.id">
          <span class="row"><b>{{ event.name }}</b><time>{{ new Date(event.timestamp).toLocaleTimeString() }}</time></span>
          <small>{{ event.source === 'demo' ? 'Demo' : 'Amplitude' }} · {{ event.transport }} · {{ event.format }}</small>
        </button>
        <pre v-if="selected === event.id">{{ JSON.stringify(event, null, 2) }}</pre>
      </article>
    </template>
    <footer>v{{ version }} · Last 300 events per tab. Recording continues with the panel closed until paused or the site changes.</footer>
  </main>
</template>
