import { nanoid } from 'nanoid';
import geoip from 'geoip-lite';
import UAParser from 'ua-parser-js';

/**
 * Generate a URL-safe random short code using nanoid.
 *
 * @param length - Number of characters in the generated code. Defaults to 8.
 * @returns A random URL-safe string of the specified length.
 */
export function generateShortCode(length: number = 8): string {
  return nanoid(length);
}

/**
 * Parse a User-Agent string into structured device and browser information.
 *
 * @param userAgent - Raw User-Agent header value from an HTTP request.
 * @returns An object containing `deviceType`, `platform`, `platformVersion`, and `browser`.
 */
export function parseUserAgent(userAgent: string) {
  const parser = new UAParser(userAgent);
  const result = parser.getResult();

  return {
    deviceType: result.device.type || 'desktop',
    platform: result.os.name || 'unknown',
    platformVersion: result.os.version || undefined,
    browser: result.browser.name || 'unknown',
  };
}

// Country code to name mapping (common countries)
const COUNTRY_NAMES: Record<string, string> = {
  US: 'United States',
  GB: 'United Kingdom',
  CA: 'Canada',
  AU: 'Australia',
  DE: 'Germany',
  FR: 'France',
  IT: 'Italy',
  ES: 'Spain',
  NL: 'Netherlands',
  SE: 'Sweden',
  NO: 'Norway',
  DK: 'Denmark',
  FI: 'Finland',
  PL: 'Poland',
  BR: 'Brazil',
  MX: 'Mexico',
  AR: 'Argentina',
  IN: 'India',
  CN: 'China',
  JP: 'Japan',
  KR: 'South Korea',
  SG: 'Singapore',
  MY: 'Malaysia',
  TH: 'Thailand',
  ID: 'Indonesia',
  PH: 'Philippines',
  VN: 'Vietnam',
  ZA: 'South Africa',
  EG: 'Egypt',
  NG: 'Nigeria',
  KE: 'Kenya',
  RU: 'Russia',
  TR: 'Turkey',
  AE: 'United Arab Emirates',
  SA: 'Saudi Arabia',
  IL: 'Israel',
  NZ: 'New Zealand',
  IE: 'Ireland',
  CH: 'Switzerland',
  AT: 'Austria',
  BE: 'Belgium',
  PT: 'Portugal',
  GR: 'Greece',
  CZ: 'Czech Republic',
  HU: 'Hungary',
  RO: 'Romania',
};

/**
 * Look up geographic location data for an IP address using geoip-lite.
 *
 * @param ip - IPv4 or IPv6 address to look up.
 * @returns An object with `countryCode`, `countryName`, `region`, `city`,
 *   `latitude`, `longitude`, and `timezone`. All fields are `null` when the
 *   IP address is not found in the GeoIP database.
 */
export function getLocationFromIP(ip: string) {
  const geo = geoip.lookup(ip);

  if (!geo) {
    return {
      countryCode: null,
      countryName: null,
      region: null,
      city: null,
      latitude: null,
      longitude: null,
      timezone: null,
    };
  }

  return {
    countryCode: geo.country,
    countryName: COUNTRY_NAMES[geo.country] || geo.country,
    region: geo.region,
    city: geo.city,
    latitude: geo.ll?.[0] || null,
    longitude: geo.ll?.[1] || null,
    timezone: geo.timezone,
  };
}

/**
 * Append UTM tracking parameters to a URL.
 *
 * Each key in `utmParameters` is prefixed with `utm_` before being added as a
 * query parameter (e.g., `{ source: 'email' }` → `?utm_source=email`).
 * Empty values are skipped.
 *
 * @param originalUrl - The destination URL to append parameters to.
 * @param utmParameters - Optional map of UTM parameter names (without the `utm_` prefix) to values.
 * @returns The URL string with UTM parameters appended.
 */
export function buildRedirectUrl(
  originalUrl: string | null | undefined,
  utmParameters?: Record<string, string>
): string | null {
  if (!originalUrl) return null;

  try {
    const url = new URL(originalUrl);

    if (utmParameters) {
      Object.entries(utmParameters).forEach(([key, value]) => {
        if (value) {
          url.searchParams.set(`utm_${key}`, value);
        }
      });
    }

    return url.toString();
  } catch {
    // If URL is invalid, return it as-is rather than crashing
    return originalUrl;
  }
}

/** UTM keys that have a matching column on `click_events`. */
const CLICK_UTM_KEYS = ['source', 'medium', 'campaign'] as const;

type ClickUtmKey = (typeof CLICK_UTM_KEYS)[number];

/** Trimmed string, or undefined for blanks and non-strings (e.g. a repeated query param arriving as an array). */
function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

/** A link's `utm_parameters` when it is an object. It is raw JSONB, so it can also be null, an array or a scalar. */
function configuredUtms(
  linkUtmParameters: Record<string, string> | null | undefined
): Record<string, string> | undefined {
  return linkUtmParameters && typeof linkUtmParameters === 'object' && !Array.isArray(linkUtmParameters)
    ? linkUtmParameters
    : undefined;
}

/**
 * Resolve the UTM values to persist on a click row.
 *
 * Two sources can supply a UTM: the inbound query string on the short-link
 * request, and the UTMs configured on the link itself (`links.utm_parameters`,
 * which `buildRedirectUrl` appends to the *destination* URL). Historically only
 * the inbound query string was recorded, so a link whose UTMs live in link
 * settings wrote NULLs and never appeared in campaign analytics — the value
 * reached the landing page but never the click row.
 *
 * Inbound wins, per key. A value a sharer put on the short URL is more specific
 * than the link's static configuration — an ad platform appending a per-ad
 * campaign id, say — and letting configuration overwrite it would destroy the
 * finer signal. Keys resolve independently, so a link that configures only
 * `source` still records an inbound `campaign`.
 *
 * Blank and whitespace-only values on either side are treated as absent and
 * resolve to `undefined`, never `''`: campaign analytics filters on
 * `IS NOT NULL AND <> ''` but groups on the raw value, so an empty string would
 * surface as a blank-labelled row. Values are stored trimmed so that ` ig` and
 * `ig` don't split into two entries in the UTM library.
 *
 * `content` and `term` are ignored — `click_events` has no column for them.
 */
export function resolveClickUtms(
  query: Record<string, string | undefined> | undefined,
  linkUtmParameters: Record<string, string> | null | undefined
): { utmSource?: string; utmMedium?: string; utmCampaign?: string } {
  const configured = configuredUtms(linkUtmParameters);

  const pick = (key: ClickUtmKey): string | undefined =>
    nonEmptyString(query?.[`utm_${key}`]) ?? nonEmptyString(configured?.[key]);

  return {
    utmSource: pick('source'),
    utmMedium: pick('medium'),
    utmCampaign: pick('campaign'),
  };
}

/**
 * The UTMs a click event carries: the link's own, with source, medium and
 * campaign exactly as `resolveClickUtms` resolved them for the click row, and
 * left out when they resolved to nothing. `term`, `content` and any other key
 * stay as the link has them.
 *
 * Returns a new object, because the redirect URL is built from the link's.
 * `undefined` when the link has no UTM object and nothing resolved.
 */
export function clickEventUtms(
  linkUtmParameters: Record<string, string> | null | undefined,
  { utmSource, utmMedium, utmCampaign }: ReturnType<typeof resolveClickUtms>
): Record<string, string> | undefined {
  const configured = configuredUtms(linkUtmParameters);
  if (!configured && !utmSource && !utmMedium && !utmCampaign) return undefined;

  const utms = { ...configured };
  const resolved: Record<ClickUtmKey, string | undefined> = {
    source: utmSource,
    medium: utmMedium,
    campaign: utmCampaign,
  };
  for (const key of CLICK_UTM_KEYS) {
    const value = resolved[key];
    if (value === undefined) delete utms[key];
    else utms[key] = value;
  }
  return utms;
}

/**
 * Detect the device platform from a User-Agent string.
 *
 * Uses simple substring matching to identify iOS and Android devices.
 * Anything that does not match is classified as `'web'`.
 *
 * @param userAgent - Raw User-Agent header value from an HTTP request.
 * @returns `'ios'`, `'android'`, or `'web'`.
 */
export function detectDevice(userAgent: string): 'ios' | 'android' | 'web' {
  const ua = userAgent.toLowerCase();

  if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('ipod')) {
    return 'ios';
  }

  if (ua.includes('android')) {
    return 'android';
  }

  return 'web';
}

/** Most parameters a single click will carry through. */
const LINK_PARAMS_MAX = 16;

/** Longest value kept; anything beyond this is truncated. */
const LINK_PARAM_MAX_VALUE_LEN = 256;

/**
 * The non-reserved query parameters on a redirect, to persist on the click row.
 *
 * A link can be shared with values on the URL — `?slug=titanic` — that the app
 * wants after a deferred install. Everything else about the click is recorded;
 * these were the one thing thrown away, which is why the base-path-plus-
 * parameters pattern that AppsFlyer and Branch both support did not work here.
 *
 * Reserved prefixes are dropped because they are *already* handled and would
 * otherwise be stored twice under a second name: `utm_*` lands in the utm_
 * columns, `fp_*` feeds the fingerprint, and `lf_click` is the correlation id
 * this redirect just put on the destination itself.
 *
 * Both caps exist because the input is a public URL that anyone can lengthen at
 * will, and this writes to the highest-volume table in the product. They bound
 * what a single click can cost. Truncation is silent by design — a too-long
 * value is a caller error, and failing the redirect over it would be worse than
 * storing a clipped one.
 *
 * Returns `{}` when nothing qualifies, which is the ordinary case.
 *
 * Downstream consumers may implement the same filtering for their own purposes.
 * The duplication is deliberate — this package is published to npm and cannot
 * depend on anything downstream — so keep the rule sets in step by hand.
 */
export function extractLinkParams(
  query: Record<string, unknown> | undefined
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!query || typeof query !== 'object') return out;

  for (const [key, value] of Object.entries(query)) {
    // A repeated parameter arrives as an array; skip rather than guess which
    // occurrence was meant.
    if (typeof value !== 'string' || value.length === 0) continue;

    const lower = key.toLowerCase();
    if (lower.startsWith('utm_') || lower.startsWith('fp_') || lower === 'lf_click') continue;

    out[key] =
      value.length > LINK_PARAM_MAX_VALUE_LEN ? value.slice(0, LINK_PARAM_MAX_VALUE_LEN) : value;

    if (Object.keys(out).length >= LINK_PARAMS_MAX) break;
  }

  return out;
}
