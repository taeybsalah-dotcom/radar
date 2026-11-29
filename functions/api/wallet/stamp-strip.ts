// 🖼️ Public Edge PNG Endpoint for Google Wallet & Shareable Stamp Strips
// Route: GET /api/wallet/stamp-strip?filled=3&total=5&icon=car&bg=0d2f7d&accent=f59e0b
import { generateStampStripPng } from '../../../src/lib/walletStampStripPng';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet(context: any): Promise<Response> {
  const url = new URL(context.request.url);
  const filled = Number(url.searchParams.get('filled') ?? 0);
  const total = Number(url.searchParams.get('total') ?? 5);
  const icon = url.searchParams.get('icon') || 'star';
  const bg = url.searchParams.get('bg') || '0d2f7d';
  const accent = url.searchParams.get('accent') || 'f59e0b';
  const w = Math.min(1200, Math.max(300, Number(url.searchParams.get('w') || 1032)));
  const h = Math.min(500, Math.max(100, Number(url.searchParams.get('h') || 336)));

  const png = generateStampStripPng({
    width: w,
    height: h,
    filled: Number.isFinite(filled) ? filled : 0,
    total: Number.isFinite(total) ? total : 5,
    icon,
    bgHex: bg.startsWith('#') ? bg : `#${bg}`,
    accentHex: accent.startsWith('#') ? accent : `#${accent}`,
  });

  return new Response(png, {
    status: 200,
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=86400',
      ...CORS_HEADERS,
    },
  });
}
