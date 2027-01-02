/**
 * Redis is optional, so a Redis that is connected but not answering must cost a
 * request no more than the cache deadline, and must not change its response.
 *
 * Each route runs through `fastify.inject()` with only the database and the
 * Redis client mocked, and is compared with the same request without Redis.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

const query = vi.fn();
vi.mock('../lib/database.js', () => ({ db: { query: (...a: unknown[]) => query(...a) } }));
import { redirectRoutes } from './redirect.js';
import { sdkRoutes } from './sdk.js';
import { qrRoutes } from './qr.js';
import { linkRoutes } from './links.js';
import { healthRoutes } from './health.js';

const ID = '00000000-0000-0000-0000-0000000000aa';
const LIMIT_MS = 1000;

const LINK = {
  id: ID,
  short_code: 'abc123',
  organization_id: null,
  template_id: null,
  original_url: 'https://example.com/landing',
  web_fallback_url: null,
  deep_link_path: null,
  is_active: true,
  warn_at: null,
  owner_suspended_at: null,
  expires_at: null,
  targeting_rules: null,
  template_settings: null,
  org_settings: null,
  utm_parameters: null,
  append_click_id: false,
};

const never = () => new Promise<never>(() => {});

let app: FastifyInstance;
let warnings: string[];

async function build(redis?: unknown) {
  warnings = [];
  app = Fastify({
    logger: { level: 'warn', stream: { write: (line: string) => void warnings.push(JSON.parse(line).msg) } },
  });
  if (redis) app.decorate('redis', redis as never);
  await app.register(redirectRoutes);
  await app.register(sdkRoutes);
  await app.register(qrRoutes);
  await app.register(linkRoutes);
  await app.register(healthRoutes);
  await app.ready();
}

async function close() {
  await new Promise((r) => setImmediate(r));
  await app.close();
}

async function timed(url: string, method: 'GET' | 'PUT' | 'DELETE' = 'GET', payload?: object) {
  const startedAt = performance.now();
  const res = await app.inject({ method, url, payload });
  return { res, elapsed: performance.now() - startedAt };
}

/** What a client sees, without the resolve response's timestamp. */
function visible(res: Awaited<ReturnType<typeof timed>>['res']) {
  return {
    status: res.statusCode,
    location: res.headers.location,
    type: res.headers['content-type'],
    body: res.rawPayload.toString('latin1').replace(/"clickedAt":"[^"]*"/, ''),
  };
}

async function withoutRedis(url: string) {
  await build();
  const { res } = await timed(url);
  await close();
  return visible(res);
}

const linkLookups = () => query.mock.calls.filter(([sql]) => /SELECT[\s\S]*FROM links/i.test(String(sql))).length;

beforeEach(() => {
  query.mockReset();
  query.mockImplementation(async (sql: string) => {
    if (/information_schema\.columns/i.test(sql)) return { rows: [{ x: 1 }], rowCount: 1 };
    if (/INSERT INTO click_events/i.test(sql)) return { rows: [{ id: 'click-1' }], rowCount: 1 };
    if (/webhooks/i.test(sql)) return { rows: [], rowCount: 0 };
    if (/FROM links|UPDATE links/i.test(sql)) return { rows: [LINK], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
});

afterEach(close);

// `lookups`: link queries for two requests with a working cache. The QR routes
// check the link on every request and cache only the image.
describe.each([
  { name: 'redirect', url: '/abc123', status: 302, ttl: 300, lookups: 1 },
  { name: 'SDK resolve', url: '/api/sdk/v1/resolve/abc123', status: 200, ttl: 300, lookups: 1 },
  { name: 'QR code as PNG', url: `/api/links/${ID}/qr?format=png`, status: 200, ttl: 86400, lookups: 2 },
  { name: 'QR code as SVG', url: `/api/links/${ID}/qr?format=svg`, status: 200, ttl: 86400, lookups: 2 },
])('$name', ({ url, status, ttl, lookups }) => {
  it('answers from the database when the cache read never settles, and writes nothing back', async () => {
    const expected = await withoutRedis(url);
    expect(expected.status).toBe(status);
    const setex = vi.fn(never);
    await build({ get: never, setex });

    const { res, elapsed } = await timed(url);

    expect(visible(res)).toEqual(expected);
    expect(elapsed).toBeLessThan(LIMIT_MS);
    expect(setex).not.toHaveBeenCalled();
    expect(warnings).toEqual([expect.stringMatching(/timed out after \d+ ms/)]);
  });

  it('does not wait for a cache write that never settles', async () => {
    const expected = await withoutRedis(url);
    const setex = vi.fn(never);
    await build({ get: async () => null, setex });

    const { res, elapsed } = await timed(url);

    expect(visible(res)).toEqual(expected);
    expect(elapsed).toBeLessThan(LIMIT_MS);
    expect(setex).toHaveBeenCalledTimes(1);
    expect(setex).toHaveBeenCalledWith(expect.any(String), ttl, expect.any(String));
  });

  it('warns when the cache write is refused', async () => {
    await build({ get: async () => null, setex: async () => { throw new Error('READONLY'); } });

    const { res } = await timed(url);
    await new Promise((r) => setImmediate(r));

    expect(res.statusCode).toBe(status);
    expect(warnings).toEqual([expect.stringMatching(/cache/i)]);
  });

  it('serves the second request from a working cache', async () => {
    const store = new Map<string, string>();
    const setex = vi.fn(async (key: string, _ttl: number, value: string) => void store.set(key, value));
    await build({ get: async (key: string) => store.get(key) ?? null, setex });

    const first = await timed(url);
    const second = await timed(url);

    expect(visible(second.res)).toEqual(visible(first.res));
    expect(linkLookups()).toBe(lookups);
    expect(setex).toHaveBeenCalledTimes(1);
    expect(setex).toHaveBeenCalledWith(expect.any(String), ttl, expect.any(String));
  });

  it('answers from the database when the client has no get or setex', async () => {
    const expected = await withoutRedis(url);
    await build({ links: {} });

    const { res } = await timed(url);

    expect(visible(res)).toEqual(expected);
  });
});

describe('link changes when the cache delete never settles', () => {
  it('updates the link', async () => {
    const del = vi.fn(never);
    await build({ del });
    const { res, elapsed } = await timed(`/api/links/${ID}`, 'PUT', { title: 'New title' });
    expect(res.statusCode).toBe(200);
    expect(elapsed).toBeLessThan(LIMIT_MS);
    expect(del).toHaveBeenCalledWith('link:abc123');
  });

  it('deletes the link', async () => {
    const del = vi.fn(never);
    await build({ del });
    const { res, elapsed } = await timed(`/api/links/${ID}`, 'DELETE');
    expect(res.json()).toEqual({ success: true });
    expect(elapsed).toBeLessThan(LIMIT_MS);
    expect(del).toHaveBeenCalledWith('link:abc123');
  });
});

describe('GET /health/ready when the ping never settles', () => {
  it('reports Redis as failing without waiting for it', async () => {
    await build({ ping: never });
    const { res, elapsed } = await timed('/health/ready');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', checks: { database: 'ok', redis: 'error' } });
    expect(elapsed).toBeLessThan(LIMIT_MS);
  });
});
