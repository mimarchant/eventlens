import { describe, expect, it } from 'vitest';
import { badgeText, sections, shortcut, sourceId } from './workspace';
import { es } from '../entrypoints/sidepanel/es';

describe('workspace controls', () => {
  it('reads only non-negative safe tab IDs', () => {
    expect(sourceId('?source=123')).toBe(123);
    for (const value of ['', '?source=', '?source=-1', '?source=1.2', '?source=hello', '?source=9007199254740992']) {
      expect(sourceId(value)).toBeUndefined();
    }
  });
  it('clears paused empty badges and preserves counts after pause', () => {
    expect(badgeText(0, false)).toBe('');
    expect(badgeText(0, true)).toBe('0');
    expect(badgeText(300, false)).toBe('300');
  });
  it('maps numbers to translated sections and exposes search, recording and help', () => {
    sections.forEach((section, i) => {
      expect(shortcut(String(i + 1), false, false)).toBe(section);
      expect(es[section]).toBeTruthy();
    });
    expect(shortcut('R', false, false)).toBe('record');
    expect(shortcut('/', false, false)).toBe('search');
    expect(shortcut('?', false, false)).toBe('help');
  });
  it('leaves form input and browser shortcuts alone', () => {
    for (const key of ['1', 'r', '/', '?']) {
      expect(shortcut(key, true, false)).toBeUndefined();
      expect(shortcut(key, false, true)).toBeUndefined();
    }
    expect(shortcut('0', false, false)).toBeUndefined();
  });
});
