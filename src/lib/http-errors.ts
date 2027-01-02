import type { z } from 'zod';

/** An error Fastify answers with this status code and message. */
export function httpError(statusCode: number, message: string): Error & { statusCode: number } {
  return Object.assign(new Error(message), { statusCode });
}

/**
 * Validates a request body. An invalid one throws the schema's own `ZodError`
 * with status code 400, so an application's error handler can still tell it is
 * a `ZodError`.
 */
export function parseRequest<S extends z.ZodTypeAny>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw Object.assign(result.error, { statusCode: 400 });
  }
  return result.data;
}
