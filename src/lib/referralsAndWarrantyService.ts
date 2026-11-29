import { CustomerReferralRecord, CustomerWarrantyRecord } from '../types';
import { getSupabaseClient, isUUID, LoyaltyService } from './supabase';
import { buildSafeWhatsAppUrl } from './loyaltyCopy';

export interface CustomerReferralProfileResult {
  customer_id: string;
  referral_code: string;
  stats: {
    total: number;
    completed: number;
    pending: number;
    total_rewards: number;
  };
  referrals: Partial<CustomerReferralRecord>[];
}

export interface StoreReferralsResult {
  stats: {
    total: number;
    completed: number;
    pending: number;
    total_rewards: number;
  };
  referrals: CustomerReferralRecord[];
}

export interface IssueWarrantyPayload {
  customer_phone: string;
  customer_name?: string;
  service_title: string;
  item_label?: string;
  item_details?: string;
  invoice_number?: string;
  duration_months: number;
  start_date?: string;
  maintenance_interval_months?: number | null;
  terms_text?: string;
}

function getStaffTokenForStore(storeId: string): string | null {
  try {
    return (
      LoyaltyService.getStaffToken(storeId, 'admin') ||
      LoyaltyService.getStaffToken(storeId, 'any') ||
      null
    );
  } catch {
    return null;
  }
}

export const ReferralsAndWarrantyService = {
  // 🤝 Customer App: Get or generate customer's referral code & ledger
  async getOrCreateCustomerReferralProfile(
    storeId: string,
    phone: string
  ): Promise<CustomerReferralProfileResult> {
    const supabase = getSupabaseClient();
    const resolvedStoreId = await LoyaltyService.resolveStoreId(storeId);
    if (!supabase || !isUUID(resolvedStoreId)) {
      throw new Error('تعذر الاتصال بقاعدة البيانات لجلب كود الإحالة');
    }
    const { data, error } = await (supabase as any).rpc(
      'get_or_create_customer_referral_profile',
      {
        p_store_id: resolvedStoreId,
        p_phone: phone,
      }
    );
    if (error || !data || data.success === false) {
      throw new Error(data?.message || error?.message || 'تعذر تجهيز كود الدعوة الخاص بك');
    }
    return {
      customer_id: data.customer_id,
      referral_code: data.referral_code,
      stats: data.stats || { total: 0, completed: 0, pending: 0, total_rewards: 0 },
      referrals: Array.isArray(data.referrals) ? data.referrals : [],
    };
  },

  // 🤝 Customer App: Register a referred friend when joining via ?ref=CODE
  async registerCustomerReferral(params: {
    storeId: string;
    referralCode: string;
    referredPhone: string;
    referredName?: string;
  }): Promise<{
    already_registered?: boolean;
    referrer_name?: string;
    friend_coupon_code?: string | null;
    friend_gift_title?: string | null;
  }> {
    const supabase = getSupabaseClient();
    const resolvedStoreId = await LoyaltyService.resolveStoreId(params.storeId);
    if (!supabase || !isUUID(resolvedStoreId)) {
      throw new Error('تعذر الاتصال بقاعدة البيانات لتسجيل الإحالة');
    }
    const { data, error } = await (supabase as any).rpc(
      'register_customer_referral_public',
      {
        p_store_id: resolvedStoreId,
        p_referral_code: params.referralCode,
        p_referred_phone: params.referredPhone,
        p_referred_name: params.referredName || null,
      }
    );
    if (error || !data || data.success === false) {
      throw new Error(data?.message || error?.message || 'تعذر توثيق كود الدعوة');
    }
    return {
      already_registered: Boolean(data.already_registered),
      referrer_name: data.referrer_name,
      friend_coupon_code: data.friend_coupon_code || null,
      friend_gift_title: data.friend_gift_title || null,
    };
  },

  // 🤝 StoreAdmin: Fetch store referrals stats & history
  async getStoreReferrals(storeId: string): Promise<StoreReferralsResult> {
    const supabase = getSupabaseClient();
    const resolvedStoreId = await LoyaltyService.resolveStoreId(storeId);
    if (!supabase || !isUUID(resolvedStoreId)) {
      throw new Error('تعذر الاتصال بقاعدة البيانات لجلب سجل الإحالات');
    }
    const staffToken = getStaffTokenForStore(resolvedStoreId);
    const { data, error } = await (supabase as any).rpc('get_store_referrals_secure', {
      p_store_id: resolvedStoreId,
      p_staff_token: staffToken,
    });
    if (error || !data || data.success === false) {
      throw new Error(data?.message || error?.message || 'تعذر جلب سجل الإحالات');
    }
    return {
      stats: data.stats || { total: 0, completed: 0, pending: 0, total_rewards: 0 },
      referrals: Array.isArray(data.referrals) ? data.referrals : [],
    };
  },

  // 🛡️ Merchant / Cashier: Issue a new Digital Warranty Pass
  async issueWarranty(
    storeId: string,
    payload: IssueWarrantyPayload,
    staffName?: string
  ): Promise<CustomerWarrantyRecord> {
    const supabase = getSupabaseClient();
    const resolvedStoreId = await LoyaltyService.resolveStoreId(storeId);
    if (!supabase || !isUUID(resolvedStoreId)) {
      throw new Error('تعذر الاتصال بقاعدة البيانات لإصدار بطاقة الضمان');
    }
    const staffToken = getStaffTokenForStore(resolvedStoreId);
    const { data, error } = await (supabase as any).rpc('issue_customer_warranty_secure', {
      p_store_id: resolvedStoreId,
      p_payload: payload,
      p_staff_token: staffToken,
      p_staff_name: staffName || 'إدارة المتجر',
    });
    if (error || !data || data.success === false || !data.warranty) {
      throw new Error(data?.message || error?.message || 'تعذر إصدار بطاقة الضمان');
    }
    return data.warranty as CustomerWarrantyRecord;
  },

  // 🛡️ Merchant / Cashier: List store warranties
  async getStoreWarranties(
    storeId: string,
    search?: string
  ): Promise<CustomerWarrantyRecord[]> {
    const supabase = getSupabaseClient();
    const resolvedStoreId = await LoyaltyService.resolveStoreId(storeId);
    if (!supabase || !isUUID(resolvedStoreId)) {
      throw new Error('تعذر الاتصال بقاعدة البيانات لجلب سجل الضمانات');
    }
    const staffToken = getStaffTokenForStore(resolvedStoreId);
    const { data, error } = await (supabase as any).rpc('get_store_warranties_secure', {
      p_store_id: resolvedStoreId,
      p_staff_token: staffToken,
      p_search: search?.trim() || null,
    });
    if (error || !data || data.success === false) {
      throw new Error(data?.message || error?.message || 'تعذر جلب سجل الضمانات');
    }
    return Array.isArray(data.warranties) ? (data.warranties as CustomerWarrantyRecord[]) : [];
  },

  // 🛡️ Customer App / QR Lookup: Fetch warranties by phone or warranty code
  async getCustomerWarrantiesPublic(
    storeId: string,
    phone?: string,
    warrantyCode?: string
  ): Promise<CustomerWarrantyRecord[]> {
    const supabase = getSupabaseClient();
    const resolvedStoreId = await LoyaltyService.resolveStoreId(storeId);
    if (!supabase || !isUUID(resolvedStoreId)) {
      return [];
    }
    const { data, error } = await (supabase as any).rpc('get_customer_warranties_public', {
      p_store_id: resolvedStoreId,
      p_phone: phone?.trim() || null,
      p_warranty_code: warrantyCode?.trim() || null,
    });
    if (error || !data || data.success === false) {
      return [];
    }
    return Array.isArray(data.warranties) ? (data.warranties as CustomerWarrantyRecord[]) : [];
  },

  // 🛡️ Merchant / Cashier: Record periodic warranty maintenance checkup
  async recordMaintenance(
    storeId: string,
    warrantyId: string,
    notes: string,
    staffName?: string
  ): Promise<CustomerWarrantyRecord> {
    const supabase = getSupabaseClient();
    const resolvedStoreId = await LoyaltyService.resolveStoreId(storeId);
    if (!supabase || !isUUID(warrantyId)) {
      throw new Error('تعذر توثيق الصيانة: معرّف الضمان غير صالح');
    }
    const staffToken = resolvedStoreId ? getStaffTokenForStore(resolvedStoreId) : null;
    const { data, error } = await (supabase as any).rpc('record_warranty_maintenance_secure', {
      p_warranty_id: warrantyId,
      p_notes: notes.trim() || 'فحص وصيانة دورية للضمان',
      p_staff_token: staffToken,
      p_staff_name: staffName || 'فني المتجر',
    });
    if (error || !data || data.success === false || !data.warranty) {
      throw new Error(data?.message || error?.message || 'تعذر تسجيل الصيانة الدورية');
    }
    return data.warranty as CustomerWarrantyRecord;
  },

  // 🛡️ Admin Only: Void a warranty
  async voidWarranty(storeId: string, warrantyId: string): Promise<CustomerWarrantyRecord> {
    const supabase = getSupabaseClient();
    const resolvedStoreId = await LoyaltyService.resolveStoreId(storeId);
    if (!supabase || !isUUID(warrantyId)) {
      throw new Error('تعذر إلغاء الضمان: معرّف غير صالح');
    }
    const staffToken = resolvedStoreId ? getStaffTokenForStore(resolvedStoreId) : null;
    const { data, error } = await (supabase as any).rpc('void_warranty_secure', {
      p_warranty_id: warrantyId,
      p_staff_token: staffToken,
    });
    if (error || !data || data.success === false || !data.warranty) {
      throw new Error(data?.message || error?.message || 'تعذر إلغاء بطاقة الضمان');
    }
    return data.warranty as CustomerWarrantyRecord;
  },
};

export function buildWarrantyShareUrl(origin: string, storeSlug: string, warrantyCode: string): string {
  const cleanOrigin = (origin || 'https://myradar.sarl').replace(/\/$/, '');
  return `${cleanOrigin}/${encodeURIComponent(storeSlug)}?warranty=${encodeURIComponent(warrantyCode)}`;
}

export function buildReferralShareUrl(origin: string, storeSlug: string, referralCode: string): string {
  const cleanOrigin = (origin || 'https://myradar.sarl').replace(/\/$/, '');
  return `${cleanOrigin}/${encodeURIComponent(storeSlug)}?ref=${encodeURIComponent(referralCode)}`;
}

export function formatWarrantyDurationLabel(months: number): string {
  const m = Math.max(1, Math.round(Number(months || 12)));
  if (m % 12 === 0) {
    const years = m / 12;
    if (years === 1) return 'سنة واحدة';
    if (years === 2) return 'سنتان';
    if (years <= 10) return `${years} سنوات`;
    return `${years} سنة`;
  }
  if (m === 1) return 'شهر واحد';
  if (m === 2) return 'شهران';
  if (m <= 10) return `${m} أشهر`;
  return `${m} شهراً`;
}

export function formatWarrantyRemaining(endDateStr: string, status?: string): {
  isExpired: boolean;
  label: string;
} {
  if (status === 'VOIDED') {
    return { isExpired: true, label: 'ملغى' };
  }
  const end = new Date(`${endDateStr}T23:59:59`);
  const now = new Date();
  const diffMs = end.getTime() - now.getTime();
  if (!Number.isFinite(diffMs) || diffMs <= 0 || status === 'EXPIRED') {
    return { isExpired: true, label: 'منتهي الصلاحية' };
  }
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  if (days >= 365) {
    const years = Math.floor(days / 365);
    const remMonths = Math.floor((days % 365) / 30);
    const yText = years === 1 ? 'سنة' : years === 2 ? 'سنتان' : `${years} سنوات`;
    return {
      isExpired: false,
      label: remMonths > 0 ? `متبقي ${yText} و ${remMonths} شهر` : `متبقي ${yText}`,
    };
  }
  if (days >= 30) {
    const months = Math.floor(days / 30);
    return { isExpired: false, label: `متبقي ${months} ${months <= 10 ? 'أشهر' : 'شهراً'}` };
  }
  return { isExpired: false, label: `متبقي ${days} ${days <= 10 ? 'أيام' : 'يوماً'}` };
}

export function buildWarrantyWhatsAppLink(params: {
  storeName: string;
  storeSlug: string;
  origin: string;
  warranty: CustomerWarrantyRecord;
}): string {
  const shareUrl = buildWarrantyShareUrl(params.origin, params.storeSlug, params.warranty.warranty_code);
  const custName = (params.warranty.customer_name || 'عميلنا العزيز').trim();
  const lines = [
    `*أهلاً بك يا ${custName} في ${params.storeName}!* 🛡️`,
    ``,
    `تم إصدار *بطاقة الضمان الرقمية* المعتمدة لك:`,
    `• *الخدمة:* ${params.warranty.service_title}`,
    ...(params.warranty.item_details
      ? [`• *${params.warranty.item_label || 'البيان'}:* ${params.warranty.item_details}`]
      : []),
    `• *مدة الضمان:* ${formatWarrantyDurationLabel(params.warranty.duration_months)}`,
    `• *يسري حتى تاريخ:* ${params.warranty.end_date}`,
    `• *رقم شهادة الضمان:* ${params.warranty.warranty_code}`,
    ...(params.warranty.next_maintenance_date
      ? [`• *موعد الصيانة الدورية القادمة:* ${params.warranty.next_maintenance_date}`]
      : []),
    ``,
    `*افتح بطاقة الضمان واحفظها في محفظة جوالك الآن (Apple / Google Wallet):*`,
    shareUrl,
  ];
  return buildSafeWhatsAppUrl(params.warranty.customer_phone, lines.join('\n'));
}

export function buildReferralWhatsAppLink(params: {
  storeName: string;
  storeSlug: string;
  origin: string;
  referrerName?: string | null;
  referralCode: string;
  friendGiftTitle?: string | null;
  customMessage?: string | null;
}): string {
  const shareUrl = buildReferralShareUrl(params.origin, params.storeSlug, params.referralCode);
  const sender = (params.referrerName || 'صديقك').trim();
  const lines = [
    `*ترشيح خاص من ${sender}!* 🎁`,
    params.customMessage?.trim()
      ? params.customMessage.trim()
      : `أنصحك بتجربة *${params.storeName}* — جودة وخدمة مميزة!`,
    ...(params.friendGiftTitle
      ? [`🎉 *هدية ترحيبية خاصة لك عند التسجيل من هذا الرابط:* ${params.friendGiftTitle}`]
      : []),
    ``,
    `*سجّل واحصل على بطاقتك في ثوانٍ من هنا:*`,
    shareUrl,
  ];
  return buildSafeWhatsAppUrl('', lines.join('\n'));
}
