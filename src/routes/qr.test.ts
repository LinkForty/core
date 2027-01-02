/**
 * The QR route's `url` parameter: the code may encode the link on any host and
 * under any template path, but never a URL that is not this link.
 *
 * The image cache: Redis saves the rendering, and the answer is the same as
 * without it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { qrRoutes, urlPointsAtLink } from './qr.js';

const query = vi.fn();
vi.mock('../lib/database.js', () => ({
  db: { query: (...args: unknown[]) => query(...args) },
}));

describe('urlPointsAtLink', () => {
  it('accepts the link on any host, with or without a template path or query string', () => {
    expect(urlPointsAtLink('https://go.example/abc123', 'abc123')).toBe(true);
    expect(urlPointsAtLink('https://links.brand.com/spring/abc123', 'abc123')).toBe(true);
    expect(urlPointsAtLink('http://go.example/abc123?utm_source=qr', 'abc123')).toBe(true);
  });

  it('rejects other destinations, other schemes and unparseable input', () => {
    expect(urlPointsAtLink('https://evil.example/login', 'abc123')).toBe(false);
    expect(urlPointsAtLink('https://go.example/abc1234', 'abc123')).toBe(false);
    expect(urlPointsAtLink('https://go.example/abc123/extra', 'abc123')).toBe(false);
    expect(urlPointsAtLink('javascript:alert(1)//abc123', 'abc123')).toBe(false);
    expect(urlPointsAtLink('not a url', 'abc123')).toBe(false);
    expect(urlPointsAtLink('https://go.example/', null)).toBe(false);
  });
});

describe('GET /api/links/:id/qr?url=', () => {
  let app: FastifyInstance;
  const env = process.env.SHORTLINK_DOMAIN;

  beforeEach(async () => {
    process.env.SHORTLINK_DOMAIN = 'https://go.example';
    query.mockReset();
    query.mockResolvedValue({ rows: [{ short_code: 'abc123', original_url: null }], rowCount: 1 });
    app = Fastify();
    await app.register(qrRoutes);
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    if (env === undefined) delete process.env.SHORTLINK_DOMAIN;
    else process.env.SHORTLINK_DOMAIN = env;
  });

  it('encodes the given URL when it points at the link', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/links/1/qr?format=svg&url=' + encodeURIComponent('https://links.brand.com/spring/abc123'),
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/image\/svg\+xml/);
    expect(res.body).toContain('<svg');
  });

  it('refuses a URL that is not this link', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/links/1/qr?format=svg&url=' + encodeURIComponent('https://evil.example/login'),
    });
    expect(res.statusCode).toBe(400);
  });

  it('still falls back to SHORTLINK_DOMAIN without a url', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/links/1/qr?format=svg' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('<svg');
  });
});

describe('GET /api/links/:id/qr with a Redis cache', () => {
  const SVG = '/api/links/1/qr?format=svg';
  const env = process.env.SHORTLINK_DOMAIN;
  let plain: FastifyInstance;
  let cached: FastifyInstance;
  let store: Map<string, string>;
  const setex = vi.fn();
  let link: { short_code: string; original_url: null; is_active: boolean } | null;

  const get = (app: FastifyInstance, url: string, host = 'links.example') =>
    app.inject({ method: 'GET', url, headers: { host } });

  beforeEach(async () => {
    delete process.env.SHORTLINK_DOMAIN;
    link = { short_code: 'abc123', original_url: null, is_active: true };
    query.mockReset();
    query.mockImplementation(async (sql: string) => {
      const found = link && (link.is_active || !/is_active = true/.test(sql));
      return { rows: found ? [link] : [], rowCount: found ? 1 : 0 };
    });

    store = new Map();
    setex.mockReset();
    setex.mockImplementation(async (key: string, _ttl: number, value: string) => void store.set(key, value));
    plain = Fastify();
    cached = Fastify();
    cached.decorate('redis', { get: async (key: string) => store.get(key) ?? null, setex } as never);
    for (const app of [plain, cached]) {
      await app.register(qrRoutes);
      await app.ready();
    }
  });

  afterEach(async () => {
    await plain.close();
    await cached.close();
    if (env === undefined) delete process.env.SHORTLINK_DOMAIN;
    else process.env.SHORTLINK_DOMAIN = env;
  });

  it('encodes the host of each request when SHORTLINK_DOMAIN is unset', async () => {
    const other = await get(cached, SVG, 'other.example');
    const links = await get(cached, SVG, 'links.example');

    expect(other.statusCode).toBe(200);
    expect(links.statusCode).toBe(200);
    expect(links.body).not.toBe(other.body);
    expect(other.body).toBe((await get(plain, SVG, 'other.example')).body);
    expect(links.body).toBe((await get(plain, SVG, 'links.example')).body);
  });

  it('answers 404 for a cached image once the link is deleted', async () => {
    expect((await get(cached, SVG)).statusCode).toBe(200);
    expect(store.size).toBe(1);
    link = null;
    expect((await get(cached, SVG)).statusCode).toBe(404);
  });

  it('answers 404 for a cached image once the link is disabled', async () => {
    expect((await get(cached, SVG)).statusCode).toBe(200);
    expect(store.size).toBe(1);
    link!.is_active = false;
    expect((await get(cached, SVG)).statusCode).toBe(404);
  });

  it.each(['svg', 'png'])('serves an identical %s request from the cache', async (format) => {
    const url = `/api/links/1/qr?format=${format}`;
    const first = await get(cached, url);
    const second = await get(cached, url);

    expect(second.statusCode).toBe(200);
    expect(second.rawPayload).toEqual(first.rawPayload);
    expect(first.headers['content-disposition']).toBe(`inline; filename="qr-abc123.${format}"`);
    for (const header of ['content-type', 'cache-control', 'content-disposition']) {
      expect(second.headers[header]).toBe(first.headers[header]);
    }
    expect(setex).toHaveBeenCalledTimes(1);
    expect(setex).toHaveBeenCalledWith(expect.any(String), 86400, expect.any(String));
  });

  it('refuses a url that is not this link, with and without a cached image', async () => {
    const bad = `${SVG}&url=${encodeURIComponent('https://evil.example/login')}`;
    expect((await get(cached, bad)).statusCode).toBe(400);

    expect((await get(cached, SVG)).statusCode).toBe(200);
    // An image stored under the refused address must not be served either.
    const [[key, image]] = [...store];
    store.set(key.replace('http://links.example/abc123', 'https://evil.example/login'), image);
    expect(store.size).toBe(2);
    expect((await get(cached, bad)).statusCode).toBe(400);
  });
});
