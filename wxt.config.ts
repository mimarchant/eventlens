import { defineConfig } from 'wxt';
import { hosts } from './core/endpoints';

const icons = Object.fromEntries([16, 24, 32, 48, 128].map(size => [size, 'icon/' + size + '.png']));

export default defineConfig({
  modules: ['@wxt-dev/module-vue'],
  manifest: {
    name: 'EventLens',
    description: 'Inspect Amplitude, GA4 and dataLayer events locally, one tab at a time.',
    minimum_chrome_version: '116',
    permissions: ['storage', 'sidePanel', 'activeTab', 'webRequest', 'scripting'],
    host_permissions: hosts.map(host => 'https://' + host + '/*'),
    icons,
    action: { default_icon: icons, default_title: 'Open EventLens for this site' },
  },
});
