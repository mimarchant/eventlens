import { defineConfig } from 'wxt';
import { hosts } from './core/endpoints';

const icons = Object.fromEntries([16, 24, 32, 48, 128].map(size => [size, 'icon/' + size + '.png']));

export default defineConfig({
  modules: ['@wxt-dev/module-vue'],
  manifest: ({ command }) => ({
    default_locale: 'en',
    ...(command === 'build' && {
      content_security_policy: {
        extension_pages: "script-src 'self'; object-src 'none'; base-uri 'none'; connect-src 'none'; frame-src 'none'",
      },
    }),
    name: '__MSG_extensionName__',
    description: '__MSG_description__',
    minimum_chrome_version: '116',
    permissions: ['storage', 'sidePanel', 'activeTab', 'webRequest', 'scripting'],
    host_permissions: hosts.map(host => 'https://' + host + '/*'),
    icons,
    action: { default_icon: icons, default_title: '__MSG_action__' },
  }),
});
