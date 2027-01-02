import { z } from 'zod';

const uuidSchema = z.string().uuid();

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

export function isUuid(value: unknown): value is string {
  return uuidSchema.safeParse(value).success;
}

/**
 * Checks the ID in a request path. Nothing has a malformed ID, so one throws
 * the same 404 as an ID that isn't in the database.
 */
export function requirePathId(id: string, notFoundMessage: string): void {
  if (!isUuid(id)) throw httpError(404, notFoundMessage);
}

/** Checks the optional `userId` query parameter. A malformed one throws a 400. */
export function requireValidUserId(userId: unknown): void {
  if (userId && !isUuid(userId)) throw httpError(400, 'userId must be a UUID');
}
