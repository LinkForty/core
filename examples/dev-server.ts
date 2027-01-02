/**
 * Development server, started by `npm run dev`. Runs the source in src/, so an
 * edit there restarts it without a build. Settings come from the environment
 * and from .env; a variable already set in the shell wins.
 */
import 'dotenv/config';
import type { AddressInfo } from 'node:net';
import { createServer, loadConfig, ConfigError } from '../src/index.js';

function getTrustProxy(): boolean | number | undefined {
  const v = process.env.TRUST_PROXY;
  if (v === undefined || v === '') return undefined;
  if (v === '1') {
    console.warn(
      'TRUST_PROXY=1 trusts every address in X-Forwarded-For today; a later major version will trust only the last one. ' +
        'If your proxies add one address, nothing has to change. ' +
        'If they add more, such as a CDN in front of nginx, set TRUST_PROXY to that number now. ' +
        'To keep trusting every address, set TRUST_PROXY=true.'
    );
    return true;
  }
  if (v.toLowerCase() === 'true') return true;
  const n = Number(v);
  if (!Number.isNaN(n) && n >= 0) return n;
  return undefined;
}

/** linkforty.config.json, if there is one. A broken file stops the server with the bad setting named. */
function readConfig() {
  try {
    const loaded = loadConfig();
    if (loaded.path) console.log(`Configuration: ${loaded.path}`);
    return loaded.config;
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`Invalid configuration — ${error.message}`);
      process.exit(1);
    }
    throw error;
  }
}

async function start() {
  const config = readConfig();
  const server = await createServer({
    config,
    database: {
      url: process.env.DATABASE_URL || 'postgresql://postgres:password@localhost:5432/linkforty',
    },
    // Only when set: the server doesn't start if it is given a Redis it can't reach.
    redis: process.env.REDIS_URL ? { url: process.env.REDIS_URL } : undefined,
    cors: {
      origin: process.env.CORS_ORIGIN || '*',
    },
    trustProxy: getTrustProxy(),
    botDetection: {
      asnDatabasePath: process.env.ASN_DB_PATH || undefined,
    },
  });

  await server.listen({
    port: Number(process.env.PORT) || 3000,
    host: '0.0.0.0',
  });

  const { port } = server.server.address() as AddressInfo;
  console.log(`LinkForty development server listening on http://localhost:${port}`);
}

start().catch((error) => {
  console.error(error);
  process.exit(1);
});
