/**
 * The test delivery looks like a human click, so a receiver that leaves bots
 * out still accepts it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

const query = vi.fn();
vi.mock('../lib/database.js', () => ({ db: { query: (...a: unknown[]) => query(...a) } }));
import { webhookRoutes } from './webhooks.js';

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

const fetchMock = vi.fn();

let app: FastifyInstance;

beforeEach(async () => {
  query.mockReset();
  query.mockResolvedValue({ rows: [WEBHOOK], rowCount: 1 });
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response('ok'));
  vi.stubGlobal('fetch', fetchMock);
  app = Fastify();
  await app.register(webhookRoutes);
  await app.ready();
});

afterEach(async () => {
  await app.close();
  vi.unstubAllGlobals();
});

describe('POST /api/webhooks/:id/test', () => {
  it('delivers a click that is not a bot', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/webhooks/wh-1/test' });

    expect(res.json()).toMatchObject({ success: true, statusCode: 200 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(payload.event).toBe('click_event');
    expect(payload.data.isBot).toBe(false);
  });
});
