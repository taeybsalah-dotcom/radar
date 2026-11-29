// ماكينة حفظ بطاقات Google Wallet الرسمية (Cloudflare Pages Function)
// المسار: POST /api/wallet/google-save
// تستقبل: { store_id: string, customer_id?: string, payload?: any }
import {
  buildStampStripPublicUrl,
  ensureReadablePassColors,
} from '../../../src/lib/walletStampStripPng';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
}

function base64UrlEncode(data: Uint8Array | string): string {
  let binStr = '';
  if (typeof data === 'string') {
    binStr = btoa(unescape(encodeURIComponent(data)));
  } else {
    for (let i = 0; i < data.length; i++) {
      binStr += String.fromCharCode(data[i]);
    }
    binStr = btoa(binStr);
  }
  return binStr.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToBinary(pem: string): Uint8Array {
  const b64 = pem
    .replace(/-----BEGIN (?:RSA )?PRIVATE KEY-----/g, '')
    .replace(/-----END (?:RSA )?PRIVATE KEY-----/g, '')
    .replace(/[\r\n\s]/g, '');
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

function cleanTextNoEmoji(str: string): string {
  if (!str || typeof str !== 'string') return '';
  return str
    .replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F900}-\u{1F9FF}\u{1F018}-\u{1F270}\u{2388}\u{2B05}\u{2B06}\u{2B07}\u{2B1B}\u{2B1C}\u{2B50}\u{2B55}\u{FE00}-\u{FE0F}]/gu, '')
    .trim();
}

function getSecureLogoUrl(url?: string | null): string {
  const fallback = 'https://sdeemalathr.com/assets/default-logo.png';
  if (!url || typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return fallback;
  const lower = trimmed.toLowerCase();
  if (lower.includes('.svg') || lower.includes('.gif')) {
    return fallback;
  }
  const httpsUrl = trimmed.startsWith('https://')
    ? trimmed
    : trimmed.startsWith('http://')
      ? trimmed.replace(/^http:\/\//, 'https://')
      : trimmed.startsWith('//')
        ? `https:${trimmed}`
        : trimmed.startsWith('/')
          ? `https://sdeemalathr.com${trimmed}`
          : '';
  if (!httpsUrl) return fallback;
  // Ensure PNG logo with safe contain framing so Google Wallet circle mask never clips edges
  if (lower.includes('.webp') || !lower.includes('wsrv.nl')) {
    return `https://wsrv.nl/?url=${encodeURIComponent(httpsUrl)}&output=png&w=256&h=256&fit=contain&cbg=ffffff`;
  }
  return httpsUrl;
}

async function restGet(supabaseUrl: string, serviceKey: string, path: string): Promise<any[]> {
  const res = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    },
  });
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

export async function onRequestPost(context: any): Promise<Response> {
  const { request, env } = context;

  const supabaseUrl = String(
    env.SUPABASE_URL || env.VITE_SUPABASE_URL || 'https://zagpvflyizbmzsbmhnts.supabase.co'
  ).replace(/\/$/, '');
  const serviceKey = String(
    env.SUPABASE_SERVICE_ROLE_KEY ||
    env.SUPABASE_SERVICE_ROLE_KE ||
    env.SERVICE_ROLE_KEY ||
    ''
  ).trim();

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const { store_id, customer_id, payload } = body;
  if (!store_id) {
    return new Response(JSON.stringify({ success: false, error: 'معرّف المتجر مطلوب' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
    });
  }

  try {
    // 1. جلب بيانات المتجر
    let store: any = null;
    if (supabaseUrl && serviceKey) {
      const stores = await restGet(
        supabaseUrl,
        serviceKey,
        `stores?id=eq.${store_id}&select=id,slug,name,primary_color,secondary_color,points_per_riyal,manager_contact,logo_url,fulfillment_settings&limit=1`
      );
      if (stores[0]) {
        store = stores[0];
        if (store.manager_contact && !store.phone) {
          store.phone = store.manager_contact;
        }
      }
    }

    // 2. جلب إعدادات بطاقة المحفظة للمتجر (الأختام، الألوان، النمط)
    let walletConfig: any = null;
    let tableConfig: any = null;
    if (supabaseUrl && serviceKey && store) {
      const passConfigs = await restGet(
        supabaseUrl,
        serviceKey,
        `store_wallet_pass_configs?store_id=eq.${store.id}&select=*&limit=1`
      );
      if (passConfigs[0]) tableConfig = passConfigs[0];

      const embeddedConfig = store.fulfillment_settings?.wallet_pass_config || null;
      if (tableConfig && embeddedConfig) {
        const tableTime = new Date(tableConfig.updated_at || 0).getTime();
        const embeddedTime = new Date(embeddedConfig.updated_at || 0).getTime();
        walletConfig = embeddedTime >= tableTime ? embeddedConfig : tableConfig;
      } else {
        walletConfig = embeddedConfig || tableConfig;
      }
    }

    // 3. جلب بيانات العميل
    let customer: any = null;
    if (supabaseUrl && serviceKey && customer_id && customer_id !== 'guest') {
      const customers = await restGet(
        supabaseUrl,
        serviceKey,
        `store_customers?id=eq.${customer_id}&select=*&limit=1`
      );
      if (customers[0]) customer = customers[0];
    }

    // 4. جلب اعتمادات محفظة قوقل من قاعدة البيانات
    let platformData: any = null;
    if (supabaseUrl && serviceKey) {
      const integrations = await restGet(
        supabaseUrl,
        serviceKey,
        'platform_integrations?select=google_wallet_enabled,google_issuer_id,google_client_email,google_private_key&order=updated_at.desc.nullslast,created_at.desc.nullslast&limit=1'
      );
      if (integrations[0]) platformData = integrations[0];
    }

    const issuerId = platformData?.google_issuer_id || '3388000000023226136';
    const clientEmail = platformData?.google_client_email || '';
    const privateKey = (platformData?.google_private_key || '').trim();
    const isGoogleEnabled = Boolean(platformData?.google_wallet_enabled);

    const rawStoreName = store?.name || 'متجر الولاء';
    const storeName = cleanTextNoEmoji(rawStoreName) || 'متجر الولاء';
    const rawBgColor = walletConfig?.background_color || store?.primary_color || '#110E05';
    const readable = ensureReadablePassColors(
      rawBgColor,
      walletConfig?.foreground_color,
      walletConfig?.label_color || store?.secondary_color
    );
    const bgColor = readable.bgHex;
    const customerPhone = customer?.phone || 'VIP';
    const customerName = cleanTextNoEmoji(customer?.name || 'عميل مميز') || 'عميل مميز';
    const balance = Number(customer?.points_balance ?? customer?.wallet_balance ?? 0);

    const loyaltyMode = walletConfig?.loyalty_mode || 'points';
    const isStamps = loyaltyMode === 'stamps';
    const stampsTarget = Math.min(12, Math.max(2, Number(walletConfig?.stamps_target || 6)));
    const currentStamps = balance > 0 && balance % stampsTarget === 0 ? stampsTarget : (balance % stampsTarget);
    const remainingStamps = Math.max(0, stampsTarget - currentStamps);
    const rewardTitle = cleanTextNoEmoji(walletConfig?.stamps_reward_title || 'مكافأة خاصة') || 'مكافأة خاصة';

    const heroStripUrl = isStamps
      ? buildStampStripPublicUrl({
          origin: 'https://sdeemalathr.com',
          filled: currentStamps,
          total: stampsTarget,
          icon: walletConfig?.stamps_icon,
          bgHex: readable.bgHex,
          accentHex: readable.accentHex,
          version: balance,
        })
      : null;

    const logoUrl = getSecureLogoUrl(store?.logo_url || store?.fulfillment_settings?.logo_url);

    const safeStoreId = String(store?.id || store_id).replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 16);
    const safeCustId = String(customer?.id || customer_id || 'guest').replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 16);

    const storeCode = String(store?.slug || store?.name || 'STORE')
      .trim()
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase()
      .slice(0, 10) || `STORE_${safeStoreId.slice(0, 4)}`;

    const classId = `${issuerId}.loyalty_${safeStoreId}`;
    const objectId = `${issuerId}.pass_${safeStoreId}_${safeCustId}`;
    const qrData = `${storeCode}:LOYALTY:${store?.id || store_id}:${customer?.id || customer_id || 'GUEST'}:${customerPhone}:${Date.now()}`;

    // حساب حقل الرصيد بحسب نمط الولاء (نصوص وأرقام فقط بدون إيموجيات نهائياً)
    let loyaltyPointsPayload: any = {
      label: 'رصيد النقاط',
      balance: { int: balance },
    };

    if (isStamps) {
      loyaltyPointsPayload = {
        label: 'الأختام المجمعة',
        balance: { string: `${currentStamps} من ${stampsTarget} أختام` },
      };
    } else if (loyaltyMode === 'cashback') {
      loyaltyPointsPayload = {
        label: 'الرصيد المشحون',
        balance: { string: `${balance.toFixed(2)} ر.س` },
      };
    }

    const programName = isStamps ? `بطاقة أختام ${storeName}` : `برنامج ولاء ${storeName}`;

    // 5. إذا كانت شهادة قوقل الخاصة متوفرة ومفعلة، نوقع JWT رسمي فوراً عبر WebCrypto
    if (isGoogleEnabled && privateKey && clientEmail) {
      try {
        const pkcs8Bytes = pemToBinary(privateKey);
        const cryptoKey = await crypto.subtle.importKey(
          'pkcs8',
          pkcs8Bytes,
          { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
          false,
          ['sign']
        );

        const now = Math.floor(Date.now() / 1000);
        const header = { alg: 'RS256', typ: 'JWT' };

        const jwtPayload = {
          iss: clientEmail,
          aud: 'google',
          typ: 'savetowallet',
          iat: now,
          origins: [
            'https://sdeemalathr.com',
            'https://myradar.sarl',
            'https://sadim-alathir.pages.dev',
            'https://radar.taeybsalah.workers.dev',
          ],
          payload: {
            loyaltyClasses: [
              {
                id: classId,
                issuerName: storeName,
                programName: programName,
                programLogo: {
                  sourceUri: {
                    uri: logoUrl,
                  },
                  contentDescription: {
                    defaultValue: {
                      language: 'ar',
                      value: 'شعار المتجر',
                    },
                  },
                },
                reviewStatus: 'UNDER_REVIEW',
                hexBackgroundColor: bgColor,
              },
            ],
            loyaltyObjects: [
              {
                id: objectId,
                classId: classId,
                state: 'ACTIVE',
                accountId: customerPhone,
                accountName: customerName,
                loyaltyPoints: loyaltyPointsPayload,
                ...(isStamps
                  ? {
                      secondaryLoyaltyPoints: {
                        label: 'الهدية القادمة',
                        balance: { string: rewardTitle },
                      },
                      heroImage: {
                        sourceUri: { uri: heroStripUrl },
                        contentDescription: {
                          defaultValue: {
                            language: 'ar',
                            value: `شريط الأختام (${currentStamps} من ${stampsTarget})`,
                          },
                        },
                      },
                      textModulesData: [
                        {
                          id: 'stamps_remaining',
                          header: 'المتبقي للهدية',
                          body:
                            remainingStamps === 0
                              ? 'هديتك جاهزة للاستلام الان!'
                              : remainingStamps === 1
                              ? 'ختم واحد فقط وتستلم هديتك'
                              : remainingStamps === 2
                              ? 'ختمان فقط وتستلم هديتك'
                              : `${remainingStamps} أختام للحصول على ${rewardTitle}`,
                        },
                      ],
                    }
                  : {}),
                barcode: {
                  type: 'QR_CODE',
                  value: qrData,
                  alternateText: customerPhone !== 'VIP' ? `VIP-${customerPhone.slice(-6)}` : 'VIP-MEMBER',
                },
              },
            ],
          },
        };

        const encHeader = base64UrlEncode(JSON.stringify(header));
        const encPayload = base64UrlEncode(JSON.stringify(jwtPayload));
        const signingInput = `${encHeader}.${encPayload}`;
        const encoder = new TextEncoder();
        const signatureBytes = await crypto.subtle.sign(
          'RSASSA-PKCS1-v1_5',
          cryptoKey,
          encoder.encode(signingInput)
        );
        const encSignature = base64UrlEncode(new Uint8Array(signatureBytes));
        const signedJwt = `${signingInput}.${encSignature}`;
        const saveUrl = `https://pay.google.com/gp/v/save/${signedJwt}`;

        return new Response(JSON.stringify({ success: true, saveUrl, isSigned: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
        });
      } catch (signErr: any) {
        console.warn('Google JWT WebCrypto sign failed, falling back:', signErr);
      }
    }

    // 6. الرابط البديل الآمن المباشر (Google Pay Web Intent)
    const fallbackPayload = payload || {
      id: objectId,
      classId: classId,
      state: 'ACTIVE',
      accountId: customerPhone,
      accountName: customerName,
      loyaltyPoints: loyaltyPointsPayload,
      barcode: {
        type: 'QR_CODE',
        value: qrData,
        alternateText: customerPhone !== 'VIP' ? `VIP-${customerPhone.slice(-6)}` : 'VIP-MEMBER',
      },
      hexBackgroundColor: bgColor,
      heroImage: {
        sourceUri: {
          uri: logoUrl,
        },
      },
    };

    const fallbackUrl = `https://pay.google.com/gp/v/save/${encodeURIComponent(JSON.stringify(fallbackPayload))}`;
    return new Response(JSON.stringify({ success: true, saveUrl: fallbackUrl, isSigned: false }), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'خطأ غير متوقع' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
    });
  }
}
