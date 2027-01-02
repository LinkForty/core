/** How long a request waits for one Redis call before carrying on without it. */
export const REDIS_CACHE_TIMEOUT_MS = 250;

export type DeadlineResult<T> =
  | { ok: true; value: T }
  | { ok: false; timedOut: true }
  | { ok: false; timedOut: false; error: unknown };

/**
 * Run a Redis call, giving up on it after `ms`. Never rejects.
 *
 * A `try` around the call is not enough to make Redis optional: it only helps
 * once the call rejects. While the connection is down the client queues commands
 * and retries for several seconds before rejecting them, and a connected server
 * that stops answering leaves them pending indefinitely.
 *
 * Giving up does not cancel the command: it can still reach Redis later.
 */
export async function withDeadline<T>(
  work: () => Promise<T>,
  ms = REDIS_CACHE_TIMEOUT_MS,
): Promise<DeadlineResult<T>> {
  // The async wrapper turns a synchronous throw from `work` into a rejection.
  const pending = (async () => work())();
  // The command can reject after the deadline, when nothing awaits it any more.
  pending.catch(() => {});

  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<DeadlineResult<T>>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, timedOut: true }), ms);
  });

  try {
    return await Promise.race([
      pending.then((value): DeadlineResult<T> => ({ ok: true, value })),
      deadline,
    ]);
  } catch (error) {
    return { ok: false, timedOut: false, error };
  } finally {
    clearTimeout(timer);
  }
}
