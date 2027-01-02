/**
 * Every click is announced on the click event emitter with the link's
 * organization, the query parameters it carried and whether it was a bot, so a
 * deployment can forward it (to analytics tools, for example) per organization.
 * Follows redirect.web-link.test.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { redirectRoutes } from './redirect.js';
import { subscribeToClickEvents, type ClickEventData } from '../lib/event-emitter.js';

const query = vi.fn();
vi.mock('../lib/database.js', () => ({
  db: {
    query: (...args: unknown[]) => query(...args),
  },
}));

const DESKTOP_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const BOT_UA = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';

const ROW = {
  id: '00000000-0000-0000-0000-0000000000aa',
  organization_id: '00000000-0000-0000-0000-0000000000cc',
  user_id: null,
  short_code: 'abc123',
  original_url: 'https://example.com/landing',
  web_fallback_url: 'https://example.com/landing',
  ios_app_store_url: null,
  android_app_store_url: null,
  ios_universal_link: null,
  android_app_link: null,
  app_scheme: null,
  deep_link_path: null,
  launchpad_mode: 'inherit',
  is_active: true,
  warn_at: null,
  owner_suspended_at: null,
  expires_at: null,
  targeting_rules: null,
  template_settings: null,
  org_settings: null,
  utm_parameters: null,
  deep_link_parameters: null,
  append_click_id: false,
};

let row: Record<string, unknown>;
let app: FastifyInstance;
let events: ClickEventData[];
let unsubscribe: () => void;

beforeEach(async () => {
  row = ROW;
  query.mockReset();
  query.mockImplementation(async (sql: string) => {
    if (/information_schema\.columns/i.test(sql)) return { rows: [{ '?column?': 1 }], rowCount: 1 };
    if (/FROM links l/i.test(sql) && !/INNER JOIN webhooks/i.test(sql)) return { rows: [row], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  events = [];
  unsubscribe = subscribeToClickEvents((event) => events.push(event));
  app = Fastify();
  await app.register(redirectRoutes);
  await app.ready();
});

afterEach(async () => {
  unsubscribe();
  await new Promise((r) => setImmediate(r));
  await app.close();
});

describe('click events', () => {
  it("carry the link's organization and the click's query parameters", async () => {
    await app.inject({ method: 'GET', url: '/abc123?fbclid=IwAR123&utm_source=ig', headers: { 'user-agent': DESKTOP_UA } });
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0]).toMatchObject({
      linkId: ROW.id,
      organizationId: ROW.organization_id,
      linkParams: { fbclid: 'IwAR123' },
      isBot: false,
    });
  });

  it('are browser clicks, not app opens', async () => {
    await app.inject({ method: 'GET', url: '/abc123', headers: { 'user-agent': DESKTOP_UA } });
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0].openedApp).toBe(false);
    // The column's default (false) records it.
    const insert = query.mock.calls.find(([sql]) => /INSERT INTO click_events/i.test(sql));
    expect(insert?.[0]).not.toMatch(/opened_app/);
  });

  it('mark bot clicks so a receiver can leave them out', async () => {
    await app.inject({ method: 'GET', url: '/abc123', headers: { 'user-agent': BOT_UA } });
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0]).toMatchObject({ isBot: true, organizationId: ROW.organization_id });
    expect(events[0].linkParams).toBeUndefined();
  });

  describe('UTMs', () => {
    const LINK_UTMS = { source: 'web', campaign: 'spring', term: 'shoes' };

    /** Redirects a link with these stored UTMs and returns the response, once its event has arrived. */
    async function click(utmParameters: Record<string, string> | null, queryString = '') {
      row = { ...ROW, utm_parameters: utmParameters };
      const res = await app.inject({ method: 'GET', url: `/abc123${queryString}`, headers: { 'user-agent': DESKTOP_UA } });
      await vi.waitFor(() => expect(events).toHaveLength(1));
      return res;
    }

    it('carry the source of the tapped URL, as the row stores it', async () => {
      const res = await click(LINK_UTMS, '?utm_source=email');

      expect(events[0].utmParameters).toStrictEqual({ source: 'email', campaign: 'spring', term: 'shoes' });
      const insert = query.mock.calls.find(([sql]) => /INSERT INTO click_events/i.test(sql));
      // utm_source, utm_medium, utm_campaign
      expect((insert?.[1] as unknown[]).slice(13, 16)).toEqual(['email', undefined, 'spring']);
      // The redirect URL is built from the link's own UTMs.
      const redirectUrl = 'https://example.com/landing?utm_source=web&utm_campaign=spring&utm_term=shoes';
      expect(res.headers.location).toBe(redirectUrl);
      expect(events[0].redirectUrl).toBe(redirectUrl);
    });

    it.each([
      ['the link values', LINK_UTMS, LINK_UTMS],
      ['an empty object', {}, {}],
      ['nothing', null, undefined],
    ])('carry %s when the URL has none', async (_label, stored, expected) => {
      await click(stored);
      expect(events[0].utmParameters).toStrictEqual(expected);
    });
  });
});
