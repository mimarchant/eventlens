import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const origin = 'http://127.0.0.1:4173';
export function serve() {
  const html = readFileSync(new URL('./index.html', import.meta.url));
  return createServer((req, res) => {
    if (req.headers.host !== '127.0.0.1:4173') return res.writeHead(400).end();
    const ga4 = req.url?.split('?')[0] === '/__eventlens/g/collect';
    if ((req.method === 'POST' && req.url === '/__eventlens/collect') ||
        (ga4 && ['GET', 'POST'].includes(req.method))) {
      req.resume();
      return res.writeHead(204).end();
    }
    if (req.method === 'GET' && req.url === '/') {
      return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'" }).end(html);
    }
    res.writeHead(404).end();
  }).listen(4173, '127.0.0.1');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  serve().once('listening', () => console.log('EventLens demo on ' + origin));
}
