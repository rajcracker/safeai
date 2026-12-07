import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { cleanUsage, dashboard, dateValue, services } from './usage.js';

const { bounds, rows } = JSON.parse(readFileSync(new URL('./data/usage.json', import.meta.url)));
const dataset = cleanUsage(rows);
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
].map(([path, [file, type]]) => [path, { type, body: readFileSync(new URL('./public/' + file, import.meta.url)) }]));

function reply(response, status, body, type = 'application/json; charset=utf-8') {
  response.writeHead(status, {
    'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'",
  });
  response.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

export function createApp() {
  return createServer((request, response) => {
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      return reply(response, 405, { error: 'Only GET is supported.' });
    }
    let url;
    try {
      url = new URL(request.url, 'http://localhost');
    } catch {
      return reply(response, 400, { error: 'Invalid request URL.' });
    }
    if (url.pathname === '/api/usage') {
      const { searchParams } = url;
      const from = searchParams.get('from') ?? bounds.from;
      const to = searchParams.get('to') ?? bounds.to;
      const service = searchParams.get('service') ?? '';
      const q = (searchParams.get('q') ?? '').trim();
      if (!Number.isFinite(dateValue(from)) || !Number.isFinite(dateValue(to)) ||
          from < bounds.from || to > bounds.to || from > to) {
        return reply(response, 400, { error: 'Choose an ordered date range within the available data.' });
      }
      if (service && !services.some(({ id }) => id === service)) {
        return reply(response, 400, { error: 'Unknown service.' });
      }
      if (q.length > 80) return reply(response, 400, { error: 'Search is limited to 80 characters.' });
      return reply(response, 200, dashboard(dataset, bounds, { from, to, service, q }));
    }
    const asset = assets.get(url.pathname);
    if (asset) return reply(response, 200, asset.body, asset.type);
    return reply(response, 404, { error: 'Page not found.' });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 3000);
  const app = createApp();
  app.listen(port, '127.0.0.1', () => {
    console.log('Morning Signal is running at http://127.0.0.1:' + app.address().port);
  });
}
