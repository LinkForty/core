import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { REDIS_CACHE_TIMEOUT_MS, withDeadline } from './redis-deadline.js';

const never = () => new Promise<never>(() => {});

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('withDeadline', () => {
  it('resolves the value and clears the timer when the work finishes in time', async () => {
    await expect(withDeadline(async () => 'value')).resolves.toEqual({ ok: true, value: 'value' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reports a rejection and clears the timer', async () => {
    const error = new Error('down');
    await expect(withDeadline(() => Promise.reject(error))).resolves.toEqual({ ok: false, timedOut: false, error });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reports a synchronous throw as a rejection', async () => {
    const client = {} as { get(key: string): Promise<string> };
    await expect(withDeadline(() => client.get('key'))).resolves.toEqual({
      ok: false,
      timedOut: false,
      error: expect.any(TypeError),
    });
  });

  it('gives up at the deadline when the work never settles', async () => {
    const settled = vi.fn();
    const result = withDeadline(never);
    void result.then(settled);

    await vi.advanceTimersByTimeAsync(REDIS_CACHE_TIMEOUT_MS - 1);
    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledWith({ ok: false, timedOut: true });
  });

  it('leaves no unhandled rejection when the work rejects after the deadline', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      let reject!: (error: Error) => void;
      const result = withDeadline(() => new Promise((_resolve, r) => { reject = r; }));
      await vi.advanceTimersByTimeAsync(REDIS_CACHE_TIMEOUT_MS);
      await expect(result).resolves.toEqual({ ok: false, timedOut: true });

      reject(new Error('late'));
      vi.useRealTimers();
      await new Promise((r) => setTimeout(r, 10));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});
