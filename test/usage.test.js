import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { cleanUsage, dashboard } from '../usage.js';
import { createApp } from '../server.js';

const usage = (date, requests, failures, service = 'checkout') => ({ date, service, requests, failures });
const bounds = { from: '2026-11-01', to: '2026-11-14' };

test('normalizes valid rows, removes repeats and conflicts, and preserves zero traffic', () => {
  const input = [
    usage('2026-11-01', ' 120 ', '2', ' CHECKOUT '),
    usage('2026-11-01', 120, 2),
    usage('2026-11-02', 100, 1),
    usage('2026-11-02', 100, 2),
    usage('2026-11-02', 100, 1),
    usage('2026-11-31', 100, 2),
    usage('2026-11-03', 100, ''),
    usage('2026-11-04', 1, 2),
    usage('2026-11-05', 0, 0),
  ];
  assert.deepEqual(cleanUsage(input), {
    rows: [usage('2026-11-01', 120, 2), usage('2026-11-05', 0, 0)],
    quality: { invalid: 3, duplicates: 1, conflicts: 1 },
  });
});

test('weights rates, keeps reporting gaps visible and qualifies worsening services', () => {
  const days = Array.from({ length: 14 }, (_, i) => '2026-11-' + String(i + 1).padStart(2, '0'));
  const rows = days.flatMap((date, i) => [
    usage(date, 1000, i < 7 ? 10 : 25),
    ...(i === 9 ? [] : [usage(date, 100, 0, 'billing')]),
  ]);
  const dataset = cleanUsage(rows);
  const result = dashboard(dataset, bounds, { ...bounds, service: '', q: 'Commerce' });
  assert.equal(result.services.length, 2);
  assert.equal(result.summary.requests, 14000);
  assert.ok(Math.abs(result.summary.rate - 1.75) < 1e-10);
  assert.equal(result.alerts[0].id, 'checkout');
  assert.ok(Math.abs(result.alerts[0].comparison.change - 1.5) < 1e-10);
  const billing = dashboard(dataset, bounds, { ...bounds, service: 'billing', q: '' });
  assert.deepEqual(billing.coverage, { observed: 13, expected: 14 });
  assert.equal(billing.series[9].observed, 0);
  assert.equal(billing.series[9].rate, null);
  assert.equal(billing.summary.compared, 0);
  const combined = dashboard(dataset, bounds, { ...bounds, service: '', q: '' });
  assert.equal(combined.summary.rate, 245 / 15300 * 100);
  const short = dashboard(dataset, bounds, { ...bounds, from: '2026-11-02', service: 'checkout', q: '' });
  assert.equal(short.summary.compared, 0);
});

test('serves the page and filtered data, and rejects impossible dates', async (t) => {
  const server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const page = await fetch(base);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Service overview/);
  const response = await fetch(base + '/api/usage?service=checkout&from=2026-12-05&to=2026-12-06');
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(result.services.map(({ id }) => id), ['checkout']);
  assert.equal(result.series.length, 2);
  assert.equal(result.summary.compared, 0);
  assert.equal((await fetch(base + '/api/usage?from=2026-11-31')).status, 400);
});
