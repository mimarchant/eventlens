<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import type { AnalyticsEvent } from '../../types/analytics';
const events = ref<AnalyticsEvent[]>([]);
const recording = ref(false);
const selectedId = ref<string | null>(null);
const search = ref('');
const currentTabId = ref<number | null>(null);
const selected = computed(() => events.value.find(e => e.id === selectedId.value));
const filtered = computed(() => events.value.filter(e => e.name.toLowerCase().includes(search.value.toLowerCase())));
let timer: ReturnType<typeof setInterval> | undefined;
async function refresh() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTabId.value = tab?.id ?? null;
  if (currentTabId.value === null) { events.value = []; return; }
  events.value = await chrome.runtime.sendMessage({ type: 'GET_EVENTS', tabId: currentTabId.value }) ?? [];
}
async function toggle() {
  recording.value = !recording.value;
  await chrome.storage.local.set({ recording: recording.value });
}
async function clear() {
  if (currentTabId.value !== null) await chrome.runtime.sendMessage({ type: 'CLEAR_EVENTS', tabId: currentTabId.value });
  events.value = [];
  selectedId.value = null;
}
onMounted(async () => {
  recording.value = (await chrome.storage.local.get('recording')).recording === true;
  await refresh();
  timer = setInterval(() => { void refresh(); }, 650);
});
onUnmounted(() => { if (timer) clearInterval(timer); });
</script>

<template>
  <main class="shell">
    <header><div><h1><span class="logo">◉</span> EventLens</h1><p>Real-time analytics debugging</p></div><span class="version">v0.1.0</span></header>
    <section class="toolbar"><button class="primary" :class="{ active: recording }" @click="toggle">{{ recording ? '● Recording — Pause' : '▶ Start recording' }}</button><button @click="clear">Clear</button></section>
    <p class="hint">Captures Amplitude HTTP API events (fetch / XHR) while enabled. Only selected, non-identifying properties are retained. Refresh the page after installing.</p>
    <div class="stats"><div><strong>{{ events.length }}</strong><small>Events</small></div><div><strong>{{ new Set(events.map(e => e.name)).size }}</strong><small>Unique names</small></div></div>
    <input v-model="search" aria-label="Search events" placeholder="Search events..." />
    <h2>Activity <span>{{ filtered.length }}</span></h2>
    <p v-if="!filtered.length" class="empty">No events captured yet. Start recording and interact with a page using Amplitude.</p>
    <div v-for="event in [...filtered].reverse()" :key="event.id" class="event" :class="{ selected: selectedId === event.id }" @click="selectedId = selectedId === event.id ? null : event.id">
      <div><strong>{{ event.name }}</strong><span>{{ new Date(event.timestamp).toLocaleTimeString() }}</span></div><small>Amplitude · {{ event.source }}</small>
    </div>
    <section v-if="selected" class="details"><h2>Event details</h2><pre>{{ JSON.stringify(selected, null, 2) }}</pre></section>
  </main>
</template>
