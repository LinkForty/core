import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';

// Mock the database singleton so the routes run without a real Postgres.
vi.mock('../lib/database.js', () => ({
  db: { query: vi.fn() },
}));

import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { db } from '../lib/database.js';
import { analyticsRoutes } from './analytics.js';
import { debugRoutes } from './debug.js';
import { linkRoutes } from './links.js';
import { sdkRoutes } from './sdk.js';
import { templateRoutes } from './templates.js';
import { webhookRoutes } from './webhooks.js';

const mockQuery = db.query as unknown as Mock;

const ID = '11111111-1111-4111-8111-111111111111';

const STATUS_NAMES: Record<number, string> = { 400: 'Bad Request', 404: 'Not Found', 409: 'Conflict' };

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

describe('error statuses of the API routes', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    mockQuery.mockReset();
    mockQuery.mockResolvedValue({ rows: [] });
    app = Fastify();
    await app.register(analyticsRoutes);
    await app.register(debugRoutes);
    await app.register(linkRoutes);
    await app.register(sdkRoutes);
    await app.register(templateRoutes);
    await app.register(webhookRoutes);
  });

  afterEach(async () => {
    await app.close();
  });

  async function expectError(method: Method, url: string, payload: object | undefined, statusCode: number, message: string) {
    const res = await app.inject({ method, url, payload });
    expect(res.statusCode).toBe(statusCode);
    expect(res.json()).toEqual({ statusCode, error: STATUS_NAMES[statusCode], message });
  }

  it.each<[Method, string, object, string]>([
    ['POST', '/api/links', {}, 'originalUrl'],
    ['PUT', `/api/links/${ID}`, { originalUrl: 'nope' }, 'originalUrl'],
    ['POST', '/api/templates', {}, 'name'],
    ['PUT', `/api/templates/${ID}`, { name: '' }, 'name'],
    ['POST', '/api/webhooks', {}, 'url'],
    ['PUT', `/api/webhooks/${ID}`, { url: 'nope' }, 'url'],
    ['POST', '/api/sdk/v1/install', {}, 'userAgent'],
    ['POST', '/api/sdk/v1/event', {}, 'installId'],
    ['POST', '/api/debug/simulate', {}, 'linkId'],
  ])('%s %s with an invalid body answers 400, names the field and queries nothing', async (method, url, payload, field) => {
    const res = await app.inject({ method, url, payload });

    expect(res.statusCode).toBe(400);
    const body = res.json();
    expect(body).toMatchObject({ statusCode: 400, error: 'Bad Request' });
    const fields = JSON.parse(body.message).map((issue: { path: string[] }) => issue.path[0]);
    expect(fields).toContain(field);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it.each<[Method, string, object | undefined, string]>([
    ['GET', `/api/links/${ID}`, undefined, 'Link not found'],
    ['PUT', `/api/links/${ID}`, { title: 'New' }, 'Link not found'],
    ['POST', `/api/links/${ID}/duplicate`, undefined, 'Link not found'],
    ['DELETE', `/api/links/${ID}`, undefined, 'Link not found'],
    ['GET', `/api/templates/${ID}`, undefined, 'Template not found'],
    ['PUT', `/api/templates/${ID}`, { name: 'New' }, 'Template not found'],
    ['PUT', `/api/templates/${ID}/set-default`, undefined, 'Template not found'],
    ['GET', `/api/webhooks/${ID}`, undefined, 'Webhook not found'],
    ['PUT', `/api/webhooks/${ID}`, { name: 'New' }, 'Webhook not found'],
    ['DELETE', `/api/webhooks/${ID}`, undefined, 'Webhook not found'],
    ['POST', `/api/webhooks/${ID}/test`, undefined, 'Webhook not found'],
    ['GET', `/api/analytics/links/${ID}`, undefined, 'Link not found'],
    ['POST', '/api/debug/simulate', { linkId: ID }, 'Link not found'],
  ])('%s %s answers 404 when it does not exist', async (method, url, payload, message) => {
    await expectError(method, url, payload, 404, message);
  });

  it('DELETE of a template that does not exist answers 404', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ count: '0' }] });

    await expectError('DELETE', `/api/templates/${ID}`, undefined, 404, 'Template not found');
  });

  it.each([
    [`/api/links/${ID}`, 'No updates provided'],
    [`/api/templates/${ID}`, 'No updates provided'],
    [`/api/webhooks/${ID}`, 'No fields to update'],
  ])('PUT %s with nothing to change answers 400', async (url, message) => {
    mockQuery.mockResolvedValue({ rows: [{ id: ID }] });

    await expectError('PUT', url, {}, 400, message);
    expect(mockQuery.mock.calls.filter(([sql]) => /^\s*UPDATE/.test(sql))).toEqual([]);
  });

  it('DELETE of a template that has links answers 409 and keeps the template', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ count: '2' }] });

    await expectError(
      'DELETE',
      `/api/templates/${ID}`,
      undefined,
      409,
      'Cannot delete template that has links assigned to it. Please reassign or delete the links first.'
    );
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('a database failure still answers 500', async () => {
    mockQuery.mockRejectedValue(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }));

    const res = await app.inject({ method: 'GET', url: '/api/links' });

    expect(res.statusCode).toBe(500);
  });

  it("an application's own error handler still receives a ZodError", async () => {
    const own = Fastify();
    let received: unknown;
    own.setErrorHandler((error, _request, reply) => {
      received = error;
      return reply.status(422).send({ invalid: true });
    });
    await own.register(linkRoutes);

    const res = await own.inject({ method: 'POST', url: '/api/links', payload: {} });

    expect(res.statusCode).toBe(422);
    expect(received).toBeInstanceOf(ZodError);
    await own.close();
  });
});
