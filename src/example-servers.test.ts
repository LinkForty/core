/**
 * The example servers turn TRUST_PROXY into the trustProxy option.
 *
 * Each server's file is run with createServer mocked, and the option it passes
 * goes into a real Fastify, so what is checked is the address a request gets.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify from 'fastify';

const createServer = vi.fn();
const core = () => ({
  createServer,
  loadConfig: () => ({ config: {}, path: null }),
  ConfigError: class extends Error {},
});
vi.mock('@linkforty/core', () => core());
vi.mock('./index.js', () => core());
// The development server reads .env, which must not decide these results.
vi.mock('dotenv/config', () => ({}));

const PEER = '10.0.0.1';

async function clientIp(file: string, trustProxy: string | undefined, forwardedFor: string) {
  vi.stubEnv('TRUST_PROXY', trustProxy ?? '');
  if (trustProxy === undefined) delete process.env.TRUST_PROXY;
  await import(/* @vite-ignore */ file);
  expect(createServer).toHaveBeenCalledOnce();

  const app = Fastify({ trustProxy: createServer.mock.calls[0][0].trustProxy });
  app.get('/ip', async (request) => request.ip);
  const res = await app.inject({
    url: '/ip',
    remoteAddress: PEER,
    headers: { 'x-forwarded-for': forwardedFor },
  });
  await app.close();
  return res.body;
}

beforeEach(() => {
  vi.resetModules();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  createServer.mockReset();
  createServer.mockResolvedValue({
    listen: async () => undefined,
    server: { address: () => ({ port: 3000 }) },
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(['../examples/basic-server.ts', '../examples/dev-server.ts'])('TRUST_PROXY in %s', (file) => {
  const FORGED = '203.0.113.77';
  const VISITOR = '198.51.100.10';
  const CDN = '192.0.2.20';

  it('1 takes the address the only proxy added, not a forged one', async () => {
    expect(await clientIp(file, '1', `${FORGED}, ${VISITOR}`)).toBe(VISITOR);
  });

  it('1 takes the address the only proxy added when the visitor sends none', async () => {
    expect(await clientIp(file, '1', VISITOR)).toBe(VISITOR);
  });

  it('2 takes the address the outer of two proxies added', async () => {
    expect(await clientIp(file, '2', `${FORGED}, ${VISITOR}, ${CDN}`)).toBe(VISITOR);
  });

  it.each(['true', 'TRUE'])('%s takes the left-most address', async (value) => {
    expect(await clientIp(file, value, `${VISITOR}, ${CDN}`)).toBe(VISITOR);
  });

  it('ignores the header when unset', async () => {
    expect(await clientIp(file, undefined, VISITOR)).toBe(PEER);
  });
});
