<script setup lang="ts">
import { computed, ref } from 'vue';
import { labels, type Session } from '../../types/analytics';
import { fieldTypes, type Plan, type Rule } from '../../types/tracking';
import { maxFields, maxPlanBytes, maxRules, parsePlan, report } from '../../core/tracking';

const props = defineProps<{
  session: Session;
  busy: boolean;
  save: (plan: Plan | null) => Promise<boolean>;
}>();
const plan = computed(() => props.session.validation?.plan);
const result = computed(() => props.session.validation && report(props.session.validation, props.session.recording));
const draft = ref<Plan>();
const error = ref('');
const file = ref<HTMLInputElement>();
const locked = computed(() => props.busy || props.session.recording);
const blankRule = (): Rule => ({ provider: 'amplitude', name: '', fields: [] });

function edit() {
  draft.value = plan.value ? parsePlan(plan.value) : { version: 1, events: [blankRule()] };
  error.value = '';
}

async function apply() {
  try {
    const valid = parsePlan(draft.value);
    if (await props.save(valid)) {
      draft.value = undefined;
      error.value = '';
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Check the rules and try again.';
  }
}

async function importPlan() {
  const input = file.value;
  const source = input?.files?.[0];
  if (!input || !source) return;
  input.value = '';
  error.value = '';
  if (source.size > maxPlanBytes) {
    error.value = 'Choose a JSON plan of up to 64 KiB.';
    return;
  }
  try {
    draft.value = parsePlan(JSON.parse(await source.text()));
  } catch (e) {
    error.value = e instanceof Error && !(e instanceof SyntaxError) ? e.message : 'Cannot read this JSON plan.';
  }
}

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}
</script>

<template>
  <details class="validator">
    <summary>
      <b>Tracking validator</b>
      <span v-if="result" class="totals" aria-live="polite">
        {{ result.checked }} checked · {{ result.failed }} failed · {{ result.unseen }} not seen
      </span>
      <span v-else>Set up a plan</span>
    </summary>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="!draft">
      <template v-if="result && plan">
        <div v-for="rule in result.events" :key="rule.provider + '/' + rule.name" class="rule">
          <div class="row">
            <b>{{ rule.name }}</b>
            <span class="badge" :class="{ bad: rule.failed || rule.status === 'Not seen', good: rule.status === 'Passed' }">
              {{ rule.status }}
            </span>
          </div>
          <span :class="rule.provider">{{ labels[rule.provider] }}</span> · {{ rule.seen }} seen · {{ rule.failed }} failed
          <div v-for="field in rule.fields" :key="field.key" class="field">
            <b>{{ field.key }}</b> · expected {{ field.expected }}
            <div v-for="(count, kind) in field.observed" :key="kind" :class="kind === field.expected ? 'good' : 'bad'">
              {{ kind }} × {{ count }}
            </div>
          </div>
        </div>
        <p v-if="plan.events.some(rule => rule.provider === 'gtm') && !session.includeLayer">
          Enable GTM dataLayer before recording to check GTM rules.
        </p>
        <p>Counts include all matching captures since Apply or Clear. Pause to check for unseen events. Reports include rule names and counts only.</p>
        <div class="actions">
          <button @click="download('eventlens-qa.json', result)">Export QA report</button>
          <button @click="download('eventlens-plan.json', plan)">Export plan</button>
        </div>
      </template>
      <p v-else>Check event names and required property types for this tab. Plans expire with the session. Export a plan to reuse it.</p>
      <p v-if="session.recording">Pause recording to edit rules.</p>
      <div class="actions">
        <button :disabled="locked" @click="edit">{{ plan ? 'Edit plan' : 'Create plan' }}</button>
        <button :disabled="locked" @click="file?.click()">Import plan</button>
        <input ref="file" hidden type="file" accept=".json,application/json" aria-label="Plan JSON" @change="importPlan" />
      </div>
    </template>
    <template v-else>
      <p>Match exact event names. All listed fields are required. Extra fields capture types only. Applying resets validation counts and checks future events.</p>
      <p v-if="session.recording">Pause to apply changes. Recording still uses the saved rules.</p>
      <fieldset v-for="(rule, i) in draft.events" :key="i" :disabled="locked">
        <legend>Event {{ i + 1 }}</legend>
        <label>Provider
          <select v-model="rule.provider">
            <option v-for="(name, id) in labels" :key="id" :value="id">{{ name }}</option>
          </select>
        </label>
        <label>Event name<input v-model.trim="rule.name" maxlength="120" placeholder="begin_checkout" /></label>
        <div v-for="(field, j) in rule.fields" :key="j" class="editor-field">
          <input v-model.trim="field.key" aria-label="Property name" maxlength="40" placeholder="Property" />
          <select v-model="field.type" aria-label="Expected type">
            <option v-for="kind in fieldTypes" :key="kind" :value="kind">{{ kind }}</option>
          </select>
          <button :aria-label="'Remove property ' + (j + 1)" @click="rule.fields.splice(j, 1)">×</button>
        </div>
        <div class="actions">
          <button :disabled="rule.fields.length >= maxFields" @click="rule.fields.push({ key: '', type: 'string' })">Add property</button>
          <button @click="draft.events.splice(i, 1)">Remove event</button>
        </div>
      </fieldset>
      <div class="actions">
        <button :disabled="locked || draft.events.length >= maxRules" @click="draft.events.push(blankRule())">Add event</button>
        <button @click="draft = undefined; error = ''">Cancel</button>
        <button v-if="draft.events.length" class="primary" :disabled="locked" @click="apply">Apply plan</button>
        <button v-else-if="plan" :disabled="locked" @click="save(null).then(ok => { if (ok) draft = undefined })">Remove plan and counts</button>
      </div>
    </template>
  </details>
</template>

<style scoped>
.validator { border: 1px solid #34405e; border-radius: 10px; margin-bottom: 14px; padding: 4px 10px; font-size: 12px; color: #becee8; }
summary { color: #e0e8ff; }
summary span { margin-left: 8px; color: #aabaf9; }
.totals { display: block; margin: 4px 0 0 15px; }
.rule, fieldset { min-width: 0; border: 1px solid #2b3650; background: #161f33; border-radius: 8px; margin: 8px 0; padding: 10px; overflow-wrap: anywhere; }
.rule b, legend { color: #edf2ff; }
.field { padding-top: 6px; border-top: 1px solid #303b56; margin-top: 6px; }
.field div { display: inline-block; margin-right: 5px; }
.field div:first-of-type { margin-left: 6px; }
.badge { white-space: nowrap; }
.bad { color: #ffbc93; }
.good { color: #77e2cd; }
p, label { display: block; margin: 8px 0; }
.actions { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0; }
.editor-field { display: grid; grid-template-columns: minmax(60px, 1fr) minmax(78px, auto) auto; gap: 4px; margin-top: 6px; }
button, input, select { padding: 7px; min-width: 0; }
label select, label input { width: 100%; margin-top: 4px; }
</style>
