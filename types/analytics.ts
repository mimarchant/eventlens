export interface ParsedEvent {
  name: string;
  properties: Record<string, string | number | boolean>;
}

export interface AnalyticsEvent extends ParsedEvent {
  id: string;
  provider: 'amplitude';
  timestamp: number;
  status: 'captured';
  source: 'network' | 'demo';
  transport: 'Beacon' | 'Fetch / XHR';
  format: 'Legacy form' | 'JSON';
}

export interface Session {
  origin: string;
  recording: boolean;
  events: AnalyticsEvent[];
}

export const sessionKey = (tabId: number) => 'capture:' + tabId;
