export interface AnalyticsEvent {
  id: string;
  provider: 'amplitude';
  name: string;
  timestamp: number;
  tabId: number;
  url: string;
  properties: Record<string, unknown>;
  status: 'captured';
  source: 'network';
}
