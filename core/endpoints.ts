import type { NetworkProvider } from '../types/analytics';

const amplitude = ['api.amplitude.com', 'api2.amplitude.com', 'api.eu.amplitude.com'];
const google = ['www.google-analytics.com', 'region1.google-analytics.com', 'analytics.google.com'];
export const hosts = [...amplitude, ...google];
export const demoOrigin = 'http://127.0.0.1:4173';
const paths = ['/2/httpapi', '/batch', '/httpapi', '/'];
const googlePaths = ['/g/collect', '/mp/collect'];

export const filters = [
  ...amplitude.map(host => 'https://' + host + '/*'),
  ...google.flatMap(host => googlePaths.map(path => 'https://' + host + path + '*')),
  'http://127.0.0.1/__eventlens/*',
];

export function destination(url: string, initiator: string): NetworkProvider | undefined {
  try {
    const target = new URL(url);
    if (target.username || target.password) return;
    if (target.origin === demoOrigin && initiator === demoOrigin) {
      if (target.pathname === '/__eventlens/collect') return 'amplitude';
      if (target.pathname === '/__eventlens/g/collect') return 'ga4';
    }
    if (target.protocol !== 'https:' || target.port) return;
    const path = target.pathname.replace(/\/$/, '') || '/';
    if (amplitude.includes(target.hostname) && paths.includes(path)) return 'amplitude';
    if (google.includes(target.hostname) && googlePaths.includes(path)) return 'ga4';
  } catch {
    return;
  }
}
