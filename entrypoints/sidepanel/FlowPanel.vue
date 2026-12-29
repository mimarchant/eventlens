<script setup lang="ts">
import { t } from './i18n';
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { labels, type Session } from '../../types/analytics';
import type { Flow, FlowStep } from '../../types/flow';
import { flowReport, maxSteps, parseFlow } from '../../core/flow';
import { download } from './download';

const props = defineProps<{
  session: Session;
  busy: boolean;
  includeLayer: boolean;
  apply: (flow: Flow | null) => Promise<boolean>;
}>();
const result = computed(() => props.session.flow && flowReport(props.session.flow, props.session.recording));
const locked = computed(() => props.busy || props.session.recording);
const draft = ref<Flow>();
const saved = ref<Flow[]>([]);
const choice = ref('');
const chosen = computed(() => saved.value.find(flow => flow.name === choice.value));
const error = ref('');
const notice = ref('');
const pending = ref<{ action: 'Delete' | 'Replace'; name: string }>();
const prefix = 'flow:';
const blank = (): FlowStep => ({ name: '', provider: 'amplitude' });

async function refresh() {
  try {
    const items = await chrome.storage.local.get(null);
    const flows: Flow[] = [];
    for (const [key, value] of Object.entries(items)) {
      if (!key.startsWith(prefix)) continue;
      try {
        const flow = parseFlow(value);
        if (key === prefix + flow.name) flows.push(flow);
      } catch { /* Skip invalid definitions without blocking other saved flows. */ }
    }
    saved.value = flows.sort((a, b) => a.name.localeCompare(b.name));
    if (!chosen.value) choice.value = '';
  } catch {
    error.value = 'Could not read saved flows.';
  }
}

function storageChanged(changes: Record<string, unknown>, area: string) {
  if (area === 'local' && Object.keys(changes).some(k => k.startsWith(prefix))) void refresh();
}
onMounted(() => {
  chrome.storage.onChanged.addListener(storageChanged);
  void refresh();
});
onUnmounted(() => chrome.storage.onChanged.removeListener(storageChanged));

function edit(flow?: Flow) {
  notice.value = error.value = '';
  draft.value = flow ? parseFlow(flow) : { name: '', steps: [blank(), blank()] };
}

function demo() {
  edit({ name: t('Insurance checkout'), steps: [
    'landing_view', 'cotizacion_iniciada', 'plan_seleccionado', 'datos_completados', 'pago_iniciado',
  ].map(name => ({ provider: 'amplitude', name })) });
}

function move(i: number, delta: number) {
  const steps = draft.value!.steps;
  const [step] = steps.splice(i, 1);
  steps.splice(i + delta, 0, step!);
}

async function submit() {
  error.value = '';
  try {
    if (await props.apply(parseFlow(draft.value))) draft.value = undefined;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Check the flow definition.';
  }
}

async function persist(replace = false) {
  const flow = parseFlow(props.session.flow?.definition);
  notice.value = error.value = '';
  try {
    const key = prefix + flow.name;
    const existing = (await chrome.storage.local.get(key))[key];
    if (existing && !replace) {
      pending.value = { action: 'Replace', name: flow.name };
      return;
    }
    await chrome.storage.local.set({ [key]: flow });
    await refresh();
    choice.value = flow.name;
    notice.value = 'Flow saved on this device.';
  } catch {
    error.value = 'Could not save this flow.';
  }
}

async function confirmChange() {
  const change = pending.value;
  pending.value = undefined;
  if (!change) return;
  if (change.action === 'Replace') {
    if (props.session.flow?.definition.name === change.name) await persist(true);
    return;
  }
  notice.value = error.value = '';
  try {
    await chrome.storage.local.remove(prefix + change.name);
    await refresh();
    notice.value = 'Saved copy deleted.';
  } catch {
    error.value = 'Could not delete the saved flow.';
  }
}
</script>

<template>
  <section class="flow">
    <div class="heading">
      <b>{{ t('Flow inspector') }}</b>
      <span v-if="result" aria-live="polite">{{ result.seen }}/{{ result.steps.length }} {{ t('steps') }} · {{ result.repeats }} {{ t(result.repeats === 1 ? 'repeat' : 'repeats') }} · {{ result.outOfOrder }} {{ t('out of order') }}<template v-if="result.missing"> · {{ result.missing }} {{ t('not seen') }}</template></span>
      <span v-else>{{ t('Check event order') }}</span>
    </div>
    <p v-if="error" role="alert">{{ t(error) }}</p>
    <p v-if="notice" role="status">{{ t(notice) }}</p>
    <template v-if="pending">
      <p>{{ t(pending.action === 'Delete' ? 'Delete saved flow' : 'Replace saved flow') }} “{{ pending.name }}”?</p>
      <div class="actions">
        <button @click="pending = undefined">{{ t('Cancel') }}</button>
        <button @click="confirmChange">{{ t(pending.action === 'Delete' ? 'Confirm delete' : 'Confirm replace') }}</button>
      </div>
    </template>
    <template v-else-if="draft">
      <p>{{ t('Use each provider and event name pair once. Applying starts a new run for this tab and resets the previous flow results.') }}</p>
      <fieldset :disabled="locked">
        <label>{{ t('Flow name') }}<input v-model.trim="draft.name" maxlength="60" :placeholder="t('Insurance checkout')" /></label>
        <div v-for="(step, i) in draft.steps" :key="i" class="edit-step">
          <div class="row">
            <b>{{ t('Step') }} {{ i + 1 }}</b>
            <button :aria-label="t('Move step') + ' ' + (i + 1) + ' ' + t('up')" :disabled="!i" @click="move(i, -1)">↑</button>
            <button :aria-label="t('Move step') + ' ' + (i + 1) + ' ' + t('down')" :disabled="i === draft.steps.length - 1" @click="move(i, 1)">↓</button>
            <button :aria-label="t('Remove step') + ' ' + (i + 1)" :disabled="draft.steps.length <= 2" @click="draft.steps.splice(i, 1)">×</button>
          </div>
          <div class="row">
            <select v-model="step.provider" :aria-label="t('Step') + ' ' + (i + 1) + ' ' + t('provider')">
              <option v-for="(label, id) in labels" :key="id" :value="id">{{ label }}</option>
            </select>
            <input v-model.trim="step.name" :aria-label="t('Step') + ' ' + (i + 1) + ' ' + t('event')" maxlength="120" :placeholder="t('Event name')" />
          </div>
        </div>
        <button :disabled="draft.steps.length >= maxSteps" @click="draft.steps.push(blank())">{{ t('Add step') }}</button>
      </fieldset>
      <p v-if="session.recording">{{ t('Pause recording to apply changes.') }}</p>
      <div class="actions">
        <button @click="draft = undefined; error = ''">{{ t('Cancel') }}</button>
        <button class="primary" :disabled="locked" @click="submit">{{ t('Apply flow') }}</button>
      </div>
    </template>
    <template v-else>
      <template v-if="result">
        <h3>{{ result.name }}</h3>
        <progress :value="result.seen" :max="result.steps.length" :aria-label="t('Observed steps')" />
        <p v-if="result.steps.some(s => s.provider === 'gtm') && !includeLayer" class="warn">{{ t('Enable GTM dataLayer before recording to check GTM steps.') }}</p>
        <ol class="path" :aria-label="t('Expected flow')">
          <li v-for="step in result.steps" :key="step.step" :class="{ seen: step.hits, issue: step.status === 'Not seen' || step.status === 'Out of order' }">
            <span class="number">{{ step.step }}</span>
            <b>{{ step.name }}</b>
            <div>
              <span :class="step.provider">{{ labels[step.provider] }}</span> · {{ t(step.status) }}
              <span v-if="step.repeats" class="warn"> · {{ step.repeats }} {{ t('extra') }}</span>
            </div>
          </li>
        </ol>
        <template v-if="result.matched">
          <h4>{{ t('Capture order') }} · {{ result.matched }}</h4>
          <p v-if="result.omitted">{{ t('Earlier matches omitted here and in the export') }} · {{ result.omitted }}</p>
          <ol class="trace" :aria-label="t('Capture order')">
            <li v-for="item in result.timeline" :key="item.position">
              <span class="number">{{ item.step }}</span>
              <span>{{ result.steps[item.step - 1]?.name }}<em v-if="item.repeat"> · {{ t('repeat') }}</em></span>
              <time>{{ item.gapMs === null ? '—' : '+' + item.gapMs + ' ms' }}</time>
            </li>
          </ol>
          <p>{{ t('Gaps use capture times between matches. Batches and GTM samples can share a time. Capture order can differ from user actions.') }}</p>
        </template>
        <p v-else-if="!result.started">{{ t('Start recording to follow these steps. Pause to check for missing events.') }}</p>
        <p v-else>{{ t(session.recording ? 'Waiting for a matching event.' : 'No matching events captured.') }}</p>
        <div class="actions">
          <button :disabled="!result.started" @click="download('eventlens-flow-qa.json', result)">{{ t('Export flow QA') }}</button>
          <button @click="persist()">{{ t('Save locally') }}</button>
          <button :disabled="locked" @click="edit(session.flow?.definition)">{{ t('Edit flow') }}</button>
          <button :disabled="locked" @click="apply(null); notice = ''">{{ t('Detach flow') }}</button>
        </div>
      </template>
      <p v-else>{{ t('Follow a sequence across providers. Only saved definitions persist on this device.') }}</p>
      <div v-if="saved.length" class="library">
        <label>{{ t('Saved flows') }}
          <select v-model="choice">
            <option value="">{{ t('Choose a flow') }}</option>
            <option v-for="flow in saved" :key="flow.name" :value="flow.name">{{ flow.name }}</option>
          </select>
        </label>
        <div class="actions">
          <button :disabled="locked || !chosen" @click="edit(chosen)">{{ t('Load flow') }}</button>
          <button :disabled="!chosen" @click="pending = { action: 'Delete', name: choice }">{{ t('Delete saved copy') }}</button>
        </div>
      </div>
      <p v-if="session.recording">{{ t('Pause to change the active flow.') }}</p>
      <div class="actions">
        <button :disabled="locked" @click="edit()">{{ t('New flow') }}</button>
        <button :disabled="locked" @click="demo">{{ t('Use demo flow') }}</button>
        <button v-if="session.validation && session.validation.plan.events.length > 1" :disabled="locked"
          @click="edit({ name: t('Tracking plan'), steps: session.validation.plan.events })">{{ t('From tracking plan') }}</button>
      </div>
    </template>
  </section>
</template>

<style scoped>
h3, h4, p { margin: 8px 0; }
h3, h4, b { color: var(--text); }
progress { width: 100%; height: 6px; accent-color: var(--green); display: block; }
ol { list-style: none; margin: 10px 0; padding: 0; }
.path { padding: 12px; border-radius: 8px; background: var(--card); }
.path li { position: relative; margin-left: 10px; padding: 0 0 15px 22px; border-left: 1px solid var(--line); }
.path li:last-child { padding-bottom: 0; border-color: transparent; }
.number { display: grid; place-items: center; width: 22px; height: 22px; background: var(--raised); color: var(--text); border-radius: 50%; font-weight: 650; }
.path .number { position: absolute; left: -11px; }
.seen .number { color: var(--green); background: var(--greenBg); }
.issue .number { color: var(--orange); background: var(--amberBg); }
.issue, .warn, em { color: var(--orange); font-style: normal; }
.trace { max-height: 220px; overflow: auto; }
.trace li { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid var(--line); }
.actions { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0; }
button, input, select { padding: 7px; min-width: 0; }
fieldset { min-width: 0; padding: 0; margin: 0; border: none; }
label select, label input { width: 100%; margin-top: 4px; }
.edit-step { background: var(--card); border: 1px solid var(--line); border-radius: 8px; margin: 8px 0; padding: 8px; }
.row { gap: 5px; }
.row b { margin-right: auto; }
.row button { padding: 4px 9px; }
.row + .row { margin-top: 6px; }
.row select { flex-shrink: 0; }
.library { padding-top: 8px; border-top: 1px solid var(--line); }
</style>
