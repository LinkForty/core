/**
 * The click an SDK resolve records: an app opening a link through the SDK is a
 * person's tap, whatever HTTP library the app sends it with.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

const query = vi.fn();
vi.mock('../lib/database.js', () => ({ db: { query: (...a: unknown[]) => query(...a) } }));
import { sdkRoutes } from './sdk.js';
import { subscribeToClickEvents, type ClickEventData } from '../lib/event-emitter.js';

const LINK_ID = '00000000-0000-0000-0000-0000000000aa';

const WEBHOOK = {
  id: 'wh-1',
  user_id: null,
  name: 'Receiver',
  url: 'https://hooks.example/clicks',
  secret: 'test-secret',
  events: ['click_event'],
  is_active: true,
  retry_count: 1,
  timeout_ms: 5000,
  headers: {},
};

function mockDb(utmParameters: Record<string, string> | null = null) {
  query.mockReset();
  query.mockImplementation(async (sql: string) => {
    if (/information_schema\.columns/i.test(sql)) return { rows: [{ x: 1 }], rowCount: 1 };
    if (/INSERT INTO click_events/i.test(sql)) return { rows: [{ id: 'click-1' }], rowCount: 1 };
    if (/INNER JOIN webhooks/i.test(sql)) return { rows: [WEBHOOK], rowCount: 1 };
    if (/FROM links/i.test(sql)) {
      return {
        rows: [{
          id: LINK_ID,
          short_code: 'abc123',
          organization_id: '00000000-0000-0000-0000-0000000000bb',
          original_url: 'https://example.com/landing',
          is_active: true,
          warn_at: null,
          owner_suspended_at: null,
          expires_at: null,
          utm_parameters: utmParameters,
        }],
        rowCount: 1,
      };
    }
    return { rows: [], rowCount: 0 };
  });
}

/** The parameters of the click the resolve inserted, once its async insert has run. */
async function insertedClickParams(): Promise<unknown[]> {
  for (let i = 0; i < 20; i++) {
    const insert = query.mock.calls.find(([sql]) => /INSERT INTO click_events/i.test(sql));
    if (insert) return insert[1] as unknown[];
    await new Promise((r) => setImmediate(r));
  }
  throw new Error('no click recorded');
}

/** The is_bot and bot_reason the resolve stored. */
async function storedClick() {
  const params = await insertedClickParams();
  return { isBot: params[16], botReason: params[17] };
}

/** The utm_source, utm_medium and utm_campaign the resolve stored. */
async function storedUtms() {
  const params = await insertedClickParams();
  return { source: params[12], medium: params[13], campaign: params[14] };
}

const fetchMock = vi.fn();

let app: FastifyInstance;

beforeEach(async () => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response('ok'));
  vi.stubGlobal('fetch', fetchMock);
  mockDb();
  app = Fastify();
  await app.register(sdkRoutes);
  await app.ready();
});

afterEach(async () => {
  // The click is recorded after the response; its delivery is the last step.
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
  await app.close();
  vi.unstubAllGlobals();
});

describe('SDK resolve click classification', () => {
  it('records an Android SDK resolve (okhttp user agent) as a human click', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/sdk/v1/resolve/abc123',
      headers: { 'user-agent': 'okhttp/4.12.0', 'x-linkforty-sdk': 'android/1.4.0' },
    });

    expect(res.statusCode).toBe(200);
    expect(await storedClick()).toEqual({ isBot: false, botReason: null });
  });

  it('still records an okhttp request without the SDK header as a bot', async () => {
    await app.inject({
      method: 'GET',
      url: '/api/sdk/v1/resolve/abc123',
      headers: { 'user-agent': 'okhttp/4.12.0' },
    });

    expect(await storedClick()).toEqual({ isBot: true, botReason: 'ua' });
  });
});

describe('SDK resolve click UTMs', () => {
  const SDK_HEADERS = { 'user-agent': 'okhttp/4.12.0', 'x-linkforty-sdk': 'android/1.9.0' };

  it("records the link's stored UTMs when the tapped URL carries none", async () => {
    mockDb({ source: 'newsletter', medium: 'email', campaign: 'spring' });

    await app.inject({ method: 'GET', url: '/api/sdk/v1/resolve/utm001', headers: SDK_HEADERS });

    expect(await storedUtms()).toEqual({ source: 'newsletter', medium: 'email', campaign: 'spring' });
  });

  it('lets UTMs on the tapped URL override the stored ones per key', async () => {
    mockDb({ source: 'newsletter', medium: 'email', campaign: 'spring' });

    await app.inject({ method: 'GET', url: '/api/sdk/v1/resolve/utm002?utm_source=braze', headers: SDK_HEADERS });

    expect(await storedUtms()).toEqual({ source: 'braze', medium: 'email', campaign: 'spring' });
  });

  it('records no UTMs for a link without any', async () => {
    await app.inject({ method: 'GET', url: '/api/sdk/v1/resolve/utm003', headers: SDK_HEADERS });

    expect(await storedUtms()).toEqual({ source: null, medium: null, campaign: null });
  });
});

describe('SDK resolve opened_app', () => {
  const SDK_HEADERS = { 'user-agent': 'okhttp/4.12.0', 'x-linkforty-sdk': 'android/1.9.0' };

  it('stores the click as an app open', async () => {
    await app.inject({ method: 'GET', url: '/api/sdk/v1/resolve/abc123', headers: SDK_HEADERS });
    await insertedClickParams();

    const [sql] = query.mock.calls.find(([s]) => /INSERT INTO click_events/i.test(s)) as [string];
    const columns = sql.slice(sql.indexOf('(') + 1, sql.indexOf(')')).split(',').map((c) => c.trim());
    const values = sql.slice(sql.indexOf('VALUES') + 6).replace(/RETURNING[\s\S]*/, '').trim().slice(1, -1).split(',').map((v) => v.trim());
    expect(columns).toContain('opened_app');
    expect(values[columns.indexOf('opened_app')]).toBe('true');
  });

  it('announces the click as an app open, with its bot classification', async () => {
    const events: ClickEventData[] = [];
    const unsubscribe = subscribeToClickEvents((e) => events.push(e));
    try {
      await app.inject({ method: 'GET', url: '/api/sdk/v1/resolve/abc123', headers: SDK_HEADERS });
      await vi.waitFor(() => expect(events).toHaveLength(1));
      expect(events[0]).toMatchObject({ openedApp: true, isBot: false, redirectReason: 'sdk_resolve' });
    } finally {
      unsubscribe();
    }
  });
});

describe('SDK resolve click webhook', () => {
  it.each([
    ['an SDK request', { 'x-linkforty-sdk': 'android/1.9.0' }, false],
    ['the same request without the SDK header', {}, true],
  ])('delivers the stored bot flag for %s', async (_name, headers, isBot) => {
    await app.inject({
      method: 'GET',
      url: '/api/sdk/v1/resolve/abc123',
      headers: { 'user-agent': 'okhttp/4.12.0', ...headers },
    });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(payload.event).toBe('click_event');
    expect(payload.data.id).toBe('click-1');
    expect(payload.data.isBot).toBe(isBot);
    expect(payload.data.isBot).toBe((await storedClick()).isBot);
  });
});
