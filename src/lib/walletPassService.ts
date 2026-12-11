import { Store, Customer, Tier, StoreBranch, StoreWalletPassConfig, ProximityDistanceResult, WalletDeviceRegistration, SpinWheelPrize, PassLoyaltyMode } from '../types';
import { getSupabaseClient, LoyaltyService } from './supabase';
import { uploadImageBlob } from './imageCompressor';
import { LoyaltyEvents, CLIENT_INSTANCE_ID } from './events';
import { getActiveTenantConfig } from '../config/tenant';

const WALLET_CONFIG_STORAGE_KEY_PREFIX = 'radar_wallet_pass_config_';
const WALLET_DEVICES_STORAGE_KEY_PREFIX = 'radar_wallet_device_registrations_';

// Default Saudi Branches GPS fallbacks if store has no coordinates set
const DEFAULT_FALLBACK_BRANCHES: { name: string; lat: number; lng: number }[] = [
  { name: 'الفرع الرئيسي (طريق التحلية)', lat: 24.700346, lng: 46.685324 }, // Riyadh Tahlia
  { name: 'فرع مجمع النخيل مول', lat: 24.786591, lng: 46.711582 }, // Nakheel Mall
  { name: 'فرع بوليفارد سيتي', lat: 24.770853, lng: 46.602511 }, // Boulevard Riyadh
];

export function getDefaultSpinWheelPrizes(loyaltyMode?: PassLoyaltyMode): SpinWheelPrize[] {
  if (loyaltyMode === 'stamps') {
    return [
      { id: 'p1', label: 'خصم 15% على زيارتك القادمة 🏷️', reward_type: 'discount_percent', reward_value: 15, probability_weight: 35, color: '#F59E0B' },
      { id: 'p2', label: 'هدية مجانية من المتجر 🎁', reward_type: 'free_item', reward_value: 'هدية مجانية', probability_weight: 20, color: '#10B981' },
      { id: 'p3', label: 'ختم إضافي مجاني 💮', reward_type: 'stamps' as any, reward_value: 1, probability_weight: 25, color: '#6366F1' },
      { id: 'p4', label: 'حظ أوفر في زيارتك القادمة 🎯', reward_type: 'no_luck', reward_value: 0, probability_weight: 20, color: '#64748B' },
    ];
  }
  if (loyaltyMode === 'cashback') {
    return [
      { id: 'p1', label: 'خصم 15% على طلبك القادم 🏷️', reward_type: 'discount_percent', reward_value: 15, probability_weight: 35, color: '#F59E0B' },
      { id: 'p2', label: 'هدية مجانية من المتجر 🎁', reward_type: 'free_item', reward_value: 'هدية مجانية', probability_weight: 20, color: '#10B981' },
      { id: 'p3', label: '10 ر.س كاش باك إضافي 💰', reward_type: 'points', reward_value: 10, probability_weight: 25, color: '#6366F1' },
      { id: 'p4', label: 'حظ أوفر في زيارتك القادمة 🎯', reward_type: 'no_luck', reward_value: 0, probability_weight: 20, color: '#64748B' },
    ];
  }
  return [
    { id: 'p1', label: 'خصم 15% على طلبك القادم 🏷️', reward_type: 'discount_percent', reward_value: 15, probability_weight: 35, color: '#F59E0B' },
    { id: 'p2', label: 'هدية مجانية من المتجر 🎁', reward_type: 'free_item', reward_value: 'هدية مجانية', probability_weight: 20, color: '#10B981' },
    { id: 'p3', label: '50 نقطة مكافأة إضافية ⭐', reward_type: 'points', reward_value: 50, probability_weight: 25, color: '#6366F1' },
    { id: 'p4', label: 'حظ أوفر في زيارتك القادمة 🎯', reward_type: 'no_luck', reward_value: 0, probability_weight: 20, color: '#64748B' },
  ];
}

export const DEFAULT_SPIN_WHEEL_PRIZES: SpinWheelPrize[] = getDefaultSpinWheelPrizes('points');

/**
 * تحويل شعار المتجر إلى صيغة PNG نقية لضمان قبولها في Apple PassKit
 */
async function rasterizeLogoToPngDataUrl(logoUrl: string): Promise<string | null> {
  if (typeof window === 'undefined' || !logoUrl) return null;
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const maxDim = 80;
          let w = img.naturalWidth || img.width || maxDim;
          let h = img.naturalHeight || img.height || maxDim;
          if (w > maxDim || h > maxDim) {
            const scale = Math.min(maxDim / w, maxDim / h);
            w = Math.round(w * scale);
            h = Math.round(h * scale);
          }
          const canvas = document.createElement('canvas');
          const size = Math.max(Math.min(w, h), 20);
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(null);
          ctx.beginPath();
          ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
          ctx.closePath();
          ctx.clip();
          ctx.drawImage(img, 0, 0, size, size);
          const dataUrl = canvas.toDataURL('image/png');
          resolve(dataUrl);
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = logoUrl;
    } catch {
      resolve(null);
    }
  });
}

export class WalletPassService {
  /**
   * جلب إعدادات بطاقة المحفظة للمتجر (سحابياً ومحلياً مع القيم الافتراضية الذكية)
   */
  static getWalletConfig(store: Store): StoreWalletPassConfig {
    const defaultColor = store.secondary_color || '#E3B94A';
    const bg = store.primary_color || '#110E05';

    // Auto-detect if store is a Cafe or Restaurant
    const isCafe = /كافيه|مقهى|قهوة|هاف مليون|half million|cafe|coffee|مطعم|restaurant/i.test(store.name || '');

    // 0. Check Master Platform Credentials configured by Super Admin
    let platformWallet: any = {};
    try {
      const cached = localStorage.getItem('radar_platform_wallet_credentials');
      if (cached) platformWallet = JSON.parse(cached);
    } catch {}

    const masterApplePassId = platformWallet.apple_pass_type_id || `pass.com.sdeemalathr.loyalty`;
    const masterGoogleIssuerId = platformWallet.google_issuer_id || `sdeem_${store.slug || store.id}`;

    const normalizeConfig = (src: any): StoreWalletPassConfig => {
      const resolvedMode: PassLoyaltyMode = src.loyalty_mode || (isCafe ? 'stamps' : 'points');
      const rawPrizes = Array.isArray(src.spin_wheel_prizes) && src.spin_wheel_prizes.length >= 2
        ? src.spin_wheel_prizes.map((p: any) => {
            if (
              resolvedMode === 'stamps' &&
              p?.id === 'p3' &&
              p?.reward_type === 'points' &&
              /50\s*نقطة/i.test(String(p?.label || ''))
            ) {
              return { ...p, label: 'ختم إضافي مجاني 💮', reward_type: 'stamps' as any, reward_value: 1 };
            }
            return p;
          })
        : getDefaultSpinWheelPrizes(resolvedMode);

      return {
      enabled: src.enabled ?? true,
      loyalty_mode: resolvedMode,
      stamps_target: src.stamps_target || 6,
      stamps_reward_title: src.stamps_reward_title || 'قهوة مجانية من اختيارك ☕',
      stamps_reward_privilege_id: src.stamps_reward_privilege_id || undefined,
      stamps_completion_mode: src.stamps_completion_mode || 'coupon',
      stamps_icon: src.stamps_icon || '☕',
      max_stamps_per_24h: Math.max(0, Number(src.max_stamps_per_24h || 0)),
      block_staff_self_stamping: src.block_staff_self_stamping !== false,
      enable_spin_wheel: Boolean(src.enable_spin_wheel),
      spin_wheel_prizes: rawPrizes,
      spin_wheel_trigger_min_spend: src.spin_wheel_trigger_min_spend || 0,
      spin_wheel_trigger_stamps: src.spin_wheel_trigger_stamps || undefined,
      game_event_name: src.game_event_name || undefined,
      enable_scratch_card: Boolean(src.enable_scratch_card),
      scratch_card_reward_title: src.scratch_card_reward_title || 'قسيمة خصم 20% بمناسبة يوم التأسيس 🇸🇦',
      scratch_card_privilege_id: src.scratch_card_privilege_id || undefined,
      scratch_card_trigger_min_spend: src.scratch_card_trigger_min_spend || undefined,
      scratch_card_trigger_stamps: src.scratch_card_trigger_stamps || undefined,
      enable_streaks: Boolean(src.enable_streaks),
      streak_target_days: src.streak_target_days || 3,
      streak_reward_title: src.streak_reward_title || 'مشروب مجاني لإكمال السلسلة 🔥',
      background_color: src.background_color || bg,
      foreground_color: src.foreground_color || '#FFFFFF',
      label_color: src.label_color || defaultColor,
      lockscreen_message_template: src.lockscreen_message_template || 'أهلاً بك بالقرب من {store}! لديك {points} نقطة ومكافآت بانتظارك ☕🎁',
      proximity_radius_meters: src.proximity_radius_meters || 300,
      apple_pass_type_id: src.apple_pass_type_id || masterApplePassId,
      google_issuer_id: src.google_issuer_id || masterGoogleIssuerId,
      // 🤝 Customer-to-Customer Referral Stamps ("عميل من طرفي")
      enable_customer_referrals: Boolean(src.enable_customer_referrals),
      stamps_earn_source: src.stamps_earn_source || 'both',
      referral_referrer_reward_amount:
        src.referral_referrer_reward_amount !== undefined
          ? Math.max(1, Number(src.referral_referrer_reward_amount) || 1)
          : undefined,
      referral_friend_gift_enabled: Boolean(src.referral_friend_gift_enabled),
      referral_friend_gift_title: src.referral_friend_gift_title || undefined,
      referral_share_message: src.referral_share_message || undefined,
      // 🛡️ Digital Warranty Passes ("بطاقات الضمان الرقمية")
      enable_warranty_cards: Boolean(src.enable_warranty_cards),
      warranty_item_label: src.warranty_item_label || undefined,
      warranty_default_terms: src.warranty_default_terms || undefined,
      warranty_presets: Array.isArray(src.warranty_presets) ? src.warranty_presets : undefined,
      updated_at: src.updated_at || undefined,
    };
    };

    // 1. Check embedded store fulfillment settings
    const embedded = (store as any)?.fulfillment_settings?.wallet_pass_config;
    if (embedded && typeof embedded === 'object') {
      return normalizeConfig(embedded);
    }

    // 2. Check localStorage cache
    try {
      const key = `${WALLET_CONFIG_STORAGE_KEY_PREFIX}${store.id}`;
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        return normalizeConfig(parsed);
      }
    } catch {}

    // 3. Fallback defaults
    return {
      enabled: true,
      loyalty_mode: isCafe ? 'stamps' : 'points',
      stamps_target: 6,
      stamps_reward_title: 'قهوة مجانية من اختيارك ☕',
      stamps_icon: '☕',
      max_stamps_per_24h: 0,
      block_staff_self_stamping: true,
      enable_spin_wheel: false,
      spin_wheel_prizes: getDefaultSpinWheelPrizes(isCafe ? 'stamps' : 'points'),
      spin_wheel_trigger_min_spend: 0,
      enable_scratch_card: false,
      scratch_card_reward_title: 'قسيمة خصم 20% بمناسبة يوم التأسيس 🇸🇦',
      enable_streaks: false,
      streak_target_days: 3,
      streak_reward_title: 'مشروب مجاني لإكمال السلسلة 🔥',
      background_color: bg.startsWith('#') ? bg : '#110E05',
      foreground_color: '#FFFFFF',
      label_color: defaultColor.startsWith('#') ? defaultColor : '#E3B94A',
      lockscreen_message_template: 'أهلاً بك بالقرب من {store}! لديك {points} نقطة ومكافآت بانتظارك ☕🎁',
      proximity_radius_meters: 300,
      apple_pass_type_id: masterApplePassId,
      google_issuer_id: masterGoogleIssuerId,
      enable_customer_referrals: false,
      stamps_earn_source: 'both',
      referral_friend_gift_enabled: false,
      enable_warranty_cards: false,
    };
  }

  /**
   * حفظ وتحديث إعدادات بطاقة المحفظة (حفظ محلي فوري + مزامنة سحابية في Supabase)
   */
  static saveWalletConfig(
    storeOrId: Store | string,
    partial: Partial<StoreWalletPassConfig>,
    existingConfig?: StoreWalletPassConfig,
    onError?: (errMsg: string, previousConfig: StoreWalletPassConfig) => void
  ): StoreWalletPassConfig {
    const storeId = typeof storeOrId === 'string' ? storeOrId : storeOrId?.id;
    const storeSlug = typeof storeOrId === 'object' ? storeOrId?.slug : undefined;
    const storeObj = typeof storeOrId === 'object' ? storeOrId : ({ id: storeId, name: '' } as Store);

    const current = existingConfig || this.getWalletConfig(storeObj);
    const updated: StoreWalletPassConfig = {
      ...current,
      ...partial,
      updated_at: new Date().toISOString(),
    };

    const persistLocal = (cfg: StoreWalletPassConfig) => {
      try {
        if (storeId) localStorage.setItem(`${WALLET_CONFIG_STORAGE_KEY_PREFIX}${storeId}`, JSON.stringify(cfg));
        if (storeSlug) localStorage.setItem(`${WALLET_CONFIG_STORAGE_KEY_PREFIX}${storeSlug}`, JSON.stringify(cfg));

        const rawStores = localStorage.getItem('radar_stores');
        if (rawStores) {
          const localStores = JSON.parse(rawStores);
          if (Array.isArray(localStores)) {
            const idx = localStores.findIndex(
              (s: any) => (storeId && s.id === storeId) || (storeSlug && s.slug === storeSlug)
            );
            if (idx >= 0) {
              localStores[idx].fulfillment_settings = {
                ...(localStores[idx].fulfillment_settings || {}),
                wallet_pass_config: cfg,
              };
              localStorage.setItem('radar_stores', JSON.stringify(localStores));
            }
          }
        }
      } catch (e) {
        console.warn('Failed to save wallet pass config locally:', e);
      }
    };

    // 1. Fast synchronous local storage update (reverted automatically if cloud rejects e.g. LOYALTY_MODE_LOCKED)
    persistLocal(updated);

    // 2. Asynchronous Cloud Sync with Supabase via secure RPC, then broadcast to other devices
    const supabase = getSupabaseClient();
    const targetKey = storeId || storeSlug;
    if (supabase && targetKey) {
      const staffTok = LoyaltyService.getStaffToken(targetKey, 'any');
      (supabase as any)
        .rpc('update_store_fulfillment_settings', {
          p_store_id: targetKey,
          p_fulfillment_settings: { wallet_pass_config: updated },
          ...(staffTok ? { p_staff_token: staffTok } : {}),
        })
        .then(({ error }: any) => {
          if (!error) {
            // 📡 Broadcast AFTER successful cloud save so other windows and customer devices sync smoothly
            LoyaltyEvents.emit({
              type: 'STORE_UPDATED',
              storeId: storeId || storeSlug || '',
              senderId: CLIENT_INSTANCE_ID,
              client_id: CLIENT_INSTANCE_ID,
            });
          } else {
            const errMsg = String(error?.message || '').replace(/^LOYALTY_MODE_LOCKED:\s*/i, '');
            if (/LOYALTY_MODE_LOCKED|لا يمكن تغيير نظام الولاء/i.test(String(error?.message || ''))) {
              persistLocal(current);
            }
            if (onError) onError(errMsg, current);
            console.warn('update_store_fulfillment_settings error:', error);
          }
        })
        .catch((rpcErr: any) => {
          const errMsg = String(rpcErr?.message || '');
          if (onError) onError(errMsg, current);
          console.warn('update_store_fulfillment_settings error:', rpcErr);
        });
    }

    return updated;
  }

  /**
   * جلب الإعدادات من السحابة مباشرة (Supabase)
   */
  static async fetchCloudWalletConfig(storeId: string): Promise<StoreWalletPassConfig | null> {
    if (!storeId) return null;
    try {
      const freshStore = await LoyaltyService.resolveStore(storeId, true);
      if (freshStore) {
        const config = this.getWalletConfig(freshStore);
        try {
          localStorage.setItem(`${WALLET_CONFIG_STORAGE_KEY_PREFIX}${storeId}`, JSON.stringify(config));
          if (freshStore.slug) {
            localStorage.setItem(`${WALLET_CONFIG_STORAGE_KEY_PREFIX}${freshStore.slug}`, JSON.stringify(config));
          }
        } catch {}
        return config;
      }
    } catch (e) {
      console.warn('Failed to fetch store wallet pass config from cloud:', e);
    }
    return null;
  }

  /**
   * حساب المسافة الدقيقة بين نقطتين جغرافيتين بالمتر (Haversine Formula)
   */
  static calculateDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371e3; // Earth radius in meters
    const phi1 = (lat1 * Math.PI) / 180;
    const phi2 = (lat2 * Math.PI) / 180;
    const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
    const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
      Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return Math.round(R * c);
  }

  /**
   * فحص المسافة الحية للعميل واكتشاف أقرب فرع ومطابقة إشعار القرب الجغرافي
   */
  static getProximityStatus(
    customerCoords: { lat: number; lng: number } | null,
    store: Store,
    customerPoints: number = 0,
    storeBranches: StoreBranch[] = []
  ): ProximityDistanceResult {
    const config = this.getWalletConfig(store);
    const radius = config.proximity_radius_meters || 300;

    // Branches list to check against
    const branches = storeBranches.length > 0
      ? storeBranches.map((b) => ({
          id: b.id,
          name: b.name,
          lat: Number(b.lat ?? (b as any).latitude) || DEFAULT_FALLBACK_BRANCHES[0].lat,
          lng: Number(b.lng ?? (b as any).longitude) || DEFAULT_FALLBACK_BRANCHES[0].lng,
        }))
      : DEFAULT_FALLBACK_BRANCHES.map((d, i) => ({ id: `br_${i}`, ...d }));

    const isStampsCfg = config.loyalty_mode === 'stamps';
    const stampsTarget = Math.max(2, config.stamps_target || 6);
    const currentStamps =
      customerPoints > 0 && customerPoints % stampsTarget === 0
        ? stampsTarget
        : customerPoints % stampsTarget;
    let rawLockTpl = config.lockscreen_message_template || '';
    if (isStampsCfg && (!rawLockTpl || (rawLockTpl.includes('{points}') && !rawLockTpl.includes('{stamps}')))) {
      rawLockTpl = 'أهلاً بك بالقرب من {store}! لديك {stamps} من {target} أختام ومكافأتك بانتظارك 🎁';
    }
    const formatLockMsg = (tpl: string) =>
      tpl
        .replace('{store}', store.name)
        .replace('{points}', String(customerPoints))
        .replace('{stamps}', String(currentStamps))
        .replace('{target}', String(stampsTarget))
        .replace('{reward}', config.stamps_reward_title || 'مكافأة خاصة 🎁');

    // If customer didn't allow GPS yet, return smart demo proximity (near main branch)
    if (!customerCoords) {
      const nearest = branches[0];
      const simulatedDistance = 140; // 140 meters demo proximity
      return {
        nearestBranchName: nearest.name,
        nearestBranchId: nearest.id,
        distanceMeters: simulatedDistance,
        formattedDistance: '140 متر 🚶 (محاكاة القرب)',
        isWithinProximity: true,
        suggestedLockscreenMessage: formatLockMsg(rawLockTpl),
      };
    }

    // Calculate actual distance to every branch
    let minDistance = Infinity;
    let closestBranch = branches[0];

    branches.forEach((branch) => {
      const dist = this.calculateDistanceMeters(
        customerCoords.lat,
        customerCoords.lng,
        branch.lat,
        branch.lng
      );
      if (dist < minDistance) {
        minDistance = dist;
        closestBranch = branch;
      }
    });

    let formattedDistance = '';
    if (minDistance < 50) {
      formattedDistance = 'أنت داخل الفرع الآن 🎯';
    } else if (minDistance < 1000) {
      formattedDistance = `${minDistance} متر 🚶`;
    } else {
      formattedDistance = `${(minDistance / 1000).toFixed(1)} كم 🚗`;
    }

    const isWithin = minDistance <= radius;
    const msg = formatLockMsg(rawLockTpl);

    return {
      nearestBranchName: closestBranch.name,
      nearestBranchId: closestBranch.id,
      distanceMeters: minDistance,
      formattedDistance,
      isWithinProximity: isWithin,
      suggestedLockscreenMessage: msg,
    };
  }

  /**
   * توليد بنية وحزمة Apple Wallet Pass الرسمية (.pkpass JSON format)
   */
  static generateApplePassPayload(
    store: Store,
    customer: Customer,
    tier?: Tier | null,
    storeBranches: StoreBranch[] = []
  ): Record<string, any> {
    const config = this.getWalletConfig(store);
    const storeCode = (
      store.slug ||
      store.name ||
      'STORE'
    )
      .trim()
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase()
      .slice(0, 10) || `STORE-${store.id.slice(0, 4).toUpperCase()}`;

    const passSerial = customer.phone
      ? `${storeCode}-${store.id.slice(0, 4)}-${customer.phone}`
      : `${storeCode}-VIP-${customer.id.slice(0, 6)}`;
    const qrData = `${storeCode}:LOYALTY:${store.id}:${customer.id}:${customer.phone || 'GUEST'}:${Date.now()}`;

    const isStamps = config.loyalty_mode === 'stamps';
    const stampsTarget = Math.max(2, config.stamps_target || 6);
    const rawBalance = customer.wallet_balance || 0;
    const currentStamps = rawBalance > 0 && rawBalance % stampsTarget === 0 ? stampsTarget : (rawBalance % stampsTarget);
    const stampsIcon = config.stamps_icon || '☕';
    let lockTpl = config.lockscreen_message_template || '';
    if (isStamps && (!lockTpl || (lockTpl.includes('{points}') && !lockTpl.includes('{stamps}')))) {
      lockTpl = 'أهلاً بك بالقرب من {store}! لديك {stamps} من {target} أختام ومكافأتك بانتظارك 🎁';
    }

    // Geofencing Locations array (Up to 10 GPS spots supported natively by Apple Wallet)
    const locations = (storeBranches.length > 0 ? storeBranches : DEFAULT_FALLBACK_BRANCHES).slice(0, 10).map((b: any) => ({
      latitude: b.latitude || b.lat || 24.700346,
      longitude: b.longitude || b.lng || 46.685324,
      relevantText: lockTpl
        .replace('{store}', store.name)
        .replace('{points}', String(customer.wallet_balance || 0))
        .replace('{stamps}', String(currentStamps))
        .replace('{target}', String(stampsTarget))
        .replace('{reward}', config.stamps_reward_title || 'مكافأة خاصة 🎁'),
    }));

    const headerFields = isStamps
      ? [
          {
            key: 'reward',
            label: 'الهدية القادمة',
            value: config.stamps_reward_title || 'قهوة مجانية ☕',
          },
        ]
      : [
          {
            key: 'tier',
            label: 'الفئة',
            value: tier?.tier_name ? `VIP ${tier.tier_name}` : 'عضوية VIP',
          },
        ];

    const primaryFields = isStamps
      ? [
          {
            key: 'stamps',
            label: 'الأختام المجمعة',
            value: `${currentStamps} من ${stampsTarget} ${stampsIcon}`,
            changeMessage: `تم تحديث أختامك في ${store.name} إلى %@ 🎉`,
          },
        ]
      : [
          {
            key: 'balance',
            label: config.loyalty_mode === 'cashback' ? 'الرصيد المالي' : 'رصيد النقاط',
            value: config.loyalty_mode === 'cashback' ? `${customer.wallet_balance || 0} ر.س` : (customer.wallet_balance || 0),
            changeMessage: 'تم تحديث رصيدك إلى %@ 🎉',
          },
        ];

    const auxiliaryFields = [
      {
        key: 'status',
        label: 'حالة الحساب',
        value: 'نشط ومفعل ✓',
      },
      isStamps
        ? {
            key: 'stampsLeft',
            label: 'المتبقي للهدية',
            value: `${stampsTarget - currentStamps} زيارات`,
          }
        : {
            key: 'pointsPerRiyal',
            label: 'معدل الكسب',
            value: `${store.points_per_riyal || 1} نقطة / ﷼`,
          },
    ];

    const tenant = getActiveTenantConfig();
    const tenantHost = tenant.domain || (typeof window !== 'undefined' ? window.location.host : 'myradar.sarl');
    const mainBranch = storeBranches.find((b: any) => b.is_main) || storeBranches[0] || null;

    const backFields: any[] = [
      {
        key: 'storeName',
        label: 'اسم المتجر',
        value: store.name,
      },
      {
        key: 'phone',
        label: 'رقم جوال الفرع للتواصل',
        value: mainBranch?.phone || store.phone || tenant.supportPhone || tenant.supportWhatsapp || '',
      },
    ];

    if (mainBranch?.address) {
      backFields.push({
        key: 'branchAddress',
        label: 'عنوان الفرع',
        value: mainBranch.address,
      });
    }

    if (config.enable_spin_wheel) {
      backFields.push({
        key: 'spinWheel',
        label: '🎡 عجلة الحظ التفاعلية',
        value: 'متاحة للتدوير في محفظتك الرقمية بعد كل عملية شراء للكاشير لربح جوائز وخصومات فورية!',
      });
    }

    if (config.enable_scratch_card) {
      backFields.push({
        key: 'scratchCard',
        label: '🎁 بطاقة اكشط واربح',
        value: config.scratch_card_reward_title || 'مكافآت المناسبات والأعياد متاحة في محفظتك الرقمية.',
      });
    }

    if (config.enable_streaks) {
      backFields.push({
        key: 'streaks',
        label: '🔥 تحدي سلسلة الزيارات',
        value: `قم بزيارتنا ${config.streak_target_days || 3} مرات متتالية لكسب: ${config.streak_reward_title || 'مكافأة خاصة'}!`,
      });
    }

    backFields.push(
      {
        key: 'geofenceInfo',
        label: 'تنبيهات القرب الجغرافي',
        value: 'تظهر هذه البطاقة تلقائياً على شاشة القفل عند اقترابك من أي من فروعنا لسرعة كسب واستبدال النقاط دون فتح الهاتف.',
      },
      {
        key: 'terms',
        label: 'الشروط والأحكام',
        value: 'النقاط والأختام مخصصة للاستخدام الشخصي وغير قابلة للتحويل النقدي. تطبق شروط برنامج الولاء.',
      },
      {
        key: 'poweredBy',
        label: 'النظام المشغل',
        value: `${tenant.brandName} • ${tenantHost}`,
      }
    );

    return {
      formatVersion: 1,
      passTypeIdentifier: config.apple_pass_type_id || `pass.com.sdeemalathr.loyalty`,
      serialNumber: passSerial,
      teamIdentifier: (config as any).apple_team_id || 'PK42BF79S2',
      organizationName: store.name,
      description: `بطاقة ولاء ${store.name}`,
      logoText: store.name,
      foregroundColor: config.foreground_color || 'rgb(255, 255, 255)',
      backgroundColor: config.background_color || 'rgb(17, 14, 5)',
      labelColor: config.label_color || 'rgb(227, 185, 74)',
      storeCard: {
        headerFields,
        primaryFields,
        secondaryFields: [
          {
            key: 'customerName',
            label: 'اسم العضو',
            value: customer.name || 'عميل مميز',
          },
          {
            key: 'memberCode',
            label: 'رقم العضوية',
            value: customer.phone ? `VIP-${customer.phone.slice(-6)}` : 'VIP-0001',
          },
        ],
        auxiliaryFields,
        backFields,
      },
      barcodes: [
        {
          format: 'PKBarcodeFormatQR',
          message: qrData,
          messageEncoding: 'iso-8859-1',
          altText: customer.phone ? `VIP-${customer.phone.slice(-6)}` : 'VIP-MEMBER',
        },
      ],
      locations,
      maxDistance: config.proximity_radius_meters || 300,
    };
  }

  /**
   * توليد بنية Google Wallet Pass (LoyaltyClass & LoyaltyObject)
   */
  static generateGooglePassPayload(
    store: Store,
    customer: Customer,
    tier?: Tier | null
  ): Record<string, any> {
    const config = this.getWalletConfig(store);
    const storeCode = (
      store.slug ||
      store.name ||
      'STORE'
    )
      .trim()
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase()
      .slice(0, 10) || `STORE-${store.id.slice(0, 4).toUpperCase()}`;

    const passSerial = customer.phone ? `${storeCode}-${store.id.slice(0, 4)}-${customer.phone}` : `${storeCode}-VIP-${customer.id.slice(0, 6)}`;
    const qrData = `${storeCode}:LOYALTY:${store.id}:${customer.id}:${customer.phone || 'GUEST'}:${Date.now()}`;

    const isStamps = config.loyalty_mode === 'stamps';
    const stampsTarget = config.stamps_target || 6;
    const rawBalance = customer.wallet_balance || 0;
    const currentStamps = rawBalance > 0 && rawBalance % stampsTarget === 0 ? stampsTarget : (rawBalance % stampsTarget);

    let loyaltyPoints: any = {
      label: 'رصيد النقاط',
      balance: {
        int: customer.wallet_balance || 0,
      },
    };

    if (isStamps) {
      loyaltyPoints = {
        label: 'الأختام المجمعة',
        balance: {
          string: `${currentStamps} من ${stampsTarget} أختام`,
        },
      };
    } else if (config.loyalty_mode === 'cashback') {
      loyaltyPoints = {
        label: 'الرصيد المشحون',
        balance: {
          string: `${(customer.wallet_balance || 0).toFixed(2)} ر.س`,
        },
      };
    }

    const tenant = getActiveTenantConfig();
    const defaultLogoFallback =
      tenant.logoUrl ||
      (typeof window !== 'undefined' ? `${window.location.origin}/assets/default-logo.png` : 'https://myradar.sarl/assets/default-logo.png');
    const rawLogo = store.logo_url || (store as any)?.fulfillment_settings?.logo_url || '';
    const isSvg = rawLogo.toLowerCase().includes('.svg');
    const isWebp = rawLogo.toLowerCase().includes('.webp');
    const logoUrl = (!isSvg && rawLogo && (rawLogo.startsWith('https://') || rawLogo.startsWith('http://')))
      ? (isWebp
          ? `https://wsrv.nl/?url=${encodeURIComponent(rawLogo.replace(/^http:\/\//, 'https://'))}&output=png&w=256&h=256`
          : rawLogo.replace(/^http:\/\//, 'https://'))
      : defaultLogoFallback;

    const cleanCustomerName = (customer.name || 'عميل مميز')
      .replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F900}-\u{1F9FF}\u{1F018}-\u{1F270}\u{2388}\u{2B05}\u{2B06}\u{2B07}\u{2B1B}\u{2B1C}\u{2B50}\u{2B55}\u{FE00}-\u{FE0F}]/gu, '')
      .trim() || 'عميل مميز';

    return {
      id: `${config.google_issuer_id}.${passSerial}`,
      classId: `${config.google_issuer_id}.loyalty_tier_${tier?.id || 'standard'}`,
      state: 'ACTIVE',
      accountId: customer.phone || customer.id,
      accountName: cleanCustomerName,
      loyaltyPoints,
      barcode: {
        type: 'QR_CODE',
        value: qrData,
        alternateText: customer.phone ? `VIP-${customer.phone.slice(-6)}` : 'VIP-MEMBER',
      },
      hexBackgroundColor: config.background_color || '#110E05',
      heroImage: {
        sourceUri: {
          uri: logoUrl,
        },
      },
    };
  }

  /**
   * تسجيل جهاز العميل لتلقي إشعارات شاشة القفل عند تغير النقاط
   */
  static registerDevice(registration: Partial<WalletDeviceRegistration>): WalletDeviceRegistration {
    const full: WalletDeviceRegistration = {
      id: `dev_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      customer_id: registration.customer_id || '',
      store_id: registration.store_id || '',
      platform: registration.platform || 'apple',
      device_id: registration.device_id || `dev_sim_${Date.now()}`,
      push_token: registration.push_token || `tok_${Math.random().toString(36).substring(2)}`,
      pass_serial_number: registration.pass_serial_number || '',
      registered_at: new Date().toISOString(),
    };

    try {
      const key = `${WALLET_DEVICES_STORAGE_KEY_PREFIX}${registration.store_id}`;
      const list: WalletDeviceRegistration[] = JSON.parse(localStorage.getItem(key) || '[]');
      list.push(full);
      localStorage.setItem(key, JSON.stringify(list));
    } catch (e) {
      console.warn('Failed to register wallet device:', e);
    }

    return full;
  }

  /**
   * حفظ أو فتح بطاقة محفظة قوقل الرسمية (Save to Google Wallet)
   */
  static async saveToGoogleWallet(
    store: Store,
    customer: Customer,
    tier?: Tier | null
  ): Promise<{ success: boolean; url?: string; error?: string }> {
    const config = this.getWalletConfig(store);
    const googlePayload = this.generateGooglePassPayload(store, customer, tier);

    // Register device registration for Google Wallet
    this.registerDevice({
      customer_id: customer.id,
      store_id: store.id,
      platform: 'google',
      pass_serial_number: googlePayload.id,
    });

    // Try to request signed JWT from backend endpoint if available
    try {
      const res = await fetch('/api/wallet/google-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          store_id: store.id,
          customer_id: customer.id,
          payload: googlePayload,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.saveUrl) {
          window.open(data.saveUrl, '_blank');
          return { success: true, url: data.saveUrl };
        }
      }
    } catch {}

    // Fallback: Open Google Pay Web Save intent
    const fallbackSaveUrl = `https://pay.google.com/gp/v/save/${encodeURIComponent(JSON.stringify(googlePayload))}`;
    window.open(fallbackSaveUrl, '_blank');
    return { success: true, url: fallbackSaveUrl };
  }

  /**
   * جلب قائمة الأجهزة المسجلة للمتجر
   */
  static getStoreRegistrations(storeId: string): WalletDeviceRegistration[] {
    try {
      const key = `${WALLET_DEVICES_STORAGE_KEY_PREFIX}${storeId}`;
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      return JSON.parse(raw);
    } catch {
      return [];
    }
  }

  /**
   * تحميل وتثبيت بطاقة Apple Wallet الرسمية الموقعة (.pkpass)
   */
  static async downloadPassFile(
    store: Store,
    customer: Customer,
    tier?: Tier | null,
    storeBranches: StoreBranch[] = [],
    configOverride?: StoreWalletPassConfig
  ): Promise<void> {
    const config = configOverride || this.getWalletConfig(store);
    const params = new URLSearchParams();
    params.set('store_id', store.id || store.slug || '');
    if (config?.loyalty_mode) params.set('mode', config.loyalty_mode);
    if (customer?.id) params.set('customer_id', customer.id);
    if (customer?.phone) params.set('phone', customer.phone);
    if (customer?.name) params.set('name', customer.name);
    const rawStoreLogo = store?.logo_url || (store as any)?.fulfillment_settings?.logo_url;
    if (rawStoreLogo) {
      try {
        let finalLogoUrl = rawStoreLogo;
        // If logo is not an explicit PNG (e.g. webp/jpeg), rasterize to PNG so Apple PassKit always displays the store logo
        if (!rawStoreLogo.toLowerCase().endsWith('.png') || rawStoreLogo.toLowerCase().includes('.webp')) {
          const pngData = await rasterizeLogoToPngDataUrl(rawStoreLogo);
          if (pngData && pngData.startsWith('data:image/png')) {
            try {
              const res = await fetch(pngData);
              const blob = await res.blob();
              const uploadedUrl = await uploadImageBlob(blob, 'logos');
              if (uploadedUrl) {
                finalLogoUrl = uploadedUrl;
              } else {
                finalLogoUrl = pngData;
              }
            } catch {
              finalLogoUrl = pngData;
            }
          }
        }
        params.set('logo_url', finalLogoUrl);
      } catch {
        params.set('logo_url', rawStoreLogo);
      }
    }
    params.set('_t', Date.now().toString());
    const passUrl = `/api/wallet/apple-pass?${params.toString()}`;

    // 1. تسجيل الجهاز افتراضياً
    const storeCode = (
      store.slug ||
      store.name ||
      'STORE'
    )
      .trim()
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase()
      .slice(0, 10) || `STORE-${store.id.slice(0, 4).toUpperCase()}`;

    const passSerial = customer.phone
      ? `${storeCode}-${store.id.slice(0, 4)}-${customer.phone}`
      : `${storeCode}-VIP-${customer.id.slice(0, 6)}`;

    this.registerDevice({
      customer_id: customer.id,
      store_id: store.id,
      platform: 'apple',
      pass_serial_number: passSerial,
    });

    // 2. فحص متصفح iOS Safari: التوجيه المباشر يفتح شاشة إضافة المحفظة الرسمية للآيفون تلقائياً
    const isIOS =
      typeof navigator !== 'undefined' &&
      (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

    if (isIOS) {
      window.location.href = passUrl;
      return;
    }

    // 3. للمتصفحات الأخرى أو أجهزة سطح المكتب: جلب وتحميل ملف .pkpass الموقّع من السيرفر
    //    أي فشل يظهر للمستخدم كخطأ حقيقي (لا بديل محلي ولا نجاح وهمي)
    const res = await fetch(passUrl);
    if (!res.ok) {
      let message = 'تعذر إصدار بطاقة آبل حالياً';
      try {
        const data = await res.json();
        if (data?.error) message = data.error;
      } catch {}
      throw new Error(message);
    }
    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `${(store.slug || 'loyalty').replace(/[^a-zA-Z0-9_-]/g, '_')}_Loyalty_Pass.pkpass`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(blobUrl);
  }
}
