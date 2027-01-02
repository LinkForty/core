import { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { db } from '../lib/database.js';
import { httpError, parseRequest, requirePathId, requireValidUserId } from '../lib/http-errors.js';
import { generateShortCode } from '../lib/utils.js';
import { invalidateLinkResolutionCache } from '../lib/link-resolution-cache.js';

async function getTemplateSlug(templateId: string | null): Promise<string | null> {
  if (!templateId) return null;
  const result = await db.query(
    'SELECT slug FROM link_templates WHERE id = $1',
    [templateId]
  );
  return result.rows[0]?.slug ?? null;
}

/**
 * Turns the database's refusal of a `templateId` that doesn't exist into a 400.
 * Checking the write itself also covers a template deleted just before it.
 */
function rejectUnknownTemplate(error: { code?: string; constraint?: string }): never {
  if (error.code === '23503' && error.constraint === 'links_template_id_fkey') {
    throw httpError(400, 'Template not found');
  }
  throw error;
}

// The length limits are those of the columns in `links`.
const createLinkSchema = z.object({
  userId: z.string().uuid().optional(),
  templateId: z.string().uuid().optional(),
  originalUrl: z.string().url(),
  title: z.string().max(255).optional(),
  description: z.string().optional(),
  // App store URLs (renamed for clarity)
  iosAppStoreUrl: z.string().url().optional(),
  androidAppStoreUrl: z.string().url().optional(),
  webFallbackUrl: z.string().url().optional(),
  // App deep linking configuration
  appScheme: z.string()
    .regex(/^[a-z][a-z0-9+.-]*$/, 'Invalid URI scheme format (must start with lowercase letter, contain only lowercase letters, numbers, +, ., or -)')
    .max(255)
    .optional(),
  iosUniversalLink: z.string().url().optional(),
  androidAppLink: z.string().url().optional(),
  deepLinkPath: z.string().optional(),
  deepLinkParameters: z.record(z.string(), z.any()).optional(),
  // Existing fields
  customCode: z.string().max(20).optional(),
  utmParameters: z.object({
    source: z.string().optional(),
    medium: z.string().optional(),
    campaign: z.string().optional(),
    term: z.string().optional(),
    content: z.string().optional(),
  }).optional(),
  targetingRules: z.object({
    countries: z.array(z.string()).optional(),
    devices: z.array(z.enum(['ios', 'android', 'web'])).optional(),
    languages: z.array(z.string()).optional(),
  }).optional(),
  ogTitle: z.string().max(255).optional(),
  ogDescription: z.string().optional(),
  ogImageUrl: z.string().url().optional(),
  ogType: z.string().max(50).optional(),
  // Launchpad page override. `inherit` follows the workspace setting; `on`
  // serves the page to desktop visitors even when the link has a web
  // destination; `off` never serves it.
  launchpadMode: z.enum(['inherit', 'on', 'off']).optional(),
  attributionWindowHours: z.number()
    .int('Attribution window must be an integer')
    .min(1, 'Attribution window must be at least 1 hour')
    .max(2160, 'Attribution window must be at most 2160 hours (90 days)')
    .optional(),
  // The window in minutes, for windows under an hour; replaces the hours when
  // set. Send one or the other.
  attributionWindowMinutes: z.number()
    .int('Attribution window must be an integer')
    .min(5, 'Attribution window must be at least 5 minutes')
    .max(129600, 'Attribution window must be at most 129600 minutes (90 days)')
    .optional(),
  // A click hands this link to one install only; a second install from the
  // same click is organic.
  oneInstallPerClick: z.boolean().optional(),
  expiresAt: z.string().datetime().optional(),
});

const updateLinkSchema = createLinkSchema.partial().extend({
  isActive: z.boolean().optional(),
}).omit({ userId: true });

function oneWindowUnit(
  data: { attributionWindowHours?: number; attributionWindowMinutes?: number },
  ctx: z.RefinementCtx
) {
  if (data.attributionWindowHours !== undefined && data.attributionWindowMinutes !== undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['attributionWindowMinutes'],
      message: 'Send attributionWindowHours or attributionWindowMinutes, not both',
    });
  }
}

export async function linkRoutes(fastify: FastifyInstance) {
  // Get all links (optionally filtered by userId)
  fastify.get('/api/links', async (request: FastifyRequest<{
    Querystring: { userId?: string }
  }>) => {
    const { userId } = request.query;
    requireValidUserId(userId);

    let query: string;
    let params: any[];

    if (userId) {
      query = `
        SELECT l.*,
               t.slug as template_slug,
               COUNT(ce.id) as click_count
        FROM links l
               LEFT JOIN link_templates t ON l.template_id = t.id
               LEFT JOIN click_events ce ON l.id = ce.link_id
        WHERE l.user_id = $1
        GROUP BY l.id, t.slug
        ORDER BY l.created_at DESC
      `;
      params = [userId];
    } else {
      query = `
        SELECT l.*,
               t.slug as template_slug,
               COUNT(ce.id) as click_count
        FROM links l
               LEFT JOIN link_templates t ON l.template_id = t.id
               LEFT JOIN click_events ce ON l.id = ce.link_id
        GROUP BY l.id, t.slug
        ORDER BY l.created_at DESC
      `;
      params = [];
    }

    const result = await db.query(query, params);

    return result.rows.map(row => ({
      ...row,
      clickCount: parseInt(row.click_count),
      utmParameters: row.utm_parameters,
      targetingRules: row.targeting_rules,
      deepLinkParameters: row.deep_link_parameters,
    }));
  });

  // Get single link
  fastify.get('/api/links/:id', async (request: FastifyRequest<{
    Params: { id: string };
    Querystring: { userId?: string };
  }>) => {
    const { id } = request.params;
    const { userId } = request.query;
    requirePathId(id, 'Link not found');
    requireValidUserId(userId);

    let result;
    if (userId) {
      result = await db.query(
        `SELECT l.*, t.slug as template_slug, COUNT(ce.id) as click_count
         FROM links l
                LEFT JOIN link_templates t ON l.template_id = t.id
                LEFT JOIN click_events ce ON l.id = ce.link_id
         WHERE l.id = $1 AND l.user_id = $2
         GROUP BY l.id, t.slug`,
        [id, userId]
      );
    } else {
      result = await db.query(
        `SELECT l.*, t.slug as template_slug, COUNT(ce.id) as click_count
         FROM links l
                LEFT JOIN link_templates t ON l.template_id = t.id
                LEFT JOIN click_events ce ON l.id = ce.link_id
         WHERE l.id = $1
         GROUP BY l.id, t.slug`,
        [id]
      );
    }

    if (result.rows.length === 0) {
      throw httpError(404, 'Link not found');
    }

    const link = result.rows[0];
    return {
      ...link,
      clickCount: parseInt(link.click_count),
      utmParameters: link.utm_parameters,
      targetingRules: link.targeting_rules,
      deepLinkParameters: link.deep_link_parameters,
    };
  });

  // Create link
  fastify.post('/api/links', async (request) => {
    const data = parseRequest(createLinkSchema.superRefine(oneWindowUnit), request.body);

    // Generate short code
    let shortCode = data.customCode || generateShortCode();

    // Ensure short code is unique
    let attempts = 0;
    while (attempts < 10) {
      const existing = await db.query(
        'SELECT id FROM links WHERE short_code = $1',
        [shortCode]
      );

      if (existing.rows.length === 0) {
        break;
      }

      shortCode = generateShortCode();
      attempts++;
    }

    if (attempts >= 10) {
      throw new Error('Unable to generate unique short code');
    }

    const result = await db.query(
      `INSERT INTO links (
        user_id, template_id, short_code, original_url, title, description,
        ios_app_store_url, android_app_store_url, web_fallback_url,
        app_scheme, ios_universal_link, android_app_link, deep_link_path, deep_link_parameters,
        utm_parameters, targeting_rules,
        og_title, og_description, og_image_url, og_type,
        attribution_window_hours, expires_at, launchpad_mode,
        attribution_window_minutes, one_install_per_click
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25)
         RETURNING *`,
      [
        data.userId || null,
        data.templateId || null,
        shortCode,
        data.originalUrl,
        data.title || null,
        data.description || null,
        data.iosAppStoreUrl || null,
        data.androidAppStoreUrl || null,
        data.webFallbackUrl || null,
        data.appScheme || null,
        data.iosUniversalLink || null,
        data.androidAppLink || null,
        data.deepLinkPath || null,
        JSON.stringify(data.deepLinkParameters || {}),
        JSON.stringify(data.utmParameters || {}),
        JSON.stringify(data.targetingRules || {}),
        data.ogTitle || null,
        data.ogDescription || null,
        data.ogImageUrl || null,
        data.ogType || 'website',
        data.attributionWindowHours || 168, // Default 7 days
        data.expiresAt || null,
        data.launchpadMode || 'inherit',
        data.attributionWindowMinutes ?? null,
        data.oneInstallPerClick ?? false,
      ]
    ).catch(rejectUnknownTemplate);

    const link = result.rows[0];
    return {
      ...link,
      clickCount: 0,
      utmParameters: link.utm_parameters,
      targetingRules: link.targeting_rules,
      deepLinkParameters: link.deep_link_parameters,
    };
  });

  // Update link
  fastify.put('/api/links/:id', async (request: FastifyRequest<{
    Params: { id: string };
    Querystring: { userId?: string };
  }>) => {
    const { id } = request.params;
    const { userId } = request.query;
    requirePathId(id, 'Link not found');
    requireValidUserId(userId);

    const data = parseRequest(updateLinkSchema.superRefine(oneWindowUnit), request.body);

    // Capture current identifiers for cache invalidation after the update
    const oldLinkResult = await db.query(
      'SELECT short_code, template_id FROM links WHERE id = $1',
      [id]
    );

    // Build update query dynamically
    const updates: string[] = [];
    const values: any[] = [];
    let paramIndex = 1;

    // A window given in hours replaces one given in minutes.
    if (data.attributionWindowHours !== undefined) {
      updates.push('attribution_window_minutes = NULL');
    }

    Object.entries(data).forEach(([key, value]) => {
      if (value !== undefined) {
        if (key === 'utmParameters' || key === 'targetingRules' || key === 'deepLinkParameters') {
          updates.push(`${key.replace(/([A-Z])/g, '_$1').toLowerCase()} = $${paramIndex}`);
          values.push(JSON.stringify(value));
        } else {
          const dbKey = key.replace(/([A-Z])/g, '_$1').toLowerCase();
          updates.push(`${dbKey} = $${paramIndex}`);
          values.push(value);
        }
        paramIndex++;
      }
    });

    if (updates.length === 0) {
      throw httpError(400, 'No updates provided');
    }

    updates.push('updated_at = NOW()');
    values.push(id);

    let whereClause = `WHERE id = $${paramIndex}`;
    if (userId) {
      values.push(userId);
      whereClause += ` AND user_id = $${paramIndex + 1}`;
    }

    const result = await db.query(
      `UPDATE links SET ${updates.join(', ')}
       ${whereClause}
         RETURNING *`,
      values
    ).catch(rejectUnknownTemplate);

    if (result.rows.length === 0) {
      throw httpError(404, 'Link not found');
    }

    const link = result.rows[0];

    // Invalidate cached link JSON for both old and new template associations
    const oldRow = oldLinkResult.rows[0];
    const oldTemplateSlug = await getTemplateSlug(oldRow?.template_id);
    const newTemplateSlug = await getTemplateSlug(link.template_id);
    await invalidateLinkResolutionCache(fastify.redis, link.short_code, oldTemplateSlug, link.organization_id);
    if (newTemplateSlug !== oldTemplateSlug) {
      await invalidateLinkResolutionCache(fastify.redis, link.short_code, newTemplateSlug, link.organization_id);
    }

    return {
      ...link,
      utmParameters: link.utm_parameters,
      targetingRules: link.targeting_rules,
      deepLinkParameters: link.deep_link_parameters,
    };
  });

  // Duplicate link
  fastify.post('/api/links/:id/duplicate', async (request: FastifyRequest<{
    Params: { id: string };
    Querystring: { userId?: string };
  }>) => {
    const { id } = request.params;
    const { userId } = request.query;
    requirePathId(id, 'Link not found');
    requireValidUserId(userId);

    // Get original link
    let originalLink;
    if (userId) {
      originalLink = await db.query(
        'SELECT * FROM links WHERE id = $1 AND user_id = $2',
        [id, userId]
      );
    } else {
      originalLink = await db.query(
        'SELECT * FROM links WHERE id = $1',
        [id]
      );
    }

    if (originalLink.rows.length === 0) {
      throw httpError(404, 'Link not found');
    }

    const link = originalLink.rows[0];

    // Generate new short code
    let shortCode = generateShortCode();
    let attempts = 0;
    while (attempts < 10) {
      const existing = await db.query(
        'SELECT id FROM links WHERE short_code = $1',
        [shortCode]
      );

      if (existing.rows.length === 0) {
        break;
      }

      shortCode = generateShortCode();
      attempts++;
    }

    if (attempts >= 10) {
      throw new Error('Unable to generate unique short code');
    }

    // Create duplicate with new short code and "(Copy)" suffix in title
    const title = link.title ? `${link.title} (Copy)` : null;

    const result = await db.query(
      `INSERT INTO links (
        user_id, template_id, short_code, original_url, title, description,
        ios_app_store_url, android_app_store_url, web_fallback_url,
        app_scheme, ios_universal_link, android_app_link, deep_link_path, deep_link_parameters,
        utm_parameters, targeting_rules,
        og_title, og_description, og_image_url, og_type,
        attribution_window_hours, expires_at, launchpad_mode,
        attribution_window_minutes, one_install_per_click
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25)
         RETURNING *`,
      [
        link.user_id,
        link.template_id || null,
        shortCode,
        link.original_url,
        title,
        link.description,
        link.ios_app_store_url,
        link.android_app_store_url,
        link.web_fallback_url,
        link.app_scheme,
        link.ios_universal_link,
        link.android_app_link,
        link.deep_link_path,
        link.deep_link_parameters,
        link.utm_parameters,
        link.targeting_rules,
        link.og_title,
        link.og_description,
        link.og_image_url,
        link.og_type,
        link.attribution_window_hours,
        link.expires_at,
        link.launchpad_mode || 'inherit',
        link.attribution_window_minutes ?? null,
        link.one_install_per_click ?? false,
      ]
    );

    const newLink = result.rows[0];
    return {
      ...newLink,
      clickCount: 0,
      utmParameters: newLink.utm_parameters,
      targetingRules: newLink.targeting_rules,
      deepLinkParameters: newLink.deep_link_parameters,
    };
  });

  // Delete link
  fastify.delete('/api/links/:id', async (request: FastifyRequest<{
    Params: { id: string };
    Querystring: { userId?: string };
  }>) => {
    const { id } = request.params;
    const { userId } = request.query;
    requirePathId(id, 'Link not found');
    requireValidUserId(userId);

    let result;
    if (userId) {
      result = await db.query(
        'DELETE FROM links WHERE id = $1 AND user_id = $2 RETURNING id, short_code, template_id, organization_id',
        [id, userId]
      );
    } else {
      result = await db.query(
        'DELETE FROM links WHERE id = $1 RETURNING id, short_code, template_id, organization_id',
        [id]
      );
    }

    if (result.rows.length === 0) {
      throw httpError(404, 'Link not found');
    }

    const deleted = result.rows[0];
    const templateSlug = await getTemplateSlug(deleted.template_id);
    await invalidateLinkResolutionCache(fastify.redis, deleted.short_code, templateSlug, deleted.organization_id);

    return { success: true };
  });
}
