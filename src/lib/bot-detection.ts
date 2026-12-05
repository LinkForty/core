import { isbot } from 'isbot';
import { isEmailScanner } from './scanner-detection.js';

/**
 * Bot classification for click ingestion.
 *
 * A click's "is this a real human?" quality is determined by the request that
 * created it, so it's classified here at write time and persisted on the
 * click_events row. Downstream analytics simply read the stored flag — they
 * never re-detect (the raw request signals aren't available at read time).
 *
 * Signals, in order of authority:
 *   1. edge  — a trusted upstream (reverse proxy / CDN bot management) already
 *              classified this request as a bot. Only honored when the caller
 *              opts in (the header must come from a trusted proxy, not the
 *              client). Highest confidence.
 *   2. method — HEAD / OPTIONS requests are link probes/prefetch, never a human
 *              opening a link.
 *   3. ua    — the `isbot` user-agent database (crawlers, scrapers, monitors).
 *              Skipped for SDK requests: an SDK's user agent is the app's HTTP
 *              library (`okhttp/…` on Android), which `isbot` lists as a client
 *              library, and it says nothing about who opened the link.
 *   4. forged_ua — an iPhone, iPad or iPod user agent whose WebKit version no
 *              real iOS browser sends (see isForgedIosUserAgent). Skipped for
 *              SDK requests.
 *   5. email_scanner — a desktop browser user agent from a cloud provider's
 *              network: a mail security service opening every link in a
 *              delivered message (lib/scanner-detection.ts). Only active when
 *              the instance supplies an ASN database. Skipped for SDK requests.
 */
export type BotReason = 'edge' | 'method' | 'ua' | 'forged_ua' | 'email_scanner';

export interface BotClassification {
  isBot: boolean;
  reason: BotReason | null;
}

const NON_HUMAN_METHODS = new Set(['HEAD', 'OPTIONS']);

/**
 * The lowest WebKit major version a real browser on iOS 12 or later reports.
 *
 * Every browser on iOS runs the system WebKit, and since iOS 11.3 its user
 * agent has reported `AppleWebKit/605.1.15` whatever the actual engine
 * version: Safari, Chrome, Firefox and in-app browsers alike. A user agent
 * that claims iOS 12 or later with an older WebKit was written by hand.
 */
export const IOS_MIN_WEBKIT_MAJOR = 605;

const IOS_DEVICE = /\b(iPhone|iPad|iPod)\b/;
const IOS_MAJOR = /\bOS (\d+)_/;
const WEBKIT_MAJOR = /\bAppleWebKit\/(\d+)/;

/**
 * Whether a user agent claims to be a browser on iOS 12 or later but reports
 * a WebKit version older than any such browser sends.
 *
 * Only versions below IOS_MIN_WEBKIT_MAJOR count. A newer WebKit (605.1.16,
 * 606, …) is always treated as genuine, so the rule keeps working if Apple
 * ever changes the reported version: it relies only on that version never
 * going down. iPadOS in desktop mode reports a Macintosh user agent and is
 * never matched.
 */
export function isForgedIosUserAgent(userAgent: string | undefined): boolean {
  if (!userAgent || !IOS_DEVICE.test(userAgent)) return false;
  const os = IOS_MAJOR.exec(userAgent);
  const webkit = WEBKIT_MAJOR.exec(userAgent);
  if (!os || !webkit) return false;
  const osMajor = Number(os[1]);
  const webkitMajor = Number(webkit[1]);
  if (!Number.isFinite(osMajor) || !Number.isFinite(webkitMajor)) return false;
  return osMajor >= 12 && webkitMajor < IOS_MIN_WEBKIT_MAJOR;
}

export function classifyBot(
  userAgent: string | undefined,
  method: string | undefined,
  edgeIsBot?: boolean,
  sdkRequest?: boolean,
  ip?: string
): BotClassification {
  if (edgeIsBot === true) return { isBot: true, reason: 'edge' };
  if (method && NON_HUMAN_METHODS.has(method.toUpperCase())) return { isBot: true, reason: 'method' };
  if (!sdkRequest && isbot(userAgent ?? '')) return { isBot: true, reason: 'ua' };
  if (!sdkRequest && isForgedIosUserAgent(userAgent)) return { isBot: true, reason: 'forged_ua' };
  if (!sdkRequest && isEmailScanner(userAgent, ip)) return { isBot: true, reason: 'email_scanner' };
  return { isBot: false, reason: null };
}

/**
 * Whether a request comes from a LinkForty SDK, which names itself in the
 * `X-LinkForty-SDK` header (`android/1.4.0`, `react-native/1.6.2`) on every request.
 */
export function isSdkRequest(headers: Record<string, string | string[] | undefined>): boolean {
  const value = headers['x-linkforty-sdk'];
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === 'string' && first.trim() !== '';
}

/**
 * Resolve the optional edge bot signal from request headers. Only trusted when
 * `TRUST_EDGE_BOT_HEADER=true` — otherwise a client could set the header to
 * mark its own clicks as bots. Deployments behind a proxy that authoritatively
 * sets (and strips client-supplied copies of) `x-lf-bot` can enable it.
 */
export function edgeBotSignal(headerValue: string | string[] | undefined): boolean | undefined {
  if (process.env.TRUST_EDGE_BOT_HEADER !== 'true') return undefined;
  const v = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (v === undefined) return undefined;
  return v === '1' || v.toLowerCase() === 'true';
}
