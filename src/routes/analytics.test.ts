/**
 * The analytics routes' `days` parameter: a whole number from 1 to 3650 that
 * reaches the database as a query parameter, never as part of the SQL.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { analyticsRoutes } from './analytics.js';

const query = vi.fn();
vi.mock('../lib/database.js', () => ({
  db: { query: (...args: unknown[]) => query(...args) },
}));

const OVERVIEW = '/api/analytics/overview';
const LINK = '/api/analytics/links/link-1';

describe('analytics days parameter', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    query.mockReset();
    query.mockResolvedValue({ rows: [{ id: 'link-1' }], rowCount: 1 });
    app = Fastify();
    await app.register(analyticsRoutes);
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  const get = (path: string, params: Record<string, string> = {}) =>
    app.inject({ method: 'GET', url: `${path}?${new URLSearchParams(params)}` });

  const clickQueries = () =>
    (query.mock.calls as [string, unknown[]][]).filter(([sql]) => sql.includes('click_events'));

  it.each([
    { name: 'overview', path: OVERVIEW, userId: undefined, count: 6, days: '$1', params: [47] },
    { name: 'overview with userId', path: OVERVIEW, userId: 'user-1', count: 6, days: '$1', params: [47, 'user-1'] },
    { name: 'link', path: LINK, userId: undefined, count: 5, days: '$2', params: ['link-1', 47] },
    { name: 'link with userId', path: LINK, userId: 'user-1', count: 5, days: '$2', params: ['link-1', 47] },
  ])('passes days as a query parameter: $name', async ({ path, userId, count, days, params }) => {
    const res = await get(path, { days: '47', ...(userId && { userId }) });

    expect(res.statusCode).toBe(200);
    expect(clickQueries()).toHaveLength(count);
    for (const [sql, values] of clickQueries()) {
      expect(sql).not.toContain('47');
      expect(sql).toContain(`make_interval(days => ${days}::int)`);
      expect(values).toEqual(params);
    }
  });

  it('filters every overview query by the userId parameter', async () => {
    await get(OVERVIEW, { userId: 'user-1' });

    expect(clickQueries()).toHaveLength(6);
    for (const [sql] of clickQueries()) {
      expect(sql).toContain('l.user_id = $2');
    }
  });

  it('checks link ownership with the link and the user', async () => {
    await get(LINK, { userId: 'user-1' });

    expect(query.mock.calls[0]).toEqual([
      'SELECT id FROM links WHERE id = $1 AND user_id = $2',
      ['link-1', 'user-1'],
    ]);
  });

  describe.each([
    { name: 'overview', path: OVERVIEW, position: 0 },
    { name: 'link', path: LINK, position: 1 },
  ])('$name', ({ path, position }) => {
    it('defaults to 30 days', async () => {
      const res = await get(path);

      expect(res.statusCode).toBe(200);
      for (const [, values] of clickQueries()) {
        expect(values[position]).toBe(30);
      }
    });

    it.each(['1', '3650'])('accepts the limit %s', async (days) => {
      const res = await get(path, { days });

      expect(res.statusCode).toBe(200);
      for (const [, values] of clickQueries()) {
        expect(values[position]).toBe(Number(days));
      }
    });

    it.each(['abc', '', '0', '-5', '1.5', '3651', '30 days', "30'"])(
      'answers 400 without a query for days=%j',
      async (days) => {
        const res = await get(path, { days });

        expect(res.statusCode).toBe(400);
        expect(res.json()).toEqual({ error: 'days must be a whole number from 1 to 3650' });
        expect(query).not.toHaveBeenCalled();
      }
    );

    it('answers 400 without a query when days is repeated', async () => {
      const res = await app.inject({ method: 'GET', url: `${path}?days=7&days=30` });

      expect(res.statusCode).toBe(400);
      expect(query).not.toHaveBeenCalled();
    });
  });
});
