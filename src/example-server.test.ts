import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * examples/basic-server.ts, the file both Docker images run, ends the process
 * when the server can't start, so a process manager sees the failure.
 */

const listen = vi.fn();

vi.mock('@linkforty/core', () => ({
  // The example reads the bound port from server.address() once listen resolves.
  createServer: async () => ({ listen, server: { address: () => ({ port: 4321 }) } }),
  loadConfig: () => ({ config: {} }),
  ConfigError: class ConfigError extends Error {},
}));

// Kept in a variable because the example is outside the TypeScript rootDir.
const examplePath = '../examples/basic-server.ts';

describe('example server', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('prints the error and exits with code 1 when it cannot listen', async () => {
    const failure = new Error('listen EADDRINUSE: address already in use');
    listen.mockRejectedValueOnce(failure);
    const logError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);

    await import(examplePath);

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
    expect(logError).toHaveBeenCalledWith(failure);
  });

  it('keeps running once it listens', async () => {
    listen.mockResolvedValueOnce('http://0.0.0.0:3000');
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);

    await import(examplePath);

    await vi.waitFor(() => expect(log).toHaveBeenCalledWith(expect.stringContaining('server running on http://localhost:4321')));
    expect(exit).not.toHaveBeenCalled();
  });
});
