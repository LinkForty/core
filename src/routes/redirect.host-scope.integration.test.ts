import pg from 'pg';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, initializeDatabase } from '../lib/database.js';
import { setLinkScopeResolver } from '../lib/link-lookup.js';
import { redirectRoutes } from './redirect.js';
import { sdkRoutes } from './sdk.js';
import { previewRoutes } from './preview.js';

/**
 * A host that belongs to an organization serves only that organization's
 * links, by bare code or by template URL, even when another organization has the
 * same template slug and code; a shared host picks the oldest match.
 *
 * Needs a real database; skipped without DATABASE_URL, like database.test.ts.
 */

const ADMIN_URL = process.env.DATABASE_URL;

const OWN_HOST = 'links.org-a.example';
const OTHER_HOST = 'links.org-b.example';
const SHARED_HOST = 'shared.example';

/** The two Redis calls the routes make, in memory. */
function fakeRedis() {
  const entries = new Map<string, string>();
  return {
    entries,
    get: async (key: string) => entries.get(key) ?? null,
    setex: async (key: string, _ttl: number, value: string) => void entries.set(key, value),
  };
}

// Shares the scraper hook with the redirect routes, as fastify-plugin would.
const sharedPreviewRoutes = Object.assign(
  async (instance: FastifyInstance) => previewRoutes(instance),
  { [Symbol.for('skip-override')]: true }
);

describe.skipIf(!ADMIN_URL)('links on an organization host (integration)', () => {
  const dbName = `lf_core_host_scope_${Date.now()}`;
  let admin: pg.Client;
  let app: FastifyInstance;
  let orgA: string;
  let orgB: string;
  const logged: unknown[] = [];
  const cachedApps: FastifyInstance[] = [];

  async function buildApp(redis?: ReturnType<typeof fakeRedis>): Promise<FastifyInstance> {
    const instance = Fastify({
      logger: { level: 'info', stream: { write: (line: string) => logged.push(JSON.parse(line)) } },
    });
    if (redis) instance.decorate('redis', redis as any);
    await instance.register(sdkRoutes, {
      resolveInstallScope: async (_request: unknown, { appToken }: { appToken?: string }) => {
        if (appToken === 'app-a') return { organizationId: orgA };
        if (appToken === 'app-b') return { organizationId: orgB };
        return null;
      },
    });
    await instance.register(sharedPreviewRoutes);
    await instance.register(redirectRoutes);
    await instance.ready();
    return instance;
  }

  /** An app with its own empty cache. */
  async function buildCachedApp() {
    const redis = fakeRedis();
    const instance = await buildApp(redis);
    cachedApps.push(instance);
    return { instance, redis };
  }

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbName}`);
    const url = new URL(ADMIN_URL as string);
    url.pathname = `/${dbName}`;
    await initializeDatabase({ url: url.toString(), pool: { min: 1, max: 3 } });

    orgA = (await db.query(`INSERT INTO organizations (name) VALUES ('Host scope A') RETURNING id`)).rows[0].id;
    orgB = (await db.query(`INSERT INTO organizations (name) VALUES ('Host scope B') RETURNING id`)).rows[0].id;

    // Template slugs unique per organization, as docs/database-schema.md describes.
    await db.query('ALTER TABLE link_templates ADD COLUMN organization_id UUID REFERENCES organizations(id)');
    await db.query('ALTER TABLE link_templates DROP CONSTRAINT link_templates_slug_key');
    await db.query('DROP INDEX idx_link_templates_slug');
    await db.query('CREATE INDEX idx_link_templates_slug ON link_templates(organization_id, slug)');
    await db.query('ALTER TABLE link_templates ADD UNIQUE (organization_id, slug)');

    const template = async (slug: string, org: string): Promise<string> =>
      (await db.query(
        'INSERT INTO link_templates (name, slug, organization_id) VALUES ($1, $1, $2) RETURNING id',
        [slug, org]
      )).rows[0].id;
    const templateA = await template('tmpl-a', orgA);
    const templateB = await template('tmpl-b', orgB);
    const promoA = await template('promo', orgA);
    const promoB = await template('promo', orgB);

    const link = (code: string, org: string, template: string | null, destination: string) =>
      db.query(
        `INSERT INTO links (short_code, original_url, organization_id, template_id) VALUES ($1, $2, $3, $4)`,
        [code, destination, org, template]
      );
    // A has a templated link and an untemplated one; B has a code A lacks, and
    // a code both organizations use.
    await link('a-tmpl', orgA, templateA, 'https://a.example/templated');
    await link('a-bare', orgA, null, 'https://a.example/bare');
    await link('b-only', orgB, templateB, 'https://b.example/only');
    await link('both', orgB, templateB, 'https://b.example/both');
    await link('both', orgA, templateA, 'https://a.example/both');

    // Both organizations have /promo/dup1. B's is the older one, inserted last.
    const dup = (org: string, templateId: string, destination: string, title: string, createdAt: string) =>
      db.query(
        `INSERT INTO links (short_code, original_url, web_fallback_url, organization_id, template_id, title, created_at)
         VALUES ('dup1', $1, $1, $2, $3, $4, $5)`,
        [destination, org, templateId, title, createdAt]
      );
    await dup(orgA, promoA, 'https://a.example/dup', 'Title A', '2024-02-01');
    await dup(orgB, promoB, 'https://b.example/dup', 'Title B', '2024-01-01');

    // Only B has these: one under `promo`, one under another slug, one without a template.
    await link('promo-b', orgB, promoB, 'https://b.example/promo-b');
    await link('other-slug', orgB, templateB, 'https://b.example/other-slug');
    await link('no-tmpl', orgB, null, 'https://b.example/no-tmpl');

    setLinkScopeResolver((request) => {
      if (request.headers.host === OWN_HOST) return orgA;
      if (request.headers.host === OTHER_HOST) return orgB;
      return null;
    });

    app = await buildApp();
  }, 120_000);

  afterAll(async () => {
    setLinkScopeResolver(undefined);
    await app?.close();
    for (const instance of cachedApps) await instance.close();
    await db.end().catch(() => undefined);
    await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.end();
  }, 60_000);

  const get = (host: string, url: string) => app.inject({ method: 'GET', url, headers: { host } });

  it("resolves the host organization's own codes, templated or not", async () => {
    expect((await get(OWN_HOST, '/a-tmpl')).headers.location).toBe('https://a.example/templated');
    expect((await get(OWN_HOST, '/a-bare')).headers.location).toBe('https://a.example/bare');
    expect((await get(OWN_HOST, '/both')).headers.location).toBe('https://a.example/both');
  });

  it("answers 404 for another organization's code, and logs it", async () => {
    logged.length = 0;
    const res = await get(OWN_HOST, '/b-only');
    expect(res.statusCode).toBe(404);
    expect(logged).toContainEqual(
      expect.objectContaining({ shortCode: 'b-only', scope: orgA, reason: 'other_organization_link' })
    );
  });

  it('logs nothing for a code no organization has', async () => {
    logged.length = 0;
    expect((await get(OWN_HOST, '/nobody')).statusCode).toBe(404);
    expect(logged).not.toContainEqual(expect.objectContaining({ reason: 'other_organization_link' }));
  });

  it('resolves every code on a shared host, as before', async () => {
    expect((await get(SHARED_HOST, '/b-only')).headers.location).toBe('https://b.example/only');
    expect((await get(SHARED_HOST, '/a-bare')).headers.location).toBe('https://a.example/bare');
  });

  it("answers 404 for another organization's template URL, and logs it", async () => {
    logged.length = 0;
    expect((await get(OWN_HOST, '/tmpl-b/b-only')).statusCode).toBe(404);
    expect(logged).toContainEqual(
      expect.objectContaining({ shortCode: 'b-only', scope: orgA, reason: 'other_organization_link' })
    );
    expect((await get(OWN_HOST, '/tmpl-a/a-tmpl')).headers.location).toBe('https://a.example/templated');
    expect((await get(SHARED_HOST, '/tmpl-b/b-only')).headers.location).toBe('https://b.example/only');
  });

  it("refuses another organization's template URL after the shared host has cached it", async () => {
    await get(SHARED_HOST, '/tmpl-b/both');
    expect((await get(OWN_HOST, '/tmpl-b/both')).statusCode).toBe(404);
  });

  it('applies the same rule to SDK resolve and the preview page', async () => {
    expect((await get(OWN_HOST, '/api/sdk/v1/resolve/a-tmpl')).statusCode).toBe(200);
    expect((await get(OWN_HOST, '/api/sdk/v1/resolve/b-only')).statusCode).toBe(404);
    expect((await get(SHARED_HOST, '/api/sdk/v1/resolve/b-only')).statusCode).toBe(200);
    expect((await get(OWN_HOST, '/api/sdk/v1/resolve/tmpl-b/b-only')).statusCode).toBe(404);
    expect((await get(SHARED_HOST, '/api/sdk/v1/resolve/tmpl-b/b-only')).statusCode).toBe(200);

    expect((await get(OWN_HOST, '/a-tmpl/preview')).statusCode).toBe(200);
    expect((await get(OWN_HOST, '/b-only/preview')).statusCode).toBe(404);
    expect((await get(SHARED_HOST, '/b-only/preview')).statusCode).toBe(200);

    // A social scraper on a template URL is served only on a host that may serve the link.
    const scrape = (host: string, url: string) =>
      app.inject({ method: 'GET', url, headers: { host, 'user-agent': 'facebookexternalhit/1.1' } });
    expect((await scrape(OWN_HOST, '/tmpl-b/b-only')).statusCode).toBe(404);
    expect((await scrape(SHARED_HOST, '/tmpl-b/b-only')).statusCode).toBe(200);
  });

  describe('when two organizations have the same template slug and code', () => {
    const DESTINATION: Record<string, string> = {
      [OWN_HOST]: 'https://a.example/dup',
      [OTHER_HOST]: 'https://b.example/dup',
    };
    const ORDERS = [
      [OWN_HOST, OTHER_HOST],
      [OTHER_HOST, OWN_HOST],
    ];
    const RESOLVE = '/api/sdk/v1/resolve/promo/dup1';
    const send = (instance: FastifyInstance, url: string, headers: Record<string, string>) =>
      instance.inject({ method: 'GET', url, headers });

    it("redirects each organization's host to its own link", async () => {
      for (const host of [OWN_HOST, OTHER_HOST]) {
        expect((await get(host, '/promo/dup1')).headers.location).toBe(DESTINATION[host]);
      }
    });

    it.each(ORDERS)('does so with a cache, asked first on %s', async (first, second) => {
      const { instance, redis } = await buildCachedApp();
      for (const host of [first, second, first, second, second]) {
        expect((await send(instance, '/promo/dup1', { host })).headers.location).toBe(DESTINATION[host]);
      }
      expect([...redis.entries.keys()]).toEqual(['link:promo:dup1']);
    });

    it("serves the host's own cached link without looking it up again", async () => {
      const { instance, redis } = await buildCachedApp();
      await send(instance, '/promo/dup1', { host: OWN_HOST });
      const row = JSON.parse(redis.entries.get('link:promo:dup1') as string);
      redis.entries.set('link:promo:dup1', JSON.stringify({ ...row, web_fallback_url: 'https://a.example/cached' }));
      expect((await send(instance, '/promo/dup1', { host: OWN_HOST })).headers.location).toBe('https://a.example/cached');
    });

    it("resolves each organization's link for its host or its app", async () => {
      for (const [headers, destination] of [
        [{ host: OWN_HOST }, DESTINATION[OWN_HOST]],
        [{ host: OTHER_HOST }, DESTINATION[OTHER_HOST]],
        [{ host: SHARED_HOST, 'x-linkforty-app-token': 'app-a' }, DESTINATION[OWN_HOST]],
        [{ host: SHARED_HOST, 'x-linkforty-app-token': 'app-b' }, DESTINATION[OTHER_HOST]],
      ] as [Record<string, string>, string][]) {
        const res = await send(app, RESOLVE, headers);
        expect(res.statusCode).toBe(200);
        expect(res.json().webUrl).toBe(destination);
      }
    });

    it.each(ORDERS)('resolves the same with a cache, asked first for %s', async (first, second) => {
      const { instance } = await buildCachedApp();
      const appToken: Record<string, string> = { [OWN_HOST]: 'app-a', [OTHER_HOST]: 'app-b' };
      for (const host of [first, second, first, second, second]) {
        expect((await send(instance, RESOLVE, { host })).json().webUrl).toBe(DESTINATION[host]);
      }
      for (const host of [first, second, first, second, second]) {
        const headers = { host: SHARED_HOST, 'x-linkforty-app-token': appToken[host] };
        expect((await send(instance, RESOLVE, headers)).json().webUrl).toBe(DESTINATION[host]);
      }
    });

    it('opens the older link on a shared host', async () => {
      const scraper = { host: SHARED_HOST, 'user-agent': 'facebookexternalhit/1.1' };
      for (let i = 0; i < 3; i++) {
        expect((await get(SHARED_HOST, '/promo/dup1')).headers.location).toBe('https://b.example/dup');
        expect((await get(SHARED_HOST, RESOLVE)).json().webUrl).toBe('https://b.example/dup');
        expect((await send(app, '/promo/dup1', scraper)).body).toContain('<meta property="og:title" content="Title B">');
      }
    });

    it("gives a social scraper the preview of the host organization's link", async () => {
      for (const [host, title] of [[OWN_HOST, 'Title A'], [OTHER_HOST, 'Title B']]) {
        const res = await send(app, '/promo/dup1', { host, 'user-agent': 'facebookexternalhit/1.1' });
        expect(res.statusCode).toBe(200);
        expect(res.body).toContain(`<meta property="og:title" content="${title}">`);
      }
    });
  });

  it('matches the slug as well as the code before it logs a template URL', async () => {
    const otherOrganization = expect.objectContaining({ scope: orgA, reason: 'other_organization_link' });

    logged.length = 0;
    expect((await get(OWN_HOST, '/promo/promo-b')).statusCode).toBe(404);
    expect(logged).toContainEqual(otherOrganization);

    logged.length = 0;
    expect((await get(OWN_HOST, '/promo/other-slug')).statusCode).toBe(404);
    expect((await get(OWN_HOST, '/promo/no-tmpl')).statusCode).toBe(404);
    expect(logged).not.toContainEqual(otherOrganization);
  });

  it("answers 404 and logs when another organization's template link is cached", async () => {
    const { instance } = await buildCachedApp();
    await instance.inject({ method: 'GET', url: '/promo/promo-b', headers: { host: OTHER_HOST } });
    logged.length = 0;
    const res = await instance.inject({ method: 'GET', url: '/promo/promo-b', headers: { host: OWN_HOST } });
    expect(res.statusCode).toBe(404);
    expect(logged).toContainEqual(
      expect.objectContaining({ shortCode: 'promo-b', scope: orgA, reason: 'other_organization_link' })
    );
  });
});
