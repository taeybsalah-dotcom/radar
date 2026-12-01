/**
 * Shared Edge PWA Metadata, Dynamic Manifest & Canonical Routing Helper
 * يعمل بشكل متطابق على Cloudflare Worker (myradar.sarl) و Cloudflare Pages (sdeemalathr.com)
 * لضمان عزل كامل لهوية كل متجر عن هوية الوكيل (الأم) في روابط "إضافة إلى الصفحة الرئيسية".
 */

export const PRIMARY_SUPABASE_URL = 'https://zagpvflyizbmzsbmhnts.supabase.co';
export const PRIMARY_SUPABASE_ANON_KEY = 'sb_publishable_Bx1NGkxLxilvNA3RgcioVQ_t8zlk72H';

export const RESERVED_SLUGS = new Set([
  '',
  'join',
  'admin',
  'login',
  'logout',
  'clean',
  'api',
  'assets',
  'sounds',
  'partner',
  'merchant',
  'cashier',
  'kds',
  'kitchen',
  'driver',
  'dashboard',
  'app',
  'super-admin',
  'superadmin',
  'pos',
  'scan',
  'scanner',
  'track',
  'onboarding',
  'owner',
  'store',
  'store-admin',
  't',
  'health',
  'robots.txt',
  'sitemap.xml',
  'favicon.ico',
  'favicon.png',
  'manifest.json',
  'manifest.webmanifest',
  'sw.js',
]);

const STORE_PORTAL_SEGMENTS = new Set([
  'cashier',
  'pos',
  'scan',
  'scanner',
  'loyalty',
  'admin',
  'merchant',
  'store',
  'store-admin',
  'owner',
  'dashboard',
  'kds',
  'kitchen',
  'driver',
]);

const LEGACY_PREFIX_PORTALS = new Set([
  'app',
  'cashier',
  'pos',
  'scan',
  'scanner',
  'admin',
  'kds',
  'kitchen',
  'driver',
]);

const TENANT_PORTAL_SEGMENTS = new Set([
  'super-admin',
  'superadmin',
  'partner',
]);

export interface EdgeEnv {
  SUPABASE_URL?: string;
  VITE_SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  [key: string]: unknown;
}

export interface DynamicPwaMetadata {
  kind: 'store' | 'tenant';
  storeSlug?: string;
  tenantSlug?: string;
  portal: string;
  title: string;
  shortName: string;
  description: string;
  themeColor: string;
  backgroundColor: string;
  iconUrl: string;
  iconMimeType: string;
  startUrl: string;
  scope: string;
  manifestId: string;
  manifestHref: string;
}

export function isStaticFilePath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  if (
    lower.startsWith('/assets/') ||
    lower.startsWith('/sounds/') ||
    lower.startsWith('/.well-known/') ||
    lower === '/sw.js'
  ) {
    return true;
  }
  return /\.(?:js|mjs|css|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot|otf|json|webmanifest|map|txt|xml|mp3|wav|ogg|m4a|mp4|webm|pdf|pkpass)$/i.test(
    lower
  );
}

export function detectIconMimeType(iconUrl: string): string {
  const clean = String(iconUrl || '').trim().toLowerCase();
  if (clean.startsWith('data:image/')) {
    const match = clean.match(/^data:(image\/[a-z0-9+.-]+)/i);
    if (match) return match[1];
  }
  const withoutQuery = clean.split('?')[0].split('#')[0];
  if (withoutQuery.endsWith('.svg')) return 'image/svg+xml';
  if (withoutQuery.endsWith('.webp')) return 'image/webp';
  if (withoutQuery.endsWith('.jpg') || withoutQuery.endsWith('.jpeg')) return 'image/jpeg';
  if (withoutQuery.endsWith('.ico')) return 'image/x-icon';
  if (withoutQuery.endsWith('.gif')) return 'image/gif';
  return 'image/png';
}

export function normalizePortalName(portal: string | null | undefined): string {
  const p = String(portal || '').trim().toLowerCase();
  if (p === 'cashier' || p === 'pos') return 'cashier';
  if (p === 'scan' || p === 'scanner') return 'scan';
  if (
    p === 'admin' ||
    p === 'merchant' ||
    p === 'store' ||
    p === 'store-admin' ||
    p === 'owner' ||
    p === 'dashboard'
  ) {
    return 'admin';
  }
  if (p === 'kds' || p === 'kitchen') return 'kds';
  if (p === 'driver') return 'driver';
  if (p === 'super-admin' || p === 'superadmin') return 'super-admin';
  if (p === 'partner') return 'partner';
  return 'customer';
}

export function buildCanonicalStorePath(storeSlug: string, portal?: string | null): string {
  const cleanSlug = encodeURIComponent(storeSlug.trim().toLowerCase());
  const norm = normalizePortalName(portal);
  if (norm === 'cashier' || norm === 'scan' || norm === 'admin' || norm === 'kds' || norm === 'driver') {
    return `/${cleanSlug}/${norm}`;
  }
  return `/${cleanSlug}`;
}

export function buildCanonicalTenantPath(tenantSlug: string, portal?: string | null): string {
  const cleanSlug = encodeURIComponent(tenantSlug.trim().toLowerCase());
  const norm = normalizePortalName(portal);
  if (norm === 'super-admin' || norm === 'partner') {
    return `/t/${cleanSlug}/${norm}`;
  }
  return `/t/${cleanSlug}`;
}

export function escapeHtmlAttr(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function resolveAbsoluteIconUrl(rawUrl: string | null | undefined, origin: string): string {
  const candidate = String(rawUrl || '').trim();
  if (!candidate) return `${origin}/favicon.png`;
  if (
    candidate.startsWith('https://') ||
    candidate.startsWith('http://') ||
    candidate.startsWith('data:image/')
  ) {
    return candidate;
  }
  if (candidate.startsWith('//')) return `https:${candidate}`;
  if (candidate.startsWith('/')) return `${origin}${candidate}`;
  return `${origin}/${candidate}`;
}

function safeDecodeSegment(seg: string): string {
  try {
    return decodeURIComponent(seg).trim().toLowerCase();
  } catch {
    return seg.trim().toLowerCase();
  }
}

interface ParsedRouteTarget {
  storeSlug: string;
  tenantSlug: string;
  portal: string;
}

function extractRouteTarget(url: URL, explicitStartUrl?: string | null): ParsedRouteTarget {
  const params = url.searchParams;
  let storeSlug = (params.get('store') || '').trim().toLowerCase();
  let tenantSlug = (params.get('tenant') || '').trim().toLowerCase();
  let portal = (params.get('portal') || '').trim().toLowerCase();

  let inspectPath = url.pathname;
  let inspectSearch = '';
  if (explicitStartUrl && explicitStartUrl.trim()) {
    try {
      const startParsed = new URL(explicitStartUrl, url.origin);
      inspectPath = startParsed.pathname;
      inspectSearch = startParsed.search;
    } catch {
      inspectPath = explicitStartUrl.split('?')[0] || url.pathname;
    }
  }

  if (inspectSearch) {
    const startParams = new URLSearchParams(inspectSearch);
    if (!storeSlug && startParams.get('store')) {
      storeSlug = (startParams.get('store') || '').trim().toLowerCase();
    }
    if (!tenantSlug && startParams.get('tenant')) {
      tenantSlug = (startParams.get('tenant') || '').trim().toLowerCase();
    }
    if (!portal && startParams.get('portal')) {
      portal = (startParams.get('portal') || '').trim().toLowerCase();
    }
  }

  const segs = inspectPath.split('/').filter(Boolean).map(safeDecodeSegment);

  if (!storeSlug && !tenantSlug) {
    if (segs[0] === 't' && segs[1]) {
      tenantSlug = segs[1];
      if (!portal && segs[2]) portal = segs[2];
    } else if (segs.length >= 2 && !RESERVED_SLUGS.has(segs[0]) && STORE_PORTAL_SEGMENTS.has(segs[1])) {
      storeSlug = segs[0];
      if (!portal) portal = segs[1];
    } else if (segs.length >= 2 && LEGACY_PREFIX_PORTALS.has(segs[0]) && !RESERVED_SLUGS.has(segs[1])) {
      storeSlug = segs[1];
      if (!portal) portal = segs[0] === 'app' ? 'customer' : segs[0];
    } else if (segs.length === 1 && !RESERVED_SLUGS.has(segs[0]) && !segs[0].includes('.')) {
      storeSlug = segs[0];
      if (!portal) portal = 'customer';
    } else if (segs.length >= 1 && TENANT_PORTAL_SEGMENTS.has(segs[0])) {
      if (!portal) portal = segs[0];
    }
  }

  return {
    storeSlug,
    tenantSlug,
    portal: normalizePortalName(portal),
  };
}

export function getLegacyRedirectUrl(url: URL): string | null {
  const params = url.searchParams;
  const queryStore = (params.get('store') || '').trim().toLowerCase();
  const queryTenant = (params.get('tenant') || '').trim().toLowerCase();
  const queryPortal = (params.get('portal') || '').trim().toLowerCase();
  const segs = url.pathname.split('/').filter(Boolean).map(safeDecodeSegment);

  let targetPath: string | null = null;
  const preservedParams = new URLSearchParams(params);
  preservedParams.delete('store');
  preservedParams.delete('portal');
  preservedParams.delete('tenant');

  if (queryStore) {
    targetPath = buildCanonicalStorePath(queryStore, queryPortal);
  } else if (queryTenant && (url.pathname === '/' || url.pathname === '/super-admin' || url.pathname === '/partner')) {
    const inferredPortal =
      queryPortal ||
      (url.pathname === '/super-admin' ? 'super-admin' : url.pathname === '/partner' ? 'partner' : '');
    targetPath = buildCanonicalTenantPath(queryTenant, inferredPortal);
  } else if (segs.length >= 2 && LEGACY_PREFIX_PORTALS.has(segs[0]) && !RESERVED_SLUGS.has(segs[1])) {
    const portalFromPrefix = segs[0] === 'app' ? segs[2] || queryPortal || 'customer' : segs[0];
    targetPath = buildCanonicalStorePath(segs[1], portalFromPrefix);
  } else if (segs.length >= 2 && !RESERVED_SLUGS.has(segs[0]) && STORE_PORTAL_SEGMENTS.has(segs[1])) {
    const canonical = buildCanonicalStorePath(segs[0], segs[1]);
    if (canonical !== url.pathname) {
      targetPath = canonical;
    }
  }

  if (!targetPath) return null;

  const qs = preservedParams.toString();
  const targetFull = `${url.origin}${targetPath}${qs ? `?${qs}` : ''}`;
  if (targetFull === url.toString()) return null;
  return targetFull;
}

async function callSupabaseRpc(
  supabaseUrl: string,
  anonKey: string,
  rpcName: string,
  body: Record<string, unknown>
): Promise<any> {
  const endpoint = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/rpc/${rpcName}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (Array.isArray(data)) return data[0] ?? null;
  return data ?? null;
}

async function fetchRpcWithFallback(
  env: EdgeEnv | undefined,
  rpcName: string,
  body: Record<string, unknown>
): Promise<any> {
  try {
    const primary = await callSupabaseRpc(PRIMARY_SUPABASE_URL, PRIMARY_SUPABASE_ANON_KEY, rpcName, body);
    if (primary) return primary;
  } catch {
    // Fallback below if primary DB call failed
  }

  const envUrl = String(env?.SUPABASE_URL || env?.VITE_SUPABASE_URL || '').trim();
  const envKey = String(env?.SUPABASE_ANON_KEY || env?.VITE_SUPABASE_ANON_KEY || '').trim();
  if (envUrl && envKey && envUrl !== PRIMARY_SUPABASE_URL) {
    try {
      return await callSupabaseRpc(envUrl, envKey, rpcName, body);
    } catch {
      return null;
    }
  }

  return null;
}

function getDefaultTenantFallback(hostname: string, tenantSlug: string): {
  brandName: string;
  themeColor: string;
  tagline: string;
} {
  const check = `${tenantSlug} ${hostname}`.toLowerCase();
  if (check.includes('sdeemalathr') || check.includes('sadim') || check.includes('sadeem')) {
    return {
      brandName: 'سديم الأثر',
      themeColor: '#10B981',
      tagline: 'منصة سديم الأثر السحابية للولاء والمبيعات الذكية',
    };
  }
  if (check.includes('myradar') || check.includes('radar')) {
    return {
      brandName: 'رادار',
      themeColor: '#F59E0B',
      tagline: 'منصة رادار السحابية للولاء والمبيعات الذكية',
    };
  }
  return {
    brandName: 'منصة الأثر',
    themeColor: '#0F172A',
    tagline: 'منصة الأثر السحابية للولاء والمبيعات الذكية',
  };
}

function getStorePortalTitle(storeName: string, portal: string): {
  title: string;
  shortName: string;
  description: string;
} {
  switch (portal) {
    case 'cashier':
      return {
        title: `كاشير - ${storeName}`,
        shortName: `كاشير ${storeName}`,
        description: `نقطة بيع وكاشير ${storeName}`,
      };
    case 'admin':
      return {
        title: `إدارة - ${storeName}`,
        shortName: `إدارة ${storeName}`,
        description: `لوحة إدارة متجر ${storeName}`,
      };
    case 'scan':
      return {
        title: `الماسح - ${storeName}`,
        shortName: `ماسح ${storeName}`,
        description: `ماسح نقاط ومكافآت ${storeName}`,
      };
    case 'kds':
      return {
        title: `المطبخ - ${storeName}`,
        shortName: `مطبخ ${storeName}`,
        description: `شاشة تحضير طلبات ${storeName}`,
      };
    case 'driver':
      return {
        title: `التوصيل - ${storeName}`,
        shortName: `توصيل ${storeName}`,
        description: `بوابة التوصيل لمتجر ${storeName}`,
      };
    default:
      return {
        title: storeName,
        shortName: storeName,
        description: `بوابة عملاء ومكافآت ${storeName}`,
      };
  }
}

export async function resolveDynamicPwaMetadata(
  request: Request,
  env?: EdgeEnv
): Promise<DynamicPwaMetadata> {
  const url = new URL(request.url);
  const explicitStart = url.searchParams.get('start_url');
  const { storeSlug, tenantSlug, portal } = extractRouteTarget(url, explicitStart);
  const hostClean = url.hostname.replace(/^www\./i, '').toLowerCase();

  const manifestParams = new URLSearchParams();
  if (portal) manifestParams.set('portal', portal);

  if (storeSlug) {
    const store = await fetchRpcWithFallback(env, 'get_public_store_by_slug', {
      p_slug: storeSlug,
    });

    if (store && (store.name || store.slug)) {
      const storeName = String(store.name || store.slug || storeSlug).trim();
      const canonicalSlug = String(store.slug || storeSlug).trim().toLowerCase();
      const canonicalPath = buildCanonicalStorePath(canonicalSlug, portal);
      const isLoyaltyOnly = store.fulfillment_settings?.enable_pos === false;
      const effectivePortal = portal === 'cashier' && isLoyaltyOnly ? 'scan' : portal;
      const { title, shortName, description } = getStorePortalTitle(storeName, effectivePortal);
      const iconUrl = resolveAbsoluteIconUrl(store.logo_url, url.origin);
      const themeColor = String(store.primary_color || '#0F172A').trim();

      manifestParams.set('store', canonicalSlug);
      manifestParams.set('start_url', canonicalPath);

      return {
        kind: 'store',
        storeSlug: canonicalSlug,
        portal: effectivePortal,
        title,
        shortName,
        description,
        themeColor,
        backgroundColor: '#0B0F17',
        iconUrl,
        iconMimeType: detectIconMimeType(iconUrl),
        startUrl: `${url.origin}${canonicalPath}`,
        scope: `${url.origin}/${encodeURIComponent(canonicalSlug)}`,
        manifestId: canonicalPath,
        manifestHref: `/api/manifest?${manifestParams.toString()}`,
      };
    }
  }

  // Tenant / Agent resolution (NEVER exposes a store icon or store name here)
  let tenant: any = null;
  if (tenantSlug) {
    tenant = await fetchRpcWithFallback(env, 'get_active_tenant_by_domain', {
      p_host: tenantSlug,
    });
  }
  if (!tenant) {
    tenant = await fetchRpcWithFallback(env, 'get_active_tenant_by_domain', {
      p_host: hostClean,
    });
  }

  const fallback = getDefaultTenantFallback(hostClean, tenantSlug);
  const brandName = String(tenant?.brand_name || tenant?.name || fallback.brandName).trim();
  const themeColor = String(tenant?.primary_color_hex || fallback.themeColor).trim();
  const rawIcon = tenant?.favicon_url || tenant?.logo_url || '/favicon.png';
  const iconUrl = resolveAbsoluteIconUrl(rawIcon, url.origin);
  const resolvedTenantSlug = String(tenant?.slug || tenantSlug || '').trim().toLowerCase();
  const tagline = String(tenant?.tagline || fallback.tagline).trim();

  let canonicalTenantPath = '/';
  if (resolvedTenantSlug && url.pathname.toLowerCase().startsWith('/t/')) {
    canonicalTenantPath = buildCanonicalTenantPath(resolvedTenantSlug, portal);
  } else if (portal === 'super-admin' || portal === 'partner') {
    canonicalTenantPath = `/${portal}`;
  } else if (url.pathname && url.pathname !== '/' && !url.pathname.startsWith('/api/')) {
    canonicalTenantPath = url.pathname;
  }

  let pageTitle = `${brandName} | منصة الولاء والمبيعات الذكية`;
  if (portal === 'super-admin') {
    pageTitle = `إدارة ${brandName} المركزية`;
  } else if (portal === 'partner') {
    pageTitle = `بوابة شركاء ${brandName}`;
  }

  if (resolvedTenantSlug) {
    manifestParams.set('tenant', resolvedTenantSlug);
  }
  manifestParams.set('start_url', canonicalTenantPath);

  return {
    kind: 'tenant',
    tenantSlug: resolvedTenantSlug || undefined,
    portal,
    title: pageTitle,
    shortName: brandName,
    description: tagline,
    themeColor,
    backgroundColor: '#0B0F17',
    iconUrl,
    iconMimeType: detectIconMimeType(iconUrl),
    startUrl: `${url.origin}${canonicalTenantPath}`,
    scope: `${url.origin}/`,
    manifestId: canonicalTenantPath === '/' ? '/' : canonicalTenantPath,
    manifestHref: `/api/manifest?${manifestParams.toString()}`,
  };
}

export function buildManifestJson(meta: DynamicPwaMetadata): Record<string, unknown> {
  const origin = (() => {
    try {
      return new URL(meta.startUrl).origin;
    } catch {
      return '';
    }
  })();
  const bgHex = String(meta.backgroundColor || '#0F172A').replace('#', '') || '0F172A';
  const buildIconSrc = (size: 192 | 512, maskable = false) => {
    if (origin && (meta.iconUrl.startsWith('https://') || meta.iconUrl.startsWith('http://'))) {
      return `${origin}/api/pwa-icon?size=${size}&bg=${encodeURIComponent(bgHex)}&url=${encodeURIComponent(meta.iconUrl)}${maskable ? '&maskable=1' : ''}`;
    }
    return origin ? `${origin}/icon-${size}.png` : `/icon-${size}.png`;
  };

  return {
    id: meta.manifestId,
    name: meta.kind === 'store' ? meta.title : meta.shortName,
    short_name: meta.shortName,
    description: meta.description,
    start_url: meta.startUrl,
    scope: meta.scope,
    display: 'standalone',
    orientation: 'portrait-primary',
    background_color: meta.backgroundColor,
    theme_color: meta.themeColor,
    icons: [
      {
        src: buildIconSrc(192),
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: buildIconSrc(512),
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: buildIconSrc(512, true),
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}

function replaceOrAppendMeta(
  html: string,
  attrName: 'name' | 'property',
  attrVal: string,
  content: string
): string {
  const safeContent = escapeHtmlAttr(content);
  const regex = new RegExp(
    `<meta\\b[^>]*\\b${attrName}=["']${attrVal}["'][^>]*>`,
    'i'
  );
  const tag = `<meta ${attrName}="${attrVal}" content="${safeContent}" />`;
  if (regex.test(html)) {
    return html.replace(regex, tag);
  }
  return html.replace('</head>', `    ${tag}\n  </head>`);
}

function replaceOrAppendLink(
  html: string,
  relValue: string,
  href: string,
  extraAttrs = ''
): string {
  const safeHref = escapeHtmlAttr(href);
  const escapedRel = relValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(
    `<link\\b[^>]*\\brel=["']${escapedRel}["'][^>]*>`,
    'i'
  );
  const tag = `<link rel="${relValue}" ${extraAttrs ? `${extraAttrs} ` : ''}href="${safeHref}" />`;
  if (regex.test(html)) {
    return html.replace(regex, tag);
  }
  return html.replace('</head>', `    ${tag}\n  </head>`);
}

export function injectPwaHtmlMeta(html: string, meta: DynamicPwaMetadata): string {
  let out = html;

  // 1. Document title
  if (/<title>[\s\S]*?<\/title>/i.test(out)) {
    out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlText(meta.title)}</title>`);
  } else {
    out = out.replace('</head>', `    <title>${escapeHtmlText(meta.title)}</title>\n  </head>`);
  }

  // 2. Meta tags for iOS / Android PWA & link previews
  out = replaceOrAppendMeta(out, 'name', 'apple-mobile-web-app-title', meta.shortName);
  out = replaceOrAppendMeta(out, 'name', 'application-name', meta.shortName);
  out = replaceOrAppendMeta(out, 'name', 'theme-color', meta.themeColor);
  out = replaceOrAppendMeta(out, 'name', 'description', meta.description);
  out = replaceOrAppendMeta(out, 'property', 'og:title', meta.title);
  out = replaceOrAppendMeta(out, 'property', 'og:description', meta.description);
  out = replaceOrAppendMeta(out, 'property', 'og:image', meta.iconUrl);

  // 3. Icons & Manifest
  const origin = (() => {
    try {
      return new URL(meta.startUrl).origin;
    } catch {
      return '';
    }
  })();
  const bgHex = String(meta.backgroundColor || '#0F172A').replace('#', '') || '0F172A';
  const appleIconUrl =
    origin && (meta.iconUrl.startsWith('https://') || meta.iconUrl.startsWith('http://'))
      ? `${origin}/api/pwa-icon?size=192&bg=${encodeURIComponent(bgHex)}&url=${encodeURIComponent(meta.iconUrl)}`
      : origin
        ? `${origin}/icon-192.png`
        : '/icon-192.png';

  out = replaceOrAppendLink(out, 'icon', meta.iconUrl, `type="${escapeHtmlAttr(meta.iconMimeType)}"`);
  out = replaceOrAppendLink(out, 'shortcut icon', meta.iconUrl, `type="${escapeHtmlAttr(meta.iconMimeType)}"`);
  out = replaceOrAppendLink(out, 'apple-touch-icon', appleIconUrl, 'sizes="180x180"');
  out = replaceOrAppendLink(out, 'manifest', meta.manifestHref, 'id="app-manifest"');

  return out;
}
