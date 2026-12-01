import {
  deriveApplePassAuthToken,
  parsePassSerial,
  sha256Hex,
} from './applePassAuth';

export interface Env {
  ASSETS: { fetch: typeof fetch };
  APNS_CERT?: { fetch: typeof fetch };
  PASSKIT_AUTH_SECRET?: string;
  GEMINI_API_KEY?: string;
  VITE_SUPABASE_URL?: string;
  SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SOVEREIGN_MASTER_TOKEN?: string;
  PAYMENT_WEBHOOK_SECRET?: string;
  MOYASAR_WEBHOOK_SECRET?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, x-moyasar-signature, x-webhook-signature, x-signature, x-staff-token',
};

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  });
}

// ==============================================================================
// 🛡️ CRYPTOGRAPHIC HMAC-SHA256 SIGNATURE VERIFICATION (WEB CRYPTO + TIMING SAFE)
// ==============================================================================
export async function computeHmacSha256Hex(secret: string, rawBody: string): Promise<string> {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(secret);
  const msgData = encoder.encode(rawBody);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', cryptoKey, msgData);
  return Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const cleanA = a.trim().toLowerCase().replace(/^sha256=/, '');
  const cleanB = b.trim().toLowerCase().replace(/^sha256=/, '');
  if (cleanA.length === 0 || cleanA.length !== cleanB.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < cleanA.length; i++) {
    diff |= cleanA.charCodeAt(i) ^ cleanB.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string | undefined
): Promise<boolean> {
  if (!secret || !secret.trim() || !signatureHeader || !signatureHeader.trim()) {
    return false;
  }
  const expectedHex = await computeHmacSha256Hex(secret.trim(), rawBody);
  return timingSafeEqualHex(signatureHeader, expectedHex);
}

// ==============================================================================
// 💳 SERVER-AUTHORITATIVE BILLING WEBHOOK & SANDBOX WEBHOOK HANDLERS
// ==============================================================================
function resolveSupabaseCredentials(env: Env, requestHeaders?: Headers) {
  const supabaseUrl =
    env.SUPABASE_URL ||
    env.VITE_SUPABASE_URL ||
    requestHeaders?.get('x-supabase-url') ||
    'https://zagpvflyizbmzsbmhnts.supabase.co';
  const anonKey =
    env.SUPABASE_ANON_KEY ||
    env.VITE_SUPABASE_ANON_KEY ||
    requestHeaders?.get('x-supabase-anon-key') ||
    'sb_publishable_Bx1NGkxLxilvNA3RgcioVQ_t8zlk72H';
  const serviceRoleKey =
    env.SUPABASE_SERVICE_ROLE_KEY ||
    (env as any).SUPABASE_SERVICE_ROLE_KE ||
    '';
  const masterToken = env.SOVEREIGN_MASTER_TOKEN || '';
  const webhookSecret =
    env.PAYMENT_WEBHOOK_SECRET ||
    env.MOYASAR_WEBHOOK_SECRET ||
    'radar_sadim_webhook_hmac_secret_2026';

  return { supabaseUrl, anonKey, serviceRoleKey, masterToken, webhookSecret };
}

async function callSupabaseRpc(
  supabaseUrl: string,
  apiKey: string,
  bearerToken: string,
  rpcName: string,
  params: Record<string, unknown>
): Promise<{ ok: boolean; status: number; data: any }> {
  const res = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/${rpcName}`, {
    method: 'POST',
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${bearerToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data };
}

export async function handleBillingWebhook(request: Request, env: Env): Promise<Response> {
  const rawBody = await request.text();
  const sigHeader =
    request.headers.get('x-moyasar-signature') ||
    request.headers.get('x-webhook-signature') ||
    request.headers.get('x-signature');

  const { supabaseUrl, anonKey, serviceRoleKey, masterToken, webhookSecret } =
    resolveSupabaseCredentials(env, request.headers);

  // 1. Cryptographic HMAC-SHA256 Signature Verification
  const isSignatureValid = await verifyWebhookSignature(rawBody, sigHeader, webhookSecret);
  if (!isSignatureValid) {
    return jsonResponse(
      {
        success: false,
        code: 'INVALID_SIGNATURE',
        error: 'فشل التحقق من التوقيع المشفر لبوابة الدفع (Webhook Signature Mismatch)',
      },
      401
    );
  }

  // 2. Parse & Validate Payload
  let payload: any = null;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return jsonResponse(
      {
        success: false,
        code: 'MALFORMED_PAYLOAD',
        error: 'بيانات الإشعار غير صالحة (Invalid JSON)',
      },
      400
    );
  }

  const data = payload?.data && typeof payload.data === 'object' ? payload.data : payload;
  const eventId = String(payload?.id || payload?.event_id || data?.event_id || '').trim();
  const paymentId = String(
    data?.id || data?.payment_id || data?.transaction_id || payload?.payment_id || ''
  ).trim();
  const storeId = String(
    data?.metadata?.store_id || data?.store_id || payload?.store_id || ''
  ).trim();
  const invoiceType = String(
    data?.metadata?.invoice_type || data?.invoice_type || payload?.invoice_type || 'setup'
  )
    .trim()
    .toLowerCase();
  const gateway = String(payload?.provider || data?.gateway || payload?.gateway || 'moyasar')
    .trim()
    .toLowerCase();
  const paymentMethod = String(
    data?.source?.type || data?.payment_method || payload?.payment_method || 'mada'
  )
    .trim()
    .toLowerCase();

  const rawAmount = Number(data?.amount ?? payload?.amount ?? 0);
  // If Moyasar sends amount in Halalas (e.g. 50000 for 500 SAR when currency=SAR and is_halalas=true)
  const amount =
    data?.is_halalas === true ? Math.round(rawAmount) / 100 : Math.round(rawAmount * 100) / 100;

  if (!eventId || !paymentId || !storeId) {
    return jsonResponse(
      {
        success: false,
        code: 'MISSING_REQUIRED_FIELDS',
        error: 'حقول الإشعار الأساسية مفقودة (event_id, payment_id, store_id)',
      },
      400
    );
  }

  const activeKey = serviceRoleKey || anonKey;
  if (!activeKey) {
    return jsonResponse(
      {
        success: false,
        code: 'SERVER_MISCONFIGURED',
        error: 'مفاتيح الاتصال بقاعدة البيانات غير مهيأة في السيرفر',
      },
      500
    );
  }

  // 3. Execute Single Atomic Postgres RPC (process_store_payment_atomic)
  const rpcResult = await callSupabaseRpc(
    supabaseUrl,
    activeKey,
    activeKey,
    'process_store_payment_atomic',
    {
      p_store_id: storeId,
      p_invoice_type: invoiceType,
      p_amount: amount,
      p_payment_method: paymentMethod,
      p_gateway: gateway,
      p_gateway_payment_id: paymentId,
      p_plan_id: data?.metadata?.plan_id || data?.plan_id || payload?.plan_id || null,
      p_plan_code: data?.metadata?.plan_code || data?.plan_code || payload?.plan_code || null,
      p_plan_name: data?.metadata?.plan_name || data?.plan_name || payload?.plan_name || null,
      p_duration_months: Number(
        data?.metadata?.duration_months || data?.duration_months || payload?.duration_months || 1
      ),
      p_vat_rate:
        data?.vat_rate !== undefined
          ? Number(data.vat_rate)
          : payload?.vat_rate !== undefined
          ? Number(payload.vat_rate)
          : 0.0,
      p_gateway_fee: data?.gateway_fee !== undefined ? Number(data.gateway_fee) : null,
      p_billing_cycle:
        data?.metadata?.billing_cycle ||
        data?.billing_cycle ||
        payload?.billing_cycle ||
        (Number(data?.metadata?.duration_months || data?.duration_months || payload?.duration_months || 1) >= 12
          ? 'YEARLY'
          : 'MONTHLY'),
      p_webhook_event_id: eventId,
      p_master_token: masterToken || null,
    }
  );

  // 4. If Atomic RPC threw an exception (Full Rollback), log the failure in billing_webhook_events
  if (!rpcResult.ok || !rpcResult.data || rpcResult.data.success !== true) {
    const errMsg =
      rpcResult.data?.message ||
      rpcResult.data?.error ||
      `Atomic RPC failed with HTTP ${rpcResult.status}`;

    const isUuidStore = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      storeId
    );

    const failureLog = await callSupabaseRpc(
      supabaseUrl,
      activeKey,
      activeKey,
      'log_billing_webhook_failure',
      {
        p_provider: gateway.toUpperCase(),
        p_event_id: eventId,
        p_event_type: `PAYMENT_${invoiceType.toUpperCase()}_FAILED`,
        p_store_id: isUuidStore ? storeId : null,
        p_error_message: errMsg,
        p_payload: payload,
        p_master_token: masterToken || null,
      }
    );

    return jsonResponse(
      {
        success: false,
        code: 'ATOMIC_PAYMENT_ROLLBACK',
        error: errMsg,
        event_id: eventId,
        payment_id: paymentId,
        webhook_failure_logged: Boolean(failureLog.ok && failureLog.data?.success),
        webhook_event_row_id: failureLog.data?.webhook_event_row_id || null,
      },
      422
    );
  }

  return jsonResponse({
    success: true,
    idempotent: Boolean(rpcResult.data.idempotent),
    is_sandbox: Boolean(rpcResult.data.is_sandbox),
    event_id: eventId,
    payment_id: rpcResult.data.gateway_payment_id || paymentId,
    transaction_id: rpcResult.data.transaction_id,
    invoice_id: rpcResult.data.invoice_id,
    invoice_number: rpcResult.data.invoice_number,
    ledger_id: rpcResult.data.ledger_id,
    store_id: rpcResult.data.store_id,
    gross_amount: rpcResult.data.gross_amount,
    vat_amount: rpcResult.data.vat_amount,
    net_amount: rpcResult.data.net_amount,
    gateway_fee: rpcResult.data.gateway_fee,
    commission_amount: rpcResult.data.commission_amount,
    net_platform_amount: rpcResult.data.net_platform_amount,
    subscription_end_date: rpcResult.data.subscription_end_date,
  });
}

export async function handleSandboxWebhook(request: Request, env: Env): Promise<Response> {
  // 1. Require Authentication Header (Store Owner JWT or Staff Session Token)
  const authHeader = request.headers.get('authorization') || '';
  const staffToken = request.headers.get('x-staff-token') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!bearerToken && !staffToken) {
    return jsonResponse(
      {
        success: false,
        code: 'UNAUTHORIZED',
        error: 'يجب تسجيل الدخول كمدير للمتجر أو مشرف عام لإجراء عملية الدفع التجريبية',
      },
      401
    );
  }

  let body: any = null;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(
      {
        success: false,
        code: 'INVALID_PAYLOAD',
        error: 'بيانات طلب الدفع التجريبي غير صالحة',
      },
      400
    );
  }

  const storeId = String(body?.store_id || body?.storeId || '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(storeId)) {
    return jsonResponse(
      {
        success: false,
        code: 'INVALID_STORE_ID',
        error: 'معرّف المتجر غير صالح',
      },
      400
    );
  }

  const { supabaseUrl, anonKey, serviceRoleKey, webhookSecret } = resolveSupabaseCredentials(
    env,
    request.headers
  );
  const apiKey = anonKey || serviceRoleKey;
  if (!apiKey) {
    return jsonResponse(
      {
        success: false,
        code: 'SERVER_MISCONFIGURED',
        error: 'مفاتيح الاتصال بقاعدة البيانات غير مهيأة في السيرفر',
      },
      500
    );
  }

  // 2. Verify Caller Authorization & Sandbox Mode on Server via verify_sandbox_checkout_access
  const checkRes = await callSupabaseRpc(
    supabaseUrl,
    apiKey,
    bearerToken || apiKey,
    'verify_sandbox_checkout_access',
    {
      p_store_id: storeId,
      p_staff_token: staffToken || null,
    }
  );

  if (!checkRes.ok || !checkRes.data || checkRes.data.allowed !== true) {
    return jsonResponse(
      {
        success: false,
        code: 'FORBIDDEN_SANDBOX_CHECKOUT',
        error:
          checkRes.data?.error ||
          'غير مصرح لك بإجراء عملية الدفع التجريبية لهذا المتجر أو أن وضع Sandbox مغلق',
      },
      403
    );
  }

  // 3. Construct Sandbox Webhook Payload with Explicit SANDBOX_ Prefix & HMAC-SHA256 Signature
  const rawPaymentId = String(
    body?.gateway_payment_id || body?.payment_id || `pay_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  ).trim();
  const sandboxPaymentId = rawPaymentId.startsWith('SANDBOX_')
    ? rawPaymentId
    : `SANDBOX_${rawPaymentId}`;
  const sandboxEventId = String(body?.event_id || `evt_${sandboxPaymentId}`).trim();

  const rawDurationMonths = Number(body?.duration_months || body?.durationMonths || 1);
  const rawBillingCycle = String(body?.billing_cycle || body?.billingCycle || '').trim().toUpperCase();
  const effectiveBillingCycle = rawBillingCycle === 'YEARLY' || rawBillingCycle === 'ANNUAL' || rawDurationMonths >= 12
    ? 'YEARLY'
    : 'MONTHLY';
  const effectiveDurationMonths = effectiveBillingCycle === 'YEARLY' ? 12 : 1;

  const webhookPayload = {
    id: sandboxEventId,
    event_id: sandboxEventId,
    provider: 'SANDBOX',
    gateway: 'sandbox',
    store_id: storeId,
    payment_id: sandboxPaymentId,
    invoice_type: body?.invoice_type || body?.invoiceType || 'setup',
    amount: Number(body?.amount ?? 0),
    payment_method: body?.payment_method || body?.paymentMethod || 'mada',
    plan_id: body?.plan_id || body?.planId || null,
    plan_code: body?.plan_code || body?.planCode || null,
    plan_name: body?.plan_name || body?.planName || null,
    duration_months: effectiveDurationMonths,
    billing_cycle: effectiveBillingCycle,
    vat_rate: body?.vat_rate !== undefined ? Number(body.vat_rate) : 0.0,
    is_sandbox: true,
  };

  const rawWebhookBody = JSON.stringify(webhookPayload);
  const signature = await computeHmacSha256Hex(webhookSecret, rawWebhookBody);

  const forwardHeaders = new Headers(request.headers);
  forwardHeaders.set('Content-Type', 'application/json');
  forwardHeaders.set('x-webhook-signature', signature);

  const signedWebhookRequest = new Request(new URL('/api/billing/webhook', request.url).toString(), {
    method: 'POST',
    headers: forwardHeaders,
    body: rawWebhookBody,
  });

  return handleBillingWebhook(signedWebhookRequest, env);
}

// ==============================================================================
// 🤖 AI MENU DIGITIZER HANDLERS
// ==============================================================================
interface ParsedMenuItem {
  name: string;
  category: string;
  price: number;
  description?: string;
  item_type: 'product' | 'service';
}

interface ParsedMenuResult {
  categories: string[];
  items: ParsedMenuItem[];
}

export function cleanPrice(raw: any): number {
  if (raw === null || raw === undefined) return 0;
  if (typeof raw === 'number' && !isNaN(raw)) return raw;

  let str = String(raw).trim();

  const arabicNumerals = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  const persianNumerals = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  for (let i = 0; i < 10; i++) {
    str = str.replace(new RegExp(arabicNumerals[i], 'g'), String(i));
    str = str.replace(new RegExp(persianNumerals[i], 'g'), String(i));
  }

  str = str.replace(/٫/g, '.').replace(/,/g, '.');
  str = str.replace(/(ر\.س|رس|ريال|ريالات|SAR|SR|USD|\$|EUR|AED)/gi, '');

  const match = str.match(/(\d+(?:\.\d+)?)/);
  if (match) {
    const num = parseFloat(match[1]);
    return isNaN(num) ? 0 : num;
  }
  return 0;
}

function resolveModelName(rawModel?: string): string {
  if (!rawModel || typeof rawModel !== 'string') return 'gemini-3.8-flash';
  const trimmed = rawModel.trim().toLowerCase();
  if (
    trimmed.includes('1.5') ||
    trimmed.includes('2.0') ||
    trimmed.includes('2.5') ||
    trimmed.includes('3.1') ||
    trimmed === 'gemini-flash-latest' ||
    trimmed === 'gemini-flash-lite-latest'
  ) {
    return 'gemini-3.8-flash';
  }
  return trimmed;
}

async function callGeminiVision(
  apiKey: string,
  base64Data: string,
  mimeType: string,
  rawModelName: string = 'gemini-3.8-flash'
): Promise<ParsedMenuResult> {
  const modelName = resolveModelName(rawModelName);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;

  const prompt = `أنت خبير محترف في رقمنة قوائم الطعام والخدمات (Menu Digitizer).
قم بتحليل صورة المنيو بدقة واستخرج كافة الأصناف والمنتجات والخدمات.
لكل صنف استخرج:
1. name: اسم الصنف بدقة كما هو مكتوب.
2. category: اسم القسم المناسب (مثل: أطباق رئيسية، برجر، مقبلات، مشروبات، حلويات، خدمات عامة).
3. price: السعر كرقم مجرد فقط (مثلاً 25 أو 18.5) بدون علامات عملة، وإذا لم يوجد سعر ضعه 0.
4. description: وصف الصنف أو مكوناته إن وجدت، أو اتركه فارغاً.
5. item_type: حدد هل هو "product" (طعام، مشروبات، منتجات) أو "service" (خدمات مواعيد، حلاقة، مساج، إلخ).
استخرج أيضاً قائمة بجميع الأقسام المميزة في categories.`;

  const payload = {
    contents: [
      {
        parts: [
          { text: prompt },
          {
            inline_data: {
              mime_type: mimeType,
              data: base64Data,
            },
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          categories: {
            type: 'ARRAY',
            items: { type: 'STRING' },
            description: 'قائمة الأقسام المستخرجة من المنيو',
          },
          items: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                name: { type: 'STRING', description: 'اسم الصنف' },
                category: { type: 'STRING', description: 'القسم أو التصنيف' },
                price: { type: 'NUMBER', description: 'السعر كرقم مجرد' },
                description: { type: 'STRING', description: 'الوصف أو المكونات' },
                item_type: {
                  type: 'STRING',
                  enum: ['product', 'service'],
                  description: 'نوع الصنف',
                },
              },
              required: ['name', 'category', 'price', 'item_type'],
            },
          },
        },
        required: ['categories', 'items'],
      },
    },
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    let errJson: any = null;
    try {
      errJson = JSON.parse(errorText);
    } catch {}
    const msg = errJson?.error?.message || errorText;
    const err = new Error(`Gemini API error (${response.status}): ${msg}`);
    (err as any).status = response.status;
    throw err;
  }

  const resJson: any = await response.json();
  const rawText = resJson?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error('لم يتم استخراج أي بيانات من الصورة، يرجى التأكد من وضوح المنيو.');
  }

  const parsed = JSON.parse(rawText) as ParsedMenuResult;
  const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
  return {
    categories: Array.isArray(parsed.categories) ? parsed.categories : [],
    items: rawItems.map((it: any) => ({
      name: String(it.name || '').trim(),
      category: String(it.category || 'عام').trim(),
      price: cleanPrice(it.price),
      description: it.description ? String(it.description).trim() : '',
      item_type: it.item_type === 'service' ? 'service' : 'product',
    })),
  };
}

async function handleParseMenu(request: Request, env: Env): Promise<Response> {
  let body: any = null;
  try {
    body = await request.json();
  } catch {}

  let apiKey =
    body?.apiKey && typeof body.apiKey === 'string' && body.apiKey.trim()
      ? body.apiKey.trim()
      : env.GEMINI_API_KEY;

  if (!apiKey || apiKey.trim() === '') {
    try {
      const supaUrl = env.SUPABASE_URL || 'https://zagpvflyizbmzsbmhnts.supabase.co';
      const supaKey = env.SUPABASE_ANON_KEY || 'sb_publishable_Bx1NGkxLxilvNA3RgcioVQ_t8zlk72H';
      const rpcRes = await fetch(`${supaUrl}/rest/v1/rpc/get_platform_integrations_secure`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supaKey,
          Authorization: `Bearer ${supaKey}`,
        },
        body: JSON.stringify({}),
      });
      if (rpcRes.ok) {
        const rpcJson: any = await rpcRes.json();
        if (rpcJson?.gemini_api_key) {
          apiKey = rpcJson.gemini_api_key.trim();
        }
      }
    } catch {}
  }

  if (!apiKey || apiKey.trim() === '') {
    return jsonResponse(
      {
        success: false,
        code: 'GEMINI_API_KEY_MISSING',
        error:
          'مفتاح Gemini API غير مضبوط في السيرفر. يرجى تفعيله عبر مركز التكاملات أو Cloudflare Secret.',
      },
      503
    );
  }

  try {
    let imageBase64: string = body?.imageBase64 || '';
    const mimeType: string = body?.mimeType || 'image/jpeg';

    if (!imageBase64 || imageBase64.length < 50) {
      return jsonResponse(
        {
          success: false,
          code: 'INVALID_IMAGE',
          error: 'لم يتم استلام بيانات صورة صالحة للتحليل.',
        },
        400
      );
    }

    if (imageBase64.includes(',')) {
      imageBase64 = imageBase64.split(',')[1];
    }

    const modelName = body?.model || 'gemini-flash-lite-latest';
    const result = await callGeminiVision(apiKey, imageBase64, mimeType, modelName);

    return jsonResponse({
      success: true,
      categories: result.categories,
      items: result.items,
    });
  } catch (error: any) {
    return jsonResponse(
      {
        success: false,
        error: error?.message || 'حدث خطأ أثناء معالجة المنيو بالذكاء الاصطناعي.',
      },
      500
    );
  }
}

const RESERVED_SLUGS = new Set([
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
]);

function isStaticFilePath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  if (
    lower.startsWith('/assets/') ||
    lower.startsWith('/sounds/') ||
    lower === '/sw.js' ||
    lower.startsWith('/favicon') ||
    lower.startsWith('/icon-')
  ) {
    return true;
  }
  return /\.(js|css|png|jpg|jpeg|webp|svg|ico|gif|woff|woff2|ttf|map|mp3|wav|ogg|txt|xml|traineddata)$/.test(lower);
}

function detectIconMimeType(iconUrl: string): string {
  const lower = iconUrl.toLowerCase();
  if (lower.startsWith('data:image/svg') || lower.includes('.svg')) return 'image/svg+xml';
  if (lower.startsWith('data:image/webp') || lower.includes('.webp')) return 'image/webp';
  if (lower.startsWith('data:image/jpeg') || lower.includes('.jpg') || lower.includes('.jpeg')) return 'image/jpeg';
  return 'image/png';
}

function normalizePortalName(raw: string): string {
  const p = (raw || '').trim().toLowerCase();
  if (p === 'pos') return 'cashier';
  if (p === 'scan' || p === 'loyalty') return 'scanner';
  if (p === 'merchant' || p === 'store') return 'admin';
  if (p === 'kitchen') return 'kds';
  if (p === 'superadmin' || p === 'owner') return 'super-admin';
  return p || 'customer';
}

function buildCanonicalStorePath(slug: string, portal: string): string {
  const cleanSlug = encodeURIComponent(slug.trim().toLowerCase());
  const p = normalizePortalName(portal);
  if (p === 'cashier') return `/${cleanSlug}/cashier`;
  if (p === 'scanner') return `/${cleanSlug}/scan`;
  if (p === 'admin') return `/${cleanSlug}/admin`;
  if (p === 'kds') return `/${cleanSlug}/kds`;
  if (p === 'driver') return `/${cleanSlug}/driver`;
  return `/${cleanSlug}`;
}

function buildCanonicalTenantPath(tenantSlug: string, portal: string): string {
  const cleanTenant = encodeURIComponent(tenantSlug.trim().toLowerCase());
  const p = normalizePortalName(portal);
  if (p === 'super-admin') return `/t/${cleanTenant}/super-admin`;
  if (p === 'partner') return `/t/${cleanTenant}/partner`;
  return `/t/${cleanTenant}`;
}

async function resolveDynamicPwaMetadata(url: URL, env: Env, requestHeaders?: Headers) {
  let storeSlug = '';
  let portal = '';
  let tenantParam = '';
  const rawStartUrl = (url.searchParams.get('start_url') || '').trim();

  const segments = url.pathname
    .toLowerCase()
    .split('/')
    .filter(Boolean)
    .map((s) => decodeURIComponent(s).trim());

  // a) /t/:tenantSlug or /t/:tenantSlug/:subPortal
  if (segments[0] === 't' && segments[1]) {
    tenantParam = segments[1];
    portal = segments[2] ? normalizePortalName(segments[2]) : 'join';
  } else if (
    segments.length >= 2 &&
    !RESERVED_SLUGS.has(segments[0]) &&
    ['cashier', 'pos', 'scan', 'scanner', 'loyalty', 'admin', 'merchant', 'store', 'kds', 'kitchen', 'driver'].includes(segments[1])
  ) {
    // b1) /:slug/(cashier|pos|scan|scanner|loyalty|admin|merchant|store|kds|kitchen|driver)
    storeSlug = segments[0];
    portal = normalizePortalName(segments[1]);
  } else if (
    segments.length >= 2 &&
    ['app', 'cashier', 'pos', 'scan', 'scanner', 'admin', 'kds', 'driver'].includes(segments[0])
  ) {
    // b2) /(app|cashier|pos|scan|scanner|admin|kds|driver)/:slug
    storeSlug = segments[1];
    portal = segments[0] === 'app' ? 'customer' : normalizePortalName(segments[0]);
  } else if (segments.length === 1 && !RESERVED_SLUGS.has(segments[0]) && !segments[0].includes('.')) {
    // c) /:slug
    storeSlug = segments[0];
    portal = normalizePortalName(url.searchParams.get('portal') || 'customer');
  } else {
    // d) Query param / reserved pathname fallback
    storeSlug = (url.searchParams.get('store') || '').trim().toLowerCase();
    tenantParam = (url.searchParams.get('tenant') || '').trim().toLowerCase();
    const qPortal = (url.searchParams.get('portal') || '').trim().toLowerCase();
    if (qPortal) {
      portal = normalizePortalName(qPortal);
    } else if (segments[0] === 'partner') {
      portal = 'partner';
    } else if (segments[0] === 'super-admin' || segments[0] === 'superadmin' || segments[0] === 'owner') {
      portal = 'super-admin';
    } else if (segments[0] === 'join') {
      portal = 'join';
    } else {
      portal = storeSlug ? 'customer' : 'join';
    }
  }

  const isTenantPortal =
    portal === 'super-admin' ||
    portal === 'partner' ||
    portal === 'join' ||
    portal === 'partner-landing';

  const { supabaseUrl, anonKey, serviceRoleKey } = resolveSupabaseCredentials(env, requestHeaders);
  const activeKey = anonKey || serviceRoleKey;

  let resolvedStartUrl = `${url.origin}/`;
  let resolvedScope = `${url.origin}/`;
  let resolvedId = '/';

  if (rawStartUrl) {
    try {
      const parsedStart = new URL(rawStartUrl, url.origin);
      if (parsedStart.origin === url.origin) {
        resolvedStartUrl = parsedStart.href;
        resolvedScope = storeSlug
          ? `${url.origin}/${encodeURIComponent(storeSlug)}`
          : `${url.origin}${parsedStart.pathname}`;
        resolvedId = parsedStart.pathname;
      }
    } catch {}
  }

  let manifestName = 'المنصة السحابية';
  let manifestShortName = 'المنصة';
  let manifestDesc = 'منظومة الولاء ونقاط البيع السحابية الذكية';
  let themeColor = '#F59E0B';
  let bgColor = '#0B0F17';
  let iconUrl = `${url.origin}/favicon.png`;
  let canonicalPath = '/';

  let storeResolved = false;
  if (storeSlug && !isTenantPortal && activeKey) {
    try {
      const storeRes = await callSupabaseRpc(
        supabaseUrl,
        activeKey,
        activeKey,
        'get_public_store_by_slug',
        { p_slug: storeSlug }
      );
      const s = storeRes.ok ? storeRes.data : null;
      if (s && s.name) {
        storeResolved = true;
        const sName = String(s.name).trim();
        const sLogo = s.logo_url || s.fulfillment_settings?.logo_url || '';
        const isLoyaltyOnly = s.fulfillment_settings?.enable_pos === false;
        themeColor = s.secondary_color || '#F59E0B';
        bgColor = s.primary_color || '#0F172A';

        canonicalPath = buildCanonicalStorePath(storeSlug, portal);
        if (!rawStartUrl) {
          resolvedStartUrl = `${url.origin}${canonicalPath}`;
          resolvedId = canonicalPath;
        }
        resolvedScope = `${url.origin}/${encodeURIComponent(storeSlug)}`;

        if (portal === 'cashier') {
          if (isLoyaltyOnly) {
            manifestName = `${sName} - ماسح الولاء`;
            manifestShortName = `${sName} ماسح`;
          } else {
            manifestName = `${sName} - الكاشير`;
            manifestShortName = `${sName} POS`;
          }
        } else if (portal === 'admin') {
          manifestName = `${sName} - الإدارة`;
          manifestShortName = `${sName} إدارة`;
        } else if (portal === 'scanner') {
          manifestName = `${sName} - ماسح الولاء`;
          manifestShortName = `${sName} ماسح`;
        } else if (portal === 'kds') {
          manifestName = `${sName} - المطبخ`;
          manifestShortName = `${sName} KDS`;
        } else if (portal === 'driver') {
          manifestName = `${sName} - السائق`;
          manifestShortName = `${sName} سائق`;
        } else {
          manifestName = sName;
          manifestShortName = sName;
        }
        manifestDesc = sName;

        if (sLogo && typeof sLogo === 'string' && sLogo.trim()) {
          const cleanLogo = sLogo.trim();
          iconUrl =
            cleanLogo.startsWith('http') || cleanLogo.startsWith('data:')
              ? cleanLogo
              : `${url.origin}${cleanLogo.startsWith('/') ? cleanLogo : '/' + cleanLogo}`;
        }
      }
    } catch {}
  }

  if (!storeResolved) {
    let tenantName = '';
    let tenantLogo = '';
    let tenantTagline = '';
    let resolvedTenantId = tenantParam;
    if (activeKey) {
      try {
        const hostLookup = tenantParam || url.hostname;
        const tenantRes = await callSupabaseRpc(
          supabaseUrl,
          activeKey,
          activeKey,
          'get_active_tenant_by_domain',
          { p_host: hostLookup }
        );
        const t = tenantRes.ok ? tenantRes.data : null;
        if (t && (t.brand_name || t.name)) {
          resolvedTenantId = String(t.id || t.slug || resolvedTenantId || '').trim().toLowerCase();
          tenantName = String(t.brand_name || t.name).trim();
          tenantLogo = String(t.favicon_url || t.logo_url || '').trim();
          tenantTagline = String(t.tagline || '').trim();
          themeColor = t.primary_color_hex || themeColor;
        }
      } catch {}
    }

    if (!tenantName) {
      const isSadeem =
        tenantParam.includes('sadeem') ||
        tenantParam.includes('sdeem') ||
        url.hostname.includes('sdeemalathr') ||
        url.hostname.includes('sadim');
      tenantName = isSadeem ? 'سديم الأثر' : 'رادار';
      if (!resolvedTenantId) resolvedTenantId = isSadeem ? 'sadeem' : 'radar';
      if (isSadeem) themeColor = '#10B981';
    }

    if (tenantParam) {
      canonicalPath = buildCanonicalTenantPath(tenantParam, portal);
      resolvedStartUrl = `${url.origin}${canonicalPath}`;
      resolvedScope = `${url.origin}${canonicalPath}`;
      resolvedId = canonicalPath;
    } else {
      canonicalPath =
        portal === 'super-admin'
          ? '/super-admin'
          : portal === 'partner'
          ? '/partner'
          : url.pathname === '/join' || url.pathname === '/join/'
          ? '/join'
          : '/';
      resolvedStartUrl = `${url.origin}${canonicalPath}`;
      resolvedScope = `${url.origin}${canonicalPath === '/' ? '/' : canonicalPath}`;
      resolvedId = canonicalPath === '/' ? `/tenant/${resolvedTenantId || 'default'}` : canonicalPath;
    }

    manifestName =
      portal === 'partner' || portal === 'partner-landing'
        ? `شركاء ${tenantName}`
        : portal === 'join'
        ? `انضم إلى ${tenantName}`
        : tenantName;
    manifestShortName = tenantName;
    manifestDesc = tenantTagline || `منظومة ${tenantName} السحابية الذكية`;

    if (tenantLogo) {
      iconUrl =
        tenantLogo.startsWith('http') || tenantLogo.startsWith('data:')
          ? tenantLogo
          : `${url.origin}${tenantLogo.startsWith('/') ? tenantLogo : '/' + tenantLogo}`;
    }
  }

  const manifestParams = new URLSearchParams();
  manifestParams.set('portal', portal);
  if (storeSlug && !isTenantPortal) manifestParams.set('store', storeSlug);
  if (tenantParam) manifestParams.set('tenant', tenantParam);
  manifestParams.set('start_url', canonicalPath);

  return {
    manifestName,
    manifestShortName,
    manifestDesc,
    resolvedStartUrl,
    resolvedScope,
    resolvedId,
    themeColor,
    bgColor,
    iconUrl,
    manifestHref: `/api/manifest?${manifestParams.toString()}`,
  };
}

// ==============================================================================
// 🍎 APPLE PASSKIT WEB SERVICE & LIVE APNs SILENT PUSH HANDLERS
// ==============================================================================
function extractApplePassAuthToken(request: Request): string {
  const auth = request.headers.get('authorization') || request.headers.get('Authorization') || '';
  const m = auth.match(/^\s*ApplePass\s+(.+)\s*$/i);
  return m ? m[1].trim() : '';
}

async function verifyPassAuthorization(
  request: Request,
  serialNumber: string,
  env: Env
): Promise<{ valid: boolean; tokenHash: string }> {
  const provided = extractApplePassAuthToken(request);
  if (!provided) return { valid: false, tokenHash: '' };
  const expected = await deriveApplePassAuthToken(serialNumber, env.PASSKIT_AUTH_SECRET);
  if (!timingSafeEqualHex(provided, expected)) {
    return { valid: false, tokenHash: '' };
  }
  const tokenHash = await sha256Hex(provided);
  return { valid: true, tokenHash };
}

async function handleApplePassKit(request: Request, url: URL, env: Env): Promise<Response> {
  const { supabaseUrl, anonKey, serviceRoleKey } = resolveSupabaseCredentials(env, request.headers);
  const bearer = serviceRoleKey || anonKey;
  const subPath = url.pathname.replace(/^\/api\/wallet\/apple-passkit/i, '');

  // 1. Register or Unregister iPhone PassKit Device
  const regMatch = subPath.match(/^\/v1\/devices\/([^/]+)\/registrations\/([^/]+)\/([^/]+)\/?$/i);
  if (regMatch) {
    const deviceId = decodeURIComponent(regMatch[1]);
    const passTypeId = decodeURIComponent(regMatch[2]);
    const serial = decodeURIComponent(regMatch[3]);

    const authCheck = await verifyPassAuthorization(request, serial, env);
    if (!authCheck.valid) {
      return new Response(null, { status: 401 });
    }

    if (request.method === 'POST') {
      let body: any = {};
      try {
        body = await request.json();
      } catch {
        return new Response(null, { status: 400 });
      }
      const pushToken = String(body?.pushToken || '').trim();
      const parsed = parsePassSerial(serial);
      if (!pushToken || !parsed) {
        return new Response(null, { status: 400 });
      }

      const rpc = await callSupabaseRpc(supabaseUrl, anonKey, bearer, 'passkit_register_device', {
        p_device_id: deviceId,
        p_push_token: pushToken,
        p_pass_type_id: passTypeId,
        p_serial_number: serial,
        p_store_id: parsed.storeId,
        p_customer_id: parsed.customerId,
        p_auth_token_hash: authCheck.tokenHash,
      });
      if (!rpc.ok || !rpc.data?.success) {
        return new Response(null, { status: 404 });
      }
      return new Response(null, { status: rpc.data.created ? 201 : 200 });
    }

    if (request.method === 'DELETE') {
      await callSupabaseRpc(supabaseUrl, anonKey, bearer, 'passkit_unregister_device', {
        p_device_id: deviceId,
        p_pass_type_id: passTypeId,
        p_serial_number: serial,
        p_auth_token_hash: authCheck.tokenHash,
      });
      return new Response(null, { status: 200 });
    }

    return new Response(null, { status: 405 });
  }

  // 2. List Updated Serial Numbers for an iPhone
  const listMatch = subPath.match(/^\/v1\/devices\/([^/]+)\/registrations\/([^/]+)\/?$/i);
  if (listMatch && request.method === 'GET') {
    const deviceId = decodeURIComponent(listMatch[1]);
    const passTypeId = decodeURIComponent(listMatch[2]);
    const updatedSince = url.searchParams.get('passesUpdatedSince') || null;

    const rpc = await callSupabaseRpc(supabaseUrl, anonKey, bearer, 'passkit_list_updated_passes', {
      p_device_id: deviceId,
      p_pass_type_id: passTypeId,
      p_updated_since: updatedSince,
    });

    const serials: string[] = Array.isArray(rpc.data?.serial_numbers) ? rpc.data.serial_numbers : [];
    if (serials.length === 0) {
      return new Response(null, { status: 204 });
    }

    return new Response(
      JSON.stringify({
        serialNumbers: serials,
        lastUpdated: String(rpc.data?.last_updated || Math.floor(Date.now() / 1000)),
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  // 3. Download Latest Signed .pkpass Bundle for iPhone Wallet Update
  const passMatch = subPath.match(/^\/v1\/passes\/([^/]+)\/([^/]+)\/?$/i);
  if (passMatch && request.method === 'GET') {
    const serial = decodeURIComponent(passMatch[2]);
    const authCheck = await verifyPassAuthorization(request, serial, env);
    if (!authCheck.valid) {
      return new Response(null, { status: 401 });
    }

    const parsed = parsePassSerial(serial);
    if (!parsed) {
      return new Response(null, { status: 404 });
    }

    const upstreamUrl = `https://sdeemalathr.com/api/wallet/apple-pass?store_id=${encodeURIComponent(
      parsed.storeId
    )}&customer_id=${encodeURIComponent(parsed.customerId)}&_t=${Date.now()}`;
    const passRes = await fetch(upstreamUrl, { method: 'GET' });
    if (!passRes.ok) {
      return new Response(null, { status: passRes.status });
    }

    const pkpassBytes = await passRes.arrayBuffer();
    return new Response(pkpassBytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.apple.pkpass',
        'Last-Modified': new Date().toUTCString(),
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      },
    });
  }

  // 4. Apple Wallet Diagnostic Logs Endpoint
  if (subPath === '/v1/log' && request.method === 'POST') {
    try {
      const logBody = await request.text();
      console.warn('[ApplePassKit Diagnostic Log]', logBody);
    } catch {}
    return new Response(null, { status: 200 });
  }

  return new Response(null, { status: 404 });
}

async function handleApplePush(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ success: false, error: 'Method not allowed' }, 405);
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, error: 'Invalid JSON body' }, 400);
  }

  const storeId = String(body?.store_id || '').trim();
  const customerId = body?.customer_id ? String(body.customer_id).trim() : null;
  const phone = body?.phone ? String(body.phone).trim() : null;
  const broadcast = Boolean(body?.broadcast);

  if (!storeId) {
    return jsonResponse({ success: false, error: 'store_id is required' }, 400);
  }

  const { supabaseUrl, anonKey, serviceRoleKey } = resolveSupabaseCredentials(env, request.headers);
  const bearer = serviceRoleKey || anonKey;

  const rpc = await callSupabaseRpc(supabaseUrl, anonKey, bearer, 'passkit_get_push_targets', {
    p_store_id: storeId,
    p_customer_id: customerId,
    p_phone: phone,
    p_broadcast: broadcast,
  });

  const targets: Array<{
    push_token: string;
    pass_type_id: string;
    serial_number: string;
    device_library_id: string;
  }> = Array.isArray(rpc.data?.targets) ? rpc.data.targets : [];

  if (targets.length === 0) {
    return jsonResponse({ success: true, total: 0, sent: 0, failed: 0, note: 'No registered Apple Wallet devices' });
  }

  if (!env.APNS_CERT || typeof env.APNS_CERT.fetch !== 'function') {
    return jsonResponse(
      {
        success: false,
        total: targets.length,
        sent: 0,
        failed: targets.length,
        error: 'APNS_CERT mTLS binding not configured on Worker',
      },
      500
    );
  }

  let sent = 0;
  let failed = 0;
  const results: Array<{ status: number; reason?: string }> = [];

  for (const t of targets) {
    try {
      const apnsRes = await env.APNS_CERT.fetch(
        `https://api.push.apple.com/3/device/${encodeURIComponent(t.push_token)}`,
        {
          method: 'POST',
          headers: {
            'apns-topic': t.pass_type_id || 'pass.com.sdeemalathr.loyalty',
            'apns-push-type': 'background',
            'apns-priority': '5',
            'content-type': 'application/json',
          },
          body: '{}',
        }
      );

      if (apnsRes.status === 200) {
        sent += 1;
        results.push({ status: 200 });
      } else {
        failed += 1;
        let reason = '';
        try {
          const errJson: any = await apnsRes.json();
          reason = String(errJson?.reason || '');
        } catch {}
        results.push({ status: apnsRes.status, ...(reason ? { reason } : {}) });
        if (apnsRes.status === 410 || reason === 'Unregistered') {
          await callSupabaseRpc(supabaseUrl, anonKey, bearer, 'passkit_remove_dead_push_token', {
            p_push_token: t.push_token,
          }).catch(() => {});
        }
      }
    } catch (e: any) {
      failed += 1;
      results.push({ status: 0, reason: e?.message || 'APNs fetch exception' });
    }
  }

  return jsonResponse({
    success: sent > 0 || failed === 0,
    total: targets.length,
    sent,
    failed,
    results,
  });
}

function escapeHtmlAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const pathnameLower = url.pathname.toLowerCase();

    // 0. Fast-path static files (zero DB overhead)
    if (request.method === 'GET' && isStaticFilePath(pathnameLower)) {
      const staticRes = await env.ASSETS.fetch(request);
      const isHashedAsset =
        pathnameLower.startsWith('/assets/') && (pathnameLower.endsWith('.js') || pathnameLower.endsWith('.css'));
      const headers = new Headers(staticRes.headers);
      if (isHashedAsset) {
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
      return new Response(staticRes.body, {
        status: staticRes.status,
        statusText: staticRes.statusText,
        headers,
      });
    }

    // 1. AI Menu Parse Route
    if (url.pathname === '/api/ai/parse-menu' && request.method === 'POST') {
      return handleParseMenu(request, env);
    }

    // 2. Cryptographically Verified Billing Webhook Route
    if (url.pathname === '/api/billing/webhook' && request.method === 'POST') {
      return handleBillingWebhook(request, env);
    }

    // 3. Authenticated Sandbox Webhook Route (Requires Store Owner JWT / Staff Token + Sandbox Mode)
    if (url.pathname === '/api/billing/sandbox-webhook' && request.method === 'POST') {
      return handleSandboxWebhook(request, env);
    }

    // 4. Apple PassKit Web Service & Live Push Endpoints (Handled directly with mTLS APNS_CERT)
    if (url.pathname.startsWith('/api/wallet/apple-passkit/')) {
      return handleApplePassKit(request, url, env);
    }
    if (url.pathname === '/api/wallet/apple-push') {
      return handleApplePush(request, env);
    }

    // 5. Central Digital Wallet Passes Route (Apple & Google Wallet pass generation)
    if (url.pathname.startsWith('/api/wallet/')) {
      const targetUrl = new URL(request.url);
      targetUrl.hostname = 'sdeemalathr.com';
      targetUrl.port = '';
      targetUrl.protocol = 'https:';
      const proxyRequest = new Request(targetUrl.toString(), request);
      return fetch(proxyRequest);
    }

    // 4.5 Exact-Dimension Same-Origin PNG PWA Icon Proxy (for Android WebAPK installability)
    if (url.pathname === '/api/pwa-icon' && request.method === 'GET') {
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

      const fallbackRes = await env.ASSETS.fetch(new Request(new URL(`/icon-${size}.png`, url.origin).toString()));
      return new Response(fallbackRes.body, {
        status: fallbackRes.status,
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'public, max-age=86400',
          ...CORS_HEADERS,
        },
      });
    }

    // 5. Dynamic Web App Manifest Route (Store-aware & Tenant-aware)
    if (url.pathname === '/api/manifest' || url.pathname === '/manifest.webmanifest' || url.pathname === '/manifest.json') {
      const meta = await resolveDynamicPwaMetadata(url, env, request.headers);
      const bgHex = String(meta.bgColor || '#0F172A').replace('#', '') || '0F172A';
      const buildIconSrc = (size: 192 | 512, maskable = false) => {
        if (meta.iconUrl.startsWith('https://') || meta.iconUrl.startsWith('http://')) {
          return `${url.origin}/api/pwa-icon?size=${size}&bg=${encodeURIComponent(bgHex)}&url=${encodeURIComponent(meta.iconUrl)}${maskable ? '&maskable=1' : ''}`;
        }
        return `${url.origin}/icon-${size}.png`;
      };

      const manifest = {
        id: meta.resolvedId,
        name: meta.manifestName,
        short_name: meta.manifestShortName,
        description: meta.manifestDesc,
        start_url: meta.resolvedStartUrl,
        scope: meta.resolvedScope,
        display: 'standalone',
        background_color: meta.bgColor,
        theme_color: meta.themeColor,
        orientation: 'portrait',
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

      return new Response(JSON.stringify(manifest), {
        status: 200,
        headers: {
          'Content-Type': 'application/manifest+json; charset=utf-8',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          ...CORS_HEADERS,
        },
      });
    }

    // 5.5 Canonical Clean-Path 302 Redirects for Legacy Query & /app/:slug URLs
    if (request.method === 'GET' && !url.searchParams.has('reset')) {
      const rawStore = (url.searchParams.get('store') || '').trim().toLowerCase();
      const rawTenant = (url.searchParams.get('tenant') || '').trim().toLowerCase();
      const rawPortal = (url.searchParams.get('portal') || '').trim().toLowerCase();

      if ((url.pathname === '/' || url.pathname === '') && rawStore) {
        const portal = normalizePortalName(rawPortal || 'customer');
        if (['customer', 'cashier', 'scanner', 'admin', 'kds', 'driver'].includes(portal)) {
          const target = new URL(buildCanonicalStorePath(rawStore, portal), url.origin);
          url.searchParams.forEach((v, k) => {
            if (k !== 'store' && k !== 'portal') target.searchParams.set(k, v);
          });
          return Response.redirect(target.toString(), 302);
        }
      }

      if ((url.pathname === '/' || url.pathname === '') && rawTenant && !rawStore) {
        const portal = normalizePortalName(rawPortal || 'join');
        const target = new URL(buildCanonicalTenantPath(rawTenant, portal), url.origin);
        url.searchParams.forEach((v, k) => {
          if (k !== 'tenant' && k !== 'portal') target.searchParams.set(k, v);
        });
        return Response.redirect(target.toString(), 302);
      }

      const appMatch = url.pathname.match(/^\/app\/([^/]+)\/?$/i);
      if (appMatch) {
        const slug = decodeURIComponent(appMatch[1]).trim().toLowerCase();
        if (slug && !RESERVED_SLUGS.has(slug)) {
          const target = new URL(buildCanonicalStorePath(slug, 'customer'), url.origin);
          url.searchParams.forEach((v, k) => target.searchParams.set(k, v));
          return Response.redirect(target.toString(), 302);
        }
      }
    }

    // 6. Serve SPA HTML with Edge PWA Meta & Manifest Injection for iOS Safari
    let response: Response;
    try {
      response = await env.ASSETS.fetch(request);
    } catch {
      response = await env.ASSETS.fetch(new Request(new URL('/index.html', url.origin).toString(), { method: 'GET' }));
    }

    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    headers.set('Pragma', 'no-cache');
    headers.set('Expires', '0');

    const contentType = (headers.get('content-type') || '').toLowerCase();
    if (request.method === 'GET' && contentType.includes('text/html')) {
      const fallbackResponse = response.clone();
      try {
        const meta = await resolveDynamicPwaMetadata(url, env, request.headers);
        let html = await response.text();
        const safeTitle = escapeHtmlAttr(meta.manifestShortName);
        const safeManifestHref = escapeHtmlAttr(meta.manifestHref);
        const bgHex = String(meta.bgColor || '#0F172A').replace('#', '') || '0F172A';
        const appleTouchUrl =
          meta.iconUrl.startsWith('https://') || meta.iconUrl.startsWith('http://')
            ? `${url.origin}/api/pwa-icon?size=192&bg=${encodeURIComponent(bgHex)}&url=${encodeURIComponent(meta.iconUrl)}`
            : `${url.origin}/icon-192.png`;
        const safeAppleIcon = escapeHtmlAttr(appleTouchUrl);

        html = html.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${safeTitle}</title>`);
        html = html.replace(
          /<meta\s+name="apple-mobile-web-app-title"\s+content="[^"]*"\s*\/?>/i,
          () => `<meta name="apple-mobile-web-app-title" content="${safeTitle}" />`
        );
        html = html.replace(
          /<link\s+rel="manifest"\s+href="[^"]*"\s+id="app-manifest"\s*\/?>/i,
          () => `<link rel="manifest" href="${safeManifestHref}" id="app-manifest" />`
        );
        if (/<link\s+rel="apple-touch-icon"[^>]*>/i.test(html)) {
          html = html.replace(
            /<link\s+rel="apple-touch-icon"[^>]*>/i,
            () => `<link rel="apple-touch-icon" sizes="180x180" href="${safeAppleIcon}" />`
          );
        } else {
          html = html.replace(
            /<link\s+rel="manifest"[^>]*>/i,
            (m) => `${m}\n    <link rel="apple-touch-icon" sizes="180x180" href="${safeAppleIcon}" />`
          );
        }

        headers.delete('content-length');
        return new Response(html, {
          status: response.status,
          statusText: response.statusText,
          headers,
        });
      } catch {
        return new Response(fallbackResponse.body, {
          status: fallbackResponse.status,
          statusText: fallbackResponse.statusText,
          headers,
        });
      }
    }

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
};
