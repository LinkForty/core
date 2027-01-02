/**
 * What `/{shortCode}/preview` returns when the code names no active link: the
 * same answer the redirect gives (lib/not-found-response.ts). A browser sees the
 * not-found page, or the configured redirect; any other client keeps the
 * plain-text 404. Drives the real `previewRoutes` plugin with only the data layer mocked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
// vi.mock is hoisted above these imports, so preview.js still receives the mock.
import { previewRoutes, type PreviewRouteOptions } from './preview.js';
import { setLinkScopeResolver } from '../lib/link-lookup.js';

const query = vi.fn();
vi.mock('../lib/database.js', () => ({
  db: {
    query: (...args: unknown[]) => query(...args),
  },
}));

const BROWSER_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
const DESKTOP_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const ORG_A = '00000000-0000-0000-0000-00000000000a';

/** The `settings` column per organization, as the settings lookup reads it. */
let orgSettings: Record<string, unknown> = {};
let linkRow: Record<string, unknown> | null = null;

let app: FastifyInstance;

async function start(options: PreviewRouteOptions = {}) {
  app = Fastify();
  await app.register(previewRoutes, options);
  await app.ready();
}

function preview(url = '/nosuchcode/preview', accept = BROWSER_ACCEPT) {
  return app.inject({ method: 'GET', url, headers: { accept, 'user-agent': DESKTOP_UA } });
}

beforeEach(() => {
  orgSettings = {};
  linkRow = null;
  query.mockReset();
  query.mockImplementation(async (sql: string, params: unknown[] = []) => {
    if (/SELECT settings FROM organizations/i.test(sql)) {
      const settings = orgSettings[String(params[0])];
      return { rows: settings ? [{ settings }] : [], rowCount: settings ? 1 : 0 };
    }
    if (/FROM links l/i.test(sql)) {
      return { rows: linkRow ? [linkRow] : [], rowCount: linkRow ? 1 : 0 };
    }
    return { rows: [], rowCount: 0 };
  });
  setLinkScopeResolver(undefined);
});

afterEach(async () => {
  setLinkScopeResolver(undefined);
  await app?.close();
});

describe('/{shortCode}/preview for a code with no active link', () => {
  it('shows a browser the built-in not-found page', async () => {
    await start();
    const res = await preview();
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toMatch(/^text\/html/);
    expect(res.body).toContain('<title>Link not found</title>');
    expect(res.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['content-security-policy']).toBeTruthy();
  });

  it('gives a client that does not accept HTML the plain-text 404 it always got', async () => {
    await start({ notFoundDefaults: { redirectUrl: 'https://example.com/' } });
    const res = await preview('/nosuchcode/preview', 'application/json');
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toMatch(/^text\/plain/);
    expect(res.body).toBe('Link not found');
  });

  it("uses the instance's not-found defaults", async () => {
    await start({ notFoundDefaults: { title: 'Nothing here' } });
    const res = await preview();
    expect(res.statusCode).toBe(404);
    expect(res.body).toContain('Nothing here');
  });

  it("follows the host organization's redirect", async () => {
    setLinkScopeResolver(() => ORG_A);
    orgSettings[ORG_A] = { notFound: { redirectUrl: 'https://example.com/' } };
    await start();
    const res = await preview();
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('https://example.com/');
  });

  it('lets the notFound hook decide, with reason unknown', async () => {
    const hook = vi.fn(() => ({ kind: 'page' as const, content: { title: 'From the hook' } }));
    await start({ notFound: hook });
    const res = await preview();
    expect(res.body).toContain('From the hook');
    expect(hook).toHaveBeenCalledWith(expect.anything(), { reason: 'unknown', link: null, scope: null });
  });

  it('still renders the preview page for an active link', async () => {
    linkRow = { id: 'l1', short_code: 'abc123', organization_id: ORG_A, original_url: 'https://example.com/' };
    await start();
    const res = await preview('/abc123/preview');
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain('<title>Link not found</title>');
  });
});

describe('the social scraper hook', () => {
  const SCRAPER_UA = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';

  // previewRoutes registers its hook inside its own encapsulated context, where
  // it covers only the preview route. A host that wants it on its redirect route
  // shares it (skip-override, as fastify-plugin does); these tests do the same.
  const sharedPreviewRoutes = Object.assign(
    async (instance: FastifyInstance) => previewRoutes(instance),
    { [Symbol.for('skip-override')]: true }
  );

  async function startWithRedirectStub() {
    app = Fastify();
    await app.register(sharedPreviewRoutes);
    app.get('/:shortCode', async () => 'redirect route');
    await app.ready();
  }

  it('lets a code with no active link through to the redirect route', async () => {
    await startWithRedirectStub();
    const res = await app.inject({ method: 'GET', url: '/nosuchcode', headers: { 'user-agent': SCRAPER_UA } });
    expect(res.body).toBe('redirect route');
  });

  it('serves a scraper the preview page for an active link', async () => {
    linkRow = { id: 'l1', short_code: 'abc123', organization_id: ORG_A, original_url: 'https://example.com/' };
    await startWithRedirectStub();
    const res = await app.inject({ method: 'GET', url: '/abc123', headers: { 'user-agent': SCRAPER_UA } });
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toBe('redirect route');
    expect(res.headers['content-type']).toMatch(/^text\/html/);
  });
});
