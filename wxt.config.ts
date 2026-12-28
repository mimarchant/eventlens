import { defineConfig } from 'wxt';
import { hosts } from './core/endpoints';

export default defineConfig({
  modules: ['@wxt-dev/module-vue'],
  manifest: {
    name: 'EventLens',
    description: 'Inspect Amplitude requests locally, one tab at a time.',
    minimum_chrome_version: '116',
    permissions: ['storage', 'sidePanel', 'activeTab', 'webRequest'],
    host_permissions: hosts.map(host => 'https://' + host + '/*'),
    action: { default_title: 'Open EventLens for this site' },
  },
});
