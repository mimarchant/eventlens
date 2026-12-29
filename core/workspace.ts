export const sections = ['Live', 'Inspector', 'Validator', 'Flows', 'Compare'] as const;
export type Section = typeof sections[number];

export function sourceId(search: string) {
  const value = new URLSearchParams(search).get('source');
  return value && /^[0-9]+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : undefined;
}

export function badgeText(count: number, recording: boolean) {
  return count || recording ? String(count) : '';
}

export function shortcut(key: string, editing: boolean, modified: boolean) {
  if (editing || modified) return;
  if (/^[1-5]$/.test(key)) return sections[Number(key) - 1];
  if (key === '/') return 'search';
  if (key.toLowerCase() === 'r') return 'record';
  if (key === '?') return 'help';
}
