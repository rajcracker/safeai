import snapshot from '../../data/usage.json' with { type: 'json' };
import { cleanUsage, usageResponse } from '../../usage.js';

const { bounds, rows } = snapshot;
const dataset = cleanUsage(rows);
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

export const config = { path: '/api/usage' };

export default function handler(request) {
  if (request.method !== 'GET') {
    return Response.json({ error: 'Only GET is supported.' }, {
      status: 405, headers: { ...headers, Allow: 'GET' },
    });
  }
  const { status, body } = usageResponse(dataset, bounds, new URL(request.url).searchParams);
  return Response.json(body, { status, headers });
}
