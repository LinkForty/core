import { FastifyInstance } from 'fastify';
import QRCode from 'qrcode';
import { db } from '../lib/database.js';
import { withDeadline } from '../lib/redis-deadline.js';

/**
 * True when `candidate` is an http(s) URL whose path ends in `/{shortCode}` —
 * the link itself, on any host and under any template path.
 */
export function urlPointsAtLink(candidate: string, shortCode: string | null): boolean {
  if (!shortCode) return false;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  return parsed.pathname === `/${shortCode}` || parsed.pathname.endsWith(`/${shortCode}`);
}

/**
 * QR Code Routes - Generate QR codes for links
 */
export async function qrRoutes(fastify: FastifyInstance) {
  /**
   * GET /api/links/:id/qr
   * Generate QR code for a link
   *
   * Query parameters:
   * - format: 'png' | 'svg' (default: 'png')
   * - size: number 128-2048 (default: 512)
   * - color: hex color for foreground (default: '#000000')
   * - bgcolor: hex color for background (default: '#ffffff')
   * - url: the exact URL to encode instead of `SHORTLINK_DOMAIN/{shortCode}` —
   *   the link as served on a custom domain or under a template path. Must be
   *   http(s) and its path must end in this link's short code, so the endpoint
   *   cannot be used to mint QR codes for arbitrary destinations.
   *
   * Returns: QR code image (PNG or SVG)
   */
  fastify.get('/api/links/:id/qr', async (request, reply) => {
    const { id } = request.params as { id: string };
    const query = request.query as Record<string, string | undefined>;

    const format = (query.format || 'png') as 'png' | 'svg';
    const size = Math.min(Math.max(parseInt(query.size || '512', 10), 128), 2048);
    const color = query.color || '#000000';
    const bgcolor = query.bgcolor || '#ffffff';
    const urlOverride = query.url;

    // Validate format
    if (!['png', 'svg'].includes(format)) {
      return reply.status(400).send({ error: 'Invalid format. Use "png" or "svg".' });
    }

    // Get link from database before the cache lookup, so a deleted or disabled
    // link is a 404 even while its image is still cached
    const result = await db.query(
      'SELECT short_code, original_url FROM links WHERE id = $1 AND is_active = true',
      [id]
    );

    if (result.rows.length === 0) {
      return reply.status(404).send({ error: 'Link not found' });
    }

    const link = result.rows[0];

    let shortUrl: string;
    if (urlOverride) {
      if (!urlPointsAtLink(urlOverride, link.short_code)) {
        return reply.status(400).send({ error: 'url must be an http(s) URL whose path ends in this link\'s short code' });
      }
      shortUrl = urlOverride;
    } else {
      // Build short URL using configured domain or request hostname
      // Use SHORTLINK_DOMAIN env var for production deployments
      const shortLinkDomain = process.env.SHORTLINK_DOMAIN || `${request.protocol}://${request.hostname}`;
      shortUrl = link.short_code
        ? `${shortLinkDomain}/${link.short_code}`
        : link.original_url;
    }

    // The name offered when the image is saved, cached or not
    const contentDisposition = `inline; filename="qr-${link.short_code || 'code'}.${format}"`;

    // Build cache key (the encoded address is part of it, so each host or override has its own image)
    const cacheKey = `qr:${id}:${format}:${size}:${color}:${bgcolor}:${shortUrl}`;

    // Try to get from cache
    let cacheTimedOut = false;
    if (fastify.redis) {
      const startedAt = Date.now();
      const lookup = await withDeadline(() => fastify.redis.get(cacheKey));
      if (lookup.ok) {
        const cached = lookup.value;
        if (cached) {
          fastify.log.info(`QR code cache hit: ${cacheKey}`);

          if (format === 'png') {
            // Cached PNG is base64
            const buffer = Buffer.from(cached, 'base64');
            return reply
              .type('image/png')
              .header('Cache-Control', 'public, max-age=86400') // 24 hours
              .header('Content-Disposition', contentDisposition)
              .send(buffer);
          } else {
            // Cached SVG is text
            return reply
              .type('image/svg+xml')
              .header('Cache-Control', 'public, max-age=86400')
              .header('Content-Disposition', contentDisposition)
              .send(cached);
          }
        }
      } else if (lookup.timedOut) {
        cacheTimedOut = true;
        fastify.log.warn(`Redis QR cache lookup timed out after ${Date.now() - startedAt} ms`);
      } else {
        fastify.log.warn('Redis QR cache lookup failed');
      }
    }

    // Cache for 24 hours. The response doesn't wait for the write, and a Redis
    // that didn't answer the read isn't sent one: images would queue in memory.
    const cacheImage = (encode: () => string) => {
      if (!fastify.redis || cacheTimedOut) return;
      void withDeadline(() => fastify.redis.setex(cacheKey, 86400, encode())).then((write) => {
        if (!write.ok && !write.timedOut) fastify.log.warn('Failed to cache QR code');
      });
    };

    try {
      // QR code options
      const options = {
        errorCorrectionLevel: 'M' as const, // Medium error correction
        margin: 1, // Quiet zone margin
        width: size,
        color: {
          dark: color,
          light: bgcolor,
        },
      };

      if (format === 'png') {
        // Generate PNG as buffer
        const buffer = await QRCode.toBuffer(shortUrl, options);

        // Cache as base64
        cacheImage(() => buffer.toString('base64'));

        return reply
          .type('image/png')
          .header('Cache-Control', 'public, max-age=86400')
          .header('Content-Disposition', contentDisposition)
          .send(buffer);
      } else {
        // Generate SVG as string
        const svg = await QRCode.toString(shortUrl, {
          ...options,
          type: 'svg',
        });

        // Cache SVG text
        cacheImage(() => svg);

        return reply
          .type('image/svg+xml')
          .header('Cache-Control', 'public, max-age=86400')
          .header('Content-Disposition', contentDisposition)
          .send(svg);
      }
    } catch (error: any) {
      fastify.log.error(`QR code generation failed: ${error.message}`);
      return reply.status(500).send({
        error: 'Failed to generate QR code',
        message: error.message
      });
    }
  });
}
