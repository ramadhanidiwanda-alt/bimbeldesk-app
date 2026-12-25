import path from 'node:path';
import type { FastifyStaticOptions } from '@fastify/static';

/**
 * Options for @fastify/static when the API serves the web build.
 *
 * Caching, also for Cloudflare in front of production:
 * - /assets/* carry a content hash in their name, so they are cached for a year (immutable);
 * - sw.js, index.html (also the SPA fallback), offline.html and the manifest must always be
 *   revalidated, otherwise browsers and the CDN keep serving an old bundle after a deploy;
 * - other public files (icons) get a short cache.
 * Content types come from @fastify/static: sw.js is application/javascript and the manifest
 * application/manifest+json.
 */
export function opsiStatis(root: string): FastifyStaticOptions {
  return {
    root,
    wildcard: true, // reads files on request, so a new build is served immediately without a restart
    cacheControl: false, // set below, per file
    setHeaders(res, berkas) {
      const rel = path.relative(root, berkas).split(path.sep).join('/');
      if (rel.startsWith('assets/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      else if (rel === 'sw.js' || rel.endsWith('.html') || rel === 'manifest.webmanifest') res.setHeader('Cache-Control', 'no-cache');
      else res.setHeader('Cache-Control', 'public, max-age=86400');
    },
  };
}
