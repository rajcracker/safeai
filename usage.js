export const services = [
  { id: 'api-gateway', name: 'API Gateway', area: 'Platform' },
  { id: 'auth', name: 'Authentication', area: 'Identity' },
  { id: 'billing', name: 'Billing', area: 'Payments' },
  { id: 'catalog', name: 'Catalog', area: 'Commerce' },
  { id: 'checkout', name: 'Checkout', area: 'Commerce' },
  { id: 'notifications', name: 'Notifications', area: 'Messaging' },
  { id: 'search', name: 'Search', area: 'Discovery' },
  { id: 'storage', name: 'Storage', area: 'Platform' },
];
const serviceIds = new Set(services.map(({ id }) => id));
const dayMs = 86400000;

export function dateValue(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const value = Date.parse(date + 'T00:00:00Z');
  return Number.isFinite(value) && dateKey(value) === date ? value : NaN;
}

const dateKey = (value) => new Date(value).toISOString().slice(0, 10);
const count = (value) => {
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) value = Number(value);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
};

export function cleanUsage(raw) {
  const byKey = new Map();
  const conflicts = new Set();
  const quality = { invalid: 0, duplicates: 0, conflicts: 0 };
  for (const source of raw) {
    const service = source?.service?.trim?.().toLowerCase();
    const date = source?.date?.trim?.();
    const requests = count(source?.requests);
    const failures = count(source?.failures);
    if (!serviceIds.has(service) || !Number.isFinite(dateValue(date)) ||
        requests === null || failures === null || failures > requests) {
      quality.invalid++;
      continue;
    }
    const key = service + '/' + date;
    if (conflicts.has(key)) continue;
    const previous = byKey.get(key);
    if (!previous) {
      byKey.set(key, { date, service, requests, failures });
    } else if (previous.requests === requests && previous.failures === failures) {
      quality.duplicates++;
    } else {
      byKey.delete(key);
      conflicts.add(key);
      quality.conflicts++;
    }
  }
  const rows = [...byKey.values()].sort((a, b) => a.date.localeCompare(b.date));
  return { rows, quality };
}

function totals(rows) {
  let requests = 0;
  let failures = 0;
  for (const row of rows) {
    requests += row.requests;
    failures += row.failures;
  }
  return { requests, failures, rate: requests ? failures / requests * 100 : null };
}

function compare(rows, through) {
  const recentStart = dateKey(through - 6 * dayMs);
  const previousStart = dateKey(through - 13 * dayMs);
  const recent = rows.filter(({ date }) => date >= recentStart);
  const previous = rows.filter(({ date }) => date >= previousStart && date < recentStart);
  const current = totals(recent);
  const baseline = totals(previous);
  if (recent.length < 5 || previous.length < 5 || current.requests < 1000 || baseline.requests < 1000) return null;
  return { recentRate: current.rate, previousRate: baseline.rate, change: current.rate - baseline.rate };
}

export function dashboard(dataset, bounds, { from, to, service, q }) {
  const start = dateValue(from);
  const end = dateValue(to);
  const days = 1 + (end - start) / dayMs;
  const selected = services.filter((item) => (!service || item.id === service) &&
    (!q || (item.name + ' ' + item.area + ' ' + item.id).toLowerCase().includes(q.toLowerCase())));
  const overview = selected.map((item) => {
    const rows = dataset.rows.filter((row) => row.service === item.id && row.date >= from && row.date <= to);
    const comparison = days >= 14 ? compare(rows, end) : null;
    return { ...item, ...totals(rows), observedDays: rows.length, comparison, flagged: comparison?.change >= 0.75 };
  }).sort((a, b) => Number(b.flagged) - Number(a.flagged) || (b.rate ?? -1) - (a.rate ?? -1) || a.name.localeCompare(b.name));
  const alerts = overview.filter((item) => item.flagged).sort((a, b) => b.comparison.change - a.comparison.change);
  const rows = dataset.rows.filter((row) => row.date >= from && row.date <= to && selected.some(({ id }) => id === row.service));
  const series = Array.from({ length: days }, (_, index) => {
    const date = dateKey(start + index * dayMs);
    const daily = rows.filter((row) => row.date === date);
    return { date, ...totals(daily), observed: daily.length, expected: selected.length };
  });
  return {
    bounds, filters: { from, to, service, q }, catalog: services, days,
    summary: { ...totals(rows), review: alerts.length, compared: overview.filter((item) => item.comparison).length },
    coverage: { observed: rows.length, expected: selected.length * days },
    quality: dataset.quality, services: overview, alerts, series,
  };
}

export function usageResponse(dataset, bounds, params) {
  const from = params.get('from') ?? bounds.from;
  const to = params.get('to') ?? bounds.to;
  const service = params.get('service') ?? '';
  const q = (params.get('q') ?? '').trim();
  if (!Number.isFinite(dateValue(from)) || !Number.isFinite(dateValue(to)) ||
      from < bounds.from || to > bounds.to || from > to) {
    return { status: 400, body: { error: 'Choose an ordered date range within the available data.' } };
  }
  if (service && !serviceIds.has(service)) {
    return { status: 400, body: { error: 'Unknown service.' } };
  }
  if (q.length > 80) {
    return { status: 400, body: { error: 'Search is limited to 80 characters.' } };
  }
  return { status: 200, body: dashboard(dataset, bounds, { from, to, service, q }) };
}
