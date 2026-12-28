export const hosts = ['api.amplitude.com', 'api2.amplitude.com', 'api.eu.amplitude.com'];
export const demoOrigin = 'http://127.0.0.1:4173';
const paths = ['/2/httpapi', '/batch', '/httpapi', '/'];
export const filters = [
  ...hosts.flatMap(host => paths.map(path => 'https://' + host + path + '*')),
  'http://127.0.0.1/__eventlens/*',
];

export function accepts(url: string, initiator: string) {
  try {
    const target = new URL(url);
    if (target.username || target.password) return false;
    if (target.origin === demoOrigin) {
      return initiator === demoOrigin && target.pathname === '/__eventlens/collect';
    }
    return target.protocol === 'https:' && !target.port && hosts.includes(target.hostname)
      && paths.includes(target.pathname.replace(/\/$/, '') || '/');
  } catch {
    return false;
  }
}
