export type IndexingPolicy = 'noindex' | 'allow';

export function resolveEffectiveIndexingPolicy(siteUrl: string, explicitPolicy?: string): IndexingPolicy {
  const cleanUrl = siteUrl.trim().toLowerCase();
  let isProvisionalOrLocal = !cleanUrl;
  if (cleanUrl) {
    try {
      const host = new URL(cleanUrl).hostname.replace(/^\[|\]$/g, '').toLowerCase();
      isProvisionalOrLocal =
        host === 'localhost' ||
        host === '0.0.0.0' ||
        host === '::1' ||
        /^127\./.test(host) ||
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(?:1[6-9]|2\d|3[01])\./.test(host) ||
        host.endsWith('.example') ||
        host.endsWith('.example.com') ||
        host.endsWith('.invalid') ||
        host.endsWith('.local') ||
        host.endsWith('.test') ||
        host.endsWith('.internal') ||
        host.includes('replace-with');
    } catch {
      isProvisionalOrLocal = true;
    }
  }

  if (explicitPolicy === 'allow' && !isProvisionalOrLocal) {
    return 'allow';
  }
  return 'noindex';
}

export function buildRobotsTxt(siteUrl: string, indexingPolicy: IndexingPolicy): string {
  const cleanSiteUrl = siteUrl.replace(/\/+$/, '');
  if (indexingPolicy === 'allow') {
    return [
      'User-agent: *',
      'Allow: /',
      '',
      `Sitemap: ${cleanSiteUrl}/sitemap-index.xml`,
      '',
    ].join('\n');
  }
  return [
    '# Indexing disabled for preview, development, or provisional URLs.',
    '# Note: robots.txt is not access control; use Cloudflare Access for protected builds.',
    'User-agent: *',
    'Disallow: /',
    '',
  ].join('\n');
}

export function buildCloudflareHeadersFile(options: {
  mediaBaseUrl: string;
  indexingPolicy: IndexingPolicy;
}): string {
  let mediaOrigin = '';
  if (options.mediaBaseUrl) {
    try {
      mediaOrigin = new URL(options.mediaBaseUrl).origin;
    } catch {
      mediaOrigin = '';
    }
  }

  const imgSrc = ["'self'", 'data:', 'blob:', ...(mediaOrigin ? [mediaOrigin] : [])].join(' ');
  const connectSrc = ["'self'", ...(mediaOrigin ? [mediaOrigin] : [])].join(' ');
  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    `img-src ${imgSrc}`,
    `connect-src ${connectSrc}`,
  ].join('; ');

  const lines: string[] = [
    '# Cloudflare Workers Static Assets _headers',
    '# Global defaults; specific cache rules detach Cache-Control with "!" to prevent comma-merging.',
    '/*',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    '  X-Frame-Options: DENY',
    '  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()',
    `  Content-Security-Policy: ${csp}`,
    '  Cache-Control: public, max-age=300, must-revalidate',
    ...(options.indexingPolicy === 'noindex'
      ? ['  X-Robots-Tag: noindex, nofollow, noarchive']
      : []),
    '',
    '/_astro/*',
    '  ! Cache-Control',
    '  Cache-Control: public, max-age=31536000, immutable',
    '',
    '/media/*',
    '  ! Cache-Control',
    '  Cache-Control: public, max-age=31536000, immutable',
    '  Access-Control-Allow-Origin: *',
    '',
    '/pagefind/*',
    '  ! Cache-Control',
    '  Cache-Control: public, max-age=3600, stale-while-revalidate=86400',
    '',
    '/pagefind/*.wasm',
    '  Content-Type: application/wasm',
    '',
    '/md/*',
    '  Content-Type: text/markdown; charset=utf-8',
    '  Access-Control-Allow-Origin: *',
    '',
    '/index/*.jsonl',
    '  Content-Type: application/x-ndjson; charset=utf-8',
    '  Access-Control-Allow-Origin: *',
    '',
    '/index/*.json',
    '  Content-Type: application/json; charset=utf-8',
    '  Access-Control-Allow-Origin: *',
    '',
    '/overrides/*',
    '  Content-Type: application/json; charset=utf-8',
    '',
    '/llms.txt',
    '  Content-Type: text/plain; charset=utf-8',
    '',
    '/robots.txt',
    '  Content-Type: text/plain; charset=utf-8',
    '',
  ];

  return lines.join('\n');
}
