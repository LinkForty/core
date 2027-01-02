import Fastify, { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import type { FastifyRedis } from '@fastify/redis';
import { Redis } from 'ioredis';
import { initializeDatabase, DatabaseOptions } from './lib/database.js';
import { redirectRoutes, type RedirectRouteOptions } from './routes/redirect.js';
import { linkRoutes } from './routes/links.js';
import { analyticsRoutes } from './routes/analytics.js';
import { sdkRoutes, type SdkRouteOptions } from './routes/sdk.js';
import { webhookRoutes } from './routes/webhooks.js';
import { templateRoutes } from './routes/templates.js';
import { qrRoutes } from './routes/qr.js';
import { wellKnownRoutes } from './routes/well-known.js';
import { healthRoutes } from './routes/health.js';
import type { LinkFortyConfig } from './lib/config.js';
import { configureScannerDetection, loadScannerDetection, type AsnLookup } from './lib/scanner-detection.js';

/**
 * Configuration options for creating a LinkForty server instance.
 */
export interface ServerOptions {
  database?: DatabaseOptions;
  redis?: {
    url: string;
  };
  cors?: {
    origin: string | string[];
  };
  logger?: boolean;
  /** When true or a number (proxy hop count), Fastify trusts X-Forwarded-For so request.ip is the real client IP. Set when behind a reverse proxy. */
  trustProxy?: boolean | number;
  /** Options for the redirect routes: abuse-report link, launchpad page hooks. */
  redirect?: RedirectRouteOptions;
  /** Options for the SDK routes: install match scoping. */
  sdk?: SdkRouteOptions;
  /**
   * Click classification options. All optional: with none of them the email
   * security scanner rule (lib/scanner-detection.ts) is off and everything else
   * works as usual.
   */
  botDetection?: {
    /**
     * Your own IP-to-ASN source: an in-house table, any database format, or API
     * results kept in memory (it is synchronous). Takes precedence over
     * `asnDatabasePath`. If it throws, the click counts as not a scanner.
     */
    asnLookup?: AsnLookup;
    /**
     * Path to an ASN database in MMDB format, such as DB-IP's IP to ASN Lite. A
     * file that can't be opened is logged and the rule stays off.
     */
    asnDatabasePath?: string;
  };
  /**
   * The instance's settings from linkforty.config.json, as loadConfig() returns
   * them. Options passed in code take precedence over the file.
   */
  config?: LinkFortyConfig;
}

/** How long startup waits for Redis before carrying on without it. */
const REDIS_STARTUP_TIMEOUT_MS = 1000;

/**
 * Add the Redis client as `fastify.redis`, waiting a short time for it to be
 * ready. Redis is an optional cache, so one that can't be reached, or refuses the
 * credentials, is logged and doesn't stop the server: the client keeps
 * reconnecting, and caching starts once it succeeds. A Redis that doesn't have
 * the database number in the URL is not used at all.
 */
async function connectRedis(fastify: FastifyInstance, url: string): Promise<void> {
  const client = new Redis(url);
  const { host, port, path } = client.options;
  // The path isn't logged: a mistyped URL is read as one, password included.
  const address = path ? 'the configured socket' : `${host}:${port}`;

  // One warning per outage, not one per reconnect attempt.
  let warned = false;
  const warn = (reason: string) => {
    if (warned) return;
    warned = true;
    fastify.log.warn(`Redis at ${address} is not available (${reason}), continuing without the cache`);
  };

  client.on('ready', () => {
    warned = false;
  });
  client.on('error', (error: NodeJS.ErrnoException & { command?: { name: string } }) => {
    // After a refused SELECT the client would go on with database 0, where the
    // keys can belong to another instance, so the connection is dropped. Only a
    // database number that can't work is final: other refusals, such as too many
    // clients or a busy script, can pass, so the client reconnects.
    if (error.command?.name === 'select') {
      const final = /DB index|cluster mode/i.test(error.message);
      client.disconnect(!final);
      // Logged even during an outage, because the client doesn't try again.
      if (final) warned = false;
    }
    // Only text goes to the log, because the error object of a refused AUTH holds
    // the password. So does the message when Redis doesn't know the command: it
    // repeats the arguments.
    warn(error.code ?? error.message.replace(/,? with args beginning with:.*/s, ''));
  });

  fastify.decorate('redis', client as FastifyRedis);
  fastify.addHook('onClose', async () => {
    // While disconnected, quit() is queued behind other commands and can wait
    // through many reconnect attempts.
    if (client.status === 'ready') await client.quit();
    else client.disconnect();
  });

  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      warn(`not ready after ${REDIS_STARTUP_TIMEOUT_MS} ms`);
      resolve();
    }, REDIS_STARTUP_TIMEOUT_MS);
    client.once('ready', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/**
 * Create and configure a LinkForty Fastify server instance.
 *
 * Registers CORS, optional Redis, the database connection, and all built-in
 * route plugins. The returned instance is ready to call `listen()` on.
 *
 * @param options - Server configuration (database, Redis, CORS, logger).
 * @returns A configured Fastify instance with all routes registered.
 */
export async function createServer(options: ServerOptions = {}) {
  const fastify = Fastify({
    logger: options.logger !== undefined ? options.logger : true,
    trustProxy: options.trustProxy,
  });

  // CORS
  await fastify.register(cors, {
    origin: options.cors?.origin || '*',
  });

  // Redis (optional)
  if (options.redis?.url) {
    await connectRedis(fastify, options.redis.url);
  }

  // Database
  await initializeDatabase(options.database);

  // Email security scanner detection (optional). With no source configured this
  // leaves any lookup the host already set with configureScannerDetection() alone.
  const scannerAsns = options.config?.botDetection?.emailScannerAsns;
  if (options.botDetection?.asnLookup) {
    configureScannerDetection({ lookup: options.botDetection.asnLookup, asns: scannerAsns });
    fastify.log.info('Email scanner detection is on');
  } else if (options.botDetection?.asnDatabasePath) {
    const on = loadScannerDetection(options.botDetection.asnDatabasePath, {
      asns: scannerAsns,
      log: (message) => fastify.log.warn(message),
    });
    if (on) fastify.log.info('Email scanner detection is on');
  }

  // Routes
  await fastify.register(healthRoutes);
  await fastify.register(wellKnownRoutes);
  await fastify.register(redirectRoutes, {
    ...options.redirect,
    notFoundDefaults: options.redirect?.notFoundDefaults ?? options.config?.notFound,
    launchpad: {
      ...options.redirect?.launchpad,
      defaults: options.redirect?.launchpad?.defaults ?? options.config?.launchpad,
    },
  });
  await fastify.register(linkRoutes);
  await fastify.register(analyticsRoutes);
  await fastify.register(sdkRoutes, options.sdk ?? {});
  await fastify.register(webhookRoutes);
  await fastify.register(templateRoutes);
  await fastify.register(qrRoutes);

  return fastify;
}

// Re-export utilities and types
export * from './lib/utils.js';
export * from './lib/client-ip.js';
export * from './lib/database.js';
export * from './lib/fingerprint.js';
export * from './lib/webhook.js';
export * from './lib/link-lookup.js';
export * from './lib/portable/index.js';
export * from './lib/link-safety.js';
export * from './lib/launchpad.js';
export * from './lib/not-found-page.js';
export * from './lib/config.js';
export * from './lib/event-emitter.js';
export * from './lib/scanner-detection.js';
export * from './types/index.js';
export type { RedirectRouteOptions } from './routes/redirect.js';
export type { PreviewRouteOptions } from './routes/preview.js';
export * from './lib/not-found-response.js';
export type { SdkRouteOptions, RecordedEvent } from './routes/sdk.js';
export { redirectRoutes, linkRoutes, analyticsRoutes, sdkRoutes, webhookRoutes, templateRoutes, qrRoutes, previewRoutes, debugRoutes, wellKnownRoutes, healthRoutes } from './routes/index.js';
