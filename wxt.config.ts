import { defineConfig } from 'wxt';
import vue from '@wxt-dev/module-vue';

export default defineConfig({
  modules: [vue()],
  manifest: {
    name: 'EventLens',
    description: 'Inspect Amplitude analytics events locally in a Chrome side panel.',
    version: '0.1.0',
    permissions: ['storage', 'sidePanel', 'tabs'],
    action: { default_title: 'Open EventLens' },
  },
});
