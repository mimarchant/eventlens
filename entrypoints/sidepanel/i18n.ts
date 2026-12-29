import { ref, watchEffect } from 'vue';
import { es } from './es';

export const language = ref(chrome.i18n.getUILanguage().startsWith('es') ? 'es' : 'en');
export const theme = ref('dark');
export const preferenceIssue = ref(false);
const prefs = { language, theme };
watchEffect(() => {
  document.documentElement.lang = language.value;
  document.documentElement.dataset.theme = theme.value;
});

export function t(text: string): string {
  if (language.value !== 'es' || !text) return text;
  if (Object.hasOwn(es, text)) return es[text]!;
  const rule = /^(Rule|Step) (\d+)(?:, field (\d+))? (.+)$/.exec(text);
  if (rule) return (rule[1] === 'Step' ? 'Paso ' : 'Regla ') + rule[2] +
    (rule[3] ? ', campo ' + rule[3] : '') + ' ' + t(rule[4]!);
  return text.replace(/^Check the provider and event name in step (\d+)\.$/, 'Revisa el proveedor y el evento del paso $1.');
}

function restore(values: Record<string, unknown>) {
  if (values.language === 'en' || values.language === 'es') language.value = values.language;
  if (values.theme === 'light' || values.theme === 'dark') theme.value = values.theme;
}

export async function loadPreferences() {
  try { restore(await chrome.storage.local.get(['language', 'theme'])); }
  catch { preferenceIssue.value = true; }
}

export function syncPreferences(changes: Record<string, chrome.storage.StorageChange>) {
  restore({ language: changes.language?.newValue, theme: changes.theme?.newValue });
}

export async function setPreference(key: keyof typeof prefs, value: string) {
  prefs[key].value = value;
  try {
    await chrome.storage.local.set({ [key]: value });
    preferenceIssue.value = false;
  } catch { preferenceIssue.value = true; }
}
