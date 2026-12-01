import { Store } from '../types';
import { getActiveTenantConfig } from '../config/tenant';

let activeBlobUrl: string | null = null;

function generateStoreSvgIcon(storeName: string, primaryColor: string, secondaryColor: string): string {
  const char = (storeName || 'ST').trim().slice(0, 2).toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192" width="192" height="192">
    <rect width="192" height="192" rx="42" fill="${primaryColor}" />
    <circle cx="96" cy="96" r="70" fill="none" stroke="${secondaryColor}" stroke-width="4" stroke-dasharray="8 6" opacity="0.6" />
    <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#FFFFFF" font-family="sans-serif" font-weight="900" font-size="64" letter-spacing="1">
      ${char}
    </text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * ⚡ Generates and sets a perfectly circular favicon (like Apple & Google)
 */
export function setCircularFavicon(url: string) {
  if (typeof window === 'undefined' || !url) return;
  let favicon = (document.getElementById('app-favicon') || document.querySelector('link[rel="icon"]')) as HTMLLinkElement;
  if (!favicon) {
    favicon = document.createElement('link');
    favicon.rel = 'icon';
    document.head.appendChild(favicon);
  }

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    try {
      const size = 64;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, size, size);
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(img, 0, 0, size, size);
        favicon.href = canvas.toDataURL('image/png');
        favicon.type = 'image/png';
        return;
      }
    } catch {}
    favicon.href = url;
  };
  img.onerror = () => {
    favicon.href = url;
  };
  img.src = url;
}

/**
 * Updates dynamic PWA manifest, Apple touch icon, meta tags, and title based on current store & portal.
 * Respects Active Tenant Branding (White-Label) across all portals.
 */
export function updateDynamicPWA(store: Store | null, portal: string = 'customer') {
  if (typeof window === 'undefined') return;

  const tenant = getActiveTenantConfig();
  const tenantBrand = tenant.brandName || 'المنصة السحابية';
  const tenantLogo = tenant.faviconUrl || tenant.logoUrl || '/favicon.png';

  let pageTitle = tenantBrand;
  let manifestName = `${tenantBrand} للولاء الذكي`;
  let manifestShortName = tenant.brandEnglishName || tenantBrand;
  let primaryColor = tenant.primaryColorHex || '#0B0F17';
  let secondaryColor = tenant.accentColorHex || '#F59E0B';

  const effectiveStore =
    portal === 'super-admin' ||
    portal === 'partner' ||
    portal === 'join' ||
    portal === 'partner-landing'
      ? null
      : store;

  switch (portal) {
    case 'super-admin':
      pageTitle = `بوابة المالك | ${tenantBrand}`;
      manifestName = `منصة ${tenantBrand}`;
      manifestShortName = tenantBrand;
      primaryColor = '#0B0F17';
      secondaryColor = tenant.primaryColorHex || '#F59E0B';
      break;

    case 'partner':
      pageTitle = `بوابة الشريك | ${tenantBrand}`;
      manifestName = `شركاء ${tenantBrand}`;
      manifestShortName = tenantBrand;
      primaryColor = '#0B0F17';
      secondaryColor = '#10B981';
      break;

    case 'admin':
      pageTitle = effectiveStore?.name ? `${effectiveStore.name} - الإدارة` : 'لوحة التاجر';
      manifestName = effectiveStore?.name
        ? `${effectiveStore.name} - الإدارة`
        : 'لوحة تحكم التاجر';
      manifestShortName = effectiveStore?.name ? `${effectiveStore.name} إدارة` : 'إدارة المتجر';
      primaryColor = effectiveStore?.primary_color || '#0F172A';
      secondaryColor = effectiveStore?.secondary_color || '#F59E0B';
      break;

    case 'scanner':
      pageTitle = effectiveStore?.name
        ? `${effectiveStore.name} - ماسح الولاء`
        : 'بوابة ماسح الولاء';
      manifestName = effectiveStore?.name
        ? `${effectiveStore.name} - ماسح الولاء`
        : `ماسح الولاء | ${tenantBrand}`;
      manifestShortName = effectiveStore?.name
        ? `${effectiveStore.name} ماسح`
        : 'ماسح الولاء';
      primaryColor = effectiveStore?.primary_color || '#0F172A';
      secondaryColor = effectiveStore?.secondary_color || '#F59E0B';
      break;

    case 'cashier':
      pageTitle = effectiveStore?.name
        ? `${effectiveStore.name} - الكاشير`
        : 'نظام الكاشير';
      manifestName = effectiveStore?.name
        ? `${effectiveStore.name} - الكاشير`
        : `كاشير ${tenantBrand}`;
      manifestShortName = effectiveStore?.name
        ? `${effectiveStore.name} POS`
        : 'الكاشير';
      primaryColor = effectiveStore?.primary_color || '#0F172A';
      secondaryColor = effectiveStore?.secondary_color || '#F59E0B';
      break;

    case 'kds':
      pageTitle = effectiveStore?.name
        ? `${effectiveStore.name} - شاشة المطبخ KDS`
        : 'شاشة المطبخ والعرض';
      manifestName = effectiveStore?.name
        ? `${effectiveStore.name} - المطبخ`
        : 'شاشة العرض المباشر';
      manifestShortName = effectiveStore?.name ? `${effectiveStore.name} KDS` : 'شاشة KDS';
      primaryColor = '#0F172A';
      secondaryColor = '#F59E0B';
      break;

    case 'driver':
      pageTitle = effectiveStore?.name
        ? `${effectiveStore.name} - تطبيق كابتن التوصيل 🛵`
        : `كابتن التوصيل | ${tenantBrand}`;
      manifestName = effectiveStore?.name
        ? `${effectiveStore.name} - السائق`
        : `كابتن توصيل ${tenantBrand}`;
      manifestShortName = effectiveStore?.name
        ? `${effectiveStore.name} سائق`
        : 'كابتن التوصيل';
      primaryColor = effectiveStore?.primary_color || '#0F172A';
      secondaryColor = effectiveStore?.secondary_color || '#F59E0B';
      break;

    case 'customer':
      pageTitle = effectiveStore?.name
        ? effectiveStore.name
        : 'بطاقة الولاء';
      manifestName = effectiveStore?.name
        ? effectiveStore.name
        : 'محفظة الولاء';
      manifestShortName = effectiveStore?.name || 'بطاقتي';
      primaryColor = effectiveStore?.primary_color || '#0F172A';
      secondaryColor = effectiveStore?.secondary_color || '#F59E0B';
      break;

    case 'join':
      pageTitle = tenantBrand;
      manifestName = `انضم إلى ${tenantBrand}`;
      manifestShortName = tenantBrand;
      primaryColor = '#0B0F17';
      secondaryColor = '#F59E0B';
      break;

    case 'partner-landing':
      pageTitle = `بوابة الشريك | ${tenantBrand}`;
      manifestName = `شركاء ${tenantBrand}`;
      manifestShortName = tenantBrand;
      primaryColor = '#0B0F17';
      secondaryColor = '#10B981';
      break;

    case 'onboarding':
      pageTitle = effectiveStore?.name ? `${effectiveStore.name} - إعداد المتجر` : `بوابة إعداد المتجر | ${tenantBrand}`;
      manifestName = `تأسيس المتجر | ${tenantBrand}`;
      manifestShortName = 'تأسيس متجر';
      primaryColor = '#0B0F17';
      secondaryColor = '#F59E0B';
      break;

    default:
      pageTitle = tenantBrand;
      manifestName = tenantBrand;
      manifestShortName = tenantBrand;
  }

  // Determine active icon: Store custom logo -> Store SVG icon -> Tenant logo
  let storeIconUrl = tenantLogo;
  if (effectiveStore) {
    if (effectiveStore.logo_url && effectiveStore.logo_url.trim()) {
      storeIconUrl = effectiveStore.logo_url;
    } else {
      storeIconUrl = generateStoreSvgIcon(effectiveStore.name || 'ST', primaryColor, secondaryColor);
    }
  }

  const slug = effectiveStore?.slug || '';
  const currentParams = new URLSearchParams(window.location.search);
  const tenantPathMatch = window.location.pathname.match(/^\/t\/([^/]+)/i);
  const pathTenant = tenantPathMatch ? decodeURIComponent(tenantPathMatch[1]).trim().toLowerCase() : '';
  const urlTenant = pathTenant || (currentParams.get('tenant') || '').trim().toLowerCase();
  const activeTenantId = urlTenant || (tenant.tenantId && tenant.tenantId !== 'radar' ? tenant.tenantId : '');

  const buildCleanStartUrl = () => {
    if (slug) {
      const currentPathLower = window.location.pathname.toLowerCase();
      if (portal === 'cashier' || portal === 'scanner') {
        if (
          currentPathLower === `/${slug.toLowerCase()}/pos` ||
          currentPathLower === `/${slug.toLowerCase()}/cashier` ||
          currentPathLower === `/${slug.toLowerCase()}/scan` ||
          currentPathLower === `/${slug.toLowerCase()}/scanner`
        ) {
          return window.location.pathname;
        }
        return portal === 'scanner' ? `/${slug}/scan` : `/${slug}/cashier`;
      }
      if (portal === 'admin') return `/${slug}/admin`;
      if (portal === 'kds') return `/${slug}/kds`;
      if (portal === 'driver') return `/${slug}/driver`;
      return `/${slug}`;
    }
    if (activeTenantId) {
      if (portal === 'super-admin') return `/t/${encodeURIComponent(activeTenantId)}/super-admin`;
      if (portal === 'partner') return `/t/${encodeURIComponent(activeTenantId)}/partner`;
      return `/t/${encodeURIComponent(activeTenantId)}`;
    }
    if (portal === 'super-admin') return '/super-admin';
    if (portal === 'partner') return '/partner';
    if (portal === 'join') return window.location.pathname === '/join' ? '/join' : '/';
    return `${window.location.pathname}${window.location.search}`;
  };

  const startUrl = buildCleanStartUrl();

  // 2. Inject or Update Dynamic Manifest Link (preserve Edge-injected manifest href when identical)
  try {
    if (activeBlobUrl) {
      URL.revokeObjectURL(activeBlobUrl);
      activeBlobUrl = null;
    }

    let manifestLink = document.querySelector('link[rel="manifest"]') as HTMLLinkElement;
    if (!manifestLink) {
      manifestLink = document.createElement('link');
      manifestLink.rel = 'manifest';
      document.head.appendChild(manifestLink);
    }
    const manifestParams = new URLSearchParams();
    manifestParams.set('portal', portal);
    if (slug) manifestParams.set('store', slug);
    if (activeTenantId && !slug) manifestParams.set('tenant', activeTenantId);
    manifestParams.set('start_url', startUrl);
    const expectedManifestHref = `/api/manifest?${manifestParams.toString()}`;
    if (manifestLink.getAttribute('href') !== expectedManifestHref) {
      manifestLink.href = expectedManifestHref;
    }
  } catch (e) {
    console.warn('Dynamic manifest link error:', e);
  }

  // 3. Apple Touch Icon (strictly opaque PNG via same-origin proxy for iOS Safari)
  let appleTouchIcon = document.querySelector('link[rel="apple-touch-icon"]') as HTMLLinkElement;
  if (!appleTouchIcon) {
    appleTouchIcon = document.createElement('link');
    appleTouchIcon.rel = 'apple-touch-icon';
    appleTouchIcon.setAttribute('sizes', '180x180');
    document.head.appendChild(appleTouchIcon);
  }
  const appleBgHex = primaryColor.replace('#', '') || '0F172A';
  appleTouchIcon.href =
    storeIconUrl.startsWith('https://') || storeIconUrl.startsWith('http://')
      ? `/api/pwa-icon?size=192&bg=${encodeURIComponent(appleBgHex)}&url=${encodeURIComponent(storeIconUrl)}`
      : '/icon-192.png';

  // 4. Favicon - Strictly sets the tab icon to a perfectly circular logo (like Apple & Google)!
  setCircularFavicon(storeIconUrl);

  // 5. Apple Mobile Web App Title
  let appleTitleMeta = document.querySelector('meta[name="apple-mobile-web-app-title"]') as HTMLMetaElement;
  if (!appleTitleMeta) {
    appleTitleMeta = document.createElement('meta');
    appleTitleMeta.name = 'apple-mobile-web-app-title';
    document.head.appendChild(appleTitleMeta);
  }
  appleTitleMeta.content = manifestShortName;

  // 6. Theme Color Meta
  let themeColorMeta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement;
  if (!themeColorMeta) {
    themeColorMeta = document.createElement('meta');
    themeColorMeta.name = 'theme-color';
    document.head.appendChild(themeColorMeta);
  }
  themeColorMeta.content = secondaryColor;

  // 7. Page Document Title - Completely dynamic based on tenantBrand
  document.title = pageTitle;
}
