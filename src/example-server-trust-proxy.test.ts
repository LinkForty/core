import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Both example servers read TRUST_PROXY. The value 1 prints one line at startup
 * that says what it does and what to set; no value changes what it is read as.
 */

const { createServer, core } = vi.hoisted(() => {
  const createServer = vi.fn();
  return {
    createServer,
    core: { createServer, loadConfig: () => ({ config: {} }), ConfigError: class ConfigError extends Error {} },
  };
});

vi.mock('@linkforty/core', () => core);
vi.mock('./index.js', () => core);
// The development server loads .env, which must not decide these tests.
vi.mock('dotenv/config', () => ({}));

// Paths are kept in variables because the examples are outside the TypeScript rootDir.
describe.each(['../examples/basic-server.ts', '../examples/dev-server.ts'])('TRUST_PROXY in %s', (examplePath) => {
  const listen = vi.fn();
  const warn = vi.fn();

  beforeEach(() => {
    listen.mockResolvedValue('http://0.0.0.0:3000');
    createServer.mockResolvedValue({ listen, server: { address: () => ({ port: 3000 }) } });
    vi.spyOn(console, 'warn').mockImplementation(warn);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.resetAllMocks();
    vi.resetModules();
  });

  async function startWith(value: string | undefined) {
    // Stubbed first, so that deleting it is undone after the test as well.
    vi.stubEnv('TRUST_PROXY', value ?? '');
    if (value === undefined) delete process.env.TRUST_PROXY;
    await import(examplePath);
    await vi.waitFor(() => expect(listen).toHaveBeenCalledTimes(1));
    return createServer.mock.calls[0][0].trustProxy;
  }

  it('prints one line for 1 and still trusts every address', async () => {
    expect(await startWith('1')).toBe(true);

    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(line).not.toContain('\n');
    expect(line).toContain('TRUST_PROXY=1 trusts every address in X-Forwarded-For today');
    expect(line).toContain('a later major version will trust only the last one');
    expect(line).toContain('add one address, nothing has to change');
    expect(line).toContain('set TRUST_PROXY to that number now');
    expect(line).toContain('set TRUST_PROXY=true');
  });

  it.each([
    [undefined, undefined],
    ['', undefined],
    ['true', true],
    ['TRUE', true],
    ['0', 0],
    ['2', 2],
    ['01', 1],
    ['abc', undefined],
  ])('reads %j as %j without a message', async (value, expected) => {
    expect(await startWith(value)).toBe(expected);
    expect(warn).not.toHaveBeenCalled();
  });
});
