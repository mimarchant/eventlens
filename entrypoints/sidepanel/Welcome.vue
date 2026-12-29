<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { t } from './i18n';

defineEmits<{ finish: [] }>();
const dialog = ref<HTMLDialogElement>();
const step = ref(0);
const steps = [
  {
    title: 'Welcome to EventLens',
    text: 'Click the toolbar icon on each site you want to test. Start recording to inspect Amplitude and GA4 requests from this tab. Use test data on sites you have permission to inspect.',
  },
  {
    title: 'Follow one action',
    text: 'For GTM, enable Include GTM dataLayer before recording and keep this view open. Try one click, then select an event to inspect its properties. A request does not confirm delivery.',
  },
  {
    title: 'Stay in control',
    text: 'Use Pause to stop network capture. Closing the panel leaves it running. Clear removes this history. Saved flows and session summaries stay in this profile. Review exports for sensitive data before sharing.',
  },
];
onMounted(() => dialog.value?.showModal());
</script>

<template>
  <dialog ref="dialog" aria-labelledby="welcome-title" aria-describedby="welcome-body"
    @cancel.prevent="$emit('finish')">
    <div class="row">
      <img src="/icon/mark.svg" width="44" height="44" alt="" />
      <button @click="$emit('finish')">{{ t('Skip tour') }}</button>
    </div>
    <div aria-live="polite" aria-atomic="true">
      <strong>{{ t('Quick tour') }} · {{ step + 1 }} / {{ steps.length }}</strong>
      <h2 id="welcome-title">{{ t(steps[step]!.title) }}</h2>
      <p id="welcome-body">{{ t(steps[step]!.text) }}</p>
    </div>
    <div class="row">
      <button v-if="step" @click="step--">{{ t('Back') }}</button>
      <button autofocus class="primary" @click="step === steps.length - 1 ? $emit('finish') : step++">
        {{ t(step === steps.length - 1 ? 'Get started' : 'Next') }}
      </button>
    </div>
  </dialog>
</template>

<style scoped>
dialog { width: min(390px, 93vw); padding: 20px; border: 1px solid var(--line); border-radius: 18px; color: var(--text); background: var(--card); }
dialog::backdrop { background: #080922b8; }
strong { display: block; margin-top: 22px; font-size: 12px; color: var(--accent); }
h2 { margin: 5px 0 10px; font-size: 22px; line-height: 1.2; }
p { margin-bottom: 22px; color: var(--muted); line-height: 1.6; }
</style>
