import type { Provider } from './analytics';

export interface FlowStep {
  provider: Provider;
  name: string;
}

export interface Flow {
  name: string;
  steps: FlowStep[];
}

export interface FlowObservation {
  position: number;
  step: number;
  gapMs: number | null;
  repeat: boolean;
}

export interface FlowRun {
  definition: Flow;
  started: boolean;
  sampledLayer: boolean;
  matched: number;
  lastTime?: number;
  counts: { hits: number; first: number | null }[];
  timeline: FlowObservation[];
}
