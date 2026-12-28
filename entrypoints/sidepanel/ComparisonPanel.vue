<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import { compareSessions, type Snapshot } from '../../core/comparison';
import { labels, type Session } from '../../types/analytics';
import { listSnapshots, maxSessions, removeSnapshot, saveSnapshot, storageKey } from './snapshots';
import { download } from './download';

const props = defineProps<{ session: Session; busy: boolean }>();
const saved = shallowRef<Snapshot[]>([]);
const label = ref('');
const baseline = ref('');
const candidate = ref('');
const removing = ref('');
const saving = ref(false);
const error = ref('');
const notice = ref('');
const changesOnly = ref(true);
const report = computed(() => {
  const a = saved.value.find(s => s.label === baseline.value);
  const b = saved.value.find(s => s.label === candidate.value);
  return a && b && a !== b ? compareSessions(a, b) : undefined;
});
const rows = computed(() => report.value?.events.filter(e => !changesOnly.value || e.status !== 'Unchanged') ?? []);

function update(snapshots: Snapshot[]) {
  saved.value = snapshots;
  const exists = (value: string) => snapshots.some(s => s.label === value);
  if (!exists(removing.value)) removing.value = '';
  if (!exists(baseline.value)) baseline.value = snapshots[1]?.label ?? snapshots[0]?.label ?? '';
  if (!exists(candidate.value) || candidate.value === baseline.value) {
    candidate.value = snapshots.find(s => s.label !== baseline.value)?.label ?? '';
  }
}

async function refresh() {
  try {
    update(await listSnapshots());
  } catch {
    error.value = 'Could not read saved sessions.';
  }
}

function onChange(changes: Record<string, unknown>, area: string) {
  if (area === 'local' && storageKey in changes) void refresh();
}
onMounted(() => {
  chrome.storage.onChanged.addListener(onChange);
  void refresh();
});
onUnmounted(() => chrome.storage.onChanged.removeListener(onChange));

async function save() {
  const name = label.value.trim();
  error.value = notice.value = '';
  saving.value = true;
  try {
    const items = await saveSnapshot(props.session, name);
    update(items);
    if (items.length > 1) candidate.value = name;
    label.value = '';
    notice.value = 'Saved ' + name + ' locally.';
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not save this session.';
  } finally {
    saving.value = false;
  }
}

async function remove() {
  const name = removing.value;
  error.value = notice.value = '';
  saving.value = true;
  try {
    update(await removeSnapshot(name));
    notice.value = 'Deleted ' + name + '.';
  } catch {
    error.value = 'Could not delete this session.';
  } finally {
    saving.value = false;
  }
}

function swap() {
  [baseline.value, candidate.value] = [candidate.value, baseline.value];
}

function describe(field: { types: string[]; present: number; tracked: number }, total: number) {
  if (!field.tracked) return 'Not tracked';
  const types = field.types.join(' / ') || 'Not visible';
  return types + ' · ' + field.present + '/' + field.tracked + (field.tracked < total ? ' tracked' : '');
}
</script>

<template>
  <details class="comparison">
    <summary><b>Compare sessions</b><span>{{ saved.length }} saved</span></summary>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <template v-if="removing">
      <p>Delete “{{ removing }}” from this device? This cannot be undone.</p>
      <div class="actions">
        <button :disabled="saving" @click="removing = ''">Cancel</button>
        <button :disabled="saving" @click="remove">Confirm deletion</button>
      </div>
    </template>
    <template v-else>
      <p v-if="session.recording">Pause recording to save a session.</p>
      <p v-else-if="!session.events.length">Record a test, then pause to save it.</p>
      <p v-else>Save all {{ session.events.length }} retained captures as a summary. Clear activity before recording your next test.</p>
      <form @submit.prevent="save">
        <input v-model="label" aria-label="Session name" placeholder="QA before deploy" maxlength="60" :disabled="saving" />
        <button class="primary" :disabled="saving || busy || session.recording || !session.events.length || !label.trim()">Save session</button>
      </form>
      <p>Names, counts, types and value fingerprints stay on this device. Use non-sensitive names.</p>
      <details v-if="saved.length" class="manage">
        <summary>Manage sessions ({{ saved.length }}/{{ maxSessions }})</summary>
        <div v-for="s in saved" :key="s.label" class="row">
          <span>{{ s.label }} · {{ s.count }} events</span>
          <button :disabled="saving" :aria-label="'Delete session ' + s.label" @click="removing = s.label">Delete</button>
        </div>
      </details>
      <p v-if="saved.length === 1">Save another session to compare two runs.</p>
      <template v-if="saved.length >= 2">
        <div class="pick">
          <label>A · Baseline
            <select v-model="baseline">
              <option v-for="s in saved" :key="s.label" :value="s.label" :disabled="s.label === candidate">{{ s.label }}</option>
            </select>
          </label>
          <button aria-label="Swap sessions" @click="swap">⇄</button>
          <label>B · Candidate
            <select v-model="candidate">
              <option v-for="s in saved" :key="s.label" :value="s.label" :disabled="s.label === baseline">{{ s.label }}</option>
            </select>
          </label>
        </div>
        <template v-if="report">
          <div class="totals" aria-live="polite">
            <div class="added">{{ report.totals.added }} added</div>
            <div class="removed">{{ report.totals.removed }} removed</div>
            <div class="changed">{{ report.totals.changed }} changed</div>
          </div>
          <p>{{ report.totals.unchanged }} unchanged · {{ report.totals.unverified }} unverified</p>
          <p v-if="report.baseline.atLimit || report.candidate.atLimit" class="changed">A recording reached 300 events. Earlier activity may be missing.</p>
          <p v-if="report.baseline.excluded + report.candidate.excluded" class="changed">Excluded unsafe event names · A {{ report.baseline.excluded }} / B {{ report.candidate.excluded }}</p>
          <p v-if="report.baseline.sampledLayer !== report.candidate.sampledLayer" class="changed">Only one session sampled GTM. Layer differences are unverified.</p>
          <div class="actions">
            <label class="layer"><input v-model="changesOnly" type="checkbox" />Hide unchanged</label>
            <button @click="download('eventlens-comparison.json', report)">Export comparison</button>
          </div>
          <p>Counts compare A → B. Only visible values are compared. Reports include all rows and omit values and fingerprints.</p>
          <p v-if="!rows.length" class="empty">No differences detected in comparable data.</p>
          <details v-for="event in rows" :key="event.provider + '/' + event.name" class="difference">
            <summary>
              <b>{{ event.name }}</b>
              <div class="row">
                <span :class="event.provider">{{ labels[event.provider] }}</span>
                <span>{{ event.before }} → {{ event.after }}</span>
                <span :class="event.status.toLowerCase()">{{ event.status }}</span>
              </div>
            </summary>
            <p v-if="event.status === 'Unverified'">Capture coverage differs between sessions.</p>
            <p v-else-if="event.delta">Event count {{ event.delta > 0 ? '+' : '' }}{{ event.delta }}</p>
            <div v-for="field in event.fields" :key="field.key" class="field">
              <b>{{ field.key }}</b>
              <span v-if="field.reasons.length" class="changed"> · {{ field.reasons.join(' · ') }}</span>
              <div>A · {{ describe(field.before, event.before) }}</div>
              <div>B · {{ describe(field.after, event.after) }}</div>
              <small v-if="!field.valuesCompared">Values not compared</small>
            </div>
          </details>
        </template>
      </template>
    </template>
  </details>
</template>

<style scoped>
.comparison { border: 1px solid #34405e; border-radius: 10px; margin-bottom: 14px; padding: 4px 10px; font-size: 12px; color: #becee8; overflow-wrap: anywhere; }
.comparison > summary { color: #e0e8ff; }
.comparison > summary span { margin-left: 8px; color: #aabaf9; }
p { margin: 8px 0; }
button, input, select { padding: 7px; min-width: 0; }
form, .pick { display: grid; align-items: end; grid-template-columns: minmax(0, 1fr) auto; gap: 6px; }
.pick { grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); margin: 10px 0; }
select { display: block; width: 100%; margin-top: 4px; }
.manage { border-block: 1px solid #2b3650; padding: 4px 0; }
.manage .row { margin-bottom: 6px; }
.totals, .actions { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 6px; margin: 10px 0; }
.totals div { background: #161f33; padding: 7px 3px; text-align: center; flex: 1 0 auto; border-radius: 6px; }
.layer { font-size: 12px; margin: 0; }
.difference { background: #161f33; padding: 4px 10px; border-radius: 8px; margin-bottom: 7px; }
.difference .row { margin-top: 4px; }
b { color: #edf2ff; }
.field { border-top: 1px solid #34405e; padding: 8px 0; }
.added, [role=status] { color: #77e2cd; }
.changed, .unverified { color: #ffcc86; }
.removed { color: #ffadac; }
</style>
