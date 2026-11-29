/**
 * `onEventRecorded` runs once for each event POST /api/sdk/v1/event stores,
 * never for a repeat, and nothing it does changes the response.
 */
import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest';

vi.mock('../lib/database.js', () => ({
  db: { query: vi.fn() },
}));

import Fastify, { type FastifyInstance } from 'fastify';
import { db } from '../lib/database.js';
import { sdkRoutes, type RecordedEvent } from './sdk.js';

const mockQuery = db.query as unknown as Mock;

const INSTALL_ID = '11111111-1111-4111-8111-111111111111';
const LINK_ID = '22222222-2222-4222-8222-222222222222';
const EVENT_ID = '55555555-5555-4555-8555-555555555555';
const CLIENT_EVENT_ID = '66666666-6666-4666-8666-666666666666';
const EVENT_TS = '2026-06-05T10:05:00.000Z';

const event = {
  installId: INSTALL_ID,
  eventName: 'purchase',
  eventData: { revenue: 9.99, currency: 'USD' },
  timestamp: EVENT_TS,
};

async function buildApp(onEventRecorded: (e: RecordedEvent) => unknown): Promise<FastifyInstance> {
  const app = Fastify();
  await app.register(sdkRoutes, { onEventRecorded: onEventRecorded as any });
  await app.ready();
  return app;
}

const post = (app: FastifyInstance, payload: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: '/api/sdk/v1/event', payload });

describe('POST /api/sdk/v1/event — onEventRecorded', () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it('is called once with the stored event', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: INSTALL_ID, link_id: null }] }); // install lookup
    mockQuery.mockResolvedValueOnce({ rows: [{ id: EVENT_ID }] }); // event INSERT
    const hook = vi.fn();
    const app = await buildApp(hook);

    const res = await post(app, event);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ eventId: EVENT_ID, acknowledged: true });
    expect(hook).toHaveBeenCalledTimes(1);
    expect(hook).toHaveBeenCalledWith({
      eventId: EVENT_ID,
      installId: INSTALL_ID,
      eventName: 'purchase',
      eventData: { revenue: 9.99, currency: 'USD' },
      eventTimestamp: EVENT_TS,
    });
    await app.close();
  });

  it('is not called for a repeat of an event already stored', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: INSTALL_ID, link_id: null }] }); // install lookup
    mockQuery.mockResolvedValueOnce({ rows: [{ id: EVENT_ID }] }); // storedRepeat finds the earlier row
    const hook = vi.fn();
    const app = await buildApp(hook);

    const res = await post(app, { ...event, clientEventId: CLIENT_EVENT_ID });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ eventId: EVENT_ID, duplicate: true });
    expect(hook).not.toHaveBeenCalled();
    await app.close();
  });

  it('is not called when two copies race and this one loses', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: INSTALL_ID, link_id: null }] }); // install lookup
    mockQuery.mockResolvedValueOnce({ rows: [] }); // no stored repeat yet
    mockQuery.mockRejectedValueOnce(Object.assign(new Error('duplicate key'), {
      code: '23505',
      constraint: 'idx_in_app_events_client_event',
    })); // INSERT loses the race
    mockQuery.mockResolvedValueOnce({ rows: [{ id: EVENT_ID }] }); // storedRepeat now finds the winner
    const hook = vi.fn();
    const app = await buildApp(hook);

    const res = await post(app, { ...event, clientEventId: CLIENT_EVENT_ID });

    expect(res.json()).toMatchObject({ eventId: EVENT_ID, duplicate: true });
    expect(hook).not.toHaveBeenCalled();
    await app.close();
  });

  it('is called for an event stored without its stale link', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: INSTALL_ID, link_id: null }] }); // install lookup
    mockQuery.mockRejectedValueOnce(Object.assign(new Error('fk'), {
      code: '23503',
      constraint: 'in_app_events_attributed_link_id_fkey',
    })); // primary INSERT: the attributed link is gone
    mockQuery.mockResolvedValueOnce({ rows: [{ id: EVENT_ID }] }); // fallback INSERT
    const hook = vi.fn();
    const app = await buildApp(hook);

    const res = await post(app, { ...event, attributedLinkId: LINK_ID });

    expect(res.statusCode).toBe(200);
    expect(hook).toHaveBeenCalledTimes(1);
    expect(hook.mock.calls[0][0]).toMatchObject({ eventId: EVENT_ID });
    await app.close();
  });

  it('leaves the response unchanged when the hook throws', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: INSTALL_ID, link_id: null }] });
    mockQuery.mockResolvedValueOnce({ rows: [{ id: EVENT_ID }] });
    const hook = vi.fn().mockRejectedValue(new Error('hook down'));
    const app = await buildApp(hook);

    const res = await post(app, event);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ eventId: EVENT_ID, acknowledged: true });
    expect(hook).toHaveBeenCalledTimes(1);
    await app.close();
  });

  it('runs before the response is sent', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: INSTALL_ID, link_id: null }] });
    mockQuery.mockResolvedValueOnce({ rows: [{ id: EVENT_ID }] });
    let finished = false;
    const hook = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 20));
      finished = true;
    });
    const app = await buildApp(hook);

    await post(app, event);

    expect(finished).toBe(true);
    await app.close();
  });
});
