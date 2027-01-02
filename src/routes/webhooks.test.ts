import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';

// Mock the database singleton so the routes run without a real Postgres.
vi.mock('../lib/database.js', () => ({
  db: { query: vi.fn() },
}));

import Fastify, { type FastifyInstance } from 'fastify';
import { db } from '../lib/database.js';
import { webhookRoutes } from './webhooks.js';

const mockQuery = db.query as unknown as Mock;

const WEBHOOK_ID = '11111111-1111-4111-8111-111111111111';

const validBody = {
  name: 'My Webhook',
  url: 'https://example.com/webhooks/linkforty',
};

describe('webhook event subscriptions', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    mockQuery.mockReset();
    app = Fastify();
    await app.register(webhookRoutes);
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('POST /api/webhooks stores a subscription to sdk_event', async () => {
    // Return the events the INSERT was given, as RETURNING * does.
    mockQuery.mockImplementationOnce(async (_sql: string, params: unknown[]) => ({
      rows: [{ id: WEBHOOK_ID, events: params[4] }],
    }));

    const res = await app.inject({
      method: 'POST',
      url: '/api/webhooks',
      payload: { ...validBody, events: ['sdk_event'] },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().events).toEqual(['sdk_event']);
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(mockQuery.mock.calls[0][0]).toMatch(/INSERT INTO webhooks/);
    expect(mockQuery.mock.calls[0][1]).toContainEqual(['sdk_event']);
  });

  it('PUT /api/webhooks/:id adds sdk_event to the subscribed events', async () => {
    const events = ['click_event', 'sdk_event'];
    mockQuery.mockResolvedValueOnce({ rows: [{ id: WEBHOOK_ID, events }] });

    const res = await app.inject({
      method: 'PUT',
      url: `/api/webhooks/${WEBHOOK_ID}`,
      payload: { events },
    });

    expect(res.statusCode).toBe(200);
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(mockQuery.mock.calls[0][0]).toMatch(/UPDATE webhooks\s+SET events = \$1/);
    expect(mockQuery.mock.calls[0][1]).toEqual([events, WEBHOOK_ID]);
  });

  it.each([
    ['POST', '/api/webhooks', { ...validBody, events: ['nope'] }],
    ['PUT', `/api/webhooks/${WEBHOOK_ID}`, { events: ['nope'] }],
  ] as const)('%s %s refuses an unknown event and runs no query', async (method, url, payload) => {
    const res = await app.inject({ method, url, payload });

    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});
