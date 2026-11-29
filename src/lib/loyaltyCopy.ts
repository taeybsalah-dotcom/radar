// 🏷️ Shared Dynamic Loyalty Copy, Unit Resolution & WhatsApp Marketing Builder
// Adapts automatically between 'stamps', 'points', 'tiers', and 'cashback' without hardcoded terms.

export interface LoyaltyUnitCopy {
  mode: 'stamps' | 'points' | 'tiers' | 'cashback';
  isStamps: boolean;
  isCashback: boolean;
  isPoints: boolean;
  supportsTiers: boolean;
  supportsXp: boolean;
  unitSingular: string;
  unitPlural: string;
  balanceLabel: string;
  adjustTitle: string;
  adjustInputLabel: string;
  adjustPlaceholder: string;
  adjustSubmitLabel: string;
  defaultAdjustReason: string;
  earnedMetricLabel: string;
  totalMetricLabel: string;
  purchaseFilterLabel: string;
  purchaseLogBadge: string;
  purchaseCouponBadge: string;
  crmDescription: string;
  logsDescription: string;
  burnButtonLabel: string;
  formatDelta: (delta: number) => string;
  formatCost: (cost: number) => string;
}

export function resolveLoyaltyUnit(mode?: string | null): LoyaltyUnitCopy {
  const cleanMode = (mode || 'points').trim().toLowerCase();
  if (cleanMode === 'stamps') {
    return {
      mode: 'stamps',
      isStamps: true,
      isCashback: false,
      isPoints: false,
      supportsTiers: false,
      supportsXp: false,
      unitSingular: 'ختم',
      unitPlural: 'أختام',
      balanceLabel: 'رصيد الأختام',
      adjustTitle: 'تعديل رصيد الأختام',
      adjustInputLabel: 'عدد الأختام (رقم موجب للإضافة مثل 1 أو سالب للخصم مثل -1):',
      adjustPlaceholder: 'مثال: 1 أو -1',
      adjustSubmitLabel: 'تأكيد وقيد الأختام',
      defaultAdjustReason: 'ختم ولاء إضافي',
      earnedMetricLabel: 'الأختام الممنوحة',
      totalMetricLabel: 'إجمالي الأختام المكتسبة',
      purchaseFilterLabel: '💮 زيارة وختم',
      purchaseLogBadge: '💮 زيارة واكتساب ختم',
      purchaseCouponBadge: '🎁 استبدال مكافأة أختام',
      crmDescription: 'استعراض بيانات الزبائن، بطاقات الأختام، التقدم نحو المكافأة، وتعديل رصيد الأختام المباشر',
      logsDescription: 'التتبع الحي لعمليات الكاشير، منح الأختام، صرف المكافآت والكوبونات، وطرق الإدخال',
      burnButtonLabel: 'استبدال بالأختام 🔥',
      formatDelta: (delta: number) => {
        const val = Number(delta || 0);
        const absVal = Math.abs(val);
        const sign = val > 0 ? '+' : '';
        const unit = absVal === 1 ? 'ختم' : absVal >= 2 && absVal <= 10 ? 'أختام' : 'ختم';
        return `${sign}${val.toLocaleString()} ${unit}`;
      },
      formatCost: (cost: number) => {
        const val = Math.max(0, Number(cost || 0));
        const unit = val === 1 ? 'ختم' : val >= 2 && val <= 10 ? 'أختام' : 'ختم';
        return `${val.toLocaleString()} ${unit}`;
      },
    };
  }
  if (cleanMode === 'cashback') {
    return {
      mode: 'cashback',
      isStamps: false,
      isCashback: true,
      isPoints: false,
      supportsTiers: false,
      supportsXp: false,
      unitSingular: 'ر.س',
      unitPlural: 'ر.س',
      balanceLabel: 'الرصيد المتاح',
      adjustTitle: 'تعديل رصيد المحفظة',
      adjustInputLabel: 'المبلغ بالريال (رقم موجب للإضافة مثل 50 أو سالب للخصم مثل -20):',
      adjustPlaceholder: 'مثال: 50 أو -20',
      adjustSubmitLabel: 'تأكيد وقيد الرصيد',
      defaultAdjustReason: 'شحن رصيد ولاء',
      earnedMetricLabel: 'الرصيد المضاف',
      totalMetricLabel: 'إجمالي الرصيد المكتسب',
      purchaseFilterLabel: '💳 شراء ورصيد',
      purchaseLogBadge: '💳 شراء ورصيد كاش باك',
      purchaseCouponBadge: '🎁 شراء كوبون بالرصيد',
      crmDescription: 'استعراض بيانات الزبائن، أرصدة الكاش باك، وتعديل الرصيد المباشر',
      logsDescription: 'التتبع الحي لعمليات الكاشير، حركات الرصيد والكاش باك، صرف الكوبونات، وطرق الإدخال',
      burnButtonLabel: 'صرف من الرصيد 🔥',
      formatDelta: (delta: number) => {
        const val = Number(delta || 0);
        const sign = val > 0 ? '+' : '';
        return `${sign}${val.toLocaleString()} ر.س`;
      },
      formatCost: (cost: number) => `${Math.max(0, Number(cost || 0)).toLocaleString()} ر.س`,
    };
  }
  const normalizedMode = cleanMode === 'tiers' ? 'tiers' : 'points';
  return {
    mode: normalizedMode,
    isStamps: false,
    isCashback: false,
    isPoints: true,
    supportsTiers: true,
    supportsXp: true,
    unitSingular: 'نقطة',
    unitPlural: 'نقاط',
    balanceLabel: 'رصيد النقاط',
    adjustTitle: 'تعديل رصيد النقاط',
    adjustInputLabel: 'عدد النقاط (رقم موجب للإضافة مثل 100 أو سالب للخصم مثل -50):',
    adjustPlaceholder: 'مثال: 100 أو -50',
    adjustSubmitLabel: 'تأكيد وقيد النقاط',
    defaultAdjustReason: 'مكافأة ولاء خاصة',
    earnedMetricLabel: 'النقاط الممنوحة',
    totalMetricLabel: 'النقاط الدائمة (XP)',
    purchaseFilterLabel: '🛒 شراء ونقاط',
    purchaseLogBadge: '🛒 شراء واكتساب نقاط',
    purchaseCouponBadge: '🎁 شراء كوبون بالنقاط',
    crmDescription: 'استعراض بيانات الزبائن، رصيد النقاط، الرتبة الحالية، وتعديل النقاط المباشر',
    logsDescription: 'التتبع الحي لعمليات الكاشير، مشتريات النقاط، صرف الكوبونات، وطرق الإدخال',
    burnButtonLabel: 'حرق بالنقاط 🔥',
    formatDelta: (delta: number) => {
      const val = Number(delta || 0);
      const sign = val > 0 ? '+' : '';
      return `${sign}${val.toLocaleString()} نقطة`;
    },
    formatCost: (cost: number) => `${Math.max(0, Number(cost || 0)).toLocaleString()} نقطة`,
  };
}

export function computeStampProgress(balance: number, stampsTarget?: number | null) {
  const safeBalance = Math.max(0, Number(balance || 0));
  const target = Math.max(2, Number(stampsTarget || 6));
  const currentStamps =
    safeBalance > 0 && safeBalance % target === 0 ? target : safeBalance % target;
  const remaining = Math.max(0, target - currentStamps);
  const isComplete = safeBalance > 0 && currentStamps >= target;
  return {
    target,
    currentStamps,
    remaining,
    isComplete,
    totalEarned: safeBalance,
  };
}

export function formatCustomerBalanceText(
  balance: number,
  mode?: string | null,
  stampsTarget?: number | null
): string {
  const unit = resolveLoyaltyUnit(mode);
  const val = Number(balance || 0);
  if (unit.isStamps) {
    const progress = computeStampProgress(val, stampsTarget);
    return `${progress.currentStamps} من ${progress.target} أختام`;
  }
  if (unit.isCashback) {
    return `${val.toFixed(2)} ر.س`;
  }
  return `${val.toLocaleString()} نقطة`;
}

export function toInternationalSaudiPhone(phone?: string | null): string {
  if (!phone) return '';
  const arabic = '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹';
  const ascii = phone.replace(/[٠-٩۰۱۲۳۴۵۶۷۸۹]/g, (d) => String(arabic.indexOf(d) % 10));
  const digits = ascii.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.substring(2);
  if (digits.startsWith('0')) return `966${digits.substring(1)}`;
  if (digits.length === 9 && digits.startsWith('5')) return `966${digits}`;
  return digits;
}

/**
 * Uses api.whatsapp.com/send directly so Windows/Desktop protocol redirects never corrupt UTF-8 Arabic/emojis.
 */
export function buildSafeWhatsAppUrl(phone: string, message: string): string {
  const intlPhone = toInternationalSaudiPhone(phone);
  const encoded = encodeURIComponent(message);
  return intlPhone
    ? `https://api.whatsapp.com/send?phone=${intlPhone}&text=${encoded}`
    : `https://api.whatsapp.com/send?text=${encoded}`;
}

export interface BuildCustomerWhatsAppParams {
  storeName: string;
  storeSlug?: string | null;
  origin?: string | null;
  customerName?: string | null;
  balance?: number | null;
  loyaltyMode?: string | null;
  stampsTarget?: number | null;
  stampsRewardTitle?: string | null;
  tierName?: string | null;
  specialDate?: string | null;
  specialDateType?: string | null;
  isRescue?: boolean;
}

export function buildCustomerDirectWhatsAppMessage(params: BuildCustomerWhatsAppParams): string {
  const storeName = (params.storeName || 'المتجر').trim();
  const custName = (params.customerName || 'عميلنا العزيز').trim();
  const origin = (
    params.origin ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://myradar.sarl')
  ).replace(/\/$/, '');
  const webAppUrl = params.storeSlug
    ? `${origin}/${encodeURIComponent(params.storeSlug.trim())}`
    : origin;

  const balance = Number(params.balance || 0);
  const unit = resolveLoyaltyUnit(params.loyaltyMode);
  const rewardTitle = (params.stampsRewardTitle || 'هديتك المجانية').trim();

  const lines: string[] = [];

  if (params.isRescue) {
    lines.push(`*أهلاً بك يا ${custName}، اشتقنا لك في ${storeName}!*`);
    lines.push(`نفتقد زيارتك لنا، وجهّزنا لك امتيازاتك لتكمل مشوارك معنا بكل سهولة.`);
  } else {
    lines.push(`*أهلاً بك يا ${custName}!*`);
    lines.push(`يسعدنا تواصلك مع *${storeName}*، محفظتك الرقمية جاهزة دائماً لخدمتك.`);
  }

  lines.push('');

  if (unit.isStamps) {
    const progress = computeStampProgress(balance, params.stampsTarget);
    lines.push(`*بطاقة الأختام الخاصة بك:* ${progress.currentStamps} من ${progress.target} أختام`);
    if (progress.isComplete) {
      lines.push(`*مبروك!* اكتملت أختامك وهديتك (*${rewardTitle}*) جاهزة للاستلام عند زيارتك الآن!`);
    } else {
      const remWord =
        progress.remaining === 1
          ? 'ختم واحد فقط'
          : progress.remaining === 2
          ? 'ختمان فقط'
          : `${progress.remaining} أختام`;
      lines.push(`متبقي لك *${remWord}* للحصول على هديتك: *${rewardTitle}*!`);
    }
  } else if (unit.isCashback) {
    lines.push(`*رصيد محفظتك الحالي:* ${balance.toFixed(2)} ر.س`);
  } else {
    const tierSuffix = params.tierName ? ` (فئتك الحالية: *${params.tierName}*)` : '';
    lines.push(`*رصيدك الحالي:* ${balance.toLocaleString()} نقطة ولاء${tierSuffix}`);
  }

  if (params.specialDate) {
    lines.push(
      `مناسبتك المسجلة (${params.specialDateType || 'يومك المفضل'}: ${params.specialDate}) — هديتك تنتظرك معنا!`
    );
  }

  lines.push('');
  lines.push(`*افتح بطاقتك وتطبيق الويب مباشرة من هنا:*`);
  lines.push(webAppUrl);
  lines.push('');
  lines.push(`*لإضافة التطبيق على شاشتك الرئيسية والحصول على كل جديد:*`);
  lines.push(
    `*للآيفون (iPhone):* افتح الرابط عبر متصفح *Safari* ← اضغط زر المشاركة بالأسفل ← اختر *"إضافة إلى الصفحة الرئيسية"* (ويمكنك حفظ البطاقة في *Apple Wallet* لتظهر تلقائياً على شاشة القفل).`
  );
  lines.push(
    `*للأندرويد (Android):* افتح الرابط عبر متصفح *Chrome* ← اضغط القائمة (⋮) بالأعلى ← اختر *"تثبيت التطبيق"* أو *"الإضافة إلى الشاشة الرئيسية"* (ويمكنك حفظ البطاقة في *Google Wallet* لتصلك كل التحديثات فوراً).`
  );
  lines.push('');
  lines.push(
    `احفظ التطبيق وفعّل الإشعارات لتصلك العروض الحصرية، التنبيهات الفورية، وهدايا زياراتك أولاً بأول في *${storeName}*!`
  );

  return lines.join('\n');
}
