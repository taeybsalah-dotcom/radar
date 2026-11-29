// Dynamic PWA Web Manifest (Cloudflare Pages Function)
// المسار: GET /api/manifest

import { buildManifestJson, resolveDynamicPwaMetadata } from '../../worker/pwaEdge';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
}

export async function onRequestGet(context: any): Promise<Response> {
  const { request, env } = context;
  const meta = await resolveDynamicPwaMetadata(request, env);
  const manifest = buildManifestJson(meta);

  return new Response(JSON.stringify(manifest), {
    status: 200,
    headers: {
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Vary: 'Host, Origin',
      ...CORS_HEADERS,
    },
  });
}
