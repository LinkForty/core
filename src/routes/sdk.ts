import { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { db } from '../lib/database.js';
import { resolveLinkScope, bareCodeOrderBy, bareCodeScopeFilter, linkCacheKey, isCacheableResolution } from '../lib/link-lookup.js';
import { withDeadline } from '../lib/redis-deadline.js';
import { getClientIp } from '../lib/client-ip.js';
import {
  recordInstallEvent,
  generateFingerprintHash,
  storeFingerprintForClick,
  type FingerprintData,
  type InstallMatchScope,
} from '../lib/fingerprint.js';
import { toDeepLinkPayload } from '../lib/deep-link-payload.js';
import { findWebhooksForLink, triggerWebhooks } from '../lib/webhook.js';
import { evaluateLinkSafety, createOwnerSuspensionSelect } from '../lib/link-safety.js';
import { parseUserAgent, getLocationFromIP, detectDevice, resolveClickUtms } from '../lib/utils.js';
import { emitClickEvent } from '../lib/event-emitter.js';
import { classifyBot, edgeBotSignal, isSdkRequest } from '../lib/bot-detection.js';

/** SDK name or version: cut to the 50 characters stored, never rejected. Empty → undefined. */
const sdkMetadataField = z
  .string()
  .optional()
  .transform((value) => value?.trim().slice(0, 50) || undefined);

/**
 * An event arrived for an install this server does not have. Put the install
 * back rather than refusing the event.
 *
 * The id lives in the app's own storage for the life of the install while our
 * copy may not, so a missing row is not a transient condition: every event
 * that device will ever send refers to an id we cannot resolve, and the SDKs
 * store the id once and never re-register, so refusing them means the app goes
 * silent forever with no way back. A row goes missing in ordinary operation —
 * a restore from an older backup, a manual cleanup, a build pointed at a fresh
 * database, an analytics retention job — and none of those are the device's
 * fault.
 *
 * The recovered row is deliberately thin. We know the device exists and which
 * SDK it runs; we do not know what brought it here, and we must not invent
 * that: `attribution_method` says `recovered` and there is no link, click or
 * confidence score, so nothing downstream can mistake it for a fresh
 * attributed install. The fingerprint is a marker rather than a hash — it can
 * never equal a real one, so it cannot match a click by accident.
 *
 * Creating a row from a client-supplied id adds no exposure that
 * `POST /api/sdk/v1/install` does not already have: that endpoint is
 * unauthenticated and creates an install row for anyone who calls it. The only
 * difference here is who chose the id, and a UUID the caller picked is still
 * only ever their own row.
 *
 * Returns the row, or null when a concurrent request already created it and we
 * lost the race but cannot read it back — the caller then answers 404 as
 * before, and the SDK's next event succeeds.
 */
async function recoverInstall(
  installId: string,
  sdkName?: string,
  sdkVersion?: string
): Promise<{ id: string; link_id: string | null } | null> {
  const inserted = await db.query(
    `INSERT INTO install_events
       (id, fingerprint_hash, attribution_method, installed_at, first_open_at, sdk_name, sdk_version)
     VALUES ($1, $2, 'recovered', NOW(), NOW(), $3, $4)
     ON CONFLICT (id) DO NOTHING
     RETURNING id, link_id`,
    [installId, `recovered:${installId}`, sdkName || null, sdkVersion || null]
  );
  if (inserted.rows[0]) return inserted.rows[0];

  // Lost the race with a concurrent event for the same install.
  const existing = await db.query(
    `SELECT id, link_id FROM install_events WHERE id = $1`,
    [installId]
  );
  return existing.rows[0] ?? null;
}

export interface SdkRouteOptions {
  /**
   * Narrow the clicks an install may be attributed to. A deployment serving
   * several apps resolves the installing app — typically from `appToken` — and
   * returns its organization, so the install can only match that app's links.
   * Return null to match against every click, which is also what happens when
   * the option is absent. Return `{ matchNothing: true }` to record the install
   * as organic, for an app the deployment cannot place. A throw is logged and
   * treated as `{ matchNothing: true }`.
   *
   * Also applied to link resolution: an SDK names its app in the
   * `X-LinkForty-App-Token` header, and a resolve for an app whose organization
   * this returns only answers with that organization's links. Any other result,
   * or a throw, leaves resolution unscoped: a short code is public, and resolves
   * without a token too.
   */
  resolveInstallScope?: (
    request: FastifyRequest,
    body: { appToken?: string }
  ) => Promise<InstallMatchScope | null> | InstallMatchScope | null;

  /**
   * Called once for each in-app event `POST /api/sdk/v1/event` stores, after
   * the row is written and before the response is sent; never for a repeat of
   * an event already stored. Lets a deployment act on the stored row, for
   * example to flag or enrich it. It runs on the request path, so keep it
   * quick. A throw is logged and ignored: the SDK's response is the same
   * whatever the hook does.
   */
  onEventRecorded?: (event: RecordedEvent) => Promise<void> | void;
}

/** An in-app event as `POST /api/sdk/v1/event` stored it. */
export interface RecordedEvent {
  /** The stored row's id (`in_app_events.id`). */
  eventId: string;
  installId: string;
  eventName: string;
  eventData: Record<string, unknown>;
  /** ISO 8601, as stored in `event_timestamp`. */
  eventTimestamp: string;
}

/**
 * SDK Routes - Mobile SDK endpoints for deferred deep linking
 * These endpoints are used by the mobile SDKs to report installs and retrieve attribution data
 */
export async function sdkRoutes(fastify: FastifyInstance, options: SdkRouteOptions = {}) {
  /**
   * POST /api/sdk/v1/install
   * Report app installation and retrieve deferred deep link data
   *
   * Request body:
   * - ipAddress: Optional, for debug only (untrusted; server uses connection/proxy headers for trusted IP)
   * - userAgent: Client user agent
   * - timezone: Device timezone (e.g., "America/New_York")
   * - language: Device language (e.g., "en-US")
   * - screenWidth: Screen width in pixels
   * - screenHeight: Screen height in pixels
   * - platform: Platform name (e.g., "iOS", "Android")
   * - platformVersion: Platform version (e.g., "15.0")
   * - deviceId: Optional device identifier (IDFA, GAID, etc.)
   * - attributionWindowHours: Optional custom attribution window (default: 168 = 7 days)
   * - installReferrer: Optional, Android: the Google Play install referrer, as
   *   the Play Install Referrer API returns it. The redirect puts the click id
   *   in every Play listing's referrer (`lf_click=<id>`), so when it is there
   *   the install is matched to that exact click instead of by fingerprint.
   *
   * Response:
   * - installId: UUID of the install event
   * - attributed: Boolean indicating if install was matched to a click
   * - confidenceScore: Confidence score (0-100) if matched
   * - matchedFactors: Array of matched fingerprint factors
   * - attributionMethod: How the install was matched: 'install_referrer' (the
   *   click named by the Play install referrer), 'fingerprint', or 'none' (organic)
   * - competingLinks: How many other links also had a click from the install's
   *   network that reached the threshold (always 0 for 'install_referrer').
   *   0 when nothing else was in contention; above 0, another device's tap
   *   may have led to this install. An app can
   *   treat that as unverified, e.g. confirm before acting on a sign-in link.
   * - deepLinkData: Deep link data if matched (shortCode, URLs, UTM params,
   *   confidenceScore, matchedFactors, attributionMethod, competingLinks, etc.)
   */
  fastify.post('/api/sdk/v1/install', async (request, reply) => {
    const schema = z.object({
      ipAddress: z.string().optional(),
      userAgent: z.string(),
      timezone: z.string().optional(),
      language: z.string().optional(),
      screenWidth: z.number().optional(),
      screenHeight: z.number().optional(),
      platform: z.string().optional(),
      platformVersion: z.string().optional(),
      deviceId: z.string().optional(),
      attributionWindowHours: z.number().optional(),
      // SDK identity for version-health diagnostics. Free-form by
      // design: a consumer tolerates/normalizes non-semver versions — we never
      // reject a request over this metadata. Empty → null.
      sdkName: sdkMetadataField,
      sdkVersion: sdkMetadataField,
      // Public app token shipped in SDK app bundles to scope organic
      // installs to the right org in multi-tenant deployments. A multi-tenant
      // host reads it to route the install to the correct tenant; self-hosted
      // single-tenant deployments simply ignore it.
      appToken: z.string().optional(),
      // Read leniently: a referrer this server cannot use is ignored, never
      // a reason to reject the install.
      installReferrer: z.unknown().optional(),
    });

    const body = schema.parse(request.body);

    // Trusted IP from connection/proxy headers only; never use body.ipAddress for attribution/fingerprint
    const ipAddress = getClientIp(request);

    const fingerprintData: FingerprintData = {
      ipAddress,
      userAgent: body.userAgent,
      timezone: body.timezone,
      language: body.language,
      screenWidth: body.screenWidth,
      screenHeight: body.screenHeight,
      platform: body.platform,
      platformVersion: body.platformVersion,
    };

    let scope: InstallMatchScope = {};
    if (options.resolveInstallScope) {
      try {
        scope = (await options.resolveInstallScope(request, { appToken: body.appToken })) ?? {};
      } catch (error) {
        // A scope that cannot be worked out matches nothing, rather than every
        // organization's clicks.
        fastify.log.warn({ err: error }, 'resolveInstallScope failed; matching nothing');
        scope = { matchNothing: true };
      }
    }

    try {
      const result = await recordInstallEvent(
        fingerprintData,
        body.deviceId,
        body.attributionWindowHours,
        { name: body.sdkName, version: body.sdkVersion },
        scope,
        typeof body.installReferrer === 'string' ? body.installReferrer : undefined
      );

      return reply.status(200).send({
        installId: result.installId,
        attributed: result.match !== null,
        confidenceScore: result.match?.confidenceScore || 0,
        matchedFactors: result.match?.matchedFactors || [],
        attributionMethod: result.attributionMethod,
        competingLinks: result.match?.competingLinks ?? 0,
        deepLinkData: result.deepLinkData,
        ...(body.ipAddress != null && { clientReportedIp: body.ipAddress }),
      });
    } catch (error: any) {
      fastify.log.error(`Error recording install event: ${error}`);
      return reply.status(500).send({
        error: 'Failed to record install event',
        message: error.message,
      });
    }
  });

  /**
   * GET /api/sdk/v1/attribution/:fingerprint
   * Retrieve attribution data for a specific device fingerprint
   * Used for debugging or delayed attribution lookups
   *
   * Response:
   * - fingerprint: The fingerprint hash
   * - attributed: Boolean indicating if attributed to a click
   * - installEvent: Install event data if found
   * - clickEvent: Matched click event data if attributed
   * - linkData: Link data if attributed
   */
  fastify.get('/api/sdk/v1/attribution/:fingerprint', async (request, reply) => {
    const { fingerprint } = request.params as { fingerprint: string };

    try {
      // Look up install event by fingerprint
      const installResult = await db.query(
        `SELECT
           ie.*,
           l.short_code,
           l.original_url,
           l.ios_app_store_url,
           l.android_app_store_url,
           l.web_fallback_url,
           l.utm_parameters,
           l.deep_link_parameters
         FROM install_events ie
         LEFT JOIN links l ON ie.link_id = l.id
         WHERE ie.fingerprint_hash = $1
         ORDER BY ie.installed_at DESC
         LIMIT 1`,
        [fingerprint]
      );

      if (installResult.rows.length === 0) {
        return reply.status(404).send({
          error: 'No install event found for this fingerprint',
        });
      }

      const install = installResult.rows[0];
      const attributed = install.link_id !== null;

      let clickData = null;
      if (install.click_id) {
        const clickResult = await db.query(
          `SELECT * FROM click_events WHERE id = $1`,
          [install.click_id]
        );
        if (clickResult.rows.length > 0) {
          clickData = clickResult.rows[0];
        }
      }

      return reply.status(200).send({
        fingerprint,
        attributed,
        installEvent: {
          id: install.id,
          installedAt: install.installed_at,
          firstOpenAt: install.first_open_at,
          confidenceScore: parseFloat(install.confidence_score || '0'),
          deepLinkRetrieved: install.deep_link_retrieved,
        },
        clickEvent: clickData
          ? {
              id: clickData.id,
              clickedAt: clickData.clicked_at,
              deviceType: clickData.device_type,
              platform: clickData.platform,
              countryCode: clickData.country_code,
              city: clickData.city,
            }
          : null,
        linkData: attributed
          ? {
              shortCode: install.short_code,
              originalUrl: install.original_url,
              iosUrl: install.ios_app_store_url,
              androidUrl: install.android_app_store_url,
              webFallbackUrl: install.web_fallback_url,
              utmParameters: install.utm_parameters,
              deepLinkParameters: install.deep_link_parameters,
            }
          : null,
      });
    } catch (error: any) {
      fastify.log.error(`Error retrieving attribution: ${error}`);
      return reply.status(500).send({
        error: 'Failed to retrieve attribution data',
        message: error.message,
      });
    }
  });

  /**
   * POST /api/sdk/v1/event
   * Track in-app events (purchases, signups, etc.)
   * Used for conversion tracking and webhook triggers
   *
   * Revenue convention (all SDKs):
   *   eventName: "revenue"
   *   eventData: { revenue: number, currency: string, ...properties }
   *
   * Request body:
   * - installId: UUID of the install event
   * - eventName: Name of the event (e.g., "purchase", "signup", "level_complete")
   * - eventData: Optional JSON data associated with the event
   * - timestamp: Optional event timestamp (defaults to now)
   *
   * Last-click attribution stamp (all optional / backward compatible):
   * - attributedLinkId: UUID of the deep link currently credited (last-click)
   * - attributedClickId: UUID of the originating click, when known
   * - linkOpenedAt: ISO timestamp of when that deep link opened the app
   * - sessionId: UUID identifying the app-open session (for screen-flow grouping)
   *
   * Response:
   * - eventId: UUID of the tracked event
   * - acknowledged: Boolean confirmation
   *
   * An `installId` this server no longer has is recovered rather than
   * refused: the install is recorded again, marked `recovered`, and the event
   * is stored against it. See recoverInstall above. A 404 with
   * `code: 'INSTALL_NOT_FOUND'` and `action: 'reregister'` is returned only in
   * the rare case where recovery itself could not complete; an SDK seeing it
   * should register a fresh install rather than retry the same id.
   */
  fastify.post('/api/sdk/v1/event', async (request, reply) => {
    const schema = z.object({
      installId: z.string().uuid(),
      eventName: z.string(),
      eventData: z.record(z.any()).optional(),
      timestamp: z.string().datetime().optional(),
      attributedLinkId: z.string().uuid().optional(),
      attributedClickId: z.string().uuid().optional(),
      linkOpenedAt: z.string().datetime().optional(),
      sessionId: z.string().uuid().optional(),
      // The SDK's id for this event, the same on every retry of it. A repeat is
      // answered with the stored event and not recorded again.
      clientEventId: z.string().uuid().optional(),
      // SDK identity for version-health diagnostics. Free-form by
      // design: a consumer tolerates/normalizes non-semver versions — we never
      // reject a request over this metadata. Empty → null.
      sdkName: sdkMetadataField,
      sdkVersion: sdkMetadataField,
    });

    const body = schema.parse(request.body);

    /** The stored event this request repeats, if it carries a client event id already recorded. */
    const storedRepeat = async (): Promise<string | null> => {
      if (!body.clientEventId) return null;
      const existing = await db.query(
        `SELECT id FROM in_app_events WHERE install_id = $1 AND client_event_id = $2 LIMIT 1`,
        [body.installId, body.clientEventId]
      );
      return existing.rows[0]?.id ?? null;
    };

    /** A repeat is acknowledged with the stored event's id; no webhook fires for it again. */
    const repeatReply = (eventId: string) =>
      reply.status(200).send({ eventId, acknowledged: true, duplicate: true });

    try {
      // The install this event belongs to, recovered if we no longer have it.
      const installCheck = await db.query(
        `SELECT id, link_id FROM install_events WHERE id = $1`,
        [body.installId]
      );

      const install =
        installCheck.rows[0] ??
        (await recoverInstall(body.installId, body.sdkName, body.sdkVersion));

      if (!install) {
        return reply.status(404).send({
          error: 'Install event not found',
          code: 'INSTALL_NOT_FOUND',
          action: 'reregister',
        });
      }

      const repeatOf = await storedRepeat();
      if (repeatOf) return repeatReply(repeatOf);

      const eventTimestamp = body.timestamp || new Date().toISOString();
      const eventDataJson = JSON.stringify(body.eventData || {});

      // Insert event with the last-click attribution stamp. The attributing link
      // may differ from the install link (re-engagement) or be absent (organic).
      let eventResult;
      try {
        eventResult = await db.query(
          `INSERT INTO in_app_events
             (install_id, event_name, event_data, event_timestamp,
              attributed_link_id, attributed_click_id, attributed_at, session_id,
              sdk_name, sdk_version, client_event_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           RETURNING id`,
          [
            body.installId,
            body.eventName,
            eventDataJson,
            eventTimestamp,
            body.attributedLinkId ?? null,
            body.attributedClickId ?? null,
            body.linkOpenedAt ?? null,
            body.sessionId ?? null,
            body.sdkName || null,
            body.sdkVersion || null,
            body.clientEventId ?? null,
          ]
        );
      } catch (insertError: any) {
        // Two copies of one event arriving at once: the unique index stored the
        // first, so this one is the repeat.
        if (insertError?.code === '23505' && String(insertError?.constraint ?? '') === 'idx_in_app_events_client_event') {
          const stored = await storedRepeat();
          if (stored) return repeatReply(stored);
        }
        // Only a stale/unknown *attributed link* FK is recoverable here: record
        // the event without link attribution rather than losing it. Any other
        // 23503 — e.g. install_id's FK lost to a concurrent install delete — is a
        // real error that must surface, not be mislabeled as a link problem.
        const isLinkFk =
          insertError?.code === '23503' &&
          String(insertError?.constraint ?? '').includes('attributed_link_id');
        if (isLinkFk) {
          fastify.log.warn(
            `attributed_link_id ${body.attributedLinkId} not found; storing event without link attribution`
          );
          // Keep this column list in sync with the primary INSERT above (it just
          // omits attributed_link_id). attributed_click_id is intentionally kept
          // without a link: the orphaned-click case is expected, and a null
          // attributed_link_id is the correct value for link-keyed aggregation
          // (a link-keyed consumer must not read it as a data bug).
          eventResult = await db.query(
            `INSERT INTO in_app_events
               (install_id, event_name, event_data, event_timestamp,
                attributed_click_id, attributed_at, session_id,
                sdk_name, sdk_version, client_event_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
             RETURNING id`,
            [
              body.installId,
              body.eventName,
              eventDataJson,
              eventTimestamp,
              body.attributedClickId ?? null,
              body.linkOpenedAt ?? null,
              body.sessionId ?? null,
              body.sdkName || null,
              body.sdkVersion || null,
              body.clientEventId ?? null,
            ]
          );
        } else {
          throw insertError;
        }
      }

      const eventId = eventResult.rows[0].id;

      if (options.onEventRecorded) {
        try {
          await options.onEventRecorded({
            eventId,
            installId: body.installId,
            eventName: body.eventName,
            eventData: body.eventData || {},
            eventTimestamp,
          });
        } catch (error) {
          fastify.log.warn({ err: error, eventId }, 'onEventRecorded failed');
        }
      }

      fastify.log.info({
        eventId,
        installId: body.installId,
        linkId: install.link_id,
        eventName: body.eventName,
        eventData: body.eventData,
        timestamp: eventTimestamp,
      });

      // Trigger webhooks if install was attributed to a link
      if (install.link_id) {
        const webhooks = await findWebhooksForLink(install.link_id);

        if (webhooks.length > 0) {
          const eventData = {
            eventId,
            installId: body.installId,
            linkId: install.link_id,
            eventName: body.eventName,
            eventData: body.eventData || {},
            timestamp: eventTimestamp,
          };

          // Trigger webhooks asynchronously (fire and forget)
          setImmediate(async () => {
            // Trigger conversion_event webhooks (attributed installs only)
            triggerWebhooks(
              webhooks,
              'conversion_event',
              eventId,
              eventData
            ).catch((error) => {
              fastify.log.error('Failed to trigger conversion webhooks:', error);
            });

            // Trigger sdk_event webhooks (all SDK-tracked events)
            triggerWebhooks(
              webhooks,
              'sdk_event',
              eventId,
              eventData
            ).catch((error) => {
              fastify.log.error('Failed to trigger sdk_event webhooks:', error);
            });
          });
        }
      }

      return reply.status(200).send({
        eventId,
        acknowledged: true,
      });
    } catch (error: any) {
      fastify.log.error(`Error tracking event: ${error}`);
      return reply.status(500).send({
        error: 'Failed to track event',
        message: error.message,
      });
    }
  });

  /**
   * GET /api/sdk/v1/resolve/:shortCode
   * GET /api/sdk/v1/resolve/:templateSlug/:shortCode
   *
   * Resolve a short link to its deep link data without triggering a redirect.
   * Used by mobile SDKs when the OS intercepts a LinkForty URL via App Links
   * or Universal Links before the server can process the redirect.
   *
   * Also records a click event and stores a device fingerprint for attribution,
   * since the normal redirect flow was bypassed.
   *
   * Query params (optional fingerprint data for click attribution):
   * - fp_tz: Device timezone
   * - fp_lang: Device language
   * - fp_sw: Screen width
   * - fp_sh: Screen height
   * - fp_platform: Platform (ios/android)
   * - fp_pv: Platform version
   *
   * Response:
   * - shortCode: The link's short code
   * - linkId: UUID of the link
   * - deepLinkPath: In-app destination path
   * - appScheme: Custom URI scheme
   * - iosUrl: iOS App Store URL
   * - androidUrl: Android Play Store URL
   * - webUrl: Web fallback URL
   * - utmParameters: UTM tracking parameters
   * - customParameters: Custom deep link parameters (key-value pairs)
   * - clickedAt: Timestamp of this resolution
   */
  /**
   * Same probe the redirect uses, from the same factory.
   *
   * This endpoint writes the SAME Redis key as the redirect, so it must select the
   * same columns — `owner_suspended_at`, `template_settings` and `org_settings`.
   *
   * Selecting fewer is not a cosmetic difference, because whichever path populates
   * the key decides what the OTHER path can see:
   *
   *   - omitting `owner_suspended_at` meant the redirect read `undefined`, its gate
   *     treated that as "not restricted", and a restricted owner's links resolved
   *     for the rest of the TTL. Public and unauthenticated, so that was triggerable
   *     on demand as well as by accident;
   *   - omitting the two `settings` columns silently breaks the redirect's URL
   *     fallback chain (link, then template, then workspace), so a link relying on a
   *     template-level `web_fallback_url` falls through to `original_url` instead.
   *
   * Neither is visible from this file alone, which is why the SELECT fragment comes
   * from one shared factory and this list is kept deliberately in step.
   */
  const resolveOwnerSuspensionSelect = createOwnerSuspensionSelect({
    query: (sql) => db.query(sql),
    onSupported: () =>
      fastify.log.info('SDK resolve: owner restriction supported (organizations.suspended_at present)'),
  });

  /** The organization of the app an SDK request names in X-LinkForty-App-Token, or null. */
  async function appOrganization(request: any): Promise<string | null> {
    const header = request.headers['x-linkforty-app-token'];
    const appToken = (Array.isArray(header) ? header[0] : header)?.trim();
    if (!appToken || !options.resolveInstallScope) return null;
    try {
      return (await options.resolveInstallScope(request, { appToken }))?.organizationId ?? null;
    } catch (error) {
      fastify.log.warn({ err: error }, 'resolveInstallScope failed; resolving unscoped');
      return null;
    }
  }

  async function handleResolve(request: any, reply: any, shortCode: string, templateSlug?: string) {
    let linkData: string | null = null;

    // An app that names itself only resolves its own organization's links; a
    // code another organization owns is answered as unknown.
    const appScope = await appOrganization(request);

    // Otherwise the organization the request's host belongs to, if any. Same
    // resolution and cache keys as redirect.ts (lib/link-lookup.ts).
    const hostScope = appScope
      ? null
      : await resolveLinkScope(request, (error) => fastify.log.warn({ err: error }, 'Link scope resolver failed'));
    const owner = appScope ?? hostScope;
    const scope = templateSlug ? null : owner;
    const cacheKey = linkCacheKey(shortCode, templateSlug, scope);

    // Try Redis cache first
    let cacheTimedOut = false;
    if (fastify.redis) {
      const startedAt = Date.now();
      const cached = await withDeadline(() => fastify.redis.get(cacheKey));
      if (cached.ok) {
        linkData = cached.value;
        // A template URL's key names no organization, so the entry can be another
        // organization's link. That is a miss: look up this organization's own.
        if (linkData && templateSlug && owner && JSON.parse(linkData).organization_id !== owner) {
          linkData = null;
        }
      } else if (cached.timedOut) {
        cacheTimedOut = true;
        fastify.log.warn(`Redis cache lookup timed out after ${Date.now() - startedAt} ms, falling back to database`);
      } else {
        fastify.log.warn('Redis cache lookup failed, falling back to database');
      }
    }

    if (!linkData) {
      const ownerSuspensionColumn = await resolveOwnerSuspensionSelect();
      let query: string;
      let params: any[];

      if (templateSlug) {
        query = `
          SELECT l.*, t.settings AS template_settings, o.settings AS org_settings
                 ${ownerSuspensionColumn}
          FROM links l
          LEFT JOIN link_templates t ON l.template_id = t.id
          LEFT JOIN organizations o ON l.organization_id = o.id
          WHERE l.short_code = $1 AND t.slug = $2
          AND l.is_active = true
          AND (l.expires_at IS NULL OR l.expires_at > NOW())
          ${bareCodeScopeFilter(owner ? '$3' : undefined)}
          ${bareCodeOrderBy()}
          LIMIT 1
        `;
        params = owner ? [shortCode, templateSlug, owner] : [shortCode, templateSlug];
      } else {
        query = `
          SELECT l.*, t.settings AS template_settings, o.settings AS org_settings
                 ${ownerSuspensionColumn}
          FROM links l
          LEFT JOIN link_templates t ON l.template_id = t.id
          LEFT JOIN organizations o ON l.organization_id = o.id
          WHERE l.short_code = $1 AND l.is_active = true
          AND (l.expires_at IS NULL OR l.expires_at > NOW())
          ${bareCodeScopeFilter(scope ? '$2' : undefined)}
          ${bareCodeOrderBy()}
          LIMIT 1
        `;
        params = scope ? [shortCode, scope] : [shortCode];
      }

      const result = await db.query(query, params);

      if (result.rows.length === 0) {
        return reply.status(404).send({ error: 'Link not found' });
      }

      const row = JSON.stringify(result.rows[0]);
      linkData = row;

      // Cache for 5 minutes. The response doesn't wait for the write, and a Redis
      // that didn't answer the read isn't sent one: it would queue, and could land
      // after a later invalidation.
      if (fastify.redis && !cacheTimedOut && isCacheableResolution(result.rows[0], templateSlug, scope)) {
        void withDeadline(() => fastify.redis.setex(cacheKey, 300, row)).then((write) => {
          if (!write.ok && !write.timedOut) fastify.log.warn('Redis cache set failed');
        });
      }
    }

    const link = JSON.parse(linkData);

    if (owner && link.organization_id !== owner) {
      // Same response as an unknown short code, and no click recorded.
      return reply.status(404).send({ error: 'Link not found' });
    }

    /**
     * Same safety gate the redirect applies, evaluated after the cache read so it
     * covers cached rows too.
     *
     * Without this, a link whose owner is restricted still resolved here — and this
     * endpoint hands back the destination and deep-link data directly, which is
     * precisely the information the redirect refuses to disclose. The redirect's
     * guarantee is only as strong as the weakest path that resolves a short code.
     *
     * A `warn` outcome deliberately still resolves. The interstitial is a browser
     * affordance an app cannot render, and refusing to resolve on mere suspicion
     * would break legitimate apps for a signal that is not a confirmation. `block`
     * is the outcome that means unreachable, and it is enforced here.
     */
    const safety = evaluateLinkSafety({
      isActive: link.is_active,
      warnAt: link.warn_at,
      ownerSuspendedAt: link.owner_suspended_at,
    });
    if (safety === 'block') {
      // Same response as an unknown short code, and no click recorded.
      return reply.status(404).send({ error: 'Link not found' });
    }

    // Record click event + fingerprint asynchronously (mirrors redirect.ts pattern)
    setImmediate(async () => {
      try {
        const userAgent = request.headers['user-agent'] || '';
        const ip = getClientIp(request);
        const referrer = request.headers.referer || null;
        const acceptLanguage = request.headers['accept-language'] || '';

        const deviceType = detectDevice(userAgent);
        const { platform, platformVersion } = parseUserAgent(userAgent);
        const { countryCode, countryName, region, city, latitude, longitude, timezone } = getLocationFromIP(ip);

        // Classify bots at ingestion; persisted for consistent reads. An SDK
        // resolving a link is the app opening it for whoever tapped it, so its
        // HTTP library's user agent is not a bot signal.
        const { isBot, reason: botReason } = classifyBot(
          userAgent,
          request.method,
          edgeBotSignal(request.headers['x-lf-bot']),
          isSdkRequest(request.headers),
          ip
        );

        // Extract fingerprint data from query params (sent by SDK)
        const query = request.query as Record<string, string | undefined>;
        const fpTimezone = query?.fp_tz || timezone || undefined;
        const fpLanguage = query?.fp_lang || acceptLanguage.split(',')[0]?.split(';')[0] || undefined;
        const fpScreenWidth = query?.fp_sw ? parseInt(query.fp_sw, 10) : undefined;
        const fpScreenHeight = query?.fp_sh ? parseInt(query.fp_sh, 10) : undefined;

        // UTMs on the tapped URL win per key; otherwise the link's own, as on a redirect.
        const { utmSource, utmMedium, utmCampaign } = resolveClickUtms(query, link.utm_parameters);

        // Insert click event
        const clickResult = await db.query(
          `INSERT INTO click_events (
            link_id, ip_address, user_agent, device_type, platform,
            country_code, country_name, region, city, latitude, longitude, timezone,
            utm_source, utm_medium, utm_campaign, referrer, is_bot, bot_reason, opened_app
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, true)
          RETURNING id`,
          [
            link.id,
            ip,
            userAgent,
            deviceType,
            platform,
            countryCode,
            countryName,
            region,
            city,
            latitude,
            longitude,
            timezone,
            utmSource ?? null,
            utmMedium ?? null,
            utmCampaign ?? null,
            referrer,
            isBot,
            botReason,
          ]
        );

        const clickId = clickResult.rows[0].id;

        // Store device fingerprint for deferred deep linking
        const fingerprintData: FingerprintData = {
          ipAddress: ip,
          userAgent,
          timezone: fpTimezone,
          language: fpLanguage,
          screenWidth: fpScreenWidth,
          screenHeight: fpScreenHeight,
          platform: deviceType,
          platformVersion,
        };

        await storeFingerprintForClick(clickId, fingerprintData);

        // Emit click event for real-time streaming
        emitClickEvent({
          eventId: clickId,
          timestamp: new Date().toISOString(),
          linkId: link.id,
          shortCode: link.short_code,
          userId: link.user_id,
          organizationId: link.organization_id ?? undefined,
          ipAddress: ip,
          userAgent,
          country: countryCode || undefined,
          city: city || undefined,
          deviceType,
          platform: platform || undefined,
          redirectUrl: '',
          redirectReason: 'sdk_resolve',
          targetingMatched: true,
          utmParameters: link.utm_parameters || undefined,
          referer: referrer || undefined,
          language: fpLanguage,
          isBot,
          openedApp: true,
        });

        // Trigger webhooks for click_event
        try {
          const webhooks = await findWebhooksForLink(link.id);

          if (webhooks.length > 0) {
            const clickEventData = {
              id: clickId,
              linkId: link.id,
              clickedAt: new Date().toISOString(),
              ipAddress: ip,
              userAgent,
              deviceType,
              platform,
              countryCode,
              countryName,
              region,
              city,
              latitude,
              longitude,
              timezone,
              referrer,
            };

            await triggerWebhooks(
              webhooks,
              'click_event',
              clickId,
              clickEventData
            );
          }
        } catch (webhookError) {
          fastify.log.error(`Error triggering click webhooks: ${webhookError}`);
        }
      } catch (error) {
        fastify.log.error(`Error tracking click from resolve: ${error}`);
      }
    });

    // Return JSON response with deep link data. Same projection the install
    // endpoint uses, so a direct open and a deferred one describe a link to the
    // SDK identically.
    return reply.status(200).send(
      toDeepLinkPayload(link, {
        clickedAt: new Date().toISOString(),
        isDeferred: false,
      })
    );
  }

  fastify.get('/api/sdk/v1/resolve/:shortCode', async (request, reply) => {
    const { shortCode } = request.params as { shortCode: string };
    return handleResolve(request, reply, shortCode);
  });

  fastify.get('/api/sdk/v1/resolve/:templateSlug/:shortCode', async (request, reply) => {
    const { templateSlug, shortCode } = request.params as { templateSlug: string; shortCode: string };
    return handleResolve(request, reply, shortCode, templateSlug);
  });

  /**
   * GET /api/sdk/v1/health
   * Health check endpoint for SDK connectivity testing
   */
  fastify.get('/api/sdk/v1/health', async (request, reply) => {
    return reply.status(200).send({
      status: 'healthy',
      version: 'v1',
      timestamp: new Date().toISOString(),
    });
  });
}
