import { clean, record } from './adapters/shared';
import type { AnalyticsEvent } from '../types/analytics';
import type { Flow, FlowRun, FlowStep } from '../types/flow';

export const maxSteps = 30;
export const timelineLimit = 100;

function validName(value: unknown): value is string {
  return typeof value === 'string' && !!value && value !== '[redacted]' && value === clean(value);
}

// Copy only the definition. Never persist captures alongside a reusable template.
export function parseFlow(input: unknown): Flow {
  if (!record(input) || !validName(input.name) || input.name.length > 60) {
    throw Error('Enter a flow name of up to 60 characters without sensitive data.');
  }
  if (!Array.isArray(input.steps) || input.steps.length < 2 || input.steps.length > maxSteps) {
    throw Error('Use 2–30 steps per flow.');
  }
  const seen = new Set<string>();
  const steps = input.steps.map((step, i): FlowStep => {
    if (!record(step) || !validName(step.name) ||
        (step.provider !== 'amplitude' && step.provider !== 'ga4' && step.provider !== 'gtm')) {
      throw Error('Check the provider and event name in step ' + (i + 1) + '.');
    }
    const key = step.provider + '/' + step.name;
    if (seen.has(key)) throw Error('Step ' + (i + 1) + ' repeats a provider and event name.');
    seen.add(key);
    return { name: step.name, provider: step.provider };
  });
  return { name: input.name, steps };
}

export function beginFlow(definition: Flow): FlowRun {
  return {
    definition, started: false, sampledLayer: false, matched: 0, timeline: [],
    counts: definition.steps.map(() => ({ hits: 0, first: null })),
  };
}

// The per-tab queue preserves capture order, including the order inside a batch.
export function advanceFlow(previous: FlowRun, events: AnalyticsEvent[]): FlowRun {
  const run = { ...previous, counts: previous.counts.map(count => ({ ...count })), timeline: [...previous.timeline] };
  for (const event of events) {
    const index = run.definition.steps.findIndex(step => step.provider === event.provider && step.name === event.name);
    const count = run.counts[index];
    if (!count) continue;
    const gapMs = run.lastTime === undefined || run.lastTime > event.timestamp ? null : event.timestamp - run.lastTime;
    run.lastTime = event.timestamp;
    run.matched++;
    run.timeline.push({ position: run.matched, step: index + 1, gapMs, repeat: count.hits > 0 });
    count.first ??= run.matched;
    count.hits++;
  }
  run.timeline = run.timeline.slice(-timelineLimit);
  return run;
}

export function flowReport(run: FlowRun, recording: boolean) {
  const steps = run.definition.steps.map(({ name, provider }, i) => {
    const { first, hits } = run.counts[i]!;
    // A gap is provisional. Only a subsequent first hit can establish a late arrival.
    const late = first !== null && run.counts.slice(i + 1).some(other => other.first !== null && other.first < first);
    const status = first !== null ? (late ? 'Out of order' : 'Seen')
      : !run.started ? 'Ready'
      : provider === 'gtm' && !run.sampledLayer ? 'Not sampled'
      : recording ? 'Pending' : 'Not seen';
    return { step: i + 1, provider, name, status, first, hits, repeats: Math.max(0, hits - 1) };
  });
  return {
    version: 1, name: run.definition.name, recording, started: run.started, sampledLayer: run.sampledLayer,
    matched: run.matched, seen: steps.filter(s => s.hits).length,
    missing: steps.filter(s => s.status === 'Not seen').length,
    unsampled: steps.filter(s => s.status === 'Not sampled').length,
    outOfOrder: steps.filter(s => s.status === 'Out of order').length,
    repeats: steps.reduce((sum, s) => sum + s.repeats, 0),
    steps, omitted: run.matched - run.timeline.length,
    timeline: run.timeline.map(({ position, step, gapMs, repeat }) => ({ position, step, gapMs, repeat })),
  };
}
