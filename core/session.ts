import { advanceFlow } from './flow';
import { validateBatch } from './tracking';
import type { AnalyticsEvent, Session } from '../types/analytics';

export function forOrigin(session: Session | undefined, origin: string): Session {
  if (session?.origin === origin) return session;
  return { origin, recording: false, events: [] };
}

export function append(session: Session, origin: string, batch: AnalyticsEvent[]): Session {
  if (!session.recording || session.origin !== origin || batch.length === 0) return session;
  const updated = { ...session, events: [...session.events, ...batch].slice(-300) };
  if (session.validation) updated.validation = validateBatch(session.validation, batch);
  if (session.flow) updated.flow = advanceFlow(session.flow, batch);
  return updated;
}

// Serialize reads and writes within a tab, including pause, clear and tab removal.
export function createQueue() {
  const pending = new Map<number, Promise<void>>();
  return function enqueue(tabId: number, fn: () => Promise<void>) {
    const previous = pending.get(tabId) ?? Promise.resolve();
    const next = previous.then(fn);
    const settled = next.catch(() => {});
    pending.set(tabId, settled);
    void settled.then(() => {
      if (pending.get(tabId) === settled) pending.delete(tabId);
    });
    return next;
  };
}
