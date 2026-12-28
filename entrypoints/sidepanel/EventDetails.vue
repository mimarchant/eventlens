<script setup lang="ts">
import { computed, ref } from 'vue';
import { compareProperties, type EventGroup } from '../../core/analysis';
import { labels, type AnalyticsEvent } from '../../types/analytics';

const props = defineProps<{ group: EventGroup; activity: AnalyticsEvent[] }>();
const leftId = ref(props.group.first.id);
const rightId = ref(props.group.events.length > 1 ? props.group.latest.id : '');
const left = computed(() => props.group.events.find(e => e.id === leftId.value) ?? props.group.first);
const right = computed(() => props.activity.find(e => e.id === rightId.value));
const others = computed(() => {
  const ids = new Set(props.group.events.map(e => e.id));
  return props.activity.filter(e => !ids.has(e.id)).reverse();
});
const diff = computed(() => right.value ? compareProperties(left.value.properties, right.value.properties) : []);

function describe(event: AnalyticsEvent, index: number) {
  return '#' + (index + 1) + ' · +' + (event.timestamp - props.group.first.timestamp) + ' ms · ' + event.format;
}
</script>

<template>
  <div class="details">
    <template v-if="group.events.length > 1">
      <p v-if="group.duplicates">Possible duplicates have matching visible properties. Check for repeated handlers or retries.</p>
      <p>Capture times can coincide within a batch or a dataLayer sample.</p>
      <label>Event A
        <select v-model="leftId" aria-label="Event A">
          <option v-for="(event, i) in group.events" :key="event.id" :value="event.id">{{ describe(event, i) }}</option>
        </select>
      </label>
    </template>
    <label v-if="activity.length > 1">Compare with
      <select v-model="rightId" aria-label="Compare with">
        <option value="">Choose an event</option>
        <optgroup v-if="group.events.length > 1" label="This group">
          <option v-for="(event, i) in group.events" :key="event.id" :value="event.id">{{ describe(event, i) }}</option>
        </optgroup>
        <optgroup v-if="others.length" label="Other events">
          <option v-for="(event, i) in others" :key="event.id" :value="event.id">
            {{ labels[event.provider] }} · {{ event.name }} · {{ new Date(event.timestamp).toLocaleTimeString() }} · #{{ i + 1 }}
          </option>
        </optgroup>
      </select>
    </label>
    <template v-if="right">
      <p v-if="left.id === right.id">Choose two different events to compare.</p>
      <p v-else-if="!diff.length">Neither event has visible properties.</p>
      <table v-else>
        <caption>Filtered properties</caption>
        <thead><tr><th>Field</th><th>A</th><th>B</th></tr></thead>
        <tbody>
          <tr v-for="item in diff" :key="item.key" :class="item.status">
            <th scope="row">{{ item.key }}<span>{{ item.status }}</span></th>
            <td>{{ JSON.stringify(item.before) ?? '—' }}</td>
            <td>{{ JSON.stringify(item.after) ?? '—' }}</td>
          </tr>
        </tbody>
      </table>
    </template>
    <details v-if="right">
      <summary>Event A · JSON</summary>
      <pre>{{ JSON.stringify(left, null, 2) }}</pre>
    </details>
    <pre v-else>{{ JSON.stringify(left, null, 2) }}</pre>
    <details v-if="right && left.id !== right.id">
      <summary>Event B · JSON</summary>
      <pre>{{ JSON.stringify(right, null, 2) }}</pre>
    </details>
  </div>
</template>
