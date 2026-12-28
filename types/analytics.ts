import type { FlowRun } from './flow';
import type { ObservedType, Validation } from './tracking';

export interface ParsedEvent {
  name: string;
  fieldTypes?: Record<string, ObservedType>;
  properties: Record<string, string | number | boolean>;
}

export type NetworkProvider = 'amplitude' | 'ga4';
export type Provider = NetworkProvider | 'gtm';
export const labels = { amplitude: 'Amplitude', ga4: 'GA4', gtm: 'GTM' } as const;

export interface AnalyticsEvent extends ParsedEvent {
  id: string;
  provider: Provider;
  timestamp: number;
  status: 'captured';
  source: 'network' | 'demo' | 'dataLayer';
  transport: 'Beacon' | 'Fetch / XHR' | 'Pixel' | 'dataLayer';
  format: 'Legacy form' | 'JSON' | 'Collect' | 'Measurement Protocol' | 'Object' | 'gtag';
}

export interface LayerCursor {
  documentTime: number;
  index: number;
  lastId?: number;
}

export interface Session {
  origin: string;
  recording: boolean;
  events: AnalyticsEvent[];
  includeLayer?: boolean;
  sampledLayer?: boolean;
  cursor?: LayerCursor;
  validation?: Validation;
  flow?: FlowRun;
}

export const sessionKey = (tabId: number) => 'capture:' + tabId;
