// Cloudflare Pages Middleware for Dynamic Edge PWA Metadata & Legacy Redirects
// يعالج HTML و Manifest بشكل ديناميكي على مستوى الحافة لكل متجر ووكيل

import {
  buildManifestJson,
  getLegacyRedirectUrl,
  injectPwaHtmlMeta,
  isStaticFilePath,
  resolveDynamicPwaMetadata,
} from '../worker/pwaEdge';

export async function onRequest(context: any): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);

  // 1. Preserve API routes and CORS preflight completely untouched
  if (request.method === 'OPTIONS' || url.pathname.startsWith('/api/')) {
    return context.next();
  }

  // 2. Serve dynamic manifest aliases directly
  if (url.pathname === '/manifest.webmanifest' || url.pathname === '/manifest.json') {
    const meta = await resolveDynamicPwaMetadata(request, env);
    return new Response(JSON.stringify(buildManifestJson(meta)), {
      status: 200,
      headers: {
        'Content-Type': 'application/manifest+json; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Access-Control-Allow-Origin': '*',
        Vary: 'Host, Origin',
      },
    });
  }

  // 3. Only process GET / HEAD document requests
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return context.next();
  }

  // 4. Bypass static assets cleanly
  if (isStaticFilePath(url.pathname)) {
    return context.next();
  }

  // 5. Seamlessly redirect legacy query/prefix URLs to canonical clean paths
  const legacyTarget = getLegacyRedirectUrl(url);
  if (legacyTarget) {
    return Response.redirect(legacyTarget, 302);
  }

  // 6. Serve underlying SPA HTML and inject exact store/tenant PWA metadata
  const response = await context.next();
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) {
    return response;
  }

  const fallbackResponse = response.clone();
  try {
    const html = await response.text();
    const meta = await resolveDynamicPwaMetadata(request, env);
    const modifiedHtml = injectPwaHtmlMeta(html, meta);

    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    headers.set('Vary', 'Host, Origin');
    headers.delete('content-length');

    return new Response(request.method === 'HEAD' ? null : modifiedHtml, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch {
    return fallbackResponse;
  }
}
