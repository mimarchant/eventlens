<script setup lang="ts">
import { t } from './i18n';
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
    notice.value = t('Saved') + ' ' + name + ' ' + t('locally.');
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
    notice.value = t('Deleted') + ' ' + name + '.';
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
  if (!field.tracked) return t('Not tracked');
  const types = field.types.map(kind => t(kind)).join(' / ') || t('Not visible');
  return types + ' · ' + field.present + '/' + field.tracked + (field.tracked < total ? ' ' + t('tracked') : '');
}
</script>

<template>
  <section class="comparison">
    <div class="heading"><b>{{ t('Compare sessions') }}</b><span>{{ saved.length }} {{ t('saved') }}</span></div>
    <p v-if="error" role="alert">{{ t(error) }}</p>
    <p v-if="notice" role="status">{{ t(notice) }}</p>
    <template v-if="removing">
      <p>{{ t('Delete session') }} “{{ removing }}”? {{ t('This cannot be undone.') }}</p>
      <div class="actions">
        <button :disabled="saving" @click="removing = ''">{{ t('Cancel') }}</button>
        <button :disabled="saving" @click="remove">{{ t('Confirm deletion') }}</button>
      </div>
    </template>
    <template v-else>
      <p v-if="session.recording">{{ t('Pause recording to save a session.') }}</p>
      <p v-else-if="!session.events.length">{{ t('Record a test, then pause to save it.') }}</p>
      <p v-else>{{ t('Retained events') }} · {{ session.events.length }}. {{ t('Clear activity before recording your next test.') }}</p>
      <form @submit.prevent="save">
        <input v-model="label" :aria-label="t('Session name')" :placeholder="t('QA before deploy')" maxlength="60" :disabled="saving" />
        <button class="primary" :disabled="saving || busy || session.recording || !session.events.length || !label.trim()">{{ t('Save session') }}</button>
      </form>
      <p>{{ t('Names, counts, types and value fingerprints stay on this device. Use non-sensitive names.') }}</p>
      <details v-if="saved.length" class="manage">
        <summary>{{ t('Manage sessions') }} ({{ saved.length }}/{{ maxSessions }})</summary>
        <div v-for="s in saved" :key="s.label" class="row">
          <span>{{ s.label }} · {{ s.count }} {{ t('events') }}</span>
          <button :disabled="saving" :aria-label="t('Delete session') + ' ' + s.label" @click="removing = s.label">{{ t('Delete') }}</button>
        </div>
      </details>
      <p v-if="saved.length === 1">{{ t('Save another session to compare two runs.') }}</p>
      <template v-if="saved.length >= 2">
        <div class="pick">
          <label>{{ t('A · Baseline') }}
            <select v-model="baseline">
              <option v-for="s in saved" :key="s.label" :value="s.label" :disabled="s.label === candidate">{{ s.label }}</option>
            </select>
          </label>
          <button :aria-label="t('Swap sessions')" @click="swap">⇄</button>
          <label>{{ t('B · Candidate') }}
            <select v-model="candidate">
              <option v-for="s in saved" :key="s.label" :value="s.label" :disabled="s.label === baseline">{{ s.label }}</option>
            </select>
          </label>
        </div>
        <template v-if="report">
          <div class="totals" aria-live="polite">
            <div class="added">{{ report.totals.added }} {{ t('added') }}</div>
            <div class="removed">{{ report.totals.removed }} {{ t('removed') }}</div>
            <div class="changed">{{ report.totals.changed }} {{ t('changed') }}</div>
          </div>
          <p>{{ report.totals.unchanged }} {{ t('unchanged') }} · {{ report.totals.unverified }} {{ t('unverified') }}</p>
          <p v-if="report.baseline.atLimit || report.candidate.atLimit" class="changed">{{ t('A recording reached 300 events. Earlier activity may be missing.') }}</p>
          <p v-if="report.baseline.excluded + report.candidate.excluded" class="changed">{{ t('Excluded unsafe event names · A') }} {{ report.baseline.excluded }} {{ t('/ B') }} {{ report.candidate.excluded }}</p>
          <p v-if="report.baseline.sampledLayer !== report.candidate.sampledLayer" class="changed">{{ t('Only one session sampled GTM. Layer differences are unverified.') }}</p>
          <div class="actions">
            <label class="layer"><input v-model="changesOnly" type="checkbox" />{{ t('Hide unchanged') }}</label>
            <button @click="download('eventlens-comparison.json', report)">{{ t('Export comparison') }}</button>
          </div>
          <p>{{ t('Counts compare A → B. Only visible values are compared. Reports include all rows and omit values and fingerprints.') }}</p>
          <p v-if="!rows.length" class="empty">{{ t('No differences detected in comparable data.') }}</p>
          <details v-for="event in rows" :key="event.provider + '/' + event.name" class="difference">
            <summary>
              <b>{{ event.name }}</b>
              <div class="row">
                <span :class="event.provider">{{ labels[event.provider] }}</span>
                <span>{{ event.before }} → {{ event.after }}</span>
                <span :class="event.status.toLowerCase()">{{ t(event.status) }}</span>
              </div>
            </summary>
            <p v-if="event.status === 'Unverified'">{{ t('Capture coverage differs between sessions.') }}</p>
            <p v-else-if="event.delta">{{ t('Event count') }} {{ event.delta > 0 ? '+' : '' }}{{ event.delta }}</p>
            <div v-for="field in event.fields" :key="field.key" class="field">
              <b>{{ field.key }}</b>
              <span v-if="field.reasons.length" class="changed"> · {{ field.reasons.map(reason => t(reason)).join(' · ') }}</span>
              <div>A · {{ describe(field.before, event.before) }}</div>
              <div>B · {{ describe(field.after, event.after) }}</div>
              <small v-if="!field.valuesCompared">{{ t('Values not compared') }}</small>
            </div>
          </details>
        </template>
      </template>
    </template>
  </section>
</template>

<style scoped>
p { margin: 8px 0; }
button, input, select { padding: 7px; min-width: 0; }
form, .pick { display: grid; align-items: end; grid-template-columns: minmax(0, 1fr) auto; gap: 6px; }
.pick { grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); margin: 10px 0; }
select { display: block; width: 100%; margin-top: 4px; }
.manage { border-block: 1px solid var(--line); padding: 4px 0; }
.manage .row { margin-bottom: 6px; }
.totals, .actions { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 6px; margin: 10px 0; }
.totals div { background: var(--card); padding: 7px 3px; text-align: center; flex: 1 0 auto; border-radius: 6px; }
.layer { font-size: 12px; margin: 0; }
.difference { background: var(--card); padding: 4px 10px; border-radius: 8px; margin-bottom: 7px; }
.difference .row { margin-top: 4px; }
b { color: var(--text); }
.field { border-top: 1px solid var(--line); padding: 8px 0; }
.added, [role=status] { color: var(--green); }
.changed, .unverified { color: var(--orange); }
.removed { color: var(--red); }
</style>
