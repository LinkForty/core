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

  it.each<[Method, string, object | undefined, string]>([
    ['GET', '/api/links/abc', undefined, 'Link not found'],
    ['PUT', '/api/links/abc', { title: 'New' }, 'Link not found'],
    ['POST', '/api/links/abc/duplicate', undefined, 'Link not found'],
    ['DELETE', '/api/links/abc', undefined, 'Link not found'],
    ['GET', '/api/templates/abc', undefined, 'Template not found'],
    ['PUT', '/api/templates/abc', { name: 'New' }, 'Template not found'],
    ['PUT', '/api/templates/abc/set-default', undefined, 'Template not found'],
    ['DELETE', '/api/templates/abc', undefined, 'Template not found'],
    ['GET', '/api/webhooks/abc', undefined, 'Webhook not found'],
    ['PUT', '/api/webhooks/abc', { name: 'New' }, 'Webhook not found'],
    ['DELETE', '/api/webhooks/abc', undefined, 'Webhook not found'],
    ['POST', '/api/webhooks/abc/test', undefined, 'Webhook not found'],
    ['GET', '/api/analytics/links/abc', undefined, 'Link not found'],
  ])('%s %s with a malformed ID answers 404 and queries nothing', async (method, url, payload, message) => {
    await expectError(method, url, payload, 404, message);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it.each<[Method, string, object | undefined]>([
    ['GET', '/api/links', undefined],
    ['GET', `/api/links/${ID}`, undefined],
    ['PUT', `/api/links/${ID}`, { title: 'New' }],
    ['POST', `/api/links/${ID}/duplicate`, undefined],
    ['DELETE', `/api/links/${ID}`, undefined],
    ['GET', '/api/templates', undefined],
    ['GET', `/api/templates/${ID}`, undefined],
    ['PUT', `/api/templates/${ID}`, { name: 'New' }],
    ['PUT', `/api/templates/${ID}/set-default`, undefined],
    ['DELETE', `/api/templates/${ID}`, undefined],
    ['GET', '/api/webhooks', undefined],
    ['GET', `/api/webhooks/${ID}`, undefined],
    ['PUT', `/api/webhooks/${ID}`, { name: 'New' }],
    ['DELETE', `/api/webhooks/${ID}`, undefined],
    ['POST', `/api/webhooks/${ID}/test`, undefined],
    ['GET', '/api/analytics/overview', undefined],
    ['GET', `/api/analytics/links/${ID}`, undefined],
  ])('%s %s with a malformed userId answers 400 and queries nothing', async (method, url, payload) => {
    await expectError(method, `${url}?userId=abc`, payload, 400, 'userId must be a UUID');
    expect(mockQuery).not.toHaveBeenCalled();
  });

  describe.each<[Method, string, RegExp]>([
    ['POST', '/api/links', /^\s*INSERT INTO links/],
    ['PUT', `/api/links/${ID}`, /^\s*UPDATE links/],
  ])('%s %s', (method, url, write) => {
    const body = { originalUrl: 'https://example.com', templateId: ID };

    function failWrite(constraint: string) {
      mockQuery.mockImplementation(async (sql: string) => {
        if (write.test(sql)) {
          throw Object.assign(new Error(`violates foreign key constraint "${constraint}"`), { code: '23503', constraint });
        }
        return { rows: [] };
      });
    }

    it('answers 400 when the template does not exist', async () => {
      failWrite('links_template_id_fkey');

      await expectError(method, url, body, 400, 'Template not found');
    });

    it('still answers 500 when another foreign key fails', async () => {
      failWrite('links_organization_id_fkey');

      const res = await app.inject({ method, url, payload: body });

      expect(res.statusCode).toBe(500);
    });

    it.each([
      ['title', 255],
      ['appScheme', 255],
      ['customCode', 20],
      ['ogTitle', 255],
      ['ogType', 50],
    ])('answers 400 when %s is over %i characters, and queries nothing', async (field, max) => {
      const send = (length: number) =>
        app.inject({ method, url, payload: { originalUrl: 'https://example.com', [field]: 'a'.repeat(length) } });

      const res = await send(max + 1);
      expect(res.statusCode).toBe(400);
      expect(JSON.parse(res.json().message)).toMatchObject([{ path: [field], code: 'too_big', maximum: max }]);
      expect(mockQuery).not.toHaveBeenCalled();

      await send(max);
      expect(mockQuery).toHaveBeenCalled();
    });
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
