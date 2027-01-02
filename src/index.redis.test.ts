/**
 * createServer() with a Redis that is down, refuses the credentials, comes up
 * later, or works. The Redis client is real and talks to a small in-process
 * server; only the database is mocked.
 */
import { createServer as createTcpServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createServer } from './index.js';

const query = vi.fn();
vi.mock('./lib/database.js', () => ({
  SCHEMA_INIT_LOCK_KEY: 0,
  db: { query: (...args: unknown[]) => query(...args) },
  initializeDatabase: vi.fn(async () => undefined),
}));

const LINK = {
  id: '00000000-0000-0000-0000-0000000000aa',
  short_code: 'abc123',
  original_url: 'https://example.com/landing',
  is_active: true,
  targeting_rules: null,
  org_settings: null,
};
const PASSWORD = 'pa55word';

let server: FastifyInstance | undefined;
let redis: FakeRedis | undefined;
let warnings: string[];

interface FakeRedis {
  port: number;
  commands: string[];
  connections: () => number;
  acceptSelect: () => void;
  stop: () => Promise<void>;
}

/** Speaks enough of the Redis protocol for the client to connect and cache. */
async function startRedis({ port = 0, authError = '', selectError = '', silent = false } = {}): Promise<FakeRedis> {
  const store = new Map<string, string>();
  const commands: string[] = [];
  const sockets = new Set<Socket>();
  let connections = 0;
  const bulk = (value: string | undefined) =>
    value === undefined ? '$-1\r\n' : `$${Buffer.byteLength(value)}\r\n${value}\r\n`;

  const reply = ([name, ...args]: string[]) => {
    commands.push(name.toLowerCase());
    switch (name.toLowerCase()) {
      case 'auth':
        return authError ? `-${authError}\r\n` : '+OK\r\n';
      case 'select':
        return selectError ? `-${selectError}\r\n` : '+OK\r\n';
      case 'info':
        return authError ? '-NOAUTH Authentication required.\r\n' : bulk('loading:0\r\n');
      case 'ping':
        return '+PONG\r\n';
      case 'get':
        return bulk(store.get(args[0]));
      case 'setex':
        store.set(args[0], args[2]);
        return '+OK\r\n';
      default:
        return '+OK\r\n';
    }
  };

  const tcp: Server = createTcpServer((socket) => {
    connections++;
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => undefined);
    let buffered = '';
    socket.on('data', (chunk) => {
      if (silent) return;
      buffered += chunk.toString('latin1');
      for (;;) {
        const header = /^\*(\d+)\r\n/.exec(buffered);
        if (!header) return;
        let at = header[0].length;
        const parts: string[] = [];
        for (let i = 0; i < Number(header[1]); i++) {
          const size = /^\$(\d+)\r\n/.exec(buffered.slice(at));
          if (!size) return;
          at += size[0].length;
          if (buffered.length < at + Number(size[1]) + 2) return;
          parts.push(buffered.slice(at, at + Number(size[1])));
          at += Number(size[1]) + 2;
        }
        buffered = buffered.slice(at);
        socket.write(reply(parts), 'latin1');
      }
    });
  });
  await new Promise<void>((resolve) => tcp.listen(port, '127.0.0.1', resolve));

  return {
    port: (tcp.address() as AddressInfo).port,
    commands,
    connections: () => connections,
    acceptSelect: () => {
      selectError = '';
    },
    stop: () =>
      new Promise((resolve) => {
        tcp.close(() => resolve());
        sockets.forEach((socket) => socket.destroy());
      }),
  };
}

/** A port nothing listens on. */
async function closedPort() {
  const { port, stop } = await startRedis();
  await stop();
  return port;
}

async function start(url: string) {
  const startedAt = performance.now();
  server = await createServer({
    redis: { url },
    // createServer() hands `logger` to Fastify unchanged, which also takes an object.
    logger: { level: 'warn', stream: { write: (line: string) => void warnings.push(line) } } as never,
  });
  return performance.now() - startedAt;
}

async function timed(url: string) {
  const startedAt = performance.now();
  const res = await server!.inject({ method: 'GET', url });
  return { res, elapsed: performance.now() - startedAt };
}

const messages = () => warnings.map((line) => JSON.parse(line).msg as string);
const outages = () => messages().filter((message) => message.includes('is not available'));

beforeEach(() => {
  warnings = [];
  query.mockReset();
  query.mockImplementation(async (sql: string) => {
    if (/webhooks/i.test(sql)) return { rows: [], rowCount: 0 };
    if (/FROM links l/i.test(sql)) return { rows: [LINK], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
});

afterEach(async () => {
  await new Promise((r) => setImmediate(r));
  await server?.close();
  server = undefined;
  await redis?.stop();
  redis = undefined;
});

describe('createServer when Redis is down', () => {
  it.each([
    { name: 'a closed port', host: '127.0.0.1', reason: 'ECONNREFUSED' },
    { name: 'a host name that does not resolve', host: 'redis.invalid', reason: 'ENOTFOUND|EAI_AGAIN' },
  ])('starts, answers from the database and closes promptly with $name', async ({ host, reason }) => {
    const port = await closedPort();

    expect(await start(`redis://user:${PASSWORD}@${host}:${port}`)).toBeLessThan(2000);
    expect(messages()).toEqual([
      expect.stringMatching(new RegExp(`^Redis at ${host}:${port} is not available \\((${reason})\\)`)),
    ]);

    const redirect = await timed('/abc123');
    expect(redirect.res.statusCode).toBe(302);
    expect(redirect.res.headers.location).toBe('https://example.com/landing');
    expect(redirect.elapsed).toBeLessThan(1000);

    const health = await timed('/health/ready');
    expect(health.res.statusCode).toBe(200);
    expect(health.res.json().checks).toEqual({ database: 'ok', redis: 'error' });
    expect(health.elapsed).toBeLessThan(1000);

    expect(outages()).toHaveLength(1);
    expect(warnings.join()).not.toContain(PASSWORD);

    const startedAt = performance.now();
    await server!.close();
    expect(performance.now() - startedAt).toBeLessThan(3000);
  });

  it('does not reconnect after closing', async () => {
    const port = await closedPort();
    await start(`redis://127.0.0.1:${port}`);
    await timed('/abc123');
    await timed('/health/ready');
    await server!.close();

    redis = await startRedis({ port });
    // Longer than the client's longest pause between attempts.
    await new Promise((r) => setTimeout(r, 2500));
    expect(redis.connections()).toBe(0);
  });

  it('caches once Redis comes up, and warns again about the next outage', async () => {
    const port = await closedPort();
    await start(`redis://127.0.0.1:${port}`);
    await timed('/abc123');

    redis = await startRedis({ port });
    await vi.waitFor(() => expect(server!.redis.status).toBe('ready'), { timeout: 4000 });
    await timed('/abc123');
    await vi.waitFor(() => expect(redis!.commands).toContain('setex'));
    expect((await timed('/health/ready')).res.json().checks.redis).toBe('ok');
    expect(outages()).toHaveLength(1);

    await redis.stop();
    await vi.waitFor(() => expect(outages()).toHaveLength(2), { timeout: 4000 });
  }, 10_000);

  it('starts when Redis accepts the connection but never answers', async () => {
    redis = await startRedis({ silent: true });
    expect(await start(`redis://127.0.0.1:${redis.port}`)).toBeLessThan(2000);
    expect(messages()).toEqual([expect.stringContaining('not ready after 1000 ms')]);
  });
});

describe('createServer when Redis refuses the credentials', () => {
  it.each([
    { reply: 'WRONGPASS invalid username-password pair or user is disabled.', logged: 'WRONGPASS invalid username-password pair' },
    { reply: `ERR unknown command 'auth', with args beginning with: '${PASSWORD}' `, logged: "(ERR unknown command 'auth')" },
  ])('starts with one warning that leaves out the password: $logged', async ({ reply, logged }) => {
    redis = await startRedis({ authError: reply });
    expect(await start(`redis://:${PASSWORD}@127.0.0.1:${redis.port}`)).toBeLessThan(2000);
    expect(messages()).toEqual([expect.stringContaining(logged)]);
    expect(warnings.join()).not.toContain(PASSWORD);
  });
});

describe('createServer when Redis refuses the database number', () => {
  it('runs without the cache instead of using database 0', async () => {
    redis = await startRedis({ selectError: 'ERR DB index is out of range' });
    expect(await start(`redis://127.0.0.1:${redis.port}/99`)).toBeLessThan(2000);
    expect(outages()).toEqual([expect.stringContaining('(ERR DB index is out of range)')]);

    const { res } = await timed('/abc123');
    expect(res.headers.location).toBe('https://example.com/landing');
    expect((await timed('/health/ready')).res.json().checks.redis).toBe('error');
    expect(redis.commands).not.toContain('get');
    expect(redis.commands).not.toContain('setex');
    expect(redis.connections()).toBe(1);
    expect(outages()).toHaveLength(1);
  });

  it('gives the reason when Redis comes up after the server', async () => {
    const port = await closedPort();
    await start(`redis://127.0.0.1:${port}/99`);
    redis = await startRedis({ port, selectError: 'ERR DB index is out of range' });
    await vi.waitFor(() => expect(outages()).toHaveLength(2), { timeout: 4000 });
    expect(outages()[1]).toContain('(ERR DB index is out of range)');
  });

  it.each([
    'ERR max number of clients reached',
    'BUSY Redis is busy running a script. You can only call SCRIPT KILL or SHUTDOWN NOSAVE.',
    'ERR some other refusal',
  ])('caches again once a temporary refusal has passed: %s', async (selectError) => {
    redis = await startRedis({ selectError });
    await start(`redis://127.0.0.1:${redis.port}/1`);
    await timed('/abc123');
    expect(redis.commands).not.toContain('get');

    redis.acceptSelect();
    await vi.waitFor(() => expect(server!.redis.status).toBe('ready'), { timeout: 4000 });
    await timed('/abc123');
    await vi.waitFor(() => expect(redis!.commands).toContain('setex'));
    expect(outages()).toEqual([expect.stringContaining(selectError)]);
  });

  it('keeps reconnecting when the refusal is about a missing password', async () => {
    const noAuth = 'NOAUTH Authentication required.';
    redis = await startRedis({ authError: noAuth, selectError: noAuth });
    await start(`redis://127.0.0.1:${redis.port}/1`);
    expect(outages()).toEqual([expect.stringContaining(noAuth)]);
    expect(redis.connections()).toBeGreaterThan(1);
  });
});

describe('createServer with a mistyped Redis URL', () => {
  it('leaves the password out of the log', async () => {
    await start(`redis//:${PASSWORD}@127.0.0.1:6379`);
    expect(messages()).toEqual([expect.stringMatching(/^Redis at the configured socket is not available \(\w+\)/)]);
    expect(warnings.join()).not.toContain(PASSWORD);
  });
});

describe('createServer with a working Redis', () => {
  it('is connected when createServer resolves, logs nothing, and serves from the cache', async () => {
    redis = await startRedis();
    await start(`redis://127.0.0.1:${redis.port}`);
    expect(server!.redis.status).toBe('ready');

    await timed('/abc123');
    await vi.waitFor(() => expect(redis!.commands).toContain('setex'));
    const lookups = () => query.mock.calls.filter(([sql]) => /FROM links l/i.test(sql)).length;
    const before = lookups();
    expect((await timed('/abc123')).res.headers.location).toBe('https://example.com/landing');
    expect(lookups()).toBe(before);
    expect(messages()).toEqual([]);

    await server!.close();
    expect(redis.commands).toContain('quit');
  });
});
