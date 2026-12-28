import { checkLabel, makeSnapshot, type Snapshot } from '../../core/comparison';
import type { Session } from '../../types/analytics';

export const storageKey = 'sessionComparisonsV1';
export const maxSessions = 12;
interface Archive {
  seed: number[];
  snapshots: Snapshot[];
}

async function read(): Promise<Archive | undefined> {
  const data = await chrome.storage.local.get(storageKey);
  return data[storageKey];
}

export async function listSnapshots() {
  return (await read())?.snapshots ?? [];
}

// Serialize read-modify-write across panels in different windows.
export function saveSnapshot(session: Session, label: string) {
  return navigator.locks.request(storageKey, async () => {
    checkLabel(label);
    const archive = (await read()) ?? {
      seed: Array.from(crypto.getRandomValues(new Uint8Array(32))),
      snapshots: [],
    };
    if (archive.snapshots.some(s => s.label === label)) throw Error('Choose a different name. This one is already saved.');
    if (archive.snapshots.length >= maxSessions) throw Error('Delete a saved session to make room.');
    const snapshot = await makeSnapshot(session, label, archive.seed);
    const updated = { seed: archive.seed, snapshots: [snapshot, ...archive.snapshots] };
    if (new Blob([JSON.stringify(updated)]).size > 4 * 1024 * 1024) {
      throw Error('Saved sessions exceed 4 MiB. Delete an older session and try again.');
    }
    await chrome.storage.local.set({ [storageKey]: updated });
    return updated.snapshots;
  });
}

export function removeSnapshot(label: string) {
  return navigator.locks.request(storageKey, async () => {
    const archive = await read();
    if (!archive) return [];
    archive.snapshots = archive.snapshots.filter(s => s.label !== label);
    if (archive.snapshots.length) await chrome.storage.local.set({ [storageKey]: archive });
    else await chrome.storage.local.remove(storageKey);
    return archive.snapshots;
  });
}
