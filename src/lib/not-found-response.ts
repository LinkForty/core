import type { FastifyBaseLogger, FastifyReply, FastifyRequest } from 'fastify';
import {
  NOT_FOUND_JSON,
  createOrganizationNotFoundSettingsLookup,
  notFoundContentSecurityPolicy,
  readNotFoundSettings,
  readOrganizationNotFoundSettings,
  renderNotFoundPage,
  resolveNotFoundSettings,
  safeNotFoundRedirect,
  wantsHtml,
  type NotFoundContext,
  type NotFoundReason,
  type NotFoundResolution,
  type NotFoundSettings,
} from './not-found-page.js';

export interface NotFoundResponderOptions {
  query: (sql: string, params: unknown[]) => Promise<{ rows: any[] }>;
  log: FastifyBaseLogger;
  /** The instance's settings, used when the organization has none of its own. */
  defaults?: NotFoundSettings;
  /** Decides the response in code ahead of the settings; see RedirectRouteOptions.notFound. */
  hook?: (
    request: FastifyRequest,
    context: NotFoundContext
  ) => Promise<NotFoundResolution | null> | NotFoundResolution | null;
}

export type SendNotFound = (
  request: FastifyRequest,
  reply: FastifyReply,
  reason: NotFoundReason,
  link: Record<string, any> | null,
  scope: string | null
) => Promise<FastifyReply>;

/**
 * Answer a link that can't be served. Browsers get the not-found page (or the
 * configured redirect); everything else gets the JSON body it always has.
 * Records nothing: whether a click was already written is up to the caller.
 */
export function createNotFoundResponder(options: NotFoundResponderOptions): SendNotFound {
  const defaults = readNotFoundSettings(options.defaults);
  const lookupOrganizationNotFoundSettings = createOrganizationNotFoundSettingsLookup({
    query: options.query,
    onError: (err) => options.log.warn({ err }, 'Reading not-found settings failed; using the instance page'),
  });

  /**
   * The settings that speak for this not-found: the host's organization, or for
   * a live link with nothing for this visitor, the link's own organization;
   * then the instance's. See not-found-page.ts.
   */
  async function settingsFor(
    reason: NotFoundReason,
    link: Record<string, any> | null,
    scope: string | null
  ): Promise<NotFoundSettings | null> {
    const linkSpeaks = reason === 'not_targeted' || reason === 'no_destination';
    const organizationId = scope ?? (linkSpeaks ? link?.organization_id ?? null : null);
    if (organizationId) {
      const own =
        link && link.organization_id === organizationId
          ? readOrganizationNotFoundSettings(link.org_settings)
          : await lookupOrganizationNotFoundSettings(organizationId);
      if (own) return own;
    }
    return defaults;
  }

  return async function sendNotFound(request, reply, reason, link, scope) {
    if (!wantsHtml(request.headers.accept)) {
      return reply
        .status(404)
        .send(reason === 'no_destination' ? NOT_FOUND_JSON.no_destination : NOT_FOUND_JSON.default);
    }

    let resolution: NotFoundResolution | null = null;
    if (options.hook) {
      try {
        resolution = (await options.hook(request, { reason, link, scope })) ?? null;
      } catch (err) {
        options.log.error({ err, reason }, 'notFound hook threw; using the configured page');
      }
    }
    if (!resolution) {
      const settings = await settingsFor(reason, link, scope);
      if (settings) resolution = resolveNotFoundSettings(settings);
    }

    if (resolution?.kind === 'redirect') {
      const target = safeNotFoundRedirect(resolution.url);
      if (target) {
        return reply.header('Cache-Control', 'no-store').redirect(302, target);
      }
      options.log.warn({ reason }, 'Not-found redirect is not http(s); using the default page');
    }

    return reply
      .status(404)
      .header('X-Robots-Tag', 'noindex, nofollow')
      .header('Cache-Control', 'no-store')
      .header('Content-Security-Policy', notFoundContentSecurityPolicy())
      .type('text/html')
      .send(renderNotFoundPage(resolution?.kind === 'page' ? resolution.content : {}));
  };
}
