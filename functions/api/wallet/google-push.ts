// ماكينة تحديث وإشعارات بطاقات Google Wallet الحية (Cloudflare Pages Function)
// المسار: POST /api/wallet/google-push
// تستقبل: { store_id: string, customer_id?: string, phone?: string, delta?: number, action_type?: 'earn' | 'redeem' | 'coupon' | 'update' | 'custom_message' }
import {
  buildStampStripPublicUrl,
  ensureReadablePassColors,
} from '../../../src/lib/walletStampStripPng';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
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
    .replace(/\\n/g, '\n')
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

function normalizePhoneDigits(phone: string): string {
  const arabic = '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹';
  const ascii = phone.replace(/[٠-٩۰۱۲۳۴۵۶۷۸۹]/g, (d) => String(arabic.indexOf(d) % 10));
  return ascii.replace(/\D/g, '').slice(-9);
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

async function getGoogleOAuthToken(clientEmail: string, privateKey: string): Promise<string> {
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
  const claimSet = {
    iss: clientEmail,
    scope: 'https://www.googleapis.com/auth/wallet_object.issuer',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  };

  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(claimSet))}`;
  const sigBytes = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );
  const assertion = `${signingInput}.${base64UrlEncode(new Uint8Array(sigBytes))}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${encodeURIComponent(assertion)}`,
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`Google OAuth failed (${tokenRes.status}): ${errText}`);
  }

  const tokenJson: any = await tokenRes.json();
  if (!tokenJson?.access_token) {
    throw new Error('Google OAuth returned empty access_token');
  }
  return tokenJson.access_token;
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

  const storeIdParam = String(body?.store_id || '').trim();
  const customerIdParam = body?.customer_id ? String(body.customer_id).trim() : '';
  const phoneParam = body?.phone ? String(body.phone).trim() : '';
  const actionType = String(body?.action_type || 'earn').trim();
  const customHeaderParam = body?.custom_header ? String(body.custom_header).trim() : '';
  const customBodyParam = body?.custom_body ? String(body.custom_body).trim() : '';

  if (!storeIdParam) {
    return new Response(JSON.stringify({ success: false, error: 'store_id is required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
    });
  }

  if (!supabaseUrl || !serviceKey) {
    return new Response(
      JSON.stringify({ success: false, skipped: true, reason: 'SUPABASE_SERVICE_ROLE_KEY_MISSING' }),
      { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS } }
    );
  }

  try {
    // 1. Fetch store
    const storeFilter = UUID_RE.test(storeIdParam)
      ? `id=eq.${storeIdParam}`
      : `slug=eq.${encodeURIComponent(storeIdParam)}`;
    const stores = await restGet(
      supabaseUrl,
      serviceKey,
      `stores?${storeFilter}&select=id,slug,name,fulfillment_settings&limit=1`
    );
    const store = stores[0];
    if (!store) {
      return new Response(JSON.stringify({ success: false, skipped: true, reason: 'STORE_NOT_FOUND' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
      });
    }

    // 2. Fetch wallet config (matching google-save.ts resolution)
    let walletConfig: any = null;
    const passConfigs = await restGet(
      supabaseUrl,
      serviceKey,
      `store_wallet_pass_configs?store_id=eq.${store.id}&select=*&limit=1`
    );
    const tableConfig = passConfigs[0] || null;
    const embeddedConfig = store.fulfillment_settings?.wallet_pass_config || null;
    if (tableConfig && embeddedConfig) {
      const tableTime = new Date(tableConfig.updated_at || 0).getTime();
      const embeddedTime = new Date(embeddedConfig.updated_at || 0).getTime();
      walletConfig = embeddedTime >= tableTime ? embeddedConfig : tableConfig;
    } else {
      walletConfig = embeddedConfig || tableConfig;
    }

    // 3. Fetch customer
    let customer: any = null;
    if (customerIdParam && UUID_RE.test(customerIdParam)) {
      const rows = await restGet(
        supabaseUrl,
        serviceKey,
        `store_customers?id=eq.${customerIdParam}&store_id=eq.${store.id}&select=*&limit=1`
      );
      if (rows[0]) customer = rows[0];
    }
    if (!customer && phoneParam) {
      const norm9 = normalizePhoneDigits(phoneParam);
      if (norm9.length >= 9) {
        const candidates = Array.from(
          new Set([phoneParam, norm9, `0${norm9}`, `966${norm9}`, `+966${norm9}`])
        );
        const inClause = candidates.map((p) => `"${p}"`).join(',');
        const rows = await restGet(
          supabaseUrl,
          serviceKey,
          `store_customers?store_id=eq.${store.id}&phone=in.(${encodeURIComponent(inClause)})&select=*&limit=1`
        );
        if (rows[0]) customer = rows[0];
      }
    }

    if (!customer) {
      return new Response(JSON.stringify({ success: false, skipped: true, reason: 'CUSTOMER_NOT_FOUND' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
      });
    }

    // 4. Fetch Google Wallet credentials
    const integrations = await restGet(
      supabaseUrl,
      serviceKey,
      'platform_integrations?select=google_wallet_enabled,google_issuer_id,google_client_email,google_private_key&order=updated_at.desc.nullslast,created_at.desc.nullslast&limit=1'
    );
    const platformData = integrations[0];
    const issuerId = platformData?.google_issuer_id || '3388000000023226136';
    const clientEmail = String(platformData?.google_client_email || '').trim();
    const privateKey = String(platformData?.google_private_key || '').trim();
    const isGoogleEnabled = Boolean(platformData?.google_wallet_enabled);

    if (!isGoogleEnabled || !clientEmail || !privateKey) {
      return new Response(
        JSON.stringify({ success: false, skipped: true, reason: 'GOOGLE_WALLET_NOT_CONFIGURED' }),
        { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS } }
      );
    }

    // 5. Compute deterministic Google objectId matching google-save.ts
    const safeStoreId = String(store.id).replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 16);
    const safeCustId = String(customer.id).replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 16);
    const objectId = `${issuerId}.pass_${safeStoreId}_${safeCustId}`;

    const accessToken = await getGoogleOAuthToken(clientEmail, privateKey);

    // 6. Check if customer actually saved this pass to Google Wallet
    const objUrl = `https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject/${encodeURIComponent(objectId)}`;
    const getRes = await fetch(objUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (getRes.status === 404) {
      return new Response(
        JSON.stringify({ success: true, skipped: true, reason: 'PASS_NOT_SAVED', objectId }),
        { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS } }
      );
    }

    if (!getRes.ok) {
      const errTxt = await getRes.text();
      return new Response(
        JSON.stringify({
          success: false,
          step: 'get_object',
          status: getRes.status,
          error: errTxt,
          objectId,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS } }
      );
    }

    // 7. Compute updated loyaltyPoints + stamp heroImage matching loyalty_mode
    const storeName = cleanTextNoEmoji(store.name || 'متجر الولاء') || 'متجر الولاء';
    const customerName = cleanTextNoEmoji(customer.name || 'عميل مميز') || 'عميل مميز';
    const balance = Number(customer.points_balance ?? customer.wallet_balance ?? 0);
    const loyaltyMode = walletConfig?.loyalty_mode || 'points';
    const isStamps = loyaltyMode === 'stamps';
    const stampsTarget = Math.min(12, Math.max(2, Number(walletConfig?.stamps_target || 6)));
    const currentStamps = balance > 0 && balance % stampsTarget === 0 ? stampsTarget : balance % stampsTarget;
    const remainingStamps = Math.max(0, stampsTarget - currentStamps);
    const rewardTitle = cleanTextNoEmoji(walletConfig?.stamps_reward_title || 'مكافأة خاصة') || 'مكافأة خاصة';

    const readable = ensureReadablePassColors(
      walletConfig?.background_color || store.primary_color,
      walletConfig?.foreground_color,
      walletConfig?.label_color || store.secondary_color
    );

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

    const patchBody: Record<string, any> = {
      accountName: customerName,
      loyaltyPoints: loyaltyPointsPayload,
    };

    if (isStamps) {
      const heroStripUrl = buildStampStripPublicUrl({
        origin: 'https://sdeemalathr.com',
        filled: currentStamps,
        total: stampsTarget,
        icon: walletConfig?.stamps_icon,
        bgHex: readable.bgHex,
        accentHex: readable.accentHex,
        version: `${balance}_${Date.now()}`,
      });
      patchBody.secondaryLoyaltyPoints = {
        label: 'الهدية القادمة',
        balance: { string: rewardTitle },
      };
      patchBody.heroImage = {
        sourceUri: { uri: heroStripUrl },
        contentDescription: {
          defaultValue: {
            language: 'ar',
            value: `شريط الأختام (${currentStamps} من ${stampsTarget})`,
          },
        },
      };
      patchBody.textModulesData = [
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
      ];
    }

    // 8. PATCH LoyaltyObject balance, name & heroImage
    const patchRes = await fetch(objUrl, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(patchBody),
    });

    // 9. Send TEXT_AND_NOTIFY push message for meaningful balance/coupon/custom merchant messages
    let notifyStatus: number | null = null;
    if (actionType !== 'update') {
      let header = `تحديث نقاط الولاء - ${storeName}`;
      let msgBody = `رصيدك الحالي في ${storeName}: ${balance} نقطة`;

      if (actionType === 'custom_message') {
        header = cleanTextNoEmoji(customHeaderParam) || customHeaderParam || `رسالة جديدة من ${storeName}`;
        msgBody = cleanTextNoEmoji(customBodyParam) || customBodyParam || `لديك رسالة وتنبيه جديد من ${storeName}`;
      } else if (isStamps) {
        const isComplete = balance > 0 && balance % stampsTarget === 0;
        header = isComplete ? `اكتملت بطاقتك في ${storeName}` : `تحديث بطاقة الأختام - ${storeName}`;
        if (actionType === 'coupon') {
          msgBody = `تم إصدار أو تحديث مكافأة جديدة في ${storeName}`;
        } else if (actionType === 'redeem') {
          msgBody = `تم صرف هديتك في ${storeName}! رصيد الأختام الحالي: ${currentStamps} من ${stampsTarget}`;
        } else if (isComplete) {
          msgBody = `مبروك! أكملت ${stampsTarget} من ${stampsTarget} أختام في ${storeName} وهديتك جاهزة للاستلام`;
        } else {
          msgBody = `تم تحديث أختامك في ${storeName} إلى ${currentStamps} من ${stampsTarget} أختام`;
        }
      } else if (loyaltyMode === 'cashback') {
        header = `تحديث رصيد المحفظة - ${storeName}`;
        msgBody = `رصيدك الحالي في ${storeName}: ${balance.toFixed(2)} ر.س`;
      } else if (actionType === 'coupon') {
        msgBody = `تم إصدار مكافأة جديدة في ${storeName} — رصيدك: ${balance} نقطة`;
      } else if (actionType === 'redeem') {
        msgBody = `تم استبدال مكافأتك في ${storeName} — الرصيد المتبقي: ${balance} نقطة`;
      }

      const addMsgRes = await fetch(`${objUrl}/addMessage`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            id: `msg_${Date.now()}`,
            header,
            body: msgBody,
            messageType: 'TEXT_AND_NOTIFY',
          },
        }),
      });
      notifyStatus = addMsgRes.status;
    }

    return new Response(
      JSON.stringify({
        success: patchRes.ok,
        objectId,
        actionType,
        patchStatus: patchRes.status,
        notifyStatus,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Google Wallet push failed' }),
      { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS } }
    );
  }
}
