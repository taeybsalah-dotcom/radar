// Same-origin exact-dimension PNG icon proxy for Android Chrome & iOS PWA installability
// Route: GET /api/pwa-icon?size=192|512&bg=0F172A&url=<encoded-https-url>

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet(context: any): Promise<Response> {
  const { request } = context;
  const url = new URL(request.url);
  const size = url.searchParams.get('size') === '512' ? 512 : 192;
  const bg = (url.searchParams.get('bg') || '0F172A').replace(/[^0-9a-fA-F]/g, '').slice(0, 6) || '0F172A';
  const srcUrl = (url.searchParams.get('url') || '').trim();

  if (srcUrl.startsWith('https://') || srcUrl.startsWith('http://')) {
    try {
      const resizeUrl = `https://wsrv.nl/?url=${encodeURIComponent(srcUrl)}&output=png&w=${size}&h=${size}&fit=contain&cbg=${bg}`;
      const res = await fetch(resizeUrl, { cf: { cacheTtl: 86400 } } as any);
      if (res.ok && (res.headers.get('content-type') || '').toLowerCase().includes('image/png')) {
        return new Response(res.body, {
          status: 200,
          headers: {
            'Content-Type': 'image/png',
            'Cache-Control': 'public, max-age=86400',
            ...CORS_HEADERS,
          },
        });
      }
    } catch {}
  }

  try {
    const fallbackUrl = new URL(`/icon-${size}.png`, url.origin).toString();
    const assetRes = await (context.env?.ASSETS?.fetch ? context.env.ASSETS.fetch(new Request(fallbackUrl)) : fetch(fallbackUrl));
    if (assetRes.ok) {
      return new Response(assetRes.body, {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'public, max-age=86400',
          ...CORS_HEADERS,
        },
      });
    }
  } catch {}

  return new Response('Icon unavailable', { status: 404, headers: CORS_HEADERS });
}
