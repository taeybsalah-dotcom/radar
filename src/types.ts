import { getActiveTenantConfig } from './config/tenant';

// 🛡️ Strict 5-Tier Role-Based Access Control (RBAC)
export type UserRole = 'super_admin' | 'partner' | 'merchant' | 'cashier' | 'customer';

export interface AuthUser {
  id: string;
  role: UserRole;
  phone?: string;
  name?: string;
  storeId?: string;
  storeSlug?: string;
  partnerId?: string;
  partnerSlug?: string;
  token?: string;
  metadata?: Record<string, any>;
}

export interface AuthSessionState {
  user: AuthUser | null;
  role: UserRole | null;
  isAuthenticated: boolean;
  isLoading: boolean;
}

export interface StoreBanner {
  id: string;
  image_url: string;
  title?: string;
  quote?: string;
  badge_text?: string;
}

export interface StoreWallet {
  id?: string;
  store_id: string;
  sms_quota: number; // رصيد الرسائل القصيرة القديم (مؤرشف)
  sms_used: number; // المستخدم
  wa_quota: number; // رصيد رسائل الواتساب (الافتتاحي 100 رسالة OTP مجانية)
  wa_used: number; // المستخدم
  cashier_limit: number; // الحد الأقصى الافتراضي لحسابات الكاشير (2)
  extra_cashiers_purchased: number; // عدد الكاشيرات الإضافية المشتراة (200 ريال لكل كاشير)
  whatsapp_provider?: 'meta' | 'direct' | 'qr'; // نوع الربط: عبر Meta Cloud API أو الإرسال المباشر wa.me أو باركود مجاني
  meta_phone_number_id?: string;
  meta_waba_id?: string;
  meta_access_token?: string;
  created_at?: string;
  updated_at?: string;
}

export interface PlatformIntegrationsConfig {
  id?: string;
  telegram_bot_token?: string;
  telegram_bot_username?: string;
  telegram_admin_chat_id?: string;
  telegram_enabled: boolean;
  gemini_api_key?: string;
  gemini_model: string;
  gemini_enabled: boolean;
  whatsapp_provider: 'meta' | 'ultramsg' | 'custom';
  whatsapp_phone_number_id?: string;
  whatsapp_waba_id?: string;
  whatsapp_access_token?: string;
  whatsapp_instance_id?: string;
  whatsapp_enabled: boolean;
  whatsapp_tier_1000_price?: number; // سعر باقة 1000 رسالة واتساب للتاجر بالريال السعودي (الافتراضي 150 ر.س)

  //  Apple Wallet Gateway Credentials
  apple_wallet_enabled?: boolean;
  apple_pass_type_id?: string; // e.g. pass.com.radar.loyalty
  apple_team_id?: string; // e.g. 9B7K82MNPQ
  apple_cert_p12_base64?: string;
  apple_cert_password?: string;

  // 🌐 Google Wallet API Gateway Credentials
  google_wallet_enabled?: boolean;
  google_issuer_id?: string; // e.g. 3388000000022394821
  google_client_email?: string; // Google Cloud Service Account Email
  google_private_key?: string; // RSA Private Key for JWT Signing

  updated_at?: string;
}

export interface PublicPlatformIntegrations {
  telegram_enabled: boolean;
  telegram_bot_username?: string | null;
  gemini_enabled: boolean;
  whatsapp_enabled: boolean;
  whatsapp_tier_1000_price?: number; // سعر باقة 1000 رسالة المعروض للتاجر
  apple_wallet_enabled?: boolean;
  apple_pass_type_id?: string | null;
  google_wallet_enabled?: boolean;
  google_issuer_id?: string | null;
}

export type StoreSubscriptionStatus = 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled';

// 🏛️ Unified 5-Stage Status Pipeline (Standardized across all dashboards & database)
export type UnifiedLifecycleStage =
  | 'طلب جديد'
  | 'جاري التأسيس'
  | 'تم التأسيس'
  | 'تحت المراجعة'
  | 'مشترك مدفوع';

export interface UnifiedStageInfo {
  key: 'NEW' | 'IN_SETUP' | 'SETUP_COMPLETE' | 'TRIAL' | 'UNDER_REVIEW' | 'PAID_ACTIVE';
  label: UnifiedLifecycleStage | 'فترة تجريبية';
  badgeClass: string;
  icon: string;
  isPaidActive: boolean;
}

export function resolveUnifiedStage(
  item:
    | {
        setup_fee_paid?: boolean | null;
        subscription_status?: string | null;
        status?: string | null;
        lifecycle_stage?: string | null;
        subscription_active?: boolean | null;
        has_paid_invoice?: boolean | null;
        latest_paid_invoice?: any;
        converted_store_id?: string | null;
        store_id?: string | null;
        id?: string | null;
        slug?: string | null;
        store_name?: string | null;
        [key: string]: any;
      }
    | null
    | undefined
): UnifiedStageInfo {
  if (!item) {
    return {
      key: 'NEW',
      label: 'طلب جديد',
      badgeClass: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
      icon: '🆕',
      isPaidActive: false,
    };
  }

  const it = item as any;
  const isDirectStoreObject =
    it.setup_fee_paid !== undefined ||
    it.subscription_status !== undefined ||
    it.subscription_end_date !== undefined;

  // فحص المتجر المرتبط فقط إذا كان العنصر عبارة عن Lead وليس كائن متجر مكتمل من السيرفر
  // (لمنع كاش المتصفح القديم في radar_local_stores من طغيان بيانات الاشتراك الحية على الأندرويد وغيره)
  let matchedStore: any = null;
  if (!isDirectStoreObject && typeof window !== 'undefined') {
    try {
      const rawStores = localStorage.getItem('radar_local_stores');
      if (rawStores) {
        const parsedStores = JSON.parse(rawStores);
        if (Array.isArray(parsedStores)) {
          matchedStore = parsedStores.find(
            (s: any) =>
              (it.converted_store_id && s.id === it.converted_store_id) ||
              (it.id && s.id === it.id) ||
              (it.slug && s.slug === it.slug) ||
              (it.store_name && s.name && s.name.trim().toLowerCase() === it.store_name.trim().toLowerCase())
          );
        }
      }
    } catch {}
  }

  const effectiveObj = matchedStore || it;

  // 🛡️ فحص التجربة المجانية الصارم: أي متجر بحالة trial أو setup_fee_paid = false هو في التجربة قطعيّاً
  const isTrial = Boolean(
    effectiveObj.subscription_status === 'trial' ||
    effectiveObj.status === 'trial' ||
    effectiveObj.setup_fee_paid === false ||
    it.subscription_status === 'trial' ||
    it.status === 'trial' ||
    it.setup_fee_paid === false ||
    effectiveObj.lifecycle_stage === 'فترة تجريبية' ||
    it.lifecycle_stage === 'فترة تجريبية' ||
    effectiveObj.subscription_plan === 'trial' ||
    it.subscription_plan === 'trial'
  );

  // فحص ما إذا كان المتجر أو الطلب مرتبطاً بعمولة مسوق معتمدة أو قيد مالي مدفوع
  let hasCommissionOrLedgerProof = false;
  if (typeof window !== 'undefined' && !isTrial) {
    try {
      const rawComms = localStorage.getItem('radar_local_partner_commissions');
      if (rawComms) {
        const comms = JSON.parse(rawComms);
        if (Array.isArray(comms)) {
          const cMatch = comms.find(
            (c: any) =>
              (c.store_id && (c.store_id === effectiveObj.id || c.store_id === it.converted_store_id)) ||
              (c.merchant_lead_id && (c.merchant_lead_id === it.id || c.merchant_lead_id === effectiveObj.id)) ||
              (c.merchant_name && ((effectiveObj.name && c.merchant_name.trim().toLowerCase() === effectiveObj.name.trim().toLowerCase()) ||
                                   (it.store_name && c.merchant_name.trim().toLowerCase() === it.store_name.trim().toLowerCase())))
          );
          if (cMatch && (cMatch.status === 'EARNED' || cMatch.status === 'AVAILABLE' || cMatch.status === 'PAID')) {
            hasCommissionOrLedgerProof = true;
          }
        }
      }
    } catch {}
  }

  // 1. تحت المراجعة (Under Review / Suspended)
  const isSuspended = Boolean(
    effectiveObj.status === 'تحت المراجعة' ||
    effectiveObj.status === 'UNDER_REVIEW' ||
    effectiveObj.status === 'suspended' ||
    effectiveObj.subscription_status === 'suspended' ||
    effectiveObj.lifecycle_stage === 'تحت المراجعة' ||
    it.status === 'UNDER_REVIEW' ||
    it.status === 'تحت المراجعة' ||
    it.lifecycle_stage === 'تحت المراجعة'
  );

  if (isSuspended) {
    return {
      key: 'UNDER_REVIEW',
      label: 'تحت المراجعة',
      badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
      icon: '⏳',
      isPaidActive: false,
    };
  }

  // 2. المشترك المدفوع (Paid Active): لا يمكن أبداً لمن هو في فترة تجريبية أن يكون مدفوعاً!
  const isPaid = !isSuspended && !isTrial && Boolean(
    effectiveObj.setup_fee_paid === true && (
      effectiveObj.subscription_status === 'active' ||
      effectiveObj.lifecycle_stage === 'مشترك مدفوع' ||
      effectiveObj.has_paid_invoice === true ||
      Boolean(effectiveObj.latest_paid_invoice) ||
      hasCommissionOrLedgerProof
    )
  );

  if (isPaid) {
    return {
      key: 'PAID_ACTIVE',
      label: 'مشترك مدفوع',
      badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40 shadow-sm',
      icon: '👑',
      isPaidActive: true,
    };
  }

  // 3. جاري التأسيس (In Setup / Converting)
  const isInSetup = Boolean(
    effectiveObj.lifecycle_stage === 'جاري التأسيس' ||
    effectiveObj.status === 'جاري التأسيس' ||
    effectiveObj.status === 'IN_SETUP' ||
    effectiveObj.status === 'CONVERTING' ||
    it.status === 'CONVERTING' ||
    it.status === 'IN_SETUP' ||
    it.lifecycle_stage === 'جاري التأسيس'
  );

  if (isInSetup) {
    return {
      key: 'IN_SETUP',
      label: 'جاري التأسيس',
      badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      icon: '⚙️',
      isPaidActive: false,
    };
  }

  // 4. طلب جديد (New Request)
  const isNew = Boolean(
    effectiveObj.lifecycle_stage === 'طلب جديد' ||
    effectiveObj.status === 'طلب جديد' ||
    effectiveObj.status === 'NEW' ||
    it.status === 'NEW' ||
    it.lifecycle_stage === 'طلب جديد'
  );

  if (isNew && !effectiveObj.converted_store_id && !effectiveObj.slug) {
    return {
      key: 'NEW',
      label: 'طلب جديد',
      badgeClass: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
      icon: '🆕',
      isPaidActive: false,
    };
  }

  // 5. تم التأسيس / فترة تجريبية (Setup Complete / Trial Store)
  return {
    key: 'SETUP_COMPLETE',
    label: 'تم التأسيس',
    badgeClass: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
    icon: '🚀',
    isPaidActive: false,
  };
}

/**
 * 🏛️ Strict Single Source of Truth Helper for 5-Stage Pipeline
 * Always returns ONLY one of: 'طلب جديد' | 'جاري التأسيس' | 'تم التأسيس' | 'تحت المراجعة' | 'مشترك مدفوع'
 */
export function getStoreUnifiedStage(
  store:
    | {
        setup_fee_paid?: boolean | null;
        subscription_status?: string | null;
        status?: string | null;
        lifecycle_stage?: string | null;
        subscription_active?: boolean | null;
        id?: string | null;
        slug?: string | null;
        [key: string]: any;
      }
    | null
    | undefined
): UnifiedLifecycleStage {
  const lbl = resolveUnifiedStage(store).label;
  if (lbl === 'فترة تجريبية') return 'تم التأسيس';
  return lbl as UnifiedLifecycleStage;
}

export interface StoreInvoice {
  id: string;
  store_id: string;
  invoice_number: string;
  invoice_type: 'setup' | 'renewal' | 'upgrade' | 'extra_cashier';
  amount: number;
  vat_amount?: number;
  net_amount?: number;
  currency: string;
  status: 'pending' | 'paid' | 'failed' | 'refunded';
  payment_method?: string; // 'mada' | 'credit_card' | 'apple_pay' | 'stc_pay' | 'sandbox'
  gateway: 'moyasar' | 'tap' | 'sandbox';
  gateway_payment_id?: string;
  plan_id?: string;
  plan_name?: string;
  paid_at?: string;
  created_at?: string;
  metadata?: any;
}

export interface BranchDaySchedule {
  day: 'sunday' | 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday';
  day_ar: string;
  is_open: boolean;
  open_time: string; // "09:00"
  close_time: string; // "23:00"
}

export interface DeliveryDistanceTier {
  id: string;
  max_km: number; // أقصى مسافة بالكيلومتر (مثال: 5)
  fee: number; // رسوم التوصيل بالريال لهذا النطاق
  label?: string; // تسمية النطاق (مثال: "نطاق قريب (0 - 5 كم)")
}

export interface CustomerSavedAddress {
  id: string;
  label: string; // 'البيت' | 'العمل' | 'الاستراحة' | 'أخرى'
  icon?: 'home' | 'building' | 'map-pin' | 'heart';
  district: string; // الحي
  street?: string; // الشارع
  building_no?: string; // رقم المبنى / الشقة
  notes?: string; // تفاصيل إضافية
  map_url?: string; // رابط خرائط قوقل
  lat?: number;
  lng?: number;
  photo_url?: string; // صورة واجهة المبنى أو الموقع (مضغوطة)
  is_default?: boolean;
  created_at?: string;
}

export interface StoreBranch {
  id: string;
  store_id: string;
  branch_code: string;
  name: string;
  city?: string | null;
  address?: string | null;
  phone?: string | null;
  is_main: boolean;
  status: 'active' | 'inactive';
  is_open?: boolean;
  manual_override?: 'auto' | 'forced_open' | 'forced_closed';
  working_hours?: BranchDaySchedule[];
  busy_mode?: boolean;
  pickup_available?: boolean;
  delivery_available?: boolean;
  dine_in_available?: boolean;
  // 🛵 إعدادات النطاق والتسعير الجغرافي للفرع
  lat?: number | null;
  lng?: number | null;
  delivery_radius_km?: number; // أقصى مسافة توصيل للفرع بالكيلومتر (افتراضياً 15 كم)
  delivery_pricing_type?: 'fixed' | 'tiered'; // نوع التسعير: ثابت أو حسب الشرائح
  delivery_fee?: number; // السعر الثابت الافتراضي
  delivery_tiers?: DeliveryDistanceTier[]; // شرائح التوصيل حسب الكيلومتر
  created_at?: string;
  updated_at?: string;
}

export interface Store {
  id: string;
  slug: string;
  name: string;
  store_code?: string; // كود العرض المختصر للمتجر مثل RD-1001 للتعريف السريع
  tax_number?: string | null; // الرقم الضريبي للمتجر لدى هيئة الزكاة والضريبة والجمارك (ZATCA) - من fulfillment_settings
  vat_enabled?: boolean; // true = فاتورة ضريبية 15%، false = فاتورة مبيعات بدون ضريبة (من fulfillment_settings.vat_enabled)
  vat_number?: string;
  cr_number?: string; // رقم السجل التجاري (10 أرقام)
  phone?: string;
  is_demo?: boolean;
  logo_url: string | null;
  primary_color: string;
  secondary_color: string;
  theme_mode?: 'light' | 'dark' | 'warm_cream' | 'system';
  background_color?: string; // لون خلفية المنصة المخصصة
  card_color?: string; // لون البطاقات والأسطح المخصصة
  card_text_color?: string; // لون نصوص البطاقة
  theme_preset?: string; // اسم القالب المختار
  points_per_riyal: number;
  subscription_active: boolean;
  status?: StoreSubscriptionStatus | UnifiedLifecycleStage | string; // حالة المتجر العامة
  subscription_status?: StoreSubscriptionStatus; // 'trial' | 'active' | 'past_due' | 'suspended'
  lifecycle_stage?: UnifiedLifecycleStage; // خط الأنابيب الموحد خماسي المراحل
  subscription_plan?: string; // 'trial' | 'pro' | 'enterprise'
  subscription_plan_id?: string; // معرف باقة الاشتراك المختارة
  plan_code?: string; // كود الباقة المختارة
  trial_start_date?: string;
  trial_end_date?: string; // نهاية فترة الـ 14 يوم المجانية
  subscription_start_date?: string;
  subscription_end_date?: string; // تاريخ انتهاء الاشتراك الشهري
  setup_fee_paid?: boolean; // هل تم سداد رسوم التأسيس (500 ريال) لمرة واحدة؟
  has_paid_invoice?: boolean; // هل يملك المتجر فاتورة مسددة فعلياً؟
  latest_paid_invoice?: StoreInvoice | null; // آخر فاتورة مسددة للمتجر
  renewal_amount?: number; // قيمة التجديد الشهري (195 ريال)
  payment_gateway?: 'moyasar' | 'tap' | 'sandbox';
  gateway_customer_id?: string;
  gateway_subscription_id?: string;
  partner_id?: string | null;
  referral_code?: string | null;
  manager_name?: string | null;
  manager_contact?: string | null;
  custom_domain?: string | null; // الدومين المخصص مثل vip.batates.com أو loyalty.mybrand.sa
  telegram_chat_id?: string | null;
  telegram_notifications_enabled?: boolean;
  slider_images?: StoreBanner[]; // صور معرض وسلايدر واجهة العميل
  welcome_gift_type?: 'POINTS' | 'STAMPS' | 'OFFER' | 'NONE'; // نوع الهدية الترحيبية للعميل الجديد (نقاط، أختام، أو كوبون)
  welcome_points?: number; // عدد النقاط إذا كانت الهدية نقاطاً (مثال: 50)
  welcome_offer_title?: string; // عنوان العرض أو التجربة المجانية إذا كانت الهدية عرضاً (مثال: قهوة مجانية ترحيبية)
  max_cashier_invoice_amount?: number; // سقف الفواتير العادية للكاشير (مثال: 500 ريال) - ما زاد يتطلب رمز المدير
  admin_pin?: string; // الرمز السري الرئيسي لمدير المتجر
  catalog_enabled?: boolean; // تفعيل قائمة المنيو والخدمات
  // 🎛️ Module Toggles (SaaS Architecture)
  enable_orders?: boolean; // تفعيل/إيقاف الطلبات الفورية والمنيو (من قبل التاجر)
  enable_bookings?: boolean; // تفعيل/إيقاف حجوزات المواعيد والخدمات (من قبل التاجر)
  enable_loyalty?: boolean; // تفعيل/إيقاف برنامج الولاء والنقاط (من قبل التاجر)
  enable_pos?: boolean; // تفعيل نقاط البيع والكاشير والورديات
  enable_kds?: boolean; // تفعيل شاشة المطبخ وإدارة الطاولات
  enable_drivers?: boolean; // تفعيل أسطول السائقين وتطبيق المندوب
  enable_inventory?: boolean; // تفعيل المخزون وتكاليف المواد وقارئ الفواتير
  owner_enable_orders?: boolean; // صلاحية باقة المنصة للطلبات (من قبل المالك)
  owner_enable_bookings?: boolean; // صلاحية باقة المنصة للحجوزات (من قبل المالك)
  owner_enable_loyalty?: boolean; // صلاحية باقة المنصة للولاء (من قبل المالك)
  owner_enable_pos?: boolean; // باقة المالك للكاشير ونقاط البيع
  owner_enable_kds?: boolean; // باقة المالك لشاشة المطبخ والطاولات
  owner_enable_drivers?: boolean; // باقة المالك لأسطول السائقين
  owner_enable_inventory?: boolean; // باقة المالك للمخزون
  business_type?: 'restaurant_cafe' | 'salon_spa' | 'car_wash' | 'retail_loyalty' | 'custom';
  enable_pos_whatsapp_receipt?: boolean; // تفعيل إرسال الفاتورة عبر الواتساب في الكاشير
  fulfillment_settings?: StoreFulfillmentSettings; // إعدادات طرق الاستلام والتوصيل والحجز
  wallet?: StoreWallet; // محفظة باقات المتجر وحدود العمليات
  grace_period_days?: number; // فترة السماح بالأيام (افتراضي 3 إلى 5 أيام)
  grace_period_ends_at?: string; // تاريخ انتهاء فترة السماح
  in_grace_period?: boolean; // هل المتجر حالياً في فترة السماح؟
  complimentary_days_granted?: number; // إجمالي الأيام الإضافية الممنوحة يدوياً من الإدارة
  last_override_at?: string; // تاريخ آخر تمديد يدوي
  last_override_reason?: string; // سبب التمديد اليدوي الأخير
  branches?: StoreBranch[]; // فروع المتجر
  modules_enabled?: { menu?: boolean; bookings?: boolean; loyalty?: boolean };
  has_menu_module?: boolean;
  has_bookings_module?: boolean;
  created_at?: string;
  updated_at?: string;
}

// 🎛️ فحص حالة الموديولات الفعالة للمتجر مع تطبيق تسلسل الصلاحيات الثلاثي (منصة الأثر ∩ الوكيل ∩ التاجر)
export function getStoreActiveModules(store?: Partial<Store> | null) {
  const tenantCfg = getActiveTenantConfig();
  const tenantAllowed = tenantCfg?.allowedModules || {
    loyalty: true,
    pos: true,
    orders: true,
    bookings: true,
    kds: true,
    drivers: true,
    inventory: true,
  };
  const tenantMode = tenantCfg?.operatingMode || 'full';

  if (!store) {
    return {
      orders: tenantAllowed.orders,
      bookings: tenantAllowed.bookings,
      loyalty: tenantAllowed.loyalty,
      pos: tenantAllowed.pos,
      kds: tenantAllowed.kds && tenantAllowed.orders,
      drivers: tenantAllowed.drivers,
      inventory: tenantAllowed.inventory,
      ownerOrders: tenantAllowed.orders,
      ownerBookings: tenantAllowed.bookings,
      ownerLoyalty: tenantAllowed.loyalty,
      ownerPos: tenantAllowed.pos,
      ownerKds: tenantAllowed.kds && tenantAllowed.orders,
      ownerDrivers: tenantAllowed.drivers,
      ownerInventory: tenantAllowed.inventory,
      merchantOrders: tenantAllowed.orders,
      merchantBookings: tenantAllowed.bookings,
      merchantLoyalty: tenantAllowed.loyalty,
      merchantPos: tenantAllowed.pos,
      merchantKds: tenantAllowed.kds && tenantAllowed.orders,
      merchantDrivers: tenantAllowed.drivers,
      merchantInventory: tenantAllowed.inventory,
      tenantAllowedModules: tenantAllowed,
      tenantOperatingMode: tenantMode,
      hasAtLeastOneActive:
        tenantAllowed.orders || tenantAllowed.bookings || tenantAllowed.loyalty || tenantAllowed.pos,
      businessType: (tenantMode === 'loyalty_only' ? 'retail_loyalty' : 'custom') as
        | 'restaurant_cafe'
        | 'salon_spa'
        | 'car_wash'
        | 'retail_loyalty'
        | 'custom',
    };
  }

  const fs = (
    typeof store.fulfillment_settings === 'object' && store.fulfillment_settings !== null
      ? store.fulfillment_settings
      : {}
  ) as Record<string, any>;

  const businessType = (
    tenantMode === 'loyalty_only'
      ? 'retail_loyalty'
      : store.business_type || fs.business_type || 'custom'
  ) as
    | 'restaurant_cafe'
    | 'salon_spa'
    | 'car_wash'
    | 'retail_loyalty'
    | 'custom';

  const pickBool = (topVal: boolean | undefined, fsVal: any, defaultVal = true): boolean => {
    if (typeof fsVal === 'boolean') return fsVal;
    if (typeof topVal === 'boolean') return topVal;
    return defaultVal;
  };

  const isLoyaltyOnlyPreset = businessType === 'retail_loyalty' || tenantMode === 'loyalty_only';

  // 1. سقف المنصة الأم (Al-Athar Core) ∩ صلاحية الوكيل للمتجر (Owner Plan Permission)
  const ownerOrders =
    !tenantAllowed.orders || isLoyaltyOnlyPreset
      ? false
      : pickBool(store.owner_enable_orders, fs.owner_enable_orders, true);
  const ownerBookings =
    !tenantAllowed.bookings || isLoyaltyOnlyPreset
      ? false
      : pickBool(store.owner_enable_bookings, fs.owner_enable_bookings, true);
  const ownerLoyalty = !tenantAllowed.loyalty
    ? false
    : pickBool(store.owner_enable_loyalty, fs.owner_enable_loyalty, true);
  const ownerPos =
    !tenantAllowed.pos || isLoyaltyOnlyPreset
      ? false
      : pickBool(store.owner_enable_pos, fs.owner_enable_pos, true);
  const ownerKds =
    tenantAllowed.kds &&
    !isLoyaltyOnlyPreset &&
    pickBool(store.owner_enable_kds, fs.owner_enable_kds, true) &&
    ownerOrders;
  const ownerDrivers =
    !tenantAllowed.drivers || isLoyaltyOnlyPreset
      ? false
      : pickBool(store.owner_enable_drivers, fs.owner_enable_drivers, true);
  const ownerInventory =
    !tenantAllowed.inventory || isLoyaltyOnlyPreset
      ? false
      : pickBool(store.owner_enable_inventory, fs.owner_enable_inventory, true);

  // 2. إعدادات التاجر الداخلية
  const merchantOrders = pickBool(store.enable_orders, fs.enable_orders, true);
  const merchantBookings = pickBool(store.enable_bookings, fs.enable_bookings, true);
  const merchantLoyalty = pickBool(store.enable_loyalty, fs.enable_loyalty, true);
  const merchantPos = pickBool(store.enable_pos, fs.enable_pos, true);
  const merchantKds = pickBool(store.enable_kds, fs.enable_kds, true);
  const merchantDrivers = pickBool(store.enable_drivers, fs.enable_drivers, true);
  const merchantInventory = pickBool(store.enable_inventory, fs.enable_inventory, true);

  // 3. حالة المتجر الفعلية (Effective Module State)
  const orders = ownerOrders && merchantOrders;
  const bookings = ownerBookings && merchantBookings;
  const loyalty = ownerLoyalty && merchantLoyalty;
  const pos = ownerPos && merchantPos;
  const kds = ownerKds && merchantKds && orders;
  const drivers = ownerDrivers && merchantDrivers;
  const inventory = ownerInventory && merchantInventory;

  return {
    orders,
    bookings,
    loyalty,
    pos,
    kds,
    drivers,
    inventory,
    ownerOrders,
    ownerBookings,
    ownerLoyalty,
    ownerPos,
    ownerKds,
    ownerDrivers,
    ownerInventory,
    merchantOrders,
    merchantBookings,
    merchantLoyalty,
    merchantPos,
    merchantKds,
    merchantDrivers,
    merchantInventory,
    tenantAllowedModules: tenantAllowed,
    tenantOperatingMode: tenantMode,
    hasAtLeastOneActive: orders || bookings || loyalty || pos,
    businessType,
  };
}

// ===================================================
// 🛍️ Smart Catalog, Menu, Services & Ordering Types
// ===================================================

export interface CatalogModifierOption {
  id: string;
  name: string; // مثال: "جبنة إضافية", "صوص حار", "بدون بصل"
  price_delta: number; // السعر الإضافي (0 أو أكثر)
  is_default?: boolean;
}

export interface CatalogModifierGroup {
  id: string;
  title?: string; // مثال: "الإضافات الاختيارية", "الحجم", "الصلصة"
  name?: string; // اسم المجموعة
  min_select?: number; // 0 للاختياري، 1 للإجباري
  max_select?: number; // 1 لاختيار أحادي (Radio)، أو أكثر لاختيارات متعددة (Checkbox)
  required?: boolean; // هل التحديد إجباري
  allow_multiple?: boolean; // هل متاح تحديد أكثر من خيار
  max_selections?: number; // الحد الأقصى للاختيارات المتعددة
  options: CatalogModifierOption[];
}

export interface CatalogItem {
  id: string;
  store_id: string;
  name: string;
  description?: string | null;
  category: string; // مثال: "وجبات رئيسية", "مشروبات", "خدمات VIP", "عناية"
  price: number;
  cost_price?: number;
  barcode?: string;
  vat_rate?: number;
  image_url?: string | null;
  item_type: 'product' | 'service'; // 'product' = وجبة/منتج، 'service' = خدمة تتطلب حضور وموعد
  duration_minutes?: number; // مدة الخدمة بالدقائق (إن وجدت)
  modifier_groups?: CatalogModifierGroup[];
  is_available: boolean; // متاح / نفد مؤقتاً
  show_in_pos?: boolean; // الظهور في شاشة الكاشير (POS)
  show_in_web?: boolean; // الظهور في تطبيق الويب / المنيو للعميل
  sort_order?: number;
  created_at?: string;
}

export type FulfillmentType = 'dine_in' | 'takeaway' | 'delivery' | 'service_booking';

export type OnlineGatewayProvider = 'sandbox' | 'moyasar' | 'geidea' | 'tap';
export type SoftPOSProvider = 'none' | 'nearpay' | 'geidea';

export interface StorePaymentConfig {
  // 1. الدفع الإلكتروني عبر التطبيق (Online In-App Payments)
  online_enabled: boolean;
  online_provider: OnlineGatewayProvider;
  online_mode: 'sandbox' | 'live';
  online_public_key?: string;
  online_secret_key?: string;

  // 2. الدفع الحضوري باللمس على التابلت (SoftPOS / Tap-to-Phone)
  softpos_enabled: boolean;
  softpos_provider: SoftPOSProvider;
  softpos_mode: 'sandbox' | 'live';
  softpos_api_key?: string;
  softpos_terminal_id?: string;

  // 3. الدفع الحضوري التقليدي (Traditional In-Store POS)
  allow_cash: boolean;
  allow_external_pos: boolean; // جهاز شبكة بنكي خارجي عادي
}

export type LandingShowcaseMode = 'auto' | 'loyalty' | 'pos' | 'full';
export type EffectiveLandingMode = 'loyalty' | 'pos' | 'full';

export interface PlatformPaymentConfig {
  tenant_id?: string;
  enabled: boolean;
  provider: OnlineGatewayProvider;
  mode: 'sandbox' | 'live';
  public_key?: string;
  secret_key?: string;
  allow_cash: boolean;
  allow_bank_transfer: boolean;
  bank_details?: {
    bank_name: string;
    account_name: string;
    iban: string;
  };
  subscription_payment_mode?: 'online' | 'whatsapp_transfer';
  subscription_whatsapp?: string;
  show_plans_on_landing?: boolean;
  show_plans_in_store_admin?: boolean;
  default_trial_days?: number;
  landing_showcase_mode?: LandingShowcaseMode;
  effective_landing_mode?: EffectiveLandingMode;
  show_upcoming_phase_teaser?: boolean;
  tenant_operating_mode?: 'full' | 'loyalty_only' | 'pos_only' | 'custom';
  tenant_allowed_modules?: {
    loyalty: boolean;
    pos: boolean;
    orders: boolean;
    bookings: boolean;
    kds: boolean;
    drivers: boolean;
    inventory: boolean;
  };
  updated_at?: string;
}

export interface StoreFulfillmentSettings {
  allow_dine_in: boolean; // متاح تناول محلي (طاولات)
  allow_takeaway: boolean; // متاح استلام سفري / سيارة
  allow_delivery: boolean; // متاح توصيل للعنوان
  delivery_fee: number; // رسوم التوصيل بالريال (0 = مجاني)
  allow_service_booking: boolean; // متاح حجز مواعيد خدمات وحضور
  booking_notice_minutes?: number; // وقت الإشعار المسبق للموعد (افتراضياً 30 دقيقة)
  booking_confirmation_mode?: 'auto' | 'manual'; // نمط تأكيد المواعيد: auto فوري تلقائي، manual يدوي من الكاشير أو التلجرام

  // 💳 سياسات الدفع الإلكتروني في التطبيق (تحكم التاجر)
  online_payment_enabled?: boolean; // تفعيل الدفع الإلكتروني العام بالمتجر
  orders_payment_policy?: 'both' | 'online_only' | 'pay_at_store_only'; // سياسة دفع طلبات المنيو
  bookings_payment_policy?: 'both' | 'online_only' | 'pay_at_store_only'; // سياسة دفع حجوزات المواعيد

  // 💳 تكوين بوابات الدفع والدفع باللمس الموحد
  payment_config?: StorePaymentConfig;

  // 🎯 إعدادات بطاقة المحفظة الرقمية ونمط الولاء (Stamps / Points / Cashback)
  wallet_pass_config?: StoreWalletPassConfig;

  // 🍽️ الطاولات والبيانات الضريبية والتجارية الموسعة
  dining_tables?: DiningTable[];
  cr_number?: string;
  tax_number?: string;
  vat_enabled?: boolean;
  vat_number?: string;
  theme_mode?: string;
  background_color?: string;
  card_color?: string;
  theme_preset?: string;
  [key: string]: any;
}

// ==========================================
// 📦 المخزون والوصفات وحساب التكاليف (Inventory & Food Costing)
// ==========================================
export type StockUnit = 'kg' | 'g' | 'liter' | 'ml' | 'piece' | 'box' | 'pack';

export interface InventoryItem {
  id: string;
  store_id: string;
  name: string; // اسم المادة (مثال: لحم بقري مفروم، بن إسبريسو، حليب مراعي)
  category?: string; // تصنيف المادة (لحوم، خضروات، ألبان، تغليف)
  unit: StockUnit; // وحدة القياس
  current_stock: number; // الكمية المتوفرة حالياً
  min_alert_stock: number; // حد التنبيه عند الانخفاض
  cost_per_unit: number; // تكلفة الوحدة بالريال
  supplier_name?: string; // اسم المورد
  sku?: string; // الباركود أو الرمز
  last_restocked_at?: string;
  updated_at?: string;
}

export interface RecipeIngredient {
  inventory_item_id: string;
  inventory_item_name?: string;
  quantity: number; // الكمية المستخدمة في هذا الطبق
  unit?: StockUnit;
  unit_cost?: number; // تكلفة الوحدة
  total_cost?: number; // التكلفة الإجمالية لهذا المكون في الطبق
}

export interface CatalogItemRecipe {
  catalog_item_id: string;
  ingredients: RecipeIngredient[];
  total_cost: number; // إجمالي تكلفة المواد للطبق الواحد
  profit_margin?: number; // هامش الربح %
  food_cost_percentage?: number; // نسبة تكلفة الطعام من سعر البيع
  notes?: string;
  updated_at?: string;
}

export interface ScannedSupplierInvoiceItem {
  raw_text: string;
  matched_inventory_item_id?: string;
  item_name: string;
  quantity: number;
  unit: StockUnit;
  unit_price: number;
  total_price: number;
}

export interface ScannedSupplierInvoice {
  id: string;
  store_id?: string;
  supplier_name?: string;
  invoice_number?: string;
  invoice_date?: string;
  total_amount?: number;
  items: ScannedSupplierInvoiceItem[];
  scanned_image_url?: string;
  status?: string;
  created_at: string;
}

export interface CartItem {
  id: string; // فريد لكل صنف داخل السلة
  catalog_item: CatalogItem;
  quantity: number;
  selected_modifiers: CatalogModifierOption[];
  special_notes?: string;
  unit_price: number;
  total_price: number;
}

export interface WhatsAppOrderPayload {
  order_id: string;
  store_id: string;
  store_name: string;
  customer_name: string;
  customer_phone: string;
  customer_tier?: string;
  activation_code?: string;
  fulfillment_type: FulfillmentType;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  total_amount: number;
  loyalty_points_earned: number;
  status?: 'pending' | 'accepted' | 'preparing' | 'ready' | 'completed' | 'cancelled';
  points_awarded?: boolean;
  inventory_deducted?: boolean;
  payment_method?: 'pay_at_store' | 'online' | 'cash' | 'mada' | 'visa' | 'mastercard' | 'credit_card';
  payment_status?: 'pending' | 'paid' | 'failed' | 'refunded';
  payment_transaction_id?: string;
  paid_at?: string;
  fulfillment_details: {
    table_number?: string;
    party_size?: number;
    arrival_date?: string;
    arrival_time?: string;
    car_model_and_plate?: string;
    delivery_address?: string;
    delivery_gps_link?: string;
    delivery_lat?: number;
    delivery_lng?: number;
    delivery_distance_km?: number;
    delivery_tier_label?: string;
    delivery_address_label?: string;
    delivery_location_photo?: string;
    trip_batch_id?: string;
    trip_stop_index?: number;
    specialist_name?: string;
    general_notes?: string;
    driver_payment_method?: 'cash' | 'card' | 'online_link';
    driver_collected_amount?: number;
    driver_cash_settled?: boolean;
    driver_cash_settled_at?: string;
    driver_cash_settled_by?: string;
    driver_settlement_requested?: boolean;
    driver_settlement_requested_at?: string;
    collected_by_cashier?: string;
    collected_at?: string;
  };
  branch_id?: string;
  branch_name?: string;
  driver_id?: string;
  driver_name?: string;
  driver_phone?: string;
  delivery_status?: 'unassigned' | 'assigned' | 'picked_up' | 'delivered' | 'failed';
  driver_assigned_at?: string;
  driver_picked_up_at?: string;
  delivered_at?: string;
  driver_collected_amount?: number;
  driver_payment_method?: 'cash' | 'card' | 'online_link';
  created_at: string;
}

export interface StoreStaff {
  id: string;
  store_id: string;
  user_id?: string | null;
  name: string;
  phone?: string; // رقم الجوال الخاص بالموظف/المدير
  role: 'admin' | 'cashier';
  pin_code?: string;
  has_revealable_pin?: boolean;
  is_active: boolean;
  can_manual_input_phone: boolean; // صلاحية خاصة بالموظف: هل مسموح له بإدخال الجوال يدوياً أم مسح إجباري فقط؟
  branch_id?: string | null; // الفرع الافتراضي المعين له الموظف
  assigned_branch_ids?: string[]; // قائمة الفروع المصرح للموظف العمل بها
  created_at?: string;
  updated_at?: string;
}

export interface CustomerGameInvite {
  id: string;
  game_type: 'spin_wheel' | 'scratch_card';
  campaign_title?: string;
  reward_label?: string;
  granted_at: string;
  status: 'PENDING' | 'PLAYED';
}

export interface Customer {
  id: string;
  store_id: string;
  phone: string;
  name: string | null;
  special_date?: string | null; // MM-DD
  special_date_type?: string | null; // نوع المناسبة (ميلاد، زواج، الخ)
  special_date_claimed_year?: number | null; // آخر سنة استفاد فيها العميل من هدية المناسبة
  special_date_claimed_at?: string | null;
  special_date_next_eligible_year?: number | null; // سنة الاستحقاق القادمة
  special_date_updated_by_admin_at?: string | null;
  lifetime_xp: number;
  wallet_balance: number;
  last_visit_date: string;
  is_demo?: boolean;
  is_active?: boolean;
  visits_count?: number;
  active_game_invites?: CustomerGameInvite[];
  created_at?: string;
}

export interface POSShift {
  id: string;
  store_id: string;
  branch_id?: string | null;
  branch_name?: string | null;
  staff_id?: string | null;
  staff_name: string;
  staff_phone?: string | null;
  status: 'open' | 'closed';
  opened_at: string;
  closed_at?: string | null;
  opening_cash: number;
  expected_cash: number;
  actual_cash: number;
  cash_difference: number;
  total_sales: number;
  cash_sales: number;
  card_sales: number;
  split_sales: number;
  tax_amount: number;
  discount_amount: number;
  orders_count: number;
  total_refunds?: number;
  cash_refunds?: number;
  card_refunds?: number;
  refunds_count?: number;
  total_cash_in?: number;
  total_cash_out?: number;
  cash_movements_count?: number;
  notes?: string | null;
  telegram_sent?: boolean;
  metadata?: Record<string, any>;
  created_at?: string;
  updated_at?: string;
}

export interface POSRefundItem {
  id: string;
  name: string;
  unit_price: number;
  quantity: number;
  original_quantity: number;
  total_price: number;
}

export interface POSRefund {
  id: string;
  store_id: string;
  branch_id?: string | null;
  branch_name?: string | null;
  order_id?: string | null;
  order_number: string;
  credit_note_number: string;
  refund_type: 'full' | 'partial';
  refund_reason: string;
  refund_method: 'cash' | 'card' | 'wallet';
  items: POSRefundItem[];
  subtotal: number;
  tax_amount: number;
  total_refunded: number;
  loyalty_points_deducted: number;
  customer_id?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  cashier_id?: string | null;
  cashier_name?: string | null;
  shift_id?: string | null;
  zatca_qr?: string | null;
  metadata?: Record<string, any>;
  created_at: string;
}

export interface POSCashMovement {
  id: string;
  store_id: string;
  branch_id?: string | null;
  branch_name?: string | null;
  shift_id?: string | null;
  staff_id: string;
  staff_name: string;
  type: 'cash_in' | 'cash_out';
  amount: number;
  reason: string;
  category?: string | null;
  recipient_name?: string | null;
  invoice_ref?: string | null;
  notes?: string | null;
  created_at: string;
}

export interface POSCartDiscount {
  type: 'percentage' | 'fixed' | 'complimentary' | 'coupon';
  value: number; // percentage (e.g. 10) or fixed amount (e.g. 15)
  amount: number; // calculated total SAR discount
  reason?: string;
  coupon_code?: string;
}

export interface Tier {
  id: string;
  store_id: string;
  tier_name: string;
  required_xp: number;
  badge_color?: string;
  icon?: string;
  created_at?: string;
}

export interface Privilege {
  id: string;
  store_id: string;
  required_tier_id: string;
  title: string;
  description: string | null;
  image_url: string | null;
  cost_points: number; // التكلفة بالنقاط لشراء واستبدال الكوبون
  quantity_limit: number | null; // العدد الأقصى المتاح (null = غير محدود)
  per_customer_limit?: number | null; // الحد الأقصى المسموح به لكل عميل (null = غير محدود)
  redeemed_count: number; // عداد تلقائي لما تم صرفه/شراؤه
  valid_start_time?: string | null; // e.g. "16:00" وقت بداية الصرف
  valid_end_time?: string | null; // e.g. "23:00" وقت نهاية الصرف
  is_active: boolean; // تفعيل يدوي
  is_hidden?: boolean; // إخفاء يدوي أو آلي عند نفاد الكمية
  tier_name?: string;
  created_at?: string;
}

export type CouponStatus = 'ACTIVE' | 'USED' | 'REDEEMED' | 'EXPIRED' | 'FROZEN';

export interface CustomerCoupon {
  id: string;
  coupon_code: string; // كود فريد يستخدم لتوليد الباركود
  code?: string; // alias for coupon_code
  customer_id: string;
  customer_phone?: string;
  customer_name?: string;
  store_id: string;
  privilege_id: string;
  privilege_title: string;
  title?: string; // alias for privilege_title
  privilege_image_url?: string | null;
  cost_points: number;
  cost_in_points?: number; // alias for cost_points
  status: CouponStatus;
  valid_start_time?: string | null;
  valid_end_time?: string | null;
  purchased_at: string;
  created_at?: string; // alias for purchased_at
  used_at?: string | null;
  cashier_name?: string | null;
  redeemed_by_staff_id?: string | null;
  branch_id?: string | null;
  branch_name?: string | null;
}

export interface AuditLog {
  id: string;
  store_id: string;
  staff_id: string | null;
  branch_id?: string | null;
  branch_name?: string | null;
  customer_id: string;
  customer_phone?: string;
  customer_name?: string; // اسم العميل
  action: 'PURCHASE' | 'REDEEM_REWARD' | 'REDEEM_COUPON' | 'PURCHASE_COUPON' | 'ADJUSTMENT' | 'SERVICE_BOOKING' | 'BOOKING';
  purchase_amount: number;
  points_changed: number;
  entry_method?: 'qr_scan' | 'manual'; // نوع الإدخال: مسح باركود بالكاميرا أم إدخال يدوي
  is_demo?: boolean;
  metadata: Record<string, any>;
  created_at: string;
}

export interface DynamicQRToken {
  token_id: string;
  store_id: string;
  customer_id: string;
  phone: string;
  type: 'PASS' | 'REDEEM' | 'COUPON';
  reward_title?: string;
  coupon_id?: string;
  coupon_code?: string;
  expires_at: number;
  created_at: number;
  is_used: boolean;
}

export interface StoreOnboardingPayload {
  name: string;
  slug: string;
  logo_url?: string;
  primary_color: string;
  secondary_color: string;
  points_per_riyal: number;
  manager_name: string;
  manager_contact: string;
  manager_pin: string;
  custom_domain?: string;
  trial_days?: number;
  partner_id?: string | null;
  referral_code?: string | null;
}

// ===================================================
// 💇‍♂️ Specialist, Appointments & Global Library Types
// ===================================================

export interface StoreSpecialist {
  id: string;
  store_id: string;
  branch_id?: string | null;
  branch_name?: string | null;
  name: string; // مثال: "أحمد - خبير تصفيف", "محمد - أخصائي عناية"
  specialty?: string; // مثال: "حلاقة وتحديد VIP", "تنظيف بشرة ومساج"
  service_categories?: string[]; // الأقسام والتخصصات المؤهل لها (مثل: ['حلاقة', 'تنظيف بشرة'] أو ['ALL'])
  service_ids?: string[]; // الخدمات المحددة
  avatar_url?: string | null;
  phone?: string | null;
  is_active: boolean;
  working_days?: string[]; // أيام الدوام ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  working_hours?: {
    start: string; // '10:00'
    end: string;   // '22:00'
  };
  created_at?: string;
}

export interface GlobalCategory {
  id: string;
  store_id: string;
  name: string; // اسم القسم (مثل: برجر، مشروبات، خدمات حلاقة، باقات VIP)
  type: 'product' | 'service'; // نوع القسم
  sort_order?: number;
  created_at?: string;
}

export interface GlobalModifierGroup {
  id: string;
  store_id: string;
  name: string; // اسم المجموعة (مثل: "الصوصات", "إضافات الجبن", "باقات إضافية للخدمة")
  tag: string; // وسم سريع (مثل: sauces, cheese, extra, styling)
  required: boolean;
  allow_multiple: boolean;
  options: CatalogModifierOption[];
  created_at?: string;
}

export interface ServiceBooking {
  id: string;
  booking_number: string;
  store_id: string;
  store_name?: string;
  branch_id?: string | null;
  branch_name?: string | null;
  customer_id?: string;
  customer_name: string;
  customer_phone: string;
  service_id: string;
  service_name: string;
  service_category?: string;
  service_price: number;
  total_price?: number;
  selected_modifiers?: CatalogModifierOption[]; // الإضافات والترقيات المختارة
  service_duration_minutes: number;
  duration_minutes?: number;
  specialist_id?: string | null;
  specialist_name?: string | null;
  booking_date: string; // YYYY-MM-DD
  booking_time: string; // HH:mm (مثال: '16:00')
  status: 'pending' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled' | 'no_show';
  customer_notes?: string;
  notes?: string;
  booking_source?: 'customer_app' | 'phone_call' | 'walk_in' | 'cashier';
  payment_method?: 'pay_at_store' | 'online' | 'cash' | 'mada' | 'visa' | 'mastercard' | 'credit_card';
  payment_status?: 'pending' | 'paid' | 'failed' | 'refunded';
  payment_transaction_id?: string;
  paid_at?: string;
  loyalty_points_earned?: number;
  points_to_earn?: number;
  created_at: string;
}

// ==============================================================================
// 🛡️ STAGE 5 — Merchant Leads & Affiliate Attribution Management Types
// ==============================================================================

export type LeadStatus =
  | 'NEW'
  | 'CONTACTED'
  | 'PENDING'
  | 'APPROVED'
  | 'CONVERTING'
  | 'CONVERTED'
  | 'REJECTED'
  | 'CANCELLED';

export interface MerchantLead {
  id: string;
  store_name: string;
  manager_name: string;
  phone: string;
  city?: string | null;
  business_type?: string | null;
  requested_mode?: EffectiveLandingMode | string | null;
  attribution_source: 'DIRECT' | 'REFERRAL';
  referral_code?: string | null;
  affiliate_id?: string | null;
  partner_id?: string | null;
  status: LeadStatus;
  lifecycle_stage?: UnifiedLifecycleStage | 'فترة تجريبية';
  is_demo?: boolean;
  conversion_started_at?: string | null;
  conversion_error?: string | null;
  converted_store_id?: string | null;
  store?: any;
  subscription_status?: string | null;
  setup_fee_paid?: boolean | null;
  store_status?: string | null;
  has_paid_invoice?: boolean | null;
  has_commission?: boolean | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

// ==============================================================================
// 🛡️ STAGE 6 — Sales Partner Program & Dashboard Types
// ==============================================================================

export interface PartnerAccount {
  id: string;
  auth_user_id?: string | null;
  affiliate_id: string;
  display_name: string;
  slug: string;
  region?: string | null;
  active: boolean;
  referral_code: string;
  aliases?: string[];
  commission_rate?: number; // General / default rate (e.g. 0.20 = 20%)
  acquisition_commission_rate?: number; // عمولة أول اشتراك/تأسيس (مثال: 20%)
  recurring_commission_rate?: number; // عمولة التجديدات المتكررة (مثال: 10%)
  target_value?: number;
  pin_code?: string;
  created_at?: string;
  updated_at?: string;
  affiliates?: {
    id?: string;
    name?: string;
    phone?: string;
    referral_code?: string;
    status?: string;
    commission_rate?: number;
    acquisition_commission_rate?: number;
    recurring_commission_rate?: number;
    notes?: string;
  };
}

export interface PartnerCommission {
  id: string;
  merchant_name?: string;
  store_id?: string;
  merchant_lead_id?: string;
  partner_account_id?: string;
  commission_type: 'STORE_ACQUISITION' | 'STORE_CONVERSION' | 'SUBSCRIPTION_RENEWAL' | 'SUBSCRIPTION_UPGRADE' | string;
  basis_amount: number;
  commission_rate: number;
  commission_amount: number;
  status: 'PENDING' | 'EARNED' | 'AVAILABLE' | 'PAID' | 'REVERSED' | 'VOID';
  qualifying_event: string;
  invoice_id?: string;
  invoice_number?: string;
  ledger_id?: string;
  created_at: string;
}

export interface ProratedUpgradeCalculation {
  currentPlan: BillingPlan | null;
  newPlan: BillingPlan;
  remainingDays: number;
  dailyRateCurrent: number;
  unusedCredit: number; // الرصيد المتبقي المسترد من الباقة الحالية
  newPlanAmount: number; // سعر الباقة الجديدة
  netUpgradeAmount: number; // المبلغ الصافي المستحق للسداد
  hasProrationDiscount: boolean;
}

export interface PartnerBonusMilestone {
  id: string;
  milestone: number;
  bonus_amount: number;
  status: 'LOCKED' | 'IN_PROGRESS' | 'ACHIEVED' | 'AWARDED';
  is_paid?: boolean;
  current_progress: number;
  required_merchants: number;
  awarded_at?: string | null;
  paid_at?: string | null;
}

export interface SalesKitMessage {
  id: string;
  title: string;
  tag: string;
  headline: string;
  body: string;
}

// ===================================================
// 💳 Stage 7: Billing & Subscriptions Foundation Types
// ===================================================

export type BillingPlanCode = 'BASIC' | 'ADVANCED' | 'PRO';

export interface BillingPlan {
  id?: string;
  code?: string;
  name: string;
  description?: string;
  amount: number;
  currency: string;
  duration_months?: number; // عدد الأشهر: 1 = شهر، 3 = 3 أشهر، 6 = 6 أشهر، 12 = سنة، إلخ
  billing_interval?: 'MONTHLY' | 'YEARLY' | 'CUSTOM';
  trial_days?: number;
  features?: string[];
  active?: boolean;
  created_at?: string;
  monthly_amount?: number;
  yearly_amount?: number;
  extra_branch_price?: number;
  extra_branch_yearly_price?: number;
  tier_level?: number;
  badge_text?: string | null;
  cumulative_note?: string | null;
  features_list?: string[];
}

export function getPlanDurationLabel(plan?: Partial<BillingPlan> | null): string {
  if (!plan) return 'شهر واحد';
  const months = plan.duration_months ?? (plan.billing_interval === 'YEARLY' ? 12 : 1);
  if (months === 1) return 'شهر واحد';
  if (months === 2) return 'شهرين';
  if (months === 3) return '3 أشهر (ربع سنوي)';
  if (months === 6) return '6 أشهر (نصف سنوي)';
  if (months === 12) return 'سنة كاملة (12 شهر)';
  return `${months} أشهر`;
}

export function getPlanPriceSuffix(plan?: Partial<BillingPlan> | null): string {
  if (!plan) return 'شهر';
  const months = plan.duration_months ?? (plan.billing_interval === 'YEARLY' ? 12 : 1);
  if (months === 1) return 'شهر';
  if (months === 2) return 'شهرين';
  if (months === 3) return '3 أشهر';
  if (months === 6) return '6 أشهر';
  if (months === 12) return 'سنة';
  return `${months} أشهر`;
}

export type MerchantSubscriptionStatus =
  | 'TRIALING'
  | 'PENDING_PAYMENT'
  | 'ACTIVE'
  | 'PAST_DUE'
  | 'CANCELED'
  | 'EXPIRED';

export interface MerchantSubscription {
  id: string;
  store_id: string;
  plan_id: string;
  status: MerchantSubscriptionStatus;
  trial_started_at?: string | null;
  trial_ends_at?: string | null;
  current_period_start?: string | null;
  current_period_end?: string | null;
  canceled_at?: string | null;
  ended_at?: string | null;
  provider: string;
  provider_customer_id?: string | null;
  provider_subscription_id?: string | null;
  created_at?: string;
  updated_at?: string;
  plan?: BillingPlan | null;
}

export interface BillingTransaction {
  id: string;
  store_id: string;
  subscription_id?: string | null;
  plan_id: string;
  type: 'INITIAL_PAYMENT' | 'RENEWAL' | 'REFUND' | 'ADJUSTMENT';
  status: 'PENDING' | 'AUTHORIZED' | 'PAID' | 'FAILED' | 'REFUNDED' | 'PARTIALLY_REFUNDED' | 'CANCELED';
  amount: number;
  currency: string;
  provider: string;
  provider_transaction_id?: string | null;
  provider_checkout_id?: string | null;
  idempotency_key: string;
  paid_at?: string | null;
  refunded_at?: string | null;
  created_at: string;
  metadata?: any;
}

export interface BillingWebhookEvent {
  id: string;
  provider: string;
  event_id: string;
  event_type: string;
  signature_verified: boolean;
  payload_hash?: string | null;
  processed: boolean;
  processed_at?: string | null;
  created_at: string;
  metadata?: any;
}

// ==============================================================================
// 🏛️ STAGE 14 — Master Financial Ledger & ZATCA Compliance Types
// ==============================================================================

export type FinancialTransactionType =
  | 'PAYMENT'
  | 'REFUND'
  | 'ADJUSTMENT'
  | 'PAYOUT'
  | 'COMMISSION_ACCRUED'
  | 'COMMISSION_REVERSED'
  | 'CREDIT_NOTE';

export type FinancialEntryStatus = 'PENDING' | 'SETTLED' | 'REVERSED' | 'FAILED';

export type PartnerCommissionStatus = 'PENDING' | 'EARNED' | 'AVAILABLE' | 'PAID' | 'REVERSED' | 'VOID';

export interface FinancialLedgerEntry {
  id: string;
  ledger_id?: string;
  transaction_id: string;
  invoice_id?: string | null;
  store_id?: string | null;
  store_name?: string | null;
  affiliate_id?: string | null;
  affiliate_name?: string | null;
  payment_id?: string | null;
  transaction_type: FinancialTransactionType;
  gross_amount: number; // Total gross amount (SAR)
  vat_amount: number; // 15% VAT for ZATCA (SAR)
  gateway_fee: number; // Estimated / captured gateway processing fee (SAR)
  affiliate_commission: number; // Partner commission liability (SAR)
  net_platform_amount: number; // Net platform share (SAR)
  status: FinancialEntryStatus;
  created_at: string;
  effective_at: string;
  reversal_of?: string | null; // ID of ledger entry being reversed
  refund_of?: string | null; // ID of invoice/payment being refunded
  created_by: string; // 'SYSTEM' | 'GATEWAY_WEBHOOK' | 'SUPER_ADMIN' | string
  metadata?: {
    notes?: string;
    payment_method?: string;
    gateway?: string;
    plan_name?: string;
    plan_id?: string;
    tax_rate?: number;
    base_amount?: number;
    reason?: string;
    reference_number?: string;
    admin_name?: string;
    original_invoice_number?: string;
    credit_note_number?: string;
    iban?: string;
    bank_name?: string;
    payout_id?: string;
    [key: string]: any;
  };
}

export interface CreditNote {
  id: string;
  credit_note_number: string; // CN-YYYYMMDD-XXXXX
  original_invoice_id: string;
  original_invoice_number: string;
  store_id: string;
  store_name?: string;
  gross_refund_amount: number;
  vat_refund_amount: number;
  net_refund_amount: number;
  clawback_commission: number;
  affiliate_id?: string | null;
  reason: string;
  status: 'ISSUED' | 'APPLIED' | 'CANCELLED';
  issued_by: string;
  issued_at: string;
  ledger_entry_id?: string;
  notes?: string;
}

export interface AffiliatePayoutRecord {
  id: string;
  payout_number: string; // PAY-YYYYMMDD-XXXXX
  affiliate_id: string;
  partner_name: string;
  phone?: string;
  iban: string;
  bank_name: string;
  transfer_reference: string;
  amount: number;
  commissions_count: number;
  commission_ids: string[];
  status: 'PROCESSING' | 'COMPLETED' | 'FAILED';
  disbursed_by: string;
  disbursed_at: string;
  ledger_entry_id?: string;
  notes?: string;
}

export interface ManualAdjustmentPayload {
  store_id?: string | null;
  affiliate_id?: string | null;
  adjustment_type: 'CREDIT' | 'DEBIT';
  amount: number;
  reason_category: 'BANK_SETTLEMENT' | 'CUSTOMER_COMPENSATION' | 'ACCOUNTING_CORRECTION' | 'DISPUTE_RESOLUTION' | 'OTHER';
  reference_number: string;
  admin_user: string;
  admin_notes: string;
}

export interface FinancialBreakdown {
  grossAmount: number;
  netBeforeVat: number;
  vatAmount: number; // 15%
  gatewayFee: number;
  affiliateCommission: number;
  netPlatformAmount: number;
  vatRate: number; // 0.15
  gatewayRate: number;
  commissionRate: number;
}

export interface MasterFinancialMetrics {
  totalGrossVolume: number; // إجمالي المدفوعات
  totalVatPayable: number; // ضريبة القيمة المضافة 15% ZATCA
  totalGatewayFees: number; // رسوم بوابات الدفع
  totalAffiliatePayable: number; // عمولات المسوقين المستحقة (Available)
  totalAffiliatePaid: number; // عمولات المسوقين المصروفة (Paid)
  totalAffiliatePending: number; // عمولات المسوقين المعلقة (Pending)
  totalAffiliateReversed: number; // عمولات المسوقين المستردة (Reversed)
  totalNetPlatformRevenue: number; // صافي إيرادات المنصة
  totalRefundsVolume: number; // إجمالي المبالغ المستردة
  totalCreditNotesCount: number; // عدد الإشعارات الدائنة
  totalTransactionsCount: number; // إجمالي عدد العمليات
}

export interface FinancialPlatformConfig {
  vat_enabled: boolean; // false = 0% Freelance Document status (وثيقة عمل حر بدون رقم ضريبي), true = 15% ZATCA
  vat_rate: number; // e.g. 0.0 or 0.15
  default_commission_rate: number; // e.g. 0.20
  business_legal_status: 'FREELANCE_DOCUMENT' | 'ESTABLISHMENT_TAXABLE' | 'COMPANY_ZATCA';
  tax_number?: string;
}

// ==========================================
// 📱 بطاقات المحفظة الرقمية وإشعارات القرب الجغرافي
// (Apple Wallet & Google Wallet Passes & Proximity Radar)
// ==========================================
export type PassLoyaltyMode = 'stamps' | 'points' | 'tiers' | 'cashback';

export interface SpinWheelPrize {
  id: string;
  label: string;
  reward_type: 'discount_percent' | 'free_item' | 'points' | 'stamps' | 'no_luck';
  reward_value: number | string;
  probability_weight: number;
  color?: string;
  privilege_id?: string; // Optional link to store catalog coupon
}

export interface StoreWalletPassConfig {
  enabled: boolean;
  loyalty_mode?: PassLoyaltyMode; // Default: 'points' or 'stamps'

  // Stamps Configuration (Buy X Get 1 Free)
  stamps_target?: number; // e.g. 6 (6th is free)
  stamps_reward_title?: string; // e.g. 'قهوة مجانية من اختيارك ☕'
  stamps_reward_privilege_id?: string; // ربط الهدية بكوبون معتمد من الكتالوج
  stamps_completion_mode?: 'coupon' | 'spin_wheel' | 'scratch_card'; // طريقة تسليم الهدية
  stamps_icon?: string; // '☕', '✂️', '🚗', '🍔', '⭐', '🎁'
  max_stamps_per_24h?: number; // 0 = غير محدود, 1 | 2 | 3 أختام كحد أقصى لكل عميل كل 24 ساعة
  block_staff_self_stamping?: boolean; // منع الكاشير من منح أختام/نقاط لرقم جواله المسجل (افتراضي: true)

  // Gamification Add-ons
  enable_spin_wheel?: boolean; // عجلة الحظ
  spin_wheel_prizes?: SpinWheelPrize[];
  spin_wheel_trigger_min_spend?: number; // e.g. 30 SAR
  spin_wheel_trigger_stamps?: number; // تفعيل العجلة عند الوصول لعدد أختام معين (مثلاً 10 أو 20 ختم)
  game_event_name?: string; // اسم المناسبة أو الحدث (مثل 'يوم التأسيس 🇸🇦')

  enable_scratch_card?: boolean; // اكشط واربح
  scratch_card_reward_title?: string; // e.g. 'قسيمة خصم 20% بمناسبة يوم التأسيس 🇸🇦'
  scratch_card_privilege_id?: string; // ربط كرت الكشط بكوبون معتمد من الكتالوج
  scratch_card_trigger_min_spend?: number; // e.g. 25 SAR
  scratch_card_trigger_stamps?: number; // تفعيل الكشط عند الوصول لعدد أختام معين (مثلاً 5 أو 10 أختام)

  enable_streaks?: boolean; // سلسلة الزيارات المتتالية
  streak_target_days?: number; // e.g. 3 days
  streak_reward_title?: string; // e.g. 'مشروب مجاني لإكمال السلسلة 🔥'

  // Styling & Geofence
  background_color: string; // e.g. '#110e05' or '#1e293b'
  foreground_color: string; // e.g. '#ffffff'
  label_color: string; // e.g. '#e3b94a'
  lockscreen_message_template: string; // 'أهلاً بك بالقرب من {store}! لديك {points} نقطة بانتظارك ☕'
  proximity_radius_meters: number; // Default 300 meters
  apple_pass_type_id?: string;
  google_issuer_id?: string;

  // 🤝 Customer-to-Customer Referral Stamps ("عميل من طرفي")
  enable_customer_referrals?: boolean;
  stamps_earn_source?: 'visits' | 'referrals' | 'both';
  referral_referrer_reward_amount?: number;
  referral_friend_gift_enabled?: boolean;
  referral_friend_gift_title?: string;
  referral_share_message?: string;

  // 🛡️ Digital Warranty Passes ("بطاقات الضمان الرقمية")
  enable_warranty_cards?: boolean;
  warranty_item_label?: string;
  warranty_default_terms?: string;
  warranty_presets?: WarrantyPreset[];

  updated_at?: string;
}

export interface WarrantyPreset {
  id: string;
  title: string;
  duration_months: number;
  maintenance_interval_months?: number | null;
}

export interface CustomerReferralRecord {
  id: string;
  store_id: string;
  referrer_customer_id: string;
  referrer_phone: string;
  referrer_name?: string | null;
  referral_code: string;
  referred_customer_id?: string | null;
  referred_phone: string;
  referred_name?: string | null;
  status: 'PENDING' | 'COMPLETED' | 'CANCELLED';
  reward_granted: number;
  friend_coupon_code?: string | null;
  completed_at?: string | null;
  created_at: string;
}

export interface WarrantyMaintenanceEntry {
  date: string;
  notes: string;
  staff_name?: string;
}

export interface CustomerWarrantyRecord {
  id: string;
  store_id: string;
  customer_id?: string | null;
  customer_phone: string;
  customer_name?: string | null;
  warranty_code: string;
  service_title: string;
  item_label: string;
  item_details?: string | null;
  invoice_number?: string | null;
  duration_months: number;
  start_date: string;
  end_date: string;
  maintenance_interval_months?: number | null;
  next_maintenance_date?: string | null;
  maintenance_logs?: WarrantyMaintenanceEntry[];
  terms_text?: string | null;
  status: 'ACTIVE' | 'EXPIRED' | 'VOIDED';
  issued_by_name?: string | null;
  created_at: string;
}

export interface WalletDeviceRegistration {
  id: string;
  customer_id: string;
  store_id: string;
  platform: 'apple' | 'google';
  device_id: string;
  push_token: string;
  pass_serial_number: string;
  registered_at: string;
  last_notified_at?: string;
}

export interface ProximityDistanceResult {
  nearestBranchName: string;
  nearestBranchId?: string;
  distanceMeters: number;
  formattedDistance: string;
  isWithinProximity: boolean; // True if <= radius
  suggestedLockscreenMessage: string;
}

// ==========================================
// 🍽️ إدارة الصالة والطاولات ورموز QR الذكية
// ==========================================
export type DiningTableZone = 'singles' | 'families' | 'outdoor' | 'vip' | 'bar' | 'general';

export interface DiningTable {
  id: string;
  store_id: string;
  branch_id?: string | null;
  branch_name?: string | null;
  table_number: string; // e.g. "1", "12", "VIP-1"
  name: string; // e.g. "طاولة 1", "كابينة عوائل 12"
  zone: DiningTableZone | string;
  capacity: number; // عدد المقاعد: 2، 4، 6، 8
  shape?: 'round' | 'square' | 'rectangle';
  status?: string;
  is_active: boolean;
  notes?: string;
  qr_code_url?: string;
  created_at?: string;
  updated_at?: string;
}

// ==========================================
// 🛵 أسطول وسائقي التوصيل الميداني (Driver Fleet)
// ==========================================
export type DriverVehicleType = 'motorcycle' | 'car' | 'bicycle' | 'van';
export type DriverWorkStatus =
  | 'available'       // 🟢 في الفرع متفرغ وجاهز
  | 'loading'         // 🟡 في الفرع يستلم طلبات ويجهز للإنطلاق (ضم الرحلات)
  | 'delivering'      // 🚗 في الطريق لتوصيل الطلبات
  | 'returning'       // 🛵💨 أنهى التوصيل وفي طريق العودة للمطعم
  | 'break'           // ☕ في استراحة
  | 'off_duty';       // 🔴 خارج أوقات العمل / غير متصل

export type DeliveryOrderStatus = 'unassigned' | 'assigned' | 'picked_up' | 'delivered' | 'failed';

export interface StoreDriver {
  id: string;
  store_id: string;
  branch_id: string; // الفرع التابع له السائق إلزامياً
  branch_name?: string;
  name: string;
  phone: string;
  vehicle_type: DriverVehicleType;
  plate_number?: string;
  pin_code?: string; // رمز دخول سريع 4 أرقام
  has_revealable_pin?: boolean;
  is_active: boolean;
  status: DriverWorkStatus; // حالة السائق الحالية
  auto_break_after_delivery?: boolean; // أخذ استراحة تلقائية بعد إنهاء المشوار الحالي
  current_trip_orders_count?: number; // عدد الطلبات في الرحلة الحالية
  current_trip_order_ids?: string[]; // قائمة معرفات الطلبات في المشوار
  estimated_return_minutes?: number; // الدقائق التقديرية للعودة للمطعم
  last_status_change_at?: string;
  commission_per_order?: number; // عمولة توصيل إضافية للسائق إن وجدت
  notes?: string;
  created_at: string;
  updated_at: string;
}

export interface DriverShiftSettlement {
  driver_id: string;
  driver_name: string;
  branch_id: string;
  store_id: string;
  date: string;
  delivered_orders_count: number;
  total_cash_collected: number;
  total_card_collected: number;
  total_online_collected: number;
  total_delivery_fees: number;
  settled: boolean;
  settled_at?: string;
  settled_by_cashier?: string;
  settlement_requested?: boolean;
  settlement_requested_at?: string;
  last_settled_cash?: number;
  last_settled_card?: number;
  last_settled_orders_count?: number;
  notes?: string;
}

// ==========================================
// 🛡️ Platform Sub-Admin & Permissions Types
// ==========================================

export interface AdminPermissions {
  can_manage_stores: boolean;      // إضافة وتعديل بيانات المتاجر
  can_delete_stores: boolean;      // حذف المتاجر نهائياً
  can_manage_billing: boolean;     // إدارة الاشتراكات والفواتير والتجاوزات
  can_view_financials: boolean;    // عرض الإحصائيات والأرباح وسجل التسويات
  can_manage_partners: boolean;    // إدارة الشركاء والمسوقين والعمولات
  can_send_notifications: boolean; // إرسال الإشعارات الجماعية
  can_manage_admins: boolean;      // إضافة وتعديل صلاحيات مدراء المنصة
  can_reset_platform: boolean;     // تصفير المنصة بالكامل (حصري للمالك)
}

export type AdminRole = 'super_admin' | 'tenant_admin' | 'platform_manager' | 'support_agent' | 'finance_officer';

export interface SuperAdminUser {
  id: string;
  user_id: string;
  email: string;
  full_name: string;
  phone?: string;
  role: AdminRole;
  permissions: AdminPermissions;
  is_active: boolean;
  created_at?: string;
  last_login_at?: string;
}

export const DEFAULT_SUPER_ADMIN_PERMISSIONS: AdminPermissions = {
  can_manage_stores: true,
  can_delete_stores: true,
  can_manage_billing: true,
  can_view_financials: true,
  can_manage_partners: true,
  can_send_notifications: true,
  can_manage_admins: true,
  can_reset_platform: true,
};

export const ROLE_PRESET_PERMISSIONS: Record<AdminRole, AdminPermissions> = {
  super_admin: {
    can_manage_stores: true,
    can_delete_stores: true,
    can_manage_billing: true,
    can_view_financials: true,
    can_manage_partners: true,
    can_send_notifications: true,
    can_manage_admins: true,
    can_reset_platform: true,
  },
  tenant_admin: {
    can_manage_stores: true,
    can_delete_stores: true,
    can_manage_billing: true,
    can_view_financials: true,
    can_manage_partners: true,
    can_send_notifications: true,
    can_manage_admins: true,
    can_reset_platform: false,
  },
  platform_manager: {
    can_manage_stores: true,
    can_delete_stores: false,
    can_manage_billing: true,
    can_view_financials: true,
    can_manage_partners: true,
    can_send_notifications: true,
    can_manage_admins: false,
    can_reset_platform: false,
  },
  support_agent: {
    can_manage_stores: true,
    can_delete_stores: false,
    can_manage_billing: false,
    can_view_financials: false,
    can_manage_partners: false,
    can_send_notifications: true,
    can_manage_admins: false,
    can_reset_platform: false,
  },
  finance_officer: {
    can_manage_stores: false,
    can_delete_stores: false,
    can_manage_billing: true,
    can_view_financials: true,
    can_manage_partners: true,
    can_send_notifications: false,
    can_manage_admins: false,
    can_reset_platform: false,
  },
};

