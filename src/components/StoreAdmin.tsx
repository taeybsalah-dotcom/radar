import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Store,
  Customer,
  Tier,
  Privilege,
  AuditLog,
  StoreStaff,
  StoreBranch,
  CustomerCoupon,
  StoreBanner,
  StoreWallet,
  StoreInvoice,
  StoreSubscriptionStatus,
  CatalogItem,
  CatalogModifierGroup,
  CatalogModifierOption,
  StoreFulfillmentSettings,
  StorePaymentConfig,
  OnlineGatewayProvider,
  SoftPOSProvider,
  StoreSpecialist,
  GlobalCategory,
  GlobalModifierGroup,
  ServiceBooking,
  BillingPlan,
  getPlanDurationLabel,
  getPlanPriceSuffix,
  resolveUnifiedStage,
  getStoreUnifiedStage,
  getStoreActiveModules,
  PublicPlatformIntegrations,
  PlatformPaymentConfig,
  StoreWalletPassConfig,
  SpinWheelPrize,
} from '../types';
import { StoreVatModeSection } from './merchant/StoreVatModeSection';
import { LoyaltyService, normalizeStore, getSupabaseClient, getTenantStoreCodePrefix } from '../lib/supabase';
import { getActiveTenantConfig, normalizeWhatsappPhone } from '../config/tenant';
import { getBusinessTemplate } from '../config/businessTemplates';
import { LoyaltyEvents, CLIENT_INSTANCE_ID } from '../lib/events';
import { saveActiveStoreBranding, BRAND_PRESETS, BrandThemePreset } from '../lib/storeBranding';
import { debounce } from '../lib/debounce';
import { INITIAL_STORE } from '../lib/demoData';
import { compressImage, CompressionResult } from '../lib/imageCompressor';
import { StaffLoginGate } from './StaffLoginGate';
import { TimePicker12h, formatTimeRange12hAr } from './common/TimePicker12h';
import { useAuth } from '../context/AuthContext';
import { StoreAnalyticsView } from './merchant/StoreAnalyticsView';
import { SandboxPaymentModal } from './SandboxPaymentModal';
import { NotificationBell } from './NotificationBell';
import { clearAllInboxNotifications, saveInboxNotification } from '../lib/notifications';
import {
  resolveLoyaltyUnit,
  computeStampProgress,
  formatCustomerBalanceText,
  buildSafeWhatsAppUrl,
  buildCustomerDirectWhatsAppMessage,
} from '../lib/loyaltyCopy';
import {
  ensureReadablePassColors,
  generateStampStripPng,
} from '../lib/walletStampStripPng';
import { playBeepSound } from '../lib/sound';
import { MenuAutoBuilderModal } from './merchant/MenuAutoBuilderModal';
import { POSOperationsTab } from './merchant/POSOperationsTab';
import { SubTabsHubGrid, SubTabItem } from './merchant/SubTabsHubGrid';
import { SubSectionFocusedHeader } from './merchant/SubSectionFocusedHeader';
import { exportToExcel } from '../lib/excelExporter';
import {
  Users,
  Coins,
  Flame,
  Radar,
  Send,
  Bell,
  Clock,
  ShieldCheck,
  TrendingUp,
  FileText,
  Sparkles,
  Calendar,
  AlertTriangle,
  Award,
  Lock,
  PauseCircle,
  Unlock,
  Shield,
  UserPlus,
  Trash2,
  CheckCircle,
  Key,
  KeyRound,
  X,
  Sliders,
  Palette,
  Upload,
  Image as ImageIcon,
  Tag,
  Scissors,
  Coffee,
  Crown,
  Gamepad2,
  Trophy,
  Star,
  UserCheck,
  BookmarkCheck,
  ListOrdered,
  Check,
  Save,
  Camera,
  Smartphone,
  Globe,
  Copy,
  ExternalLink,
  Share2,
  LogOut,
  Phone,
  User,
  Edit3,
  Edit,
  Plus,
  PlusCircle,
  Download,
  FileSpreadsheet,
  Search,
  Filter,
  CheckCircle2,
  AlertCircle,
  Zap,
  Gift,
  ShoppingBag,
  Eye,
  EyeOff,
  Layers,
  Package,
  Monitor,
  Truck,
  ChevronDown,
  ChevronUp,
  BarChart3,
  Settings,
  CreditCard,
  MessageSquare,
  RefreshCw,
  Utensils,
  Car,
  Building2,
  Ticket,
  Receipt,
  ArrowRight,
  ArrowLeft,
  Tablet,
  Radio,
  HelpCircle,
  Info,
  Wifi,
  QrCode,
  Printer,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { BranchesManagementTab } from './BranchesManagementTab';
import { InventoryManagementTab } from './merchant/InventoryManagementTab';
import { LoyaltyQrPosterModal } from './merchant/LoyaltyQrPosterModal';
import {
  ReferralsAdminSection,
  WarrantiesAdminSection,
} from './merchant/ReferralAndWarrantyAdminPanel';
import { WalletPassService, getDefaultSpinWheelPrizes } from '../lib/walletPassService';

interface StoreAdminProps {
  store: Store;
}

type AdminTab =
  | 'hub'
  | 'analytics'
  | 'catalog'
  | 'loyalty'
  | 'customers'
  | 'pos_operations'
  | 'staff'
  | 'branches'
  | 'settings'
  | 'inventory';

type SettingsSection =
  | 'hub'
  | 'branding'
  | 'payments'
  | 'modules'
  | 'security'
  | 'integrations'
  | 'billing'
  | 'wallet_passes';

export const StoreAdmin: React.FC<StoreAdminProps> = ({ store: initialStore }) => {
  const { role: authRole, user: authUser } = useAuth();
  const isSuperAdminSession = authRole === 'super_admin';

  const buildSuperAdminStaff = (targetStoreId: string): StoreStaff => ({
    id: `sa_${targetStoreId}`,
    store_id: targetStoreId,
    name: authUser?.name || 'وكيل / مالك المنصة',
    phone: authUser?.phone || '0500000000',
    role: 'admin',
    is_active: true,
    can_manual_input_phone: true,
  });

  const activeTenant = getActiveTenantConfig();
  const supportWaNumber = (() => {
    const raw = (activeTenant.supportWhatsapp || activeTenant.supportPhone || '').replace(/\D/g, '');
    if (!raw) return '';
    const trimmed = raw.startsWith('0') ? raw.substring(1) : raw;
    return trimmed.startsWith('966') ? trimmed : `966${trimmed}`;
  })();
  const currentStore = initialStore || INITIAL_STORE;
  const [store, setStore] = useState<Store>(currentStore);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [privileges, setPrivileges] = useState<Privilege[]>([]);
  const [coupons, setCoupons] = useState<CustomerCoupon[]>([]);
  const [staffList, setStaffList] = useState<StoreStaff[]>([]);
  const [branches, setBranches] = useState<StoreBranch[]>([]);
  const [storeWallet, setStoreWallet] = useState<StoreWallet | null>(null);
  const [telegramChatId, setTelegramChatId] = useState(store?.telegram_chat_id || '');
  const [showManualTelegram, setShowManualTelegram] = useState(false);
  const [showTelegramChatId, setShowTelegramChatId] = useState(false);
  const [showMetaAccessToken, setShowMetaAccessToken] = useState(false);
  const [showPaymentPublicKey, setShowPaymentPublicKey] = useState(false);
  const [showPaymentSecretKey, setShowPaymentSecretKey] = useState(false);
  const [showSoftposApiKey, setShowSoftposApiKey] = useState(false);
  const [revealedStaffPins, setRevealedStaffPins] = useState<Record<string, string>>({});
  const [revealingStaffPinId, setRevealingStaffPinId] = useState<string | null>(null);
  const [publicIntegrations, setPublicIntegrations] = useState<PublicPlatformIntegrations | null>(null);
  const [loading, setLoading] = useState(true);

  // Active Admin Navigation Tab & Sub-Sections
  const [activeTab, setActiveTab] = useState<AdminTab>('hub');
  const [catalogSection, setCatalogSection] = useState<'hub' | 'products' | 'services' | 'modifiers' | 'fulfillment'>('hub');
  const [loyaltySection, setLoyaltySection] = useState<'hub' | 'stamps_card' | 'perks' | 'tiers' | 'gamification' | 'coupons' | 'referrals' | 'warranties'>('hub');
  const [isWelcomeSetupExpanded, setIsWelcomeSetupExpanded] = useState(false);
  const [customersSection, setCustomersSection] = useState<'hub' | 'crm' | 'logs'>('hub');
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('hub');
  const [showQuickLinks, setShowQuickLinks] = useState(false);
  const [showQuickLinksModal, setShowQuickLinksModal] = useState(false);
  const [showLoyaltyQrModal, setShowLoyaltyQrModal] = useState(false);

  // Authentication & Session State
  const [authenticatedAdmin, setAuthenticatedAdmin] = useState<StoreStaff | null>(() => {
    if (!currentStore?.id) return null;
    const existing = LoyaltyService.getStaffSession(currentStore.id, 'admin', currentStore.slug);
    if (existing) {
      if (isSuperAdminSession || LoyaltyService.getStaffToken(currentStore.id, 'admin', currentStore.slug)) {
        return existing;
      }
      LoyaltyService.clearStaffSession(currentStore.id, 'admin', currentStore.slug);
    }
    if (isSuperAdminSession) {
      return buildSuperAdminStaff(currentStore.id);
    }
    return null;
  });

  // Guard against stale localStorage session without an active server admin token (e.g. mobile tab switch / expired token)
  useEffect(() => {
    if (!store?.id || isSuperAdminSession) return;
    const checkTokenSync = () => {
      const hasToken = Boolean(LoyaltyService.getStaffToken(store.id, 'admin', store.slug));
      if (authenticatedAdmin && !hasToken) {
        LoyaltyService.clearStaffSession(store.id, 'admin', store.slug);
        setAuthenticatedAdmin(null);
      }
    };
    window.addEventListener('focus', checkTokenSync);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') checkTokenSync();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', checkTokenSync);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [store?.id, store?.slug, authenticatedAdmin, isSuperAdminSession]);

  // 🔄 Synchronize StoreAdmin state whenever initialStore prop changes
  useEffect(() => {
    if (initialStore && initialStore.id) {
      const isDifferentStore = initialStore.id !== store?.id;
      setStore(initialStore);
      if (isDifferentStore) {
        setStoreName(initialStore.name || '');
        setStoreSlug(initialStore.slug || '');
        setCustomDomain(initialStore.custom_domain || '');
        setManagerName(initialStore.manager_name || '');
        setManagerContact(initialStore.manager_contact || '');
        setPrimaryColor(initialStore.primary_color || '#0F172A');
        setSecondaryColor(initialStore.secondary_color || '#F59E0B');
        setThemeMode((initialStore.theme_mode as any) || 'light');
        setBackgroundColor(initialStore.background_color || '#F8FAFC');
        setCardColor(initialStore.card_color || '#FFFFFF');
        setPointsPerRiyal(initialStore.points_per_riyal || 1.0);
        setStoreLogoUrl(initialStore.logo_url || '');

        const existing = LoyaltyService.getStaffSession(initialStore.id, 'admin', initialStore.slug);
        const hasToken = Boolean(LoyaltyService.getStaffToken(initialStore.id, 'admin', initialStore.slug));
        if (existing && (isSuperAdminSession || hasToken)) {
          setAuthenticatedAdmin(existing);
        } else {
          if (existing && !hasToken) {
            LoyaltyService.clearStaffSession(initialStore.id, 'admin', initialStore.slug);
          }
          setAuthenticatedAdmin(isSuperAdminSession ? buildSuperAdminStaff(initialStore.id) : null);
        }
      } else if (!authenticatedAdmin && isSuperAdminSession) {
        setAuthenticatedAdmin(buildSuperAdminStaff(initialStore.id));
      }
    }
  }, [initialStore, isSuperAdminSession]);

  // Settings & Loyalty Modifier State
  const [storeName, setStoreName] = useState<string>(currentStore?.name || '');
  const [storeSlug, setStoreSlug] = useState<string>(currentStore?.slug || '');
  const [customDomain, setCustomDomain] = useState<string>(currentStore?.custom_domain || '');
  const [managerName, setManagerName] = useState<string>(currentStore?.manager_name || '');
  const [managerContact, setManagerContact] = useState<string>(currentStore?.manager_contact || '');
  const [primaryColor, setPrimaryColor] = useState<string>(currentStore?.primary_color || '#0F172A');
  const [secondaryColor, setSecondaryColor] = useState<string>(currentStore?.secondary_color || '#F59E0B');
  const [themeMode, setThemeMode] = useState<'light' | 'dark' | 'warm_cream' | 'system'>(
    ((currentStore?.theme_mode as any) || 'light')
  );
  const [backgroundColor, setBackgroundColor] = useState<string>(
    currentStore?.background_color || (currentStore?.theme_mode === 'warm_cream' ? '#FAF6F0' : currentStore?.theme_mode === 'dark' ? '#080B11' : '#F8FAFC')
  );
  const [cardColor, setCardColor] = useState<string>(
    currentStore?.card_color || (currentStore?.theme_mode === 'dark' ? '#131A26' : '#FFFFFF')
  );
  const [selectedThemePreset, setSelectedThemePreset] = useState<string>(
    currentStore?.theme_preset || ''
  );
  // 🛡️ Operational Portal Theme Lock: StoreAdmin UI is strictly locked to Radar Pro High-Contrast Dark Slate
  // (themeMode, primaryColor, secondaryColor, backgroundColor, cardColor apply strictly to Customer Portal & Live Simulator)
  const isDarkTheme = true;
  const isWarmTheme = false;
  const [pointsPerRiyal, setPointsPerRiyal] = useState<number>(currentStore?.points_per_riyal || 1.0);
  const [storeLogoUrl, setStoreLogoUrl] = useState<string>(currentStore?.logo_url || '');
  const [logoStats, setLogoStats] = useState<CompressionResult | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);
  
  // 💳 إعدادات بطاقة المحفظة الرقمية ونمط الولاء الموحد (Optimistic UI)
  const [walletPassConfig, setWalletPassConfig] = useState<StoreWalletPassConfig>(() =>
    WalletPassService.getWalletConfig(currentStore)
  );
  const [loyaltyLockStatus, setLoyaltyLockStatus] = useState<{
    is_locked: boolean;
    active_balance_customers: number;
    has_loyalty_events: boolean;
  }>({ is_locked: false, active_balance_customers: 0, has_loyalty_events: false });
  const [loyaltySwitchError, setLoyaltySwitchError] = useState<string | null>(null);
  const [walletPreviewPlatform, setWalletPreviewPlatform] = useState<'apple' | 'google'>('apple');
  const [isSyncingWalletStyles, setIsSyncingWalletStyles] = useState(false);
  const [walletStyleSyncMsg, setWalletStyleSyncMsg] = useState<string | null>(null);
  const walletStylePushTimerRef = useRef<any>(null);
  const currentWalletConfig = walletPassConfig;
  const loyaltyCopy = useMemo(
    () => resolveLoyaltyUnit(currentWalletConfig.loyalty_mode),
    [currentWalletConfig.loyalty_mode]
  );
  const stampsTargetCount = Math.max(2, Number(currentWalletConfig.stamps_target || 6));

  const previewReadableColors = useMemo(
    () =>
      ensureReadablePassColors(
        currentWalletConfig.background_color || store.primary_color || '#110E05',
        currentWalletConfig.foreground_color || '#FFFFFF',
        currentWalletConfig.label_color || store.secondary_color || '#E3B94A'
      ),
    [
      currentWalletConfig.background_color,
      currentWalletConfig.foreground_color,
      currentWalletConfig.label_color,
      store.primary_color,
      store.secondary_color,
    ]
  );

  const previewSampleFilled = Math.min(3, Math.max(1, Math.min(12, stampsTargetCount) - 1));
  const previewStripDataUrl = useMemo(() => {
    if (!loyaltyCopy.isStamps || typeof btoa !== 'function') return null;
    try {
      const target = Math.min(12, Math.max(2, stampsTargetCount));
      const pngBytes = generateStampStripPng({
        width: 750,
        height: 246,
        filled: previewSampleFilled,
        total: target,
        icon: currentWalletConfig.stamps_icon || '☕',
        bgHex: previewReadableColors.bgHex,
        accentHex: previewReadableColors.accentHex,
      });
      let bin = '';
      for (let i = 0; i < pngBytes.length; i++) {
        bin += String.fromCharCode(pngBytes[i]);
      }
      return `data:image/png;base64,${btoa(bin)}`;
    } catch {
      return null;
    }
  }, [
    loyaltyCopy.isStamps,
    stampsTargetCount,
    previewSampleFilled,
    currentWalletConfig.stamps_icon,
    previewReadableColors.bgHex,
    previewReadableColors.accentHex,
  ]);

  const handleBroadcastWalletStyleUpdate = async (silent = false) => {
    if (!store?.id) return;
    if (!silent) setIsSyncingWalletStyles(true);
    try {
      const res = await fetch('/api/wallet/apple-push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store_id: store.id, broadcast: true }),
      }).then((r) => r.json());
      if (!silent) {
        const sent = Number(res?.sent || 0);
        setWalletStyleSyncMsg(
          sent > 0
            ? `تم تحديث التصميم والألوان لـ ${sent} بطاقة محمّلة بنجاح ✅`
            : 'تم حفظ التصميم؛ لا توجد بطاقات Apple Wallet مسجلة بعد لهذا المتجر'
        );
        setTimeout(() => setWalletStyleSyncMsg(null), 5000);
      }
    } catch {
      if (!silent) {
        setWalletStyleSyncMsg('تم الحفظ السحابي، وستصل التغييرات مع أول تحديث للبطاقة');
        setTimeout(() => setWalletStyleSyncMsg(null), 4000);
      }
    } finally {
      if (!silent) setIsSyncingWalletStyles(false);
    }
  };

  // مزامنة حالة البطاقة فقط عند تبديل هوية المتجر لتفادي مسح نقرات التاجر اللحظية
  useEffect(() => {
    if (store?.id) {
      const cfg = WalletPassService.getWalletConfig(store);
      setWalletPassConfig(cfg);
      LoyaltyService.getStoreLoyaltyLockStatus(store.id)
        .then((res) =>
          setLoyaltyLockStatus({
            is_locked: res.is_locked,
            active_balance_customers: res.active_balance_customers,
            has_loyalty_events: res.has_loyalty_events,
          })
        )
        .catch(() => {});
    }
  }, [store?.id]);

  const updateWalletSettings = (partial: Partial<StoreWalletPassConfig>) => {
    const prevConfig = walletPassConfig;
    const isModeSwitch =
      partial.loyalty_mode !== undefined && partial.loyalty_mode !== prevConfig.loyalty_mode;
    if (isModeSwitch && isLoyaltyModeLocked) {
      setLoyaltySwitchError(
        'نمط الولاء مثبّت تلقائياً لحماية أرصدة العملاء. لتغيير النمط يرجى التواصل مع إدارة الوكالة.'
      );
      return;
    }

    setLoyaltySwitchError(null);
    // 1. الاستجابة الفورية (Optimistic UI): تثبيت حالة الزر فوراً في الواجهة
    const updated: StoreWalletPassConfig = {
      ...prevConfig,
      ...partial,
      updated_at: new Date().toISOString(),
    };
    setWalletPassConfig(updated);
    setStore((prev: any) => ({
      ...prev,
      fulfillment_settings: {
        ...(prev?.fulfillment_settings || {}),
        wallet_pass_config: updated,
      },
    }));

    // 2. الحفظ المحلي والمزامنة السحابية المؤجلة مع التراجع التلقائي عند الرفض السيرفري
    WalletPassService.saveWalletConfig(store, partial, prevConfig, (errMsg, revertedCfg) => {
      setWalletPassConfig(revertedCfg);
      setStore((prev: any) => ({
        ...prev,
        fulfillment_settings: {
          ...(prev?.fulfillment_settings || {}),
          wallet_pass_config: revertedCfg,
        },
      }));
      setLoyaltySwitchError(errMsg || 'تعذر تغيير نمط الولاء');
      if (/LOYALTY_MODE_LOCKED|حماية أرصدة|بعد بدء/i.test(errMsg)) {
        setLoyaltyLockStatus((prev) => ({ ...prev, is_locked: true }));
      }
    });

    // 3. تحديث التصميم تلقائياً في بطاقات Apple Wallet المحمّلة بعد 3 ثوانٍ من آخر تعديل بصري
    if (
      partial.background_color !== undefined ||
      partial.label_color !== undefined ||
      partial.foreground_color !== undefined ||
      partial.stamps_target !== undefined ||
      partial.stamps_icon !== undefined ||
      partial.stamps_reward_title !== undefined ||
      partial.lockscreen_message_template !== undefined
    ) {
      if (walletStylePushTimerRef.current) clearTimeout(walletStylePushTimerRef.current);
      walletStylePushTimerRef.current = setTimeout(() => {
        handleBroadcastWalletStyleUpdate(true);
      }, 3000);
    }
  };
  
  const isLoyaltyModeLocked = useMemo(() => {
    if (loyaltyLockStatus.is_locked) return true;
    return customers.some((c) => (c.wallet_balance || 0) > 0 || (c.lifetime_xp || 0) > 0);
  }, [loyaltyLockStatus.is_locked, customers]);

  const activeLoyaltyBalanceCustomersCount = Math.max(
    loyaltyLockStatus.active_balance_customers,
    customers.filter((c) => (c.wallet_balance || 0) > 0 || (c.lifetime_xp || 0) > 0).length
  );

  const normalizeWelcomeGiftForMode = (
    loyaltyMode: string | undefined,
    rawGiftType: string | undefined,
    rawPoints: number | '' | null | undefined
  ): { welcomeGiftType: 'POINTS' | 'STAMPS' | 'OFFER' | 'NONE'; welcomePoints: number | '' } => {
    const mode = String(loyaltyMode || 'points').toLowerCase() === 'stamps' ? 'stamps' : 'points';
    const upperType = String(rawGiftType || (mode === 'stamps' ? 'STAMPS' : 'POINTS')).toUpperCase();
    let giftType: 'POINTS' | 'STAMPS' | 'OFFER' | 'NONE' =
      upperType === 'POINTS' || upperType === 'STAMPS' || upperType === 'OFFER' || upperType === 'NONE'
        ? upperType
        : mode === 'stamps'
        ? 'STAMPS'
        : 'POINTS';

    if (mode === 'stamps' && giftType === 'POINTS') giftType = 'STAMPS';
    if (mode !== 'stamps' && giftType === 'STAMPS') giftType = 'POINTS';

    if (giftType === 'STAMPS') {
      const numericPts = rawPoints === '' || rawPoints === null || rawPoints === undefined ? 1 : Number(rawPoints);
      const bounded = Number.isFinite(numericPts) && numericPts >= 1 && numericPts <= 3 ? Math.floor(numericPts) : 1;
      return { welcomeGiftType: 'STAMPS', welcomePoints: bounded };
    }
    if (giftType === 'POINTS') {
      if (rawPoints === '') return { welcomeGiftType: 'POINTS', welcomePoints: '' };
      const numericPts = rawPoints === null || rawPoints === undefined ? 50 : Number(rawPoints);
      const safePts =
        upperType === 'STAMPS' && (!Number.isFinite(numericPts) || numericPts <= 3)
          ? 50
          : Math.max(0, Number.isFinite(numericPts) ? numericPts : 50);
      return { welcomeGiftType: 'POINTS', welcomePoints: safePts };
    }
    return { welcomeGiftType: giftType, welcomePoints: 0 };
  };

  // Welcome Gift Settings State
  const initialWelcomeState = normalizeWelcomeGiftForMode(
    currentWalletConfig.loyalty_mode,
    currentStore?.welcome_gift_type,
    currentStore?.welcome_points
  );
  const [welcomeGiftType, setWelcomeGiftType] = useState<'POINTS' | 'STAMPS' | 'OFFER' | 'NONE'>(
    initialWelcomeState.welcomeGiftType
  );
  const [welcomePoints, setWelcomePoints] = useState<number | ''>(
    initialWelcomeState.welcomePoints
  );
  const [welcomeOfferTitle, setWelcomeOfferTitle] = useState<string>(
    currentStore?.welcome_offer_title || ''
  );
  const [adminPinCode, setAdminPinCode] = useState<string>(currentStore?.admin_pin || '');
  const [credPhone, setCredPhone] = useState<string>(currentStore?.manager_contact || '');
  const [credCurrentPin, setCredCurrentPin] = useState<string>('');
  const [credNewPin, setCredNewPin] = useState<string>('');
  const [credConfirmPin, setCredConfirmPin] = useState<string>('');
  const [showCredCurrentPin, setShowCredCurrentPin] = useState(false);
  const [showCredNewPin, setShowCredNewPin] = useState(false);
  const [showCredConfirmPin, setShowCredConfirmPin] = useState(false);
  const [isSavingCreds, setIsSavingCreds] = useState(false);
  const [credError, setCredError] = useState<string | null>(null);
  const [credSuccess, setCredSuccess] = useState<string | null>(null);
  const [maxCashierInvoiceAmount, setMaxCashierInvoiceAmount] = useState<number | ''>(
    currentStore?.max_cashier_invoice_amount ?? 500
  );

  // 🛍️ Smart Catalog, Menu & Fulfillment State (Zeroed Initial Inputs)
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([]);
  const [catalogSearchQuery, setCatalogSearchQuery] = useState('');
  const [catalogCategoryFilter, setCatalogCategoryFilter] = useState('ALL');
  const [catalogChannelFilter, setCatalogChannelFilter] = useState<'all' | 'pos_only' | 'web_only'>('all');
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [isServiceModalOpen, setIsServiceModalOpen] = useState(false);
  const [isAiMenuBuilderOpen, setIsAiMenuBuilderOpen] = useState(false);
  const [showInlineCatAdder, setShowInlineCatAdder] = useState(false);
  const [inlineCatNameInput, setInlineCatNameInput] = useState('');
  const [editingCatalogItem, setEditingCatalogItem] = useState<CatalogItem | null>(null);
  const [catNameInput, setCatNameInput] = useState('');
  const [catDescInput, setCatDescInput] = useState('');
  const [catCategoryInput, setCatCategoryInput] = useState('');
  const [catPriceInput, setCatPriceInput] = useState<number | ''>('');
  const [catItemTypeInput, setCatItemTypeInput] = useState<'product' | 'service'>('product');
  const [catDurationInput, setCatDurationInput] = useState<number | ''>(30);
  const [catImageUrlInput, setCatImageUrlInput] = useState('');
  const [catModifierGroups, setCatModifierGroups] = useState<CatalogModifierGroup[]>([]);
  const [catIsAvailable, setCatIsAvailable] = useState(true);
  const [catShowInPos, setCatShowInPos] = useState(true);
  const [catShowInWeb, setCatShowInWeb] = useState(true);
  const [catalogActionSuccess, setCatalogActionSuccess] = useState<string | null>(null);
  const [catalogActionError, setCatalogActionError] = useState<string | null>(null);
  const [isCatImageCompressing, setIsCatImageCompressing] = useState(false);
  const catFileInputRef = useRef<HTMLInputElement | null>(null);

  // 💇‍♂️ Services & Specialists State
  const [specialists, setSpecialists] = useState<StoreSpecialist[]>([]);
  const [isSpecialistModalOpen, setIsSpecialistModalOpen] = useState(false);
  const [editingSpecialist, setEditingSpecialist] = useState<StoreSpecialist | null>(null);
  const [specNameInput, setSpecNameInput] = useState('');
  const [specSpecialtyInput, setSpecSpecialtyInput] = useState('');
  const [specBranchIdInput, setSpecBranchIdInput] = useState<string>(''); // فرع المختص
  const [specPhoneInput, setSpecPhoneInput] = useState('');
  const [specAvatarUrlInput, setSpecAvatarUrlInput] = useState('');
  const [specCategoriesInput, setSpecCategoriesInput] = useState<string[]>(['ALL']);
  const [isSpecImageCompressing, setIsSpecImageCompressing] = useState(false);
  const specFileInputRef = useRef<HTMLInputElement | null>(null);
  const [specWorkingDays, setSpecWorkingDays] = useState<string[]>(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Sat']);
  const [specStartTime, setSpecStartTime] = useState('10:00');
  const [specEndTime, setSpecEndTime] = useState('22:00');
  const [specialistActionSuccess, setSpecialistActionSuccess] = useState<string | null>(null);
  const [specialistActionError, setSpecialistActionError] = useState<string | null>(null);
  const [specialistBranchFilter, setSpecialistBranchFilter] = useState<string>('ALL');
  const [servicesSubTab, setServicesSubTab] = useState<'services' | 'specialists' | 'bookings'>('services');

  // 🏷️ Global Categories & Modifiers Library State
  const [globalCategories, setGlobalCategories] = useState<GlobalCategory[]>([]);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<GlobalCategory | null>(null);
  const [categoryNameInput, setCategoryNameInput] = useState('');
  const [categoryTypeInput, setCategoryTypeInput] = useState<'product' | 'service'>('product');
  const [categoryActionSuccess, setCategoryActionSuccess] = useState<string | null>(null);

  const [globalModifierGroups, setGlobalModifierGroups] = useState<GlobalModifierGroup[]>([]);
  const [isModifierGroupModalOpen, setIsModifierGroupModalOpen] = useState(false);
  const [editingModifierGroup, setEditingModifierGroup] = useState<GlobalModifierGroup | null>(null);
  const [modGroupNameInput, setModGroupNameInput] = useState('');
  const [modGroupTagInput, setModGroupTagInput] = useState('');
  const [modGroupRequired, setModGroupRequired] = useState(false);
  const [modGroupAllowMultiple, setModGroupAllowMultiple] = useState(true);
  const [modGroupOptions, setModGroupOptions] = useState<CatalogModifierOption[]>([]);
  const [modifierActionSuccess, setModifierActionSuccess] = useState<string | null>(null);
  const [modifiersSubTab, setModifiersSubTab] = useState<'categories' | 'modifiers'>('categories');

  // 📅 Service Bookings State
  const [bookings, setBookings] = useState<ServiceBooking[]>([]);
  const [bookingStatusFilter, setBookingStatusFilter] = useState<'ALL' | 'confirmed' | 'completed' | 'cancelled' | 'no_show'>('ALL');
  const [bookingBranchFilter, setBookingBranchFilter] = useState<string>('ALL');
  const [bookingSearchQuery, setBookingSearchQuery] = useState('');
  const [bookingActionSuccess, setBookingActionSuccess] = useState<string | null>(null);
  const [statusNotifyBooking, setStatusNotifyBooking] = useState<{
    booking: ServiceBooking;
    newStatus: 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'no_show';
  } | null>(null);

  // Fulfillment & Ordering Configuration State
  const [catalogEnabled, setCatalogEnabled] = useState(currentStore?.catalog_enabled ?? true);
  const [allowDineIn, setAllowDineIn] = useState(currentStore?.fulfillment_settings?.allow_dine_in ?? true);
  const [allowTakeaway, setAllowTakeaway] = useState(currentStore?.fulfillment_settings?.allow_takeaway ?? true);
  const [allowDelivery, setAllowDelivery] = useState(currentStore?.fulfillment_settings?.allow_delivery ?? true);
  const [deliveryFee, setDeliveryFee] = useState<number | ''>(currentStore?.fulfillment_settings?.delivery_fee ?? 15);
  const [allowServiceBooking, setAllowServiceBooking] = useState(currentStore?.fulfillment_settings?.allow_service_booking ?? true);
  const [bookingConfirmationMode, setBookingConfirmationMode] = useState<'auto' | 'manual'>(currentStore?.fulfillment_settings?.booking_confirmation_mode || 'manual');
  const [enablePosWhatsappReceipt, setEnablePosWhatsappReceipt] = useState(currentStore?.enable_pos_whatsapp_receipt !== false);

  // 💳 App Payment Policies State (Online Payment vs Pay At Store)
  const [onlinePaymentEnabled, setOnlinePaymentEnabled] = useState(currentStore?.fulfillment_settings?.online_payment_enabled !== false);
  const [ordersPaymentPolicy, setOrdersPaymentPolicy] = useState<'both' | 'online_only' | 'pay_at_store_only'>(currentStore?.fulfillment_settings?.orders_payment_policy || 'both');
  const [bookingsPaymentPolicy, setBookingsPaymentPolicy] = useState<'both' | 'online_only' | 'pay_at_store_only'>(currentStore?.fulfillment_settings?.bookings_payment_policy || 'both');

  // 💳 Unified Payment Channels State (Online In-App Gateway & Cashier SoftPOS)
  const [paymentConfig, setPaymentConfig] = useState<StorePaymentConfig>(() => {
    return currentStore?.fulfillment_settings?.payment_config || {
      online_enabled: currentStore?.fulfillment_settings?.online_payment_enabled !== false,
      online_provider: 'sandbox',
      online_mode: 'sandbox',
      online_public_key: '',
      online_secret_key: '',
      softpos_enabled: false,
      softpos_provider: 'nearpay',
      softpos_mode: 'sandbox',
      softpos_api_key: '',
      softpos_terminal_id: '',
      allow_cash: true,
      allow_external_pos: true,
    };
  });
  const [softposTestModalOpen, setSoftposTestModalOpen] = useState(false);
  const [softposTestStatus, setSoftposTestStatus] = useState<'idle' | 'scanning' | 'processing' | 'approved'>('idle');
  const [softposAuthCode, setSoftposAuthCode] = useState<string | null>(null);

  // 🎛️ Module Toggles State (SaaS Architecture)
  const [enableOrders, setEnableOrders] = useState(currentStore?.enable_orders !== false);
  const [enableBookings, setEnableBookings] = useState(currentStore?.enable_bookings !== false);
  const [enableLoyalty, setEnableLoyalty] = useState(currentStore?.enable_loyalty !== false);
  const [enablePos, setEnablePos] = useState(currentStore?.enable_pos !== false);
  const [enableKds, setEnableKds] = useState(currentStore?.enable_kds !== false);
  const [enableDrivers, setEnableDrivers] = useState(currentStore?.enable_drivers !== false);
  const [enableInventory, setEnableInventory] = useState(currentStore?.enable_inventory !== false);
  const [moduleToggleError, setModuleToggleError] = useState<string | null>(null);
  const [moduleToggleSuccess, setModuleToggleSuccess] = useState<string | null>(null);
  const [isTogglingModule, setIsTogglingModule] = useState<string | null>(null);

  // 🎮 حالات إرسال وتفعيل لعبة مخصصة لعميل واحد أو مجموعة عملاء
  const [dispatchGameType, setDispatchGameType] = useState<'spin_wheel' | 'scratch_card'>('spin_wheel');
  const [dispatchTargetMode, setDispatchTargetMode] = useState<'selected' | 'all'>('selected');
  const [dispatchSelectedCustomerIds, setDispatchSelectedCustomerIds] = useState<string[]>([]);
  const [dispatchManualPhone, setDispatchManualPhone] = useState('');
  const [dispatchCampaignTitle, setDispatchCampaignTitle] = useState('هدية خاصة لك من المتجر: جرب حظك الآن! 🎁');
  const [dispatchRewardLabel, setDispatchRewardLabel] = useState('');
  const [dispatchCustomerSearch, setDispatchCustomerSearch] = useState('');
  const [isDispatchingGame, setIsDispatchingGame] = useState(false);
  const [dispatchFeedback, setDispatchFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const s = store || currentStore;
    if (s) {
      setEnableOrders(s.enable_orders !== false);
      setEnableBookings(s.enable_bookings !== false);
      setEnableLoyalty(s.enable_loyalty !== false);
      setEnablePos(s.enable_pos !== false);
      setEnableKds(s.enable_kds !== false);
      setEnableDrivers(s.enable_drivers !== false);
      setEnableInventory(s.enable_inventory !== false);
    }
  }, [
    store?.id,
    currentStore?.id,
    store?.enable_orders,
    store?.enable_bookings,
    store?.enable_loyalty,
    store?.enable_pos,
    store?.enable_kds,
    store?.enable_drivers,
    store?.enable_inventory,
    store?.owner_enable_orders,
    store?.owner_enable_bookings,
    store?.owner_enable_loyalty,
    store?.owner_enable_pos,
    store?.owner_enable_kds,
    store?.owner_enable_drivers,
    store?.owner_enable_inventory,
  ]);

  type SaaSModuleKey = 'orders' | 'bookings' | 'loyalty' | 'pos' | 'kds' | 'drivers' | 'inventory';

  const handleToggleModule = async (module: SaaSModuleKey, targetVal: boolean) => {
    setModuleToggleError(null);
    setModuleToggleSuccess(null);

    const s = store || currentStore;
    const isOwnerLocked =
      module === 'orders' ? s?.owner_enable_orders === false :
      module === 'bookings' ? s?.owner_enable_bookings === false :
      module === 'loyalty' ? s?.owner_enable_loyalty === false :
      module === 'pos' ? s?.owner_enable_pos === false :
      module === 'kds' ? s?.owner_enable_kds === false :
      module === 'drivers' ? s?.owner_enable_drivers === false :
      module === 'inventory' ? s?.owner_enable_inventory === false : false;

    if (isOwnerLocked) {
      setModuleToggleError('هذا الموديول غير مشمول في باقة متجرك الحالية 🔒 يرجى التواصل مع إدارة المنصة للترقية.');
      return;
    }

    // شرط القيد الإلزامي: منع إيقاف كافة الخدمات الرئيسية دفعة واحدة
    const nextOrders = module === 'orders' ? targetVal : enableOrders;
    const nextBookings = module === 'bookings' ? targetVal : enableBookings;
    const nextLoyalty = module === 'loyalty' ? targetVal : enableLoyalty;

    const effOrders = (s?.owner_enable_orders !== false) && nextOrders;
    const effBookings = (s?.owner_enable_bookings !== false) && nextBookings;
    const effLoyalty = (s?.owner_enable_loyalty !== false) && nextLoyalty;

    if (!effOrders && !effBookings && !effLoyalty) {
      setModuleToggleError('⚠️ لا يمكن إيقاف كافة الخدمات الرئيسية دفعة واحدة. يجب أن يبقى موديول واحد نشطاً على الأقل لضمان عمل المتجر لعملائك.');
      return;
    }

    setIsTogglingModule(module);
    if (module === 'orders') setEnableOrders(targetVal);
    if (module === 'bookings') setEnableBookings(targetVal);
    if (module === 'loyalty') setEnableLoyalty(targetVal);
    if (module === 'pos') setEnablePos(targetVal);
    if (module === 'kds') setEnableKds(targetVal);
    if (module === 'drivers') setEnableDrivers(targetVal);
    if (module === 'inventory') setEnableInventory(targetVal);

    try {
      const updates: Partial<Store> = {};
      if (module === 'orders') updates.enable_orders = targetVal;
      if (module === 'bookings') updates.enable_bookings = targetVal;
      if (module === 'loyalty') updates.enable_loyalty = targetVal;
      if (module === 'pos') updates.enable_pos = targetVal;
      if (module === 'kds') updates.enable_kds = targetVal;
      if (module === 'drivers') updates.enable_drivers = targetVal;
      if (module === 'inventory') updates.enable_inventory = targetVal;

      const targetStoreId = store?.id || currentStore?.id;
      const updated = await LoyaltyService.updateStoreSettings(targetStoreId, updates);
      setStore(updated);
      const modNames: Record<SaaSModuleKey, string> = {
        orders: 'الطلبات والمنيو',
        bookings: 'الحجوزات والمواعيد',
        loyalty: 'برنامج الولاء والمكافآت',
        pos: 'الكاشير ونقاط البيع POS',
        kds: 'شاشة المطبخ KDS',
        drivers: 'أسطول السائقين والتوصيل',
        inventory: 'المخزون والوصفات الذكية',
      };
      setModuleToggleSuccess(`تم ${targetVal ? 'تفعيل' : 'إيقاف'} موديول ${modNames[module]} بنجاح ${targetVal ? '✅' : '⏸️'}`);
      setTimeout(() => setModuleToggleSuccess(null), 3500);
    } catch (err: any) {
      setModuleToggleError(err?.message || 'حدث خطأ أثناء حفظ الإعدادات');
      if (module === 'orders') setEnableOrders(!targetVal);
      if (module === 'bookings') setEnableBookings(!targetVal);
      if (module === 'loyalty') setEnableLoyalty(!targetVal);
      if (module === 'pos') setEnablePos(!targetVal);
      if (module === 'kds') setEnableKds(!targetVal);
      if (module === 'drivers') setEnableDrivers(!targetVal);
      if (module === 'inventory') setEnableInventory(!targetVal);
    } finally {
      setIsTogglingModule(null);
    }
  };

  // 💳 Instant Auto-Save for Fulfillment & Payment Policies
  const [isSavingPaymentPolicy, setIsSavingPaymentPolicy] = useState(false);
  const [paymentPolicyStatus, setPaymentPolicyStatus] = useState<string | null>(null);

  const handleInstantSavePaymentPolicy = async (overrides?: Partial<StoreFulfillmentSettings>) => {
    const targetStoreId = store?.id || currentStore?.id;
    if (!targetStoreId || isSavingPaymentPolicy) return;
    setIsSavingPaymentPolicy(true);
    setPaymentPolicyStatus('جاري الحفظ والتطبيق...');

    const nextOnline = overrides?.online_payment_enabled !== undefined ? overrides.online_payment_enabled : onlinePaymentEnabled;
    const nextOrders = overrides?.orders_payment_policy || ordersPaymentPolicy;
    const nextBookings = overrides?.bookings_payment_policy || bookingsPaymentPolicy;
    const nextDineIn = overrides?.allow_dine_in !== undefined ? overrides.allow_dine_in : allowDineIn;
    const nextTakeaway = overrides?.allow_takeaway !== undefined ? overrides.allow_takeaway : allowTakeaway;
    const nextDelivery = overrides?.allow_delivery !== undefined ? overrides.allow_delivery : allowDelivery;
    const nextDeliveryFee = overrides?.delivery_fee !== undefined ? overrides.delivery_fee : (deliveryFee === '' ? 0 : Number(deliveryFee));
    const nextServiceBooking = overrides?.allow_service_booking !== undefined ? overrides.allow_service_booking : allowServiceBooking;
    const nextBookingConfirmationMode = overrides?.booking_confirmation_mode !== undefined ? overrides.booking_confirmation_mode : bookingConfirmationMode;
    const nextPaymentConfig = overrides?.payment_config || paymentConfig;

    try {
      const newSettings: StoreFulfillmentSettings = {
        allow_dine_in: nextDineIn,
        allow_takeaway: nextTakeaway,
        allow_delivery: nextDelivery,
        delivery_fee: Number(nextDeliveryFee) >= 0 ? Number(nextDeliveryFee) : 15,
        allow_service_booking: nextServiceBooking,
        booking_notice_minutes: 30,
        booking_confirmation_mode: nextBookingConfirmationMode,
        online_payment_enabled: nextOnline,
        orders_payment_policy: nextOrders,
        bookings_payment_policy: nextBookings,
        payment_config: nextPaymentConfig,
      };

      const updated = await LoyaltyService.updateStoreSettings(targetStoreId, {
        fulfillment_settings: newSettings,
      });

      if (updated) {
        setStore(updated);
      }
      LoyaltyEvents.emit({ type: 'STORE_UPDATED', storeId: targetStoreId });
      setPaymentPolicyStatus('⚡ تم حفظ وتطبيق إعدادات الدفع فوراً على المتجر وتطبيق العميل والكاشير!');
      setTimeout(() => setPaymentPolicyStatus(null), 4000);
    } catch (e: any) {
      console.error('Failed to auto-save payment policy', e);
      setPaymentPolicyStatus('⚠️ تعذر الحفظ الفوري، يرجى إعادة المحاولة.');
      setTimeout(() => setPaymentPolicyStatus(null), 4000);
    } finally {
      setIsSavingPaymentPolicy(false);
    }
  };

  // Edit Staff PIN Modal State
  const [isEditStaffPinModalOpen, setIsEditStaffPinModalOpen] = useState(false);
  const [editingStaffForPin, setEditingStaffForPin] = useState<StoreStaff | null>(null);
  const [editStaffPinValue, setEditStaffPinValue] = useState('');

  // WhatsApp Meta Embedded Signup & Cloud API Settings State
  const [whatsappProvider, setWhatsappProvider] = useState<'direct' | 'meta' | 'qr'>('direct');
  const [waQrCodeData, setWaQrCodeData] = useState<string | null>(null);
  const [waQrStatus, setWaQrStatus] = useState<string | null>(null);
  const [metaPhoneNumberId, setMetaPhoneNumberId] = useState('');
  const [metaWabaId, setMetaWabaId] = useState('');
  const [metaAccessToken, setMetaAccessToken] = useState('');
  const [metaSavedMessage, setMetaSavedMessage] = useState<string | null>(null);

  // Slider Showcase Images State
  const [sliderImages, setSliderImages] = useState<StoreBanner[]>(() => {
    const raw = currentStore?.slider_images;
    if (Array.isArray(raw)) return raw.filter((s) => s && s.image_url);
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((s: any) => s && s.image_url);
      } catch {
        return [];
      }
    }
    return [];
  });
  const [newSlideImageUrl, setNewSlideImageUrl] = useState('');
  const [newSlideTitle, setNewSlideTitle] = useState('');
  const [newSlideQuote, setNewSlideQuote] = useState('');
  const [newSlideBadge, setNewSlideBadge] = useState('');
  const [isSlideCompressing, setIsSlideCompressing] = useState(false);
  const slideFileInputRef = useRef<HTMLInputElement | null>(null);

  const [updatingSettings, setUpdatingSettings] = useState(false);
  const [settingsSavedMessage, setSettingsSavedMessage] = useState<string | null>(null);
  const [allPlans, setAllPlans] = useState<BillingPlan[]>(() => LoyaltyService.getAllSubscriptionPlansSync());
  const [platformPaymentConfig, setPlatformPaymentConfig] = useState<PlatformPaymentConfig | null>(null);

  // 🗓️ استنتاج دورة الفوترة الفعلية للمتجر (سنوي إذا كان متبقياً أكثر من 60 يوماً أو كان مدفوعاً سنوياً)
  const isStoreAnnual = useMemo(() => {
    if ((store as any)?.subscription_duration_months >= 12) return true;
    if (!store?.subscription_end_date) return false;
    const startMs = store.subscription_start_date ? new Date(store.subscription_start_date).getTime() : Date.now();
    const endMs = new Date(store.subscription_end_date).getTime();
    const totalDays = Math.round((endMs - startMs) / 86400000);
    if (totalDays > 60) return true;
    const daysLeft = Math.round((endMs - Date.now()) / 86400000);
    return daysLeft > 60;
  }, [store?.subscription_start_date, store?.subscription_end_date]);

  const [merchantBillingCycle, setMerchantBillingCycle] = useState<'MONTHLY' | 'YEARLY'>(() => (isStoreAnnual ? 'YEARLY' : 'MONTHLY'));

  useEffect(() => {
    if (isStoreAnnual) {
      setMerchantBillingCycle('YEARLY');
    }
  }, [isStoreAnnual]);

  useEffect(() => {
    const active = allPlans.filter((p) => p.active !== false);
    if (active.length > 0 && !active.some((p) => Number(p.monthly_amount || 0) > 0)) {
      setMerchantBillingCycle('YEARLY');
    }
  }, [allPlans]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Tier Management State
  const [isTierModalOpen, setIsTierModalOpen] = useState(false);
  const [editingTier, setEditingTier] = useState<Tier | null>(null);
  const [tierNameInput, setTierNameInput] = useState('');
  const [tierXpInput, setTierXpInput] = useState<number | ''>(0);
  const [tierBadgeColorInput, setTierBadgeColorInput] = useState('#F59E0B');
  const [tierActionSuccess, setTierActionSuccess] = useState<string | null>(null);

  // Privileges & Coupons Management State
  const [isPrivilegeModalOpen, setIsPrivilegeModalOpen] = useState(false);
  const [editingPrivilege, setEditingPrivilege] = useState<Privilege | null>(null);
  const [privTitleInput, setPrivTitleInput] = useState('');
  const [privDescInput, setPrivDescInput] = useState('');
  const [privRequiredTierId, setPrivRequiredTierId] = useState('');
  const [privCostPoints, setPrivCostPoints] = useState<number | ''>(50);
  const [privQuantityLimit, setPrivQuantityLimit] = useState<number | ''>(50);
  const [privPerCustomerLimit, setPrivPerCustomerLimit] = useState<number | ''>(1);
  const [privStartTime, setPrivStartTime] = useState('');
  const [privEndTime, setPrivEndTime] = useState('');
  const [privImageUrl, setPrivImageUrl] = useState('');
  const [privLogoStats, setPrivLogoStats] = useState<CompressionResult | null>(null);
  const [isPrivCompressing, setIsPrivCompressing] = useState(false);
  const privFileInputRef = useRef<HTMLInputElement | null>(null);
  const [privIsActive, setPrivIsActive] = useState(true);
  const [privIsHidden, setPrivIsHidden] = useState(false);
  const [privActionSuccess, setPrivActionSuccess] = useState<string | null>(null);
  const [privFormError, setPrivFormError] = useState<string | null>(null);
  const [isSavingPrivilege, setIsSavingPrivilege] = useState(false);

  // Customer CRM State
  const [customerSearchQuery, setCustomerSearchQuery] = useState('');
  const [customerTierFilter, setCustomerTierFilter] = useState('ALL');
  const [isAdjustPointsOpen, setIsAdjustPointsOpen] = useState(false);
  const [selectedCustomerForAdjust, setSelectedCustomerForAdjust] = useState<Customer | null>(null);
  const [adjustPointsDelta, setAdjustPointsDelta] = useState<number | ''>(0);
  const [adjustPointsReason, setAdjustPointsReason] = useState('مكافأة ولاء خاصة');
  const [adjustPointsError, setAdjustPointsError] = useState<string | null>(null);
  const [isAdjustingPoints, setIsAdjustingPoints] = useState(false);
  const [isEditCustomerOpen, setIsEditCustomerOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [editCustomerName, setEditCustomerName] = useState('');
  const [editCustomerPhone, setEditCustomerPhone] = useState('');
  const [editCustomerSpecialDate, setEditCustomerSpecialDate] = useState('');
  const [editCustomerSpecialDateType, setEditCustomerSpecialDateType] = useState('');
  const [editSpecialDatePolicy, setEditSpecialDatePolicy] = useState<'auto' | 'defer_next_year' | 'allow_current_year'>('auto');
  const [isMarkingSpecialGift, setIsMarkingSpecialGift] = useState(false);
  const [customerActionSuccess, setCustomerActionSuccess] = useState<string | null>(null);

  // Customer In-App & Lock-Screen Notification Modal State
  const [isCustomerNotificationOpen, setIsCustomerNotificationOpen] = useState(false);
  const [selectedCustomerForNotification, setSelectedCustomerForNotification] = useState<Customer | null>(null);
  const [isCustomerBroadcastMode, setIsCustomerBroadcastMode] = useState(false);
  const [customerNotifTitle, setCustomerNotifTitle] = useState('');
  const [customerNotifBody, setCustomerNotifBody] = useState('');
  const [customerNotifSound, setCustomerNotifSound] = useState<'notification' | 'commission' | 'redeem' | 'success'>('notification');
  const [markNotifAsSpecialClaimed, setMarkNotifAsSpecialClaimed] = useState(false);
  const [isSendingCustomerNotif, setIsSendingCustomerNotif] = useState(false);

  // Add Staff Modal State & Limits
  const [isAddStaffOpen, setIsAddStaffOpen] = useState(false);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffPhone, setNewStaffPhone] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<'cashier' | 'admin'>('cashier');
  const [newStaffPin, setNewStaffPin] = useState('');
  const [showNewStaffPin, setShowNewStaffPin] = useState(false);
  const [newStaffBranchId, setNewStaffBranchId] = useState<string>('');
  const [showEditStaffPin, setShowEditStaffPin] = useState(false);
  const [newStaffCanManual, setNewStaffCanManual] = useState(false); // مسح إجباري بالكاميرا افتراضياً
  const [isAddingStaff, setIsAddingStaff] = useState(false);
  const [addStaffError, setAddStaffError] = useState<string | null>(null);
  const [staffActionSuccess, setStaffActionSuccess] = useState<string | null>(null);
  const [copiedLinkKey, setCopiedLinkKey] = useState<string | null>(null);

  // 1️⃣ Cashier Paywall State (Billing & Limits)
  const [isCashierPaywallOpen, setIsCashierPaywallOpen] = useState(false);
  const [isProcessingUpgrade, setIsProcessingUpgrade] = useState(false);

  // 2️⃣ Staff RBAC Security Warning Dialog State
  const [securityWarningStaff, setSecurityWarningStaff] = useState<StoreStaff | null>(null);

  // 3️⃣ WhatsApp Quota Exhaustion & Radar State
  const [isQuotaExhaustedModalOpen, setIsQuotaExhaustedModalOpen] = useState(false);
  const [quotaExhaustedMessage, setQuotaExhaustedMessage] = useState('');

  // 4️⃣ Central Operations Ledger (سجل العمليات والكوبونات) Filter State
  const [logFilter, setLogFilter] = useState<'all' | 'manual' | 'qr_scan'>('all');
  const [logActionFilter, setLogActionFilter] = useState<'ALL' | 'PURCHASE' | 'REDEEM' | 'ADJUSTMENT' | 'SERVICE_BOOKING'>('ALL');
  const [logStaffFilter, setLogStaffFilter] = useState<string>('ALL');
  const [logBranchFilter, setLogBranchFilter] = useState<string>('ALL');
  const [logDateFilter, setLogDateFilter] = useState<'TODAY' | '7DAYS' | '30DAYS' | 'ALL'>('ALL');
  const [logSearchQuery, setLogSearchQuery] = useState<string>('');

  // 4️⃣-B Coupons Ledger Filter State
  const [couponBranchFilter, setCouponBranchFilter] = useState<string>('ALL');
  const [couponStatusFilter, setCouponStatusFilter] = useState<'ALL' | 'ACTIVE' | 'USED'>('ALL');
  const [couponSearchQuery, setCouponSearchQuery] = useState<string>('');

  // 5️⃣ SaaS Subscription & Invoices State
  const [invoices, setInvoices] = useState<StoreInvoice[]>([]);
  const [subscriptionInfo, setSubscriptionInfo] = useState<{
    status: StoreSubscriptionStatus;
    daysLeft: number;
    subscriptionEndDate: string;
    trialEndDate: string;
    isSuspended: boolean;
    requiresSetup: boolean;
    requiresRenewal: boolean;
    renewalAmount: number;
    inGracePeriod?: boolean;
    graceDaysLeft?: number;
    graceEndsAt?: string;
  } | null>(null);
  const [isPayingSetup, setIsPayingSetup] = useState(false);
  const [isPayingRenewal, setIsPayingRenewal] = useState(false);
  const [isUpgradingPlanId, setIsUpgradingPlanId] = useState<string | null>(null);
  const [upgradeSuccessMessage, setUpgradeSuccessMessage] = useState<string | null>(null);
  const [selectedPaymentGateway, setSelectedPaymentGateway] = useState<'moyasar' | 'tap' | 'sandbox'>('moyasar');
  const [paymentSuccessModal, setPaymentSuccessModal] = useState<StoreInvoice | null>(null);
  const [isSimulatingState, setIsSimulatingState] = useState(false);
  const [simulationNotice, setSimulationNotice] = useState<string | null>(null);
  const [sandboxPaymentConfig, setSandboxPaymentConfig] = useState<{
    isOpen: boolean;
    title: string;
    itemDescription: string;
    amount: number;
    invoiceType: 'setup' | 'renewal' | 'upgrade';
    planId?: string;
    billingCycle?: 'MONTHLY' | 'YEARLY';
  } | null>(null);
  const [upgradeBreakdownModal, setUpgradeBreakdownModal] = useState<{
    isOpen: boolean;
    plan: BillingPlan;
    targetCycle: 'MONTHLY' | 'YEARLY';
    originalPrice: number;
    unusedCredit: number;
    netBeforeVat: number;
    vatAmount: number;
    netAmount: number;
    remainingDays: number;
    hasDiscount: boolean;
  } | null>(null);

  // 🏢 Branch Resolver Helpers for Central Ledgers (Operations, Bookings, Coupons)
  const resolveLogBranch = (log: AuditLog): { id: string | null; name: string; isFallback: boolean } => {
    if (log.branch_id) {
      const match = branches.find((b) => b.id === log.branch_id);
      if (match) return { id: match.id, name: match.name, isFallback: false };
    }
    if (log.metadata?.branch_id) {
      const match = branches.find((b) => b.id === log.metadata.branch_id);
      if (match) return { id: match.id, name: match.name, isFallback: false };
    }
    if (log.branch_name) {
      return { id: log.branch_id || null, name: log.branch_name, isFallback: false };
    }
    if (log.metadata?.branch_name) {
      return { id: log.metadata?.branch_id || null, name: log.metadata.branch_name, isFallback: false };
    }
    if (log.staff_id || log.metadata?.cashier_name) {
      const st = staffList.find(
        (s) => s.id === log.staff_id || (log.metadata?.cashier_name && s.name === log.metadata.cashier_name)
      );
      if (st?.branch_id) {
        const match = branches.find((b) => b.id === st.branch_id);
        if (match) return { id: match.id, name: match.name, isFallback: false };
      }
    }
    if (log.metadata?.booking_id) {
      const bk = bookings.find((b) => b.id === log.metadata?.booking_id);
      if (bk?.branch_id) {
        const match = branches.find((b) => b.id === bk.branch_id);
        if (match) return { id: match.id, name: match.name, isFallback: false };
      }
    }
    const mainBranch = branches.find((b) => b.is_main) || branches[0];
    if (mainBranch) return { id: mainBranch.id, name: mainBranch.name, isFallback: true };
    return { id: null, name: 'الفرع الرئيسي', isFallback: true };
  };

  const resolveCouponBranch = (coupon: CustomerCoupon): { id: string | null; name: string } => {
    if (coupon.branch_id) {
      const match = branches.find((b) => b.id === coupon.branch_id);
      if (match) return { id: match.id, name: match.name };
    }
    if (coupon.branch_name) return { id: coupon.branch_id || null, name: coupon.branch_name };
    if (coupon.redeemed_by_staff_id) {
      const st = staffList.find((s) => s.id === coupon.redeemed_by_staff_id);
      if (st?.branch_id) {
        const match = branches.find((b) => b.id === st.branch_id);
        if (match) return { id: match.id, name: match.name };
      }
    }
    const mainBranch = branches.find((b) => b.is_main) || branches[0];
    if (mainBranch) return { id: mainBranch.id, name: mainBranch.name };
    return { id: null, name: 'الفرع الرئيسي' };
  };

  const resolveBookingBranch = (bk: ServiceBooking): { id: string | null; name: string } => {
    if (bk.branch_id) {
      const match = branches.find((b) => b.id === bk.branch_id);
      if (match) return { id: match.id, name: match.name };
    }
    if (bk.specialist_id) {
      const spec = specialists.find((s) => s.id === bk.specialist_id);
      if (spec) {
        if (spec.branch_id || spec.branch_name) {
          const match = branches.find((b) => b.id === spec.branch_id || b.name === spec.branch_name || b.name === spec.branch_id);
          if (match) return { id: match.id, name: match.name };
          if (spec.branch_name) return { id: spec.branch_id || null, name: spec.branch_name };
        }
      }
    }
    const mainBranch = branches.find((b) => b.is_main) || branches[0];
    if (mainBranch) return { id: mainBranch.id, name: mainBranch.name };
    return { id: null, name: 'الفرع الرئيسي' };
  };

  // 🛡️ Pre-calculate unified stage and trial status at top level
  const unifiedStage = getStoreUnifiedStage(store);
  const stageInfo = resolveUnifiedStage(store);
  const isPaidActive = Boolean(
    stageInfo.isPaidActive ||
      unifiedStage === 'مشترك مدفوع' ||
      subscriptionInfo?.status === 'active' ||
      (store.setup_fee_paid === true && (store.subscription_status === 'active' || store.status === 'active'))
  );

  const isStoreSuspended =
    (store.subscription_active === false ||
      store.subscription_status === 'suspended' ||
      store.status === 'suspended' ||
      subscriptionInfo?.isSuspended === true) &&
    // 🛡️ A store in an active trial period is NEVER suspended
    !(
      (store.status === 'trial' || store.subscription_status === 'trial' || (!store.setup_fee_paid && !isPaidActive)) &&
      store.trial_end_date &&
      new Date(store.trial_end_date).getTime() > Date.now()
    );

  const nowMs = Date.now();
  const subEndDateMs = store.subscription_end_date ? new Date(store.subscription_end_date).getTime() : 0;
  const isSubscriptionValidInFuture = isPaidActive && subEndDateMs > nowMs;

  // 🛡️ Strict Trial Detection: Any unpaid store (setup_fee_paid === false) is in trial unless explicitly suspended
  const isTrial = !isPaidActive && !isStoreSuspended && subscriptionInfo?.status !== 'active';

  const storeTrialDays = useMemo(() => {
    if (store.trial_start_date && store.trial_end_date) {
      const diff = Math.round(
        (new Date(store.trial_end_date).getTime() - new Date(store.trial_start_date).getTime()) / 86400000
      );
      if (diff >= 0 && diff <= 30) return diff;
    }
    return Math.min(30, Math.max(0, Number(platformPaymentConfig?.default_trial_days ?? 7)));
  }, [store.trial_start_date, store.trial_end_date, platformPaymentConfig?.default_trial_days]);

  // ⏱️ Live Precision Countdown Hook for Trial Banner (Days, Hours, Minutes, Seconds)
  const [trialCountdown, setTrialCountdown] = useState<{
    days: number;
    hours: number;
    minutes: number;
    seconds: number;
    isExpired: boolean;
  }>({ days: 7, hours: 0, minutes: 0, seconds: 0, isExpired: false });

  useEffect(() => {
    if (!isTrial) return;

    const calculateTimeLeft = () => {
      const now = Date.now();
      const targetDate = store.trial_end_date
        ? new Date(store.trial_end_date).getTime()
        : subscriptionInfo?.trialEndDate
        ? new Date(subscriptionInfo.trialEndDate).getTime()
        : (store.trial_start_date ? new Date(store.trial_start_date).getTime() : now) + storeTrialDays * 86400000;

      const diffMs = targetDate - now;
      if (diffMs <= 0) {
        setTrialCountdown({ days: 0, hours: 0, minutes: 0, seconds: 0, isExpired: true });
        return;
      }

      const totalSeconds = Math.floor(diffMs / 1000);
      const days = Math.floor(totalSeconds / 86400);
      const hours = Math.floor((totalSeconds % 86400) / 3600);
      const minutes = Math.floor((totalSeconds % 3600) / 60);
      const seconds = totalSeconds % 60;

      setTrialCountdown({ days, hours, minutes, seconds, isExpired: false });
    };

    calculateTimeLeft();
    const interval = setInterval(calculateTimeLeft, 1000);
    return () => clearInterval(interval);
  }, [isTrial, store.trial_end_date, store.trial_start_date, subscriptionInfo?.trialEndDate]);

  const handleLogout = () => {
    LoyaltyService.clearStaffSession(store.id, 'admin', store.slug);
    clearAllInboxNotifications({ portal: 'store', storeId: store.id });
    try {
      localStorage.removeItem('radar_last_store_slug');
      localStorage.removeItem('radar_unified_auth_user');
    } catch {}
    setAuthenticatedAdmin(null);
    window.location.href = '/';
  };

  const copyToClipboard = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedLinkKey(key);
    setTimeout(() => setCopiedLinkKey(null), 2500);
  };

  // 🎯 Debounced targeted fetch handlers for real-time events (300ms delay)
  const debouncedSyncStoreAndSubscription = useMemo(
    () =>
      debounce((storeId: string) => {
        LoyaltyService.resolveStore(storeId, true).then((s) => {
          if (s) {
            setStore((prev) =>
              normalizeStore({
                ...s,
                fulfillment_settings: {
                  ...(s.fulfillment_settings || {}),
                  ...(prev?.fulfillment_settings || {}),
                  wallet_pass_config: {
                    ...((s.fulfillment_settings as any)?.wallet_pass_config || {}),
                    ...((prev?.fulfillment_settings as any)?.wallet_pass_config || {}),
                  },
                },
              })
            );
            LoyaltyService.checkAndUpdateStoreSubscription(storeId, s).then(setSubscriptionInfo);
          }
        });
      }, 300),
    []
  );

  const debouncedSyncCoupons = useMemo(
    () =>
      debounce((storeId: string) => {
        LoyaltyService.getAllStoreCoupons(storeId).then(setCoupons);
        LoyaltyService.getAuditLogs(storeId).then(setAuditLogs);
      }, 300),
    []
  );

  const debouncedSyncPointsAndCustomers = useMemo(
    () =>
      debounce((storeId: string) => {
        LoyaltyService.getAuditLogs(storeId).then(setAuditLogs);
        LoyaltyService.getAllCustomers(storeId).then(setCustomers);
        LoyaltyService.getStoreWallet(storeId).then(setStoreWallet);
      }, 300),
    []
  );

  // Sync state if initialStore prop updates from parent
  useEffect(() => {
    if (initialStore && initialStore.id) {
      setStore((prev) => {
        if (prev && prev.id === initialStore.id) {
          return normalizeStore({
            ...prev,
            ...initialStore,
            fulfillment_settings: {
              ...(prev.fulfillment_settings || {}),
              ...(initialStore.fulfillment_settings || {}),
              wallet_pass_config: {
                ...((prev.fulfillment_settings as any)?.wallet_pass_config || {}),
                ...((initialStore.fulfillment_settings as any)?.wallet_pass_config || {}),
              },
            },
          });
        }
        return normalizeStore(initialStore);
      });
      saveActiveStoreBranding(initialStore);
    }
  }, [initialStore]);

  // Dynamic Page Document Title Isolation
  useEffect(() => {
    document.title = store?.name || 'لوحة التاجر';
  }, [store?.name]);

  // 🔒 Operational Portal Theme Lock: Keep StoreAdmin locked to Radar Pro Dark Slate theme
  // (Merchant branding colors & themeMode apply ONLY to CustomerWallet & the Live Simulator Preview)
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'dark');
    document.body.style.backgroundColor = '#080B11';
    document.documentElement.style.setProperty('--brand-primary', '#0F172A');
    document.documentElement.style.setProperty('--brand-secondary', '#F59E0B');
  }, []);

  useEffect(() => {
    if (currentStore?.id) {
      const session = LoyaltyService.getStaffSession(currentStore.id, 'admin', currentStore.slug);
      if (session) {
        setAuthenticatedAdmin(session);
      } else if (isSuperAdminSession) {
        setAuthenticatedAdmin(buildSuperAdminStaff(currentStore.id));
      } else {
        setAuthenticatedAdmin(null);
      }
    }
  }, [currentStore?.id, currentStore?.slug, isSuperAdminSession]);

  useEffect(() => {
    if (!currentStore?.id || !authenticatedAdmin) return;
    loadAdminData();

    const unsubscribe = LoyaltyEvents.listen((event) => {
      // 🛡️ Optimistic UI: Ignore self-emitted store updates to prevent refetch loops in current window
      if (
        (event.client_id && event.client_id === CLIENT_INSTANCE_ID) ||
        (event.senderId && event.senderId === CLIENT_INSTANCE_ID)
      ) {
        return;
      }

      if (event.storeId === currentStore.id || event.storeId === currentStore.slug || event.storeId === 'global') {
        // 🎯 Targeted refetching only:
        if (event.type === 'SUBSCRIPTION_UPDATED' || event.type === 'PAYMENT_COMPLETED' || event.type === 'STORE_UPDATED') {
          debouncedSyncStoreAndSubscription(currentStore.id);
          LoyaltyService.getAllSubscriptionPlans().then((freshPlans) => {
            if (Array.isArray(freshPlans)) setAllPlans(freshPlans);
          }).catch(() => {});
          LoyaltyService.getPlatformPaymentConfig((currentStore as any)?.tenant_id).then((cfg) => {
            if (cfg) setPlatformPaymentConfig(cfg);
          }).catch(() => {});
          return;
        }

        if (event.type === 'COUPON_PURCHASED' || event.type === 'COUPON_REDEEMED') {
          debouncedSyncCoupons(currentStore.id);
          return;
        }

        if (event.type === 'POINTS_ADDED' || event.type === 'REWARD_REDEEMED' || event.type === 'WALLET_UPDATED') {
          debouncedSyncPointsAndCustomers(currentStore.id);
          return;
        }

        if (event.type === 'PRIVILEGES_UPDATED') {
          LoyaltyService.getPrivileges(currentStore.id).then(setPrivileges);
          return;
        }

        if (event.type === 'CUSTOMER_UPDATED') {
          debouncedSyncPointsAndCustomers(currentStore.id);
          return;
        }

        if (event.type === 'STAFF_UPDATED') {
          LoyaltyService.getStoreStaff(currentStore.id).then(setStaffList);
          return;
        }
      }
    });

    return () => {
      unsubscribe();
      debouncedSyncStoreAndSubscription.cancel();
      debouncedSyncCoupons.cancel();
      debouncedSyncPointsAndCustomers.cancel();
    };
  }, [currentStore?.id, debouncedSyncStoreAndSubscription, debouncedSyncCoupons, debouncedSyncPointsAndCustomers]);

  // 🔄 Live Plan & Payment Policy Sync: Fetch latest billing plans & payment config from DB
  useEffect(() => {
    if (activeTab === 'settings' && settingsSection === 'billing') {
      LoyaltyService.getAllSubscriptionPlans().then((freshPlans) => {
        if (Array.isArray(freshPlans)) setAllPlans(freshPlans);
      }).catch(() => {});
      LoyaltyService.getPlatformPaymentConfig((store as any)?.tenant_id || (currentStore as any)?.tenant_id).then((cfg) => {
        if (cfg) setPlatformPaymentConfig(cfg);
      }).catch(() => {});
    }
  }, [activeTab, settingsSection]);

  // 🔗 Sync active store token context + keep Browser URL clean at /<slug>/admin (or /t/<tenant>/<slug>/admin)
  useEffect(() => {
    if (store?.id || currentStore?.id) {
      LoyaltyService.setActiveStoreContext(store?.id || currentStore?.id, store?.slug || currentStore?.slug);
    }
    if (store?.slug && typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        const tenantMatch = url.pathname.match(/^(\/t\/[^/]+)/i);
        const tenantPrefix = tenantMatch ? tenantMatch[1] : '';
        const expectedPath = `${tenantPrefix}/${store.slug}/admin`;
        const hasLegacyParams = url.searchParams.has('store') || url.searchParams.has('portal');
        if (url.pathname !== expectedPath || hasLegacyParams) {
          url.pathname = expectedPath;
          url.searchParams.delete('store');
          url.searchParams.delete('portal');
          window.history.replaceState({}, '', url.toString());
        }
      } catch {}
    }
  }, [store?.slug]);

  // ⚡ Supabase Realtime WebSocket Connection for StoreAdmin
  useEffect(() => {
    if (!currentStore?.id || !authenticatedAdmin) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;

    let isSubscribed = true;
    let channel: any = null;

    const isUuid = (str: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);

    LoyaltyService.resolveStore(currentStore.id).then((resolved) => {
      if (!isSubscribed) return;
      const targetStoreId = resolved?.id || currentStore.id;
      const storeUuid = isUuid(targetStoreId)
        ? targetStoreId
        : isUuid(currentStore.id)
        ? currentStore.id
        : null;

      if (!storeUuid) return;

      channel = supabase
        .channel(`store-admin-realtime-${storeUuid}`)
        // 1. Listen for new or updated customers in real-time
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'store_customers',
            filter: `store_id=eq.${storeUuid}`,
          },
          (payload: any) => {
            if (!isSubscribed) return;
            if (payload.eventType === 'INSERT') {
              setCustomers((prev) => [payload.new, ...prev.filter((c) => c.id !== payload.new.id && c.phone !== payload.new.phone)]);
            } else if (payload.eventType === 'UPDATE') {
              setCustomers((prev) =>
                prev.map((c) => (c.id === payload.new.id || c.phone === payload.new.phone ? { ...c, ...payload.new } : c))
              );
            } else if (payload.eventType === 'DELETE') {
              setCustomers((prev) => prev.filter((c) => c.id !== payload.old?.id));
            }
          }
        )
        // 2. Listen for store settings & branding updates in real-time
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'stores',
            filter: `id=eq.${storeUuid}`,
          },
          (payload: any) => {
            if (!isSubscribed || !payload.new) return;
            const normalizedNew = normalizeStore(payload.new);
            setStore((prev) => normalizeStore({ ...prev, ...normalizedNew }));
            if (normalizedNew.name) setStoreName(normalizedNew.name);
            if (normalizedNew.slug) setStoreSlug(normalizedNew.slug);
            if (normalizedNew.primary_color) setPrimaryColor(normalizedNew.primary_color);
            if (normalizedNew.secondary_color) setSecondaryColor(normalizedNew.secondary_color);
            if (normalizedNew.theme_mode) setThemeMode(normalizedNew.theme_mode);
            if (normalizedNew.background_color) setBackgroundColor(normalizedNew.background_color);
            if (normalizedNew.card_color) setCardColor(normalizedNew.card_color);
            if (normalizedNew.theme_preset !== undefined) setSelectedThemePreset(normalizedNew.theme_preset || '');
            setEnableOrders(normalizedNew.enable_orders !== false);
            setEnableBookings(normalizedNew.enable_bookings !== false);
            setEnableLoyalty(normalizedNew.enable_loyalty !== false);
            setEnablePos(normalizedNew.enable_pos !== false);
            setEnableKds(normalizedNew.enable_kds !== false);
            setEnableDrivers(normalizedNew.enable_drivers !== false);
            setEnableInventory(normalizedNew.enable_inventory !== false);
            if (normalizedNew.status) {
              setSubscriptionInfo((prev: any) => prev ? { ...prev, status: normalizedNew.status } : prev);
            }
          }
        )
        // 3. Listen for coupons in real-time
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'customer_coupons',
            filter: `store_id=eq.${storeUuid}`,
          },
          (payload: any) => {
            if (!isSubscribed) return;
            if (payload.eventType === 'INSERT') {
              setCoupons((prev) => [payload.new, ...prev.filter((c) => c.id !== payload.new.id)]);
            } else if (payload.eventType === 'UPDATE') {
              setCoupons((prev) => prev.map((c) => (c.id === payload.new.id ? { ...c, ...payload.new } : c)));
            } else if (payload.eventType === 'DELETE') {
              setCoupons((prev) => prev.filter((c) => c.id !== payload.old?.id));
            }
          }
        )
        // 4. Listen for bookings in real-time
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'service_bookings',
            filter: `store_id=eq.${storeUuid}`,
          },
          (payload: any) => {
            if (!isSubscribed) return;
            if (payload.eventType === 'INSERT') {
              setBookings((prev) => [payload.new, ...prev.filter((b) => b.id !== payload.new.id)]);
            } else if (payload.eventType === 'UPDATE') {
              setBookings((prev) => prev.map((b) => (b.id === payload.new.id ? { ...b, ...payload.new } : b)));
            } else if (payload.eventType === 'DELETE') {
              setBookings((prev) => prev.filter((b) => b.id !== payload.old?.id));
            }
          }
        )
        .subscribe();
    });

    return () => {
      isSubscribed = false;
      if (channel && supabase) {
        supabase.removeChannel(channel);
      }
    };
  }, [currentStore?.id, authenticatedAdmin]);

  const loadAdminData = async () => {
    if (!currentStore?.id) return;
    setLoading(true);
    LoyaltyService.getAllSubscriptionPlans().then((freshPlans) => {
      if (Array.isArray(freshPlans)) setAllPlans(freshPlans);
    }).catch(() => {});
    LoyaltyService.getPlatformPaymentConfig((store as any)?.tenant_id || (currentStore as any)?.tenant_id).then((cfg) => {
      if (cfg) setPlatformPaymentConfig(cfg);
    }).catch(() => {});

    try {
      // 🚀 المرحلة 1: التحميل الفوري للوحة التحكم الأساسية (Core Dashboard Tier)
      const targetStoreId = store?.id || currentStore.id;
      const [s, c, t, staff, p, cpn, wallet, invs, subInfo, brs] = await Promise.all([
        LoyaltyService.resolveStore(targetStoreId, true),
        LoyaltyService.getAllCustomers(targetStoreId),
        LoyaltyService.getTiers(targetStoreId),
        LoyaltyService.getStoreStaff(targetStoreId),
        LoyaltyService.getPrivileges(targetStoreId),
        LoyaltyService.getAllStoreCoupons(targetStoreId),
        LoyaltyService.getStoreWallet(targetStoreId),
        LoyaltyService.getStoreInvoices(targetStoreId),
        LoyaltyService.checkAndUpdateStoreSubscription(targetStoreId),
        LoyaltyService.getStoreBranches(targetStoreId),
      ]);
      const activeStore = normalizeStore(s || store || currentStore);
      setStore(activeStore);
      if (subInfo) setSubscriptionInfo(subInfo);
      if (invs) setInvoices(invs);
      setStoreName(activeStore.name || '');
      setStoreSlug(activeStore.slug || '');
      setCustomDomain(activeStore.custom_domain || '');
      setManagerName(activeStore.manager_name || '');
      setManagerContact(activeStore.manager_contact || '');
      setCredPhone(activeStore.manager_contact || '');
      setPrimaryColor(activeStore.primary_color || '#0F172A');
      setSecondaryColor(activeStore.secondary_color || '#F59E0B');
      setThemeMode(activeStore.theme_mode || 'light');
      setBackgroundColor(activeStore.background_color || (activeStore.theme_mode === 'warm_cream' ? '#FAF6F0' : activeStore.theme_mode === 'dark' ? '#080B11' : '#F8FAFC'));
      setCardColor(activeStore.card_color || (activeStore.theme_mode === 'dark' ? '#131A26' : '#FFFFFF'));
      setSelectedThemePreset(activeStore.theme_preset || '');
      setPointsPerRiyal(activeStore.points_per_riyal || 1.0);
      setStoreLogoUrl(activeStore.logo_url || '');
      setSliderImages(activeStore.slider_images || []);
      const activeMode = activeStore.fulfillment_settings?.wallet_pass_config?.loyalty_mode;
      const syncedWelcome = normalizeWelcomeGiftForMode(
        activeMode,
        activeStore.welcome_gift_type,
        activeStore.welcome_points
      );
      setWelcomeGiftType(syncedWelcome.welcomeGiftType);
      setWelcomePoints(syncedWelcome.welcomePoints);
      setWelcomeOfferTitle(activeStore.welcome_offer_title || '');
      setAdminPinCode(activeStore.admin_pin || '');
      setMaxCashierInvoiceAmount(activeStore.max_cashier_invoice_amount ?? 500);
      setCatalogEnabled(activeStore.catalog_enabled ?? true);
      if (activeStore.fulfillment_settings) {
        setAllowDineIn(activeStore.fulfillment_settings.allow_dine_in ?? true);
        setAllowTakeaway(activeStore.fulfillment_settings.allow_takeaway ?? true);
        setAllowDelivery(activeStore.fulfillment_settings.allow_delivery ?? true);
        setDeliveryFee(activeStore.fulfillment_settings.delivery_fee ?? 15);
        setAllowServiceBooking(activeStore.fulfillment_settings.allow_service_booking ?? true);
        setBookingConfirmationMode(activeStore.fulfillment_settings.booking_confirmation_mode || 'manual');
        setOnlinePaymentEnabled(activeStore.fulfillment_settings.online_payment_enabled !== false);
        setOrdersPaymentPolicy(activeStore.fulfillment_settings.orders_payment_policy || 'both');
        setBookingsPaymentPolicy(activeStore.fulfillment_settings.bookings_payment_policy || 'both');
        if (activeStore.fulfillment_settings.payment_config) {
          setPaymentConfig(activeStore.fulfillment_settings.payment_config);
        }
      }
      setEnableOrders(activeStore.enable_orders !== false);
      setEnableBookings(activeStore.enable_bookings !== false);
      setEnableLoyalty(activeStore.enable_loyalty !== false);
      setCustomers(c);
      setTiers(t.sort((t1, t2) => t1.required_xp - t2.required_xp));
      setStaffList(staff);
      setBranches(brs || []);
      setPrivileges(p);
      setCoupons(cpn);
      setStoreWallet(wallet);
      setInvoices(invs);
      setSubscriptionInfo(subInfo);
      if (wallet) {
        setWhatsappProvider(wallet.whatsapp_provider || 'direct');
        setMetaPhoneNumberId(wallet.meta_phone_number_id || '');
        setMetaWabaId(wallet.meta_waba_id || '');
        setMetaAccessToken(wallet.meta_access_token || '');
      }

      // جلب إعدادات المنصة العامة (Zero-Trust لمعرف البوت وبوابات الواتساب)
      LoyaltyService.getPublicPlatformIntegrations().then(setPublicIntegrations).catch(() => {});
      LoyaltyService.getStoreLoyaltyLockStatus(activeStore.id)
        .then((res) =>
          setLoyaltyLockStatus({
            is_locked: res.is_locked,
            active_balance_customers: res.active_balance_customers,
            has_loyalty_events: res.has_loyalty_events,
          })
        )
        .catch(() => {});

      // إيقاف شاشة التحميل فوراً ليتمكن التاجر من استخدام المنصة فوراً
      setLoading(false);

      // 🔄 المرحلة 2: التحميل المتأخر الذكي في الخلفية بدون تجميد الشاشة (Background / Deferred Tier)
      Promise.all([
        LoyaltyService.getAuditLogs(currentStore.id),
        LoyaltyService.getCatalogItems(currentStore.id, { includeInactive: true }),
        LoyaltyService.getStoreSpecialists(currentStore.id, { includeInactive: true }),
        LoyaltyService.getGlobalCategories(currentStore.id),
        LoyaltyService.getGlobalModifierGroups(currentStore.id),
        LoyaltyService.getStoreBookings(currentStore.id),
      ]).then(([a, cat, specs, cats, mods, bks]) => {
        setAuditLogs(a || []);
        setCatalogItems(cat || []);
        setSpecialists(specs || []);
        setGlobalCategories(cats || []);
        setGlobalModifierGroups(mods || []);
        setBookings(bks || []);
      }).catch((deferredErr) => {
        console.warn('[StoreAdmin] Deferred load warning:', deferredErr);
      });
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  // ==========================================
  // 💳 SaaS Subscription Payment Handlers (Sandbox & Live)
  // ==========================================
  const isWhatsappTransferMode =
    platformPaymentConfig?.subscription_payment_mode === 'whatsapp_transfer' ||
    platformPaymentConfig?.enabled === false;
  const isLiveOnlineGateway =
    !isWhatsappTransferMode &&
    platformPaymentConfig?.mode === 'live' &&
    platformPaymentConfig?.provider !== 'sandbox';
  const showPlansInStoreAdmin = platformPaymentConfig?.show_plans_in_store_admin !== false;
  const agencyWhatsappNumber = normalizeWhatsappPhone(
    platformPaymentConfig?.subscription_whatsapp || getActiveTenantConfig().supportWhatsapp
  );

  const resolveActivePlanForCheckout = (cycle: 'MONTHLY' | 'YEARLY' = merchantBillingCycle) => {
    const activePlans = allPlans
      .filter((p) => p.active !== false)
      .sort((a, b) => (a.tier_level ?? 1) - (b.tier_level ?? 1));
    const matched =
      activePlans.find(
        (p) =>
          store.subscription_plan &&
          (p.name === store.subscription_plan ||
            store.subscription_plan.includes(p.name) ||
            p.name.includes(store.subscription_plan))
      ) || activePlans[0];

    if (matched) {
      const hasMonthlyOption = Number(matched.monthly_amount || 0) > 0;
      const effectiveCycle: 'MONTHLY' | 'YEARLY' = hasMonthlyOption ? cycle : 'YEARLY';
      const monthly = Number(matched.monthly_amount || matched.amount || 0);
      const yearly = Number(matched.yearly_amount || (monthly * 10) || matched.amount || 0);
      return {
        plan: matched,
        planName: matched.name,
        cycle: effectiveCycle,
        amount: effectiveCycle === 'YEARLY' ? yearly : monthly,
      };
    }

    const fallbackAmt =
      subscriptionInfo?.renewalAmount && subscriptionInfo.renewalAmount > 0
        ? Number(subscriptionInfo.renewalAmount)
        : Number((store as any).renewal_amount || 0);
    return {
      plan: undefined,
      planName: store.subscription_plan || 'الباقة الأساسية',
      cycle,
      amount: fallbackAmt,
    };
  };

  const openSubscriptionWhatsapp = (
    planName: string,
    cycle: 'MONTHLY' | 'YEARLY',
    amountValue: number,
    unusedCreditAmount: number = 0
  ) => {
    const tenantCfg = getActiveTenantConfig();
    const lines = [
      `السلام عليكم، أرغب بالاشتراك في باقة «${planName}» لمتجر «${store.name}» في منصة ${tenantCfg.brandName}:`,
      `- كود / رابط المتجر: ${store.store_code || store.slug} (/${store.slug})`,
      `- الباقة المطلوبة: ${planName}`,
      `- الدورة: ${cycle === 'YEARLY' ? 'سنوي (12 شهر)' : 'شهري'}`,
      unusedCreditAmount > 0 ? `- رصيد الباقة السابقة المخصوم: ${unusedCreditAmount.toLocaleString()} ر.س` : null,
      amountValue > 0 ? `- قيمة الاشتراك المطلوبة: ${amountValue.toLocaleString()} ر.س` : null,
      store.referral_code ? `- كود الشريك / المسوق: ${store.referral_code}` : null,
      'يرجى تزويدي بتفاصيل التفعيل.',
    ].filter(Boolean);
    const url = `https://wa.me/${agencyWhatsappNumber}?text=${encodeURIComponent(lines.join('\n'))}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const openSubscriptionCheckoutOrWhatsapp = (opts: {
    planName: string;
    cycle: 'MONTHLY' | 'YEARLY';
    amount: number;
    title: string;
    itemDescription: string;
    invoiceType: 'setup' | 'renewal' | 'upgrade';
    planId?: string;
    unusedCreditAmount?: number;
  }) => {
    if (isWhatsappTransferMode) {
      openSubscriptionWhatsapp(opts.planName, opts.cycle, opts.amount, opts.unusedCreditAmount || 0);
      return;
    }
    if (isLiveOnlineGateway && !platformPaymentConfig?.public_key?.trim()) {
      alert('بوابة الدفع الإلكتروني الحية غير مكتملة المفاتيح بعد — يرجى التواصل مع إدارة الوكالة أو استخدام التحويل البنكي.');
      return;
    }
    setSandboxPaymentConfig({
      isOpen: true,
      title: opts.title,
      itemDescription: opts.itemDescription,
      amount: opts.amount,
      invoiceType: opts.invoiceType,
      planId: opts.planId,
      billingCycle: opts.cycle,
    });
  };

  const handlePaySetupFee = (_paymentMethod: string = 'mada') => {
    const resolved = resolveActivePlanForCheckout(merchantBillingCycle);
    const effectiveCycle = resolved.cycle || merchantBillingCycle;
    openSubscriptionCheckoutOrWhatsapp({
      planName: resolved.planName,
      cycle: effectiveCycle,
      amount: resolved.amount || 500,
      title: `اشتراك متجر [${store.name}] في ${resolved.planName}`,
      itemDescription: `تفعيل باقة ${resolved.planName} (${effectiveCycle === 'YEARLY' ? 'سنوي +365 يوماً' : 'شهري +30 يوماً'})`,
      invoiceType: 'setup',
      planId: resolved.plan?.id || resolved.plan?.code,
    });
  };

  const handlePayRenewal = (_paymentMethod: string = 'mada') => {
    const activePlans = allPlans.filter((p) => p.active !== false);
    if (!isStoreSuspended && showPlansInStoreAdmin && activePlans.length > 0) {
      handleNavigateToBilling();
      return;
    }
    const resolved = resolveActivePlanForCheckout(merchantBillingCycle);
    const effectiveCycle = resolved.cycle || merchantBillingCycle;
    openSubscriptionCheckoutOrWhatsapp({
      planName: resolved.planName,
      cycle: effectiveCycle,
      amount: resolved.amount,
      title: `اشتراك متجر [${store.name}] في ${resolved.planName}`,
      itemDescription: `تفعيل باقة ${resolved.planName} (${effectiveCycle === 'YEARLY' ? '+365 يوماً' : '+30 يوماً إضافية'})`,
      invoiceType: 'renewal',
      planId: resolved.plan?.id || resolved.plan?.code,
    });
  };

  const handleUpgradePlan = async (plan: BillingPlan) => {
    const planKey = plan.id || plan.code || plan.name;
    setIsUpgradingPlanId(planKey);
    try {
      const hasMonthlyOption = Number(plan.monthly_amount || 0) > 0;
      const targetCycle: 'MONTHLY' | 'YEARLY' = hasMonthlyOption ? merchantBillingCycle : 'YEARLY';
      const upgradeRes = await LoyaltyService.calculateSubscriptionUpgradeRpc(
        store.id,
        plan.id || plan.code || '',
        targetCycle
      );

      if (!upgradeRes.success) {
        alert(upgradeRes.error || 'تعذر معالجة طلب الترقية.');
        return;
      }

      const fallbackMonthly = Number(plan.monthly_amount || plan.amount || 0);
      const fallbackYearly = Number(plan.yearly_amount || (fallbackMonthly * 10) || plan.amount || 0);
      const origPrice = Math.round(upgradeRes.target_plan?.original_price ?? (targetCycle === 'YEARLY' ? fallbackYearly : fallbackMonthly));
      const credit = Math.round(upgradeRes.unused_credit ?? 0);
      const net = Math.round(upgradeRes.net_amount ?? Math.max(0, origPrice - credit));
      const vat = upgradeRes.vat_amount ?? Math.round((net - (net / 1.15)) * 100) / 100;
      const netBefore = upgradeRes.net_before_vat ?? Math.round((net - vat) * 100) / 100;

      setUpgradeBreakdownModal({
        isOpen: true,
        plan,
        targetCycle,
        originalPrice: origPrice,
        unusedCredit: credit,
        netBeforeVat: netBefore,
        vatAmount: vat,
        netAmount: net,
        remainingDays: upgradeRes.remaining_days ?? 0,
        hasDiscount: Boolean(upgradeRes.has_discount || credit > 0),
      });
    } catch (e: any) {
      alert(e?.message || 'حدث خطأ أثناء بدء عملية الترقية');
    } finally {
      setIsUpgradingPlanId(null);
    }
  };

  const handleConfirmUpgradeCheckout = () => {
    if (!upgradeBreakdownModal) return;
    const { plan, targetCycle, netAmount, unusedCredit } = upgradeBreakdownModal;

    setUpgradeBreakdownModal(null);
    const desc = unusedCredit > 0
      ? `ترقية إلى "${plan.name}" ودفع فرق الباقة (${netAmount.toLocaleString()} ر.س مع خصم ${unusedCredit.toLocaleString()} ر.س رصيد باقتك السابقة)`
      : `تفعيل باقة "${plan.name}" ومميزاتها المتقدمة (${targetCycle === 'YEARLY' ? 'سنوي - شامل شهرين مجاناً 🎁' : 'شهري'})`;

    openSubscriptionCheckoutOrWhatsapp({
      planName: plan.name,
      cycle: targetCycle,
      amount: netAmount,
      unusedCreditAmount: unusedCredit,
      title: `اشتراك / ترقية متجر [${store.name}] إلى ${plan.name} (${targetCycle === 'YEARLY' ? 'سنوي' : 'شهري'})`,
      itemDescription: desc,
      invoiceType: 'upgrade',
      planId: plan.id || plan.code,
    });
  };

  const handleNavigateToBilling = () => {
    setActiveTab('settings');
    setSettingsSection('billing');
    setTimeout(() => {
      const target =
        document.getElementById('merchant-billing-packages') ||
        document.getElementById('merchant-billing-root');
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }, 100);
  };

  const handleProcessSandboxPayment = async (details: {
    paymentMethod: 'mada' | 'visa' | 'mastercard' | 'credit_card';
    cardNumber: string;
    cardholderName: string;
    expiryDate: string;
    cvv: string;
  }) => {
    if (!sandboxPaymentConfig) return;
    setIsPayingSetup(true);
    setIsPayingRenewal(true);
    try {
      const res = await LoyaltyService.processSubscriptionPayment({
        storeId: store.id,
        invoiceType: sandboxPaymentConfig.invoiceType,
        amount: sandboxPaymentConfig.amount,
        paymentMethod: details.paymentMethod,
        gateway: 'sandbox',
        planId: sandboxPaymentConfig.planId,
        billingCycle: sandboxPaymentConfig.billingCycle || merchantBillingCycle,
      });

      if (!res.success) {
        throw new Error(res.error || 'فشلت معالجة عملية السداد في السيرفر');
      }

      // 1. مزامنة الحالة المعتمدة مباشرة بالسطر المؤكد من قاعدة البيانات
      const targetStore = res.store || store;
      if (res.store) {
        setStore(res.store);
        const isAnnualPaid = Boolean(
          (sandboxPaymentConfig.billingCycle || merchantBillingCycle) === 'YEARLY' ||
          (res.store.subscription_end_date &&
           Math.round((new Date(res.store.subscription_end_date).getTime() - Date.now()) / 86400000) > 60)
        );
        if (isAnnualPaid) {
          setMerchantBillingCycle('YEARLY');
        }
      }
      setSandboxPaymentConfig(null);
      if (res.invoice) {
        setPaymentSuccessModal(res.invoice);
      }

      // 2. تحديث مؤشرات الاشتراك استناداً للسجل المؤكد
      const sub = await LoyaltyService.checkAndUpdateStoreSubscription(targetStore.id, targetStore);
      if (sub) {
        setSubscriptionInfo(sub);
      }

      const invs = await LoyaltyService.getStoreInvoices(targetStore.id);
      if (invs) {
        setInvoices(invs);
      }

      // 3. تحديث الكاش المحلي وضمان نشر الحدث لحظياً لكافة المكونات بدون الحاجة لريفرش
      saveActiveStoreBranding(targetStore);
      LoyaltyEvents.emit({ type: 'STORE_UPDATED', storeId: targetStore.id });
      LoyaltyEvents.emit({ type: 'SUBSCRIPTION_UPDATED', storeId: targetStore.id });

      confetti({ particleCount: 140, spread: 80, origin: { y: 0.6 } });
    } catch (err: any) {
      console.error('Sandbox payment error:', err);
      throw err;
    } finally {
      setIsPayingSetup(false);
      setIsPayingRenewal(false);
    }
  };

  const handleSimulateSubscription = async (
    state: 'trial_active' | 'trial_expired' | 'active_sub' | 'expiring_soon' | 'suspended'
  ) => {
    setIsSimulatingState(true);
    try {
      const updated = await LoyaltyService.simulateSubscriptionState(store.id, state);
      setStore(updated);
      const sub = await LoyaltyService.checkAndUpdateStoreSubscription(store.id);
      setSubscriptionInfo(sub);
      const stateLabels: Record<string, string> = {
        trial_active: 'فترة تجريبية نشطة (متبقي 5 أيام)',
        trial_expired: 'انتهت الفترة التجريبية (شاشة تأسيس 500 ر.س)',
        active_sub: 'اشتراك شهري نشط (متبقي 20 يوماً)',
        expiring_soon: 'اقتراب موعد التجديد (متبقي يومان - تنبيه 195 ر.س)',
        suspended: 'تعليق المتجر لانتهاء الاشتراك (شاشة حجب 195 ر.س)',
      };
      setSimulationNotice(`تم تحويل حالة المتجر بنجاح إلى: [${stateLabels[state]}]`);
      setTimeout(() => setSimulationNotice(null), 4500);
    } catch (err: any) {
      console.error(err);
    } finally {
      setIsSimulatingState(false);
    }
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsCompressing(true);
    try {
      const result = await compressImage(file, 400, 400, 0.85, 'image/png', 'logos');
      setStoreLogoUrl(result.dataUrl);
      setLogoStats(result);
    } catch (err: any) {
      console.error('Failed to compress image:', err);
    } finally {
      setIsCompressing(false);
    }
  };

  const handleSlideFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsSlideCompressing(true);
    try {
      const result = await compressImage(file, 600, 600, 0.85);
      setNewSlideImageUrl(result.dataUrl);
    } catch (err: any) {
      console.error('Failed to compress slide image:', err);
    } finally {
      setIsSlideCompressing(false);
    }
  };

  const handleAddSlide = async () => {
    if (!newSlideImageUrl.trim()) return;
    const newSlide: StoreBanner = {
      id: 'slide-' + Date.now(),
      image_url: newSlideImageUrl.trim(),
      title: newSlideTitle.trim() || storeName || undefined,
      quote: newSlideQuote.trim() || undefined,
      badge_text: newSlideBadge.trim() || undefined,
    };
    const currentList = Array.isArray(sliderImages) ? sliderImages : [];
    const updatedList = [...currentList, newSlide];
    setSliderImages(updatedList);
    setNewSlideImageUrl('');
    setNewSlideTitle('');
    setNewSlideQuote('');
    setNewSlideBadge('');

    try {
      await LoyaltyService.updateStoreSettings(store.id, {
        slider_images: updatedList,
      });
      LoyaltyEvents.emit({ type: 'STORE_UPDATED', storeId: store.id });
    } catch (err: any) {
      console.warn('Failed to auto-save slide addition:', err);
    }
  };

  const handleDeleteSlide = async (index: number) => {
    const currentList = Array.isArray(sliderImages) ? sliderImages : [];
    const updatedList = currentList.filter((_, i) => i !== index);
    setSliderImages(updatedList);

    try {
      await LoyaltyService.updateStoreSettings(store.id, {
        slider_images: updatedList,
      });
      LoyaltyEvents.emit({ type: 'STORE_UPDATED', storeId: store.id });
    } catch (err: any) {
      console.warn('Failed to auto-save slide deletion:', err);
    }
  };

  const handleSaveLoyaltySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pointsPerRiyal < 1) {
      alert('معامل النقاط يجب أن يكون 1 أو أكثر (لا يمكن أن يقل عن 1)');
      return;
    }
    if (!storeName.trim()) return;

    setUpdatingSettings(true);
    setSettingsSavedMessage(null);

    try {
      const normalizedGift = normalizeWelcomeGiftForMode(
        currentWalletConfig.loyalty_mode,
        welcomeGiftType,
        welcomePoints
      );
      const updated = await LoyaltyService.updateStoreSettings(store.id, {
        name: storeName.trim(),
        slug: store.slug, // 🔒 المقفل أمنياً - يتم تغييره حصراً من لوحة المالك
        custom_domain: store.custom_domain, // 🔒 المقفل أمنياً - يتم ربطه حصراً من لوحة المالك
        primary_color: primaryColor,
        secondary_color: secondaryColor,
        theme_mode: themeMode,
        background_color: backgroundColor,
        card_color: cardColor,
        theme_preset: selectedThemePreset,
        points_per_riyal: Number(pointsPerRiyal),
        logo_url: storeLogoUrl,
        slider_images: sliderImages,
        welcome_gift_type: normalizedGift.welcomeGiftType,
        welcome_points:
          normalizedGift.welcomeGiftType === 'POINTS'
            ? normalizedGift.welcomePoints === ''
              ? 0
              : Number(normalizedGift.welcomePoints)
            : Number(normalizedGift.welcomePoints || 0),
        welcome_offer_title: welcomeOfferTitle.trim(),
        max_cashier_invoice_amount: maxCashierInvoiceAmount === '' ? 500 : Number(maxCashierInvoiceAmount),
        catalog_enabled: catalogEnabled,
        enable_orders: enableOrders,
        enable_bookings: enableBookings,
        enable_loyalty: enableLoyalty,
        enable_pos_whatsapp_receipt: enablePosWhatsappReceipt,
        fulfillment_settings: {
          allow_dine_in: allowDineIn,
          allow_takeaway: allowTakeaway,
          allow_delivery: allowDelivery,
          delivery_fee: deliveryFee === '' ? 0 : Number(deliveryFee),
          allow_service_booking: allowServiceBooking,
          booking_notice_minutes: 30,
          booking_confirmation_mode: bookingConfirmationMode,
          online_payment_enabled: onlinePaymentEnabled,
          orders_payment_policy: ordersPaymentPolicy,
          bookings_payment_policy: bookingsPaymentPolicy,
        },
      });

      setStore(updated);
      saveActiveStoreBranding(updated);
      LoyaltyEvents.emit({ type: 'STORE_UPDATED', storeId: store.id });
      setSettingsSavedMessage(
        `تم بنجاح حفظ وتحديث هوية وإعدادات المتجر والدومين (${updated.name})`
      );
      setTimeout(() => setSettingsSavedMessage(null), 4500);
    } catch (err: any) {
      console.error(err);
    } finally {
      setUpdatingSettings(false);
    }
  };

  const renderSingleModuleToggleCard = (
    key: SaaSModuleKey,
    title: string,
    description: string,
    icon: any,
    colorTheme: {
      bg: string;
      border: string;
      text: string;
      accentBg: string;
    },
    isEnabled: boolean,
    isOwnerEnabled: boolean,
  ) => {
    const isLocked = !isOwnerEnabled;
    const isToggling = isTogglingModule === key;
    const IconComponent = icon;

    return (
      <div
        key={key}
        className={`p-5 rounded-2xl border transition-all duration-300 relative overflow-hidden flex flex-col justify-between ${
          isLocked
            ? 'bg-slate-900/40 border-slate-800/80 opacity-85'
            : isEnabled
            ? `bg-slate-900/90 ${colorTheme.border} shadow-lg shadow-black/20`
            : 'bg-slate-900/60 border-slate-800'
        }`}
      >
        <div>
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center space-x-2 rtl:space-x-reverse">
              <div className={`w-8 h-8 rounded-xl ${colorTheme.bg} ${colorTheme.text} flex items-center justify-center`}>
                <IconComponent className="w-4 h-4" />
              </div>
              <span className="text-xs sm:text-sm font-black text-white">{title}</span>
            </div>

            {isLocked ? (
              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30 flex items-center gap-1">
                <Lock className="w-2.5 h-2.5 text-rose-400" />
                <span>غير مشمول 🔒</span>
              </span>
            ) : (
              <button
                type="button"
                disabled={isToggling}
                onClick={() => handleToggleModule(key, !isEnabled)}
                className={`px-3 py-1 rounded-full text-xs font-bold border transition flex items-center gap-1.5 ${
                  isEnabled
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30 shadow-sm'
                    : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${isEnabled ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`}></span>
                <span>{isEnabled ? 'مفعل ✅' : 'معطل ✕'}</span>
              </button>
            )}
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">{description}</p>
        </div>

        {isLocked ? (
          <div className="mt-3 pt-2.5 border-t border-slate-800/60">
            <a
              href={supportWaNumber ? `https://wa.me/${supportWaNumber}?text=${encodeURIComponent(
                `السلام عليكم، أرغب في ترقية باقة متجري (${(store || currentStore)?.name || ''}) وتفعيل موديول: ${title}`
              )}` : '#'}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-2 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-400 font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-95 shadow-sm"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>طلب التفعيل والترقية 💬</span>
            </a>
          </div>
        ) : null}
      </div>
    );
  };

  const renderModulesCard = () => {
    const s = store || currentStore;
    const ownerOrders = s?.owner_enable_orders !== false;
    const ownerBookings = s?.owner_enable_bookings !== false;
    const ownerPos = s?.owner_enable_pos !== false;
    const ownerKds = s?.owner_enable_kds !== false;
    const ownerDrivers = s?.owner_enable_drivers !== false;
    const ownerInventory = s?.owner_enable_inventory !== false;
    const ownerLoyalty = s?.owner_enable_loyalty !== false;

    return (
      <div className="rounded-3xl p-6 sm:p-7 bg-slate-950/90 border border-slate-800 space-y-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
          <div className="flex items-center space-x-3 rtl:space-x-reverse">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm sm:text-base font-black text-white">التحكم في خدمات وموديولات المتجر (SaaS Modules)</h4>
              <p className="text-xs text-slate-400 mt-0.5">
                فعل أو عطل الخدمات المصرح بها لمتجرك أو تواصل مع إدارة المنصة لترقية الباقة وفتح ميزات جديدة
              </p>
            </div>
          </div>
          <span className="text-[11px] font-mono text-amber-400 bg-amber-500/10 px-3 py-1 rounded-xl border border-amber-500/20 self-start sm:self-auto font-bold">
            تحديث لحظي فوري ⚡
          </span>
        </div>

        {moduleToggleError && (
          <div className="p-3.5 rounded-2xl bg-red-950/80 border border-red-500/50 text-red-200 text-xs flex items-center gap-2 animate-shake">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span className="font-bold leading-relaxed">{moduleToggleError}</span>
          </div>
        )}

        {moduleToggleSuccess && (
          <div className="p-3.5 rounded-2xl bg-emerald-950/80 border border-emerald-500/50 text-emerald-200 text-xs flex items-center gap-2 animate-fade-in">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="font-bold leading-relaxed">{moduleToggleSuccess}</span>
          </div>
        )}

        {/* Pillar 1: المبيعات والحجوزات */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-black text-slate-300">
            <span className="w-2 h-2 rounded-full bg-blue-400"></span>
            <span>الركيزة الأولى: المبيعات والحجوزات (Sales & Bookings)</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {renderSingleModuleToggleCard(
              'orders',
              'الطلبات الفورية والمنيو',
              'عرض قائمة المأكولات والمنتجات للعميل، السلة الذكية، والطلب المباشر لتناول محلي أو سفري أو توصيل.',
              ShoppingBag,
              { bg: 'bg-blue-500/15', border: 'border-blue-500/40', text: 'text-blue-400', accentBg: 'bg-blue-500' },
              enableOrders,
              ownerOrders
            )}
            {renderSingleModuleToggleCard(
              'bookings',
              'حجوزات المواعيد والخدمات',
              'عرض خدمات الصالونات، العيادات، والاستشارات، اختيار المختصين، وتأكيد المواعيد بالتقويم.',
              Calendar,
              { bg: 'bg-purple-500/15', border: 'border-purple-500/40', text: 'text-purple-400', accentBg: 'bg-purple-500' },
              enableBookings,
              ownerBookings
            )}
            {renderSingleModuleToggleCard(
              'pos',
              'الكاشير ونقاط البيع السحابية',
              'نظام POS كامل مع إدارة الورديات، الفواتير الحرارية، مسح الباركود، وطرق الدفع المتعددة.',
              Monitor,
              { bg: 'bg-amber-500/15', border: 'border-amber-500/40', text: 'text-amber-400', accentBg: 'bg-amber-500' },
              enablePos,
              ownerPos
            )}
          </div>
        </div>

        {/* Pillar 2: العمليات واللوجستيات */}
        <div className="space-y-3 pt-2">
          <div className="flex items-center gap-2 text-xs font-black text-slate-300">
            <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
            <span>الركيزة الثانية: العمليات واللوجستيات (Operations & Logistics)</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {businessTemplate.relevantModules.kds &&
              renderSingleModuleToggleCard(
                'kds',
                'شاشة المطبخ KDS وإدارة الطاولات',
                'شاشة تجهيز الطلبات الحية في المطبخ، تنبيهات الطهي الصوتية، وربط الطاولات بباركود QR.',
                Utensils,
                { bg: 'bg-orange-500/15', border: 'border-orange-500/40', text: 'text-orange-400', accentBg: 'bg-orange-500' },
                enableKds,
                ownerKds
              )}
            {renderSingleModuleToggleCard(
              'drivers',
              'أسطول السائقين والتوصيل الميداني',
              'بوابة الكباتن، إسناد الطلبات الميدانية، تتبع رحلات التوصيل الحية، وإثبات التسليم.',
              Truck,
              { bg: 'bg-cyan-500/15', border: 'border-cyan-500/40', text: 'text-cyan-400', accentBg: 'bg-cyan-500' },
              enableDrivers,
              ownerDrivers
            )}
            {renderSingleModuleToggleCard(
              'inventory',
              businessTemplate.copy.inventoryTitle,
              'جرد المكونات والمواد الخام، تنبيهات النواقص، ومسح فواتير المشتريات بالذكاء الاصطناعي.',
              Package,
              { bg: 'bg-emerald-500/15', border: 'border-emerald-500/40', text: 'text-emerald-400', accentBg: 'bg-emerald-500' },
              enableInventory,
              ownerInventory
            )}
          </div>
        </div>

        {/* Pillar 3: النمو والولاء */}
        <div className="space-y-3 pt-2">
          <div className="flex items-center gap-2 text-xs font-black text-slate-300">
            <span className="w-2 h-2 rounded-full bg-rose-400"></span>
            <span>الركيزة الثالثة: النمو والولاء (Growth & Retention)</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {renderSingleModuleToggleCard(
              'loyalty',
              'برنامج الولاء والبطاقات الرقمية',
              'كسب النقاط والمكافآت، مستويات العضوية (Tiers)، الكوبونات، وبطاقات Apple Wallet وGoogle Wallet.',
              Gift,
              { bg: 'bg-rose-500/15', border: 'border-rose-500/40', text: 'text-rose-400', accentBg: 'bg-rose-500' },
              enableLoyalty,
              ownerLoyalty
            )}
          </div>
        </div>
      </div>
    );
  };

  // ==========================================
  // 🛍️ إدارة قائمة المنتجات والخدمات (Products & Services Handlers)
  // ==========================================
  const handleOpenAddProduct = () => {
    const defaultProductCat = globalCategories.find((c) => c.type === 'product')?.name || 'وجبات رئيسية';
    setEditingCatalogItem(null);
    setCatNameInput('');
    setCatDescInput('');
    setCatCategoryInput(defaultProductCat);
    setCatPriceInput('');
    setCatItemTypeInput('product');
    setCatDurationInput('');
    setCatImageUrlInput('');
    setCatModifierGroups([]);
    setCatIsAvailable(true);
    setCatShowInPos(true);
    setCatShowInWeb(true);
    setShowInlineCatAdder(false);
    setInlineCatNameInput('');
    setIsProductModalOpen(true);
  };

  const handleOpenEditProduct = (item: CatalogItem) => {
    setEditingCatalogItem(item);
    setCatNameInput(item.name);
    setCatDescInput(item.description || '');
    setCatCategoryInput(item.category || '');
    setCatPriceInput(item.price);
    setCatItemTypeInput('product');
    setCatDurationInput('');
    setCatImageUrlInput(item.image_url || '');
    setCatModifierGroups(item.modifier_groups || []);
    setCatIsAvailable(item.is_available !== false);
    setCatShowInPos(item.show_in_pos !== false);
    setCatShowInWeb(item.show_in_web !== false);
    setShowInlineCatAdder(false);
    setInlineCatNameInput('');
    setIsProductModalOpen(true);
  };

  const handleOpenAddService = () => {
    const defaultServiceCat = globalCategories.find((c) => c.type === 'service')?.name || 'خدمات عامة';
    setEditingCatalogItem(null);
    setCatNameInput('');
    setCatDescInput('');
    setCatCategoryInput(defaultServiceCat);
    setCatPriceInput('');
    setCatItemTypeInput('service');
    setCatDurationInput(30);
    setCatImageUrlInput('');
    setCatModifierGroups([]);
    setCatIsAvailable(true);
    setCatShowInPos(true);
    setCatShowInWeb(true);
    setShowInlineCatAdder(false);
    setInlineCatNameInput('');
    setIsServiceModalOpen(true);
  };

  const handleOpenEditService = (item: CatalogItem) => {
    setEditingCatalogItem(item);
    setCatNameInput(item.name);
    setCatDescInput(item.description || '');
    setCatCategoryInput(item.category || '');
    setCatPriceInput(item.price);
    setCatItemTypeInput('service');
    setCatDurationInput(item.duration_minutes || 30);
    setCatImageUrlInput(item.image_url || '');
    setCatModifierGroups(item.modifier_groups || []);
    setCatIsAvailable(item.is_available !== false);
    setCatShowInPos(item.show_in_pos !== false);
    setCatShowInWeb(item.show_in_web !== false);
    setShowInlineCatAdder(false);
    setInlineCatNameInput('');
    setIsServiceModalOpen(true);
  };

  const handleQuickAddInlineCategory = async (type: 'product' | 'service') => {
    if (!inlineCatNameInput.trim()) return;
    try {
      const created = await LoyaltyService.addGlobalCategory({
        store_id: store.id,
        name: inlineCatNameInput.trim(),
        type: type,
        sort_order: globalCategories.length + 1,
      });
      setGlobalCategories([...globalCategories, created]);
      setCatCategoryInput(created.name);
      setInlineCatNameInput('');
      setShowInlineCatAdder(false);
    } catch (e) {
      console.error('Failed to add category inline:', e);
    }
  };

  const handleSaveProductSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catNameInput.trim() || catPriceInput === '') return;

    try {
      if (editingCatalogItem) {
        const updated = await LoyaltyService.updateCatalogItem(editingCatalogItem.id, {
          store_id: editingCatalogItem.store_id || store.id,
          name: catNameInput.trim(),
          description: catDescInput.trim() || null,
          category: catCategoryInput.trim() || 'عام',
          price: Number(catPriceInput),
          item_type: 'product',
          duration_minutes: undefined,
          image_url: catImageUrlInput.trim() || null,
          modifier_groups: catModifierGroups,
          is_available: catIsAvailable,
          show_in_pos: catShowInPos,
          show_in_web: catShowInWeb,
        });
        setCatalogItems(catalogItems.map((it) => (it.id === editingCatalogItem.id ? updated : it)));
        setCatalogActionSuccess(`تم بنجاح تحديث المنتج: "${updated.name}" 🍔`);
      } else {
        const created = await LoyaltyService.addCatalogItem({
          store_id: store.id,
          name: catNameInput.trim(),
          description: catDescInput.trim() || null,
          category: catCategoryInput.trim() || 'عام',
          price: Number(catPriceInput),
          item_type: 'product',
          duration_minutes: undefined,
          image_url: catImageUrlInput.trim() || null,
          modifier_groups: catModifierGroups,
          is_available: catIsAvailable,
          show_in_pos: catShowInPos,
          show_in_web: catShowInWeb,
        });
        setCatalogItems([created, ...catalogItems]);
        setCatalogActionSuccess(`تم بنجاح إضافة المنتج الجديد للمنيو: "${created.name}" 🍔`);
      }
      setIsProductModalOpen(false);
      setTimeout(() => setCatalogActionSuccess(null), 3500);
    } catch (err: any) {
      setCatalogActionError(err.message || 'حدث خطأ أثناء حفظ المنتج'); setTimeout(() => setCatalogActionError(null), 5000);
    }
  };

  const handleSaveServiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catNameInput.trim() || catPriceInput === '') return;

    try {
      if (editingCatalogItem) {
        const updated = await LoyaltyService.updateCatalogItem(editingCatalogItem.id, {
          store_id: editingCatalogItem.store_id || store.id,
          name: catNameInput.trim(),
          description: catDescInput.trim() || null,
          category: catCategoryInput.trim() || 'خدمات عامة',
          price: Number(catPriceInput),
          item_type: 'service',
          duration_minutes: Number(catDurationInput || 30),
          image_url: catImageUrlInput.trim() || null,
          modifier_groups: catModifierGroups,
          is_available: catIsAvailable,
          show_in_pos: catShowInPos,
          show_in_web: catShowInWeb,
        });
        setCatalogItems(catalogItems.map((it) => (it.id === editingCatalogItem.id ? updated : it)));
        setCatalogActionSuccess(`تم بنجاح تحديث الخدمة: "${updated.name}" 💇‍♂️`);
      } else {
        const created = await LoyaltyService.addCatalogItem({
          store_id: store.id,
          name: catNameInput.trim(),
          description: catDescInput.trim() || null,
          category: catCategoryInput.trim() || 'خدمات عامة',
          price: Number(catPriceInput),
          item_type: 'service',
          duration_minutes: Number(catDurationInput || 30),
          image_url: catImageUrlInput.trim() || null,
          modifier_groups: catModifierGroups,
          is_available: catIsAvailable,
          show_in_pos: catShowInPos,
          show_in_web: catShowInWeb,
        });
        setCatalogItems([created, ...catalogItems]);
        setCatalogActionSuccess(`تم بنجاح إضافة الخدمة الجديدة: "${created.name}" 💇‍♂️`);
      }
      setIsServiceModalOpen(false);
      setTimeout(() => setCatalogActionSuccess(null), 3500);
    } catch (err: any) {
      setCatalogActionError(err.message || 'حدث خطأ أثناء حفظ الخدمة'); setTimeout(() => setCatalogActionError(null), 5000);
    }
  };

  const handleDeleteCatalogItem = async (itemId: string, name: string) => {
    if (confirm(`هل أنت متأكد من حذف (${name}) نهائياً؟`)) {
      try {
        await LoyaltyService.deleteCatalogItem(itemId, store.id);
        setCatalogItems(catalogItems.filter((it) => it.id !== itemId));
        setCatalogActionSuccess(`تم حذف (${name}) بنجاح`);
        setTimeout(() => setCatalogActionSuccess(null), 3000);
      } catch (err: any) {
        console.error('Failed to delete catalog item:', err);
        setCatalogActionError(err?.message || 'تعذر حذف الصنف من السحابة');
        setTimeout(() => setCatalogActionError(null), 5000);
      }
    }
  };

  const handleToggleCatalogItemAvailability = async (item: CatalogItem) => {
    try {
      const newStatus = !item.is_available;
      const updated = await LoyaltyService.updateCatalogItem(item.id, {
        store_id: item.store_id || store.id,
        is_available: newStatus,
      });
      setCatalogItems(catalogItems.map((it) => (it.id === item.id ? updated : it)));
    } catch (err: any) {
      console.error('Failed to toggle availability:', err);
    }
  };

  const handleCatImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsCatImageCompressing(true);
    try {
      const result = await compressImage(file, 400, 400, 0.78, 'image/webp', 'catalog');
      setCatImageUrlInput(result.dataUrl);
    } catch (err: any) {
      console.error('Failed to compress catalog image:', err);
    } finally {
      setIsCatImageCompressing(false);
    }
  };

  // Modifiers Group Handlers inside Item Modal
  const handleAddModifierGroup = () => {
    const newGroup: CatalogModifierGroup = {
      id: 'grp-' + Date.now(),
      name: '',
      title: '',
      min_select: 0,
      max_select: 5,
      required: false,
      allow_multiple: true,
      options: [
        { id: 'opt-' + Date.now() + '-1', name: '', price_delta: 0 },
      ],
    };
    setCatModifierGroups([...catModifierGroups, newGroup]);
  };

  const handleRemoveModifierGroup = (groupId: string) => {
    setCatModifierGroups(catModifierGroups.filter((g) => g.id !== groupId));
  };

  const handleToggleGlobalModifierOnItem = (globalMod: GlobalModifierGroup) => {
    const exists = catModifierGroups.some((g) => g.id === globalMod.id || g.name === globalMod.name);
    if (exists) {
      setCatModifierGroups(catModifierGroups.filter((g) => g.id !== globalMod.id && g.name !== globalMod.name));
    } else {
      const converted: CatalogModifierGroup = {
        id: globalMod.id,
        name: globalMod.name,
        title: globalMod.name,
        required: globalMod.required,
        allow_multiple: globalMod.allow_multiple,
        min_select: globalMod.required ? 1 : 0,
        max_select: globalMod.allow_multiple ? 10 : 1,
        options: globalMod.options || [],
      };
      setCatModifierGroups([...catModifierGroups, converted]);
    }
  };

  const handleAddModifierOption = (groupId: string) => {
    setCatModifierGroups(
      catModifierGroups.map((g) => {
        if (g.id !== groupId) return g;
        return {
          ...g,
          options: [
            ...g.options,
            { id: 'opt-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4), name: '', price_delta: 0 },
          ],
        };
      })
    );
  };

  const handleRemoveModifierOption = (groupId: string, optionId: string) => {
    setCatModifierGroups(
      catModifierGroups.map((g) => {
        if (g.id !== groupId) return g;
        return {
          ...g,
          options: g.options.filter((o) => o.id !== optionId),
        };
      })
    );
  };

  // ==========================================
  // 💇‍♂️ إدارة المختصين والعاملين (Specialists Handlers)
  // ==========================================
  const handleSpecAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsSpecImageCompressing(true);
    try {
      const result = await compressImage(file, 400, 400, 0.82);
      setSpecAvatarUrlInput(result.dataUrl);
    } catch (err: any) {
      console.error('Failed to compress specialist avatar image:', err);
    } finally {
      setIsSpecImageCompressing(false);
    }
  };

  const handleOpenAddSpecialist = () => {
    setEditingSpecialist(null);
    setSpecNameInput('');
    setSpecSpecialtyInput('');
    setSpecBranchIdInput(branches[0]?.id || '');
    setSpecPhoneInput('');
    setSpecAvatarUrlInput('');
    setSpecCategoriesInput(['ALL']);
    setSpecWorkingDays(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Sat']);
    setSpecStartTime('10:00');
    setSpecEndTime('22:00');
    setIsSpecialistModalOpen(true);
  };

  const handleOpenEditSpecialist = (spec: StoreSpecialist) => {
    setEditingSpecialist(spec);
    setSpecNameInput(spec.name);
    setSpecSpecialtyInput(spec.specialty || '');
    const currentBranch = branches.find((b) => b.id === spec.branch_id || b.name === spec.branch_name || b.name === spec.branch_id);
    setSpecBranchIdInput(currentBranch ? currentBranch.id : (spec.branch_id || ''));
    setSpecPhoneInput(spec.phone || '');
    setSpecAvatarUrlInput(spec.avatar_url || '');
    setSpecCategoriesInput(
      spec.service_categories && spec.service_categories.length > 0 ? spec.service_categories : ['ALL']
    );
    setSpecWorkingDays(spec.working_days || ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Sat']);
    setSpecStartTime(spec.working_hours?.start || '10:00');
    setSpecEndTime(spec.working_hours?.end || '22:00');
    setIsSpecialistModalOpen(true);
  };

  const handleSaveSpecialistSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!specNameInput.trim()) return;

    const matchedBranch = branches.find((b) => b.id === specBranchIdInput || b.name === specBranchIdInput);
    const branchIdVal = matchedBranch ? matchedBranch.id : (specBranchIdInput ? specBranchIdInput : null);
    const branchNameVal = matchedBranch ? matchedBranch.name : null;

    try {
      setSpecialistActionError(null);
      if (editingSpecialist) {
        const updated = await LoyaltyService.updateStoreSpecialist(editingSpecialist.id, {
          name: specNameInput.trim(),
          specialty: specSpecialtyInput.trim() || undefined,
          branch_id: branchIdVal,
          branch_name: branchNameVal,
          phone: specPhoneInput.trim() || undefined,
          avatar_url: specAvatarUrlInput.trim() || undefined,
          service_categories: specCategoriesInput,
          working_days: specWorkingDays,
          working_hours: { start: specStartTime, end: specEndTime },
        });
        setSpecialists(specialists.map((s) => (s.id === editingSpecialist.id ? updated : s)));
        setSpecialistActionSuccess(`تم تحديث بيانات المختص: "${updated.name}"`);
      } else {
        const created = await LoyaltyService.addStoreSpecialist({
          store_id: store.id,
          name: specNameInput.trim(),
          specialty: specSpecialtyInput.trim() || undefined,
          branch_id: branchIdVal,
          branch_name: branchNameVal,
          phone: specPhoneInput.trim() || undefined,
          avatar_url: specAvatarUrlInput.trim() || undefined,
          service_categories: specCategoriesInput,
          is_active: true,
          working_days: specWorkingDays,
          working_hours: { start: specStartTime, end: specEndTime },
        });
        setSpecialists([created, ...specialists]);
        setSpecialistActionSuccess(`تمت إضافة المختص الجديد: "${created.name}"`);
      }
      setIsSpecialistModalOpen(false);
      setTimeout(() => setSpecialistActionSuccess(null), 3500);
    } catch (err: any) {
      console.error('Failed to save specialist:', err);
      setSpecialistActionError(err.message || 'حدث خطأ أثناء حفظ بيانات المختص، يرجى المحاولة مرة أخرى.');
      setTimeout(() => setSpecialistActionError(null), 5000);
    }
  };

  const handleDeleteSpecialist = async (specId: string, name: string) => {
    if (confirm(`هل أنت متأكد من حذف المختص "${name}"؟`)) {
      try {
        await LoyaltyService.deleteStoreSpecialist(specId);
        setSpecialists(specialists.filter((s) => s.id !== specId));
        setSpecialistActionSuccess(`تم حذف المختص: "${name}"`);
        setTimeout(() => setSpecialistActionSuccess(null), 3000);
      } catch (err: any) {
        console.error(err);
      }
    }
  };

  const handleToggleSpecialistActive = async (spec: StoreSpecialist) => {
    try {
      const updated = await LoyaltyService.updateStoreSpecialist(spec.id, { is_active: !spec.is_active });
      setSpecialists(specialists.map((s) => (s.id === spec.id ? updated : s)));
    } catch (err: any) {
      console.error(err);
    }
  };

  // ==========================================
  // 🏷️ إدارة الأقسام والإضافات المركزية (Global Categories & Modifiers)
  // ==========================================
  const handleOpenAddCategory = (type: 'product' | 'service' = 'product') => {
    setEditingCategory(null);
    setCategoryNameInput('');
    setCategoryTypeInput(type);
    setIsCategoryModalOpen(true);
  };

  const handleOpenEditCategory = (cat: GlobalCategory) => {
    setEditingCategory(cat);
    setCategoryNameInput(cat.name);
    setCategoryTypeInput(cat.type);
    setIsCategoryModalOpen(true);
  };

  const handleSaveCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryNameInput.trim()) return;

    try {
      if (editingCategory) {
        const updated = await LoyaltyService.updateGlobalCategory(editingCategory.id, {
          name: categoryNameInput.trim(),
          type: categoryTypeInput,
        });
        setGlobalCategories(globalCategories.map((c) => (c.id === editingCategory.id ? updated : c)));
        setCategoryActionSuccess(`تم تحديث القسم: "${updated.name}"`);
      } else {
        const created = await LoyaltyService.addGlobalCategory({
          store_id: store.id,
          name: categoryNameInput.trim(),
          type: categoryTypeInput,
          sort_order: globalCategories.length + 1,
        });
        setGlobalCategories([...globalCategories, created]);
        setCategoryActionSuccess(`تمت إضافة القسم الجديد: "${created.name}"`);
      }
      setIsCategoryModalOpen(false);
      setTimeout(() => setCategoryActionSuccess(null), 3500);
    } catch (err: any) {
      console.error(err);
    }
  };

  const handleDeleteCategory = async (catId: string, name: string) => {
    if (confirm(`هل أنت متأكد من حذف القسم "${name}"؟`)) {
      try {
        await LoyaltyService.deleteGlobalCategory(catId);
        setGlobalCategories(globalCategories.filter((c) => c.id !== catId));
        setCategoryActionSuccess(`تم حذف القسم: "${name}"`);
        setTimeout(() => setCategoryActionSuccess(null), 3000);
      } catch (err: any) {
        console.error(err);
      }
    }
  };

  const handleOpenAddModifierGroup = () => {
    setEditingModifierGroup(null);
    setModGroupNameInput('');
    setModGroupTagInput('');
    setModGroupRequired(false);
    setModGroupAllowMultiple(true);
    setModGroupOptions([{ id: 'opt-' + Date.now(), name: '', price_delta: 0 }]);
    setIsModifierGroupModalOpen(true);
  };

  const handleOpenEditModifierGroup = (group: GlobalModifierGroup) => {
    setEditingModifierGroup(group);
    setModGroupNameInput(group.name);
    setModGroupTagInput(group.tag || '');
    setModGroupRequired(group.required);
    setModGroupAllowMultiple(group.allow_multiple);
    setModGroupOptions(group.options || []);
    setIsModifierGroupModalOpen(true);
  };

  const handleSaveModifierGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modGroupNameInput.trim()) return;

    const cleanOptions = modGroupOptions.filter((o) => o.name.trim());
    if (cleanOptions.length === 0) {
      alert('يرجى إضافة خيار واحد على الأقل للمجموعة');
      return;
    }

    try {
      if (editingModifierGroup) {
        const updated = await LoyaltyService.updateGlobalModifierGroup(editingModifierGroup.id, {
          name: modGroupNameInput.trim(),
          tag: modGroupTagInput.trim() || 'extra',
          required: modGroupRequired,
          allow_multiple: modGroupAllowMultiple,
          options: cleanOptions,
        });
        setGlobalModifierGroups(globalModifierGroups.map((g) => (g.id === editingModifierGroup.id ? updated : g)));
        setModifierActionSuccess(`تم تحديث مجموعة الإضافات: "${updated.name}"`);
      } else {
        const created = await LoyaltyService.addGlobalModifierGroup({
          store_id: store.id,
          name: modGroupNameInput.trim(),
          tag: modGroupTagInput.trim() || 'extra',
          required: modGroupRequired,
          allow_multiple: modGroupAllowMultiple,
          options: cleanOptions,
        });
        setGlobalModifierGroups([created, ...globalModifierGroups]);
        setModifierActionSuccess(`تمت إضافة مجموعة الإضافات: "${created.name}"`);
      }
      setIsModifierGroupModalOpen(false);
      setTimeout(() => setModifierActionSuccess(null), 3500);
    } catch (err: any) {
      console.error(err);
    }
  };

  const handleDeleteModifierGroup = async (groupId: string, name: string) => {
    if (confirm(`هل أنت متأكد من حذف مجموعة الإضافات "${name}"؟`)) {
      try {
        await LoyaltyService.deleteGlobalModifierGroup(groupId);
        setGlobalModifierGroups(globalModifierGroups.filter((g) => g.id !== groupId));
        setModifierActionSuccess(`تم حذف مجموعة الإضافات: "${name}"`);
        setTimeout(() => setModifierActionSuccess(null), 3000);
      } catch (err: any) {
        console.error(err);
      }
    }
  };

  const handleAddOptionToGlobalGroup = () => {
    setModGroupOptions([
      ...modGroupOptions,
      { id: 'opt-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4), name: '', price_delta: 0 },
    ]);
  };

  const handleRemoveOptionFromGlobalGroup = (optionId: string) => {
    setModGroupOptions(modGroupOptions.filter((o) => o.id !== optionId));
  };

  // ==========================================
  // 📅 إدارة الحجوزات والمواعيد (Bookings Handlers)
  // ==========================================
  const handleUpdateBookingStatus = async (
    bookingId: string,
    newStatus: 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'no_show'
  ) => {
    try {
      const updated = await LoyaltyService.updateServiceBookingStatus(bookingId, newStatus);
      setBookings(bookings.map((b) => (b.id === bookingId ? updated : b)));
      setStatusNotifyBooking({ booking: updated, newStatus });
      const statusLabels: Record<string, string> = {
        confirmed: 'مؤكد ⏳',
        completed: 'مكتمل ✅',
        cancelled: 'ملغي ❌',
        no_show: 'لم يحضر 🏖️',
      };
      setBookingActionSuccess(`تم تغيير حالة الحجز #${updated.booking_number} إلى (${statusLabels[newStatus] || newStatus}) بنجاح`);
      setTimeout(() => setBookingActionSuccess(null), 5000);
    } catch (err: any) {
      console.error(err);
    }
  };

  const handleConnectMetaEmbeddedSignup = () => {
    setWhatsappProvider('meta');
    setMetaSavedMessage('أدخل بيانات حساب Meta Business الرسمية (Phone Number ID و WABA ID و Access Token) أدناه ثم اضغط حفظ الربط.');
    setTimeout(() => setMetaSavedMessage(null), 5000);
  };

  // ==========================================
  // إدارة الرتب (Tiers Handlers)
  // ==========================================
  const handleOpenAddTier = () => {
    setEditingTier(null);
    setTierNameInput('');
    setTierXpInput('');
    setTierBadgeColorInput('#F59E0B');
    setIsTierModalOpen(true);
  };

  const handleOpenEditTier = (t: Tier) => {
    setEditingTier(t);
    setTierNameInput(t.tier_name);
    setTierXpInput(t.required_xp);
    setTierBadgeColorInput(t.badge_color || '#F59E0B');
    setIsTierModalOpen(true);
  };

  const handleSaveTierSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tierNameInput.trim() || tierXpInput === '') return;

    try {
      if (editingTier) {
        const updated = await LoyaltyService.updateTier(
          editingTier.id,
          {
            tier_name: tierNameInput.trim(),
            required_xp: Number(tierXpInput),
            badge_color: tierBadgeColorInput,
          },
          store.id
        );
        setTiers(
          tiers
            .map((t) => (t.id === editingTier.id ? updated : t))
            .sort((a, b) => a.required_xp - b.required_xp)
        );
        setTierActionSuccess(`تم تحديث الرتبة: "${updated.tier_name}" (${updated.required_xp} XP)`);
      } else {
        const created = await LoyaltyService.addTier({
          store_id: store.id,
          tier_name: tierNameInput.trim(),
          required_xp: Number(tierXpInput),
          badge_color: tierBadgeColorInput,
        });
        const nextTiers = [...tiers, created].sort((a, b) => a.required_xp - b.required_xp);
        setTiers(nextTiers);
        setTierActionSuccess(`تم إضافة الرتبة الجديدة: "${created.tier_name}" (${created.required_xp} XP)`);
      }
      setIsTierModalOpen(false);
      setTimeout(() => setTierActionSuccess(null), 4000);
    } catch (e: any) {
      console.error(e);
      alert(e?.message || 'تعذر حفظ الرتبة في السحابة');
    }
  };

  const handleDeleteTier = async (tierId: string, tierName: string) => {
    if (confirm(`هل أنت متأكد من حذف رتبة "${tierName}"؟`)) {
      try {
        await LoyaltyService.deleteTier(tierId, store.id);
        setTiers(tiers.filter((t) => t.id !== tierId));
        setTierActionSuccess(`تم حذف الرتبة: "${tierName}"`);
        setTimeout(() => setTierActionSuccess(null), 3500);
      } catch (e: any) {
        console.error(e);
        alert(e?.message || 'تعذر حذف الرتبة');
      }
    }
  };

  // ==========================================
  // إدارة الامتيازات والكوبونات (Privileges CRUD Handlers)
  // ==========================================
  const handlePrivFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsPrivCompressing(true);
    try {
      const result = await compressImage(file, 500, 500, 0.82);
      setPrivImageUrl(result.dataUrl);
      setPrivLogoStats(result);
    } catch (err: any) {
      console.error('Failed to compress privilege image:', err);
    } finally {
      setIsPrivCompressing(false);
    }
  };

  const handleOpenAddPrivilege = () => {
    setEditingPrivilege(null);
    setPrivTitleInput('');
    setPrivDescInput('');
    setPrivRequiredTierId(tiers[0]?.id || '');
    setPrivCostPoints(currentWalletConfig.loyalty_mode === 'stamps' ? 0 : '');
    setPrivQuantityLimit('');
    setPrivPerCustomerLimit(1);
    setPrivStartTime('');
    setPrivEndTime('');
    setPrivImageUrl('');
    setPrivLogoStats(null);
    setPrivIsActive(true);
    setPrivIsHidden(false);
    setPrivFormError(null);
    setIsPrivilegeModalOpen(true);
  };

  const handleOpenEditPrivilege = (p: Privilege) => {
    setEditingPrivilege(p);
    setPrivTitleInput(p.title);
    setPrivDescInput(p.description || '');
    setPrivRequiredTierId(p.required_tier_id);
    setPrivCostPoints(p.cost_points ?? (currentWalletConfig.loyalty_mode === 'stamps' ? 0 : 50));
    setPrivQuantityLimit(p.quantity_limit ?? '');
    setPrivPerCustomerLimit(p.per_customer_limit ?? '');
    setPrivStartTime(p.valid_start_time || '');
    setPrivEndTime(p.valid_end_time || '');
    setPrivImageUrl(p.image_url || '');
    setPrivLogoStats(null);
    setPrivIsActive(p.is_active);
    setPrivIsHidden(p.is_hidden || false);
    setPrivFormError(null);
    setIsPrivilegeModalOpen(true);
  };

  const handleSavePrivilegeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!privTitleInput.trim() || privCostPoints === '') return;

    setIsSavingPrivilege(true);
    setPrivFormError(null);
    try {
      const resolvedTierId = loyaltyCopy.supportsTiers ? (privRequiredTierId || tiers[0]?.id || null) : null;
      if (editingPrivilege) {
        const updated = await LoyaltyService.updatePrivilege(editingPrivilege.id, {
          store_id: store.id,
          title: privTitleInput.trim(),
          description: privDescInput.trim() || null,
          required_tier_id: resolvedTierId as any,
          cost_points: Number(privCostPoints),
          quantity_limit: privQuantityLimit === '' ? null : Number(privQuantityLimit),
          per_customer_limit: privPerCustomerLimit === '' ? null : Number(privPerCustomerLimit),
          valid_start_time: privStartTime.trim() || null,
          valid_end_time: privEndTime.trim() || null,
          image_url: privImageUrl.trim() || null,
          is_active: privIsActive,
          is_hidden: privIsHidden,
        });
        setPrivileges((prev) => prev.map((p) => (p.id === editingPrivilege.id ? updated : p)));
        setPrivActionSuccess(`تم تحديث الامتياز: "${updated.title}"`);
      } else {
        const created = await LoyaltyService.createPrivilege({
          store_id: store.id,
          title: privTitleInput.trim(),
          description: privDescInput.trim() || null,
          required_tier_id: resolvedTierId as any,
          cost_points: Number(privCostPoints),
          quantity_limit: privQuantityLimit === '' ? null : Number(privQuantityLimit),
          per_customer_limit: privPerCustomerLimit === '' ? null : Number(privPerCustomerLimit),
          redeemed_count: 0,
          valid_start_time: privStartTime.trim() || null,
          valid_end_time: privEndTime.trim() || null,
          image_url: privImageUrl.trim() || null,
          is_active: privIsActive,
          is_hidden: privIsHidden,
        });
        setPrivileges((prev) => [created, ...prev]);
        setPrivActionSuccess(`تم إضافة الامتياز الجديد: "${created.title}"`);
        // 🎯 ربط الكوبون الجديد تلقائياً بجائزة بطاقة الأختام إن لم تكن مربوطة
        if (currentWalletConfig.loyalty_mode === 'stamps' && !currentWalletConfig.stamps_reward_privilege_id) {
          updateWalletSettings({
            stamps_reward_privilege_id: created.id,
            stamps_reward_title: created.title,
          });
        }
      }
      setIsPrivilegeModalOpen(false);
      setTimeout(() => setPrivActionSuccess(null), 4000);
    } catch (err: any) {
      console.error(err);
      setPrivFormError(
        err?.message || 'تعذر حفظ العرض في السحابة، يرجى التحقق من جلسة المدير والمحاولة مجدداً'
      );
    } finally {
      setIsSavingPrivilege(false);
    }
  };

  const handleDeletePrivilege = async (id: string, title: string) => {
    if (confirm(`هل أنت متأكد من حذف الامتياز "${title}"؟`)) {
      try {
        await LoyaltyService.deletePrivilege(id, store.id);
        setPrivileges((prev) => prev.filter((p) => p.id !== id));
        setPrivActionSuccess(`تم حذف الامتياز: "${title}"`);
        setTimeout(() => setPrivActionSuccess(null), 3500);
      } catch (err: any) {
        console.error(err);
        alert(err?.message || 'تعذر حذف العرض من السحابة');
      }
    }
  };

  const handleTogglePrivilegeActive = async (p: Privilege) => {
    try {
      const newStatus = await LoyaltyService.togglePrivilegeActive(p.id, p.is_active, store.id);
      setPrivileges((prev) => prev.map((item) => (item.id === p.id ? { ...item, is_active: newStatus } : item)));
      setPrivActionSuccess(newStatus ? `تم تفعيل "${p.title}"` : `تم إيقاف "${p.title}"`);
      setTimeout(() => setPrivActionSuccess(null), 3500);
    } catch (err: any) {
      console.error(err);
      alert(err?.message || 'تعذر تغيير حالة العرض في السحابة');
    }
  };

  const handleTogglePrivilegeHidden = async (p: Privilege) => {
    try {
      const newHidden = await LoyaltyService.togglePrivilegeHidden(p.id, p.is_hidden, store.id);
      setPrivileges((prev) => prev.map((item) => (item.id === p.id ? { ...item, is_hidden: newHidden } : item)));
      setPrivActionSuccess(newHidden ? `تم إخفاء "${p.title}" عن العملاء` : `تم إظهار "${p.title}" للعملاء`);
      setTimeout(() => setPrivActionSuccess(null), 3500);
    } catch (err: any) {
      console.error(err);
      alert(err?.message || 'تعذر تغيير ظهور العرض في السحابة');
    }
  };

  // ==========================================
  // إدارة العملاء (Customer CRM Handlers)
  // ==========================================
  const handleToggleCustomerActive = async (cust: Customer) => {
    try {
      const currentActive = cust.is_active !== false;
      const newStatus = await LoyaltyService.toggleCustomerActive(cust.id, currentActive, store.id);
      setCustomers(customers.map((c) => (c.id === cust.id ? { ...c, is_active: newStatus } : c)));
      setCustomerActionSuccess(
        newStatus
          ? `تم تنشيط حساب (${cust.name || cust.phone}) بنجاح.`
          : `تم إيقاف حساب (${cust.name || cust.phone}) مؤقتاً.`
      );
      setTimeout(() => setCustomerActionSuccess(null), 3500);
    } catch (e: any) {
      console.error(e);
      alert(e?.message || 'تعذر تحديث حالة حساب العميل');
    }
  };

  const handleOpenEditCustomer = (cust: Customer) => {
    const curYear = new Date().getFullYear();
    const alreadyClaimedThisYear =
      cust.special_date_claimed_year === curYear ||
      (cust.special_date_next_eligible_year ?? 0) > curYear;
    setEditingCustomer(cust);
    setEditCustomerName(cust.name || '');
    setEditCustomerPhone(cust.phone || '');
    setEditCustomerSpecialDate(cust.special_date || '');
    setEditCustomerSpecialDateType(cust.special_date_type || 'يوم ميلادي');
    setEditSpecialDatePolicy(alreadyClaimedThisYear ? 'defer_next_year' : 'auto');
    setIsEditCustomerOpen(true);
  };

  const handleSaveCustomerEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer) return;

    try {
      const updated = await LoyaltyService.adminUpdateCustomerSpecialDate(store.id, {
        customerId: editingCustomer.id,
        name: editCustomerName.trim() || null,
        phone: editCustomerPhone.trim() || editingCustomer.phone,
        specialDate: editCustomerSpecialDate.trim(),
        specialDateType: editCustomerSpecialDate.trim()
          ? editCustomerSpecialDateType.trim() || 'يوم ميلادي'
          : null,
        giftPolicy: editSpecialDatePolicy,
      });
      setCustomers(customers.map((c) => (c.id === editingCustomer.id ? { ...c, ...updated } : c)));
      const policyNote =
        editSpecialDatePolicy === 'defer_next_year'
          ? ` (مع ترحيل استحقاق الهدية لعام ${updated.special_date_next_eligible_year || new Date().getFullYear() + 1})`
          : editSpecialDatePolicy === 'allow_current_year'
          ? ` (مع إتاحة الهدية في العام الحالي ${new Date().getFullYear()})`
          : '';
      setCustomerActionSuccess(`تم تحديث بيانات العميل: ${updated.name || updated.phone}${policyNote}`);
      setIsEditCustomerOpen(false);
      setTimeout(() => setCustomerActionSuccess(null), 4000);
    } catch (err: any) {
      alert(err?.message || 'تعذر تحديث بيانات العميل');
    }
  };

  const handleMarkSpecialGiftClaimedNow = async () => {
    if (!editingCustomer) return;
    setIsMarkingSpecialGift(true);
    try {
      const updated = await LoyaltyService.adminUpdateCustomerSpecialDate(store.id, {
        customerId: editingCustomer.id,
        giftPolicy: 'mark_claimed',
      });
      setEditingCustomer({ ...editingCustomer, ...updated });
      setCustomers((prev) => prev.map((c) => (c.id === editingCustomer.id ? { ...c, ...updated } : c)));
      setEditSpecialDatePolicy('defer_next_year');
      setCustomerActionSuccess(
        `✅ تم توثيق صرف هدية المناسبة لعام ${new Date().getFullYear()} للعميل (${updated.name || updated.phone}) وترحيل الاستحقاق تلقائياً لعام ${updated.special_date_next_eligible_year || new Date().getFullYear() + 1}`
      );
      setTimeout(() => setCustomerActionSuccess(null), 4500);
    } catch (err: any) {
      alert(err?.message || 'تعذر توثيق صرف هدية المناسبة');
    } finally {
      setIsMarkingSpecialGift(false);
    }
  };

  const handleOpenAdjustPoints = (cust: Customer) => {
    setSelectedCustomerForAdjust(cust);
    setAdjustPointsDelta('');
    setAdjustPointsReason(loyaltyCopy.defaultAdjustReason);
    setAdjustPointsError(null);
    setIsAdjustPointsOpen(true);
  };

  const handleAdjustPointsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomerForAdjust || adjustPointsDelta === '') return;

    const delta = Number(adjustPointsDelta);
    if (!Number.isFinite(delta) || delta === 0) {
      setAdjustPointsError('يرجى إدخال قيمة صحيحة غير صفرية للتعديل');
      return;
    }

    setIsAdjustingPoints(true);
    setAdjustPointsError(null);
    try {
      const updated = await LoyaltyService.adjustCustomerPoints(
        store.id,
        selectedCustomerForAdjust.id,
        delta,
        adjustPointsReason,
        authenticatedAdmin?.name || 'مدير المتجر'
      );
      setCustomers((prev) =>
        prev.map((c) => (c.id === selectedCustomerForAdjust.id ? { ...c, ...updated } : c))
      );
      const updatedLogs = await LoyaltyService.getAuditLogs(store.id);
      setAuditLogs(updatedLogs);
      setCustomerActionSuccess(
        `تم ${delta >= 0 ? 'إضافة' : 'خصم'} ${loyaltyCopy.formatDelta(delta)} لحساب ${
          selectedCustomerForAdjust.name || selectedCustomerForAdjust.phone
        }`
      );
      setIsAdjustPointsOpen(false);
      setTimeout(() => setCustomerActionSuccess(null), 4000);
    } catch (err: any) {
      console.error('Adjust customer balance error:', err);
      setAdjustPointsError(
        err?.message || 'تعذر تنفيذ التعديل في السيرفر، تأكد من صلاحية الجلسة وحاول مجدداً'
      );
    } finally {
      setIsAdjustingPoints(false);
    }
  };

  const handleCustomerDirectWhatsApp = (cust: Customer) => {
    const tierName =
      tiers
        .filter((t) => t.required_xp <= cust.lifetime_xp)
        .sort((a, b) => b.required_xp - a.required_xp)[0]?.tier_name || null;

    const msg = buildCustomerDirectWhatsAppMessage({
      storeName: store.name,
      storeSlug: store.slug,
      origin: typeof window !== 'undefined' ? window.location.origin : (activeTenant.domain ? `https://${activeTenant.domain}` : ''),
      customerName: cust.name,
      balance: cust.wallet_balance,
      loyaltyMode: currentWalletConfig.loyalty_mode,
      stampsTarget: stampsTargetCount,
      stampsRewardTitle: currentWalletConfig.stamps_reward_title,
      tierName: tierName && !/ضيف|guest/i.test(tierName) ? tierName : null,
      specialDate: cust.special_date,
      specialDateType: cust.special_date_type,
      isRescue: false,
    });
    window.open(buildSafeWhatsAppUrl(cust.phone, msg), '_blank');
  };

  const handleOpenCustomerNotification = (cust: Customer) => {
    setIsCustomerBroadcastMode(false);
    setSelectedCustomerForNotification(cust);
    setMarkNotifAsSpecialClaimed(false);
    if (cust.special_date) {
      setCustomerNotifTitle(`تهنئة بمناسبة ${cust.special_date_type || 'يومك المميز'} 🎉`);
      setCustomerNotifBody(`أهلاً بك يا ${cust.name || 'عميلنا العزيز'}! 🌸 يسعدنا في ${store.name} مشاركتك فرحتك بيومك المفضل، تنتظرك مفاجأة وضيافة خاصة في زيارتك القادمة ✨`);
    } else if (loyaltyCopy.isStamps) {
      setCustomerNotifTitle(`هدية أختام وعرض حصري لك من ${store.name} 🎁`);
      setCustomerNotifBody(`أهلاً بك يا ${cust.name || 'عميلنا العزيز'}! يسعدنا منحك أختام ولاء إضافية ومكافآت مميزة في بطاقتك.`);
    } else if (loyaltyCopy.isCashback) {
      setCustomerNotifTitle(`هدية رصيد وعرض حصري لك من ${store.name} 🎁`);
      setCustomerNotifBody(`أهلاً بك يا ${cust.name || 'عميلنا العزيز'}! يسعدنا إضافة رصيد ولاء ومكافآت مميزة في محفظتك.`);
    } else {
      setCustomerNotifTitle(`هدية وعرض حصري لك من ${store.name} 🎁`);
      setCustomerNotifBody(`أهلاً بك يا ${cust.name || 'عميلنا العزيز'}! يسعدنا إهداؤك نقاط ولاء ومكافآت مميزة في محفظتك.`);
    }
    setCustomerNotifSound('notification');
    setIsCustomerNotificationOpen(true);
  };

  const handleOpenBroadcastCustomerNotification = () => {
    setIsCustomerBroadcastMode(true);
    setSelectedCustomerForNotification(null);
    setMarkNotifAsSpecialClaimed(false);
    setCustomerNotifTitle(`عرض خاص لك من ${store.name} 🎁`);
    setCustomerNotifBody(`عميلنا العزيز! يسرنا في ${store.name} تقديم عرض خاص لك. زرنا اليوم واستمتع بمكافآتك!`);
    setCustomerNotifSound('notification');
    setIsCustomerNotificationOpen(true);
  };

  const handleSendCustomerNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isCustomerBroadcastMode && !selectedCustomerForNotification) return;
    if (!customerNotifTitle.trim() || !customerNotifBody.trim()) return;

    setIsSendingCustomerNotif(true);
    try {
      const cust = selectedCustomerForNotification;
      const cleanTitle = customerNotifTitle.trim();
      const cleanBody = customerNotifBody.trim();
      const targetType = isCustomerBroadcastMode ? 'all_customers' : 'customer';

      // 1. Persist in PostgreSQL (also updates store_customers.latest_notification_* & bumps Apple PassKit pass_updated_at)
      const cloudRes = await LoyaltyService.sendPortalNotificationCloud({
        targetType,
        title: cleanTitle,
        body: cleanBody,
        storeId: store.id,
        targetId: isCustomerBroadcastMode ? null : cust?.id || null,
        targetPhone: isCustomerBroadcastMode ? null : cust?.phone || null,
        senderPortal: 'store',
        senderName: store.name,
        soundType: customerNotifSound,
        tenantId: (store as any).tenant_id || getActiveTenantConfig().tenantId || null,
      });

      const eventId = cloudRes.id || `notif_cust_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

      // 2. Emit realtime event to connected Web/PWA clients
      LoyaltyEvents.emit({
        eventId,
        type: 'CUSTOM_NOTIFICATION',
        storeId: store.id,
        targetType,
        targetId: isCustomerBroadcastMode ? undefined : cust?.id,
        phone: isCustomerBroadcastMode ? undefined : cust?.phone,
        title: cleanTitle,
        message: cleanBody,
        soundType: customerNotifSound,
      });

      // 3. Mirror in local inbox fallback for single customer preview/same-device
      if (!isCustomerBroadcastMode && cust?.phone) {
        saveInboxNotification(
          {
            id: eventId,
            title: cleanTitle,
            body: cleanBody,
            soundType: customerNotifSound,
            targetType: 'customer',
            targetId: cust.id,
            storeId: store.id,
            userPhone: cust.phone,
            userId: cust.id,
            portal: 'customer',
          },
          {
            portal: 'customer',
            storeId: store.id,
            userPhone: cust.phone,
            userId: cust.id,
          }
        );
      }

      // 4. Fire real Lock-Screen Pushes to Apple Wallet (APNs mTLS) & Google Wallet (TEXT_AND_NOTIFY)
      const walletPush = await LoyaltyService.sendWalletCustomNotificationPush(
        store.id,
        isCustomerBroadcastMode ? null : cust?.id || null,
        isCustomerBroadcastMode ? null : cust?.phone || null,
        cleanTitle,
        cleanBody,
        isCustomerBroadcastMode
      );

      if (!isCustomerBroadcastMode && cust && markNotifAsSpecialClaimed && cust.special_date) {
        try {
          const updated = await LoyaltyService.adminUpdateCustomerSpecialDate(store.id, {
            customerId: cust.id,
            giftPolicy: 'mark_claimed',
          });
          setCustomers((prev) => prev.map((c) => (c.id === cust.id ? { ...c, ...updated } : c)));
        } catch {}
      }

      const appleNote =
        walletPush.apple.sent > 0
          ? ` + Apple Wallet (${walletPush.apple.sent} جهاز )`
          : walletPush.apple.total === 0
          ? ''
          : ' (Apple Wallet: تعذر التسليم)';
      const googleNote =
        walletPush.google.notifyStatus === 200
          ? ' + Google Wallet 🤖'
          : '';

      setCustomerActionSuccess(
        isCustomerBroadcastMode
          ? `تم إرسال الإشعار الجماعي لجميع عملاء ${store.name} (${customers.length} عميل) داخل التطبيق${appleNote}${googleNote} 🔔`
          : `تم إرسال الإشعار الفوري إلى: ${cust?.name || cust?.phone}${appleNote}${googleNote} 🔔${
              cust && markNotifAsSpecialClaimed && cust.special_date
                ? ` (وتوثيق صرف هدية ${new Date().getFullYear()} مع الترحيل للعام المقبل)`
                : ''
            }`
      );
      setIsCustomerNotificationOpen(false);
      setIsCustomerBroadcastMode(false);
      setMarkNotifAsSpecialClaimed(false);
      setTimeout(() => setCustomerActionSuccess(null), 5000);
    } catch (err: any) {
      console.error('Error sending customer notification:', err);
    } finally {
      setIsSendingCustomerNotif(false);
    }
  };

  const handleExportCustomersCSV = () => {
    const columns: any[] = [
      { header: 'اسم العميل', key: 'name', width: 22, formatter: (val: any) => val || 'غير مسجل' },
      { header: 'رقم الجوال', key: 'phone', width: 18, formatter: (val: any) => (val ? String(val) : '') },
    ];
    if (loyaltyCopy.supportsTiers) {
      columns.push({
        header: 'الرتبة الحالية',
        key: 'lifetime_xp',
        width: 16,
        formatter: (xp: any) => {
          return (
            tiers
              .filter((t) => t.required_xp <= (xp || 0))
              .sort((a, b) => b.required_xp - a.required_xp)[0]?.tier_name || 'ضيف'
          );
        },
      });
    }
    columns.push(
      { header: loyaltyCopy.balanceLabel, key: 'wallet_balance', width: 18, formatter: (val: any) => Number(val || 0) },
      { header: loyaltyCopy.totalMetricLabel, key: 'lifetime_xp', width: 20, formatter: (val: any) => Number(val || 0) },
      {
        header: 'تاريخ آخر زيارة',
        key: 'last_visit_date',
        width: 20,
        formatter: (val: any) => (val ? new Date(val).toLocaleDateString('ar-SA') : 'عميل جديد'),
      },
      {
        header: 'حالة الحساب',
        key: 'is_active',
        width: 14,
        formatter: (val: any) => (val !== false ? 'نشط' : 'موقوف'),
      }
    );

    exportToExcel({
      fileName: `${store.slug}_customers_${new Date().toISOString().slice(0, 10)}`,
      sheetName: 'قائمة العملاء',
      columns,
      data: customers,
    });
  };

  const handleExportAuditLogsCSV = () => {
    exportToExcel({
      fileName: `${store.slug}_transactions_audit_${new Date().toISOString().slice(0, 10)}`,
      sheetName: 'سجل العمليات الميدانية',
      columns: [
        {
          header: 'رقم العملية (ID)',
          key: 'id',
          width: 16,
          formatter: (val) => (val ? String(val).slice(0, 8) : ''),
        },
        {
          header: 'التاريخ والوقت',
          key: 'created_at',
          width: 24,
          formatter: (val) => (val ? new Date(val).toLocaleString('ar-SA') : ''),
        },
        {
          header: 'نوع الحركة',
          key: 'action',
          width: 22,
          formatter: (val) =>
            val === 'PURCHASE'
              ? loyaltyCopy.isStamps
                ? 'منح ختم زيارة'
                : loyaltyCopy.isCashback
                ? 'إضافة رصيد كاش باك'
                : 'منح نقاط مشتريات'
              : val === 'PURCHASE_COUPON'
              ? loyaltyCopy.isStamps
                ? 'استبدال مكافأة بالأختام'
                : 'شراء كوبون بالمحفظة'
              : val === 'REDEEM_COUPON' || val === 'REDEEM_REWARD'
              ? 'صرف وتسليم مكافأة'
              : val === 'ADJUSTMENT'
              ? 'تعديل إداري'
              : String(val || ''),
        },
        { header: 'اسم العميل', key: 'customer_name', width: 20, formatter: (val) => val || 'غير مسجل' },
        { header: 'رقم الجوال', key: 'customer_phone', width: 18, formatter: (val) => val ? String(val) : '' },
        {
          header: 'الكاشير المسؤول',
          key: 'metadata',
          width: 20,
          formatter: (meta) => meta?.cashier_name || 'النظام الذكي',
        },
        {
          header: 'طريقة الإدخال',
          key: 'metadata',
          width: 18,
          formatter: (meta) =>
            meta?.entry_method === 'manual_phone' || meta?.note?.includes('يدوي')
              ? 'إدخال يدوي'
              : 'مسح باركود كاميرا',
        },
        {
          header: 'قيمة المشتريات (ر.س)',
          key: 'purchase_amount',
          width: 20,
          formatter: (val) => Number(val ?? 0),
        },
        {
          header: `${loyaltyCopy.earnedMetricLabel} (${loyaltyCopy.unitPlural})`,
          key: 'points_changed',
          width: 20,
          formatter: (val) => Number(val ?? 0),
        },
        {
          header: 'ملاحظات وبيانات إضافية',
          key: 'metadata',
          width: 35,
          formatter: (meta) => meta?.note || '',
        },
      ],
      data: auditLogs,
    });
  };

  // ==========================================
  // إدارة الموظفين والصلاحيات (Staff Handlers & Quotas)
  // ==========================================
  const activeCashiersCount = staffList.filter((s) => s.role === 'cashier').length;
  const maxCashiersAllowed = (storeWallet?.cashier_limit || 2) + (storeWallet?.extra_cashiers_purchased || 0);
  const isCashierLimitReached = activeCashiersCount >= maxCashiersAllowed;

  const handleAddStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStaffName.trim() || !newStaffPhone.trim() || newStaffPin.trim().length < 4) {
      setAddStaffError('يرجى إدخال الاسم ورقم الجوال ورمز PIN لا يقل عن 4 أرقام');
      return;
    }

    // 1️⃣ فحص حد الكاشير وإظهار نافذة الدفع (Paywall) عند محاولة إضافة كاشير ثالث
    if (newStaffRole === 'cashier' && isCashierLimitReached) {
      setIsAddStaffOpen(false);
      setIsCashierPaywallOpen(true);
      return;
    }

    setIsAddingStaff(true);
    setAddStaffError(null);
    try {
      const targetBranchId = newStaffBranchId || branches[0]?.id || undefined;
      const created = await LoyaltyService.addStoreStaff({
        store_id: store.id,
        name: newStaffName.trim(),
        phone: newStaffPhone.trim(),
        role: newStaffRole,
        pin_code: newStaffPin.trim(),
        ...(targetBranchId ? { branch_id: targetBranchId } : {}),
        can_manual_input_phone: newStaffRole === 'admin' ? true : newStaffCanManual,
        is_active: true,
      });

      setStaffList([...staffList, created]);
      setIsAddStaffOpen(false);
      setAddStaffError(null);
      setNewStaffName('');
      setNewStaffPhone('');
      setNewStaffPin('');
      setShowNewStaffPin(false);
      setNewStaffBranchId('');
      setNewStaffCanManual(false);
      setStaffActionSuccess(`تم إضافة الموظف: "${created.name}"`);
      setTimeout(() => setStaffActionSuccess(null), 4000);
    } catch (err: any) {
      console.error(err);
      const errMsg = err?.message || 'تعذر إضافة الموظف — يرجى إعادة تسجيل الدخول والمحاولة مرة أخرى';
      setAddStaffError(errMsg);
      if (errMsg.includes('جلسة المدير')) {
        setTimeout(() => {
          setIsAddStaffOpen(false);
          setAuthenticatedAdmin(null);
        }, 1200);
      }
    } finally {
      setIsAddingStaff(false);
    }
  };

  // ترقية سعة الكاشير عبر نافذة الدفع (Paywall Sandbox Upgrade)
  const handlePurchaseExtraCashier = async () => {
    setIsProcessingUpgrade(true);
    try {
      const updatedWallet = await LoyaltyService.purchaseExtraCashier(store.id, 1);
      setStoreWallet(updatedWallet);
      setIsCashierPaywallOpen(false);
      confetti({
        particleCount: 150,
        spread: 100,
        origin: { y: 0.6 },
        colors: ['#F59E0B', '#10B981', '#3B82F6', '#EC4899'],
      });
      setStaffActionSuccess(
        !activeStoreModules.pos
          ? '🎉 تمت ترقية سعة أجهزة مسح الولاء بنجاح (+1 مقعد إضافي)! يمكنك الآن إضافة موظف ولاء جديد.'
          : '🎉 تمت ترقية سعة الكاشير بنجاح (+1 نقطة بيع إضافية)! يمكنك الآن إضافة موظف كاشير جديد.'
      );
      setIsAddStaffOpen(true);
      setTimeout(() => setStaffActionSuccess(null), 5000);
    } catch (e) {
      console.error(e);
    } finally {
      setIsProcessingUpgrade(false);
    }
  };

  // 2️⃣ تبديل صلاحية الإدخال اليدوي مع التحذير الأمني الصارم
  const handleToggleStaffManualPermission = async (staff: StoreStaff) => {
    if (!staff.can_manual_input_phone) {
      // محاولة تفعيل الإدخال اليدوي -> فتح نافذة التحذير الأمني الصارم
      setSecurityWarningStaff(staff);
    } else {
      // إلغاء الاستثناء والعودة للمسح الإجباري بالكاميرا
      try {
        await LoyaltyService.updateStoreStaff(staff.id, { can_manual_input_phone: false }, store.id);
        setStaffList(staffList.map((s) => (s.id === staff.id ? { ...s, can_manual_input_phone: false } : s)));
        setStaffActionSuccess(`تم تفعيل المسح الإجباري بالكاميرا 🔒 للموظف: ${staff.name}`);
        setTimeout(() => setStaffActionSuccess(null), 3500);
      } catch (e: any) {
        console.error(e);
        alert(e?.message || 'تعذر حفظ الصلاحية — يرجى إعادة تسجيل الدخول');
      }
    }
  };

  // تأكيد منح استثناء الإدخال اليدوي بعد قراءة التحذير
  const handleConfirmGrantManualPermission = async () => {
    if (!securityWarningStaff) return;
    try {
      await LoyaltyService.updateStoreStaff(securityWarningStaff.id, { can_manual_input_phone: true }, store.id);
      setStaffList(
        staffList.map((s) =>
          s.id === securityWarningStaff.id ? { ...s, can_manual_input_phone: true } : s
        )
      );
      setStaffActionSuccess(`تم منح استثناء الإدخال اليدوي للموظف: ${securityWarningStaff.name}`);
      setSecurityWarningStaff(null);
      setTimeout(() => setStaffActionSuccess(null), 4000);
    } catch (e: any) {
      console.error(e);
      alert(e?.message || 'تعذر منح الصلاحية — يرجى إعادة تسجيل الدخول');
    }
  };

  const handleToggleStaffStatus = async (staff: StoreStaff) => {
    try {
      const newStatus = !staff.is_active;
      await LoyaltyService.updateStoreStaff(staff.id, { is_active: newStatus }, store.id);
      setStaffList(staffList.map((s) => (s.id === staff.id ? { ...s, is_active: newStatus } : s)));
      setStaffActionSuccess(newStatus ? `تم تنشيط حساب ${staff.name}` : `تم إيقاف حساب ${staff.name}`);
      setTimeout(() => setStaffActionSuccess(null), 3500);
    } catch (e: any) {
      console.error(e);
      alert(e?.message || 'تعذر تغيير حالة الموظف — يرجى إعادة تسجيل الدخول');
    }
  };

  // كشف أو إخفاء الرمز السري للموظف عند الطلب بالضغط على زر العين
  const handleToggleRevealStaffPin = async (staff: StoreStaff) => {
    if (revealedStaffPins[staff.id]) {
      setRevealedStaffPins((prev) => {
        const next = { ...prev };
        delete next[staff.id];
        return next;
      });
      return;
    }
    setRevealingStaffPinId(staff.id);
    try {
      const res = await LoyaltyService.revealStoreSecret(store.id, 'staff_pin', staff.id);
      if (res.success && res.secret) {
        setRevealedStaffPins((prev) => ({ ...prev, [staff.id]: res.secret! }));
      } else {
        alert(res.message || 'الرمز مشفر مسبقاً؛ اضغط زر التعديل لتعيين رمز جديد');
      }
    } catch (err: any) {
      alert(err?.message || 'تعذر كشف الرمز السري');
    } finally {
      setRevealingStaffPinId(null);
    }
  };

  // فتح نافذة تعديل الرقم السري لأي موظف
  const handleOpenEditStaffPin = (staff: StoreStaff) => {
    setEditingStaffForPin(staff);
    setEditStaffPinValue('');
    setShowEditStaffPin(false);
    setIsEditStaffPinModalOpen(true);
  };

  // حفظ الرقم السري الجديد للموظف
  const handleSaveStaffPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStaffForPin || editStaffPinValue.trim().length < 4) {
      alert('يجب أن يتكون الرقم السري الجديد من 4 أرقام على الأقل');
      return;
    }
    try {
      const cleanPin = editStaffPinValue.trim();
      await LoyaltyService.updateStoreStaff(editingStaffForPin.id, {
        pin_code: cleanPin,
      }, store.id);
      setRevealedStaffPins((prev) => {
        const next = { ...prev };
        delete next[editingStaffForPin.id];
        return next;
      });
      setStaffList(
        staffList.map((s) =>
          s.id === editingStaffForPin.id ? { ...s, has_revealable_pin: true } : s
        )
      );
      setStaffActionSuccess(`تم بنجاح تحديث الرقم السري للموظف (${editingStaffForPin.name})`);
      setIsEditStaffPinModalOpen(false);
      setEditingStaffForPin(null);
      setTimeout(() => setStaffActionSuccess(null), 3500);
    } catch (err: any) {
      console.error('Failed to update staff PIN:', err);
      alert(err?.message || 'تعذر تحديث الرقم السري — يرجى إعادة تسجيل الدخول');
    }
  };

  const handleDeleteStaff = async (staffId: string, name: string) => {
    if (confirm(`هل أنت متأكد من حذف الموظف "${name}"؟`)) {
      try {
        await LoyaltyService.deleteStoreStaff(staffId, store.id);
        setStaffList(staffList.filter((s) => s.id !== staffId));
      } catch (e: any) {
        console.error(e);
        alert(e?.message || 'تعذر حذف الموظف — يرجى إعادة تسجيل الدخول');
      }
    }
  };

  // Metrics (Accurate, Real-world & Practical)
  const totalLifetimeXP = customers.reduce((acc, c) => acc + c.lifetime_xp, 0);
  const totalWalletPoints = customers.reduce((acc, c) => acc + c.wallet_balance, 0);

  const customerVisitsMap = React.useMemo(() => {
    const map: { [key: string]: number } = {};
    auditLogs.forEach((log) => {
      const key = log.customer_phone || log.customer_id;
      if (key) {
        map[key] = (map[key] || 0) + 1;
      }
    });
    return map;
  }, [auditLogs]);

  // Returning / Repeat Customers (Visited > 1 time or has >= 100 XP)
  const returningCustomers = React.useMemo(() => {
    return customers.filter((c) => {
      const visits = (customerVisitsMap[c.phone] || 0) + (customerVisitsMap[c.id] || 0);
      return visits > 1 || c.lifetime_xp >= 100;
    });
  }, [customers, customerVisitsMap]);

  const returningCustomersCount = returningCustomers.length;
  const newCustomersCount = Math.max(0, customers.length - returningCustomersCount);
  const repeatRatePercentage =
    customers.length > 0 ? Math.round((returningCustomersCount / customers.length) * 100) : 0;

  // VIP Frequent Visitors (3+ visits or 300+ XP)
  const vipFrequentCount = customers.filter((c) => {
    const visits = (customerVisitsMap[c.phone] || 0) + (customerVisitsMap[c.id] || 0);
    return visits >= 3 || c.lifetime_xp >= 300;
  }).length;

  const fourteenDaysAgo = new Date();
  fourteenDaysAgo.setDate(fourteenDaysAgo.getDate() - 14);

  const churnedCustomers = customers.filter((c) => {
    if (!c.last_visit_date) return true;
    return new Date(c.last_visit_date) < fourteenDaysAgo;
  });

  // 3️⃣ رادار الإنقاذ مع فحص وخصم رصيد رسائل الواتساب
  const handleRescueWhatsApp = async (cust: Customer) => {
    const currentWaRemaining = (storeWallet?.wa_quota ?? 100) - (storeWallet?.wa_used ?? 0);
    if (currentWaRemaining <= 0) {
      setQuotaExhaustedMessage(
        `لقد استنفدت كامل رصيد رسائل الواتساب المتاحة لمتجرك (0/${storeWallet?.wa_quota ?? 100} رسالة). يرجى شحن باقة 1,000 رسالة جديدة أو ربط حساب واتساب ميتا الخاص لمتابعة الإرسال.`
      );
      setIsQuotaExhaustedModalOpen(true);
      return;
    }

    try {
      const deductRes = await LoyaltyService.deductWhatsAppQuota(store.id, 1);
      if (!deductRes.success) {
        setQuotaExhaustedMessage(deductRes.error || 'رصيد رسائل الواتساب غير كافٍ.');
        setIsQuotaExhaustedModalOpen(true);
        return;
      }
      setStoreWallet((prev) => (prev ? { ...prev, wa_used: prev.wa_used + 1 } : prev));
    } catch (e) {
      console.warn('Quota deduction error', e);
    }

    const msg = buildCustomerDirectWhatsAppMessage({
      storeName: store.name,
      storeSlug: store.slug,
      origin: typeof window !== 'undefined' ? window.location.origin : (activeTenant.domain ? `https://${activeTenant.domain}` : ''),
      customerName: cust.name,
      balance: cust.wallet_balance,
      loyaltyMode: currentWalletConfig.loyalty_mode,
      stampsTarget: stampsTargetCount,
      stampsRewardTitle: currentWalletConfig.stamps_reward_title,
      specialDate: cust.special_date,
      specialDateType: cust.special_date_type,
      isRescue: true,
    });
    window.open(buildSafeWhatsAppUrl(cust.phone, msg), '_blank');
  };

  const handleSaveMetaWhatsAppSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const updated = await LoyaltyService.updateStoreWallet(store.id, {
        whatsapp_provider: whatsappProvider,
        meta_phone_number_id: metaPhoneNumberId.trim() || undefined,
        meta_waba_id: metaWabaId.trim() || undefined,
        meta_access_token: metaAccessToken.trim() || undefined,
      });
      setStoreWallet(updated);
      setMetaSavedMessage('تم حفظ وتحديث إعدادات ربط WhatsApp بنجاح ✅');
      setTimeout(() => setMetaSavedMessage(null), 4000);
    } catch (err: any) {
      console.error(err);
    }
  };

  const handleSaveTelegram = async () => {
    try {
      await LoyaltyService.updateStoreSettings(store.id, {
        telegram_chat_id: telegramChatId.trim() || null,
        telegram_notifications_enabled: !!telegramChatId.trim()
      });
      alert('تم حفظ إعدادات التليجرام بنجاح ✅');
    } catch (err) {
      console.error(err);
      alert('حدث خطأ أثناء حفظ إعدادات التليجرام');
    }
  };

  const handleUnlinkTelegram = async () => {
    if (!window.confirm('هل أنت متأكد من رغبتك في إلغاء ربط بوت التليجرام؟')) return;
    try {
      await LoyaltyService.updateStoreSettings(store.id, {
        telegram_chat_id: null,
        telegram_notifications_enabled: false
      });
      setTelegramChatId('');
      alert('تم إلغاء ربط التليجرام بنجاح ✅');
    } catch (err) {
      console.error(err);
      alert('حدث خطأ أثناء إلغاء الربط');
    }
  };

  // Filtered Customers List
  const filteredCustomers = customers.filter((c) => {
    const query = customerSearchQuery.toLowerCase().trim();
    const matchesQuery =
      !query ||
      (c.name && c.name.toLowerCase().includes(query)) ||
      c.phone.includes(query);

    if (!matchesQuery) return false;

    if (customerTierFilter !== 'ALL') {
      const custTier =
        tiers
          .filter((t) => t.required_xp <= c.lifetime_xp)
          .sort((a, b) => b.required_xp - a.required_xp)[0]?.tier_name || 'ضيف';
      if (custTier !== customerTierFilter) return false;
    }

    return true;
  });

  const activeStoreModules = useMemo(() => getStoreActiveModules(store || currentStore), [store, currentStore]);
  const businessTemplate = useMemo(
    () => getBusinessTemplate(activeStoreModules.businessType),
    [activeStoreModules.businessType]
  );

  const baseDomain = store.custom_domain
    ? `https://${store.custom_domain.replace(/^https?:\/\//, '').replace(/\/$/, '')}`
    : `${window.location.origin}/${store.slug}`;
  const custUrl = store.custom_domain ? `${baseDomain}/` : baseDomain;
  const scannerUrl = `${baseDomain}/scan`;
  const posUrl = !activeStoreModules.pos ? scannerUrl : `${baseDomain}/cashier`;
  const adminUrl = `${baseDomain}/admin`;

  const productItemsCount = catalogItems.filter((i) => i.item_type !== 'service').length;
  const serviceItemsCount = catalogItems.filter((i) => i.item_type === 'service').length;

  const catalogTabs = useMemo(() => {
    const list: SubTabItem<'products' | 'services' | 'modifiers' | 'fulfillment'>[] = [];

    if (activeStoreModules.orders) {
      list.push({
        id: 'products',
        label: 'المنيو والمنتجات',
        description: 'أصناف المأكولات، المشروبات، الأسعار، الباركود، والصور المميزة',
        icon: ShoppingBag,
        badge: `${productItemsCount}`,
        glowColor: 'bg-amber-500/20',
        iconBg: 'bg-amber-500/15',
        iconBorder: 'border-amber-500/30',
        iconColor: 'text-amber-400',
        statHighlight: `${productItemsCount} صنف ومنتج مسجل`,
      });
    }

    if (activeStoreModules.bookings) {
      list.push({
        id: 'services',
        label: activeStoreModules.orders ? 'الخدمات والحجوزات' : 'الخدمات وباقات المواعيد',
        description: 'باقات الخدمات، مدة التنفيذ، الحجوزات المجدولة، وتعيين المختصين',
        icon: Calendar,
        badge: `${serviceItemsCount}`,
        glowColor: 'bg-purple-500/20',
        iconBg: 'bg-purple-500/15',
        iconBorder: 'border-purple-500/30',
        iconColor: 'text-purple-400',
        statHighlight: `${serviceItemsCount} خدمة حجز وموعد`,
      });
    }

    if (activeStoreModules.orders || activeStoreModules.bookings) {
      list.push({
        id: 'modifiers',
        label: activeStoreModules.orders ? 'الأقسام ومجموعات الإضافات' : 'أقسام وتصنيفات الخدمات',
        description: activeStoreModules.orders
          ? 'تصنيفات المنيو، خيارات الأحجام، الإضافات الإجبارية والاختيارية'
          : 'تصنيفات الخدمات، باقات الجلسات، والخيارات الإضافية',
        icon: Tag,
        badge: `${globalCategories.length + globalModifierGroups.length}`,
        glowColor: 'bg-blue-500/20',
        iconBg: 'bg-blue-500/15',
        iconBorder: 'border-blue-500/30',
        iconColor: 'text-blue-400',
        statHighlight: `${globalCategories.length} أقسام • ${globalModifierGroups.length} إضافات`,
      });
    }

    if (activeStoreModules.orders) {
      list.push({
        id: 'fulfillment',
        label: 'خيارات الطلب والتجهيز والتوصيل',
        description: 'تخصيص: سفري، محلي صالة، استلام بالسيارة، وتوصيل الكباتن',
        icon: Car,
        badge: 'محدث ⚡',
        glowColor: 'bg-emerald-500/20',
        iconBg: 'bg-emerald-500/15',
        iconBorder: 'border-emerald-500/30',
        iconColor: 'text-emerald-400',
        statHighlight: 'محلي، سفري، سيارة وتوصيل',
      });
    }

    return list;
  }, [
    activeStoreModules.orders,
    activeStoreModules.bookings,
    productItemsCount,
    serviceItemsCount,
    globalCategories.length,
    globalModifierGroups.length,
  ]);

  const catalogColumns = (catalogTabs.length >= 4 ? '4' : catalogTabs.length === 3 ? '3' : '2') as '2' | '3' | '4';

  useEffect(() => {
    if (catalogSection !== 'hub' && !catalogTabs.some((t) => t.id === catalogSection)) {
      setCatalogSection('hub');
    }
  }, [catalogTabs, catalogSection]);

  const isPureLoyaltyMode =
    activeStoreModules.loyalty &&
    !activeStoreModules.orders &&
    !activeStoreModules.bookings &&
    !activeStoreModules.pos;

  const rawTabsConfig = [
    {
      id: 'analytics' as AdminTab,
      label: 'التحليلات ومؤشرات الأداء',
      shortLabel: 'التحليلات والأداء',
      description: isPureLoyaltyMode
        ? 'مؤشرات تفاعل الزبائن، النقاط المكتسبة، ومعدل عودة العملاء المباشرة'
        : 'مؤشرات تفاعل الزبائن، المبيعات، ومعدل عودة العملاء المباشرة',
      icon: BarChart3,
      badge: null,
      glowColor: 'bg-emerald-500/20',
      iconBg: 'bg-emerald-500/15',
      iconBorder: 'border-emerald-500/30',
      iconColor: 'text-emerald-400',
      statHighlight: `${customers.length} عميل نشط • تقارير حية`,
      isVisible: true,
    },
    {
      id: 'catalog' as AdminTab,
      label: !activeStoreModules.orders && activeStoreModules.bookings
        ? 'الخدمات وجدول المختصين'
        : activeStoreModules.orders && !activeStoreModules.bookings
        ? 'قائمة المنيو والمنتجات'
        : 'الكتالوج والمنتجات والخدمات',
      shortLabel: !activeStoreModules.orders && activeStoreModules.bookings
        ? 'الخدمات والمختصين'
        : activeStoreModules.orders && !activeStoreModules.bookings
        ? 'المنيو والمنتجات'
        : 'الكتالوج والخدمات',
      description: !activeStoreModules.orders && activeStoreModules.bookings
        ? 'قائمة الخدمات، أوقات العمل، المختصين، وتسعير الجلسات والمواعيد'
        : activeStoreModules.orders && !activeStoreModules.bookings
        ? 'أصناف وقوائم المنيو، الأسعار، ومعدات وإضافات التحضير'
        : 'أصناف وقوائم المنيو، الأسعار، الخدمات، ومعدات التحضير',
      icon: ShoppingBag,
      badge: `${catalogItems.length}`,
      glowColor: 'bg-amber-500/20',
      iconBg: 'bg-amber-500/15',
      iconBorder: 'border-amber-500/30',
      iconColor: 'text-amber-400',
      statHighlight: !activeStoreModules.orders && activeStoreModules.bookings
        ? `${serviceItemsCount} خدمة ومختص معتمد`
        : activeStoreModules.orders && !activeStoreModules.bookings
        ? `${productItemsCount} صنف ومنتج بالمنيو`
        : `${catalogItems.length} صنف (${productItemsCount} منتج • ${serviceItemsCount} خدمة)`,
      isVisible: activeStoreModules.orders || activeStoreModules.bookings,
    },
    {
      id: 'inventory' as AdminTab,
      label: 'المخزون وتكاليف الأطباق والموردين',
      shortLabel: 'المخزون وتكلفة الأطباق',
      description: 'المواد الخام، هندسة وصفات المنيو، وقارئ فواتير الموردين الذكي بالتصوير',
      icon: Package,
      badge: 'جديد ⚡',
      glowColor: 'bg-orange-500/20',
      iconBg: 'bg-orange-500/15',
      iconBorder: 'border-orange-500/30',
      iconColor: 'text-orange-400',
      statHighlight: 'خصم تلقائي مع المبيعات • قارئ فواتير OCR',
      isVisible: activeStoreModules.inventory && activeStoreModules.orders,
    },
    {
      id: 'loyalty' as AdminTab,
      label: 'برنامج الولاء والمكافآت',
      shortLabel: 'برنامج الولاء',
      description: 'مستويات العضوية (Tiers)، المكافآت الترحيبية، وقسائم الخصم',
      icon: Gift,
      badge: !activeStoreModules.loyalty ? 'ترقية 🔒' : `${privileges.length}`,
      glowColor: 'bg-purple-500/20',
      iconBg: 'bg-purple-500/15',
      iconBorder: 'border-purple-500/30',
      iconColor: 'text-purple-400',
      statHighlight: !activeStoreModules.loyalty
        ? 'غير مشمول في باقة المتجر الحالية'
        : `${tiers.length} مستويات • ${privileges.length} مكافأة نشطة`,
      isVisible: true,
    },
    {
      id: 'customers' as AdminTab,
      label: 'قاعدة العملاء وسجل العمليات',
      shortLabel: 'العملاء والعمليات',
      description: 'سجل الزبائن، محفظة النقاط، تاريخ الزيارات، واستدعاء العملاء',
      icon: Users,
      badge: `${customers.length}`,
      glowColor: 'bg-blue-500/20',
      iconBg: 'bg-blue-500/15',
      iconBorder: 'border-blue-500/30',
      iconColor: 'text-blue-400',
      statHighlight: `${customers.length} عميل مسجل بالمتجر`,
      isVisible: true,
    },
    {
      id: 'pos_operations' as AdminTab,
      label: 'ورديات الكاشير والمصروفات',
      shortLabel: 'الورديات والمصروفات',
      description: 'إغلاق الورديات، حركة النقدية، المصروفات والإيرادات النثرية',
      icon: Receipt,
      badge: !activeStoreModules.pos ? 'ترقية 🔒' : 'جديد ⚡',
      glowColor: 'bg-teal-500/20',
      iconBg: 'bg-teal-500/15',
      iconBorder: 'border-teal-500/30',
      iconColor: 'text-teal-400',
      statHighlight: !activeStoreModules.pos
        ? 'غير مشمول في باقة المتجر الحالية'
        : 'مطابقة الصندوق والقيود النقدية',
      isVisible: activeStoreModules.pos,
    },
    {
      id: 'staff' as AdminTab,
      label: 'طاقم العمل ورموز الـ PIN',
      shortLabel: 'طاقم العمل والـ PIN',
      description: isPureLoyaltyMode
        ? 'إدارة موظفي مسح الولاء، المشرفين، رموز PIN السريعة، وصلاحيات الفروع'
        : 'إدارة الكاشيرية، المشرفين، رموز PIN السريعة، وصلاحيات الفروع',
      icon: ShieldCheck,
      badge: `${staffList.length}`,
      glowColor: 'bg-indigo-500/20',
      iconBg: 'bg-indigo-500/15',
      iconBorder: 'border-indigo-500/30',
      iconColor: 'text-indigo-400',
      statHighlight: `${staffList.length} موظف معتمد`,
      isVisible: true,
    },
    {
      id: 'branches' as AdminTab,
      label: activeStoreModules.orders
        ? 'الفروع والصالة وإدارة الطاولات'
        : 'الفروع والمواقع المعتمدة',
      shortLabel: activeStoreModules.orders ? 'الفروع والطاولات' : 'الفروع والمواقع',
      description: activeStoreModules.orders
        ? 'ساعات العمل، الفروع النشطة، طاولات الصالة، وملصقات QR الذكية'
        : 'ساعات العمل، الفروع النشطة، ومواقع إشعارات القرب الجغرافي (GPS)',
      icon: Building2,
      badge: 'محدث ⚡',
      glowColor: 'bg-cyan-500/20',
      iconBg: 'bg-cyan-500/15',
      iconBorder: 'border-cyan-500/30',
      iconColor: 'text-cyan-400',
      statHighlight: `${branches.length} فرع مسجل`,
      isVisible: true,
    },
    {
      id: 'settings' as AdminTab,
      label: isPureLoyaltyMode ? 'إعدادات المتجر والهوية والاشتراك' : 'الإعدادات والفوترة وطرق الدفع',
      shortLabel: 'الإعدادات والفوترة',
      description: isPureLoyaltyMode
        ? 'الهوية والألوان، بطاقة المحفظة الرقمية، الأمان، والاشتراك'
        : 'سياسة الدفع (أونلاين/كاش)، الهوية والألوان، والاشتراك',
      icon: Sliders,
      badge: isStoreSuspended
        ? 'معلق ⚠️'
        : subscriptionInfo?.requiresRenewal
        ? 'تجديد ⚠️'
        : subscriptionInfo?.status === 'trial'
        ? `${Math.max(1, Math.ceil(subscriptionInfo.daysLeft))} ${Math.ceil(subscriptionInfo.daysLeft) === 1 ? 'يوم' : Math.ceil(subscriptionInfo.daysLeft) === 2 ? 'يومان' : 'أيام'}`
        : 'نشط ✅',
      glowColor: 'bg-amber-500/20',
      iconBg: 'bg-amber-500/15',
      iconBorder: 'border-amber-500/30',
      iconColor: 'text-amber-400',
      statHighlight: isPureLoyaltyMode ? 'الهوية، المحفظة الرقمية والاشتراك' : 'بوابة الدفع الإلكتروني والاشتراك',
      isVisible: true,
    },
  ];

  const tabsConfig = rawTabsConfig.filter((t) => t.isVisible);

  useEffect(() => {
    if (activeTab !== 'hub' && !tabsConfig.some((t) => t.id === activeTab)) {
      setActiveTab('hub');
    }
  }, [tabsConfig, activeTab]);

  const currentTabConfig = tabsConfig.find((t) => t.id === activeTab);

  if (!authenticatedAdmin) {
    return (
      <StaffLoginGate
        store={store}
        requiredRole="admin"
        onAuthenticated={(staff) => {
          setAuthenticatedAdmin(staff);
          loadAdminData();
        }}
      />
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-fade-in text-slate-200">
      
      {/* 🚀 Global Sticky Trial Banner with Precision Countdown (Days, Hours, Minutes) */}
      {isTrial && (
        <div className="sticky top-2 z-40 animate-fade-in">
          <div className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-amber-500/25 via-slate-900/95 to-amber-500/15 border border-amber-500/50 shadow-2xl backdrop-blur-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
            <div className="flex items-center space-x-3.5 rtl:space-x-reverse min-w-0">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-amber-500 to-amber-400 text-slate-950 flex items-center justify-center font-black shadow-lg shadow-amber-500/25 shrink-0">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-xs sm:text-sm font-black text-white">
                    فترة التجربة المجانية نشطة
                  </h4>
                  <div className="flex items-center gap-1.5 bg-slate-950/80 border border-amber-500/40 px-3 py-1 rounded-full text-amber-300 text-[11px] font-mono font-black shadow-inner">
                    <Clock className="w-3.5 h-3.5 text-amber-400 animate-pulse shrink-0" />
                    <span>
                      متبقي {trialCountdown.days} {trialCountdown.days === 1 ? 'يوم' : trialCountdown.days === 2 ? 'يومان' : trialCountdown.days <= 10 ? 'أيام' : 'يوماً'} و {String(trialCountdown.hours).padStart(2, '0')} ساعة و {String(trialCountdown.minutes).padStart(2, '0')} دقيقة
                    </span>
                  </div>
                </div>
                <p className="text-[11px] sm:text-xs text-slate-300 truncate mt-0.5">
                  استمتع بكافة ميزات المنصة المفتوحة. اشترك في باقة متجرك لتثبيت الحساب والاستمرار دون انقطاع.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleNavigateToBilling}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-black text-xs sm:text-sm transition-all duration-200 flex items-center justify-center space-x-1.5 rtl:space-x-reverse shadow-lg shadow-amber-500/25 shrink-0 hover:scale-[1.02] active:scale-[0.98]"
            >
              <Zap className="w-4 h-4 fill-current" />
              <span>اشترك الآن 🚀</span>
            </button>
          </div>
        </div>
      )}

      {/* ⚠️ Grace Period Sticky Warning Banner (Non-disruptive early warning) */}
      {!isTrial && (subscriptionInfo?.inGracePeriod || store.in_grace_period) && !isStoreSuspended && (
        <div className="sticky top-2 z-40 animate-fade-in">
          <div className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-orange-600/30 via-slate-900/95 to-amber-600/20 border border-orange-500/60 shadow-2xl backdrop-blur-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
            <div className="flex items-center space-x-3.5 rtl:space-x-reverse min-w-0">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-orange-500 to-amber-500 text-slate-950 flex items-center justify-center font-black shadow-lg shadow-orange-500/25 shrink-0">
                <AlertTriangle className="w-5 h-5 text-slate-950" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-xs sm:text-sm font-black text-orange-400">
                    تنبيه: أنت الآن في فترة السماح المؤقتة (Grace Period)
                  </h4>
                  <div className="flex items-center gap-1.5 bg-slate-950/80 border border-orange-500/40 px-3 py-1 rounded-full text-orange-300 text-[11px] font-mono font-black shadow-inner">
                    <Clock className="w-3.5 h-3.5 text-orange-400 animate-pulse shrink-0" />
                    <span>
                      متبقي {subscriptionInfo?.graceDaysLeft ?? store.grace_period_days ?? 3} {((subscriptionInfo?.graceDaysLeft ?? store.grace_period_days ?? 3) === 1 ? 'يوم' : (subscriptionInfo?.graceDaysLeft ?? store.grace_period_days ?? 3) === 2 ? 'يومان' : 'أيام')} قبل الإيقاف التلقائي
                    </span>
                  </div>
                </div>
                <p className="text-[11px] sm:text-xs text-slate-300 truncate mt-0.5">
                  انتهت دورة اشتراكك الحالي. تم تفعيل مهلة سماح إضافية للحفاظ على استمرارية نقاط البيع والخدمات. يرجى التجديد لتجنب تعليق المتجر.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleNavigateToBilling}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 text-slate-950 font-black text-xs sm:text-sm transition-all duration-200 flex items-center justify-center space-x-1.5 rtl:space-x-reverse shadow-lg shadow-orange-500/25 shrink-0 hover:scale-[1.02] active:scale-[0.98]"
            >
              <RefreshCw className="w-4 h-4" />
              <span>تجديد الاشتراك الآن ⚡</span>
            </button>
          </div>
        </div>
      )}

      {/* 👑 Executive Command Header */}
      <div className={`relative overflow-hidden rounded-3xl border p-5 sm:p-6 shadow-2xl backdrop-blur-xl transition-colors ${
        isDarkTheme
          ? 'bg-slate-900/90 border-slate-800'
          : isWarmTheme
          ? 'bg-[#FAF6F0] border-[#EFE6D8]'
          : 'bg-white border-slate-200 shadow-sm'
      }`}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 relative z-10">
          {/* Manager & Store Info */}
          <div className="flex items-center space-x-3.5 rtl:space-x-reverse">
            <div className={`w-12 h-12 rounded-full border flex items-center justify-center shadow-inner shrink-0 overflow-hidden ${
              isDarkTheme ? 'bg-slate-800/80 border-slate-700/60' : 'bg-slate-100 border-slate-200'
            }`}>
              {store.logo_url ? (
                <img
                  src={store.logo_url}
                  alt={store.name}
                  className="w-full h-full object-cover rounded-full"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-tr from-amber-500 to-amber-300 flex items-center justify-center text-slate-950 font-black text-lg">
                  {store.name.slice(0, 1)}
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center space-x-2 rtl:space-x-reverse flex-wrap gap-y-1">
                <h2 className={`text-base sm:text-lg font-bold ${isDarkTheme ? 'text-white' : 'text-slate-900'}`}>
                  أهلاً بك، {authenticatedAdmin.name}
                </h2>
                <span className={`text-[10px] font-semibold px-2.5 py-0.5 rounded-full border ${
                  isDarkTheme ? 'bg-slate-800 text-slate-300 border-slate-700' : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}>
                  مدير المتجر المعتمد
                </span>
                {store.custom_domain && (
                  <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                    isDarkTheme ? 'bg-slate-800 text-slate-300 border-slate-700' : 'bg-slate-100 text-slate-700 border-slate-200'
                  }`}>
                    🌐 {store.custom_domain}
                  </span>
                )}
              </div>
              <p className={`text-xs font-mono mt-0.5 flex items-center gap-1.5 flex-wrap ${isDarkTheme ? 'text-slate-400' : 'text-slate-500'}`}>
                <span>لوحة القيادة التنفيذية: <strong className={`font-sans ${isDarkTheme ? 'text-slate-200' : 'text-slate-800'}`}>{store.name}</strong> (/{store.slug})</span>
                {(store.store_code || store.id) && (
                  <span
                    title="كود المتجر التعريفي السريع"
                    className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-500 font-extrabold tracking-wider"
                  >
                    كود المتجر: {store.store_code || `${getTenantStoreCodePrefix((store as any).tenant_id)}-${store.id.replace(/-/g, '').substring(0, 4).toUpperCase()}`}
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Header Action Buttons */}
          <div className="flex items-center gap-2.5 self-start lg:self-auto flex-wrap">
            <NotificationBell
              portalName={store.name || 'لوحة التاجر'}
              portalFilter="store"
              storeId={store.id}
            />

            <button
              type="button"
              onClick={() => setShowLoyaltyQrModal(true)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition flex items-center space-x-1.5 rtl:space-x-reverse shadow-md active:scale-95 ${
                isDarkTheme
                  ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/40 shadow-emerald-500/5'
                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border-emerald-200'
              }`}
            >
              <QrCode className="w-3.5 h-3.5 text-emerald-400" />
              <span>باركود بطاقة الولاء</span>
            </button>

            <button
              type="button"
              onClick={() => setShowQuickLinksModal(true)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition flex items-center space-x-1.5 rtl:space-x-reverse shadow-md active:scale-95 ${
                isDarkTheme
                  ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/40 shadow-amber-500/5'
                  : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-200'
              }`}
            >
              <Share2 className="w-3.5 h-3.5 text-amber-500" />
              <span>روابط ومشاركة المتجر 🔗</span>
            </button>

            <button
              onClick={() => {
                const staffPortalLabel = !activeStoreModules.pos
                  ? '📷 *2. رابط بوابة ماسح الولاء للموظفين:*'
                  : '⚡ *2. رابط شاشة الكاشير السريعة (POS):*';
                const plainText = `مرحباً بك في ${store.name} ⚡\n\n💼 *1. رابط لوحة تحكم وإدارة المتجر (المدير):*\n${adminUrl}\n\n${staffPortalLabel}\n${posUrl}\n\n📱 *3. رابط بطاقة ومحفظة الزبائن:*\n${custUrl}`;
                window.open(`https://wa.me/?text=${encodeURIComponent(plainText)}`, '_blank');
              }}
              className={`px-3.5 py-2 rounded-xl border font-semibold text-xs flex items-center space-x-1.5 rtl:space-x-reverse transition active:scale-95 ${
                isDarkTheme
                  ? 'bg-slate-800/90 hover:bg-emerald-950/40 text-slate-300 hover:text-emerald-400 border-slate-700/80 hover:border-emerald-500/40'
                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 hover:text-emerald-900 border-emerald-200'
              }`}
            >
              <Send className="w-3.5 h-3.5 text-emerald-500" />
              <span className="hidden sm:inline">واتساب</span>
            </button>

            <button
              onClick={handleLogout}
              className={`px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center space-x-1.5 rtl:space-x-reverse transition active:scale-95 ${
                isDarkTheme
                  ? 'bg-slate-800/90 hover:bg-red-950/60 text-slate-300 hover:text-red-400 border border-slate-700 hover:border-red-500/40'
                  : 'bg-slate-100 hover:bg-red-50 text-slate-600 hover:text-red-600 border-slate-200 hover:border-red-200'
              }`}
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">تسجيل الخروج</span>
            </button>
          </div>
        </div>
      </div>

      {/* 🔗 Luxury Quick Shareable Links Modal Dialog (Rendered outside header stacking context) */}
      {showQuickLinksModal && (
          <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-3 sm:p-4 animate-fade-in">
            <div className="w-full max-w-xl max-h-[88dvh] overflow-y-auto bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-6 shadow-2xl space-y-5 animate-scale-up">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                    <Share2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-white">روابط ومشاركة متجر {store.name}</h3>
                    <p className="text-[11px] text-slate-400">انسخ الروابط أو افتحها مباشرة في المتصفح</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowQuickLinksModal(false)}
                  className="w-8 h-8 rounded-xl bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                {/* 1. رابط الزبائن PWA */}
                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800/80 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Smartphone className="w-4 h-4 text-emerald-400" />
                      <span>رابط بطاقة وتطبيق الزبائن (PWA)</span>
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          setShowQuickLinksModal(false);
                          setShowLoyaltyQrModal(true);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 text-[11px] font-bold flex items-center gap-1 transition"
                      >
                        <QrCode className="w-3 h-3" />
                        <span>باركود وطباعة</span>
                      </button>
                      <a
                        href={custUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-bold flex items-center gap-1 transition"
                      >
                        <ExternalLink className="w-3 h-3 text-slate-400" />
                        <span>فتح</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(custUrl, 'cust_link')}
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 text-[11px] font-bold flex items-center gap-1 transition"
                      >
                        {copiedLinkKey === 'cust_link' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedLinkKey === 'cust_link' ? 'تم النسخ!' : 'نسخ'}</span>
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-400 font-mono truncate select-all bg-slate-900/60 p-2 rounded-xl border border-slate-800/60">{custUrl}</p>
                </div>

                {/* 2. رابط الكاشير POS أو بوابة ماسح الولاء */}
                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800/80 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Globe className="w-4 h-4 text-amber-400" />
                      <span>
                        {!activeStoreModules.pos
                          ? 'رابط بوابة ماسح الولاء للموظفين (Scanner) 📷'
                          : 'رابط شاشة الكاشير السريعة (POS)'}
                      </span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <a
                        href={posUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-bold flex items-center gap-1 transition"
                      >
                        <ExternalLink className="w-3 h-3 text-slate-400" />
                        <span>فتح</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(posUrl, 'pos_link')}
                        className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 text-[11px] font-bold flex items-center gap-1 transition"
                      >
                        {copiedLinkKey === 'pos_link' ? <Check className="w-3 h-3 text-amber-400" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedLinkKey === 'pos_link' ? 'تم النسخ!' : 'نسخ'}</span>
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-400 font-mono truncate select-all bg-slate-900/60 p-2 rounded-xl border border-slate-800/60">{posUrl}</p>
                </div>

                {/* 3. رابط لوحة تحكم التاجر */}
                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800/80 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-purple-400" />
                      <span>رابط لوحة تحكم وإدارة المتجر (Admin)</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(adminUrl, 'admin_link')}
                      className="px-2.5 py-1 rounded-lg bg-purple-500/15 text-purple-300 border border-purple-500/30 hover:bg-purple-500/25 text-[11px] font-bold flex items-center gap-1 transition"
                    >
                      {copiedLinkKey === 'admin_link' ? <Check className="w-3 h-3 text-purple-400" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedLinkKey === 'admin_link' ? 'تم النسخ!' : 'نسخ'}</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-400 font-mono truncate select-all bg-slate-900/60 p-2 rounded-xl border border-slate-800/60">{adminUrl}</p>
                </div>
              </div>

              {/* Action Buttons: WhatsApp & Close */}
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => {
                    const staffPortalLabel = !activeStoreModules.pos
                      ? '📷 *2. رابط بوابة ماسح الولاء للموظفين:*'
                      : '⚡ *2. رابط شاشة الكاشير السريعة (POS):*';
                    const plainText = `مرحباً بك في ${store.name} ⚡\n\n💼 *1. رابط لوحة تحكم وإدارة المتجر (المدير):*\n${adminUrl}\n\n${staffPortalLabel}\n${posUrl}\n\n📱 *3. رابط بطاقة ومحفظة الزبائن:*\n${custUrl}`;
                    window.open(`https://wa.me/?text=${encodeURIComponent(plainText)}`, '_blank');
                  }}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-2 transition shadow-md shadow-emerald-600/20"
                >
                  <Send className="w-4 h-4" />
                  <span>إرسال الروابط عبر الواتساب 📲</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowQuickLinksModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs transition"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        )}

        <LoyaltyQrPosterModal
          isOpen={showLoyaltyQrModal}
          onClose={() => setShowLoyaltyQrModal(false)}
          store={store}
          walletConfig={currentWalletConfig}
          customerUrl={custUrl}
        />

      {/* 🧪 Simulation Notice Toast */}
      {simulationNotice && (
        <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-bold animate-fade-in flex items-center justify-between shadow-lg">
          <div className="flex items-center space-x-2 rtl:space-x-reverse">
            <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{simulationNotice}</span>
          </div>
          <button onClick={() => setSimulationNotice(null)} className="text-amber-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ⚠️ Urgent Renewal Alert Banner */}
      {!isStoreSuspended && subscriptionInfo?.requiresRenewal && (
        <div className="p-4 rounded-3xl bg-gradient-to-r from-amber-500/20 via-slate-900 to-amber-500/10 border border-amber-500/40 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-fade-in">
          <div className="flex items-center space-x-3.5 rtl:space-x-reverse">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
              <AlertTriangle className="w-5 h-5 animate-bounce" />
            </div>
            <div>
              <h4 className="text-sm font-black text-amber-300">
                {(subscriptionInfo?.daysLeft ?? 0) <= 0
                  ? 'تنبيه الاشتراك: انتهت فترة اشتراك متجرك — بادر بالاشتراك الآن!'
                  : (() => {
                      const d = Math.max(1, Math.ceil(subscriptionInfo?.daysLeft ?? 1));
                      const label = d === 1 ? 'يوم واحد' : d === 2 ? 'يومان' : `${d} أيام`;
                      return `تنبيه تجديد الاشتراك: متبقي ${label} على انتهاء اشتراك متجرك!`;
                    })()}
              </h4>
              <p className="text-xs text-slate-300 mt-0.5">
                بادر بالاشتراك وتجديد باقة المتجر لضمان استمرار عمل الخدمة دون توقف.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isPayingRenewal}
            onClick={() => handlePayRenewal('mada')}
            className="px-5 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-black font-black text-xs transition flex items-center justify-center space-x-2 rtl:space-x-reverse shadow-lg shadow-amber-500/20 shrink-0 disabled:opacity-50"
          >
            <CreditCard className="w-4 h-4" />
            <span>{isPayingRenewal ? 'جاري التنفيذ...' : 'اشترك الآن'}</span>
          </button>
        </div>
      )}

      {/* 🧭 Executive Hub & Focused Workspace View */}
      {!isStoreSuspended && (
        <>
          {activeTab === 'hub' ? (
            <div className="space-y-6 animate-fade-in">
              {/* Executive Welcome & Key Metrics Strip */}
              <div className="rounded-3xl p-5 sm:p-6 bg-gradient-to-r from-slate-900 via-slate-900/95 to-slate-950 border border-slate-800 shadow-2xl relative overflow-hidden">
                <div className="absolute top-0 left-0 w-96 h-96 bg-amber-500/5 rounded-full blur-3xl pointer-events-none -ml-20 -mt-20" />
                <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
                      <span className="text-xs font-bold text-emerald-400">لوحة التحكم المركزية نشطة ومحدثة لحظياً</span>
                    </div>
                    <h3 className="text-xl sm:text-2xl font-black text-white mt-1">
                      أقسام وإدارة المتجر التنفيذية ⚡
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-2xl leading-relaxed">
                      اختر أحد الأقسام بالأسفل لإدارته والتحكم فيه بشكل كامل. عند فتح أي قسم يختفي باقي الأقسام للتركيز ويمكنك العودة في أي لحظة.
                    </p>
                  </div>

                  {/* Quick Counters */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {(activeStoreModules.orders || activeStoreModules.bookings) && (
                      <div className="px-3.5 py-2 rounded-2xl bg-slate-950/80 border border-slate-800 text-center">
                        <span className="text-[10px] text-slate-400 block font-bold">المنتجات والخدمات</span>
                        <span className="text-base font-black text-amber-400 font-mono">{catalogItems.length}</span>
                      </div>
                    )}
                    <div className="px-3.5 py-2 rounded-2xl bg-slate-950/80 border border-slate-800 text-center">
                      <span className="text-[10px] text-slate-400 block font-bold">قاعدة العملاء</span>
                      <span className="text-base font-black text-blue-400 font-mono">{customers.length}</span>
                    </div>
                    <div className="px-3.5 py-2 rounded-2xl bg-slate-950/80 border border-slate-800 text-center">
                      <span className="text-[10px] text-slate-400 block font-bold">المكافآت النشطة</span>
                      <span className="text-base font-black text-purple-400 font-mono">{privileges.length}</span>
                    </div>
                    <div className="px-3.5 py-2 rounded-2xl bg-slate-950/80 border border-slate-800 text-center">
                      <span className="text-[10px] text-slate-400 block font-bold">الفروع المعتمدة</span>
                      <span className="text-base font-black text-cyan-400 font-mono">{branches.length}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 🔲 The 8 Executive Section Cards (المربعات) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
                {tabsConfig.map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(tab.id);
                        window.scrollTo({ top: 300, behavior: 'smooth' });
                      }}
                      className="group relative rounded-3xl p-6 bg-slate-900/90 hover:bg-slate-800/95 border border-slate-800 hover:border-amber-500/50 shadow-xl hover:shadow-2xl hover:shadow-amber-500/10 transition-all duration-300 text-right flex flex-col justify-between overflow-hidden cursor-pointer hover:-translate-y-1 active:scale-[0.99]"
                    >
                      {/* Ambient Glow Corner */}
                      <div className={`absolute top-0 left-0 w-28 h-28 ${tab.glowColor} rounded-full blur-2xl pointer-events-none opacity-40 group-hover:opacity-80 transition-opacity`} />

                      {/* Top Row: Icon & Badge */}
                      <div className="flex items-center justify-between w-full relative z-10 mb-4">
                        <div className={`w-12 h-12 rounded-2xl ${tab.iconBg} border ${tab.iconBorder} flex items-center justify-center ${tab.iconColor} shadow-inner group-hover:scale-110 group-hover:shadow-lg transition-transform duration-300`}>
                          <Icon className="w-6 h-6" />
                        </div>
                        {tab.badge !== null && (
                          <span className="text-[11px] font-mono font-bold px-3 py-1 rounded-full bg-slate-950/80 border border-slate-800 text-amber-300 shadow-sm">
                            {tab.badge}
                          </span>
                        )}
                      </div>

                      {/* Title & Description */}
                      <div className="relative z-10 space-y-2 mb-6">
                        <h4 className="text-base sm:text-lg font-black text-white group-hover:text-amber-400 transition-colors flex items-center justify-between">
                          <span>{tab.label}</span>
                        </h4>
                        <p className="text-xs text-slate-400 group-hover:text-slate-300 transition-colors leading-relaxed line-clamp-2">
                          {tab.description}
                        </p>
                      </div>

                      {/* Bottom Footer: Stat Highlight & Arrow Button */}
                      <div className="relative z-10 pt-4 border-t border-slate-800/80 flex items-center justify-between w-full">
                        <span className="text-[11px] font-mono font-bold text-slate-300 bg-slate-950/70 px-2.5 py-1 rounded-xl border border-slate-800/80 truncate max-w-[70%]">
                          {tab.statHighlight}
                        </span>
                        <div className="flex items-center gap-1 text-xs font-black text-amber-400 group-hover:text-amber-300 shrink-0">
                          <span>فتح القسم</span>
                          <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-1 transition-transform" />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            /* ⬅️ Focused Active Workspace Navigation Header (When a tile is open) */
            <div className={`rounded-2xl p-3.5 sm:p-4 border shadow-xl backdrop-blur-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 sticky top-2 z-30 animate-fade-in transition-colors ${
              isDarkTheme
                ? 'bg-slate-900/95 border-slate-800 text-slate-100'
                : isWarmTheme
                ? 'bg-[#FAF6F0]/95 border-[#EFE6D8] text-[#2A1F17]'
                : 'bg-white/95 border-slate-200 text-slate-900'
            }`}>
              {/* Back to Hub Button & Section Title */}
              <div className="flex items-center gap-3 flex-wrap min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('hub');
                    window.scrollTo({ top: 200, behavior: 'smooth' });
                  }}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs sm:text-sm flex items-center gap-2 shadow-lg shadow-amber-500/20 transition-all hover:scale-[1.02] active:scale-95 group shrink-0"
                >
                  <ArrowRight className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
                  <span>العودة للوحة الرئيسية (كافة الأقسام)</span>
                </button>

                <div className={`h-6 w-px hidden sm:block ${isDarkTheme ? 'bg-slate-800' : 'bg-slate-200'}`} />

                {/* Current Section Title & Icon */}
                {currentTabConfig && (
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-8 h-8 rounded-xl ${currentTabConfig.iconBg} border ${currentTabConfig.iconBorder} flex items-center justify-center ${currentTabConfig.iconColor} shrink-0`}>
                      <currentTabConfig.icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className={`text-sm sm:text-base font-black truncate ${isDarkTheme ? 'text-white' : 'text-slate-900'}`}>
                          {currentTabConfig.label}
                        </h3>
                        {currentTabConfig.badge && (
                          <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                            isDarkTheme ? 'bg-slate-800 border-slate-700 text-amber-300' : 'bg-amber-50 border-amber-200 text-amber-800'
                          }`}>
                            {currentTabConfig.badge}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Quick Jump Dropdown & Close X Button */}
              <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                <span className={`text-[11px] hidden lg:inline font-bold ${isDarkTheme ? 'text-slate-400' : 'text-slate-500'}`}>انتقال سريع:</span>
                <select
                  value={activeTab}
                  onChange={(e) => setActiveTab(e.target.value as AdminTab)}
                  className={`text-xs font-bold rounded-xl px-3 py-2 outline-none border transition cursor-pointer ${
                    isDarkTheme
                      ? 'bg-slate-950 border-slate-800 hover:border-slate-700 text-slate-200 focus:border-amber-500'
                      : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800 focus:border-amber-500 shadow-sm'
                  }`}
                >
                  <option value="hub">⬅️ لوحة الأقسام (الرئيسية)</option>
                  {tabsConfig.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setActiveTab('hub')}
                  title="إغلاق القسم والعودة للرئيسية (X)"
                  className={`w-8 h-8 rounded-xl border flex items-center justify-center transition ${
                    isDarkTheme
                      ? 'bg-slate-800/90 hover:bg-red-500/20 text-slate-400 hover:text-red-400 border-slate-700/80 hover:border-red-500/40'
                      : 'bg-slate-100 hover:bg-red-50 text-slate-500 hover:text-red-600 border-slate-200 hover:border-red-200'
                  }`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* ========================================== */}
      {/* 🔒 1. شاشة الإيقاف المؤقت بقرار إداري / بطلب المتجر (مع بقاء الاشتراك سارياً ومحفوظاً) */}
      {/* ========================================== */}
      {isStoreSuspended && isSubscriptionValidInFuture && (
        <div className="rounded-3xl p-6 sm:p-10 bg-slate-900/95 border-2 border-amber-500/40 shadow-2xl space-y-6 animate-fade-in relative overflow-hidden backdrop-blur-xl">
          <div className="absolute top-0 right-0 w-80 h-80 bg-amber-500/10 rounded-full blur-3xl pointer-events-none -mr-24 -mt-24"></div>
          <div className="max-w-2xl mx-auto text-center space-y-5">
            <div className="w-20 h-20 rounded-3xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 mx-auto shadow-inner">
              <PauseCircle className="w-10 h-10" />
            </div>

            <span className="px-3.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-400 text-xs font-black">
              حساب المتجر موقوف مؤقتاً ⏸️
            </span>

            <h2 className="text-2xl sm:text-3xl font-black text-white">
              تم إيقاف تشغيل المتجر مؤقتاً
            </h2>

            <div className="p-5 rounded-2xl bg-slate-950/90 border border-slate-800 text-slate-300 text-xs sm:text-sm space-y-3 text-right">
              <p className="leading-relaxed">
                تم إيقاف تشغيل واجهات المتجر ونقاط البيع مؤقتاً من قبل إدارة المنصة (بناءً على طلبكم أو لأسباب إدارية وتشغيلية).
              </p>
              <div className="flex items-center gap-2 text-emerald-400 font-bold pt-2 border-t border-slate-800">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  اشتراككم وباقاتكم سارية المفعول حتى تاريخ: <strong className="text-white font-mono text-sm">{new Date(store.subscription_end_date!).toLocaleDateString('ar-SA')} ({new Date(store.subscription_end_date!).toISOString().split('T')[0]})</strong>
                </span>
              </div>
              <p className="text-slate-400 text-[11px]">
                جميع بيانات متجركم، العملاء، النقاط، وسجلات الكاشير محفوظة بأمان تام. لإعادة تشغيل وتنشيط المتجر فوراً، يرجى التواصل مع إدارة منصة {activeTenant.brandName}.
              </p>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => {
                  const text = encodeURIComponent(`السلام عليكم، بخصوص متجر (${store.name} - ${store.slug}) نود طلب إعادة تنشيط وتشغيل المتجر على منصة ${activeTenant.brandName}.`);
                  if (supportWaNumber) {
                    window.open(`https://wa.me/${supportWaNumber}?text=${text}`, '_blank');
                  }
                }}
                className="px-6 py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-400 hover:from-emerald-400 hover:to-emerald-300 text-slate-950 font-black text-xs sm:text-sm shadow-xl shadow-emerald-500/20 transition flex items-center justify-center gap-2 mx-auto hover:scale-105"
              >
                <Send className="w-4 h-4" />
                <span>تواصل مع إدارة المنصة لإعادة التنشيط (WhatsApp) 💬</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================== */}
      {/* 🔒 2. PAYWALL LOCK SCREEN: When Subscription / Trial Expired */}
      {/* ========================================== */}
      {isStoreSuspended && !isSubscriptionValidInFuture && (
        <div className="rounded-3xl p-6 sm:p-10 bg-slate-900/95 border-2 border-rose-500/40 shadow-2xl space-y-8 animate-fade-in relative overflow-hidden backdrop-blur-xl">
          {/* Background Glow */}
          <div className="absolute top-0 right-0 w-80 h-80 bg-rose-500/10 rounded-full blur-3xl pointer-events-none -mr-24 -mt-24"></div>
          <div className="absolute bottom-0 left-0 w-80 h-80 bg-amber-500/10 rounded-full blur-3xl pointer-events-none -ml-24 -mb-24"></div>

          <div className="max-w-3xl mx-auto text-center space-y-4">
            <div className="w-20 h-20 rounded-3xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400 mx-auto shadow-inner">
              <Lock className="w-10 h-10" />
            </div>

            <span className="px-3.5 py-1 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-400 text-xs font-black uppercase tracking-wider">
              {subscriptionInfo?.requiresSetup || !store.setup_fee_paid
                ? storeTrialDays > 0
                  ? `انتهت فترة التجربة المجانية (${storeTrialDays} يوم)`
                  : 'الحساب بانتظار تفعيل الاشتراك'
                : 'انتهت فترة اشتراك المتجر'}
            </span>

            <h2 className="text-2xl sm:text-3xl font-black text-white">
              {subscriptionInfo?.requiresSetup || !store.setup_fee_paid
                ? 'تفعيل حساب المتجر وسداد الاشتراك'
                : 'تجديد الاشتراك واختيار الباقة لاستئناف الخدمة فوراً'}
            </h2>

            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-xl mx-auto">
              جميع بيانات متجرك، حركات العملاء، نقاط الولاء، وكافة إعدادات الكاشير محفوظة بأمان تام في قاعدة البيانات.
              اختر باقة الاشتراك المناسبة لنشاطك لسدادها واستئناف لوحة التحكم وشاشة الكاشير فوراً.
            </p>
          </div>

          {/* Dynamic Billing Plans Grid */}
          {showPlansInStoreAdmin ? (() => {
            const activePaywallPlans = allPlans.filter((p) => p.active !== false);
            const hasAnyMonthlyPlan = activePaywallPlans.some((p) => Number(p.monthly_amount || 0) > 0);
            const rawBankIban = (platformPaymentConfig?.bank_details?.iban || '').replace(/\s+/g, '');
            const hasRealBankIban = Boolean(rawBankIban) && !/0{10,}/.test(rawBankIban);

            return (
          <div className="max-w-5xl mx-auto space-y-6">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-amber-400" />
                <h3 className="text-base font-black text-white">باقات وخطط الاشتراك المعتمدة</h3>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {hasAnyMonthlyPlan ? (
                  <div className="p-0.5 rounded-full bg-slate-950 border border-slate-800 flex items-center text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setMerchantBillingCycle('MONTHLY')}
                      className={`px-3 py-1 rounded-full transition ${
                        merchantBillingCycle === 'MONTHLY'
                          ? 'bg-amber-500 text-slate-950 font-black'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      شهري
                    </button>
                    <button
                      type="button"
                      onClick={() => setMerchantBillingCycle('YEARLY')}
                      className={`px-3 py-1 rounded-full transition ${
                        merchantBillingCycle === 'YEARLY'
                          ? 'bg-emerald-500 text-slate-950 font-black'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      سنوي
                    </button>
                  </div>
                ) : (
                  <span className="text-[11px] px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-black">
                    🗓️ اشتراكات سنوية فقط (12 شهر)
                  </span>
                )}
                <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30 font-bold">
                  {activePaywallPlans.length} باقات متاحة
                </span>
              </div>
            </div>

            {isWhatsappTransferMode && hasRealBankIban && (
              <div className="p-4 rounded-2xl bg-slate-950/90 border border-emerald-500/30 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 text-right">
                  <span className="text-emerald-400 font-black block">🏦 بيانات التحويل البنكي الرسمية:</span>
                  <div className="text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
                    <span>البنك: <strong>{platformPaymentConfig?.bank_details?.bank_name}</strong></span>
                    <span>الحساب: <strong>{platformPaymentConfig?.bank_details?.account_name}</strong></span>
                    <span className="font-mono text-amber-300" dir="ltr">IBAN: {platformPaymentConfig?.bank_details?.iban}</span>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {activePaywallPlans.map((plan) => {
                  const isCurrent =
                    store.subscription_plan &&
                    (plan.name === store.subscription_plan ||
                      store.subscription_plan.includes(plan.name) ||
                      plan.name.includes(store.subscription_plan));
                  const hasMonthlyOption = Number(plan.monthly_amount || 0) > 0;
                  const effectiveCycle: 'MONTHLY' | 'YEARLY' = hasMonthlyOption ? merchantBillingCycle : 'YEARLY';
                  const isYr = effectiveCycle === 'YEARLY';
                  const monthlyBase = Number(plan.monthly_amount || plan.amount || 0);
                  const planPrice = isYr
                    ? Number(plan.yearly_amount || (monthlyBase * 10) || plan.amount || 0)
                    : monthlyBase;

                  return (
                    <div
                      key={plan.id || plan.code}
                      className={`rounded-3xl p-6 sm:p-7 space-y-6 flex flex-col justify-between transition-all duration-300 relative ${
                        isCurrent
                          ? 'bg-gradient-to-b from-slate-900 to-slate-950 border-2 border-amber-500 shadow-2xl shadow-amber-500/20 ring-2 ring-amber-500/30'
                          : 'bg-slate-950/80 border border-slate-800 hover:border-amber-500/50 hover:shadow-xl'
                      }`}
                    >
                      {isCurrent && (
                        <div className="absolute -top-3.5 right-6 px-3.5 py-1 rounded-full bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 text-slate-950 text-[11px] font-black shadow-lg shadow-amber-500/30 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-slate-950 stroke-[2.5]" />
                          <span>باقتك السابقة 👑</span>
                        </div>
                      )}

                      <div className="space-y-4">
                        {/* Plan Duration Badge */}
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold px-3 py-1 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 font-mono">
                            🗓️ {isYr ? 'سنة كاملة (12 شهر)' : getPlanDurationLabel(plan)}
                          </span>
                          {plan.code === 'PRO' || plan.name.includes('الاحترافية') ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-purple-500/15 text-purple-300 border border-purple-500/30">
                              الأكثر شمولاً 🚀
                            </span>
                          ) : plan.code === 'ADVANCED' || plan.name.includes('المتقدمة') ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-400 border border-amber-500/30">
                              الأكثر طلباً ⭐
                            </span>
                          ) : null}
                        </div>

                        {/* Title & Description */}
                        <div>
                          <h4 className="text-xl font-black text-white">{plan.name}</h4>
                          {plan.description && (
                            <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                              {plan.description}
                            </p>
                          )}
                        </div>

                        {/* Price Tag */}
                        <div className="space-y-1.5">
                          <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800/90 flex items-baseline justify-between">
                            <div>
                              <span className="text-3xl font-black text-amber-400 font-mono">
                                {planPrice.toLocaleString()}
                              </span>
                              <span className="text-xs text-slate-400 font-bold mr-1.5">
                                {plan.currency || 'ر.س'}
                              </span>
                            </div>
                            <span className="text-xs text-slate-400 font-medium">
                              / {isYr ? 'سنة' : getPlanPriceSuffix(plan)}
                            </span>
                          </div>
                          {plan.cumulative_note && (
                            <p className="text-[11px] text-emerald-400 font-semibold px-1">
                              {plan.cumulative_note}
                            </p>
                          )}
                        </div>

                        {/* Features List */}
                        <div className="space-y-2 pt-2 border-t border-slate-800/60">
                          <span className="text-[11px] font-bold text-slate-400 block">المميزات المضمنة:</span>
                          <ul className="space-y-2 text-xs text-slate-300">
                            {(plan.features || []).map((feat, fIdx) => (
                              <li key={fIdx} className="flex items-start gap-2 leading-relaxed">
                                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                                <span>{feat}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      {/* Action Button */}
                      <div className="pt-4 mt-2 border-t border-slate-800/80">
                        <button
                          type="button"
                          onClick={() => {
                            openSubscriptionCheckoutOrWhatsapp({
                              planName: plan.name,
                              cycle: effectiveCycle,
                              amount: planPrice,
                              title: `سداد واشتراك متجر [${store.name}] في ${plan.name}`,
                              itemDescription: `تفعيل باقة ${plan.name} (${isYr ? '+365 يوماً (12 شهر)' : '+30 يوماً'}) لكافة بوابات النظام`,
                              invoiceType: 'renewal',
                              planId: plan.id || plan.code,
                            });
                          }}
                          className="w-full py-3.5 rounded-2xl font-black text-xs shadow-xl transition flex items-center justify-center gap-2 hover:scale-[1.01] active:scale-[0.99] bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-400 hover:to-amber-300 text-slate-950 shadow-amber-500/20"
                        >
                          <span>اشترك الآن</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>

            {/* Approved Payment Methods Bar (online mode only) */}
            {!isWhatsappTransferMode && (
            <div className="rounded-2xl p-4 bg-slate-950/80 border border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-400">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>دفع آمن ومشفر 100% معتمد لجميع البنوك السعودية ومزودي الدفع:</span>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-3 py-1 rounded-xl bg-slate-900 border border-slate-800 text-white font-bold font-mono">مدى Mada</span>
                <span className="px-3 py-1 rounded-xl bg-slate-900 border border-slate-800 text-white font-bold font-mono">Apple Pay</span>
                <span className="px-3 py-1 rounded-xl bg-slate-900 border border-slate-800 text-white font-bold font-mono">Visa / MasterCard</span>
              </div>
            </div>
            )}
          </div>
            );
          })() : (
            <div className="max-w-xl mx-auto p-6 rounded-3xl bg-slate-950/90 border border-slate-800 text-center space-y-4">
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                لتفعيل أو تجديد اشتراك متجرك، يرجى التواصل مباشرة مع فريق {getActiveTenantConfig().brandName} عبر الواتساب.
              </p>
              <button
                type="button"
                onClick={() => openSubscriptionWhatsapp(store.subscription_plan || 'تفعيل المتجر', merchantBillingCycle, subscriptionInfo?.renewalAmount || 0)}
                className="px-6 py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs sm:text-sm inline-flex items-center gap-2 shadow-lg shadow-emerald-500/20 transition"
              >
                <MessageSquare className="w-4 h-4" />
                <span>التواصل لتفعيل الاشتراك عبر الواتساب 💬</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* ========================================== */}
      {/* 📊 TAB 1: الأداء والتحليلات المباشرة (Analytics & Direct Reports) */}
      {/* ========================================== */}
      {!isStoreSuspended && activeTab === 'analytics' && (
        <StoreAnalyticsView
          store={store}
          customers={customers}
          auditLogs={auditLogs}
          onExportCustomersCSV={handleExportCustomersCSV}
          onExportAuditLogsCSV={handleExportAuditLogsCSV}
        />
      )}

      {/* ========================================== */}
      {/* 🎁 TAB 3: برنامج الولاء والمكافآت (Unified Loyalty & Digital Cards) */}
      {/* ========================================== */}
      {!isStoreSuspended && activeTab === 'loyalty' && (() => {
        const currentMode = currentWalletConfig.loyalty_mode || 'points';
        const isStamps = currentMode === 'stamps';
        const registeredDevices = WalletPassService.getStoreRegistrations(store.id);
        const normalizedWelcome = normalizeWelcomeGiftForMode(currentMode, welcomeGiftType, welcomePoints);
        const effectiveWelcomeGiftType = normalizedWelcome.welcomeGiftType;
        const effectiveWelcomeStamps = Number(normalizedWelcome.welcomePoints || 1);

        return (
          <div className="space-y-6 animate-fade-in">
            {/* 👑 Top Executive Unified Mode & Welcome Setup Card (Shown cleanly on Loyalty Hub) */}
            {loyaltySection === 'hub' && (
              <div className="rounded-3xl p-4 sm:p-5 bg-slate-900/90 border border-slate-800 shadow-xl space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-slate-800/80">
                  <div>
                    <span className="text-[11px] font-bold text-amber-400">منظومة الولاء الموحدة للمتجر</span>
                    <div className="flex flex-wrap items-center gap-2 mt-0.5">
                      <h3 className="text-sm sm:text-base font-black text-white">
                        {isLoyaltyModeLocked ? 'إعدادات النمط والهدية الترحيبية' : 'اختر نمط الولاء المعتمد'}
                      </h3>
                      {isLoyaltyModeLocked && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] font-bold text-amber-300">
                          <Lock className="w-3 h-3 text-amber-400 shrink-0" />
                          <span>
                            مثبّت تلقائياً على ({isStamps ? 'بطاقة الأختام' : currentMode === 'cashback' ? 'الرصيد المسترد' : 'نظام النقاط'})
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                    <div className="flex items-center gap-2 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-800">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      <span className="text-[11px] font-bold text-slate-300">
                        النمط:{' '}
                        <strong className={isStamps ? 'text-amber-400' : 'text-purple-400'}>
                          {isStamps ? '☕ بطاقة الأختام' : currentMode === 'cashback' ? '💳 كاش باك' : '⭐ النقاط و VIP'}
                        </strong>
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowLoyaltyQrModal(true)}
                      className="px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 font-bold text-[11px] flex items-center gap-1.5 transition active:scale-95 shadow-sm"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>باركود وستاند البطاقة</span>
                    </button>
                  </div>
                </div>

                {loyaltySwitchError && (
                  <div className="p-3 rounded-2xl bg-rose-950/90 border border-rose-500/50 flex items-center gap-2 text-xs text-rose-200 font-bold">
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>{loyaltySwitchError}</span>
                  </div>
                )}

                {settingsSavedMessage && (
                  <div className="px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold flex items-center gap-2 animate-fade-in">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                    <span>{settingsSavedMessage}</span>
                  </div>
                )}

                {/* 2 Main Distinct Executive Modes (Only expanded when merchant has not locked a mode yet) */}
                {!isLoyaltyModeLocked && (
                  <>
                    <div className="p-2.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-2 text-[11px] text-emerald-300 font-bold">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>التبديل بين الأختام والنقاط متاح بحرية حالياً — سيتم تثبيت النمط تلقائياً بمجرد منح أول نقطة أو ختم لأول عميل.</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      {/* Mode 1: Stamps */}
                      <button
                        type="button"
                        onClick={() => {
                          const synced = normalizeWelcomeGiftForMode('stamps', welcomeGiftType, welcomePoints);
                          setWelcomeGiftType(synced.welcomeGiftType);
                          setWelcomePoints(synced.welcomePoints);
                          updateWalletSettings({
                            loyalty_mode: 'stamps',
                            lockscreen_message_template: 'أهلاً بك بالقرب من {store}! تفضل بزيارتنا ولديك {stamps} أختام ومكافأة بانتظارك ☕🎁',
                          });
                          setLoyaltySection('hub');
                        }}
                        className={`p-4 rounded-2xl border text-right transition-all duration-200 flex items-start gap-3.5 ${
                          isStamps
                            ? 'bg-amber-500/10 border-amber-500/60 shadow-lg shadow-amber-500/10 ring-2 ring-amber-500/30'
                            : 'bg-slate-950/70 border-slate-800 hover:border-slate-700 opacity-80 hover:opacity-100'
                        }`}
                      >
                        <div className={`w-11 h-11 rounded-2xl flex items-center justify-center text-xl shrink-0 ${
                          isStamps ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-800 text-slate-400'
                        }`}>
                          ☕
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-black text-sm text-white">بطاقة الأختام التراكمية (Buy X Get 1 Free)</span>
                            {isStamps && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 font-black text-[10px]">
                                النمط النشط ✓
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                            الخيار المفضل للكافيهات والمغاسل والصالونات والوجبات السريعة. يجمع العميل أختاماً ليصل إلى هديته المجانية فوراً دون رتب معقدة.
                          </p>
                        </div>
                      </button>

                      {/* Mode 2: Points & VIP Tiers */}
                      <button
                        type="button"
                        onClick={() => {
                          const synced = normalizeWelcomeGiftForMode('points', welcomeGiftType, welcomePoints);
                          setWelcomeGiftType(synced.welcomeGiftType);
                          setWelcomePoints(synced.welcomePoints);
                          updateWalletSettings({
                            loyalty_mode: 'points',
                            lockscreen_message_template: 'أهلاً بك بالقرب من {store}! لديك {points} نقطة ومكافآت بانتظارك 🎁',
                          });
                          setLoyaltySection('hub');
                        }}
                        className={`p-4 rounded-2xl border text-right transition-all duration-200 flex items-start gap-3.5 ${
                          !isStamps && currentMode !== 'cashback'
                            ? 'bg-purple-500/10 border-purple-500/60 shadow-lg shadow-purple-500/10 ring-2 ring-purple-500/30'
                            : 'bg-slate-950/70 border-slate-800 hover:border-slate-700 opacity-80 hover:opacity-100'
                        }`}
                      >
                        <div className={`w-11 h-11 rounded-2xl flex items-center justify-center text-xl shrink-0 ${
                          !isStamps && currentMode !== 'cashback' ? 'bg-purple-500/20 text-purple-300' : 'bg-slate-800 text-slate-400'
                        }`}>
                          👑
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-black text-sm text-white">نظام النقاط ومستويات VIP المدمجة</span>
                            {!isStamps && currentMode !== 'cashback' && (
                              <span className="px-2 py-0.5 rounded-full bg-purple-500 text-white font-black text-[10px]">
                                النمط النشط ✓
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                            الخيار المفضل للمطاعم ومتاجر التجزئة والبراندات. كل ريال = نقاط، مع ترقية تلقائية لفئات VIP (برونزي، فضي، ذهبي، Elite) وتغير فوري للون البطاقة.
                          </p>
                        </div>
                      </button>
                    </div>
                  </>
                )}

                {/* 🎯 شريط ملخص مضغوط قابل للفتح لإعدادات الاحتساب والهدية الترحيبية (لكلٍ من النقاط والأختام) */}
                {!isWelcomeSetupExpanded ? (
                  <div className="p-3 sm:px-4 sm:py-3 rounded-2xl bg-slate-950/80 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-900 border border-slate-800 text-slate-200 font-bold">
                        <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        {isStamps ? (
                          <span>هدف الكرت: <strong className="text-amber-400 font-mono">{currentWalletConfig.stamps_target || 6}</strong> أختام</span>
                        ) : (
                          <span>الاحتساب: <strong className="text-amber-400 font-mono">{pointsPerRiyal}</strong> نقطة / 1 ر.س</span>
                        )}
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-900 border border-slate-800 text-slate-200 font-bold">
                        <Gift className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        <span>
                          هدية الانضمام:{' '}
                          <strong className="text-emerald-300">
                            {effectiveWelcomeGiftType === 'STAMPS'
                              ? `${effectiveWelcomeStamps} ${effectiveWelcomeStamps === 1 ? 'ختم فوري' : effectiveWelcomeStamps === 2 ? 'ختمان فوريان' : 'أختام فورية'}`
                              : effectiveWelcomeGiftType === 'POINTS'
                              ? `${welcomePoints || 0} نقطة فورية`
                              : effectiveWelcomeGiftType === 'OFFER'
                              ? (welcomeOfferTitle || 'عرض خصم ترحيبي')
                              : 'بدون هدية'}
                          </strong>
                        </span>
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsWelcomeSetupExpanded(true)}
                      className="self-end sm:self-auto px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/30 text-xs font-bold flex items-center gap-1.5 transition"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      <span>تعديل الإعداد</span>
                    </button>
                  </div>
                ) : (
                  <div className="p-4 sm:p-5 rounded-3xl bg-slate-950/90 border border-amber-500/30 space-y-4 shadow-inner animate-fade-in">
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800/80">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-amber-400" />
                        <h4 className="text-xs sm:text-sm font-black text-white">
                          {isStamps ? 'إعدادات الهدية الترحيبية للأختام (للزبون الجديد)' : 'معدل الاحتساب والهدية الترحيبية المباشرة'}
                        </h4>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsWelcomeSetupExpanded(false)}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-[11px] font-bold flex items-center gap-1 transition"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>إغلاق</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                      {/* معدل احتساب النقاط (يظهر حصرياً عند اختيار نمط النقاط) */}
                      {!isStamps && (
                        <div className="md:col-span-5 space-y-1.5">
                          <label className="text-xs font-bold text-slate-300 block flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                            <span>معدل احتساب نقاط الولاء (نقاط لكل 1 ريال):</span>
                          </label>
                          <input
                            type="number"
                            step="1"
                            min="1"
                            value={pointsPerRiyal}
                            onChange={(e) => setPointsPerRiyal(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                            placeholder="1"
                            className="w-full bg-slate-900 border border-slate-800 focus:border-amber-400 rounded-2xl px-4 py-2.5 text-xs font-mono font-bold text-white outline-none transition"
                            required
                          />
                          <p className="text-[10px] text-slate-500">
                            مثال: 1 يعني أن إنفاق 100 ريال يمنح العميل 100 نقطة ولاء تلقائياً.
                          </p>
                        </div>
                      )}

                      {/* نوع الهدية الترحيبية */}
                      <div className={`${isStamps ? 'md:col-span-6' : 'md:col-span-4'} space-y-1.5`}>
                        <label className="text-xs font-bold text-slate-300 block flex items-center gap-1.5">
                          <Gift className="w-3.5 h-3.5 text-rose-400" />
                          <span>نوع الهدية الترحيبية للزبون الجديد:</span>
                        </label>
                        <select
                          value={effectiveWelcomeGiftType}
                          onChange={(e) => {
                            const nextType = e.target.value as 'POINTS' | 'STAMPS' | 'OFFER' | 'NONE';
                            const synced = normalizeWelcomeGiftForMode(
                              currentMode,
                              nextType,
                              nextType === 'STAMPS'
                                ? welcomePoints && Number(welcomePoints) >= 1 && Number(welcomePoints) <= 3
                                  ? welcomePoints
                                  : 1
                                : nextType === 'POINTS'
                                ? welcomePoints && Number(welcomePoints) >= 10
                                  ? welcomePoints
                                  : 50
                                : 0
                            );
                            setWelcomeGiftType(synced.welcomeGiftType);
                            setWelcomePoints(synced.welcomePoints);
                          }}
                          className="w-full bg-slate-900 border border-slate-800 focus:border-rose-400 rounded-2xl px-4 py-2.5 text-xs font-bold text-white outline-none transition cursor-pointer"
                        >
                          {isStamps ? (
                            <>
                              <option value="STAMPS">💮 ختم ترحيبي فوري مضاف لكرت الأختام</option>
                              <option value="OFFER">🏷️ قسيمة / عرض خصم ترحيبي خاص</option>
                              <option value="NONE">❌ بدون هدية ترحيبية</option>
                            </>
                          ) : (
                            <>
                              <option value="POINTS">🎁 نقاط ولاء فورية مضافة للمحفظة</option>
                              <option value="OFFER">🏷️ قسيمة / عرض خصم ترحيبي خاص</option>
                              <option value="NONE">❌ بدون هدية ترحيبية</option>
                            </>
                          )}
                        </select>
                        <p className="text-[10px] text-slate-500">
                          {isStamps
                            ? 'تضاف الأختام فوراً لكرت العميل عند فتح البطاقة لأول مرة.'
                            : 'تضاف النقاط فوراً لرصيد العميل عند فتح البطاقة لأول مرة.'}
                        </p>
                      </div>

                      {/* تفاصيل الهدية: عدد الأختام أو النقاط أو عنوان العرض */}
                      <div className={`${isStamps ? 'md:col-span-6' : 'md:col-span-3'} space-y-1.5`}>
                        {isStamps && effectiveWelcomeGiftType === 'STAMPS' && (
                          <div className="space-y-1.5 animate-fade-in">
                            <label className="text-xs font-bold text-amber-400 block">
                              عدد الأختام الترحيبية الممنوحة فوراً:
                            </label>
                            <div className="flex items-center gap-2">
                              {[1, 2, 3].map((num) => (
                                <button
                                  key={num}
                                  type="button"
                                  onClick={() => {
                                    setWelcomeGiftType('STAMPS');
                                    setWelcomePoints(num);
                                  }}
                                  className={`flex-1 py-2 rounded-xl text-xs font-bold border transition ${
                                    effectiveWelcomeStamps === num
                                      ? 'bg-amber-500 text-slate-950 border-amber-400 font-black shadow-md'
                                      : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                                  }`}
                                >
                                  {num} {num === 1 ? 'ختم' : num === 2 ? 'ختمان' : 'أختام'}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {!isStamps && effectiveWelcomeGiftType === 'POINTS' && (
                          <div className="space-y-1.5 animate-fade-in">
                            <label className="text-xs font-bold text-amber-400 block">
                              عدد النقاط الترحيبية المجانية:
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={welcomePoints}
                              onChange={(e) => setWelcomePoints(e.target.value === '' ? '' : Number(e.target.value))}
                              placeholder="50"
                              className="w-full bg-slate-900 border border-slate-800 focus:border-amber-400 rounded-2xl px-4 py-2.5 text-xs font-mono font-bold text-white outline-none"
                            />
                          </div>
                        )}

                        {effectiveWelcomeGiftType === 'OFFER' && (
                          <div className="space-y-1.5 animate-fade-in">
                            <label className="text-xs font-bold text-rose-400 block">
                              عنوان الهدية أو العرض الترحيبي:
                            </label>
                            <input
                              type="text"
                              value={welcomeOfferTitle}
                              onChange={(e) => setWelcomeOfferTitle(e.target.value)}
                              placeholder="قهوة مجانية / غسيل مجاني / خصم 15%"
                              className="w-full bg-slate-900 border border-slate-800 focus:border-rose-400 rounded-2xl px-4 py-2.5 text-xs text-white outline-none"
                            />
                          </div>
                        )}

                        {effectiveWelcomeGiftType === 'NONE' && (
                          <div className="p-2.5 rounded-2xl bg-slate-900/60 border border-slate-800 text-[11px] text-slate-400 text-center">
                            يبدأ العميل الجديد برصيد 0 دون هدية
                          </div>
                        )}
                      </div>

                      {/* زر الحفظ والطي التلقائي */}
                      <div className="md:col-span-12 flex items-center justify-end gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => setIsWelcomeSetupExpanded(false)}
                          className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition"
                        >
                          إلغاء
                        </button>
                        <button
                          type="button"
                          disabled={updatingSettings}
                          onClick={async () => {
                            setUpdatingSettings(true);
                            try {
                              const toSave = normalizeWelcomeGiftForMode(
                                currentMode,
                                effectiveWelcomeGiftType,
                                welcomePoints
                              );
                              const payloadPointsPerRiyal = Math.max(1, Number(pointsPerRiyal || 1));
                              const payloadWelcomePoints =
                                toSave.welcomeGiftType === 'POINTS'
                                  ? toSave.welcomePoints === ''
                                    ? 0
                                    : Number(toSave.welcomePoints)
                                  : Number(toSave.welcomePoints || 0);
                              const payloadOfferTitle = welcomeOfferTitle.trim();

                              const updated = await LoyaltyService.updateStoreSettings(store.id, {
                                points_per_riyal: payloadPointsPerRiyal,
                                welcome_gift_type: toSave.welcomeGiftType,
                                welcome_points: payloadWelcomePoints,
                                welcome_offer_title: payloadOfferTitle,
                              });
                              setWelcomeGiftType(toSave.welcomeGiftType);
                              setWelcomePoints(toSave.welcomePoints);
                              setStore((prev: any) => ({
                                ...prev,
                                ...updated,
                                points_per_riyal: updated.points_per_riyal ?? payloadPointsPerRiyal,
                                welcome_gift_type: updated.welcome_gift_type ?? toSave.welcomeGiftType,
                                welcome_points: updated.welcome_points ?? payloadWelcomePoints,
                                welcome_offer_title: updated.welcome_offer_title ?? payloadOfferTitle,
                              }));
                              setIsWelcomeSetupExpanded(false);
                              setSettingsSavedMessage('تم بنجاح حفظ إعدادات الهدية ومعدل الولاء في السحابة ✅');
                              setTimeout(() => setSettingsSavedMessage(null), 3500);
                            } catch (err: any) {
                              alert(err?.message || 'فشل حفظ الإعدادات');
                            } finally {
                              setUpdatingSettings(false);
                            }
                          }}
                          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow-md shadow-amber-500/20 transition active:scale-95 disabled:opacity-50"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>{updatingSettings ? 'جاري الحفظ بالسحابة...' : 'حفظ وإغلاق'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {loyaltySection === 'hub' ? (
              /* 🔲 Executive Subtabs Grid Navigation */
              isStamps ? (
                /* Stamps Mode Hub Grid (Zero Confusion) */
                <SubTabsHubGrid<'stamps_card' | 'perks' | 'gamification' | 'coupons' | 'referrals' | 'warranties'>
                  activeTab={'' as any}
                  onSelectTab={(sec) => {
                    setLoyaltySection(sec);
                    window.scrollTo({ top: 150, behavior: 'smooth' });
                  }}
                  columns="3"
                  tabs={[
                    {
                      id: 'stamps_card',
                      label: 'تخصيص كرت الأختام والمحفظة',
                      description: 'عدد الأختام للهدية، الأيقونة، اسم الهدية المجانية، وألوان بطاقة أبل وقوقل',
                      icon: Smartphone,
                      badge: `${currentWalletConfig.stamps_target || 6} أختام`,
                      glowColor: 'bg-amber-500/20',
                      iconBg: 'bg-amber-500/15',
                      iconBorder: 'border-amber-500/30',
                      iconColor: 'text-amber-400',
                      statHighlight: `الهدية: ${currentWalletConfig.stamps_reward_title || 'قهوة مجانية ☕'}`,
                    },
                    {
                      id: 'perks',
                      label: 'كتالوج الكوبونات والعروض',
                      description: 'إنشاء عروض وجوائز المتجر الرسمية، ساعات الصرف (Time-Lock)، وربطها بالأختام والألعاب',
                      icon: Gift,
                      badge: `${privileges.length} عرض`,
                      glowColor: 'bg-purple-500/20',
                      iconBg: 'bg-purple-500/15',
                      iconBorder: 'border-purple-500/30',
                      iconColor: 'text-purple-400',
                      statHighlight: `${privileges.length} عرض معتمد بالكتالوج`,
                    },
                    {
                      id: 'gamification',
                      label: 'محرك الألعاب التفاعلية المصاحب',
                      description: 'عجلة الحظ التفاعلية، اكشط واربح، مع شرط الحد الأدنى للفاتورة لمنع استغلال المبالغ الصغيرة',
                      icon: Trophy,
                      badge: currentWalletConfig.enable_spin_wheel ? 'عجلة الحظ مفعلة' : 'ألعاب تفاعلية',
                      glowColor: 'bg-emerald-500/20',
                      iconBg: 'bg-emerald-500/15',
                      iconBorder: 'border-emerald-500/30',
                      iconColor: 'text-emerald-400',
                      statHighlight: `شرط الفاتورة: ${currentWalletConfig.spin_wheel_trigger_min_spend || 30} ر.س`,
                    },
                    {
                      id: 'referrals',
                      label: 'عميل من طرفي (الإحالات) 🤝',
                      description: 'كسب ختم/مكافأة عند دعوة عميل جديد + هدية ترحيبية اختيارية للصديق المدعو',
                      icon: UserPlus,
                      badge: currentWalletConfig.enable_customer_referrals ? 'مفعّل' : 'اختياري',
                      glowColor: 'bg-amber-500/20',
                      iconBg: 'bg-amber-500/15',
                      iconBorder: 'border-amber-500/30',
                      iconColor: 'text-amber-400',
                      statHighlight: currentWalletConfig.enable_customer_referrals ? 'نظام الدعوات نشط' : 'جاهز للتفعيل',
                    },
                    {
                      id: 'warranties',
                      label: 'بطاقات الضمان الرقمية 🛡️',
                      description: 'توثيق ضمان التظليل والنانو والحماية وإرسالها بالواتساب مع تذكيرات الصيانة الدورية',
                      icon: ShieldCheck,
                      badge: currentWalletConfig.enable_warranty_cards ? 'مفعّل بالكاشير' : 'اختياري',
                      glowColor: 'bg-emerald-500/20',
                      iconBg: 'bg-emerald-500/15',
                      iconBorder: 'border-emerald-500/30',
                      iconColor: 'text-emerald-400',
                      statHighlight: currentWalletConfig.enable_warranty_cards ? 'ظاهر في الكاشير' : 'للتلميع والتظليل',
                    },
                    {
                      id: 'coupons',
                      label: 'سجل الجوائز والكوبونات المصروفة',
                      description: 'الهدايا والكوبونات التي ربحها العملاء، حالة الاستخدام، وفروع الصرف المعتمدة',
                      icon: Ticket,
                      badge: `${coupons.length}`,
                      glowColor: 'bg-blue-500/20',
                      iconBg: 'bg-blue-500/15',
                      iconBorder: 'border-blue-500/30',
                      iconColor: 'text-blue-400',
                      statHighlight: `${coupons.length} كوبون صادر`,
                    },
                  ]}
                />
              ) : (
                /* Points & VIP Mode Hub Grid */
                <SubTabsHubGrid<'tiers' | 'perks' | 'gamification' | 'coupons' | 'referrals' | 'warranties'>
                  activeTab={'' as any}
                  onSelectTab={(sec) => {
                    setLoyaltySection(sec);
                    window.scrollTo({ top: 150, behavior: 'smooth' });
                  }}
                  columns="3"
                  tabs={[
                    {
                      id: 'tiers',
                      label: 'سلم فئات ورتب VIP وألوان البطاقات',
                      description: 'مستويات ولاء الزبائن (ضيف، Insider، VIP Gold، Black Elite) وألوان البطاقات الفاخرة لكل فئة',
                      icon: Award,
                      badge: `${tiers.length}`,
                      glowColor: 'bg-amber-500/20',
                      iconBg: 'bg-amber-500/15',
                      iconBorder: 'border-amber-500/30',
                      iconColor: 'text-amber-400',
                      statHighlight: `${tiers.length} مستويات عضوية ملكية`,
                    },
                    {
                      id: 'perks',
                      label: 'الامتيازات وكتالوج المكافآت',
                      description: 'مكافآت النقاط، تحديد ساعات الصرف، ومعدل احتساب النقاط لكل 1 ريال (لا يقل عن 1)',
                      icon: Gift,
                      badge: `${privileges.length}`,
                      glowColor: 'bg-purple-500/20',
                      iconBg: 'bg-purple-500/15',
                      iconBorder: 'border-purple-500/30',
                      iconColor: 'text-purple-400',
                      statHighlight: `${privileges.length} امتياز ومكافأة مفعلة`,
                    },
                    {
                      id: 'gamification',
                      label: 'محرك الألعاب التفاعلية المصاحب',
                      description: 'عجلة الحظ، اكشط واربح، وتحديات الزيارات مع حارس الحد الأدنى لقيمة الفاتورة',
                      icon: Trophy,
                      badge: currentWalletConfig.enable_spin_wheel ? 'عجلة الحظ مفعلة' : 'ألعاب تفاعلية',
                      glowColor: 'bg-emerald-500/20',
                      iconBg: 'bg-emerald-500/15',
                      iconBorder: 'border-emerald-500/30',
                      iconColor: 'text-emerald-400',
                      statHighlight: `شرط الفاتورة: ${currentWalletConfig.spin_wheel_trigger_min_spend || 30} ر.س`,
                    },
                    {
                      id: 'referrals',
                      label: 'عميل من طرفي (الإحالات) 🤝',
                      description: 'كسب مكافأة عند دعوة عميل جديد + هدية ترحيبية اختيارية للصديق المدعو',
                      icon: UserPlus,
                      badge: currentWalletConfig.enable_customer_referrals ? 'مفعّل' : 'اختياري',
                      glowColor: 'bg-amber-500/20',
                      iconBg: 'bg-amber-500/15',
                      iconBorder: 'border-amber-500/30',
                      iconColor: 'text-amber-400',
                      statHighlight: currentWalletConfig.enable_customer_referrals ? 'نظام الدعوات نشط' : 'جاهز للتفعيل',
                    },
                    {
                      id: 'warranties',
                      label: 'بطاقات الضمان الرقمية 🛡️',
                      description: 'توثيق ضمان التظليل والنانو والحماية وإرسالها بالواتساب مع تذكيرات الصيانة الدورية',
                      icon: ShieldCheck,
                      badge: currentWalletConfig.enable_warranty_cards ? 'مفعّل بالكاشير' : 'اختياري',
                      glowColor: 'bg-emerald-500/20',
                      iconBg: 'bg-emerald-500/15',
                      iconBorder: 'border-emerald-500/30',
                      iconColor: 'text-emerald-400',
                      statHighlight: currentWalletConfig.enable_warranty_cards ? 'ظاهر في الكاشير' : 'للتلميع والتظليل',
                    },
                    {
                      id: 'coupons',
                      label: 'سجل الكوبونات والعروض',
                      description: 'الكوبونات المصروفة للزبائن، حالة الاستخدام، وفروع الصرف المعتمدة',
                      icon: Ticket,
                      badge: `${coupons.length}`,
                      glowColor: 'bg-blue-500/20',
                      iconBg: 'bg-blue-500/15',
                      iconBorder: 'border-blue-500/30',
                      iconColor: 'text-blue-400',
                      statHighlight: `${coupons.length} كوبون وقسيمة صادرة`,
                    },
                  ]}
                />
              )
            ) : (
              /* ⬅️ Focused Header when a sub-section is open */
              <SubSectionFocusedHeader
                title={
                  loyaltySection === 'stamps_card'
                    ? 'تخصيص كرت الأختام والمحفظة'
                    : loyaltySection === 'gamification'
                    ? 'محرك الألعاب التفاعلية المصاحب'
                    : loyaltySection === 'tiers'
                    ? 'سلم فئات ورتب VIP وألوان البطاقات'
                    : loyaltySection === 'perks'
                    ? 'الامتيازات وكتالوج المكافآت'
                    : loyaltySection === 'referrals'
                    ? 'نظام «عميل من طرفي» وإحالات العملاء'
                    : loyaltySection === 'warranties'
                    ? 'بطاقات الضمان الرقمية'
                    : 'سجل الكوبونات والعروض'
                }
                badge={
                  loyaltySection === 'stamps_card'
                    ? `${currentWalletConfig.stamps_target || 6} أختام`
                    : loyaltySection === 'gamification'
                    ? 'ألعاب تفاعلية'
                    : loyaltySection === 'tiers'
                    ? `${tiers.length} رتب`
                    : loyaltySection === 'perks'
                    ? `${privileges.length} عرض`
                    : loyaltySection === 'referrals'
                    ? (currentWalletConfig.enable_customer_referrals ? 'مفعّل' : 'اختياري')
                    : loyaltySection === 'warranties'
                    ? (currentWalletConfig.enable_warranty_cards ? 'مفعّل' : 'اختياري')
                    : `${coupons.length} كوبون`
                }
                icon={
                  loyaltySection === 'stamps_card'
                    ? Smartphone
                    : loyaltySection === 'gamification'
                    ? Trophy
                    : loyaltySection === 'tiers'
                    ? Award
                    : loyaltySection === 'perks'
                    ? Gift
                    : loyaltySection === 'referrals'
                    ? UserPlus
                    : loyaltySection === 'warranties'
                    ? ShieldCheck
                    : Ticket
                }
                iconBg={
                  loyaltySection === 'stamps_card' || loyaltySection === 'referrals'
                    ? 'bg-amber-500/15'
                    : loyaltySection === 'gamification' || loyaltySection === 'warranties'
                    ? 'bg-emerald-500/15'
                    : loyaltySection === 'tiers'
                    ? 'bg-amber-500/15'
                    : loyaltySection === 'perks'
                    ? 'bg-purple-500/15'
                    : 'bg-blue-500/15'
                }
                iconBorder={
                  loyaltySection === 'stamps_card' || loyaltySection === 'referrals'
                    ? 'border-amber-500/30'
                    : loyaltySection === 'gamification' || loyaltySection === 'warranties'
                    ? 'border-emerald-500/30'
                    : loyaltySection === 'tiers'
                    ? 'border-amber-500/30'
                    : loyaltySection === 'perks'
                    ? 'border-purple-500/30'
                    : 'border-blue-500/30'
                }
                iconColor={
                  loyaltySection === 'stamps_card' || loyaltySection === 'referrals'
                    ? 'text-amber-400'
                    : loyaltySection === 'gamification' || loyaltySection === 'warranties'
                    ? 'text-emerald-400'
                    : loyaltySection === 'tiers'
                    ? 'text-amber-400'
                    : loyaltySection === 'perks'
                    ? 'text-purple-400'
                    : 'text-blue-400'
                }
                backLabel="العودة لأقسام الولاء"
                onBack={() => setLoyaltySection('hub')}
                activeId={loyaltySection}
                onSelectQuickJump={(id) => setLoyaltySection(id as any)}
                quickJumpOptions={
                  isStamps
                    ? [
                        { id: 'stamps_card', label: 'كرت الأختام والمحفظة' },
                        { id: 'perks', label: 'كتالوج الكوبونات والعروض' },
                        { id: 'gamification', label: 'محرك الألعاب' },
                        { id: 'referrals', label: 'عميل من طرفي 🤝' },
                        { id: 'warranties', label: 'بطاقات الضمان 🛡️' },
                        { id: 'coupons', label: 'سجل الكوبونات' },
                      ]
                    : [
                        { id: 'tiers', label: 'سلم فئات ورتب VIP' },
                        { id: 'perks', label: 'الامتيازات والمكافآت' },
                        { id: 'gamification', label: 'محرك الألعاب' },
                        { id: 'referrals', label: 'عميل من طرفي 🤝' },
                        { id: 'warranties', label: 'بطاقات الضمان 🛡️' },
                        { id: 'coupons', label: 'سجل الكوبونات' },
                      ]
                }
                isDarkTheme={isDarkTheme}
              />
            )}

          {/* ======================================================== */}
          {/* ☕ SUB-SECTION: تخصيص كرت الأختام والمحفظة الرقمية */}
          {/* ======================================================== */}
          {loyaltySection === 'stamps_card' && (
            <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/90 border border-slate-800 space-y-6 animate-fade-in shadow-xl">
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-800">
                <div className="flex items-center space-x-3.5 rtl:space-x-reverse">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shadow-sm shrink-0">
                    <Smartphone className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base sm:text-lg font-black text-white">
                        تخصيص كرت الأختام والمحفظة الرقمية (Apple & Google Wallet)
                      </h3>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-bold border border-emerald-500/30">
                        مباشر وسحابي ⚡
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1 max-w-2xl leading-relaxed">
                      تخصيص بطاقة أختام متجرك في محفظة الآيفون والأندرويد مع إشعارات شاشة القفل التلقائية عند الاقتراب من فروعك.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 bg-slate-950 px-4 py-2 rounded-2xl border border-slate-800 self-start sm:self-auto">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="text-xs font-bold text-white">متزامن مع المحفظة ✓</span>
                </div>
              </div>

              {/* Quick Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-center">
                  <span className="text-[11px] text-slate-400 block font-bold">الأختام المطلوبة للهدية</span>
                  <span className="text-xl font-black text-amber-400 font-mono mt-1 block">
                    {currentWalletConfig.stamps_target || 6} أختام
                  </span>
                  <span className="text-[10px] text-slate-500">لكل دورة مكافأة</span>
                </div>
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-center">
                  <span className="text-[11px] text-slate-400 block font-bold">أيقونة الختم المعتمدة</span>
                  <span className="text-xl font-black text-white mt-1 block">
                    {currentWalletConfig.stamps_icon || '☕'}
                  </span>
                  <span className="text-[10px] text-slate-500">تظهر بالبطاقة والمحفظة</span>
                </div>
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-center">
                  <span className="text-[11px] text-slate-400 block font-bold">مستشعر القرب الجغرافي</span>
                  <span className="text-xl font-black text-teal-400 font-mono mt-1 block">
                    {currentWalletConfig.proximity_radius_meters || 300} م
                  </span>
                  <span className="text-[10px] text-slate-500">نطاق تنبيه شاشة القفل</span>
                </div>
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-center">
                  <span className="text-[11px] text-slate-400 block font-bold">بطاقات العملاء الصادرة</span>
                  <span className="text-xl font-black text-emerald-400 font-mono mt-1 block">
                    {registeredDevices.length > 0 ? registeredDevices.length : customers.length}
                  </span>
                  <span className="text-[10px] text-slate-500">بطاقة بمحفظة الهاتف</span>
                </div>
              </div>

              {/* Grid: Form (Left) & Pass Mockup (Right) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2">
                <div className="lg:col-span-7 space-y-4">
                  {/* Stamps Target & Icon */}
                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                    <label className="text-xs font-black text-white block">
                      1. تخصيص هدف الأختام والأيقونة ☕
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <span className="text-[10px] text-slate-300 block mb-1 font-bold">
                          عدد الأختام المطلوبة للحصول على الهدية:
                        </span>
                        <div className="grid grid-cols-4 gap-1.5">
                          {[5, 6, 8, 10].map((num) => (
                            <button
                              key={num}
                              type="button"
                              onClick={() => updateWalletSettings({ stamps_target: num })}
                              className={`py-2 rounded-xl text-xs font-bold transition border ${
                                (currentWalletConfig.stamps_target || 6) === num
                                  ? 'bg-amber-500 text-slate-950 border-amber-400 font-black shadow-md'
                                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                              }`}
                            >
                              {num} أختام
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <span className="text-[10px] text-slate-300 block mb-1 font-bold">
                          رمز وأيقونة الختم:
                        </span>
                        <div className="flex items-center gap-1.5">
                          {['☕', '✂️', '🚗', '🍔', '⭐', '🎁'].map((icon) => (
                            <button
                              key={icon}
                              type="button"
                              onClick={() => updateWalletSettings({ stamps_icon: icon })}
                              className={`w-9 h-9 rounded-xl text-base flex items-center justify-center transition border ${
                                (currentWalletConfig.stamps_icon || '☕') === icon
                                  ? 'bg-amber-500 text-slate-950 border-amber-400 scale-105 shadow-md'
                                  : 'bg-slate-900 text-slate-300 border-slate-800'
                              }`}
                            >
                              {icon}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* ربط الهدية بكتالوج الكوبونات المؤسسة */}
                    <div>
                      {privileges.length > 0 ? (
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[10px] text-amber-300 font-bold flex items-center gap-1">
                              <Gift className="w-3.5 h-3.5" />
                              ربط الهدية بكوبون رسمي من الكتالوج (يرث الصورة وساعات الصرف Time-Lock):
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPrivilege(null);
                                setPrivTitleInput(currentWalletConfig.stamps_reward_title || 'غسيل مجاني 🚗');
                                setPrivCostPoints(0);
                                setPrivDescInput('مكافأة إكمال أختام الزيارات - تصرف عند الكاشير 🎁');
                                setPrivQuantityLimit('');
                                setPrivPerCustomerLimit(1);
                                setPrivStartTime('');
                                setPrivEndTime('');
                                setPrivImageUrl('');
                                setPrivIsActive(true);
                                setPrivIsHidden(false);
                                setIsPrivilegeModalOpen(true);
                              }}
                              className="text-[10px] text-purple-400 hover:text-purple-300 font-bold underline flex items-center gap-0.5"
                            >
                              <Plus className="w-3 h-3" />
                              + إضافة كوبون جديد
                            </button>
                          </div>
                          <select
                            value={currentWalletConfig.stamps_reward_privilege_id || ''}
                            onChange={(e) => {
                              const privId = e.target.value;
                              if (privId) {
                                const found = privileges.find((p) => p.id === privId);
                                updateWalletSettings({
                                  stamps_reward_privilege_id: privId,
                                  stamps_reward_title: found ? found.title : currentWalletConfig.stamps_reward_title,
                                });
                              } else {
                                updateWalletSettings({ stamps_reward_privilege_id: undefined });
                              }
                            }}
                            className="w-full bg-slate-900 border border-slate-800 rounded-xl p-2.5 text-xs text-white outline-none focus:border-amber-500 font-bold"
                          >
                            <option value="">-- تخصيص يدوي حر (بدون ربط بكوبون كتالوج) --</option>
                            {privileges.map((p) => (
                              <option key={p.id} value={p.id}>
                                🎁 {p.title} (ساعات الصرف: {p.valid_start_time || '00:00'} إلى {p.valid_end_time || '23:59'})
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <div className="p-3.5 rounded-2xl bg-gradient-to-r from-purple-950/40 via-purple-900/20 to-slate-900 border border-purple-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in shadow-md">
                          <div className="flex items-start sm:items-center gap-2.5">
                            <div className="w-8 h-8 rounded-xl bg-purple-500/20 border border-purple-500/30 flex items-center justify-center text-purple-400 shrink-0">
                              <Gift className="w-4 h-4" />
                            </div>
                            <div>
                              <div className="text-xs font-bold text-purple-200">
                                لم تؤسس أي كوبون في الكتالوج بعد!
                              </div>
                              <div className="text-[11px] text-slate-400">
                                أنشئ كوبون الهدية في الكتالوج لتحديد صورته، تفاصيله وساعات صرفه (Time-Lock).
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPrivilege(null);
                              setPrivTitleInput(currentWalletConfig.stamps_reward_title || 'غسيل مجاني 🚗');
                              setPrivCostPoints(0);
                              setPrivDescInput('مكافأة إكمال أختام الزيارات - تصرف عند الكاشير 🎁');
                              setPrivQuantityLimit('');
                              setPrivPerCustomerLimit(1);
                              setPrivStartTime('');
                              setPrivEndTime('');
                              setPrivImageUrl('');
                              setPrivIsActive(true);
                              setPrivIsHidden(false);
                              setIsPrivilegeModalOpen(true);
                            }}
                            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-purple-500 to-indigo-500 hover:from-purple-400 hover:to-indigo-400 text-white font-black text-xs shrink-0 shadow transition flex items-center justify-center gap-1.5 active:scale-95"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>+ إنشاء كوبون الهدية الآن</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <div>
                      <span className="text-[10px] text-slate-300 block mb-1 font-bold">
                        مسمى الهدية المجانية عند اكتمال الأختام:
                      </span>
                      <input
                        type="text"
                        defaultValue={currentWalletConfig.stamps_reward_title || 'قهوة مجانية من اختيارك ☕'}
                        onBlur={(e) => updateWalletSettings({ stamps_reward_title: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-800 rounded-xl p-3 text-xs text-white outline-none focus:border-amber-500 font-bold"
                        placeholder="مثال: قهوة مجانية من اختيارك ☕"
                      />
                    </div>

                    {/* طريقة تسليم الهدية للعميل عند الاكتمال */}
                    <div>
                      <span className="text-[10px] text-slate-300 block mb-1.5 font-bold">
                        🎮 طريقة تسليم المكافأة للعميل عند اكتمال الختم الأخير:
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {[
                          { id: 'coupon', label: 'كوبون رقمي فوري 🎫', desc: 'يصدر فوراً في المحفظة بكود وباركود' },
                          { id: 'spin_wheel', label: 'عجلة الحظ التفاعلية 🎡', desc: 'تدوير العجلة للكشف عن الجائزة' },
                          { id: 'scratch_card', label: 'اكشط واربح الذهبية 🪙', desc: 'مسح الكرت باليد للكشف عن الكوبون' },
                        ].map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => updateWalletSettings({ stamps_completion_mode: m.id as any })}
                            className={`p-2.5 rounded-xl border text-center transition ${
                              (currentWalletConfig.stamps_completion_mode || 'coupon') === m.id
                                ? 'bg-amber-500/20 border-amber-400 text-amber-300 shadow-md font-black'
                                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                            }`}
                          >
                            <div className="text-xs">{m.label}</div>
                            <div className="text-[9px] opacity-75 mt-0.5">{m.desc}</div>
                          </button>
                        ))}
                      </div>

                      {/* توجيهات الألعاب التفاعلية السريعة */}
                      {currentWalletConfig.stamps_completion_mode === 'spin_wheel' && (
                        <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 mt-2.5 animate-fade-in">
                          <div className="flex items-center gap-2.5">
                            <Sparkles className="w-5 h-5 text-amber-400 shrink-0" />
                            <div>
                              <div className="text-xs font-bold text-amber-200">
                                سيتم فتح عجلة الحظ للعميل فور اكتمال أختامه!
                              </div>
                              <div className="text-[11px] text-slate-400">
                                يدور العميل العجلة ليربح إحدى الجوائز المربوطة بالكتالوج وتضاف لمحفظته فوراً.
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setLoyaltySection('gamification')}
                            className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shrink-0 shadow transition"
                          >
                            ⚙️ ضبط جوائز العجلة والكوبونات
                          </button>
                        </div>
                      )}

                      {currentWalletConfig.stamps_completion_mode === 'scratch_card' && (
                        <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 mt-2.5 animate-fade-in">
                          <div className="flex items-center gap-2.5">
                            <Sparkles className="w-5 h-5 text-amber-400 shrink-0" />
                            <div>
                              <div className="text-xs font-bold text-amber-200">
                                سيتم فتح بطاقة اكشط واربح الذهبية فور اكتمال الأختام!
                              </div>
                              <div className="text-[11px] text-slate-400">
                                يمسح العميل الكرت بيده لكشف هديته وتوثيق الكوبون في محفظته مباشرة.
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setLoyaltySection('gamification')}
                            className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shrink-0 shadow transition"
                          >
                            ⚙️ ضبط كرت الكشط والكوبون
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 🛡️ 2. Anti-Fraud & 24h Stamps Cap */}
                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <label className="text-xs font-black text-white flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-emerald-400" />
                        <span>2. حماية الأختام ومنع التلاعب (سقف 24 ساعة) 🛡️</span>
                      </label>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 self-start sm:self-auto">
                        {(currentWalletConfig.max_stamps_per_24h || 0) === 0
                          ? 'مفتوح بدون سقف'
                          : `الحد: ${currentWalletConfig.max_stamps_per_24h} ${
                              currentWalletConfig.max_stamps_per_24h === 1
                                ? 'ختم'
                                : currentWalletConfig.max_stamps_per_24h === 2
                                ? 'ختمان'
                                : 'أختام'
                            } / 24 ساعة`}
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] text-slate-300 block mb-1.5 font-bold">
                        الحد الأقصى للأختام لكل عميل خلال 24 ساعة:
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {[
                          { value: 0, label: 'غير محدود', sub: 'مناسب للكافيهات' },
                          { value: 1, label: '1 ختم / 24 ساعة', sub: 'الأمثل للمغاسل والصالونات' },
                          { value: 2, label: 'ختمان / 24 ساعة', sub: 'مرونة متوازنة' },
                          { value: 3, label: '3 أختام / 24 ساعة', sub: 'للأنشطة السريعة' },
                        ].map((opt) => {
                          const isSelected = Number(currentWalletConfig.max_stamps_per_24h || 0) === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => updateWalletSettings({ max_stamps_per_24h: opt.value })}
                              className={`p-2.5 rounded-xl border text-center transition ${
                                isSelected
                                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 font-black shadow-md'
                                  : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                              }`}
                            >
                              <div className="text-xs font-bold">{opt.label}</div>
                              <div className="text-[9px] text-slate-400 mt-0.5">{opt.sub}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Layer 3: Cashier Self-Stamping Guard */}
                    <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-bold text-white flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5 text-amber-400" />
                          <span>منع الختم الذاتي للموظفين (الكاشير)</span>
                        </div>
                        <p className="text-[10px] text-slate-400 mt-0.5 leading-relaxed">
                          يمنع السيرفر تلقائياً أي كاشير من إضافة أختام أو نقاط لرقم جواله المسجل (بينما يظل المدير قادراً على التجربة).
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          updateWalletSettings({
                            block_staff_self_stamping: !(currentWalletConfig.block_staff_self_stamping !== false),
                          })
                        }
                        className={`px-3.5 py-1.5 rounded-xl text-[11px] font-black border shrink-0 transition ${
                          currentWalletConfig.block_staff_self_stamping !== false
                            ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow'
                            : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                        }`}
                      >
                        {currentWalletConfig.block_staff_self_stamping !== false ? 'مفعّل ✓' : 'معطّل'}
                      </button>
                    </div>

                    <p className="text-[10px] text-amber-300/90 leading-relaxed">
                      💡 ملاحظة: الختم الترحيبي عند أول تسجيل للعميل لا يُحتسب ضمن سقف الـ 24 ساعة، ليتمكن العميل الجديد من أخذ ختم زيارته الأولى فوراً.
                    </p>
                  </div>

                  {/* Pass Colors */}
                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-black text-white block">
                        3. ألوان وهوية بطاقة المحفظة (Apple & Google Pass) 🎨
                      </label>
                      <div className="flex items-center gap-1 text-[10px]">
                        <span className="text-slate-400">قوالب سريعة:</span>
                        <button
                          type="button"
                          onClick={() => updateWalletSettings({ background_color: '#110E05', label_color: '#E3B94A', foreground_color: '#FFFFFF' })}
                          className="px-2 py-0.5 rounded bg-slate-900 text-amber-300 border border-slate-800 hover:border-amber-500/40"
                        >
                          👑 ذهبي فاخر
                        </button>
                        <button
                          type="button"
                          onClick={() => updateWalletSettings({ background_color: '#06281E', label_color: '#10B981', foreground_color: '#FFFFFF' })}
                          className="px-2 py-0.5 rounded bg-slate-900 text-emerald-300 border border-slate-800 hover:border-emerald-500/40"
                        >
                          ☕ كافيه زمردي
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <span className="text-[10px] text-slate-400 block mb-1">خلفية البطاقة</span>
                        <div className="flex items-center gap-2 bg-slate-900 p-2 rounded-xl border border-slate-800">
                          <input
                            type="color"
                            value={currentWalletConfig.background_color || '#110E05'}
                            onChange={(e) => updateWalletSettings({ background_color: e.target.value })}
                            className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
                          />
                          <span className="text-[11px] font-mono text-slate-300">{currentWalletConfig.background_color || '#110E05'}</span>
                        </div>
                      </div>

                      <div>
                        <span className="text-[10px] text-slate-400 block mb-1">لون الأختام والشعارات</span>
                        <div className="flex items-center gap-2 bg-slate-900 p-2 rounded-xl border border-slate-800">
                          <input
                            type="color"
                            value={currentWalletConfig.label_color || '#E3B94A'}
                            onChange={(e) => updateWalletSettings({ label_color: e.target.value })}
                            className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
                          />
                          <span className="text-[11px] font-mono text-amber-400">{currentWalletConfig.label_color || '#E3B94A'}</span>
                        </div>
                      </div>

                      <div>
                        <span className="text-[10px] text-slate-400 block mb-1">لون النصوص</span>
                        <div className="flex items-center gap-2 bg-slate-900 p-2 rounded-xl border border-slate-800">
                          <input
                            type="color"
                            value={currentWalletConfig.foreground_color || '#FFFFFF'}
                            onChange={(e) => updateWalletSettings({ foreground_color: e.target.value })}
                            className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
                          />
                          <span className="text-[11px] font-mono text-white">{currentWalletConfig.foreground_color || '#FFFFFF'}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Lockscreen Template & Proximity Radius */}
                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                    <label className="text-xs font-black text-white block">
                      4. نص شاشة القفل التلقائي ومستشعر القرب 🔔
                    </label>

                    <textarea
                      rows={2}
                      value={currentWalletConfig.lockscreen_message_template}
                      onChange={(e) => updateWalletSettings({ lockscreen_message_template: e.target.value })}
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl p-3 text-xs text-white outline-none focus:border-amber-500 font-medium"
                      placeholder="مثال: أهلاً بك بالقرب من {store}! تفضل بالزيارة ولديك {stamps} أختام ومكافأتك بانتظارك ☕🎁"
                    />

                    <div>
                      <span className="text-[10px] text-slate-400 block mb-1.5 font-bold">
                        نطاق مسافة الاستشعار المحيطة بالفرع:
                      </span>
                      <div className="grid grid-cols-4 gap-2">
                        {[100, 300, 500, 1000].map((meters) => (
                          <button
                            key={meters}
                            type="button"
                            onClick={() => updateWalletSettings({ proximity_radius_meters: meters })}
                            className={`py-2 rounded-xl text-xs font-bold border transition ${
                              (currentWalletConfig.proximity_radius_meters || 300) === meters
                                ? 'bg-amber-500 text-slate-950 border-amber-400 font-black shadow-md'
                                : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                            }`}
                          >
                            {meters} متر
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right Column: Live Faithful Apple & Google Wallet Mockup + Sync */}
                <div className="lg:col-span-5 space-y-4">
                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-center space-y-3 sticky top-6">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-black text-slate-300 flex items-center gap-1.5">
                        <span>{walletPreviewPlatform === 'apple' ? '' : '🤖'}</span>
                        <span>معاينة حية مطابقة للمحفظة</span>
                      </span>

                      <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800">
                        <button
                          type="button"
                          onClick={() => setWalletPreviewPlatform('apple')}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition ${
                            walletPreviewPlatform === 'apple'
                              ? 'bg-white text-slate-950 shadow'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          Apple 
                        </button>
                        <button
                          type="button"
                          onClick={() => setWalletPreviewPlatform('google')}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition ${
                            walletPreviewPlatform === 'google'
                              ? 'bg-emerald-500 text-slate-950 shadow'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          Google 🤖
                        </button>
                      </div>
                    </div>

                    {previewReadableColors.labelAutoAdjusted && (
                      <div className="px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[10px] font-bold text-right">
                        ✨ تم تحسين تباين لون العناوين تلقائياً في البطاقة لضمان وضوح القراءة فوق الخلفية المختارة.
                      </div>
                    )}

                    {/* Faithful Apple / Google Pass Mockup */}
                    <div
                      className="rounded-3xl p-4 shadow-2xl space-y-3 text-right transition-all border relative overflow-hidden"
                      style={{
                        backgroundColor: previewReadableColors.bgHex,
                        borderColor: `${previewReadableColors.labelHex}45`,
                        color: previewReadableColors.fgHex,
                      }}
                    >
                      {/* Pass Top Header Row */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-full bg-white border border-white/40 overflow-hidden flex items-center justify-center shrink-0 shadow-sm">
                            {storeLogoUrl || store.logo_url ? (
                              <img
                                src={storeLogoUrl || store.logo_url || undefined}
                                alt={store.name}
                                className="w-full h-full object-contain p-0.5 rounded-full"
                              />
                            ) : (
                              <span className="text-xs font-black text-slate-900">{store.name.slice(0, 1)}</span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <span
                              className="text-[10px] font-bold block truncate"
                              style={{ color: previewReadableColors.labelHex }}
                            >
                              {loyaltyCopy.isStamps ? 'بطاقة الأختام' : store.name}
                            </span>
                            <span className="text-sm font-black block truncate" style={{ color: previewReadableColors.fgHex }}>
                              {store.name}
                            </span>
                          </div>
                        </div>

                        {loyaltyCopy.isStamps ? (
                          <div className="text-left shrink-0">
                            <span className="text-[9px] font-bold block" style={{ color: previewReadableColors.labelHex }}>
                              الهدية القادمة
                            </span>
                            <span className="text-[11px] font-black block" style={{ color: previewReadableColors.fgHex }}>
                              {currentWalletConfig.stamps_reward_title || 'غسلة مجانية'}
                            </span>
                          </div>
                        ) : (
                          <div className="text-left shrink-0">
                            <span className="text-[9px] font-bold block" style={{ color: previewReadableColors.labelHex }}>
                              {loyaltyCopy.isCashback ? 'نوع البطاقة' : 'الفئة'}
                            </span>
                            <span className="text-[11px] font-black block" style={{ color: previewReadableColors.fgHex }}>
                              {loyaltyCopy.isCashback ? 'الرصيد المشحون' : 'عضوية VIP'}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Middle Hero/Strip PNG Artwork OR Points Primary */}
                      {loyaltyCopy.isStamps ? (
                        <div className="space-y-2.5">
                          {previewStripDataUrl && (
                            <div className="rounded-2xl overflow-hidden border border-white/15 shadow-md">
                              <img
                                src={previewStripDataUrl}
                                alt="معاينة شريط الأختام"
                                className="w-full h-auto block"
                              />
                            </div>
                          )}

                          {/* 3-Column Clean Secondary Row matching Apple & Google Wallet */}
                          <div className="grid grid-cols-3 gap-2 pt-1 text-right">
                            <div>
                              <span className="text-[9px] font-bold block" style={{ color: previewReadableColors.labelHex }}>
                                الأختام المجمعة
                              </span>
                              <span className="text-xs font-black" style={{ color: previewReadableColors.fgHex }}>
                                {previewSampleFilled} من {Math.min(12, stampsTargetCount)} أختام
                              </span>
                            </div>
                            <div>
                              <span className="text-[9px] font-bold block" style={{ color: previewReadableColors.labelHex }}>
                                المتبقي للهدية
                              </span>
                              <span className="text-xs font-black" style={{ color: previewReadableColors.fgHex }}>
                                {Math.max(1, Math.min(12, stampsTargetCount) - previewSampleFilled) === 1
                                  ? 'ختم واحد فقط'
                                  : Math.max(1, Math.min(12, stampsTargetCount) - previewSampleFilled) === 2
                                  ? 'ختمان فقط'
                                  : `${Math.min(12, stampsTargetCount) - previewSampleFilled} أختام`}
                              </span>
                            </div>
                            <div>
                              <span className="text-[9px] font-bold block" style={{ color: previewReadableColors.labelHex }}>
                                اسم العضو
                              </span>
                              <span className="text-xs font-black truncate block" style={{ color: previewReadableColors.fgHex }}>
                                عميل مميز
                              </span>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="bg-white/10 rounded-2xl p-3 border border-white/15 text-center space-y-1">
                          <span className="text-[10px] font-bold block" style={{ color: previewReadableColors.labelHex }}>
                            {loyaltyCopy.balanceLabel}
                          </span>
                          <div className="text-2xl font-black font-mono" style={{ color: previewReadableColors.fgHex }}>
                            {loyaltyCopy.isCashback ? '150.00 ر.س' : '250 نقطة'}
                          </div>
                        </div>
                      )}

                      {/* Bottom QR Pill */}
                      <div className="pt-2 flex flex-col items-center justify-center">
                        <div className="bg-white rounded-xl p-2 shadow-md flex flex-col items-center">
                          <QrCode className="w-12 h-12 text-slate-950" />
                          <span className="text-[9px] font-mono font-bold text-slate-700 mt-0.5">VIP-371780</span>
                        </div>
                      </div>
                    </div>

                    {walletStyleSyncMsg && (
                      <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold">
                        {walletStyleSyncMsg}
                      </div>
                    )}

                    {/* Sync Updated Colors/Design to Downloaded Passes + Download Test Pass */}
                    <div className="grid grid-cols-1 gap-2">
                      <button
                        type="button"
                        disabled={isSyncingWalletStyles}
                        onClick={() => handleBroadcastWalletStyleUpdate(false)}
                        className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-amber-300 font-bold text-xs flex items-center justify-center gap-2 transition active:scale-95 disabled:opacity-60"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isSyncingWalletStyles ? 'animate-spin' : ''}`} />
                        <span>{isSyncingWalletStyles ? 'جاري دفع التحديث للبطاقات...' : 'تحديث الشكل والألوان في البطاقات المحمّلة 🔄'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const demoCustomer: Customer = {
                            id: 'demo-cust-001',
                            store_id: store.id,
                            phone: '0501234567',
                            name: 'عميل تجريبي',
                            wallet_balance: previewSampleFilled,
                            lifetime_xp: previewSampleFilled,
                            last_visit_date: new Date().toISOString(),
                          };
                          WalletPassService.downloadPassFile(store, demoCustomer, null, branches);
                          confetti({
                            particleCount: 80,
                            spread: 60,
                            origin: { y: 0.7 },
                          });
                        }}
                        className="w-full py-3 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/10 flex items-center justify-center gap-2 transition active:scale-95"
                      >
                        <Download className="w-4 h-4" />
                        <span>تحميل واختبار ملف البطاقة الرقمية (.pkpass) 📲</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* 🎡 SUB-SECTION: محرك الألعاب التفاعلية المصاحب (Gamification) */}
          {/* ======================================================== */}
          {loyaltySection === 'gamification' && (
            <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/90 border border-slate-800 space-y-6 animate-fade-in shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-800">
                <div className="flex items-center space-x-3.5 rtl:space-x-reverse">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shadow-sm shrink-0">
                    <Trophy className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-white">
                      محرك الألعاب التفاعلية المصاحب (Gamification)
                    </h3>
                    <p className="text-xs text-slate-400 mt-1 max-w-2xl leading-relaxed">
                      ألعاب رقمية مشوقة تزيد تفاعل العملاء وتكرار الزيارة وترتبط مباشرة بالمحفظة والكاشير مع حماية أرباح التاجر.
                    </p>
                  </div>
                </div>

                {(() => {
                  const activeGamesCount = [
                    currentWalletConfig.enable_spin_wheel,
                    currentWalletConfig.enable_scratch_card,
                    currentWalletConfig.enable_streaks,
                  ].filter(Boolean).length;
                  return (
                    <div className="flex items-center gap-2 bg-slate-950 px-4 py-2 rounded-2xl border border-slate-800 self-start sm:self-auto">
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          activeGamesCount > 0 ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                        }`}
                      />
                      <span className={`text-xs font-bold ${activeGamesCount > 0 ? 'text-white' : 'text-slate-400'}`}>
                        {activeGamesCount > 0 ? `مفعل (${activeGamesCount} من 3 ألعاب) ✓` : 'جميع الألعاب معطلة'}
                      </span>
                    </div>
                  );
                })()}
              </div>

              <div className="space-y-4">
                {/* 🎡 Game 1: Spin the Wheel */}
                <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">🎡</span>
                      <div>
                        <h4 className="text-sm font-black text-white flex items-center gap-2">
                          <span>عجلة الحظ التفاعلية (Spin the Wheel)</span>
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 text-[10px] font-bold">
                            فورية بالكاشير
                          </span>
                        </h4>
                        <p className="text-xs text-slate-400 mt-0.5">
                          تفتح للعميل في محفظته الرقمية بعد الفاتورة لربح جوائز وخصومات فورية تُحفظ في "حصرياتي".
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => updateWalletSettings({ enable_spin_wheel: !currentWalletConfig.enable_spin_wheel })}
                        className={`relative w-12 h-6 rounded-full transition-colors duration-200 cursor-pointer p-0.5 ${
                          currentWalletConfig.enable_spin_wheel ? 'bg-emerald-500' : 'bg-slate-800'
                        }`}
                        title={currentWalletConfig.enable_spin_wheel ? 'تعطيل عجلة الحظ' : 'تفعيل عجلة الحظ'}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
                            currentWalletConfig.enable_spin_wheel ? '-translate-x-6' : 'translate-x-0'
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateWalletSettings({ enable_spin_wheel: !currentWalletConfig.enable_spin_wheel })}
                        className={`text-[11px] font-bold cursor-pointer transition-colors ${
                          currentWalletConfig.enable_spin_wheel ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      >
                        {currentWalletConfig.enable_spin_wheel ? 'مفعل ✓' : 'معطل'}
                      </button>
                    </div>
                  </div>

                  {currentWalletConfig.enable_spin_wheel && (() => {
                    const defaultSpinPrizes: SpinWheelPrize[] = getDefaultSpinWheelPrizes(currentWalletConfig.loyalty_mode);
                    const activeSpinPrizes =
                      Array.isArray(currentWalletConfig.spin_wheel_prizes) &&
                      currentWalletConfig.spin_wheel_prizes.length >= 2
                        ? currentWalletConfig.spin_wheel_prizes
                        : defaultSpinPrizes;

                    const handleUpdatePrize = (idx: number, patch: Record<string, any>) => {
                      const nextPrizes = activeSpinPrizes.map((p, i) => (i === idx ? { ...p, ...patch } : p));
                      updateWalletSettings({ spin_wheel_prizes: nextPrizes as any });
                    };

                    const handleAddPrize = () => {
                      const palette = ['#F59E0B', '#10B981', '#6366F1', '#EC4899', '#06B6D4', '#8B5CF6'];
                      const nextPrizes = [
                        ...activeSpinPrizes,
                        {
                          id: `prize-${Date.now()}`,
                          label: 'هدية مجانية من المتجر 🎁',
                          reward_type: 'free_item' as const,
                          reward_value: 'هدية مجانية',
                          probability_weight: 20,
                          color: palette[activeSpinPrizes.length % palette.length],
                        },
                      ];
                      updateWalletSettings({ spin_wheel_prizes: nextPrizes as any });
                    };

                    const handleDeletePrize = (idx: number) => {
                      if (activeSpinPrizes.length <= 2) return;
                      const nextPrizes = activeSpinPrizes.filter((_, i) => i !== idx);
                      updateWalletSettings({ spin_wheel_prizes: nextPrizes as any });
                    };

                    return (
                      <div className="pt-3 border-t border-slate-800 space-y-4 animate-fade-in">
                        {/* 🎯 محرر جوائز عجلة الحظ المرن بيد التاجر */}
                        <div className="p-3.5 rounded-xl bg-slate-900/90 border border-slate-800 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h5 className="text-xs font-black text-amber-300 flex items-center gap-1.5">
                                <span>🎯 تخصيص جوائز وشرائح عجلة الحظ (بيد التاجر):</span>
                              </h5>
                              <p className="text-[10px] text-slate-400 mt-0.5">
                                كل جائزة يفوز بها العميل تصدر كـ كوبون رسمي يُحرق لمرة واحدة فقط عند الكاشير.
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              {privileges.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const palette = ['#F59E0B', '#10B981', '#6366F1', '#EC4899', '#06B6D4', '#8B5CF6'];
                                    const importedPrizes: any[] = privileges.slice(0, 6).map((p, i) => ({
                                      id: `priv-prize-${p.id}`,
                                      label: p.title,
                                      reward_type: 'free_item',
                                      reward_value: p.title,
                                      privilege_id: p.id,
                                      probability_weight: Math.round(80 / Math.min(privileges.length, 6)),
                                      color: palette[i % palette.length],
                                    }));
                                    importedPrizes.push({
                                      id: 'no-luck-prize',
                                      label: 'حظ أوفر المرة القادمة 🎯',
                                      reward_type: 'no_luck',
                                      reward_value: 0,
                                      probability_weight: 20,
                                      color: '#64748B',
                                    });
                                    updateWalletSettings({ spin_wheel_prizes: importedPrizes });
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/40 text-purple-300 font-black text-[11px] flex items-center gap-1 transition"
                                >
                                  <Gift className="w-3.5 h-3.5" />
                                  <span>استيراد من الكتالوج ({privileges.length})</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={handleAddPrize}
                                className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 font-black text-[11px] flex items-center gap-1 transition"
                              >
                                <PlusCircle className="w-3.5 h-3.5" />
                                <span>+ إضافة جائزة جديدة</span>
                              </button>
                            </div>
                          </div>

                          <div className="space-y-2">
                            {activeSpinPrizes.map((prize, idx) => (
                              <div
                                key={prize.id || idx}
                                className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-slate-950 border border-slate-800/80"
                              >
                                <div className="sm:col-span-5 flex items-center gap-2">
                                  <input
                                    type="color"
                                    value={prize.color || '#F59E0B'}
                                    onChange={(e) => handleUpdatePrize(idx, { color: e.target.value })}
                                    className="w-7 h-7 rounded-lg border border-slate-700 bg-transparent cursor-pointer shrink-0"
                                    title="لون الشريحة في العجلة"
                                  />
                                  <input
                                    type="text"
                                    defaultValue={prize.label}
                                    onBlur={(e) => {
                                      const val = e.target.value.trim();
                                      if (val && val !== prize.label) {
                                        handleUpdatePrize(idx, { label: val, reward_value: val });
                                      }
                                    }}
                                    className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white font-bold outline-none focus:border-amber-500"
                                    placeholder="مسمى الجائزة (مثال: قهوة مجانية ☕)"
                                  />
                                </div>

                                <div className="sm:col-span-4">
                                  <select
                                    value={prize.reward_type}
                                    onChange={(e) => handleUpdatePrize(idx, { reward_type: e.target.value })}
                                    className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-200 font-bold outline-none focus:border-amber-500"
                                  >
                                    <option value="free_item">🎁 منتج / هدية مجانية (كوبون يُحرق بالكاشير)</option>
                                    <option value="discount_percent">🏷️ خصم على الطلب (كوبون يُحرق بالكاشير)</option>
                                    <option value="stamps">💮 ختم إضافي مجاني</option>
                                    <option value="points">⭐ نقاط إضافية</option>
                                    <option value="no_luck">🎯 حظ أوفر (بدون جائزة)</option>
                                  </select>
                                </div>

                                <div className="sm:col-span-2 flex items-center gap-1">
                                  <input
                                    type="number"
                                    min={1}
                                    max={100}
                                    defaultValue={prize.probability_weight || 25}
                                    onBlur={(e) =>
                                      handleUpdatePrize(idx, {
                                        probability_weight: Math.max(1, Math.min(100, Number(e.target.value) || 20)),
                                      })
                                    }
                                    className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-amber-300 font-mono font-bold text-center outline-none focus:border-amber-500"
                                    title="نسبة الظهور (الاحتمالية %)"
                                  />
                                  <span className="text-[11px] text-slate-400 font-bold">%</span>
                                </div>

                                <div className="sm:col-span-1 flex justify-end">
                                  <button
                                    type="button"
                                    disabled={activeSpinPrizes.length <= 2}
                                    onClick={() => handleDeletePrize(idx)}
                                    className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 disabled:opacity-30 transition"
                                    title={activeSpinPrizes.length <= 2 ? 'يجب بقاء جائزتين على الأقل' : 'حذف هذه الجائزة'}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                {privileges.length > 0 && (
                                  <div className="sm:col-span-12 flex items-center gap-2 pt-1 border-t border-slate-900 text-[10px]">
                                    <span className="text-slate-400 font-bold shrink-0">🎁 ربط بكوبون كتالوج:</span>
                                    <select
                                      value={(prize as any).privilege_id || ''}
                                      onChange={(e) => {
                                        const pId = e.target.value;
                                        const found = privileges.find((p) => p.id === pId);
                                        if (found) {
                                          handleUpdatePrize(idx, {
                                            privilege_id: pId,
                                            label: found.title,
                                            reward_type: 'free_item',
                                            reward_value: found.title,
                                          });
                                        } else {
                                          handleUpdatePrize(idx, { privilege_id: undefined });
                                        }
                                      }}
                                      className="bg-slate-900 border border-slate-800 rounded px-2 py-1 text-slate-300 outline-none focus:border-amber-500 w-full"
                                    >
                                      <option value="">-- تخصيص حر (جائزة عامة) --</option>
                                      {privileges.map((p) => (
                                        <option key={p.id} value={p.id}>
                                          🎁 {p.title} (ساعات الصرف: {p.valid_start_time || '00:00'} إلى {p.valid_end_time || '23:59'})
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          {isStamps ? (
                            <div className="p-3 rounded-xl bg-slate-900 border border-amber-500/30">
                              <label className="text-xs text-amber-300 block mb-1.5 font-bold flex items-center gap-1.5">
                                <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
                                <span>💮 تفعيل عجلة الحظ عند الوصول للختم رقم (شرط الأختام):</span>
                              </label>
                              <input
                                type="number"
                                min={0}
                                defaultValue={currentWalletConfig.spin_wheel_trigger_stamps ?? 0}
                                onBlur={(e) =>
                                  updateWalletSettings({ spin_wheel_trigger_stamps: Math.max(0, Number(e.target.value) || 0) })
                                }
                                className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-xs text-amber-300 font-mono font-bold outline-none focus:border-amber-500"
                                placeholder="مثال: 10 أو 20 (أو 0 لتكون مفتوحة دائماً)"
                              />
                              <span className="text-[10px] text-slate-400 block mt-1">
                                حدد عند أي رقم ختم تفتح العجلة للعميل (مثلاً 10 أو 20 ختم)، أو اتركه 0 لتكون متاحة دائماً
                              </span>
                            </div>
                          ) : (
                            <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                              <label className="text-xs text-slate-300 block mb-1.5 font-bold flex items-center gap-1.5">
                                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                                <span>حارس الحد الأدنى للفاتورة لتفعيل العجلة (ر.س):</span>
                              </label>
                              <input
                                type="number"
                                min={0}
                                defaultValue={currentWalletConfig.spin_wheel_trigger_min_spend ?? 30}
                                onBlur={(e) => updateWalletSettings({ spin_wheel_trigger_min_spend: Number(e.target.value) || 0 })}
                                className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-xs text-amber-300 font-mono font-bold outline-none focus:border-emerald-500"
                                placeholder="مثال: 30"
                              />
                              <span className="text-[10px] text-slate-500 block mt-1">يمنع فواتير الريال والريالين من تدوير العجلة لحماية أرباحك</span>
                            </div>
                          )}

                          <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                            <label className="text-xs text-slate-300 block mb-1.5 font-bold flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                              <span>مسمى الحملة أو المناسبة المعروضة:</span>
                            </label>
                            <input
                              type="text"
                              defaultValue={currentWalletConfig.game_event_name || 'عروض ومكافآت المتجر 🌟'}
                              onBlur={(e) => updateWalletSettings({ game_event_name: e.target.value })}
                              className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-xs text-white outline-none focus:border-emerald-500 font-medium"
                              placeholder="مثال: موسم الشتاء ☕ أو يوم التأسيس 🇸🇦"
                            />
                            <span className="text-[10px] text-slate-500 block mt-1">يظهر للعميل في واجهة اللعبة</span>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* 🎁 Game 2: Scratch & Win */}
                <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">🎁</span>
                      <div>
                        <h4 className="text-sm font-black text-white flex items-center gap-2">
                          <span>بطاقة اكشط واربح (Scratch & Win)</span>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-bold">
                            للمناسبات والأعياد
                          </span>
                        </h4>
                        <p className="text-xs text-slate-400 mt-0.5">
                          بطاقة حك رقمية باللمس تظهر للعملاء في المناسبات وتُسجل قسيمتها تلقائياً بالرمز المعتمد.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => updateWalletSettings({ enable_scratch_card: !currentWalletConfig.enable_scratch_card })}
                        className={`relative w-12 h-6 rounded-full transition-colors duration-200 cursor-pointer p-0.5 ${
                          currentWalletConfig.enable_scratch_card ? 'bg-emerald-500' : 'bg-slate-800'
                        }`}
                        title={currentWalletConfig.enable_scratch_card ? 'تعطيل كرت اكشط واربح' : 'تفعيل كرت اكشط واربح'}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
                            currentWalletConfig.enable_scratch_card ? '-translate-x-6' : 'translate-x-0'
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateWalletSettings({ enable_scratch_card: !currentWalletConfig.enable_scratch_card })}
                        className={`text-[11px] font-bold cursor-pointer transition-colors ${
                          currentWalletConfig.enable_scratch_card ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      >
                        {currentWalletConfig.enable_scratch_card ? 'مفعل ✓' : 'معطل'}
                      </button>
                    </div>
                  </div>

                  {currentWalletConfig.enable_scratch_card && (
                    <div className="pt-3 border-t border-slate-800 space-y-3 animate-fade-in">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                          <label className="text-xs text-slate-300 block mb-1.5 font-bold">
                            مسمى جائزة كرت الكشط:
                          </label>
                          <input
                            type="text"
                            defaultValue={currentWalletConfig.scratch_card_reward_title || 'قسيمة خصم 20% بمناسبة يوم التأسيس 🇸🇦'}
                            onBlur={(e) => updateWalletSettings({ scratch_card_reward_title: e.target.value })}
                            className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-xs text-white outline-none focus:border-emerald-500 font-bold"
                            placeholder="مسمى جائزة اكشط واربح"
                          />
                        </div>

                        {isStamps ? (
                          <div className="p-3 rounded-xl bg-slate-900 border border-amber-500/30">
                            <label className="text-xs text-amber-300 block mb-1.5 font-bold flex items-center gap-1.5">
                              <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
                              <span>💮 تفعيل كرت اكشط واربح عند الختم رقم (شرط الأختام):</span>
                            </label>
                            <input
                              type="number"
                              min={0}
                              defaultValue={currentWalletConfig.scratch_card_trigger_stamps ?? 0}
                              onBlur={(e) =>
                                updateWalletSettings({ scratch_card_trigger_stamps: Math.max(0, Number(e.target.value) || 0) })
                              }
                              className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-xs text-amber-300 font-mono font-bold outline-none focus:border-amber-500"
                              placeholder="مثال: 5 أو 10 (أو 0 ليكون مفتوحاً دائماً)"
                            />
                            <span className="text-[10px] text-slate-400 block mt-1">
                              حدد عند أي ختم تفتح بطاقة الكشط للعميل، أو اتركه 0 لتكون مفتوحة دائماً
                            </span>
                          </div>
                        ) : (
                          <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                            <label className="text-xs text-slate-300 block mb-1.5 font-bold flex items-center gap-1.5">
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                              <span>الحد الأدنى للفاتورة للكشط (ر.س):</span>
                            </label>
                            <input
                              type="number"
                              min={0}
                              defaultValue={currentWalletConfig.scratch_card_trigger_min_spend ?? 25}
                              onBlur={(e) => updateWalletSettings({ scratch_card_trigger_min_spend: Number(e.target.value) || 0 })}
                              className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-xs text-emerald-300 font-mono font-bold outline-none focus:border-emerald-500"
                              placeholder="مثال: 25"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* 🔥 Game 3: Visit Streaks */}
                <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">🔥</span>
                      <div>
                        <h4 className="text-sm font-black text-white flex items-center gap-2">
                          <span>تحدي سلسلة الزيارات (Visit Streaks)</span>
                          <span className="px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400 text-[10px] font-bold">
                            مضاعفة التكرار
                          </span>
                        </h4>
                        <p className="text-xs text-slate-400 mt-0.5">
                          تحفيز العميل لزيارة متكررة خلال الأسبوع للحصول على ترقية ومكافأة خاصة تلقائياً.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => updateWalletSettings({ enable_streaks: !currentWalletConfig.enable_streaks })}
                        className={`relative w-12 h-6 rounded-full transition-colors duration-200 cursor-pointer p-0.5 ${
                          currentWalletConfig.enable_streaks ? 'bg-emerald-500' : 'bg-slate-800'
                        }`}
                        title={currentWalletConfig.enable_streaks ? 'تعطيل سلسلة الزيارات' : 'تفعيل سلسلة الزيارات'}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
                            currentWalletConfig.enable_streaks ? '-translate-x-6' : 'translate-x-0'
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateWalletSettings({ enable_streaks: !currentWalletConfig.enable_streaks })}
                        className={`text-[11px] font-bold cursor-pointer transition-colors ${
                          currentWalletConfig.enable_streaks ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      >
                        {currentWalletConfig.enable_streaks ? 'مفعل ✓' : 'معطل'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* 🚀 Game 4: Targeted Game Dispatch to Single Customer or Customer Group */}
                <div className="p-5 rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-amber-950/20 border border-amber-500/30 space-y-4 shadow-lg">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">🚀</span>
                      <div>
                        <h4 className="text-sm font-black text-white flex items-center gap-2">
                          <span>إرسال وتفعيل لعبة فورية لعميل محدد أو مجموعة عملاء</span>
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-black">
                            تفتح في جوال العميل فوراً 🎰
                          </span>
                        </h4>
                        <p className="text-xs text-slate-400 mt-0.5">
                          اختر محرك اللعبة (عجلة الحظ أو اكشط واربح) وأرسلها لعميل واحد بعينه أو لمجموعة عملاء من اختيارك لتفتح في بطاقتهم فوراً.
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-800/80">
                    {/* 1. Game Type Selector */}
                    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                      <label className="text-xs font-bold text-slate-300 block">1️⃣ اختر محرك اللعبة:</label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setDispatchGameType('spin_wheel')}
                          className={`p-2.5 rounded-xl border text-xs font-black flex flex-col items-center gap-1 transition ${
                            dispatchGameType === 'spin_wheel'
                              ? 'bg-amber-500/20 border-amber-400 text-amber-300 shadow-sm'
                              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          <span className="text-lg">🎡</span>
                          <span>عجلة الحظ</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDispatchGameType('scratch_card')}
                          className={`p-2.5 rounded-xl border text-xs font-black flex flex-col items-center gap-1 transition ${
                            dispatchGameType === 'scratch_card'
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300 shadow-sm'
                              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          <span className="text-lg">🪙</span>
                          <span>اكشط واربح</span>
                        </button>
                      </div>
                    </div>

                    {/* 2. Campaign Title & Optional Custom Reward */}
                    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                      <label className="text-xs font-bold text-slate-300 block">2️⃣ رسالة الإهداء للعميل:</label>
                      <input
                        type="text"
                        value={dispatchCampaignTitle}
                        onChange={(e) => setDispatchCampaignTitle(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2 text-xs text-white font-bold outline-none focus:border-amber-500"
                        placeholder="مثال: هدية خاصة لك من المتجر 🎁"
                      />
                      {dispatchGameType === 'scratch_card' && (
                        <input
                          type="text"
                          value={dispatchRewardLabel}
                          onChange={(e) => setDispatchRewardLabel(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2 text-xs text-emerald-300 font-bold outline-none focus:border-emerald-500"
                          placeholder="جائزة مخصصة للكشط (اختياري، أو اتركه للجائزة الافتراضية)"
                        />
                      )}
                    </div>

                    {/* 3. Target Audience Mode */}
                    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                      <label className="text-xs font-bold text-slate-300 block">3️⃣ الفئة المستهدفة:</label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setDispatchTargetMode('selected')}
                          className={`p-2.5 rounded-xl border text-xs font-black flex flex-col items-center gap-1 transition ${
                            dispatchTargetMode === 'selected'
                              ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          <span>👤 / 👥</span>
                          <span>عميل أو مجموعة</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDispatchTargetMode('all')}
                          className={`p-2.5 rounded-xl border text-xs font-black flex flex-col items-center gap-1 transition ${
                            dispatchTargetMode === 'all'
                              ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          <span>🌐</span>
                          <span>جميع العملاء ({customers.length})</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Customer Picker when dispatchTargetMode === 'selected' */}
                  {dispatchTargetMode === 'selected' && (
                    <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={dispatchCustomerSearch}
                          onChange={(e) => setDispatchCustomerSearch(e.target.value)}
                          className="flex-1 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-amber-500"
                          placeholder="🔍 ابحث باسم العميل أو رقم الجوال لاختيار عميل واحد أو عدة عملاء..."
                        />
                        <input
                          type="tel"
                          dir="ltr"
                          value={dispatchManualPhone}
                          onChange={(e) => setDispatchManualPhone(e.target.value)}
                          className="sm:w-52 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-amber-300 font-mono outline-none focus:border-amber-500"
                          placeholder="أو اكتب جوال مباشر: 05XXXXXXXX"
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>
                          العملاء المحددون حالياً:{' '}
                          <strong className="text-amber-300 font-mono">{dispatchSelectedCustomerIds.length}</strong> عميل
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setDispatchSelectedCustomerIds(customers.map((c) => c.id))}
                            className="text-amber-400 hover:underline font-bold"
                          >
                            تحديد الكل
                          </button>
                          <span>•</span>
                          <button
                            type="button"
                            onClick={() => setDispatchSelectedCustomerIds([])}
                            className="text-slate-400 hover:text-white font-bold"
                          >
                            إلغاء التحديد
                          </button>
                        </div>
                      </div>

                      <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 pr-1">
                        {customers
                          .filter((c) => {
                            if (!dispatchCustomerSearch.trim()) return true;
                            const q = dispatchCustomerSearch.trim().toLowerCase();
                            return (
                              (c.name && c.name.toLowerCase().includes(q)) ||
                              (c.phone && c.phone.includes(q))
                            );
                          })
                          .slice(0, 30)
                          .map((cust) => {
                            const isChecked = dispatchSelectedCustomerIds.includes(cust.id);
                            return (
                              <label
                                key={cust.id}
                                className={`flex items-center justify-between gap-2 p-2 rounded-lg border cursor-pointer text-xs transition ${
                                  isChecked
                                    ? 'bg-amber-500/15 border-amber-500/50 text-white'
                                    : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setDispatchSelectedCustomerIds((prev) => [...prev, cust.id]);
                                      } else {
                                        setDispatchSelectedCustomerIds((prev) => prev.filter((id) => id !== cust.id));
                                      }
                                    }}
                                    className="rounded accent-amber-500"
                                  />
                                  <div className="truncate">
                                    <div className="font-bold truncate">{cust.name || 'عميل'}</div>
                                    <div className="text-[10px] text-slate-400 font-mono" dir="ltr">
                                      {cust.phone}
                                    </div>
                                  </div>
                                </div>
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-amber-300 shrink-0">
                                  {cust.wallet_balance} {isStamps ? 'ختم' : 'نقطة'}
                                </span>
                              </label>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  {dispatchFeedback && (
                    <div
                      className={`p-3 rounded-xl text-xs font-bold border ${
                        dispatchFeedback.type === 'success'
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                      }`}
                    >
                      {dispatchFeedback.text}
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={isDispatchingGame}
                      onClick={async () => {
                        setDispatchFeedback(null);
                        const selectedCusts = customers.filter((c) => dispatchSelectedCustomerIds.includes(c.id));
                        const phonesList = selectedCusts.map((c) => c.phone);
                        if (dispatchManualPhone.trim()) {
                          phonesList.push(dispatchManualPhone.trim());
                        }

                        if (dispatchTargetMode === 'selected' && dispatchSelectedCustomerIds.length === 0 && !dispatchManualPhone.trim()) {
                          setDispatchFeedback({
                            type: 'error',
                            text: '⚠️ يرجى اختيار عميل واحد على الأقل من القائمة أو كتابة رقم جوال العميل.',
                          });
                          return;
                        }

                        setIsDispatchingGame(true);
                        try {
                          const targetStoreId = store?.id || currentStore?.id;
                          const res = await LoyaltyService.dispatchGameToCustomers(targetStoreId, {
                            gameType: dispatchGameType,
                            customerIds: dispatchTargetMode === 'selected' ? dispatchSelectedCustomerIds : undefined,
                            phones: dispatchTargetMode === 'selected' ? phonesList : undefined,
                            campaignTitle: dispatchCampaignTitle,
                            rewardLabel: dispatchRewardLabel || undefined,
                            sendToAll: dispatchTargetMode === 'all',
                          });
                          setDispatchFeedback({
                            type: 'success',
                            text: `🎉 تم بنجاح إرسال وفتح ${
                              dispatchGameType === 'spin_wheel' ? 'عجلة الحظ 🎡' : 'بطاقة اكشط واربح 🪙'
                            } لـ (${
                              dispatchTargetMode === 'all'
                                ? customers.length
                                : Math.max(res.affectedCount, phonesList.length)
                            }) عميل! ستفتح لهم فور دخولهم للبطاقة.`,
                          });
                          setDispatchManualPhone('');
                        } catch (err: any) {
                          setDispatchFeedback({
                            type: 'error',
                            text: err?.message || 'حدث خطأ أثناء إرسال اللعبة للعملاء',
                          });
                        } finally {
                          setIsDispatchingGame(false);
                        }
                      }}
                      className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 hover:brightness-110 text-slate-950 font-black text-xs flex items-center gap-2 shadow-lg transition active:scale-95 disabled:opacity-50"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>
                        {isDispatchingGame
                          ? 'جاري إرسال وفتح اللعبة...'
                          : `🚀 إرسال وفتح ${dispatchGameType === 'spin_wheel' ? 'عجلة الحظ 🎡' : 'اكشط واربح 🪙'} الآن`}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Sub-Section 1: Perks */}
          {loyaltySection === 'perks' && (
            <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/80 border border-slate-800 space-y-6 animate-fade-in shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-800">
                <div className="flex items-center space-x-3 rtl:space-x-reverse">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shadow-sm">
                    <Gift className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-bold text-white flex items-center space-x-2 rtl:space-x-reverse">
                      <span>الامتيازات وكوبونات الولاء</span>
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 font-mono font-bold">
                    {privileges.length} عروض
                  </span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {loyaltyCopy.isStamps
                    ? 'تحديد تكلفة الأختام أو العروض المجانية، المخزون الأقصى، وساعات الصرف المسموحة للكوبونات'
                    : loyaltyCopy.isCashback
                    ? 'تحديد تكلفة الرصيد، المخزون الأقصى، وساعات الصرف المسموحة للكوبونات'
                    : 'تحديد تكلفة النقاط، المخزون الأقصى، وساعات الصرف المسموحة للكوبونات (Time-Lock)'}
                </p>
              </div>
            </div>

            <button
              onClick={handleOpenAddPrivilege}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 font-bold text-xs sm:text-sm flex items-center space-x-2 rtl:space-x-reverse shadow-sm transition self-start sm:self-auto"
            >
              <PlusCircle className="w-4 h-4 text-amber-400" />
              <span>+ إضافة امتياز / كوبون جديد</span>
            </button>
          </div>

          {/* 🌟 Points Conversion Rate Banner (Strict min=1 — Points/Tiers Mode Only) */}
          {loyaltyCopy.isPoints && (
            <div className="p-4 rounded-2xl bg-slate-950/90 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-inner">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  <span className="text-xs font-black text-white">معدل احتساب نقاط الولاء (نقاط لكل 1 ريال)</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
                    معتمد بالكاشير ⚡
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  كم نقطة ولاء يمنحها النظام للعميل تلقائياً عن كل ريال يُنفقه (الحد الأدنى الإلزامي: 1 نقطة لكل ريال):
                </p>
              </div>
              <div className="flex items-center gap-2.5 self-start sm:self-auto bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-800">
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={pointsPerRiyal}
                  onChange={(e) => setPointsPerRiyal(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                  onBlur={async (e) => {
                    const val = Math.max(1, Math.floor(Number(e.target.value) || 1));
                    setPointsPerRiyal(val);
                    await LoyaltyService.updateStoreSettings(store.id, { points_per_riyal: val });
                  }}
                  className="w-20 bg-slate-950 border border-slate-700 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-sm font-mono font-black text-amber-400 outline-none text-center"
                />
                <span className="text-xs text-slate-300 font-bold">نقطة / 1 ﷼</span>
              </div>
            </div>
          )}

          {privActionSuccess && (
            <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-slate-200 text-xs font-semibold animate-fade-in flex items-center space-x-2 rtl:space-x-reverse">
              <CheckCircle className="w-4 h-4 text-emerald-400" />
              <span>{privActionSuccess}</span>
            </div>
          )}

          {/* Coupons Metrics Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800">
              <span className="text-slate-400 text-[11px] block">إجمالي العروض النشطة</span>
              <span className="text-xl font-black text-white font-mono mt-1 block">
                {privileges.filter((p) => p.is_active).length}
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800">
              <span className="text-slate-400 text-[11px] block">الكوبونات المشتراة (الكل)</span>
              <span className="text-xl font-black text-white font-mono mt-1 block">
                {coupons.length}
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800">
              <span className="text-slate-400 text-[11px] block">تم صرفها وحرقها (Used)</span>
              <span className="text-xl font-black text-white font-mono mt-1 block">
                {coupons.filter((c) => c.status === 'USED').length}
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800">
              <span className="text-slate-400 text-[11px] block">كوبونات نشطة بالمحافظ</span>
              <span className="text-xl font-black text-white font-mono mt-1 block">
                {coupons.filter((c) => c.status === 'ACTIVE').length}
              </span>
            </div>
          </div>

          {/* Privileges Cards Grid */}
          {privileges.length === 0 ? (
            <div className="p-12 text-center rounded-3xl bg-slate-950/60 border border-slate-800 border-dashed space-y-4">
              <div className="w-16 h-16 mx-auto rounded-3xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shadow-inner">
                <Gift className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-bold text-white">لا توجد عروض أو مكافآت حتى الآن</h4>
                <p className="text-xs text-slate-400 max-w-sm mx-auto leading-relaxed">
                  ابدأ بإنشاء أول امتياز أو عرض لعملائك ليتمكنوا من الاستفادة منه واستبداله في محفظتهم الرقمية.
                </p>
              </div>
              <button
                onClick={handleOpenAddPrivilege}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs transition shadow-lg shadow-amber-400/10"
              >
                <PlusCircle className="w-4 h-4" />
                <span>إضافة أول مكافأة / عرض</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {privileges.map((p) => {
              const reqTier = tiers.find((t) => t.id === p.required_tier_id);
              const isSoldOut =
                p.quantity_limit !== null &&
                p.quantity_limit > 0 &&
                (p.redeemed_count || 0) >= p.quantity_limit;
              const stockPercent =
                p.quantity_limit && p.quantity_limit > 0
                  ? Math.min(100, Math.round(((p.redeemed_count || 0) / p.quantity_limit) * 100))
                  : 0;

              return (
                <div
                  key={p.id}
                  className={`p-5 rounded-3xl border transition-all duration-300 relative flex flex-col justify-between overflow-hidden shadow-sm ${
                    !p.is_active
                      ? 'bg-slate-950/40 border-slate-800 opacity-60'
                      : isSoldOut
                      ? 'bg-slate-900/90 border-rose-500/30'
                      : 'bg-slate-900/90 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  {p.image_url && (
                    <div className="relative h-28 -mx-5 -mt-5 mb-3 overflow-hidden rounded-t-3xl">
                      <img src={p.image_url} alt={p.title} className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-900 via-slate-900/30 to-transparent"></div>

                      <div className="absolute top-2 left-2 rtl:right-2 rtl:left-auto flex items-center gap-1">
                        {isSoldOut ? (
                          <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white font-bold text-[10px]">
                            نفدت الكمية
                          </span>
                        ) : p.is_hidden ? (
                          <span className="px-2 py-0.5 rounded-full bg-slate-900/90 text-slate-300 font-bold text-[10px] border border-slate-700">
                            مخفي
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-slate-900/90 text-slate-200 border border-slate-700 font-bold text-[10px]">
                            متاح
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      {loyaltyCopy.supportsTiers ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                          {reqTier?.tier_name || p.tier_name || 'الجميع'}
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                          جميع العملاء
                        </span>
                      )}

                      <span className="px-2.5 py-0.5 rounded-full bg-slate-800 text-amber-400 border border-slate-700 font-mono font-bold text-xs">
                        {Number(p.cost_points || 0) <= 0
                          ? 'عرض مجاني 🎁'
                          : loyaltyCopy.formatCost(p.cost_points)}
                      </span>
                    </div>

                    <h4 className="font-bold text-sm text-white">{p.title}</h4>
                    <p className="text-xs text-slate-400 line-clamp-2">{p.description}</p>

                    {/* Time Window & Per-Customer Limits */}
                    <div className="space-y-1.5 pt-1">
                      <div className="p-2 rounded-xl bg-slate-950 border border-slate-800/80 text-[11px] text-slate-400 flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3 text-slate-400" />
                          <span>ساعات الصرف:</span>
                        </span>
                        <span className="font-mono text-slate-200 font-medium">
                          {formatTimeRange12hAr(p.valid_start_time, p.valid_end_time, '24/7')}
                        </span>
                      </div>

                      <div className="p-2 rounded-xl bg-slate-950 border border-slate-800/80 text-[11px] text-slate-400 flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <User className="w-3 h-3 text-slate-400" />
                          <span>الحد لكل عميل:</span>
                        </span>
                        <span className="font-mono font-medium text-slate-200">
                          {p.per_customer_limit ? `${p.per_customer_limit} كود` : 'مفتوح'}
                        </span>
                      </div>
                    </div>

                    {/* Stock Quota Progress */}
                    <div className="space-y-1 pt-1">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>المخزون المصروف:</span>
                        <span className="font-mono text-slate-200 font-semibold">
                          {p.redeemed_count || 0} / {p.quantity_limit ? p.quantity_limit : '∞'}
                        </span>
                      </div>
                      {p.quantity_limit && p.quantity_limit > 0 && (
                        <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${
                              isSoldOut ? 'bg-rose-500' : 'bg-slate-500'
                            }`}
                            style={{ width: `${stockPercent}%` }}
                          ></div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Card Controls */}
                  <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleTogglePrivilegeActive(p)}
                        className={`p-1.5 rounded-lg text-xs font-bold transition border ${
                          p.is_active
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-slate-800 text-slate-400 border-slate-700'
                        }`}
                        title={p.is_active ? 'إيقاف الامتياز' : 'تفعيل الامتياز'}
                      >
                        {p.is_active ? 'نشط' : 'معطل'}
                      </button>

                      <button
                        onClick={() => handleTogglePrivilegeHidden(p)}
                        className="p-1.5 rounded-lg text-xs font-medium transition bg-slate-800 text-slate-300 border border-slate-700"
                        title={p.is_hidden ? 'إظهار للعملاء' : 'إخفاء عن العملاء'}
                      >
                        {p.is_hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleOpenEditPrivilege(p)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 text-xs transition"
                        title="تعديل الامتياز"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>

                      <button
                        onClick={() => handleDeletePrivilege(p.id, p.title)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/80 text-slate-400 hover:text-rose-400 border border-slate-700 text-xs transition"
                        title="حذف الامتياز"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
            </div>
          )}
        </div>
      )}

          {/* Sub-Section 2: Tiers */}
          {loyaltySection === 'tiers' && (
            <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/80 border border-slate-800 space-y-6 animate-fade-in shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
                <div className="flex items-center space-x-3 rtl:space-x-reverse">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shadow-sm">
                    <Award className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-bold text-white flex items-center space-x-2 rtl:space-x-reverse">
                      <span>رتب ومستويات الولاء</span>
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 font-bold font-mono">
                        {tiers.length} رتب
                      </span>
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      تسمية الرتب وتحديد نقاط الـ XP المطلوبة للترقية في محفظة الزبائن وشاشة الكاشير
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleOpenAddTier}
                  className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs sm:text-sm flex items-center justify-center space-x-2 rtl:space-x-reverse shadow-md transition self-start sm:self-auto"
                >
                  <PlusCircle className="w-4 h-4 text-slate-950" />
                  <span>+ إضافة رتبة جديدة</span>
                </button>
              </div>

          {tierActionSuccess && (
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-slate-200 text-xs font-semibold animate-fade-in flex items-center space-x-2 rtl:space-x-reverse">
              <CheckCircle className="w-4 h-4 text-emerald-400" />
              <span>{tierActionSuccess}</span>
            </div>
          )}

          {/* Tiers Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {tiers.map((tier, idx) => {
              const customerCountInTier = customers.filter((c) => {
                const custTier =
                  tiers
                    .filter((t) => t.required_xp <= c.lifetime_xp)
                    .sort((a, b) => b.required_xp - a.required_xp)[0]?.id || tiers[0]?.id;
                return custTier === tier.id;
              }).length;

              return (
                <div
                  key={tier.id}
                  className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 hover:border-slate-700 transition relative group shadow-sm flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-mono text-slate-400 font-medium">
                        المستوى #{idx + 1}
                      </span>
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-white/20"
                        style={{ backgroundColor: tier.badge_color || '#94A3B8' }}
                      ></span>
                    </div>

                    <h4 className="text-base font-bold text-white mt-2 flex items-center gap-1.5">
                      <span>{tier.tier_name}</span>
                    </h4>

                    <div className="mt-3 p-3 rounded-2xl bg-slate-950 border border-slate-800/80">
                      <span className="text-[10px] text-slate-400 block">النقاط المطلوبة:</span>
                      <div className="flex items-baseline space-x-1.5 rtl:space-x-reverse mt-0.5">
                        <span className="text-xl font-bold text-white font-mono">
                          {tier.required_xp.toLocaleString()}
                        </span>
                        <span className="text-xs text-slate-400 font-medium">XP</span>
                      </div>
                    </div>

                    <div className="mt-2 text-xs text-slate-400 flex items-center justify-between">
                      <span>العملاء:</span>
                      <strong className="text-slate-200 font-mono">{customerCountInTier} عميل</strong>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-end gap-2">
                    <button
                      onClick={() => handleOpenEditTier(tier)}
                      className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-medium transition flex items-center gap-1 border border-slate-700"
                      title="تعديل الرتبة"
                    >
                      <Edit className="w-3.5 h-3.5" />
                      <span>تعديل</span>
                    </button>

                    <button
                      onClick={() => handleDeleteTier(tier.id, tier.tier_name)}
                      className="p-2 rounded-xl bg-slate-800 hover:bg-rose-950/70 text-slate-400 hover:text-rose-400 text-xs transition border border-slate-700"
                      title="حذف الرتبة"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Sub-Section 3: Coupons Ledger */}
      {loyaltySection === 'coupons' && (() => {
        const filteredCoupons = coupons.filter((cpn) => {
          // Status filter
          if (couponStatusFilter === 'ACTIVE' && cpn.status !== 'ACTIVE') return false;
          if (couponStatusFilter === 'USED' && cpn.status !== 'USED') return false;

          // Branch filter
          if (couponBranchFilter !== 'ALL') {
            const br = resolveCouponBranch(cpn);
            if (br.id !== couponBranchFilter && br.name !== couponBranchFilter) return false;
          }

          // Search query
          if (couponSearchQuery.trim()) {
            const q = couponSearchQuery.trim().toLowerCase();
            const code = (cpn.code || '').toLowerCase();
            const title = (cpn.title || '').toLowerCase();
            const custName = (customers.find((c) => c.id === cpn.customer_id)?.name || '').toLowerCase();
            const custPhone = (customers.find((c) => c.id === cpn.customer_id)?.phone || '').toLowerCase();
            const matches = code.includes(q) || title.includes(q) || custName.includes(q) || custPhone.includes(q);
            if (!matches) return false;
          }

          return true;
        });

        const activeCouponsCount = coupons.filter((c) => c.status === 'ACTIVE').length;
        const usedCouponsCount = coupons.filter((c) => c.status === 'USED').length;

        return (
          <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/80 border border-slate-800 space-y-6 animate-fade-in shadow-xl">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
              <div className="flex items-center space-x-3 rtl:space-x-reverse">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shadow-sm">
                  <Ticket className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-white flex items-center space-x-2 rtl:space-x-reverse">
                    <span>سجل الكوبونات والعروض المصروفة</span>
                    <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 font-bold font-mono">
                      {coupons.length} كوبون
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    متابعة حركة إصدار وصرف الكوبونات حسب الفروع والكاشيرات والعملاء
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={async () => {
                  try {
                    const fresh = await LoyaltyService.getAllStoreCoupons(store.id);
                    setCoupons(fresh);
                  } catch (e) {
                    console.error(e);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center gap-1.5 self-start sm:self-auto transition shadow-sm"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>تحديث الكوبونات 🔄</span>
              </button>
            </div>

            {/* Metric Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-1">
                <span className="text-[11px] text-slate-400 block font-medium">إجمالي الكوبونات</span>
                <div className="flex items-center justify-between">
                  <span className="text-xl font-black text-white font-mono">{coupons.length}</span>
                  <Ticket className="w-4 h-4 text-slate-500" />
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-1">
                <span className="text-[11px] text-slate-400 block font-medium">كوبونات تم صرفها</span>
                <div className="flex items-center justify-between">
                  <span className="text-xl font-black text-rose-400 font-mono">{usedCouponsCount}</span>
                  <Flame className="w-4 h-4 text-rose-500" />
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-1">
                <span className="text-[11px] text-slate-400 block font-medium">كوبونات جاهزة للصرف</span>
                <div className="flex items-center justify-between">
                  <span className="text-xl font-black text-emerald-400 font-mono">{activeCouponsCount}</span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-1">
                <span className="text-[11px] text-slate-400 block font-medium">الفروع النشطة</span>
                <div className="flex items-center justify-between">
                  <span className="text-xl font-black text-amber-400 font-mono">{branches.length || 1}</span>
                  <Building2 className="w-4 h-4 text-amber-500" />
                </div>
              </div>
            </div>

            {/* Filters */}
            <div className="p-4 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                {/* Search */}
                <div className="sm:col-span-5 relative">
                  <Search className="w-4 h-4 absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={couponSearchQuery}
                    onChange={(e) => setCouponSearchQuery(e.target.value)}
                    placeholder="ابحث بكود الكوبون، اسم العرض، أو العميل..."
                    className="w-full bg-slate-900 border border-slate-800 rounded-xl pr-10 pl-4 py-2.5 text-xs text-white placeholder-slate-500 outline-none focus:border-amber-500 transition"
                  />
                </div>

                {/* Status Tabs */}
                <div className="sm:col-span-4 flex items-center gap-1.5">
                  {[
                    { id: 'ALL', label: 'الكل' },
                    { id: 'ACTIVE', label: '🟢 جاهز للصرف' },
                    { id: 'USED', label: '🔥 تم الصرف' },
                  ].map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setCouponStatusFilter(st.id as any)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition shrink-0 ${
                        couponStatusFilter === st.id
                          ? 'bg-amber-500 text-black shadow-sm'
                          : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>

                {/* Branch Filter */}
                <div className="sm:col-span-3 flex items-center justify-end">
                  {branches.length > 0 && (
                    <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-1.5 w-full">
                      <Building2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <select
                        value={couponBranchFilter}
                        onChange={(e) => setCouponBranchFilter(e.target.value)}
                        className="bg-transparent text-slate-300 text-xs font-bold outline-none cursor-pointer w-full"
                      >
                        <option value="ALL" className="bg-slate-900 text-slate-200">
                          📍 جميع الفروع ({branches.length})
                        </option>
                        {branches.map((b) => (
                          <option key={b.id} value={b.id} className="bg-slate-900 text-slate-200">
                            {b.name} {b.city ? `(${b.city})` : ''} {b.is_main ? '⭐' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-950/40">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 font-bold bg-slate-950/80">
                    <th className="py-3.5 px-3">كود الكوبون</th>
                    <th className="py-3.5 px-3">العرض / المكافأة</th>
                    <th className="py-3.5 px-3">العميل</th>
                    <th className="py-3.5 px-3">الفرع</th>
                    <th className="py-3.5 px-3">المسؤول / الكاشير</th>
                    <th className="py-3.5 px-3">الحالة</th>
                    <th className="py-3.5 px-3">تاريخ الاكتساب / الصرف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredCoupons.length > 0 ? (
                    filteredCoupons.map((cpn) => {
                      const cust = customers.find((c) => c.id === cpn.customer_id);
                      const br = resolveCouponBranch(cpn);
                      const staff = cpn.redeemed_by_staff_id
                        ? staffList.find((s) => s.id === cpn.redeemed_by_staff_id)
                        : null;
                      return (
                        <tr key={cpn.id} className="hover:bg-slate-900/60 transition">
                          {/* 1. كود الكوبون */}
                          <td className="py-3.5 px-3">
                            <span className="font-mono font-bold text-amber-400 bg-amber-500/10 px-2 py-1 rounded-lg border border-amber-500/20 text-xs">
                              {cpn.code}
                            </span>
                          </td>

                          {/* 2. العرض / المكافأة */}
                          <td className="py-3.5 px-3">
                            <div className="font-bold text-white">{cpn.title}</div>
                            {cpn.cost_in_points ? (
                              <div className="text-[10px] text-amber-400/90 font-mono mt-0.5">
                                القيمة: {resolveLoyaltyUnit(walletPassConfig.loyalty_mode).formatCost(cpn.cost_in_points)}
                              </div>
                            ) : null}
                          </td>

                          {/* 3. العميل */}
                          <td className="py-3.5 px-3">
                            <div className="font-bold text-white">{cust?.name || 'عميل المتجر'}</div>
                            <div className="text-[11px] font-mono text-slate-400 mt-0.5" dir="ltr">
                              {cust?.phone || ''}
                            </div>
                          </td>

                          {/* 4. الفرع */}
                          <td className="py-3.5 px-3">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold bg-slate-800/90 text-slate-200 border border-slate-700/80 shadow-sm whitespace-nowrap">
                              <Building2 className="w-3 h-3 text-amber-400 shrink-0" />
                              <span>{br.name}</span>
                            </span>
                          </td>

                          {/* 5. المسؤول / الكاشير */}
                          <td className="py-3.5 px-3 font-medium text-slate-300">
                            {staff ? (
                              <span className="text-xs font-bold text-white">{staff.name}</span>
                            ) : cpn.status === 'USED' ? (
                              <span className="text-xs text-slate-400">كاشير المتجر</span>
                            ) : (
                              <span className="text-xs text-slate-500">-</span>
                            )}
                          </td>

                          {/* 6. الحالة */}
                          <td className="py-3.5 px-3">
                            {cpn.status === 'USED' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-500/10 text-rose-300 border border-rose-500/30">
                                <Flame className="w-3 h-3 text-rose-400" />
                                <span>🔥 تم الصرف</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
                                <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                                <span>🟢 جاهز للصرف</span>
                              </span>
                            )}
                          </td>

                          {/* 7. تاريخ الاكتساب / الصرف */}
                          <td className="py-3.5 px-3 text-slate-300 font-mono whitespace-nowrap">
                            <div className="font-bold text-slate-200 text-xs">
                              {cpn.used_at
                                ? `صرف: ${new Date(cpn.used_at).toLocaleDateString('ar-SA', { day: 'numeric', month: 'short' })}`
                                : `اكتساب: ${new Date(cpn.purchased_at || cpn.created_at || '').toLocaleDateString('ar-SA', { day: 'numeric', month: 'short' })}`}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {new Date(cpn.used_at || cpn.purchased_at || cpn.created_at || '').toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' })}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={7} className="text-center py-10 text-slate-500">
                        لا توجد كوبونات تطابق شروط الفلتر المحددة
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

          {loyaltySection === 'referrals' && (
            <ReferralsAdminSection
              store={store}
              walletConfig={currentWalletConfig}
              loyaltyCopy={loyaltyCopy}
              onUpdateWalletConfig={updateWalletSettings}
            />
          )}

          {loyaltySection === 'warranties' && (
            <WarrantiesAdminSection
              store={store}
              walletConfig={currentWalletConfig}
              staffName={authenticatedAdmin?.name || 'مدير المتجر'}
              onUpdateWalletConfig={updateWalletSettings}
            />
          )}
          </div>
        );
      })()}

      {/* ========================================== */}
      {/* 👥 TAB 4: العملاء وحركات العمليات */}
      {/* ========================================== */}
      {!isStoreSuspended && activeTab === 'customers' && (
        <div className="space-y-6 animate-fade-in">
          {customersSection === 'hub' ? (
            /* 🔲 Executive Subtabs Grid Navigation */
            <SubTabsHubGrid<'crm' | 'logs'>
              activeTab={'crm'}
              onSelectTab={(sec) => {
                setCustomersSection(sec);
                window.scrollTo({ top: 150, behavior: 'smooth' });
              }}
              columns="2"
              tabs={[
                {
                  id: 'crm',
                  label: 'دليل وسجل العملاء (CRM)',
                  description: loyaltyCopy.crmDescription,
                  icon: Users,
                  badge: `${customers.length} عميل`,
                  glowColor: 'bg-blue-500/20',
                  iconBg: 'bg-blue-500/15',
                  iconBorder: 'border-blue-500/30',
                  iconColor: 'text-blue-400',
                  statHighlight: `${customers.length} عميل مسجل بالمتجر`,
                },
                {
                  id: 'logs',
                  label: 'سجل العمليات والتدقيق (Audit Trail)',
                  description: loyaltyCopy.logsDescription,
                  icon: FileText,
                  badge: `${auditLogs.length} حركة`,
                  glowColor: 'bg-emerald-500/20',
                  iconBg: 'bg-emerald-500/15',
                  iconBorder: 'border-emerald-500/30',
                  iconColor: 'text-emerald-400',
                  statHighlight: `${auditLogs.length} حركة مسجلة بالكامل`,
                },
              ]}
            />
          ) : (
            /* ⬅️ Focused Header when a sub-section is open */
            <SubSectionFocusedHeader
              title={
                customersSection === 'crm'
                  ? 'دليل وسجل العملاء (CRM)'
                  : 'سجل العمليات والتدقيق المالي (Audit Trail)'
              }
              badge={
                customersSection === 'crm'
                  ? `${customers.length} عميل`
                  : `${auditLogs.length} حركة`
              }
              icon={customersSection === 'crm' ? Users : FileText}
              iconBg={customersSection === 'crm' ? 'bg-blue-500/15' : 'bg-emerald-500/15'}
              iconBorder={customersSection === 'crm' ? 'border-blue-500/30' : 'border-emerald-500/30'}
              iconColor={customersSection === 'crm' ? 'text-blue-400' : 'text-emerald-400'}
              backLabel="العودة لأقسام العملاء والعمليات"
              onBack={() => setCustomersSection('hub')}
              activeId={customersSection}
              onSelectQuickJump={(id) => setCustomersSection(id as any)}
              quickJumpOptions={[
                { id: 'crm', label: 'دليل وسجل العملاء' },
                { id: 'logs', label: 'سجل العمليات والتدقيق' },
              ]}
              isDarkTheme={isDarkTheme}
            />
          )}

          {/* Sub-Section 1: CRM Directory */}
          {customersSection === 'crm' && (
            <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/80 border border-slate-800 space-y-6 animate-fade-in shadow-xl">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-slate-800">
                <div className="flex items-center space-x-3 rtl:space-x-reverse">
                  <div className="w-12 h-12 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 shadow-sm">
                    <Users className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-bold text-white flex items-center space-x-2 rtl:space-x-reverse">
                      <span>سجل ودليل العملاء</span>
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 font-mono font-bold">
                        {filteredCustomers.length} من أصل {customers.length} عميل
                      </span>
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {loyaltyCopy.supportsTiers
                        ? `عرض بيانات العملاء، الرتبة، الرصيد، التنشيط/التعطيل، و${loyaltyCopy.adjustTitle}`
                        : `عرض بيانات العملاء، ${loyaltyCopy.balanceLabel}، التنشيط/التعطيل، و${loyaltyCopy.adjustTitle}`}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start md:self-auto flex-wrap">
                  <button
                    type="button"
                    onClick={handleOpenBroadcastCustomerNotification}
                    className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-xs font-bold flex items-center space-x-1.5 rtl:space-x-reverse border border-amber-500/30 transition shadow-sm"
                  >
                    <Bell className="w-3.5 h-3.5 text-amber-400" />
                    <span>إشعار جماعي للعملاء 📢</span>
                  </button>
                  <button
                    onClick={handleExportCustomersCSV}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-300 text-xs font-semibold flex items-center space-x-1.5 rtl:space-x-reverse border border-emerald-500/30 transition shadow-sm"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                    <span>تصدير إكسل (Excel)</span>
                  </button>
                </div>
              </div>

              {/* Filter and Search Bar */}
              <div className="flex flex-col sm:flex-row items-center gap-3">
                <div className="relative flex-1 w-full">
                  <input
                    type="text"
                    placeholder="ابحث بالاسم أو برقم الجوال..."
                    value={customerSearchQuery}
                    onChange={(e) => setCustomerSearchQuery(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-slate-500 outline-none pr-9"
                  />
                  <Search className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
                </div>

                {loyaltyCopy.supportsTiers && (
                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <Filter className="w-4 h-4 text-slate-500" />
                    <select
                      value={customerTierFilter}
                      onChange={(e) => setCustomerTierFilter(e.target.value)}
                      className="bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-2xl px-3 py-2.5 text-xs text-white outline-none font-medium"
                    >
                      <option value="ALL">جميع الرتب</option>
                      {tiers.map((t) => (
                        <option key={t.id} value={t.tier_name}>
                          {t.tier_name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {customerActionSuccess && (
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-slate-200 text-xs font-semibold animate-fade-in flex items-center space-x-2 rtl:space-x-reverse">
                  <CheckCircle className="w-4 h-4 text-emerald-400" />
                  <span>{customerActionSuccess}</span>
                </div>
              )}

              {/* Customers Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 font-medium">
                      <th className="pb-3 px-3">اسم العميل</th>
                      <th className="pb-3 px-3">رقم الجوال</th>
                      {loyaltyCopy.supportsTiers && <th className="pb-3 px-3">الرتبة الحالية</th>}
                      <th className="pb-3 px-3">{loyaltyCopy.balanceLabel}</th>
                      <th className="pb-3 px-3">{loyaltyCopy.totalMetricLabel}</th>
                      <th className="pb-3 px-3">آخر زيارة</th>
                      <th className="pb-3 px-3 text-center">حالة الحساب</th>
                      <th className="pb-3 px-3 text-center">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {filteredCustomers.length > 0 ? (
                      filteredCustomers.map((cust) => {
                        const currentTier =
                          tiers
                            .filter((t) => t.required_xp <= cust.lifetime_xp)
                            .sort((a, b) => b.required_xp - a.required_xp)[0] || tiers[0];
                        const isActive = cust.is_active !== false;

                        return (
                          <tr key={cust.id} className="hover:bg-slate-950/40 transition">
                            <td className="py-3.5 px-3">
                              <div className="flex items-center space-x-2 rtl:space-x-reverse">
                                <div className="w-8 h-8 rounded-xl bg-slate-800 text-slate-200 font-bold flex items-center justify-center text-xs border border-slate-700">
                                  {cust.name ? cust.name.charAt(0) : 'ع'}
                                </div>
                                <div>
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-bold text-white block">
                                      {cust.name || 'عميل'}
                                    </span>
                                    {cust.special_date && (() => {
                                      const curYear = new Date().getFullYear();
                                      const claimedThisYear =
                                        cust.special_date_claimed_year === curYear ||
                                        (cust.special_date_next_eligible_year ?? 0) > curYear;
                                      const nextYear =
                                        cust.special_date_next_eligible_year ||
                                        (claimedThisYear ? curYear + 1 : curYear);
                                      return (
                                        <>
                                          <span
                                            className="inline-flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded-full bg-pink-500/15 text-pink-300 border border-pink-500/30 font-bold"
                                            title={`اليوم المفضل: ${cust.special_date_type || 'مناسبة'} (${cust.special_date})`}
                                          >
                                            <span>🎁</span>
                                            <span>{cust.special_date}</span>
                                          </span>
                                          {claimedThisYear && (
                                            <span
                                              className="inline-flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-bold"
                                              title={`تمت الاستفادة لعام ${curYear} — الاستحقاق القادم تلقائياً ${nextYear}`}
                                            >
                                              تمت هدية {curYear} • القادم {nextYear}
                                            </span>
                                          )}
                                        </>
                                      );
                                    })()}
                                  </div>
                                  <button
                                    onClick={() => handleOpenEditCustomer(cust)}
                                    className="text-[10px] text-slate-400 hover:text-white flex items-center gap-0.5 mt-0.5"
                                  >
                                    <Edit3 className="w-2.5 h-2.5" />
                                    <span>{cust.name ? 'تعديل' : '+ إضافة اسم'}</span>
                                  </button>
                                </div>
                              </div>
                            </td>

                            <td className="py-3.5 px-3 font-mono text-slate-300 font-medium" dir="ltr">
                              {cust.phone}
                            </td>

                            {loyaltyCopy.supportsTiers && (
                              <td className="py-3.5 px-3">
                                <span className="inline-flex items-center px-2.5 py-1 rounded-xl text-[11px] font-medium bg-slate-800 text-slate-200 border border-slate-700">
                                  {currentTier?.tier_name || 'ضيف'}
                                </span>
                              </td>
                            )}

                            <td className="py-3.5 px-3 font-mono font-bold text-white text-sm">
                              {loyaltyCopy.isStamps ? (() => {
                                const prog = computeStampProgress(cust.wallet_balance, stampsTargetCount);
                                return (
                                  <div className="flex flex-col">
                                    <span>
                                      {prog.currentStamps} / {prog.target}
                                      <span className="text-[10px] text-amber-300 font-normal mr-1">ختم</span>
                                    </span>
                                    {cust.wallet_balance > prog.target && (
                                      <span className="text-[10px] text-slate-500 font-normal">الإجمالي: {cust.wallet_balance}</span>
                                    )}
                                  </div>
                                );
                              })() : loyaltyCopy.isCashback ? (
                                <>
                                  {Number(cust.wallet_balance).toFixed(2)}
                                  <span className="text-[10px] text-slate-400 font-normal mr-1">ر.س</span>
                                </>
                              ) : (
                                <>
                                  {cust.wallet_balance.toLocaleString()}
                                  <span className="text-[10px] text-slate-400 font-normal mr-1">نقطة</span>
                                </>
                              )}
                            </td>

                            <td className="py-3.5 px-3 font-mono text-slate-300">
                              {loyaltyCopy.isStamps ? (
                                <>
                                  {cust.lifetime_xp.toLocaleString()} <span className="text-[10px] text-slate-400 font-sans">ختم</span>
                                </>
                              ) : loyaltyCopy.isCashback ? (
                                <>
                                  {Number(cust.lifetime_xp || 0).toFixed(2)} <span className="text-[10px] text-slate-400 font-sans">ر.س</span>
                                </>
                              ) : (
                                <>{cust.lifetime_xp.toLocaleString()} XP</>
                              )}
                            </td>

                            <td className="py-3.5 px-3 text-slate-400 font-mono text-[11px]">
                              {cust.last_visit_date
                                ? new Date(cust.last_visit_date).toLocaleDateString('ar-SA', {
                                    day: 'numeric',
                                    month: 'short',
                                    year: 'numeric',
                                  })
                                : 'جديد'}
                            </td>

                            <td className="py-3.5 px-3 text-center">
                              <button
                                onClick={() => handleToggleCustomerActive(cust)}
                                className={`px-3 py-1 rounded-full text-[11px] font-medium border transition ${
                                  isActive
                                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                    : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                                }`}
                                title="اضغط لتغيير حالة الحساب"
                              >
                                {isActive ? '● نشط' : '○ موقوف'}
                              </button>
                            </td>

                            <td className="py-3.5 px-3 text-center">
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  onClick={() => handleOpenAdjustPoints(cust)}
                                  className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition"
                                  title={loyaltyCopy.adjustTitle}
                                >
                                  <Zap className="w-3.5 h-3.5" />
                                </button>

                                <button
                                  onClick={() => handleCustomerDirectWhatsApp(cust)}
                                  className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition"
                                  title="إرسال رسالة واتساب للعميل"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                </button>

                                <button
                                  onClick={() => handleOpenCustomerNotification(cust)}
                                  className="p-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 hover:text-amber-300 border border-amber-500/30 transition shadow-sm"
                                  title="إرسال إشعار فوري داخل التطبيق للعميل"
                                >
                                  <Bell className="w-3.5 h-3.5" />
                                </button>

                                <button
                                  onClick={() => {
                                    setDispatchTargetMode('selected');
                                    setDispatchSelectedCustomerIds([cust.id]);
                                    setDispatchFeedback(null);
                                    setActiveTab('loyalty');
                                    setLoyaltySection('gamification');
                                  }}
                                  className="p-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 hover:text-emerald-300 border border-emerald-500/30 transition shadow-sm"
                                  title="إرسال لعبة حظ / اكشط واربح لهذا العميل 🎰"
                                >
                                  <Gift className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={loyaltyCopy.supportsTiers ? 8 : 7} className="py-8 text-center text-slate-500">
                          لا يوجد أي عملاء يطابقون خيارات البحث الحالية.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Sub-Section 2: Operations Ledger */}
          {customersSection === 'logs' && (() => {
            // Date Boundaries
            const now = new Date();
            const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
            const sevenDaysAgo = startOfToday - 7 * 24 * 60 * 60 * 1000;
            const thirtyDaysAgo = startOfToday - 30 * 24 * 60 * 60 * 1000;

            // Apply all filters: Date, Action, Staff, Entry Method, Search Query
            const filteredAuditLogs = auditLogs.filter((log) => {
              const logTime = new Date(log.created_at).getTime();

              // Date filter
              if (logDateFilter === 'TODAY' && logTime < startOfToday) return false;
              if (logDateFilter === '7DAYS' && logTime < sevenDaysAgo) return false;
              if (logDateFilter === '30DAYS' && logTime < thirtyDaysAgo) return false;

              // Action Type filter
              if (logActionFilter === 'PURCHASE' && log.action !== 'PURCHASE') return false;
              if (
                logActionFilter === 'REDEEM' &&
                log.action !== 'REDEEM_COUPON' &&
                log.action !== 'REDEEM_REWARD' &&
                log.action !== 'PURCHASE_COUPON'
              ) {
                return false;
              }
              if (logActionFilter === 'ADJUSTMENT' && log.action !== 'ADJUSTMENT') return false;
              if (
                logActionFilter === 'SERVICE_BOOKING' &&
                log.action !== 'SERVICE_BOOKING' &&
                (log.action as string) !== 'BOOKING'
              ) {
                return false;
              }

              // Entry method filter
              if (logFilter === 'manual' && log.entry_method !== 'manual') return false;
              if (logFilter === 'qr_scan' && log.entry_method === 'manual') return false;

              // Staff filter
              if (logStaffFilter !== 'ALL') {
                const cashierName = log.metadata?.cashier_name || '';
                const matchingStaff = staffList.find(
                  (s) => s.id === logStaffFilter || s.name === logStaffFilter || s.id === log.staff_id
                );
                const matchesId = log.staff_id === logStaffFilter;
                const matchesName =
                  cashierName === logStaffFilter || (matchingStaff && cashierName === matchingStaff.name);
                if (!matchesId && !matchesName) return false;
              }

              // Branch filter
              if (logBranchFilter !== 'ALL') {
                const resBranch = resolveLogBranch(log);
                if (resBranch.id !== logBranchFilter && resBranch.name !== logBranchFilter) {
                  return false;
                }
              }

              // Search Query
              if (logSearchQuery.trim()) {
                const q = logSearchQuery.trim().toLowerCase();
                const customerName = (log.customer_name || '').toLowerCase();
                const customerPhone = (log.customer_phone || '').toLowerCase();
                const couponCode = (log.metadata?.coupon_code || '').toLowerCase();
                const privilegeTitle = (log.metadata?.privilege_title || '').toLowerCase();
                const note = (log.metadata?.note || '').toLowerCase();
                const cashierName = (log.metadata?.cashier_name || '').toLowerCase();
                const amountStr = log.purchase_amount ? log.purchase_amount.toString() : '';

                const matches =
                  customerName.includes(q) ||
                  customerPhone.includes(q) ||
                  couponCode.includes(q) ||
                  privilegeTitle.includes(q) ||
                  note.includes(q) ||
                  cashierName.includes(q) ||
                  amountStr.includes(q);
                if (!matches) return false;
              }

              return true;
            });

            // Summary calculations
            const totalSalesAmount = filteredAuditLogs
              .filter((l) => l.action === 'PURCHASE' || (Number(l.purchase_amount) || 0) < 0)
              .reduce((sum, l) => sum + (Number(l.purchase_amount) || 0), 0);

            const totalPointsAwarded = filteredAuditLogs
              .filter((l) => l.points_changed > 0)
              .reduce((sum, l) => sum + l.points_changed, 0);

            const totalRedeemedCoupons = filteredAuditLogs.filter(
              (l) => l.action === 'REDEEM_COUPON' || l.action === 'REDEEM_REWARD'
            ).length;

            const manualLogsCount = filteredAuditLogs.filter((l) => l.entry_method === 'manual').length;
            const qrLogsCount = filteredAuditLogs.filter((l) => l.entry_method !== 'manual').length;

            const handleRefreshLogs = async () => {
              try {
                const fresh = await LoyaltyService.getAuditLogs(store.id);
                setAuditLogs(fresh);
              } catch (e) {
                console.error(e);
              }
            };

            return (
              <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/80 border border-slate-800 space-y-6 animate-fade-in shadow-xl">
                {/* Header Title & Subtitle */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
                  <div className="flex items-center space-x-3 rtl:space-x-reverse">
                    <div className="w-12 h-12 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 shadow-sm">
                      <FileText className="w-6 h-6 text-amber-400" />
                    </div>
                    <div>
                      <h3 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
                        <span>سجل العمليات والطلبات المركزي</span>
                        {manualLogsCount > 0 && (
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30 animate-pulse">
                            ⚠️ {manualLogsCount} إدخال يدوي
                          </span>
                        )}
                      </h3>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {loyaltyCopy.logsDescription}
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={handleRefreshLogs}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center gap-1.5 self-start sm:self-auto transition shadow-sm"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>تحديث السجل 🔄</span>
                  </button>
                </div>

                {/* 📊 Summary Metrics Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-1">
                    <span className="text-[11px] text-slate-400 block font-medium">إجمالي العمليات</span>
                    <div className="flex items-center justify-between">
                      <span className="text-xl font-black text-white font-mono">{filteredAuditLogs.length}</span>
                      <Layers className="w-4 h-4 text-slate-500" />
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-1">
                    <span className="text-[11px] text-slate-400 block font-medium">مبيعات الفواتير</span>
                    <div className="flex items-center justify-between">
                      <span className="text-xl font-black text-emerald-400 font-mono">
                        {totalSalesAmount.toLocaleString()} <span className="text-xs font-sans">ر.س</span>
                      </span>
                      <Coins className="w-4 h-4 text-emerald-500" />
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-1">
                    <span className="text-[11px] text-slate-400 block font-medium">{loyaltyCopy.earnedMetricLabel}</span>
                    <div className="flex items-center justify-between">
                      <span className="text-xl font-black text-amber-400 font-mono">
                        +{totalPointsAwarded.toLocaleString()}
                      </span>
                      <Zap className="w-4 h-4 text-amber-500" />
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-1">
                    <span className="text-[11px] text-slate-400 block font-medium">كوبونات تم حرقها</span>
                    <div className="flex items-center justify-between">
                      <span className="text-xl font-black text-rose-400 font-mono">{totalRedeemedCoupons}</span>
                      <Flame className="w-4 h-4 text-rose-500" />
                    </div>
                  </div>
                </div>

                {/* 🔍 Quick Filter Suite */}
                <div className="p-4 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-3">
                  {/* Row 1: Search Bar & Date Filter Presets */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    {/* Search Box */}
                    <div className="sm:col-span-6 relative">
                      <Search className="w-4 h-4 absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={logSearchQuery}
                        onChange={(e) => setLogSearchQuery(e.target.value)}
                        placeholder="بحث سريع بالاسم، رقم الجوال، كود الكوبون، أو المبلغ..."
                        className="w-full bg-slate-900 border border-slate-800 rounded-xl pr-10 pl-4 py-2.5 text-xs text-white placeholder-slate-500 outline-none focus:border-amber-500 transition"
                      />
                      {logSearchQuery && (
                        <button
                          onClick={() => setLogSearchQuery('')}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {/* Date Filter Buttons */}
                    <div className="sm:col-span-6 flex items-center justify-start sm:justify-end gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                      <span className="text-xs text-slate-400 font-medium ml-1 shrink-0 flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        <span>التاريخ:</span>
                      </span>
                      {[
                        { id: 'ALL', label: 'الكل' },
                        { id: 'TODAY', label: 'اليوم' },
                        { id: '7DAYS', label: 'آخر 7 أيام' },
                        { id: '30DAYS', label: 'آخر 30 يوماً' },
                      ].map((df) => (
                        <button
                          key={df.id}
                          onClick={() => setLogDateFilter(df.id as any)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition shrink-0 ${
                            logDateFilter === df.id
                              ? 'bg-amber-500 text-black shadow-sm'
                              : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
                          }`}
                        >
                          {df.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Row 2: Operation Type, Entry Method, and Cashier Filters */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-2 border-t border-slate-800/80">
                    {/* Action Type Filters */}
                    <div className="sm:col-span-6 flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-slate-400 font-medium ml-1 shrink-0">نوع الحركة:</span>
                      {[
                        { id: 'ALL', label: 'الكل' },
                        { id: 'PURCHASE', label: loyaltyCopy.purchaseFilterLabel },
                        { id: 'REDEEM', label: '🔥 حرق كوبونات' },
                        { id: 'SERVICE_BOOKING', label: '💇‍♂️ حجز مواعيد' },
                        { id: 'ADJUSTMENT', label: '⚡ تعديل رصيد' },
                      ].map((af) => (
                        <button
                          key={af.id}
                          onClick={() => setLogActionFilter(af.id as any)}
                          className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition ${
                            logActionFilter === af.id
                              ? 'bg-slate-800 text-white border border-slate-700 shadow-sm'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {af.label}
                        </button>
                      ))}
                    </div>

                    {/* Entry Method & Staff Dropdowns */}
                    <div className="sm:col-span-6 flex items-center justify-start sm:justify-end gap-2 flex-wrap">
                      {/* Entry Method Buttons */}
                      <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800">
                        <button
                          onClick={() => setLogFilter('all')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                            logFilter === 'all' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          الكل
                        </button>
                        <button
                          onClick={() => setLogFilter('qr_scan')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition flex items-center gap-1 ${
                            logFilter === 'qr_scan'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          <ShieldCheck className="w-3 h-3" />
                          <span>مسح مباشر ({qrLogsCount})</span>
                        </button>
                        <button
                          onClick={() => setLogFilter('manual')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition flex items-center gap-1 ${
                            logFilter === 'manual'
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          <AlertTriangle className="w-3 h-3 text-amber-400" />
                          <span>يدوي ({manualLogsCount})</span>
                        </button>
                      </div>

                      {/* Cashier Staff Dropdown */}
                      {staffList.length > 0 && (
                        <select
                          value={logStaffFilter}
                          onChange={(e) => setLogStaffFilter(e.target.value)}
                          className="bg-slate-900 border border-slate-800 text-slate-300 text-xs font-bold rounded-xl px-3 py-1.5 outline-none focus:border-amber-500"
                        >
                          <option value="ALL">جميع الكاشيرات ({staffList.length})</option>
                          {staffList.map((s) => (
                            <option key={s.id} value={s.name}>
                              {s.name} ({s.role === 'admin' ? 'مدير' : 'كاشير'})
                            </option>
                          ))}
                        </select>
                      )}

                      {/* Branch Filter Dropdown */}
                      {branches.length > 0 && (
                        <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-1.5">
                          <Building2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <select
                            value={logBranchFilter}
                            onChange={(e) => setLogBranchFilter(e.target.value)}
                            className="bg-transparent text-slate-300 text-xs font-bold outline-none cursor-pointer"
                          >
                            <option value="ALL" className="bg-slate-900 text-slate-200">
                              📍 جميع الفروع ({branches.length})
                            </option>
                            {branches.map((b) => (
                              <option key={b.id} value={b.id} className="bg-slate-900 text-slate-200">
                                {b.name} {b.city ? `(${b.city})` : ''} {b.is_main ? '⭐' : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* 📋 Unified Operations Ledger Table */}
                <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-950/40">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400 font-bold bg-slate-950/80">
                        <th className="py-3.5 px-3">التاريخ والوقت</th>
                        <th className="py-3.5 px-3">الفرع</th>
                        <th className="py-3.5 px-3">نوع الحركة</th>
                        <th className="py-3.5 px-3">التفاصيل (المبلغ / الكوبون)</th>
                        <th className="py-3.5 px-3">بيانات العميل</th>
                        <th className="py-3.5 px-3">طريقة الإدخال</th>
                        <th className="py-3.5 px-3">المسؤول / الكاشير</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {filteredAuditLogs.length > 0 ? (
                        filteredAuditLogs.map((log) => {
                          const isManual = log.entry_method === 'manual';
                          return (
                            <tr
                              key={log.id}
                              className={`transition ${
                                isManual ? 'bg-amber-500/[0.03] hover:bg-amber-500/[0.07]' : 'hover:bg-slate-900/60'
                              }`}
                            >
                              {/* 1. التاريخ والوقت */}
                              <td className="py-3.5 px-3 text-slate-300 font-mono whitespace-nowrap">
                                <div className="font-bold text-slate-200">
                                  {new Date(log.created_at).toLocaleDateString('ar-SA', {
                                    day: 'numeric',
                                    month: 'short',
                                    year: 'numeric',
                                  })}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {new Date(log.created_at).toLocaleTimeString('ar-SA', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </div>
                              </td>

                              {/* 1-B. الفرع */}
                              <td className="py-3.5 px-3">
                                {(() => {
                                  const br = resolveLogBranch(log);
                                  return (
                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold bg-slate-800/90 text-slate-200 border border-slate-700/80 shadow-sm whitespace-nowrap">
                                      <Building2 className="w-3 h-3 text-amber-400 shrink-0" />
                                      <span>{br.name}</span>
                                    </span>
                                  );
                                })()}
                              </td>

                              {/* 2. نوع الحركة */}
                              <td className="py-3.5 px-3">
                                <span
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                                    log.action === 'PURCHASE'
                                      ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                                      : log.action === 'REDEEM_COUPON' || log.action === 'REDEEM_REWARD'
                                      ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                                      : log.action === 'PURCHASE_COUPON'
                                      ? 'bg-indigo-500/10 text-indigo-300 border-indigo-500/30'
                                      : log.action === 'SERVICE_BOOKING' || (log.action as string) === 'BOOKING'
                                      ? 'bg-blue-500/10 text-blue-300 border-blue-500/30'
                                      : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                                  }`}
                                >
                                  {log.action === 'PURCHASE' ? (
                                    <>
                                      <Zap className="w-3 h-3" />
                                      <span>{loyaltyCopy.purchaseLogBadge}</span>
                                    </>
                                  ) : log.action === 'REDEEM_COUPON' || log.action === 'REDEEM_REWARD' ? (
                                    <>
                                      <Flame className="w-3 h-3 text-rose-400" />
                                      <span>🔥 حرق واستلام كوبون</span>
                                    </>
                                  ) : log.action === 'PURCHASE_COUPON' ? (
                                    <>
                                      <Gift className="w-3 h-3" />
                                      <span>{loyaltyCopy.purchaseCouponBadge}</span>
                                    </>
                                  ) : log.action === 'SERVICE_BOOKING' || (log.action as string) === 'BOOKING' ? (
                                    <>
                                      <Calendar className="w-3 h-3 text-blue-400" />
                                      <span>💇‍♂️ حجز موعد خدمة</span>
                                    </>
                                  ) : (
                                    <>
                                      <Sliders className="w-3 h-3" />
                                      <span>⚡ تعديل رصيد يدوي</span>
                                    </>
                                  )}
                                </span>
                              </td>

                              {/* 3. التفاصيل */}
                              <td className="py-3.5 px-3">
                                <div className="space-y-0.5">
                                  {log.action === 'PURCHASE' ? (
                                    <div>
                                      <span className="font-bold text-white font-mono text-xs">
                                        فاتورة: {log.purchase_amount || 0} ر.س
                                      </span>
                                      <span className="text-[11px] font-bold text-amber-400 font-mono mr-2 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                                        {loyaltyCopy.formatDelta(log.points_changed)}
                                      </span>
                                    </div>
                                  ) : log.action === 'SERVICE_BOOKING' || (log.action as string) === 'BOOKING' ? (
                                    <div className="space-y-0.5">
                                      <div className="font-bold text-white text-xs flex items-center gap-1.5">
                                        <span>{log.metadata?.service_name || 'خدمة'}</span>
                                        {log.purchase_amount ? (
                                          <span className="text-[10px] font-mono text-amber-400 bg-amber-500/10 px-1.5 py-0.2 rounded border border-amber-500/20">
                                            {log.purchase_amount} ر.س
                                          </span>
                                        ) : null}
                                      </div>
                                      <div className="text-[10px] text-slate-400 font-mono flex items-center gap-1">
                                        <span className="text-blue-300 font-bold">{log.metadata?.specialist_name || 'أي مختص'}</span>
                                        <span>•</span>
                                        <span>{log.metadata?.booking_date} الساعة {log.metadata?.booking_time}</span>
                                        {log.metadata?.booking_number && (
                                          <span className="text-amber-400 font-bold">#{log.metadata.booking_number}</span>
                                        )}
                                      </div>
                                    </div>
                                  ) : log.metadata?.privilege_title || log.metadata?.coupon_code ? (
                                    <div>
                                      <strong className="text-white text-xs block">
                                        {log.metadata.privilege_title || 'مكافأة'}
                                      </strong>
                                      {log.metadata?.coupon_code && (
                                        <span className="text-[10px] font-mono text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/30 mt-0.5 inline-block">
                                          كود: {log.metadata.coupon_code}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <div>
                                      <span className="text-white font-mono font-bold">
                                        {loyaltyCopy.formatDelta(log.points_changed)}
                                      </span>
                                      {log.metadata?.reason && (
                                        <span className="text-[10px] text-slate-400 block mt-0.5">
                                          السبب: {log.metadata.reason}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </td>

                              {/* 4. بيانات العميل */}
                              <td className="py-3.5 px-3">
                                <div className="font-bold text-white">
                                  {log.customer_name || 'عميل المتجر'}
                                </div>
                                <div className="text-[11px] font-mono text-slate-400 mt-0.5" dir="ltr">
                                  {log.customer_phone || log.customer_id?.substring(0, 10)}
                                </div>
                              </td>

                              {/* 5. طريقة الإدخال */}
                              <td className="py-3.5 px-3">
                                {isManual ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/10 text-amber-300 border border-amber-500/40">
                                    <AlertTriangle className="w-3 h-3 text-amber-400" />
                                    <span>⚠️ إدخال يدوي</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
                                    <ShieldCheck className="w-3 h-3 text-emerald-400" />
                                    <span>🛡️ مسح مباشر</span>
                                  </span>
                                )}
                              </td>

                              {/* 6. المسؤول / الكاشير */}
                              <td className="py-3.5 px-3 font-medium text-slate-300">
                                {log.action === 'PURCHASE_COUPON' ? (
                                  <span className="text-xs text-slate-400">📱 العميل (عبر المحفظة)</span>
                                ) : (
                                  <div>
                                    <span className="text-xs font-bold text-white">
                                      {log.metadata?.cashier_name ||
                                        staffList.find((s) => s.id === log.staff_id)?.name ||
                                        'كاشير المتجر'}
                                    </span>
                                    {log.metadata?.note && (
                                      <span className="text-[10px] text-slate-400 block mt-0.5">
                                        {log.metadata.note}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan={7} className="py-12 text-center text-slate-500 space-y-2">
                            <FileText className="w-8 h-8 text-slate-600 mx-auto" />
                            <p className="text-xs">لا توجد أي حركات مطابقة لشروط البحث والفلتر المحددة.</p>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* ========================================== */}
      {/* 🧾 TAB: العمليات والورديات والمصروفات */}
      {/* ========================================== */}
      {!isStoreSuspended && activeTab === 'pos_operations' && (
        <POSOperationsTab
          store={store}
          branches={branches}
          staffList={staffList}
        />
      )}

      {/* ========================================== */}
      {/* 🛡️ TAB 5: طاقم العمل والصلاحيات */}
      {/* ========================================== */}
      {!isStoreSuspended && activeTab === 'staff' && (
        <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/80 border border-slate-800 space-y-6 animate-fade-in shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
            <div className="flex items-center space-x-3 rtl:space-x-reverse">
              <div className="w-12 h-12 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 shadow-sm">
                <Users className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-white flex items-center space-x-2 rtl:space-x-reverse">
                  <span>طاقم العمل والصلاحيات</span>
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 font-bold font-mono">
                    {staffList.length} موظف
                  </span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {!activeStoreModules.pos
                    ? 'إضافة موظفي مسح الولاء والمدراء وتحديد صلاحية المسح الإجباري بالكاميرا 🔒 أو الإدخال اليدوي'
                    : 'إضافة الكاشير والمدراء وتحديد صلاحية المسح الإجباري بالكاميرا 🔒 أو الإدخال اليدوي'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsCashierPaywallOpen(true)}
                className="px-3 py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 text-xs font-bold flex items-center gap-1.5 transition"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>
                  {!activeStoreModules.pos
                    ? 'إضافة مقعد ماسح ولاء إضافي (200 ر.س)'
                    : 'شراء كاشير إضافي (200 ر.س)'}
                </span>
              </button>

              <button
                onClick={() => {
                  if (isCashierLimitReached) {
                    setIsCashierPaywallOpen(true);
                  } else {
                    setIsAddStaffOpen(true);
                  }
                }}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 font-bold text-xs sm:text-sm flex items-center justify-center space-x-2 rtl:space-x-reverse shadow-sm transition self-start sm:self-auto"
              >
                <UserPlus className="w-4 h-4 text-amber-400" />
                <span>
                  {!activeStoreModules.pos
                    ? '+ إضافة موظف ولاء / مدير جديد'
                    : '+ إضافة كاشير / مدير جديد'}
                </span>
              </button>
            </div>
          </div>

          {/* Cashier / Loyalty Scanner Quota & Capacity Status Box */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
            <div className="flex items-center space-x-3 rtl:space-x-reverse">
              <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 font-bold">
                {!activeStoreModules.pos ? '📷' : '⚡'}
              </div>
              <div>
                <span className="font-bold text-white block">
                  {!activeStoreModules.pos ? 'سعة أجهزة مسح الولاء:' : 'سعة نقاط البيع (الكاشير):'}
                </span>
                <span className="text-slate-400 text-[11px]">
                  مستغل حالياً <strong className="text-white">{activeCashiersCount}</strong> من أصل <strong className="text-amber-400">{maxCashiersAllowed}</strong> {!activeStoreModules.pos ? 'موظف مسح ولاء' : 'كاشير'} متاح في باقتك.
                </span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-32 bg-slate-800 h-2 rounded-full overflow-hidden border border-slate-700">
                <div
                  className={`h-full transition-all ${
                    isCashierLimitReached ? 'bg-rose-500' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${Math.min(100, (activeCashiersCount / maxCashiersAllowed) * 100)}%` }}
                />
              </div>
              <span className={`font-mono font-bold text-xs px-2.5 py-0.5 rounded-lg border ${
                isCashierLimitReached
                  ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                  : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
              }`}>
                {isCashierLimitReached ? 'اكتملت السعة' : `${activeCashiersCount}/${maxCashiersAllowed} متاح`}
              </span>
            </div>
          </div>

          {/* 🔗 Quick Staff Portal Login Link Box */}
          <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-emerald-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                <Camera className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span className="font-bold text-white block">
                  {!activeStoreModules.pos
                    ? 'رابط دخول موظفي مسح الولاء والمكافآت (Scanner Portal):'
                    : 'رابط دخول موظفي الكاشير والمسح (POS / Scanner):'}
                </span>
                <p className="text-[11px] text-slate-400 font-mono truncate select-all mt-0.5">
                  {posUrl}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={posUrl}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold text-[11px] flex items-center gap-1.5 transition"
              >
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                <span>فتح الشاشة</span>
              </a>
              <button
                type="button"
                onClick={() => copyToClipboard(posUrl, 'staff_portal_link')}
                className="px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 font-bold text-[11px] flex items-center gap-1.5 transition"
              >
                {copiedLinkKey === 'staff_portal_link' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedLinkKey === 'staff_portal_link' ? 'تم النسخ!' : 'نسخ رابط الموظف'}</span>
              </button>
            </div>
          </div>

          {staffActionSuccess && (
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-slate-200 text-xs font-semibold animate-fade-in flex items-center space-x-2 rtl:space-x-reverse">
              <CheckCircle className="w-4 h-4 text-emerald-400" />
              <span>{staffActionSuccess}</span>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-medium">
                  <th className="pb-3 px-3">اسم الموظف</th>
                  <th className="pb-3 px-3">رقم الجوال (الدخول)</th>
                  <th className="pb-3 px-3">الصلاحية</th>
                  <th className="pb-3 px-3">رمز الدخول (PIN)</th>
                  <th className="pb-3 px-3">صلاحية المسح</th>
                  <th className="pb-3 px-3">حالة الحساب</th>
                  <th className="pb-3 px-3 text-center">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {staffList.map((staff) => (
                  <tr key={staff.id} className="hover:bg-slate-950/40 transition">
                    <td className="py-3.5 px-3 font-bold text-white text-sm">
                      {staff.name}
                    </td>
                    <td className="py-3.5 px-3 font-mono text-slate-300 text-xs" dir="ltr">
                      {staff.phone || 'غير مسجل'}
                    </td>
                    <td className="py-3.5 px-3">
                      <span className="inline-flex items-center px-2.5 py-1 rounded-xl text-[11px] font-medium bg-slate-800 text-slate-200 border border-slate-700">
                        {staff.role === 'admin'
                          ? 'مدير المتجر'
                          : !activeStoreModules.pos
                          ? 'موظف ماسح ولاء 📷'
                          : 'كاشير POS'}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 font-mono text-slate-300">
                      <div className="flex items-center space-x-2 rtl:space-x-reverse">
                        <span
                          dir="ltr"
                          className={`bg-slate-950 px-2.5 py-1 rounded-lg border tracking-widest font-bold ${
                            revealedStaffPins[staff.id]
                              ? 'text-amber-400 border-amber-500/40'
                              : 'text-slate-400 border-slate-800'
                          }`}
                        >
                          {revealedStaffPins[staff.id] || '••••'}
                        </span>
                        <button
                          type="button"
                          disabled={revealingStaffPinId === staff.id}
                          onClick={() => handleToggleRevealStaffPin(staff)}
                          className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-amber-400 border border-slate-700 transition disabled:opacity-50"
                          title={revealedStaffPins[staff.id] ? 'إخفاء الرمز السري' : 'إظهار الرمز السري'}
                        >
                          {revealedStaffPins[staff.id] ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEditStaffPin(staff)}
                          className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white border border-slate-700 transition"
                          title="تعديل الرمز السري"
                        >
                          <Key className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                    
                    <td className="py-3.5 px-3">
                      <button
                        type="button"
                        onClick={() => handleToggleStaffManualPermission(staff)}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-medium border transition flex items-center space-x-1.5 rtl:space-x-reverse ${
                          staff.can_manual_input_phone
                            ? 'bg-amber-500/10 text-amber-300 border-amber-500/40 hover:bg-amber-500/20'
                            : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                        }`}
                        title="اضغط لتبديل صلاحية المسح لهذا الموظف"
                      >
                        {staff.can_manual_input_phone ? (
                          <>
                            <Unlock className="w-3.5 h-3.5 text-amber-400" />
                            <span className="font-bold">⚠️ إدخال يدوي مسموح</span>
                          </>
                        ) : (
                          <>
                            <Camera className="w-3.5 h-3.5 text-emerald-400" />
                            <span>🔒 مسح إجباري بالكاميرا</span>
                          </>
                        )}
                      </button>
                    </td>

                    <td className="py-3.5 px-3">
                      <button
                        onClick={() => handleToggleStaffStatus(staff)}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-medium border transition ${
                          staff.is_active
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                            : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                        }`}
                      >
                        {staff.is_active ? '● نشط' : '○ معطل'}
                      </button>
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      <button
                        onClick={() => handleDeleteStaff(staff.id, staff.name)}
                        className="p-1.5 rounded-xl bg-slate-800 hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 transition border border-slate-700"
                        title="حذف الموظف"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================== */}
      {/* 🍔 TAB 2: الكتالوج والخدمات */}
      {/* ========================================== */}
      {!isStoreSuspended && activeTab === 'catalog' && (
        <div className="space-y-6 animate-fade-in">
          {catalogSection === 'hub' ? (
            /* 🔲 Executive Subtabs Grid Navigation */
            <SubTabsHubGrid<'products' | 'services' | 'modifiers' | 'fulfillment'>
              activeTab={catalogTabs[0]?.id || 'products'}
              onSelectTab={(sec) => {
                setCatalogSection(sec);
                window.scrollTo({ top: 150, behavior: 'smooth' });
              }}
              columns={catalogColumns}
              tabs={catalogTabs}
            />
          ) : (
            /* ⬅️ Focused Header when a sub-section is open */
            <SubSectionFocusedHeader
              title={
                catalogSection === 'products'
                  ? 'المنيو وقائمة المنتجات'
                  : catalogSection === 'services'
                  ? 'الخدمات وباقات الحجوزات'
                  : catalogSection === 'modifiers'
                  ? 'الأقسام ومجموعات الإضافات'
                  : 'خيارات الطلب والتجهيز والتوصيل'
              }
              badge={
                catalogSection === 'products'
                  ? `${productItemsCount} منتج`
                  : catalogSection === 'services'
                  ? `${serviceItemsCount} خدمة`
                  : catalogSection === 'modifiers'
                  ? `${globalCategories.length} قسم`
                  : 'تجهيز وتوصيل'
              }
              icon={
                catalogSection === 'products'
                  ? ShoppingBag
                  : catalogSection === 'services'
                  ? Calendar
                  : catalogSection === 'modifiers'
                  ? Tag
                  : Car
              }
              iconBg={
                catalogSection === 'products'
                  ? 'bg-amber-500/15'
                  : catalogSection === 'services'
                  ? 'bg-purple-500/15'
                  : catalogSection === 'modifiers'
                  ? 'bg-blue-500/15'
                  : 'bg-emerald-500/15'
              }
              iconBorder={
                catalogSection === 'products'
                  ? 'border-amber-500/30'
                  : catalogSection === 'services'
                  ? 'border-purple-500/30'
                  : catalogSection === 'modifiers'
                  ? 'border-blue-500/30'
                  : 'border-emerald-500/30'
              }
              iconColor={
                catalogSection === 'products'
                  ? 'text-amber-400'
                  : catalogSection === 'services'
                  ? 'text-purple-400'
                  : catalogSection === 'modifiers'
                  ? 'text-blue-400'
                  : 'text-emerald-400'
              }
              backLabel="العودة لأقسام الكتالوج والخدمات"
              onBack={() => setCatalogSection('hub')}
              activeId={catalogSection}
              onSelectQuickJump={(id) => setCatalogSection(id as any)}
              quickJumpOptions={catalogTabs.map((t) => ({ id: t.id, label: t.label }))}
              isDarkTheme={isDarkTheme}
            />
          )}

          {/* Sub-Section 1: Products */}
          {catalogSection === 'products' && (
            <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/80 border border-slate-800 space-y-6 animate-fade-in shadow-xl">
              {/* Header & Quick Action */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
                <div className="flex items-center space-x-3 rtl:space-x-reverse">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shadow-sm">
                    <ShoppingBag className="w-6 h-6 text-amber-400" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-white flex items-center space-x-2 rtl:space-x-reverse">
                      <span>{businessTemplate.copy.catalogTitle}</span>
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-800 text-amber-400 border border-slate-700 font-bold font-mono">
                        {catalogItems.filter((i) => i.item_type !== 'service').length} صنف
                      </span>
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {businessTemplate.copy.catalogSubtitle}
                    </p>
                  </div>
                </div>

            <div className="flex items-center gap-2.5 flex-wrap self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setIsAiMenuBuilderOpen(true)}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-black text-xs sm:text-sm flex items-center justify-center space-x-2 rtl:space-x-reverse shadow-lg shadow-amber-500/20 transition group"
              >
                <Sparkles className="w-4 h-4 text-slate-950 animate-pulse" />
                <span>✨ سحب المنيو الذكي (صورة)</span>
              </button>

              <button
                type="button"
                onClick={handleOpenAddProduct}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center space-x-2 rtl:space-x-reverse border border-slate-700 transition"
              >
                <Plus className="w-4 h-4" />
                <span>+ إضافة يدوية</span>
              </button>
            </div>
          </div>

          {/* 🚗 Fulfillment Settings Status Box */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-amber-400" />
                <span>خيارات الاستلام والتوصيل المتاحة لعملائك بالمنيو:</span>
              </span>
              <span className="text-[11px] text-slate-400">
                (يمكنك تعديلها وتفعيلها من تبويب إعدادات المتجر)
              </span>
            </div>

            <div className={`grid grid-cols-1 ${businessTemplate.fulfillmentChannels.dine_in.supported ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-2.5 text-xs`}>
              {businessTemplate.fulfillmentChannels.dine_in.supported && (
                <div className={`p-3 rounded-xl border flex items-center space-x-2 rtl:space-x-reverse ${
                  allowDineIn ? 'bg-amber-500/10 border-amber-500/30 text-amber-300' : 'bg-slate-900 border-slate-800 text-slate-500'
                }`}>
                  <span>{businessTemplate.fulfillmentChannels.dine_in.icon}</span>
                  <span className="font-bold">
                    {allowDineIn ? businessTemplate.fulfillmentChannels.dine_in.activeLabel : businessTemplate.fulfillmentChannels.dine_in.inactiveLabel}
                  </span>
                </div>
              )}

              <div className={`p-3 rounded-xl border flex items-center space-x-2 rtl:space-x-reverse ${
                allowTakeaway ? 'bg-amber-500/10 border-amber-500/30 text-amber-300' : 'bg-slate-900 border-slate-800 text-slate-500'
              }`}>
                <span>{businessTemplate.fulfillmentChannels.takeaway.icon}</span>
                <span className="font-bold">
                  {allowTakeaway ? businessTemplate.fulfillmentChannels.takeaway.activeLabel : businessTemplate.fulfillmentChannels.takeaway.inactiveLabel}
                </span>
              </div>

              <div className={`p-3 rounded-xl border flex items-center space-x-2 rtl:space-x-reverse ${
                allowDelivery ? 'bg-amber-500/10 border-amber-500/30 text-amber-300' : 'bg-slate-900 border-slate-800 text-slate-500'
              }`}>
                <span>{businessTemplate.fulfillmentChannels.delivery.icon}</span>
                <span className="font-bold">
                  {allowDelivery ? `${businessTemplate.fulfillmentChannels.delivery.activeLabel} (${deliveryFee} ر.س)` : businessTemplate.fulfillmentChannels.delivery.inactiveLabel}
                </span>
              </div>
            </div>
          </div>

          {catalogActionError && (
              <div className="p-3 rounded-xl bg-slate-950 border border-rose-500/30 text-rose-300 text-xs font-semibold animate-fade-in flex items-center space-x-2 rtl:space-x-reverse">
                <AlertCircle className="w-4 h-4 text-rose-400" />
                <span>{catalogActionError}</span>
              </div>
            )}
            {catalogActionSuccess && (
            <div className="p-3 rounded-xl bg-slate-950 border border-emerald-500/30 text-emerald-300 text-xs font-semibold animate-fade-in flex items-center space-x-2 rtl:space-x-reverse">
              <CheckCircle className="w-4 h-4 text-emerald-400" />
              <span>{catalogActionSuccess}</span>
            </div>
          )}

          {/* Search & Category Filter */}
          <div className="flex flex-col sm:flex-row gap-3 items-center justify-between">
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-500 absolute top-3 right-3" />
              <input
                type="text"
                value={catalogSearchQuery}
                onChange={(e) => setCatalogSearchQuery(e.target.value)}
                placeholder={businessTemplate.copy.catalogSearchPlaceholder}
                className="w-full bg-slate-950 border border-slate-800 focus:border-amber-400 rounded-xl pr-9 pl-3 py-2 text-xs text-white placeholder-slate-600 outline-none"
              />
            </div>

            {/* Channel Visibility Filter (POS / Web) */}
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 shrink-0">
              {[
                { id: 'all', label: 'الكل' },
                { id: 'pos_only', label: '🖥️ الكاشير' },
                { id: 'web_only', label: '🌐 الويب' },
              ].map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setCatalogChannelFilter(ch.id as any)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                    catalogChannelFilter === ch.id
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {ch.label}
                </button>
              ))}
            </div>

            {/* Category Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto pb-1 sm:pb-0">
              {['ALL', ...Array.from(new Set(catalogItems.filter((i) => i.item_type !== 'service').map((it) => it.category).filter(Boolean)))].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCatalogCategoryFilter(cat)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition border ${
                    catalogCategoryFilter === cat
                      ? 'bg-amber-500 text-black border-amber-400 font-bold'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  {cat === 'ALL' ? '🌟 جميع الأقسام' : cat}
                </button>
              ))}
            </div>
          </div>

          {/* Products Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {catalogItems
              .filter((it) => it.item_type !== 'service')
              .filter((it) => {
                const matchQuery =
                  !catalogSearchQuery.trim() ||
                  it.name.toLowerCase().includes(catalogSearchQuery.toLowerCase()) ||
                  (it.description || '').toLowerCase().includes(catalogSearchQuery.toLowerCase());
                const matchCategory =
                  catalogCategoryFilter === 'ALL' || it.category === catalogCategoryFilter;
                const matchChannel =
                  catalogChannelFilter === 'all' ||
                  (catalogChannelFilter === 'pos_only' && it.show_in_pos !== false) ||
                  (catalogChannelFilter === 'web_only' && it.show_in_web !== false);
                return matchQuery && matchCategory && matchChannel;
              })
              .map((item) => (
                <div
                  key={item.id}
                  className={`rounded-2xl bg-slate-950 border p-4 flex flex-col justify-between space-y-3 transition group shadow-sm ${
                    item.is_available !== false
                      ? 'border-slate-800 hover:border-slate-700'
                      : 'border-slate-850 opacity-60'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex gap-3">
                      {item.image_url ? (
                        <img
                          src={item.image_url}
                          alt={item.name}
                          className="w-16 h-16 rounded-xl object-cover border border-slate-800 bg-slate-900 shrink-0"
                        />
                      ) : (
                        <div className="w-16 h-16 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center text-2xl shrink-0">
                          🍔
                        </div>
                      )}

                      <div className="space-y-1 overflow-hidden min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-sm font-bold text-white truncate block">
                            {item.name}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] px-2 py-0.5 rounded-lg bg-slate-800 text-slate-300 font-bold border border-slate-700">
                            {item.category}
                          </span>
                          {item.show_in_pos !== false && item.show_in_web !== false ? (
                            <span className="text-[10px] px-2 py-0.5 rounded-lg bg-indigo-500/15 text-indigo-300 font-bold border border-indigo-500/30">
                              🖥️📱 الكاشير والويب
                            </span>
                          ) : item.show_in_pos !== false ? (
                            <span className="text-[10px] px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-300 font-bold border border-amber-500/30">
                              🖥️ الكاشير فقط
                            </span>
                          ) : item.show_in_web !== false ? (
                            <span className="text-[10px] px-2 py-0.5 rounded-lg bg-sky-500/15 text-sky-300 font-bold border border-sky-500/30">
                              📱 الويب فقط
                            </span>
                          ) : (
                            <span className="text-[10px] px-2 py-0.5 rounded-lg bg-rose-500/15 text-rose-300 font-bold border border-rose-500/30">
                              🚫 مخفي من القنوات
                            </span>
                          )}
                        </div>

                        {item.description && (
                          <p className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed">
                            {item.description}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Modifiers Pill Info */}
                    {item.modifier_groups && item.modifier_groups.length > 0 && (
                      <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800/80 text-[10px] text-slate-400 space-y-1">
                        <span className="font-bold text-slate-300 block">الإضافات المرفقة:</span>
                        <div className="flex flex-wrap gap-1">
                          {item.modifier_groups.map((g) => (
                            <span key={g.id} className="bg-slate-950 text-amber-300/90 px-1.5 py-0.5 rounded border border-slate-800">
                              {g.title} ({g.options.length})
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
                    <div>
                      <span className="text-base font-black text-amber-400 font-mono">
                        {item.price}
                      </span>
                      <span className="text-[10px] text-slate-400 font-bold mr-1">ر.س</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleCatalogItemAvailability(item)}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition ${
                          item.is_available !== false
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                            : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                        }`}
                        title="اضغط لتبديل حالة التوفر"
                      >
                        {item.is_available !== false ? '● متاح' : '○ نفد'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleOpenEditProduct(item)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition"
                        title="تعديل المنتج"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteCatalogItem(item.id, item.name)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 border border-slate-700 hover:border-rose-500/30 transition"
                        title="حذف المنتج"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
          </div>

          {catalogItems.filter((i) => i.item_type !== 'service').length === 0 && (
            <div className="text-center py-12 text-slate-500 space-y-3 bg-slate-950/60 rounded-3xl border border-slate-800">
              <ShoppingBag className="w-10 h-10 text-slate-600 mx-auto" />
              <p className="text-xs">لم تقم بإضافة أي منتجات في المنيو بعد.</p>
              <button
                type="button"
                onClick={handleOpenAddProduct}
                className="px-4 py-2 rounded-xl bg-amber-500 text-black font-bold text-xs"
              >
                + إضافة أول منتج الآن
              </button>
            </div>
          )}
        </div>
      )}

          {/* Sub-Section 2: Services */}
          {catalogSection === 'services' && (
            <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/80 border border-slate-800 space-y-6 animate-fade-in shadow-xl">
              {/* Main Services Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
                <div className="flex items-center space-x-3 rtl:space-x-reverse">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shadow-sm">
                    <Calendar className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-white flex items-center space-x-2 rtl:space-x-reverse">
                      <span>الخدمات والمواعيد والمختصين</span>
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-800 text-amber-400 border border-slate-700 font-bold font-mono">
                        {bookings.length} موعد مسجل
                      </span>
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      إدارة باقات الخدمات، المختصين، وسجل حجوزات المواعيد
                    </p>
                  </div>
                </div>

            {/* Sub-tab Navigation */}
            <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-2xl border border-slate-800 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setServicesSubTab('services')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                  servicesSubTab === 'services'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>قائمة الخدمات ({catalogItems.filter((i) => i.item_type === 'service').length})</span>
              </button>

              <button
                type="button"
                onClick={() => setServicesSubTab('specialists')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                  servicesSubTab === 'specialists'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>طاقم المختصين ({specialists.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setServicesSubTab('bookings')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                  servicesSubTab === 'bookings'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <BookmarkCheck className="w-3.5 h-3.5" />
                <span>سجل المواعيد ({bookings.length})</span>
              </button>
            </div>
          </div>

          {specialistActionSuccess && (
            <div className="p-3 rounded-xl bg-slate-950 border border-emerald-500/30 text-emerald-300 text-xs font-semibold animate-fade-in flex items-center space-x-2 rtl:space-x-reverse">
              <CheckCircle className="w-4 h-4 text-emerald-400" />
              <span>{specialistActionSuccess}</span>
            </div>
          )}

          {specialistActionError && (
            <div className="p-3 rounded-xl bg-slate-950 border border-rose-500/30 text-rose-300 text-xs font-semibold animate-fade-in flex items-center space-x-2 rtl:space-x-reverse">
              <AlertCircle className="w-4 h-4 text-rose-400" />
              <span>{specialistActionError}</span>
            </div>
          )}

          {bookingActionSuccess && (
            <div className="p-3 rounded-xl bg-slate-950 border border-emerald-500/30 text-emerald-300 text-xs font-semibold animate-fade-in flex items-center space-x-2 rtl:space-x-reverse">
              <CheckCircle className="w-4 h-4 text-emerald-400" />
              <span>{bookingActionSuccess}</span>
            </div>
          )}

          {/* SUBTAB 1: Services List */}
          {servicesSubTab === 'services' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-300">خدمات المتجر المتاحة للحجز والمواعيد:</span>
                <button
                  type="button"
                  onClick={handleOpenAddService}
                  className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center gap-1.5 shadow transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ إضافة خدمة جديدة</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {catalogItems
                  .filter((it) => it.item_type === 'service')
                  .map((item) => (
                    <div
                      key={item.id}
                      className="rounded-2xl bg-slate-950 border border-slate-800 hover:border-slate-700 p-4 flex flex-col justify-between space-y-3 transition shadow-sm"
                    >
                      <div className="space-y-3">
                        <div className="flex gap-3">
                          {item.image_url ? (
                            <img
                              src={item.image_url}
                              alt={item.name}
                              className="w-16 h-16 rounded-xl object-cover border border-slate-800 bg-slate-900 shrink-0"
                            />
                          ) : (
                            <div className="w-16 h-16 rounded-xl bg-blue-950/40 border border-blue-800/40 flex items-center justify-center text-2xl shrink-0">
                              💇‍♂️
                            </div>
                          )}

                          <div className="space-y-1 min-w-0 flex-1">
                            <span className="text-sm font-bold text-white block truncate">{item.name}</span>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 font-bold">
                                {item.category}
                              </span>
                              <span className="text-[10px] px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-300 border border-blue-500/30 font-bold flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                <span>{item.duration_minutes || 30} دقيقة</span>
                              </span>
                              {item.show_in_pos !== false && item.show_in_web !== false ? (
                                <span className="text-[10px] px-2 py-0.5 rounded-md bg-indigo-500/15 text-indigo-300 font-bold border border-indigo-500/30">
                                  🖥️📱 الكاشير والويب
                                </span>
                              ) : item.show_in_pos !== false ? (
                                <span className="text-[10px] px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 font-bold border border-amber-500/30">
                                  🖥️ الكاشير فقط
                                </span>
                              ) : item.show_in_web !== false ? (
                                <span className="text-[10px] px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-300 font-bold border border-sky-500/30">
                                  📱 الويب فقط
                                </span>
                              ) : (
                                <span className="text-[10px] px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-300 font-bold border border-rose-500/30">
                                  🚫 مخفي من القنوات
                                </span>
                              )}
                            </div>
                            {item.description && (
                              <p className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed">
                                {item.description}
                              </p>
                            )}
                          </div>
                        </div>

                        {item.modifier_groups && item.modifier_groups.length > 0 && (
                          <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-[10px] text-slate-400 space-y-1">
                            <span className="font-bold text-slate-300 block">خيارات وترقيات الخدمة:</span>
                            <div className="flex flex-wrap gap-1">
                              {item.modifier_groups.map((g) => (
                                <span key={g.id} className="bg-slate-950 text-blue-300 px-1.5 py-0.5 rounded border border-slate-800">
                                  {g.title} ({g.options.length})
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
                        <div>
                          <span className="text-base font-black text-amber-400 font-mono">{item.price}</span>
                          <span className="text-[10px] text-slate-400 font-bold mr-1">ر.س</span>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleCatalogItemAvailability(item)}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition ${
                              item.is_available !== false
                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                            }`}
                          >
                            {item.is_available !== false ? '● متاح' : '○ معطل'}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenEditService(item)}
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteCatalogItem(item.id, item.name)}
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 border border-slate-700 hover:border-rose-500/30 transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
              </div>

              {catalogItems.filter((i) => i.item_type === 'service').length === 0 && (
                <div className="text-center py-10 text-slate-500 space-y-2 bg-slate-950/60 rounded-3xl border border-slate-800">
                  <Scissors className="w-8 h-8 text-slate-600 mx-auto" />
                  <p className="text-xs">لم تقم بإضافة أي خدمات للحجز بعد.</p>
                  <button
                    type="button"
                    onClick={handleOpenAddService}
                    className="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold text-xs"
                  >
                    + إضافة أول خدمة الآن
                  </button>
                </div>
              )}
            </div>
          )}

          {/* SUBTAB 2: Specialists Roster */}
          {servicesSubTab === 'specialists' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="text-xs font-bold text-slate-300">طاقم مقدمي الخدمات والمختصين المتاحين للحجز:</span>
                  {branches.length > 0 && (
                    <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5">
                      <Building2 className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      <select
                        value={specialistBranchFilter}
                        onChange={(e) => setSpecialistBranchFilter(e.target.value)}
                        className="bg-transparent text-slate-300 text-xs font-bold outline-none cursor-pointer"
                      >
                        <option value="ALL" className="bg-slate-900 text-slate-200">
                          📍 جميع الفروع ({specialists.length})
                        </option>
                        {branches.map((b) => {
                          const count = specialists.filter((s) => s.branch_id === b.id || (s.branch_name && s.branch_name === b.name) || s.branch_id === b.name).length;
                          return (
                            <option key={b.id} value={b.id} className="bg-slate-900 text-slate-200">
                              {b.name} ({count})
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleOpenAddSpecialist}
                  className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ إضافة مختص جديد</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {specialists
                  .filter((spec) => {
                    if (specialistBranchFilter === 'ALL') return true;
                    const targetBranch = branches.find((b) => b.id === specialistBranchFilter || b.name === specialistBranchFilter);
                    return (
                      spec.branch_id === specialistBranchFilter ||
                      (targetBranch && (spec.branch_name === targetBranch.name || spec.branch_id === targetBranch.name))
                    );
                  })
                  .map((spec) => (
                  <div
                    key={spec.id}
                    className="rounded-2xl bg-slate-950 border border-slate-800 hover:border-slate-700 p-4 space-y-3 transition shadow-sm"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-3 rtl:space-x-reverse">
                        {spec.avatar_url ? (
                          <img
                            src={spec.avatar_url}
                            alt={spec.name}
                            className="w-12 h-12 rounded-2xl object-cover border border-slate-700 bg-slate-900"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-2xl bg-blue-950/60 border border-blue-800/60 flex items-center justify-center text-xl text-blue-300 font-bold">
                            {spec.name.slice(0, 1)}
                          </div>
                        )}
                        <div>
                          <h4 className="text-sm font-bold text-white">{spec.name}</h4>
                          <span className="text-[11px] text-blue-400 font-medium block">{spec.specialty || 'مقدم خدمة'}</span>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {(!spec.service_categories || spec.service_categories.includes('ALL')) ? (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/30 text-[9px] font-bold">
                                ⭐ شامل كل الأقسام
                              </span>
                            ) : (
                              spec.service_categories.map((c) => (
                                <span key={c} className="px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-300 border border-blue-500/30 text-[9px] font-bold">
                                  {c}
                                </span>
                              ))
                            )}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleToggleSpecialistActive(spec)}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition ${
                          spec.is_active
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                            : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                        }`}
                      >
                        {spec.is_active ? '● متاح للحجز' : '○ إجازة / معطل'}
                      </button>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800/80 text-[11px] space-y-1.5 text-slate-400">
                      <div className="flex items-center justify-between">
                        <span>الفرع المخصص:</span>
                        <span className="text-amber-400 font-bold">
                          {spec.branch_name || (spec.branch_id ? (branches.find((b) => b.id === spec.branch_id || b.name === spec.branch_id)?.name || spec.branch_id) : '📍 جميع الفروع (متاح بكل الفروع)')}
                        </span>
                      </div>
                      {spec.phone && (
                        <div className="flex items-center justify-between font-mono">
                          <span>رقم الجوال:</span>
                          <span className="text-slate-200">{spec.phone}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between">
                        <span>ساعات العمل:</span>
                        <span className="text-slate-200 font-mono font-bold">
                          {spec.working_hours?.start || '10:00'} - {spec.working_hours?.end || '22:00'}
                        </span>
                      </div>
                      <div className="pt-1 flex flex-wrap gap-1">
                        {(spec.working_days || ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Sat']).map((d) => (
                          <span key={d} className="px-1.5 py-0.5 rounded bg-slate-950 text-[10px] font-mono text-slate-400 border border-slate-800">
                            {d}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-800 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => handleOpenEditSpecialist(spec)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition text-xs font-bold flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>تعديل</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteSpecialist(spec.id, spec.name)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 border border-slate-700 hover:border-rose-500/30 transition text-xs font-bold flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>حذف</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {specialists.length === 0 && (
                <div className="text-center py-10 text-slate-500 space-y-2 bg-slate-950/60 rounded-3xl border border-slate-800">
                  <UserCheck className="w-8 h-8 text-slate-600 mx-auto" />
                  <p className="text-xs">لم تقم بإضافة أي مختصين أو مقدمي خدمات بعد.</p>
                  <button
                    type="button"
                    onClick={handleOpenAddSpecialist}
                    className="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold text-xs"
                  >
                    + إضافة أول مختص الآن
                  </button>
                </div>
              )}
            </div>
          )}

          {/* SUBTAB 3: Bookings Ledger */}
          {servicesSubTab === 'bookings' && (
            <div className="space-y-4">
              {/* Quick Status Notification Action Banner */}
              {statusNotifyBooking && (
                <div className="p-3.5 rounded-2xl bg-blue-950/80 border border-blue-500/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs animate-fade-in shadow-lg">
                  <div className="flex items-center gap-2 text-white">
                    <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>
                      تم تغيير حالة موعد <strong>{statusNotifyBooking.booking.customer_name}</strong> إلى ({
                        statusNotifyBooking.newStatus === 'cancelled'
                          ? 'ملغي ❌'
                          : statusNotifyBooking.newStatus === 'completed'
                          ? 'مكتمل ✅'
                          : statusNotifyBooking.newStatus === 'no_show'
                          ? 'لم يحضر 🏖️'
                          : 'مؤكد ⏳'
                      }). هل تود إشعار العميل عبر الواتساب؟
                    </span>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const url = LoyaltyService.generateMerchantBookingStatusWhatsAppUrl(
                          statusNotifyBooking.booking,
                          store.name,
                          statusNotifyBooking.newStatus
                        );
                        window.open(url, '_blank');
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 shadow transition"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>إرسال إشعار ({
                        statusNotifyBooking.newStatus === 'cancelled'
                          ? 'الإلغاء'
                          : statusNotifyBooking.newStatus === 'completed'
                          ? 'الشكر والنقاط'
                          : statusNotifyBooking.newStatus === 'no_show'
                          ? 'فوات الموعد'
                          : 'تأكيد الحجز'
                      }) عبر واتساب 💬</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setStatusNotifyBooking(null)}
                      className="p-1.5 rounded-xl bg-slate-800 text-slate-400 hover:text-white transition"
                      title="إغلاق التنبيه"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Filter & Search Bar */}
              <div className="flex flex-col sm:flex-row gap-3 items-center justify-between">
                <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full sm:w-auto flex-1">
                  <div className="relative w-full sm:w-80">
                    <Search className="w-4 h-4 text-slate-500 absolute top-3 right-3" />
                    <input
                      type="text"
                      value={bookingSearchQuery}
                      onChange={(e) => setBookingSearchQuery(e.target.value)}
                      placeholder="ابحث بالاسم، رقم الجوال، أو كود الحجز..."
                      className="w-full bg-slate-950 border border-slate-800 focus:border-blue-400 rounded-xl pr-9 pl-3 py-2 text-xs text-white placeholder-slate-600 outline-none"
                    />
                  </div>

                  {/* Branch Filter Dropdown */}
                  {branches.length > 0 && (
                    <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 w-full sm:w-auto">
                      <Building2 className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      <select
                        value={bookingBranchFilter}
                        onChange={(e) => setBookingBranchFilter(e.target.value)}
                        className="bg-transparent text-slate-300 text-xs font-bold outline-none cursor-pointer w-full sm:w-auto"
                      >
                        <option value="ALL" className="bg-slate-900 text-slate-200">
                          📍 جميع الفروع ({branches.length})
                        </option>
                        {branches.map((b) => (
                          <option key={b.id} value={b.id} className="bg-slate-900 text-slate-200">
                            {b.name} {b.city ? `(${b.city})` : ''} {b.is_main ? '⭐' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto pb-1 sm:pb-0">
                  {[
                    { id: 'ALL', label: 'الكل' },
                    { id: 'confirmed', label: '⏳ مؤكد' },
                    { id: 'completed', label: '✅ مكتمل' },
                    { id: 'cancelled', label: '❌ ملغي' },
                    { id: 'no_show', label: '🏖️ لم يحضر' },
                  ].map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setBookingStatusFilter(st.id as any)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition border ${
                        bookingStatusFilter === st.id
                          ? 'bg-blue-600 text-white border-blue-500 font-bold shadow-sm'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Bookings Table */}
              <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-950/60">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 font-bold bg-slate-950/90">
                      <th className="py-3.5 px-3">رقم الحجز والتاريخ</th>
                      <th className="py-3.5 px-3">بيانات العميل</th>
                      <th className="py-3.5 px-3">الفرع</th>
                      <th className="py-3.5 px-3">الخدمة المطلوبة</th>
                      <th className="py-3.5 px-3">المختص</th>
                      <th className="py-3.5 px-3">الوقت والسعر</th>
                      <th className="py-3.5 px-3">الحالة وإشعار واتساب</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {bookings
                      .filter((b) => {
                        const matchStatus = bookingStatusFilter === 'ALL' || b.status === bookingStatusFilter;
                        const matchBranch =
                          bookingBranchFilter === 'ALL' || resolveBookingBranch(b).id === bookingBranchFilter;
                        const matchQuery =
                          !bookingSearchQuery.trim() ||
                          b.customer_name.toLowerCase().includes(bookingSearchQuery.toLowerCase()) ||
                          b.customer_phone.includes(bookingSearchQuery.trim()) ||
                          b.booking_number.toLowerCase().includes(bookingSearchQuery.toLowerCase()) ||
                          b.service_name.toLowerCase().includes(bookingSearchQuery.toLowerCase());
                        return matchStatus && matchBranch && matchQuery;
                      })
                      .map((bk) => (
                        <tr key={bk.id} className="hover:bg-slate-900/40 transition">
                          <td className="py-3.5 px-3">
                            <div className="font-mono font-bold text-amber-400">#{bk.booking_number}</div>
                            <div className="text-[11px] text-slate-400 font-bold">{bk.booking_date}</div>
                          </td>

                          <td className="py-3.5 px-3">
                            <div className="font-bold text-white">{bk.customer_name}</div>
                            <div className="text-[11px] text-slate-400 font-mono">{bk.customer_phone}</div>
                          </td>

                          {/* الفرع */}
                          <td className="py-3.5 px-3">
                            {(() => {
                              const br = resolveBookingBranch(bk);
                              return (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold bg-slate-900 text-slate-300 border border-slate-800 whitespace-nowrap">
                                  <Building2 className="w-3 h-3 text-blue-400 shrink-0" />
                                  <span>{br.name}</span>
                                </span>
                              );
                            })()}
                          </td>

                          <td className="py-3.5 px-3">
                            <div className="font-bold text-slate-200">{bk.service_name}</div>
                            <div className="text-[10px] text-blue-400">{bk.duration_minutes} دقيقة</div>
                            {bk.selected_modifiers && bk.selected_modifiers.length > 0 && (
                              <div className="text-[10px] text-slate-400 mt-0.5">
                                + {bk.selected_modifiers.map((m) => m.name).join('، ')}
                              </div>
                            )}
                          </td>

                          <td className="py-3.5 px-3">
                            <span className="px-2 py-0.5 rounded bg-slate-900 text-slate-300 font-medium border border-slate-800">
                              {bk.specialist_name || 'أي مختص متاح'}
                            </span>
                          </td>

                          <td className="py-3.5 px-3">
                            <div className="font-bold font-mono text-white">{bk.booking_time}</div>
                            <div className="text-[11px] font-mono text-amber-400 font-bold">
                              {bk.service_price || bk.total_price || 0} ر.س
                            </div>
                          </td>

                          <td className="py-3.5 px-3">
                            <div className="flex items-center gap-2">
                              <select
                                value={bk.status}
                                onChange={(e) => handleUpdateBookingStatus(bk.id, e.target.value as any)}
                                className={`text-[11px] font-bold px-2.5 py-1.5 rounded-xl border outline-none cursor-pointer transition ${
                                  bk.status === 'confirmed'
                                    ? 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                                    : bk.status === 'completed'
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                    : bk.status === 'cancelled'
                                    ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                    : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                }`}
                              >
                                <option value="confirmed">⏳ مؤكد</option>
                                <option value="completed">✅ مكتمل</option>
                                <option value="cancelled">❌ ملغي</option>
                                <option value="no_show">🏖️ لم يحضر</option>
                              </select>

                              <button
                                type="button"
                                onClick={() => {
                                  const url = LoyaltyService.generateMerchantBookingStatusWhatsAppUrl(
                                    bk,
                                    store.name,
                                    bk.status
                                  );
                                  window.open(url, '_blank');
                                }}
                                className={`p-2 rounded-xl text-white transition shadow-sm flex items-center justify-center ${
                                  bk.status === 'cancelled'
                                    ? 'bg-rose-600 hover:bg-rose-500 shadow-rose-600/20'
                                    : bk.status === 'completed'
                                    ? 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/20'
                                    : bk.status === 'no_show'
                                    ? 'bg-amber-600 hover:bg-amber-500 shadow-amber-600/20'
                                    : 'bg-blue-600 hover:bg-blue-500 shadow-blue-600/20'
                                }`}
                                title={
                                  bk.status === 'cancelled'
                                    ? 'إرسال إشعار الإلغاء للعميل عبر واتساب ❌'
                                    : bk.status === 'completed'
                                    ? 'إرسال شكر وإشعار النقاط للعميل عبر واتساب 🌟'
                                    : bk.status === 'no_show'
                                    ? 'إرسال إشعار فوات الموعد للعميل عبر واتساب ⏳'
                                    : 'إرسال تأكيد الموعد للعميل عبر واتساب 📅'
                                }
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>

              {bookings.length === 0 && (
                <div className="text-center py-10 text-slate-500 space-y-2 bg-slate-950/60 rounded-3xl border border-slate-800">
                  <BookmarkCheck className="w-8 h-8 text-slate-600 mx-auto" />
                  <p className="text-xs">لا توجد أي حجوزات مواعيد مسجلة حتى الآن.</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

          {/* Sub-Section 3: Modifiers & Categories */}
          {catalogSection === 'modifiers' && (
            <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/80 border border-slate-800 space-y-6 animate-fade-in shadow-xl">
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
                <div className="flex items-center space-x-3 rtl:space-x-reverse">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shadow-sm">
                    <Tag className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-white flex items-center space-x-2 rtl:space-x-reverse">
                      <span>الأقسام ومجموعات الإضافات</span>
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      تجهيز الأقسام والإضافات لاستخدامها كوسوم سريعة داخل الأصناف والخدمات
                    </p>
                  </div>
                </div>

            {/* Subtabs Switcher */}
            <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-2xl border border-slate-800 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setModifiersSubTab('categories')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                  modifiersSubTab === 'categories'
                    ? 'bg-amber-500 text-black shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>مكتبة الأقسام ({globalCategories.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setModifiersSubTab('modifiers')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                  modifiersSubTab === 'modifiers'
                    ? 'bg-amber-500 text-black shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Tag className="w-3.5 h-3.5" />
                <span>مجموعات الإضافات ({globalModifierGroups.length})</span>
              </button>
            </div>
          </div>

          {categoryActionSuccess && (
            <div className="p-3 rounded-xl bg-slate-950 border border-emerald-500/30 text-emerald-300 text-xs font-semibold animate-fade-in flex items-center space-x-2 rtl:space-x-reverse">
              <CheckCircle className="w-4 h-4 text-emerald-400" />
              <span>{categoryActionSuccess}</span>
            </div>
          )}

          {modifierActionSuccess && (
            <div className="p-3 rounded-xl bg-slate-950 border border-emerald-500/30 text-emerald-300 text-xs font-semibold animate-fade-in flex items-center space-x-2 rtl:space-x-reverse">
              <CheckCircle className="w-4 h-4 text-emerald-400" />
              <span>{modifierActionSuccess}</span>
            </div>
          )}

          {/* SUBTAB 1: Categories */}
          {modifiersSubTab === 'categories' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-300">أقسام المتجر المعتمدة للمنتجات والخدمات:</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenAddCategory('product')}
                    className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs flex items-center gap-1.5 shadow transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ قسم منتجات 🍔</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenAddCategory('service')}
                    className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center gap-1.5 shadow transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ قسم خدمات 💇‍♂️</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {globalCategories.map((cat) => (
                  <div
                    key={cat.id}
                    className="p-4 rounded-2xl bg-slate-950 border border-slate-800 hover:border-slate-700 flex items-center justify-between transition"
                  >
                    <div className="flex items-center space-x-3 rtl:space-x-reverse">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-lg ${
                        cat.type === 'service' ? 'bg-blue-950 text-blue-300' : 'bg-amber-950 text-amber-300'
                      }`}>
                        {cat.type === 'service' ? '💇‍♂️' : '🍔'}
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-white">{cat.name}</h4>
                        <span className="text-[10px] text-slate-400">
                          {cat.type === 'service' ? 'قسم خدمات ومواعيد' : 'قسم منيو ومنتجات'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleOpenEditCategory(cat)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(cat.id, cat.name)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 border border-slate-700 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SUBTAB 2: Modifiers Library */}
          {modifiersSubTab === 'modifiers' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-slate-300 block">مكتبة خيارات الإضافات العامة:</span>
                  <span className="text-[11px] text-slate-500">
                    يمكنك إرفاق أي مجموعة بضغطة زر (وسم / Tag) داخل أي صنف في المنيو
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleOpenAddModifierGroup}
                  className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs flex items-center gap-1.5 shadow transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ إضافة مجموعة خيارات جديدة</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {globalModifierGroups.map((grp) => (
                  <div
                    key={grp.id}
                    className="p-4 rounded-2xl bg-slate-950 border border-slate-800 hover:border-slate-700 space-y-3 transition"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2 rtl:space-x-reverse">
                        <span className="px-2 py-0.5 rounded-lg bg-amber-500/10 text-amber-300 border border-amber-500/30 text-[11px] font-bold font-mono">
                          #{grp.tag || 'extra'}
                        </span>
                        <h4 className="text-sm font-bold text-white">{grp.name}</h4>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenEditModifierGroup(grp)}
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteModifierGroup(grp.id, grp.name)}
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 border border-slate-700 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 text-[11px] text-slate-400">
                      <span>{grp.required ? '⚠️ اختيار إجباري' : '💡 اختيار اختياري'}</span>
                      <span>•</span>
                      <span>{grp.allow_multiple ? 'متعدد الخيارات' : 'خيار واحد فقط'}</span>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5">
                      <span className="text-[10px] text-slate-400 font-bold block">الخيارات المسجلة داخل المجموعة:</span>
                      <div className="flex flex-wrap gap-1.5">
                        {grp.options.map((opt) => (
                          <span
                            key={opt.id}
                            className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-200 flex items-center gap-1"
                          >
                            <span>{opt.name}</span>
                            <span className="text-amber-400 font-mono font-bold">
                              {opt.price_delta > 0 ? `+${opt.price_delta} ر.س` : 'مجاناً'}
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {globalModifierGroups.length === 0 && (
                <div className="text-center py-10 text-slate-500 space-y-2 bg-slate-950/60 rounded-3xl border border-slate-800">
                  <Tag className="w-8 h-8 text-slate-600 mx-auto" />
                  <p className="text-xs">لم تقم بإضافة أي مجموعات إضافات مركزية بعد.</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

          {/* Sub-Section 4: Fulfillment & Ordering Options */}
          {catalogSection === 'fulfillment' && (
            <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/80 border border-slate-800 space-y-6 animate-fade-in shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
                <div className="flex items-center space-x-3 rtl:space-x-reverse">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shadow-sm">
                    <Car className="w-6 h-6 text-amber-400" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-white flex items-center gap-2">
                      <span>خيارات الطلب والتجهيز والتوصيل</span>
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 font-mono font-bold">
                        Fulfillment Settings
                      </span>
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      حدد قنوات الاستلام، التوصيل، وحجز المواعيد المتاحة لزبائن متجرك عبر التطبيق والكاشير
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-300 font-bold">عرض المنيو للعملاء:</span>
                  <button
                    type="button"
                    onClick={() => setCatalogEnabled(!catalogEnabled)}
                    className={`px-3 py-1 rounded-full text-xs font-bold border transition ${
                      catalogEnabled
                        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                        : 'bg-slate-900 border-slate-800 text-slate-500'
                    }`}
                  >
                    {catalogEnabled ? 'مفعل ✅' : 'معطل ✕'}
                  </button>
                </div>
              </div>

              {/* Status Alert for Auto-Save */}
              {paymentPolicyStatus && (
                <div className={`p-3 rounded-2xl text-xs font-bold flex items-center justify-between transition ${
                  paymentPolicyStatus.includes('⚠️') 
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40' 
                    : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                }`}>
                  <div className="flex items-center gap-2">
                    {isSavingPaymentPolicy ? (
                      <div className="w-3.5 h-3.5 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    )}
                    <span>{paymentPolicyStatus}</span>
                  </div>
                </div>
              )}

              {/* Channels Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {/* 1. Dine-in (only for supported business types) */}
                {businessTemplate.fulfillmentChannels.dine_in.supported && (
                  <button
                    type="button"
                    disabled={isSavingPaymentPolicy}
                    onClick={() => {
                      const next = !allowDineIn;
                      setAllowDineIn(next);
                      handleInstantSavePaymentPolicy({ allow_dine_in: next });
                    }}
                    className={`p-4 rounded-2xl border text-right transition flex flex-col justify-between ${
                      allowDineIn
                        ? 'bg-amber-500/10 border-amber-500/40 text-amber-300 shadow-sm'
                        : 'bg-slate-950 border-slate-800 text-slate-500'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-bold text-white">
                        {businessTemplate.fulfillmentChannels.dine_in.icon} {businessTemplate.fulfillmentChannels.dine_in.title}
                      </span>
                      <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full font-bold ${
                        allowDineIn ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-800 text-slate-400'
                      }`}>
                        {allowDineIn ? 'مفعل ✅' : 'معطل ✕'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      {businessTemplate.fulfillmentChannels.dine_in.description}
                    </p>
                  </button>
                )}

                {/* 2. Takeaway / In-Center */}
                <button
                  type="button"
                  disabled={isSavingPaymentPolicy}
                  onClick={() => {
                    const next = !allowTakeaway;
                    setAllowTakeaway(next);
                    handleInstantSavePaymentPolicy({ allow_takeaway: next });
                  }}
                  className={`p-4 rounded-2xl border text-right transition flex flex-col justify-between ${
                    allowTakeaway
                      ? 'bg-amber-500/10 border-amber-500/40 text-amber-300 shadow-sm'
                      : 'bg-slate-950 border-slate-800 text-slate-500'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-bold text-white">
                      {businessTemplate.fulfillmentChannels.takeaway.icon} {businessTemplate.fulfillmentChannels.takeaway.title}
                    </span>
                    <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full font-bold ${
                      allowTakeaway ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-800 text-slate-400'
                    }`}>
                      {allowTakeaway ? 'مفعل ✅' : 'معطل ✕'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {businessTemplate.fulfillmentChannels.takeaway.description}
                  </p>
                </button>

                {/* 3. Delivery / Mobile / Pickup */}
                <button
                  type="button"
                  disabled={isSavingPaymentPolicy}
                  onClick={() => {
                    const next = !allowDelivery;
                    setAllowDelivery(next);
                    handleInstantSavePaymentPolicy({ allow_delivery: next });
                  }}
                  className={`p-4 rounded-2xl border text-right transition flex flex-col justify-between ${
                    allowDelivery
                      ? 'bg-amber-500/10 border-amber-500/40 text-amber-300 shadow-sm'
                      : 'bg-slate-950 border-slate-800 text-slate-500'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-bold text-white">
                      {businessTemplate.fulfillmentChannels.delivery.icon} {businessTemplate.fulfillmentChannels.delivery.title}
                    </span>
                    <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full font-bold ${
                      allowDelivery ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-800 text-slate-400'
                    }`}>
                      {allowDelivery ? 'مفعل ✅' : 'معطل ✕'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {businessTemplate.fulfillmentChannels.delivery.description}
                  </p>
                </button>

                {/* 4. Service Booking */}
                <button
                  type="button"
                  disabled={isSavingPaymentPolicy}
                  onClick={() => {
                    const next = !allowServiceBooking;
                    setAllowServiceBooking(next);
                    handleInstantSavePaymentPolicy({ allow_service_booking: next });
                  }}
                  className={`p-4 rounded-2xl border text-right transition flex flex-col justify-between ${
                    allowServiceBooking
                      ? 'bg-amber-500/10 border-amber-500/40 text-amber-300 shadow-sm'
                      : 'bg-slate-950 border-slate-800 text-slate-500'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-bold text-white">📅 حجز مواعيد خدمات</span>
                    <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full font-bold ${
                      allowServiceBooking ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-800 text-slate-400'
                    }`}>
                      {allowServiceBooking ? 'مفعل ✅' : 'معطل ✕'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    تمكين العملاء من حجز موعد محدد لخدمة، جلسة، أو خبير مسبقاً
                  </p>
                </button>
              </div>

              {/* Booking Confirmation Mode Setting (if service booking is enabled) */}
              {allowServiceBooking && (
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs sm:text-sm font-bold text-white">⚙️ نمط اعتماد وتأكيد المواعيد المحجوزة</span>
                      <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/30 text-[10px] font-bold">
                        {bookingConfirmationMode === 'auto' ? '⚡ تأكيد فوري تلقائي' : '✋ تأكيد يدوي من التاجر / الكاشير'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                      {bookingConfirmationMode === 'auto'
                        ? 'يتم اعتماد الموعد وتأكيده للعميل فور حجزه دون الحاجة لموافقة يدوية مسبقة.'
                        : 'يبقى الموعد في حالة (قيد الانتظار) حتى يقوم الكاشير أو التاجر عبر التلجرام بالضغط على تأكيد الموعد.'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 bg-slate-900 p-1.5 rounded-2xl border border-slate-800 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setBookingConfirmationMode('manual');
                        handleInstantSavePaymentPolicy({ booking_confirmation_mode: 'manual' });
                      }}
                      className={`px-3 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                        bookingConfirmationMode === 'manual'
                          ? 'bg-amber-500 text-slate-950 shadow-md font-black'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <span>✋ تأكيد يدوي (Manual)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setBookingConfirmationMode('auto');
                        handleInstantSavePaymentPolicy({ booking_confirmation_mode: 'auto' });
                      }}
                      className={`px-3 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                        bookingConfirmationMode === 'auto'
                          ? 'bg-emerald-500 text-slate-950 shadow-md font-black'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <span>⚡ تأكيد فوري تلقائي (Auto)</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Delivery Fee Setting (if delivery is enabled) */}
              {allowDelivery && (
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 max-w-xl">
                  <div>
                    <label className="text-xs font-bold text-white block">رسوم التوصيل الثابتة للطلبات:</label>
                    <p className="text-[11px] text-slate-400 mt-0.5">تضاف تلقائياً إلى فاتورة السلة عند اختيار التوصيل للعنوان</p>
                  </div>
                  <div className="flex items-center space-x-2 rtl:space-x-reverse shrink-0">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={deliveryFee}
                      onChange={(e) => setDeliveryFee(e.target.value === '' ? '' : Number(e.target.value))}
                      onBlur={() => handleInstantSavePaymentPolicy({ delivery_fee: deliveryFee === '' ? 0 : Number(deliveryFee) })}
                      placeholder="15"
                      className="w-24 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-sm font-mono font-bold text-amber-400 text-center outline-none focus:border-amber-500"
                    />
                    <span className="text-xs text-slate-300 font-bold">ريال سعودي</span>
                  </div>
                </div>
              )}

              {/* WhatsApp Receipt Toggle */}
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center space-x-3 rtl:space-x-reverse">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-white">إرسال فواتير الكاشير عبر الواتساب تلقائياً</h4>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      إظهار زر إرسال الفاتورة الإلكترونية عبر الواتساب في شاشة الكاشير عند إتمام أي عملية بيع
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const nextVal = !enablePosWhatsappReceipt;
                    setEnablePosWhatsappReceipt(nextVal);
                    LoyaltyService.updateStoreSettings(store.id, { enable_pos_whatsapp_receipt: nextVal });
                  }}
                  className={`px-4 py-2 rounded-xl text-xs font-bold border transition shrink-0 ${
                    enablePosWhatsappReceipt
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40 shadow-sm'
                      : 'bg-slate-900 border-slate-800 text-slate-500'
                  }`}
                >
                  {enablePosWhatsappReceipt ? 'مفعل بالكاشير ✅' : 'معطل ✕'}
                </button>
              </div>

              <StoreVatModeSection store={store} onSaved={setStore} readOnly />

              {/* Save Confirmation Button */}
              <div className="flex items-center justify-between pt-2 border-t border-slate-800">
                <span className="text-[11px] text-slate-400 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>يتم تطبيق خيارات التجهيز فورياً على تطبيق العملاء وشاشة الكاشير</span>
                </span>
                <button
                  type="button"
                  onClick={() => handleInstantSavePaymentPolicy()}
                  disabled={isSavingPaymentPolicy}
                  className="px-5 py-2.5 rounded-xl text-xs font-black bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 shadow-md shadow-amber-500/10 transition active:scale-95 disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSavingPaymentPolicy ? 'جاري الحفظ...' : 'حفظ خيارات التجهيز 💾'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================== */}
      {/* 🏢 TAB: إدارة الفروع وأوقات العمل */}
      {/* ========================================== */}
      {!isStoreSuspended && activeTab === 'branches' && (
        <BranchesManagementTab
          store={store}
          staffList={staffList}
          onStaffUpdated={() => {
            LoyaltyService.getStoreStaff(store.id).then(setStaffList);
          }}
          onBranchesUpdated={setBranches}
        />
      )}

      {/* ========================================== */}
      {/* 📦 TAB: إدارة المخزون والمواد الخام وتكاليف الأطباق */}
      {/* ========================================== */}
      {!isStoreSuspended && activeTab === 'inventory' && (
        <InventoryManagementTab
          store={store}
          catalogItems={catalogItems}
        />
      )}

      {/* ========================================== */}
      {/* ⚙️ TAB 6: الإعدادات والفوترة */}
      {/* ========================================== */}
      {!isStoreSuspended && activeTab === 'settings' && (
        <div className="space-y-6 animate-fade-in">
          {/* 🧭 Settings Hub & Workspace Navigation */}
          {(() => {
            const settingsSectionsConfig = [
              {
                id: 'branding' as SettingsSection,
                label: 'هوية ومظهر المتجر والشعار',
                description: 'اسم المتجر، الشعار الرسمي، الألوان الرئيسية، وسلايدر واجهة العميل',
                icon: Palette,
                glowColor: 'bg-amber-500/20',
                iconBg: 'bg-amber-500/15',
                iconBorder: 'border-amber-500/30',
                iconColor: 'text-amber-400',
                statHighlight: `${sliderImages.length} شرائح بالسلايدر • ألوان مخصصة`,
              },
              ...(isPureLoyaltyMode
                ? []
                : [
                    {
                      id: 'payments' as SettingsSection,
                      label: 'طرق وسياسة الدفع الإلكتروني',
                      description: 'بوابة الدفع (مدى/Apple Pay)، إلزامية الدفع أونلاين أو كاش في الفرع',
                      icon: CreditCard,
                      glowColor: 'bg-emerald-500/20',
                      iconBg: 'bg-emerald-500/15',
                      iconBorder: 'border-emerald-500/30',
                      iconColor: 'text-emerald-400',
                      statHighlight: onlinePaymentEnabled ? 'بوابة الدفع: مفعلة ✅' : 'الدفع: كاش فقط 💵',
                    },
                  ]),
              {
                id: 'wallet_passes' as SettingsSection,
                label: 'بطاقة Apple Wallet & Google Wallet',
                description: 'تخصيص بطاقة المحفظة الرقمية، إشعارات القرب لشاشة القفل، ورادار المسافة GPS',
                icon: Smartphone,
                glowColor: 'bg-teal-500/20',
                iconBg: 'bg-teal-500/15',
                iconBorder: 'border-teal-500/30',
                iconColor: 'text-teal-400',
                statHighlight: 'تنبيهات شاشة القفل التلقائية نشطة 🔔',
              },
              {
                id: 'modules' as SettingsSection,
                label: 'موديولات وخدمات النظام',
                description: 'التحكم في تشغيل وإيقاف: الطلبات المباشرة، المواعيد، وبرنامج الولاء',
                icon: Layers,
                glowColor: 'bg-blue-500/20',
                iconBg: 'bg-blue-500/15',
                iconBorder: 'border-blue-500/30',
                iconColor: 'text-blue-400',
                statHighlight: '3 خدمات تشغيلية بالتطبيق',
              },
              {
                id: 'security' as SettingsSection,
                label: 'الأمان والـ PIN ونقاط الولاء',
                description: 'رمز المدير السري PIN، سقف الفواتير، معدل احتساب النقاط، والهدية الترحيبية',
                icon: ShieldCheck,
                glowColor: 'bg-purple-500/20',
                iconBg: 'bg-purple-500/15',
                iconBorder: 'border-purple-500/30',
                iconColor: 'text-purple-400',
                statHighlight: 'رمز PIN وسقف الفواتير',
              },
              {
                id: 'integrations' as SettingsSection,
                label: 'تنبيهات تليجرام وبوابة الرسائل',
                description: 'ربط إشعارات بوت تليجرام المباشر وتكامل WhatsApp Cloud API',
                icon: Send,
                glowColor: 'bg-sky-500/20',
                iconBg: 'bg-sky-500/15',
                iconBorder: 'border-sky-500/30',
                iconColor: 'text-sky-400',
                statHighlight: telegramChatId ? 'تليجرام: متصل ✅' : 'تليجرام: غير مربوط ✕',
              },
              {
                id: 'billing' as SettingsSection,
                label: 'الاشتراك والفوترة وتجديد الباقة',
                description: 'حالة اشتراك المتجر، عداد الأيام المتبقية، باقات المنصة، والدفع المباشر',
                icon: Sparkles,
                glowColor: 'bg-amber-500/20',
                iconBg: 'bg-amber-500/15',
                iconBorder: 'border-amber-500/30',
                iconColor: 'text-amber-400',
                statHighlight: subscriptionInfo?.requiresRenewal ? 'تجديد الاشتراك مطلوب ⚠️' : 'الاشتراك ساري ✅',
              },
            ];

            const currentSettingsConfig = settingsSectionsConfig.find((s) => s.id === settingsSection);

            return (
              <>
                {settingsSection === 'hub' ? (
                  <div className="space-y-6 animate-fade-in">
                    {/* Settings Welcome Header Banner */}
                    <div className="rounded-3xl p-5 sm:p-6 bg-gradient-to-r from-slate-900 via-slate-900/95 to-slate-950 border border-slate-800 shadow-2xl relative overflow-hidden">
                      <div className="absolute top-0 left-0 w-96 h-96 bg-amber-500/5 rounded-full blur-3xl pointer-events-none -ml-20 -mt-20" />
                      <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping" />
                            <span className="text-xs font-bold text-amber-400">مركز التحكم والإعدادات المتقدمة</span>
                          </div>
                          <h3 className="text-xl sm:text-2xl font-black text-white mt-1">
                            إعدادات المتجر والتحكم المالي والتقني ⚙️
                          </h3>
                          <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-2xl leading-relaxed">
                            اختر أحد الأقسام بالأسفل لتخصيص متجرك. عند فتح أي قسم يختفي باقي الأقسام للتركيز الكامل، مع إمكانية العودة في أي لحظة.
                          </p>
                        </div>

                        {/* Quick Status Pills */}
                        <div className="flex items-center gap-2 flex-wrap">
                          {!isPureLoyaltyMode && (
                            <div className="px-3 py-1.5 rounded-xl bg-slate-950/80 border border-slate-800 text-center">
                              <span className="text-[10px] text-slate-400 block font-bold">بوابة الدفع</span>
                              <span className={`text-xs font-black font-mono ${onlinePaymentEnabled ? 'text-emerald-400' : 'text-slate-400'}`}>
                                {onlinePaymentEnabled ? 'مفعلة ✅' : 'كاش 💵'}
                              </span>
                            </div>
                          )}
                          <div className="px-3 py-1.5 rounded-xl bg-slate-950/80 border border-slate-800 text-center">
                            <span className="text-[10px] text-slate-400 block font-bold">بوت تليجرام</span>
                            <span className={`text-xs font-black font-mono ${telegramChatId ? 'text-sky-400' : 'text-slate-400'}`}>
                              {telegramChatId ? 'متصل 🚀' : 'غير مربوط'}
                            </span>
                          </div>
                          <div className="px-3 py-1.5 rounded-xl bg-slate-950/80 border border-slate-800 text-center">
                            <span className="text-[10px] text-slate-400 block font-bold">حالة الاشتراك</span>
                            <span className="text-xs font-black text-amber-400 font-mono">
                              {subscriptionInfo?.requiresRenewal ? 'تجديد ⚠️' : 'ساري ✅'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 🔲 The 6 Executive Settings Cards Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                      {settingsSectionsConfig.map((sec) => {
                        const Icon = sec.icon;
                        return (
                          <button
                            key={sec.id}
                            type="button"
                            onClick={() => {
                              setSettingsSection(sec.id);
                              window.scrollTo({ top: 300, behavior: 'smooth' });
                            }}
                            className="group relative rounded-3xl p-6 bg-slate-900/90 hover:bg-slate-800/95 border border-slate-800 hover:border-amber-500/50 shadow-xl hover:shadow-2xl hover:shadow-amber-500/10 transition-all duration-300 text-right flex flex-col justify-between overflow-hidden cursor-pointer hover:-translate-y-1 active:scale-[0.99]"
                          >
                            <div className={`absolute top-0 left-0 w-28 h-28 ${sec.glowColor} rounded-full blur-2xl pointer-events-none opacity-40 group-hover:opacity-80 transition-opacity`} />

                            <div className="flex items-center justify-between w-full relative z-10 mb-4">
                              <div className={`w-12 h-12 rounded-2xl ${sec.iconBg} border ${sec.iconBorder} flex items-center justify-center ${sec.iconColor} shadow-inner group-hover:scale-110 group-hover:shadow-lg transition-transform duration-300`}>
                                <Icon className="w-6 h-6" />
                              </div>
                            </div>

                            <div className="relative z-10 space-y-2 mb-6">
                              <h4 className="text-base sm:text-lg font-black text-white group-hover:text-amber-400 transition-colors">
                                {sec.label}
                              </h4>
                              <p className="text-xs text-slate-400 group-hover:text-slate-300 transition-colors leading-relaxed line-clamp-2">
                                {sec.description}
                              </p>
                            </div>

                            <div className="relative z-10 pt-4 border-t border-slate-800/80 flex items-center justify-between w-full">
                              <span className="text-[11px] font-mono font-bold text-slate-300 bg-slate-950/70 px-2.5 py-1 rounded-xl border border-slate-800/80 truncate max-w-[70%]">
                                {sec.statHighlight}
                              </span>
                              <div className="flex items-center gap-1 text-xs font-black text-amber-400 group-hover:text-amber-300 shrink-0">
                                <span>فتح الإعدادات</span>
                                <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-1 transition-transform" />
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  /* ⬅️ Focused Active Settings Workspace Header */
                  <div className={`rounded-2xl p-3.5 sm:p-4 border shadow-xl backdrop-blur-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 sticky top-2 z-20 animate-fade-in transition-colors ${
                    isDarkTheme
                      ? 'bg-slate-900/95 border-slate-800 text-slate-100'
                      : isWarmTheme
                      ? 'bg-[#FAF6F0]/95 border-[#EFE6D8] text-[#2A1F17]'
                      : 'bg-white/95 border-slate-200 text-slate-900'
                  }`}>
                    <div className="flex items-center gap-3 flex-wrap min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsSection('hub');
                          window.scrollTo({ top: 200, behavior: 'smooth' });
                        }}
                        className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs sm:text-sm flex items-center gap-2 shadow-lg shadow-amber-500/20 transition-all hover:scale-[1.02] active:scale-95 group shrink-0"
                      >
                        <ArrowRight className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
                        <span>العودة لقائمة الإعدادات (كافة الأقسام)</span>
                      </button>

                      <div className={`h-6 w-px hidden sm:block ${isDarkTheme ? 'bg-slate-800' : 'bg-slate-200'}`} />

                      {currentSettingsConfig && (
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className={`w-8 h-8 rounded-xl ${currentSettingsConfig.iconBg} border ${currentSettingsConfig.iconBorder} flex items-center justify-center ${currentSettingsConfig.iconColor} shrink-0`}>
                            <currentSettingsConfig.icon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <h3 className={`text-sm sm:text-base font-black truncate ${isDarkTheme ? 'text-white' : 'text-slate-900'}`}>
                              {currentSettingsConfig.label}
                            </h3>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                      <span className={`text-[11px] hidden lg:inline font-bold ${isDarkTheme ? 'text-slate-400' : 'text-slate-500'}`}>انتقال سريع:</span>
                      <select
                        value={settingsSection}
                        onChange={(e) => setSettingsSection(e.target.value as SettingsSection)}
                        className={`text-xs font-bold rounded-xl px-3 py-2 outline-none border transition cursor-pointer ${
                          isDarkTheme
                            ? 'bg-slate-950 border-slate-800 hover:border-slate-700 text-slate-200 focus:border-amber-500'
                            : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800 focus:border-amber-500 shadow-sm'
                        }`}
                      >
                        <option value="hub">⬅️ لوحة الإعدادات (الرئيسية)</option>
                        {settingsSectionsConfig.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => setSettingsSection('hub')}
                        title="إغلاق والعودة للإعدادات (X)"
                        className={`w-8 h-8 rounded-xl border flex items-center justify-center transition ${
                          isDarkTheme
                            ? 'bg-slate-800/90 hover:bg-red-500/20 text-slate-400 hover:text-red-400 border-slate-700/80 hover:border-red-500/40'
                            : 'bg-slate-100 hover:bg-red-50 text-slate-500 hover:text-red-600 border-slate-200 hover:border-red-200'
                        }`}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            );
          })()}

          {/* ======================================================== */}
          {/* 🎨 1. SUB-SECTION: هوية ومظهر المتجر (Branding) */}
          {/* ======================================================== */}
          {settingsSection === 'branding' && (
            <div className={`rounded-3xl p-6 sm:p-8 border space-y-6 animate-fade-in shadow-xl transition-colors ${
              isDarkTheme
                ? 'bg-slate-900/80 border-slate-800'
                : isWarmTheme
                ? 'bg-[#FDFBF7] border-[#EFE6D8]'
                : 'bg-white border-slate-200'
            }`}>
              <div className={`flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b ${
                isDarkTheme ? 'border-slate-800' : isWarmTheme ? 'border-[#EFE6D8]' : 'border-slate-200'
              }`}>
                <div className="flex items-center space-x-3 rtl:space-x-reverse">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-500 shadow-sm">
                    <Palette className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className={`text-lg font-bold ${isDarkTheme ? 'text-white' : 'text-slate-900'}`}>هوية ومظهر المتجر والشعار</h3>
                    <p className={`text-xs mt-0.5 ${isDarkTheme ? 'text-slate-400' : 'text-slate-500'}`}>
                      تعديل اسم المتجر، ألوان الهوية، الشعار الرسمي، ومعرض صور واجهة العميل
                    </p>
                  </div>
                </div>
              </div>

              <form onSubmit={handleSaveLoyaltySettings} className="grid grid-cols-1 md:grid-cols-12 gap-6">
                {/* Store Identifiers Banner (Unified UUID & Short Code) */}
                <div className={`md:col-span-12 p-4 rounded-2xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 transition-colors ${
                  isDarkTheme ? 'bg-slate-950/80 border-slate-800/80' : isWarmTheme ? 'bg-white border-[#EFE6D8] shadow-sm' : 'bg-white border-slate-200 shadow-sm'
                }`}>
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-500 font-black text-sm">
                      #
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-bold ${isDarkTheme ? 'text-white' : 'text-slate-900'}`}>كود المتجر التعريفي (Store Code):</span>
                        <span className="text-xs font-mono font-black px-2.5 py-0.5 rounded-lg bg-amber-500/20 text-amber-500 border border-amber-500/40 tracking-wider">
                          {store.store_code || `${getTenantStoreCodePrefix((store as any).tenant_id)}-${store.id.replace(/-/g, '').substring(0, 4).toUpperCase()}`}
                        </span>
                      </div>
                      <p className={`text-[11px] mt-0.5 ${isDarkTheme ? 'text-slate-400' : 'text-slate-500'}`}>
                        كود مختصر وسهل للتعريف السريع بالمتجر وربط الكاشير والفروع.
                      </p>
                    </div>
                  </div>
                  <div className={`text-left sm:text-right px-3 py-1.5 rounded-xl border ${
                    isDarkTheme ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                  }`}>
                    <span className="text-[10px] text-slate-500 block font-sans">المعرف البرمجي الموحد (UUID):</span>
                    <span className={`text-[10px] font-mono select-all font-bold ${isDarkTheme ? 'text-slate-400' : 'text-slate-700'}`}>{store.id}</span>
                  </div>
                </div>

                {/* Store Name (Editable) */}
                <div className="md:col-span-6 space-y-1.5">
                  <label className={`text-xs font-medium block ${isDarkTheme ? 'text-slate-300' : 'text-slate-700'}`}>اسم المتجر / العلامة التجارية</label>
                  <input
                    type="text"
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    placeholder="اسم المتجر"
                    className={`w-full border rounded-2xl px-4 py-3 text-sm font-bold outline-none transition ${
                      isDarkTheme
                        ? 'bg-slate-950 border-slate-800 focus:border-amber-400 text-white'
                        : 'bg-white border-slate-200 focus:border-amber-500 text-slate-900 shadow-sm'
                    }`}
                    required
                  />
                </div>

                {/* Store Slug (Locked & Read-only) */}
                <div className="md:col-span-6 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className={`text-xs font-medium ${isDarkTheme ? 'text-slate-300' : 'text-slate-700'}`}>الاسم التعريفي بالرابط (Slug)</label>
                    <span className="text-[10px] text-amber-500 font-bold flex items-center gap-1 font-mono">
                      <Lock className="w-3 h-3 text-amber-500" />
                      <span>مقفل (التحكم من لوحة المالك)</span>
                    </span>
                  </div>
                  <div className={`w-full border rounded-2xl px-4 py-3 text-xs font-mono flex items-center justify-between select-all ${
                    isDarkTheme ? 'bg-slate-950/70 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-800'
                  }`} dir="ltr">
                    <span>{store.slug}</span>
                    <span className="text-[10px] text-slate-500 font-sans">معتمد</span>
                  </div>
                  <p className="text-[10px] text-slate-500">
                    * الاسم التعريفي بالرابط مقفل لحماية روابط الزبائن والكاشير، ويتم تغييره حصراً من لوحة إدارة المنصة (المالك).
                  </p>
                </div>

                {/* Custom Domain (Locked & Read-only) */}
                <div className={`md:col-span-12 space-y-1.5 p-4 rounded-2xl border ${
                  isDarkTheme ? 'bg-slate-950/80 border-slate-800' : isWarmTheme ? 'bg-white border-[#EFE6D8] shadow-sm' : 'bg-white border-slate-200 shadow-sm'
                }`}>
                  <div className="flex items-center justify-between">
                    <label className={`text-xs font-bold flex items-center space-x-1.5 rtl:space-x-reverse ${isDarkTheme ? 'text-slate-200' : 'text-slate-800'}`}>
                      <Globe className="w-4 h-4 text-slate-400" />
                      <span>الدومين المخصص لمتجرك (Custom Domain):</span>
                    </label>
                    <span className="text-[10px] text-amber-500 font-bold flex items-center gap-1 font-mono">
                      <Lock className="w-3 h-3 text-amber-500" />
                      <span>White-Label (التحكم من لوحة المالك)</span>
                    </span>
                  </div>
                  <div className={`w-full border rounded-xl px-4 py-2.5 text-xs font-mono flex items-center justify-between mt-1 ${
                    isDarkTheme ? 'bg-slate-900/70 border-slate-800 text-white' : 'bg-slate-50 border-slate-200 text-slate-800'
                  }`}>
                    <span>{store.custom_domain ? `https://${store.custom_domain}` : 'لم يتم ربط دومين خاص (المتجر يعمل على نطاق المنصة الافتراضي)'}</span>
                    <span className="text-[10px] text-slate-400 font-sans">{store.custom_domain ? 'مفعل وموثق ✅' : 'نطاق افتراضي'}</span>
                  </div>
                  <p className="text-[10px] text-slate-500">
                    * ربط وتفعيل الدومين المخصص يتم حصراً من قبل إدارة المنصة (المالك) لضبط شهادات الأمان SSL وDNS.
                  </p>
                </div>

                {/* ======================================================== */}
                {/* 🎨 استوديو الهوية ومظهر المنصة المخصص (White-Label Theme Studio) */}
                {/* ======================================================== */}
                <div className={`md:col-span-12 p-5 sm:p-6 rounded-3xl border space-y-6 transition-all duration-300 ${
                  isDarkTheme ? 'bg-slate-950/90 border-slate-800' : isWarmTheme ? 'bg-white border-[#EFE6D8] shadow-sm' : 'bg-white border-slate-200 shadow-sm'
                }`}>
                  <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b ${
                    isDarkTheme ? 'border-slate-800/80' : isWarmTheme ? 'border-[#EFE6D8]' : 'border-slate-200'
                  }`}>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className={`text-base font-black ${isDarkTheme ? 'text-white' : 'text-slate-900'}`}>🎨 استوديو تخصيص مظهر وهوية المنصة</span>
                        <span className="px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-500 border border-amber-500/30 text-[10px] font-bold">
                          White-Label 100%
                        </span>
                      </div>
                      <p className={`text-xs mt-1 ${isDarkTheme ? 'text-slate-400' : 'text-slate-600'}`}>
                        اختر المظهر العام لمنصتك (فاتح ناصع للمطاعم والكافيهات، كريمي دافئ، أو داكن فاخر) مع حرية كاملة في تحديد ألوان الهوية والخلفيات والبطاقات
                      </p>
                    </div>
                  </div>

                  {/* 1. Theme Mode Switcher */}
                  <div className="space-y-2">
                    <label className={`text-xs font-bold block ${isDarkTheme ? 'text-slate-200' : 'text-slate-800'}`}>
                      1. نمط المظهر العام للمنصة (Theme Mode):
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setThemeMode('light');
                          if (backgroundColor === '#080B11' || backgroundColor === '#FAF6F0') {
                            setBackgroundColor('#F8FAFC');
                          }
                          if (cardColor === '#131A26') {
                            setCardColor('#FFFFFF');
                          }
                        }}
                        className={`p-3.5 rounded-2xl border text-right transition flex items-center justify-between ${
                          themeMode === 'light'
                            ? 'bg-amber-50 border-amber-500 shadow-md ring-2 ring-amber-500/30'
                            : isDarkTheme
                            ? 'bg-slate-900 border-slate-800 hover:border-slate-700'
                            : isWarmTheme
                            ? 'bg-[#FAF6F0] border-[#EFE6D8] hover:border-[#DFD4C2]'
                            : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-2xl">☀️</span>
                          <div>
                            <span className={`text-xs font-black block ${isDarkTheme ? 'text-white' : 'text-slate-900'}`}>فاتح ناصع عصري (Clean Light)</span>
                            <span className={`text-[10px] block ${isDarkTheme ? 'text-slate-400' : 'text-slate-600'}`}>مثالي للمطاعم والبرغر والعصائر</span>
                          </div>
                        </div>
                        {themeMode === 'light' && <CheckCircle className="w-4 h-4 text-amber-500 shrink-0" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setThemeMode('warm_cream');
                          if (backgroundColor === '#080B11' || backgroundColor === '#F8FAFC') {
                            setBackgroundColor('#FAF6F0');
                          }
                          if (cardColor === '#131A26') {
                            setCardColor('#FFFFFF');
                          }
                        }}
                        className={`p-3.5 rounded-2xl border text-right transition flex items-center justify-between ${
                          themeMode === 'warm_cream'
                            ? 'bg-amber-50 border-amber-500 shadow-md ring-2 ring-amber-500/30'
                            : isDarkTheme
                            ? 'bg-slate-900 border-slate-800 hover:border-slate-700'
                            : isWarmTheme
                            ? 'bg-[#FAF6F0] border-[#EFE6D8] hover:border-[#DFD4C2]'
                            : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-2xl">☕</span>
                          <div>
                            <span className={`text-xs font-black block ${isDarkTheme ? 'text-white' : 'text-slate-900'}`}>فانيلا وبيج دافئ (Warm Cream)</span>
                            <span className={`text-[10px] block ${isDarkTheme ? 'text-slate-400' : 'text-slate-600'}`}>مخصص للكافيهات والمخابز المختصة</span>
                          </div>
                        </div>
                        {themeMode === 'warm_cream' && <CheckCircle className="w-4 h-4 text-amber-500 shrink-0" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setThemeMode('dark');
                          if (backgroundColor === '#F8FAFC' || backgroundColor === '#FAF6F0') {
                            setBackgroundColor('#080B11');
                          }
                          if (cardColor === '#FFFFFF') {
                            setCardColor('#131A26');
                          }
                        }}
                        className={`p-3.5 rounded-2xl border text-right transition flex items-center justify-between ${
                          themeMode === 'dark'
                            ? 'bg-amber-500/10 border-amber-500 shadow-lg ring-1 ring-amber-500/50'
                            : isDarkTheme
                            ? 'bg-slate-900 border-slate-800 hover:border-slate-700'
                            : isWarmTheme
                            ? 'bg-[#FAF6F0] border-[#EFE6D8] hover:border-[#DFD4C2]'
                            : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-2xl">🌙</span>
                          <div>
                            <span className={`text-xs font-black block ${isDarkTheme ? 'text-white' : 'text-slate-900'}`}>داكن ملكي (Sleek Dark)</span>
                            <span className={`text-[10px] block ${isDarkTheme ? 'text-slate-400' : 'text-slate-600'}`}>للمطاعم الفاخرة وسهرات اللاونج</span>
                          </div>
                        </div>
                        {themeMode === 'dark' && <CheckCircle className="w-4 h-4 text-amber-400 shrink-0" />}
                      </button>
                    </div>
                  </div>

                  {/* 2. Ready-Made Industry Presets (1-Click Selector) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className={`text-xs font-bold block ${isDarkTheme ? 'text-slate-200' : 'text-slate-800'}`}>
                        2. قوالب ألوان جاهزة بضغطة زر واحدة (Curated Presets):
                      </label>
                      <span className={`text-[10px] ${isDarkTheme ? 'text-slate-400' : 'text-slate-500'}`}>اختر قالباً لضبط كافة الألوان المتناسقة فوراً</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
                      {BRAND_PRESETS.map((preset) => {
                        const isSelected = selectedThemePreset === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => {
                              setSelectedThemePreset(preset.id);
                              setThemeMode(preset.theme_mode);
                              setPrimaryColor(preset.primary_color);
                              setSecondaryColor(preset.secondary_color);
                              setBackgroundColor(preset.background_color);
                              setCardColor(preset.card_color);
                            }}
                            className={`p-3 rounded-2xl border text-right transition flex flex-col justify-between gap-2.5 relative group ${
                              isSelected
                                ? 'border-amber-500 shadow-md ring-2 ring-amber-500/40 ' + (isDarkTheme ? 'bg-slate-900' : 'bg-amber-50/50')
                                : isDarkTheme
                                ? 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                                : isWarmTheme
                                ? 'bg-[#FAF6F0] border-[#EFE6D8] hover:border-[#DFD4C2]'
                                : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center justify-between w-full">
                              <span className="text-xl">{preset.icon}</span>
                              <div className="flex items-center -space-x-1.5 rtl:space-x-reverse">
                                <span
                                  className="w-4 h-4 rounded-full border border-black/20 shadow-sm"
                                  style={{ backgroundColor: preset.primary_color }}
                                />
                                <span
                                  className="w-4 h-4 rounded-full border border-black/20 shadow-sm"
                                  style={{ backgroundColor: preset.secondary_color }}
                                />
                                <span
                                  className="w-4 h-4 rounded-full border border-black/20 shadow-sm"
                                  style={{ backgroundColor: preset.background_color }}
                                />
                              </div>
                            </div>
                            <div>
                              <span className={`text-[11px] font-bold block truncate ${isDarkTheme ? 'text-white' : 'text-slate-900'}`}>{preset.name}</span>
                              <span className={`text-[9px] block line-clamp-1 ${isDarkTheme ? 'text-slate-400' : 'text-slate-500'}`}>{preset.description}</span>
                            </div>
                            {isSelected && (
                              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 3. Detailed Color Pickers */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 pt-2">
                    {/* Primary Color */}
                    <div className={`space-y-1.5 p-3 rounded-2xl border transition-colors ${
                      isDarkTheme ? 'bg-slate-900/70 border-slate-800/80' : isWarmTheme ? 'bg-[#FAF6F0] border-[#EFE6D8]' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <label className={`text-[11px] font-bold block ${isDarkTheme ? 'text-slate-300' : 'text-slate-800'}`}>
                        اللون الأساسي للعلامة (Primary)
                      </label>
                      <div className="flex items-center space-x-2 rtl:space-x-reverse">
                        <input
                          type="color"
                          value={primaryColor}
                          onChange={(e) => {
                            setPrimaryColor(e.target.value);
                            setSelectedThemePreset('');
                          }}
                          className="w-9 h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent cursor-pointer p-0.5 shrink-0"
                        />
                        <input
                          type="text"
                          value={primaryColor}
                          onChange={(e) => {
                            setPrimaryColor(e.target.value);
                            setSelectedThemePreset('');
                          }}
                          className={`flex-1 min-w-0 border rounded-xl px-2.5 py-1.5 text-xs font-mono outline-none uppercase ${
                            isDarkTheme ? 'bg-slate-950 border-slate-800 text-slate-200' : 'bg-white border-slate-200 text-slate-900 focus:border-amber-500'
                          }`}
                        />
                      </div>
                      <span className="text-[10px] text-slate-500 block">الهيدر والبطاقة والنصوص</span>
                    </div>

                    {/* Secondary Color */}
                    <div className={`space-y-1.5 p-3 rounded-2xl border transition-colors ${
                      isDarkTheme ? 'bg-slate-900/70 border-slate-800/80' : isWarmTheme ? 'bg-[#FAF6F0] border-[#EFE6D8]' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <label className={`text-[11px] font-bold block ${isDarkTheme ? 'text-slate-300' : 'text-slate-800'}`}>
                        لون التمييز والأكشن (Secondary)
                      </label>
                      <div className="flex items-center space-x-2 rtl:space-x-reverse">
                        <input
                          type="color"
                          value={secondaryColor}
                          onChange={(e) => {
                            setSecondaryColor(e.target.value);
                            setSelectedThemePreset('');
                          }}
                          className="w-9 h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent cursor-pointer p-0.5 shrink-0"
                        />
                        <input
                          type="text"
                          value={secondaryColor}
                          onChange={(e) => {
                            setSecondaryColor(e.target.value);
                            setSelectedThemePreset('');
                          }}
                          className={`flex-1 min-w-0 border rounded-xl px-2.5 py-1.5 text-xs font-mono outline-none uppercase ${
                            isDarkTheme ? 'bg-slate-950 border-slate-800 text-slate-200' : 'bg-white border-slate-200 text-slate-900 focus:border-amber-500'
                          }`}
                        />
                      </div>
                      <span className="text-[10px] text-slate-500 block">النقاط والعروض وأزرار الشراء</span>
                    </div>

                    {/* Background Color */}
                    <div className={`space-y-1.5 p-3 rounded-2xl border transition-colors ${
                      isDarkTheme ? 'bg-slate-900/70 border-slate-800/80' : isWarmTheme ? 'bg-[#FAF6F0] border-[#EFE6D8]' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <label className={`text-[11px] font-bold block ${isDarkTheme ? 'text-slate-300' : 'text-slate-800'}`}>
                        لون خلفية المنصة (Background)
                      </label>
                      <div className="flex items-center space-x-2 rtl:space-x-reverse">
                        <input
                          type="color"
                          value={backgroundColor}
                          onChange={(e) => {
                            setBackgroundColor(e.target.value);
                            setSelectedThemePreset('');
                          }}
                          className="w-9 h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent cursor-pointer p-0.5 shrink-0"
                        />
                        <input
                          type="text"
                          value={backgroundColor}
                          onChange={(e) => {
                            setBackgroundColor(e.target.value);
                            setSelectedThemePreset('');
                          }}
                          className={`flex-1 min-w-0 border rounded-xl px-2.5 py-1.5 text-xs font-mono outline-none uppercase ${
                            isDarkTheme ? 'bg-slate-950 border-slate-800 text-slate-200' : 'bg-white border-slate-200 text-slate-900 focus:border-amber-500'
                          }`}
                        />
                      </div>
                      <span className="text-[10px] text-slate-500 block">خلفية بوابات العميل والكاشير</span>
                    </div>

                    {/* Card Surface Color */}
                    <div className={`space-y-1.5 p-3 rounded-2xl border transition-colors ${
                      isDarkTheme ? 'bg-slate-900/70 border-slate-800/80' : isWarmTheme ? 'bg-[#FAF6F0] border-[#EFE6D8]' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <label className={`text-[11px] font-bold block ${isDarkTheme ? 'text-slate-300' : 'text-slate-800'}`}>
                        لون البطاقات والأسطح (Card Color)
                      </label>
                      <div className="flex items-center space-x-2 rtl:space-x-reverse">
                        <input
                          type="color"
                          value={cardColor}
                          onChange={(e) => {
                            setCardColor(e.target.value);
                            setSelectedThemePreset('');
                          }}
                          className="w-9 h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent cursor-pointer p-0.5 shrink-0"
                        />
                        <input
                          type="text"
                          value={cardColor}
                          onChange={(e) => {
                            setCardColor(e.target.value);
                            setSelectedThemePreset('');
                          }}
                          className={`flex-1 min-w-0 border rounded-xl px-2.5 py-1.5 text-xs font-mono outline-none uppercase ${
                            isDarkTheme ? 'bg-slate-950 border-slate-800 text-slate-200' : 'bg-white border-slate-200 text-slate-900 focus:border-amber-500'
                          }`}
                        />
                      </div>
                      <span className="text-[10px] text-slate-500 block">لون بطاقات المنتجات والحاويات</span>
                    </div>
                  </div>

                  {/* 4. Interactive Live Simulator Preview */}
                  <div className="space-y-2 pt-2 border-t border-slate-800/80">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                        <Smartphone className="w-4 h-4 text-amber-400" />
                        <span>معاينة حية فورية لتطبيق وبوابة العميل (Live Simulator):</span>
                      </label>
                      <span className="text-[10px] text-emerald-400 font-medium">مباشر حسب اختياراتك الحالية ⚡</span>
                    </div>

                    <div
                      className="p-5 sm:p-6 rounded-3xl border transition-all duration-300 flex flex-col md:flex-row items-center justify-center gap-6"
                      style={{ backgroundColor: backgroundColor, borderColor: themeMode === 'dark' ? '#1E293B' : '#CBD5E1' }}
                    >
                      {/* Live Customer Membership Card */}
                      {(() => {
                        const simIsPrimaryLight = (() => {
                          try {
                            const hex = primaryColor.replace('#', '');
                            const r = parseInt(hex.substring(0, 2), 16) || 0;
                            const g = parseInt(hex.substring(2, 4), 16) || 0;
                            const b = parseInt(hex.substring(4, 6), 16) || 0;
                            return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6;
                          } catch {
                            return false;
                          }
                        })();
                        const simCardTextColor = simIsPrimaryLight ? '#0F172A' : '#FFFFFF';
                        const simCardSubtextColor = simIsPrimaryLight ? 'rgba(15, 23, 42, 0.7)' : 'rgba(255, 255, 255, 0.75)';
                        const simCardBorderColor = simIsPrimaryLight ? 'rgba(0, 0, 0, 0.09)' : 'rgba(255, 255, 255, 0.15)';

                        const simIsSecondaryLight = (() => {
                          try {
                            const hex = secondaryColor.replace('#', '');
                            const r = parseInt(hex.substring(0, 2), 16) || 0;
                            const g = parseInt(hex.substring(2, 4), 16) || 0;
                            const b = parseInt(hex.substring(4, 6), 16) || 0;
                            return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.55;
                          } catch {
                            return false;
                          }
                        })();
                        const simBadgeTextColor = simIsSecondaryLight ? '#000000' : '#FFFFFF';

                        return (
                          <div
                            className="w-full max-w-[290px] h-[170px] rounded-3xl p-4 shadow-xl flex flex-col justify-between relative overflow-hidden transition-all duration-300"
                            style={{
                              backgroundColor: primaryColor,
                              color: simCardTextColor,
                              border: `1px solid ${simCardBorderColor}`,
                              boxShadow: `0 14px 28px -6px ${primaryColor}40`,
                            }}
                          >
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                {storeLogoUrl ? (
                                  <img
                                    src={storeLogoUrl}
                                    alt="Logo"
                                    className="w-8 h-8 rounded-xl object-cover bg-white/10 border border-white/20"
                                  />
                                ) : (
                                  <div
                                    className="w-8 h-8 rounded-xl flex items-center justify-center font-black text-xs"
                                    style={{
                                      backgroundColor: simIsPrimaryLight ? '#0F172A' : '#FFFFFF',
                                      color: simIsPrimaryLight ? '#FFFFFF' : '#0F172A',
                                    }}
                                  >
                                    {storeName.slice(0, 2) || 'RD'}
                                  </div>
                                )}
                                <div>
                                  <span
                                    className="text-xs font-black block leading-tight"
                                    style={{ color: simCardTextColor }}
                                  >
                                    {storeName || 'اسم المتجر'}
                                  </span>
                                  <span
                                    className="text-[9px] block"
                                    style={{ color: simCardSubtextColor }}
                                  >
                                    عضوية ولاء VIP
                                  </span>
                                </div>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[9px] font-black shadow-sm ${
                                  simBadgeTextColor === '#FFFFFF' ? 'keep-white' : ''
                                }`}
                                style={{ backgroundColor: secondaryColor, color: simBadgeTextColor }}
                              >
                                {loyaltyCopy.isStamps ? 'بطاقة أختام' : loyaltyCopy.isCashback ? 'كاش باك' : 'ذهبي ★'}
                              </span>
                            </div>

                            <div className="space-y-0.5">
                              <span
                                className="text-[9px] block"
                                style={{ color: simCardSubtextColor }}
                              >
                                {loyaltyCopy.isStamps
                                  ? 'رصيد الأختام المتاحة'
                                  : loyaltyCopy.isCashback
                                  ? 'رصيد المحفظة المتاح'
                                  : 'رصيد النقاط المتاحة'}
                              </span>
                              <div className="flex items-baseline gap-1.5">
                                <span
                                  className="text-2xl font-black tracking-tight"
                                  style={{ color: simCardTextColor }}
                                >
                                  {loyaltyCopy.isStamps ? `3 / ${stampsTargetCount}` : loyaltyCopy.isCashback ? '75.00' : '750'}
                                </span>
                                <span className="text-[10px] font-bold" style={{ color: secondaryColor }}>
                                  {loyaltyCopy.isStamps ? 'أختام' : loyaltyCopy.isCashback ? 'ر.س' : 'نقطة'}
                                </span>
                              </div>
                            </div>

                            <div
                              className="flex items-center justify-between pt-1 text-[9px]"
                              style={{
                                borderTop: `1px solid ${simCardBorderColor}`,
                                color: simCardSubtextColor,
                              }}
                            >
                              <span className="font-mono">#RD-9821</span>
                              <span>مسح بالكاشير 📱</span>
                            </div>
                          </div>
                        );
                      })()}

                      {/* Live Menu Product Card */}
                      <div
                        className="w-full max-w-[240px] rounded-2xl p-3.5 shadow-md flex flex-col gap-2.5 transition-all duration-300"
                        style={{
                          backgroundColor: cardColor,
                          borderColor: themeMode === 'dark' ? '#334155' : '#E2E8F0',
                          borderWidth: '1px',
                          color: themeMode === 'dark' ? '#F8FAFC' : '#0F172A',
                        }}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-black">منتج تجريبي في المنيو</span>
                          <span
                            className="text-[9px] font-bold px-1.5 py-0.5 rounded-md"
                            style={{ backgroundColor: `${secondaryColor}25`, color: secondaryColor }}
                          >
                            الأكثر طلباً
                          </span>
                        </div>
                        <p className="text-[10px] opacity-70 leading-relaxed">
                          مذاق متوازن ومكونات طازجة مختارة بعناية لأجلك
                        </p>
                        <div className="flex items-center justify-between pt-1">
                          <span className="text-sm font-black">24.00 ر.س</span>
                          <button
                            type="button"
                            className="px-3 py-1.5 rounded-xl text-[10px] font-black text-white shadow-sm flex items-center gap-1 transition"
                            style={{ backgroundColor: secondaryColor }}
                          >
                            <span>+ إضافة</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

            {/* Store Logo with Auto-Compressor */}
            <div className={`md:col-span-12 space-y-2 p-4 rounded-2xl border transition-colors ${
              isDarkTheme ? 'bg-slate-950 border-slate-800' : isWarmTheme ? 'bg-white border-[#EFE6D8] shadow-sm' : 'bg-white border-slate-200 shadow-sm'
            }`}>
              <label className={`text-xs font-bold block ${isDarkTheme ? 'text-slate-200' : 'text-slate-800'}`}>
                شعار المتجر (Store Logo - مع ضغط ذكي فوري للحجم):
              </label>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleLogoFileChange}
                className="hidden"
              />

              <div className="flex items-center space-x-4 rtl:space-x-reverse">
                {storeLogoUrl ? (
                  <div className="relative group">
                    <img
                      src={storeLogoUrl}
                      alt="Logo Preview"
                      className={`w-16 h-16 rounded-2xl object-cover border shadow-md ${
                        isDarkTheme ? 'border-slate-700 bg-slate-950' : 'border-slate-200 bg-white'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setStoreLogoUrl('');
                        setLogoStats(null);
                      }}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-rose-600 text-white rounded-full flex items-center justify-center text-[10px] shadow hover:bg-rose-500"
                    >
                      ✕
                    </button>
                  </div>
                ) : (
                  <div className={`w-16 h-16 rounded-2xl border-2 border-dashed flex items-center justify-center text-slate-400 shrink-0 ${
                    isDarkTheme ? 'bg-slate-900 border-slate-800' : 'bg-slate-50 border-slate-200'
                  }`}>
                    <ImageIcon className="w-6 h-6" />
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isCompressing}
                  className={`py-3 px-4 rounded-xl border text-xs font-semibold flex items-center space-x-2 rtl:space-x-reverse transition ${
                    isDarkTheme
                      ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                      : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-800'
                  }`}
                >
                  <Upload className="w-4 h-4 text-slate-400" />
                  <span>{isCompressing ? 'جاري الضغط...' : 'اختر صورة من جهازك'}</span>
                </button>
              </div>

              {logoStats && (
                <p className="text-[11px] text-emerald-500 font-bold">
                  تم ضغط الصورة بنسبة <strong>{logoStats.savingsPercent}%</strong> (الحجم: {logoStats.compressedSizeKB} KB)
                </p>
              )}
            </div>

            {/* 📸 Showcase Slider / Hero Banners Management */}
            <div className={`md:col-span-12 p-4 sm:p-5 rounded-2xl border space-y-4 transition-colors ${
              isDarkTheme ? 'bg-slate-950 border-slate-800' : isWarmTheme ? 'bg-white border-[#EFE6D8] shadow-sm' : 'bg-white border-slate-200 shadow-sm'
            }`}>
              <div className="flex items-center justify-between">
                <div>
                  <h4 className={`text-xs font-bold flex items-center space-x-1.5 rtl:space-x-reverse ${isDarkTheme ? 'text-slate-200' : 'text-slate-800'}`}>
                    <Sparkles className="w-4 h-4 text-amber-500" />
                    <span>معرض صور وسلايدر واجهة العميل (VIP Showcase Slider):</span>
                  </h4>
                  <p className={`text-[11px] mt-0.5 ${isDarkTheme ? 'text-slate-400' : 'text-slate-500'}`}>
                    أضف صور منتجاتك، عباراتك التسويقية، وشارات التميز لتظهر في السلايدر المتحرك أعلى شاشة العميل
                  </p>
                </div>
                <span className={`text-[11px] px-2.5 py-0.5 rounded-full border font-mono font-bold ${
                  isDarkTheme ? 'bg-slate-900 border-slate-800 text-slate-300' : 'bg-slate-100 border-slate-200 text-slate-700'
                }`}>
                  {sliderImages.length} شرائح
                </span>
              </div>

              {/* Current Slides List */}
              {sliderImages.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {sliderImages.map((slide, idx) => (
                    <div
                      key={slide.id || idx}
                      className="relative rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden flex flex-col justify-between p-3 group shadow-sm"
                    >
                      <div className="flex gap-3 items-center">
                        <img
                          src={slide.image_url}
                          alt="Slide preview"
                          className="w-14 h-16 rounded-xl object-cover border border-white/10 bg-slate-950 shrink-0"
                        />
                        <div className="space-y-1 overflow-hidden">
                          <div className="flex items-center gap-1">
                            <span className="text-xs font-bold text-white truncate block">
                              {slide.title || 'شريحة'}
                            </span>
                          </div>
                          {slide.badge_text && (
                            <span className="text-[9px] px-2 py-0.2 rounded-full bg-slate-800 text-slate-300 border border-slate-700 font-bold inline-block">
                              {slide.badge_text}
                            </span>
                          )}
                          {slide.quote && (
                            <p className="text-[10px] text-slate-400 line-clamp-1 italic">
                              "{slide.quote}"
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="mt-2 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[10px] text-slate-500">
                        <span>الشريحة #{idx + 1}</span>
                        <button
                          type="button"
                          onClick={() => handleDeleteSlide(idx)}
                          className="text-slate-400 hover:text-rose-400 flex items-center gap-0.5 font-medium transition"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>حذف</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Add New Slide Form Box */}
              <div className="p-3.5 rounded-xl bg-slate-900/90 border border-dashed border-slate-800 space-y-3">
                <span className="text-xs font-medium text-slate-300 block">
                  + إضافة شريحة جديدة إلى السلايدر:
                </span>

                <input
                  ref={slideFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleSlideFileChange}
                  className="hidden"
                />

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-8 flex items-center gap-2">
                    <input
                      type="text"
                      value={newSlideImageUrl}
                      onChange={(e) => setNewSlideImageUrl(e.target.value)}
                      placeholder="رابط الصورة أو ارفع من جهازك..."
                      className="flex-1 bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => slideFileInputRef.current?.click()}
                      disabled={isSlideCompressing}
                      className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold shrink-0 transition"
                    >
                      {isSlideCompressing ? 'ضغط...' : 'رفع صورة'}
                    </button>
                  </div>

                  <div className="sm:col-span-4">
                    <input
                      type="text"
                      value={newSlideBadge}
                      onChange={(e) => setNewSlideBadge(e.target.value)}
                      placeholder="شارة التميز (مثال: VIP)"
                      className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none"
                    />
                  </div>

                  <div className="sm:col-span-5">
                    <input
                      type="text"
                      value={newSlideTitle}
                      onChange={(e) => setNewSlideTitle(e.target.value)}
                      placeholder="عنوان الشريحة"
                      className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none"
                    />
                  </div>

                  <div className="sm:col-span-7">
                    <input
                      type="text"
                      value={newSlideQuote}
                      onChange={(e) => setNewSlideQuote(e.target.value)}
                      placeholder="عبارة تسويقية راقية..."
                      className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none"
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={handleAddSlide}
                    disabled={!newSlideImageUrl.trim()}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs transition border border-slate-700 disabled:opacity-40"
                  >
                    + إضافة الشريحة
                  </button>
                </div>
              </div>
            </div>

            <div className={`md:col-span-12 flex items-center justify-between pt-3 border-t ${
              isDarkTheme ? 'border-slate-800' : isWarmTheme ? 'border-[#EFE6D8]' : 'border-slate-200'
            }`}>
              <span className={`text-xs ${isDarkTheme ? 'text-slate-500' : 'text-slate-500'}`}>
                التغييرات تنعكس فوراً على شاشات الكاشير ومحفظة الزبائن
              </span>

              <button
                type="submit"
                disabled={updatingSettings || isCompressing}
                className="py-3 px-6 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm flex items-center space-x-2 rtl:space-x-reverse shadow-lg shadow-amber-500/25 transition disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{updatingSettings ? 'جاري الحفظ...' : 'حفظ هوية وإعدادات المتجر'}</span>
              </button>
            </div>
          </form>

          {settingsSavedMessage && (
            <div className={`p-3.5 rounded-2xl border text-xs font-semibold animate-fade-in flex items-center space-x-2 rtl:space-x-reverse ${
              isDarkTheme
                ? 'bg-slate-950 border-slate-800 text-slate-200'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800 shadow-sm'
            }`}>
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              <span>{settingsSavedMessage}</span>
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* 💳 2. SUB-SECTION: مركز إدارة المدفوعات والتحصيل (Unified Payments) */}
      {/* ======================================================== */}
      {settingsSection === 'payments' && !isPureLoyaltyMode && (
        <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/90 border border-slate-800 space-y-8 animate-fade-in shadow-xl">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
            <div className="flex items-center space-x-3.5 rtl:space-x-reverse">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shadow-sm">
                <CreditCard className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-black text-white">
                  مركز إدارة المدفوعات وطرق التحصيل (Omnichannel Payments)
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  تحكم مرن وشامل في قناتي الدفع: الدفع داخل التطبيق (عن بُعد) والدفع عند الكاشير (حضوري في الفرع)
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold font-mono ${
                onlinePaymentEnabled
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}>
                <span className={`w-2 h-2 rounded-full ${onlinePaymentEnabled ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />
                دفع التطبيق: {onlinePaymentEnabled ? 'مفعل ✅' : 'معطل ⏸️'}
              </span>

              <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold font-mono ${
                paymentConfig.softpos_enabled
                  ? 'bg-purple-500/15 border-purple-500/30 text-purple-300'
                  : 'bg-blue-500/15 border-blue-500/30 text-blue-300'
              }`}>
                <span className={`w-2 h-2 rounded-full ${paymentConfig.softpos_enabled ? 'bg-purple-400 animate-pulse' : 'bg-blue-400'}`} />
                كاشير: {paymentConfig.softpos_enabled ? 'تابلت SoftPOS باللمس 📲' : 'جهاز شبكة بنكي 💳'}
              </span>
            </div>
          </div>

          {/* 💡 Smart Educational Guide Card (دليل توضيحي بسيط يريح التاجر) */}
          <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 border border-slate-800/80 space-y-3">
            <div className="flex items-center gap-2 text-amber-400 text-xs font-black">
              <Sparkles className="w-4 h-4" />
              <span>دليلك السريع: كيف تعمل المدفوعات في منصة {getActiveTenantConfig().brandName}؟</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs leading-relaxed">
              <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-800/70 space-y-1">
                <div className="font-black text-emerald-400 flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>1. الدفع داخل التطبيق (عن بُعد):</span>
                </div>
                <p className="text-slate-400 text-[11px]">
                  للزبون الذي يتصفح ويطلب من جواله عبر Apple Pay أو بطاقة مدى. يتطلب بوابة دفع إلكتروني (مثل ميسر أو جيديا)، ويمكنك تفعيل البيئة التجريبية فوراً مجاناً.
                </p>
              </div>

              <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-800/70 space-y-1">
                <div className="font-black text-purple-400 flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5" />
                  <span>2. الدفع عند الكاشير (حضوري في المحل):</span>
                </div>
                <p className="text-slate-400 text-[11px]">
                  للزبون الواقف أمام المحاسب. يمكنك استخدام جهاز شبكة مدى العادي بدون أي اشتراكات، أو تفعيل خاصية SoftPOS لتحويل تابلت الكاشير نفسه لجهاز شبكة باللمس!
                </p>
              </div>
            </div>
            <p className="text-[10px] text-slate-500 pt-1">
              ✨ <strong>ملاحظة مريحة:</strong> كافة الخدمات اختيارية بالكامل؛ لن يُلزمك النظام بأي اشتراك أو رسوم إضافية ما لم ترغب بتفعيلها بنفسك.
            </p>
          </div>

          {/* ======================================================== */}
          {/* 📱 CHANNEL 1: الدفع الإلكتروني عبر التطبيق (Online In-App) */}
          {/* ======================================================== */}
          <div className="space-y-5 p-5 sm:p-6 rounded-2xl bg-slate-950/70 border border-slate-800">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-emerald-400" />
                  <h4 className="text-sm sm:text-base font-black text-white">
                    قناة الدفع الإلكتروني عبر التطبيق (Mada / Apple Pay / Visa)
                  </h4>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border ${
                    onlinePaymentEnabled
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                      : 'bg-slate-800 text-slate-400 border-slate-700'
                  }`}>
                    {onlinePaymentEnabled ? 'مفعل' : 'معطل'}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  تمكين عملائك من الدفع الفوري عند الطلب أو الحجز من جوالاتهم
                </p>
              </div>

              <button
                type="button"
                disabled={isSavingPaymentPolicy}
                onClick={() => {
                  const next = !onlinePaymentEnabled;
                  setOnlinePaymentEnabled(next);
                  const nextCfg: StorePaymentConfig = { ...paymentConfig, online_enabled: next };
                  setPaymentConfig(nextCfg);
                  handleInstantSavePaymentPolicy({ online_payment_enabled: next, payment_config: nextCfg });
                }}
                className={`relative inline-flex h-7 w-14 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  onlinePaymentEnabled ? 'bg-emerald-500' : 'bg-slate-800'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                    onlinePaymentEnabled ? 'translate-x-0' : '-translate-x-7'
                  }`}
                />
              </button>
            </div>

            {onlinePaymentEnabled && (
              <div className="space-y-5 animate-fade-in">
                {/* Provider Selection */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-300 block">
                    اختر مزود بوابة الدفع الإلكتروني لمتجرك:
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {[
                      {
                        id: 'sandbox' as const,
                        name: 'البيئة التجريبية (Sandbox)',
                        desc: 'مدمج ومجاني للاختبار الفوري دون اشتراك أو أوراق',
                        badge: 'جاهز فوراً ⚡',
                        badgeColor: 'text-amber-400 bg-amber-500/10 border-amber-500/30',
                      },
                      {
                        id: 'moyasar' as const,
                        name: 'ميسر (Moyasar)',
                        desc: 'الأسرع تفعيلاً لمدى وApple Pay بحسابك البنكي',
                        badge: 'معتمد من ساما 🇸🇦',
                        badgeColor: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
                      },
                      {
                        id: 'geidea' as const,
                        name: 'جيديا (Geidea E-Com)',
                        desc: 'حل موحد ممتاز للمتجر والكاشير معاً في حساب واحد',
                        badge: 'حل موحد 🔄',
                        badgeColor: 'text-purple-400 bg-purple-500/10 border-purple-500/30',
                      },
                      {
                        id: 'tap' as const,
                        name: 'تاب (Tap Payments)',
                        desc: 'بوابة إقليمية موثوقة تدعم بطاقات الخليج كافة',
                        badge: 'إقليمي 🌐',
                        badgeColor: 'text-blue-400 bg-blue-500/10 border-blue-500/30',
                      },
                    ].map((prov) => {
                      const isSelected = (paymentConfig.online_provider || 'sandbox') === prov.id;
                      return (
                        <div
                          key={prov.id}
                          onClick={() => {
                            const nextCfg: StorePaymentConfig = { ...paymentConfig, online_provider: prov.id };
                            setPaymentConfig(nextCfg);
                            handleInstantSavePaymentPolicy({ payment_config: nextCfg });
                          }}
                          className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
                            isSelected
                              ? 'bg-emerald-500/10 border-emerald-500 shadow-md ring-1 ring-emerald-500/40'
                              : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-black text-white">{prov.name}</span>
                              {isSelected && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                            </div>
                            <p className="text-[10px] text-slate-400 leading-relaxed mb-2">
                              {prov.desc}
                            </p>
                          </div>
                          <span className={`text-[9px] font-bold px-2 py-0.5 rounded-md border inline-block w-fit ${prov.badgeColor}`}>
                            {prov.badge}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Provider Settings / Key Input */}
                <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-white flex items-center gap-1.5">
                      <Key className="w-3.5 h-3.5 text-amber-400" />
                      <span>بيانات تشغيل بوابة {paymentConfig.online_provider === 'sandbox' ? 'البيئة التجريبية' : paymentConfig.online_provider === 'moyasar' ? 'ميسر Moyasar' : paymentConfig.online_provider === 'geidea' ? 'جيديا Geidea' : 'تاب Tap'}</span>
                    </span>

                    {/* Mode Toggle */}
                    <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 text-[11px] font-bold">
                      <button
                        type="button"
                        onClick={() => {
                          const nextCfg: StorePaymentConfig = { ...paymentConfig, online_mode: 'sandbox' };
                          setPaymentConfig(nextCfg);
                          handleInstantSavePaymentPolicy({ payment_config: nextCfg });
                        }}
                        className={`px-2.5 py-1 rounded-lg transition ${
                          paymentConfig.online_mode === 'sandbox'
                            ? 'bg-amber-500 text-black shadow-sm'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        تجريبي (Sandbox)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const nextCfg: StorePaymentConfig = { ...paymentConfig, online_mode: 'live' };
                          setPaymentConfig(nextCfg);
                          handleInstantSavePaymentPolicy({ payment_config: nextCfg });
                        }}
                        className={`px-2.5 py-1 rounded-lg transition ${
                          paymentConfig.online_mode === 'live'
                            ? 'bg-emerald-500 text-black shadow-sm'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        حي (Live الإنتاج)
                      </button>
                    </div>
                  </div>

                  {paymentConfig.online_provider === 'sandbox' ? (
                    <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>
                        البيئة التجريبية المدمجة جاهزة ونشطة الآن. يمكن لعملائك ولكم تجربة الدفع ببطاقات مدى وأبل باي تجريبية بدون أي تكاليف.
                      </span>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="text-[11px] text-slate-300 font-bold block mb-1">
                          المفتاح العام (Publishable / Public API Key):
                        </label>
                        <div className="relative">
                          <input
                            type={showPaymentPublicKey ? 'text' : 'password'}
                            placeholder="••••••••••••••••"
                            value={paymentConfig.online_public_key || ''}
                            onChange={(e) => {
                              const nextCfg: StorePaymentConfig = { ...paymentConfig, online_public_key: e.target.value };
                              setPaymentConfig(nextCfg);
                            }}
                            onBlur={() => handleInstantSavePaymentPolicy({ payment_config: paymentConfig })}
                            className="w-full bg-slate-950 border border-slate-700 focus:border-amber-400 rounded-xl pl-3 pr-9 py-2 text-xs font-mono text-white outline-none dir-ltr text-left"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPaymentPublicKey(!showPaymentPublicKey)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-amber-400 transition"
                            title={showPaymentPublicKey ? 'إخفاء المفتاح' : 'إظهار المفتاح'}
                          >
                            {showPaymentPublicKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="text-[11px] text-slate-300 font-bold block mb-1">
                          المفتاح السري / المرجع (Secret Key / Merchant ID):
                        </label>
                        <div className="relative">
                          <input
                            type={showPaymentSecretKey ? 'text' : 'password'}
                            placeholder="••••••••••••••••"
                            value={paymentConfig.online_secret_key || ''}
                            onChange={(e) => {
                              const nextCfg: StorePaymentConfig = { ...paymentConfig, online_secret_key: e.target.value };
                              setPaymentConfig(nextCfg);
                            }}
                            onBlur={() => handleInstantSavePaymentPolicy({ payment_config: paymentConfig })}
                            className="w-full bg-slate-950 border border-slate-700 focus:border-amber-400 rounded-xl pl-3 pr-9 py-2 text-xs font-mono text-white outline-none dir-ltr text-left"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPaymentSecretKey(!showPaymentSecretKey)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-amber-400 transition"
                            title={showPaymentSecretKey ? 'إخفاء المفتاح السري' : 'إظهار المفتاح السري'}
                          >
                            {showPaymentSecretKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Sub-Policy 1: الطلبات (Orders Payment Policy) */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs sm:text-sm font-black text-white flex items-center gap-2">
                      <ShoppingBag className="w-4 h-4 text-amber-400" />
                      <span>سياسة الدفع لطلبات المنيو (محلي، سفري، توصيل):</span>
                    </label>
                    <span className="text-[11px] text-slate-400">حفظ تلقائي فوري ⚡</span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {/* Option 1: Both */}
                    <div
                      onClick={() => {
                        setOrdersPaymentPolicy('both');
                        handleInstantSavePaymentPolicy({ orders_payment_policy: 'both' });
                      }}
                      className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
                        ordersPaymentPolicy === 'both'
                          ? 'bg-amber-500/10 border-amber-500/50 shadow-md ring-1 ring-amber-500/30'
                          : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-xs font-black text-white flex items-center gap-1.5">
                            <span>الخياران متاحان (مرن)</span>
                            <span className="text-[10px] text-amber-400 font-bold bg-amber-500/10 px-1.5 py-0.5 rounded">افتراضي</span>
                          </span>
                          {ordersPaymentPolicy === 'both' && <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />}
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed">
                          يمنح العميل حرية الاختيار بين الدفع أونلاين فوراً أو الدفع عند الاستلام/الكاشير.
                        </p>
                      </div>
                    </div>

                    {/* Option 2: Online Only */}
                    <div
                      onClick={() => {
                        setOrdersPaymentPolicy('online_only');
                        handleInstantSavePaymentPolicy({ orders_payment_policy: 'online_only' });
                      }}
                      className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
                        ordersPaymentPolicy === 'online_only'
                          ? 'bg-emerald-500/10 border-emerald-500/50 shadow-md ring-1 ring-emerald-500/30'
                          : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-xs font-black text-white flex items-center gap-1.5">
                            <span>دفع أونلاين إلزامي فقط 🔒</span>
                          </span>
                          {ordersPaymentPolicy === 'online_only' && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed">
                          لا يُقبل أي طلب إلا بعد سداد قيمته إلكترونياً بالكامل. يلغي خيار الدفع عند الاستلام.
                        </p>
                      </div>
                    </div>

                    {/* Option 3: Pay at store only */}
                    <div
                      onClick={() => {
                        setOrdersPaymentPolicy('pay_at_store_only');
                        handleInstantSavePaymentPolicy({ orders_payment_policy: 'pay_at_store_only' });
                      }}
                      className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
                        ordersPaymentPolicy === 'pay_at_store_only'
                          ? 'bg-blue-500/10 border-blue-500/50 shadow-md ring-1 ring-blue-500/30'
                          : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-xs font-black text-white flex items-center gap-1.5">
                            <span>دفع عند الاستلام / في الفرع فقط 💵</span>
                          </span>
                          {ordersPaymentPolicy === 'pay_at_store_only' && <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0" />}
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed">
                          يتم تجهيز الطلب ويسدد العميل نقداً أو بجهاز مدى في الفرع مباشرة.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Sub-Policy 2: الحجوزات والمواعيد (Bookings Payment Policy) */}
                <div className="space-y-3 pt-3 border-t border-slate-800">
                  <div className="flex items-center justify-between">
                    <label className="text-xs sm:text-sm font-black text-white flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-purple-400" />
                      <span>سياسة الدفع لحجوزات الخدمات والمواعيد:</span>
                    </label>
                    <span className="text-[11px] text-slate-400">حفظ تلقائي فوري ⚡</span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {/* Option 1: Both */}
                    <div
                      onClick={() => {
                        setBookingsPaymentPolicy('both');
                        handleInstantSavePaymentPolicy({ bookings_payment_policy: 'both' });
                      }}
                      className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
                        bookingsPaymentPolicy === 'both'
                          ? 'bg-purple-500/10 border-purple-500/50 shadow-md ring-1 ring-purple-500/30'
                          : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-xs font-black text-white flex items-center gap-1.5">
                            <span>الخياران متاحان (مرن)</span>
                            <span className="text-[10px] text-purple-400 font-bold bg-purple-500/10 px-1.5 py-0.5 rounded">افتراضي</span>
                          </span>
                          {bookingsPaymentPolicy === 'both' && <CheckCircle2 className="w-4 h-4 text-purple-400 shrink-0" />}
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed">
                          يمكن للعميل تأكيد الحجز فوراً مع خيار الدفع أونلاين أو الدفع عند الحضور في الموعد.
                        </p>
                      </div>
                    </div>

                    {/* Option 2: Online Only */}
                    <div
                      onClick={() => {
                        setBookingsPaymentPolicy('online_only');
                        handleInstantSavePaymentPolicy({ bookings_payment_policy: 'online_only' });
                      }}
                      className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
                        bookingsPaymentPolicy === 'online_only'
                          ? 'bg-emerald-500/10 border-emerald-500/50 shadow-md ring-1 ring-emerald-500/30'
                          : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-xs font-black text-white flex items-center gap-1.5">
                            <span>دفع أونلاين إلزامي لتأكيد الحجز 🔒</span>
                          </span>
                          {bookingsPaymentPolicy === 'online_only' && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed">
                          حجز الموعد يتطلب السداد مقدماً عبر المتجر لتثبيت وتأكيد الحجز ومنع التغيب.
                        </p>
                      </div>
                    </div>

                    {/* Option 3: Pay at store only */}
                    <div
                      onClick={() => {
                        setBookingsPaymentPolicy('pay_at_store_only');
                        handleInstantSavePaymentPolicy({ bookings_payment_policy: 'pay_at_store_only' });
                      }}
                      className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
                        bookingsPaymentPolicy === 'pay_at_store_only'
                          ? 'bg-blue-500/10 border-blue-500/50 shadow-md ring-1 ring-blue-500/30'
                          : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-xs font-black text-white flex items-center gap-1.5">
                            <span>الدفع عند الحضور في الموعد فقط 💵</span>
                          </span>
                          {bookingsPaymentPolicy === 'pay_at_store_only' && <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0" />}
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed">
                          يتم تثبيت الحجز ويسدد العميل تكلفة الخدمة عند الحضور في الفرع نقداً أو مدى.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* ======================================================== */}
          {/* 📟 CHANNEL 2: الدفع الحضوري عند الكاشير (In-Store & SoftPOS) */}
          {/* ======================================================== */}
          <div className="space-y-5 p-5 sm:p-6 rounded-2xl bg-slate-950/70 border border-slate-800">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Tablet className="w-5 h-5 text-purple-400" />
                  <h4 className="text-sm sm:text-base font-black text-white">
                    قناة الدفع الحضوري عند الكاشير (In-Store POS & SoftPOS)
                  </h4>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border ${
                    paymentConfig.softpos_enabled
                      ? 'bg-purple-500/20 text-purple-300 border-purple-500/30'
                      : 'bg-blue-500/20 text-blue-300 border-blue-500/30'
                  }`}>
                    {paymentConfig.softpos_enabled ? 'SoftPOS مفعل' : 'شبكة بنكية خارجية'}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  حدد كيف يقوم الكاشير بتحصيل مبالغ الشبكة من الزبائن في الفرع
                </p>
              </div>

              {/* Quick SoftPOS Test Button */}
              {paymentConfig.softpos_enabled && (
                <button
                  type="button"
                  onClick={() => {
                    setSoftposTestStatus('idle');
                    setSoftposAuthCode(null);
                    setSoftposTestModalOpen(true);
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/40 text-purple-300 text-xs font-bold transition flex items-center gap-1.5 self-start sm:self-auto"
                >
                  <Radio className="w-3.5 h-3.5 animate-pulse text-purple-400" />
                  <span>محاكاة تجربة اللمس (NFC Tap) 📲</span>
                </button>
              )}
            </div>

            {/* Mode Cards: External Terminal vs SoftPOS */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Option A: Traditional External POS */}
              <div
                onClick={() => {
                  const nextCfg: StorePaymentConfig = { ...paymentConfig, softpos_enabled: false };
                  setPaymentConfig(nextCfg);
                  handleInstantSavePaymentPolicy({ payment_config: nextCfg });
                }}
                className={`p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
                  !paymentConfig.softpos_enabled
                    ? 'bg-blue-500/10 border-blue-500 shadow-md ring-1 ring-blue-500/40'
                    : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-blue-400" />
                      <span className="text-xs font-black text-white">جهاز شبكة بنكي خارجي (التقليدي)</span>
                    </div>
                    {!paymentConfig.softpos_enabled && <CheckCircle2 className="w-4 h-4 text-blue-400" />}
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed mb-3">
                    استخدم جهاز مدى البنكي العادي الممنوح لك من بنكك (بدون أي رسوم أو إعدادات برمجية إضافية). يقوم الكاشير بتمرير البطاقة على جهاز البنك واعتماد الفاتورة فوراً.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-[10px] text-blue-300 font-bold bg-blue-500/10 border border-blue-500/20 px-2.5 py-1 rounded-lg w-fit">
                  <span>✓ بدون اشتراك</span>
                  <span>•</span>
                  <span>✓ أسهل خيار للبدء</span>
                </div>
              </div>

              {/* Option B: SoftPOS Tap-to-Phone */}
              <div
                onClick={() => {
                  const nextCfg: StorePaymentConfig = { ...paymentConfig, softpos_enabled: true };
                  setPaymentConfig(nextCfg);
                  handleInstantSavePaymentPolicy({ payment_config: nextCfg });
                }}
                className={`p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
                  paymentConfig.softpos_enabled
                    ? 'bg-purple-500/10 border-purple-500 shadow-md ring-1 ring-purple-500/40'
                    : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <Tablet className="w-4 h-4 text-purple-400" />
                      <span className="text-xs font-black text-white">تحويل التابلت لشبكة SoftPOS (Tap-to-Phone)</span>
                    </div>
                    {paymentConfig.softpos_enabled && <CheckCircle2 className="w-4 h-4 text-purple-400" />}
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed mb-3">
                    استغنِ عن جهاز الشبكة المنفصل! حوّل تابلت الكاشير العامل بنظام أندرويد إلى جهاز شبكة يستقبل لمس بطاقات مدى وأبل باي عبر شريحة الـ NFC بظهر الجهاز مباشرة.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-[10px] text-purple-300 font-bold bg-purple-500/10 border border-purple-500/20 px-2.5 py-1 rounded-lg w-fit">
                  <span>⚡ بدون أجهزة إضافية</span>
                  <span>•</span>
                  <span>معتمد من ساما ومدى 🇸🇦</span>
                </div>
              </div>
            </div>

            {/* SoftPOS Configuration Drawer (Shown when SoftPOS enabled) */}
            {paymentConfig.softpos_enabled && (
              <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-4 animate-fade-in">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <span className="text-xs font-black text-white flex items-center gap-1.5">
                    <Radio className="w-4 h-4 text-purple-400" />
                    <span>إعدادات مزود خدمة SoftPOS للتابلت:</span>
                  </span>

                  <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => {
                        const nextCfg: StorePaymentConfig = { ...paymentConfig, softpos_mode: 'sandbox' };
                        setPaymentConfig(nextCfg);
                        handleInstantSavePaymentPolicy({ payment_config: nextCfg });
                      }}
                      className={`px-2.5 py-1 rounded-lg transition ${
                        paymentConfig.softpos_mode === 'sandbox'
                          ? 'bg-amber-500 text-black shadow-sm'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      تجريبي (Sandbox)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nextCfg: StorePaymentConfig = { ...paymentConfig, softpos_mode: 'live' };
                        setPaymentConfig(nextCfg);
                        handleInstantSavePaymentPolicy({ payment_config: nextCfg });
                      }}
                      className={`px-2.5 py-1 rounded-lg transition ${
                        paymentConfig.softpos_mode === 'live'
                          ? 'bg-purple-500 text-white shadow-sm'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      حي (Live إنتاج)
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Nearpay */}
                  <div
                    onClick={() => {
                      const nextCfg: StorePaymentConfig = { ...paymentConfig, softpos_provider: 'nearpay' };
                      setPaymentConfig(nextCfg);
                      handleInstantSavePaymentPolicy({ payment_config: nextCfg });
                    }}
                    className={`p-3 rounded-xl border cursor-pointer transition ${
                      paymentConfig.softpos_provider === 'nearpay'
                        ? 'bg-purple-500/15 border-purple-500 text-purple-200'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-black">نيرباي (Nearpay SDK)</span>
                      {paymentConfig.softpos_provider === 'nearpay' && <CheckCircle2 className="w-3.5 h-3.5 text-purple-400" />}
                    </div>
                    <p className="text-[10px] text-slate-400 leading-relaxed">
                      الرائد والأكثر انتشاراً في السعودية للدفع عبر التابلت بنقرة واحدة
                    </p>
                  </div>

                  {/* Geidea Tap on Phone */}
                  <div
                    onClick={() => {
                      const nextCfg: StorePaymentConfig = { ...paymentConfig, softpos_provider: 'geidea' };
                      setPaymentConfig(nextCfg);
                      handleInstantSavePaymentPolicy({ payment_config: nextCfg });
                    }}
                    className={`p-3 rounded-xl border cursor-pointer transition ${
                      paymentConfig.softpos_provider === 'geidea'
                        ? 'bg-purple-500/15 border-purple-500 text-purple-200'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-black">جيديا (Geidea Tap-on-Phone)</span>
                      {paymentConfig.softpos_provider === 'geidea' && <CheckCircle2 className="w-3.5 h-3.5 text-purple-400" />}
                    </div>
                    <p className="text-[10px] text-slate-400 leading-relaxed">
                      يسمح لك باستخدام حسابك التجاري في جيديا للمتجر والتابلت معاً
                    </p>
                  </div>
                </div>

                {/* API Key / Terminal ID Input */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="text-[11px] text-slate-300 font-bold block mb-1">
                      مفتاح التطبيق للتابلت (App / Client Key):
                    </label>
                    <div className="relative">
                      <input
                        type={showSoftposApiKey ? 'text' : 'password'}
                        placeholder="••••••••••••••••"
                        value={paymentConfig.softpos_api_key || ''}
                        onChange={(e) => {
                          const nextCfg: StorePaymentConfig = { ...paymentConfig, softpos_api_key: e.target.value };
                          setPaymentConfig(nextCfg);
                        }}
                        onBlur={() => handleInstantSavePaymentPolicy({ payment_config: paymentConfig })}
                        className="w-full bg-slate-950 border border-slate-700 focus:border-purple-400 rounded-xl pl-3 pr-9 py-2 text-xs font-mono text-white outline-none dir-ltr text-left"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSoftposApiKey(!showSoftposApiKey)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-purple-400 transition"
                        title={showSoftposApiKey ? 'إخفاء المفتاح' : 'إظهار المفتاح'}
                      >
                        {showSoftposApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-300 font-bold block mb-1">
                      معرّف نقطة البيع (Terminal ID):
                    </label>
                    <input
                      type="text"
                      placeholder="مثال: TID-BRANCH-01"
                      value={paymentConfig.softpos_terminal_id || ''}
                      onChange={(e) => {
                        const nextCfg: StorePaymentConfig = { ...paymentConfig, softpos_terminal_id: e.target.value };
                        setPaymentConfig(nextCfg);
                      }}
                      onBlur={() => handleInstantSavePaymentPolicy({ payment_config: paymentConfig })}
                      className="w-full bg-slate-950 border border-slate-700 focus:border-purple-400 rounded-xl px-3 py-2 text-xs font-mono text-white outline-none dir-ltr text-left"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* ======================================================== */}
          {/* 💡 FAQ: إجابات سريعة تريح التاجر (Smart Merchant FAQ) */}
          {/* ======================================================== */}
          <div className="p-4 sm:p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="flex items-center gap-2 text-amber-400 text-xs font-black">
              <HelpCircle className="w-4 h-4" />
              <span>أسئلة شائعة تهمك حول المدفوعات والاشتراكات:</span>
            </div>

            <div className="space-y-2.5 text-xs text-slate-300">
              <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800/80 space-y-1">
                <span className="font-bold text-white block">س: هل أنا ملزم بالاشتراك في بوابات الدفع الإلكتروني أو الـ SoftPOS؟</span>
                <p className="text-slate-400 text-[11px] leading-relaxed">
                  ج: أبداً! يمكنك تشغيل متجرك وفروعك مجاناً وبأبسط الطرق بالاعتماد على الدفع النقدي (كاش) وجهاز الشبكة العادي الممنوح لك من بنكك، دون أي رسوم اشتراك إضافية.
                </p>
              </div>

              <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800/80 space-y-1">
                <span className="font-bold text-white block">س: هل يمكنني التعامل مع مزود خدمة واحد للمتجر والكاشير معاً؟</span>
                <p className="text-slate-400 text-[11px] leading-relaxed">
                  ج: نعم، شركة مثل <strong>جيديا (Geidea)</strong> تتيح لك فتح حساب واحد يغطي بوابة الدفع للمتجر وخدمة Tap-on-Phone للتابلت، وتودع كافة المبيعات في نفس الحساب البنكي. كما يمكنك اختيار <strong>ميسر (Moyasar)</strong> للتطبيق و<strong>نيرباي (Nearpay)</strong> للتابلت وكلاهما يحوّل المبالغ مباشرة لنفس آيبانك.
                </p>
              </div>

              <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800/80 space-y-1">
                <span className="font-bold text-white block">س: أين تذهب مبالغ المبيعات التي يدفعها العملاء؟</span>
                <p className="text-slate-400 text-[11px] leading-relaxed">
                  ج: كافة بوابات الدفع وخدمات الـ SoftPOS السعودية المعتمدة من البنك المركزي (ساما) تقوم بإيداع المبالغ مباشرة في حسابك التجاري البنكي (الآيبان) بشكل دوري وتلقائي.
                </p>
              </div>
            </div>
          </div>

          {/* Status footer */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-4 border-t border-slate-800">
            <span className="text-xs text-slate-400 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>تنعكس إعدادات الدفع فوراً على تطبيق العميل وشاشة الكاشير</span>
            </span>
            {paymentPolicyStatus && (
              <span className="text-xs font-mono font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 rounded-xl">
                {paymentPolicyStatus}
              </span>
            )}
          </div>

          {/* 📲 Modal: محاكاة تجربة SoftPOS Tap-to-Phone التفاعلية */}
          {softposTestModalOpen && (
            <div className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center p-3 sm:p-4 animate-fade-in" dir="rtl">
              <div className="bg-slate-900 border-2 border-purple-500/40 rounded-3xl p-5 sm:p-6 w-full max-w-md max-h-[88dvh] overflow-y-auto shadow-2xl relative space-y-5 text-center">
                <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                  <div className="flex items-center gap-2">
                    <Radio className="w-5 h-5 text-purple-400" />
                    <h3 className="text-base font-black text-white">محاكاة الدفع باللمس (SoftPOS NFC)</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSoftposTestModalOpen(false)}
                    className="text-slate-400 hover:text-white text-sm"
                  >
                    ✕
                  </button>
                </div>

                {/* Radar Contactless Waves Visual */}
                <div className="py-4 relative flex flex-col items-center justify-center">
                  <div className="relative w-32 h-32 flex items-center justify-center">
                    <div className="absolute inset-0 rounded-full border-2 border-purple-500/20 animate-ping" />
                    <div className="absolute inset-2 rounded-full border-2 border-purple-500/40 animate-pulse" />
                    <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-purple-600 to-indigo-600 flex items-center justify-center text-white shadow-xl shadow-purple-500/30">
                      <Radio className="w-10 h-10" />
                    </div>
                  </div>

                  <div className="mt-4 space-y-1">
                    <p className="text-sm font-black text-white">
                      {softposTestStatus === 'idle' && 'قرّب البطاقة أو الجوال من شريحة الـ NFC 💳'}
                      {softposTestStatus === 'scanning' && 'جاري قراءة البطاقة... 📡'}
                      {softposTestStatus === 'processing' && 'جاري معالجة العملية مع شبكة مدى... ⏳'}
                      {softposTestStatus === 'approved' && 'تمت العملية بنجاح! مسدد ومقبول ✅'}
                    </p>
                    <p className="text-xs text-slate-400">
                      المبلغ المطلوب في الاختبار: <span className="font-mono text-purple-300 font-bold">150.00 ﷼</span>
                    </p>
                  </div>
                </div>

                {/* Result Display */}
                {softposTestStatus === 'approved' && softposAuthCode && (
                  <div className="p-4 rounded-2xl bg-emerald-950/60 border border-emerald-500/40 space-y-2 animate-fade-in text-center">
                    <div className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto text-xl border border-emerald-500/30">
                      ✓
                    </div>
                    <div className="text-emerald-400 font-black text-sm">
                      تم تفويض عملية مدى (MADA APPROVED)
                    </div>
                    <p className="text-xs font-mono text-emerald-200">
                      رقم التفويض: <strong className="text-white">{softposAuthCode}</strong>
                    </p>
                    <div className="flex justify-center gap-2 pt-1">
                      <span className="text-[10px] bg-slate-900 px-2 py-0.5 rounded text-slate-300 font-mono">EMV Contactless</span>
                      <span className="text-[10px] bg-slate-900 px-2 py-0.5 rounded text-emerald-300 font-mono">Mada Debit</span>
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div className="space-y-2 pt-2">
                  {softposTestStatus !== 'approved' ? (
                    <button
                      type="button"
                      disabled={softposTestStatus !== 'idle'}
                      onClick={() => {
                        setSoftposTestStatus('scanning');
                        playBeepSound();
                        setTimeout(() => {
                          setSoftposTestStatus('processing');
                          setTimeout(() => {
                            playBeepSound();
                            setSoftposAuthCode(`AUTH-MADA-${Math.floor(100000 + Math.random() * 900000)}`);
                            setSoftposTestStatus('approved');
                          }, 900);
                        }, 700);
                      }}
                      className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-purple-600 via-indigo-600 to-purple-500 hover:from-purple-500 hover:to-indigo-500 text-white font-black text-sm transition shadow-lg shadow-purple-500/25 active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                      <Radio className="w-4 h-4" />
                      <span>
                        {softposTestStatus === 'idle'
                          ? 'محاكاة لمس بطاقة مدى الآن (Tap Card)'
                          : 'جاري قراءة وتفويض مدى...'}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSoftposTestStatus('idle');
                        setSoftposAuthCode(null);
                      }}
                      className="w-full py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs transition"
                    >
                      إعادة الاختبار 🔄
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setSoftposTestModalOpen(false)}
                    className="w-full py-2.5 text-xs text-slate-400 hover:text-white"
                  >
                    إغلاق النافذة
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* 📱 3. SUB-SECTION: بطاقة Apple Wallet & Google Wallet      */}
      {/* ======================================================== */}
      {settingsSection === 'wallet_passes' && (() => {
        const registeredDevices = WalletPassService.getStoreRegistrations(store.id);
        const currentMode = currentWalletConfig.loyalty_mode || 'points';

        return (
          <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/90 border border-slate-800 space-y-6 animate-fade-in shadow-xl">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-800">
              <div className="flex items-center space-x-3.5 rtl:space-x-reverse">
                <div className="w-12 h-12 rounded-2xl bg-teal-500/10 border border-teal-500/30 flex items-center justify-center text-teal-400 shadow-sm shrink-0">
                  <Smartphone className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base sm:text-lg font-black text-white">
                      بطاقات المحفظة الرقمية (Apple & Google Wallet)
                    </h3>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold">
                      منظومة موحدة ⚡
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    تم توحيد بطاقات المحفظة ومحركات الألعاب التفاعلية بالكامل ضمن قسم برنامج الولاء والمكافآت لضمان المزامنة الفورية دون ازدواجية.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 self-start sm:self-auto">
                <span className="text-[11px] font-mono text-slate-400 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-800">
                  الأجهزة المسجلة: <strong className="text-emerald-400">{registeredDevices.length}</strong> جهاز
                </span>
              </div>
            </div>

            {/* Redirect / Quick Action Card */}
            <div className="p-6 rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 border border-teal-500/30 relative overflow-hidden space-y-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black text-amber-300 bg-amber-500/10 border border-amber-500/20 px-2.5 py-1 rounded-lg">
                      النمط الفعّال حالياً: {currentMode === 'stamps' ? 'بطاقة الأختام التراكمية ☕' : currentMode === 'cashback' ? 'الرصيد المشحون مسبقاً 💳' : 'نقاط ومكافآت الاسترداد ⭐'}
                    </span>
                  </div>
                  <h4 className="text-base font-black text-white">
                    إدارة هوية البطاقة، شاشة القفل، ومحركات الألعاب من مكان واحد
                  </h4>
                  <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
                    لتخصيص تصميم البطاقة الرقمية، شكل الأختام، شاشة القفل عند الاقتراب من الفرع (Geofence)، وألعاب الحظ (العجلة والكشط)، انتقل مباشرة إلى قسم برنامج الولاء والمكافآت.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('loyalty');
                      setLoyaltySection(currentMode === 'stamps' ? 'stamps_card' : 'perks');
                      window.scrollTo({ top: 150, behavior: 'smooth' });
                    }}
                    className="px-6 py-3 rounded-xl bg-gradient-to-r from-teal-500 to-emerald-600 hover:from-teal-400 hover:to-emerald-500 text-slate-950 font-black text-xs shadow-lg shadow-teal-500/20 flex items-center justify-center gap-2 transition"
                  >
                    <Gift className="w-4 h-4" />
                    <span>الانتقال لبرنامج الولاء والبطاقة الرقمية ⚡</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const demoCustomer: Customer = {
                        id: 'demo_cust_1',
                        store_id: store.id,
                        phone: '0500000000',
                        name: 'عميل تجريبي',
                        wallet_balance: currentMode === 'stamps' ? 4 : 120,
                        lifetime_xp: currentMode === 'stamps' ? 4 : 120,
                        last_visit_date: new Date().toISOString(),
                      };
                      WalletPassService.downloadPassFile(store, demoCustomer, null, branches);
                      confetti({
                        particleCount: 80,
                        spread: 60,
                        origin: { y: 0.7 },
                      });
                    }}
                    className="px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 hover:border-slate-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition"
                  >
                    <Download className="w-4 h-4 text-amber-400" />
                    <span>تحميل واختبار البطاقة (.pkpass)</span>
                  </button>
                </div>
              </div>

              {/* Status summary */}
              <div className="pt-4 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-400">
                <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-center gap-2.5">
                  <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>تحديث تلقائي فوري على أجهزة العملاء عبر Push</span>
                </div>
                <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-center gap-2.5">
                  <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>متوافق كلياً مع Apple Wallet و Google Wallet</span>
                </div>
                <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-center gap-2.5">
                  <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>مستشعر جغرافي يظهر البطاقة عند الاقتراب من الفرع</span>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ======================================================== */}
      {/* 🛡️ 4. SUB-SECTION: الأمان والـ PIN ونقاط الولاء (Security) */}
      {/* ======================================================== */}
      {settingsSection === 'security' && (
        <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/90 border border-slate-800 space-y-6 animate-fade-in shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
            <div className="flex items-center space-x-3.5 rtl:space-x-reverse">
              <div className="w-12 h-12 rounded-2xl bg-purple-500/10 border border-purple-500/30 flex items-center justify-center text-purple-400 shadow-sm">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-black text-white">
                  الأمان والـ PIN وصلاحيات المدير ونقاط الولاء
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  إدارة رمز الدخول السري للمدير PIN، سقف فواتير الكاشير، رقم جوال الإدارة المعتمد، ونظام نقاط الولاء
                </p>
              </div>
            </div>

            <div className="px-3.5 py-1.5 rounded-xl bg-purple-500/15 border border-purple-500/30 text-purple-300 text-xs font-bold font-mono">
              حماية متقدمة 🔒
            </div>
          </div>

          {/* 🔐 بطاقة تحديث بيانات دخول المدير العام (رقم الجوال والرمز السري PIN) */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setCredError(null);
              setCredSuccess(null);

              const cleanPhone = credPhone.trim();
              const normNewPhone = cleanPhone.replace(/\D/g, '');
              const normCurPhone = String(store.manager_contact || '').replace(/\D/g, '');
              const phoneChanged = normNewPhone !== normCurPhone;
              const cleanNewPin = credNewPin.trim();
              const pinChanged = cleanNewPin.length > 0;

              if (!cleanPhone || normNewPhone.length < 8) {
                setCredError('يرجى إدخال رقم جوال صحيح لمدير المتجر.');
                return;
              }
              if (pinChanged && !/^[0-9]{4,6}$/.test(cleanNewPin)) {
                setCredError('الرمز السري الجديد (PIN) يجب أن يتكون من 4 إلى 6 أرقام فقط.');
                return;
              }
              if (pinChanged && cleanNewPin !== credConfirmPin.trim()) {
                setCredError('الرمز السري الجديد وتأكيده غير متطابقين.');
                return;
              }
              if ((phoneChanged || pinChanged) && !credCurrentPin.trim()) {
                setCredError('يرجى إدخال الرمز السري الحالي (PIN) لتأكيد تغيير رقم الجوال أو الرمز السري.');
                return;
              }

              setIsSavingCreds(true);
              try {
                const res = await LoyaltyService.updateStoreManagerCredentialsSecure(store.id, {
                  manager_name: managerName.trim() || store.manager_name || undefined,
                  manager_contact: cleanPhone,
                  current_pin: credCurrentPin.trim() || undefined,
                  new_pin: pinChanged ? cleanNewPin : undefined,
                });

                setStore((prev) => ({
                  ...prev,
                  ...res.store,
                  manager_name: res.store.manager_name,
                  manager_contact: res.store.manager_contact,
                }));
                setManagerName(res.store.manager_name || managerName);
                setManagerContact(res.store.manager_contact || cleanPhone);
                setCredPhone(res.store.manager_contact || cleanPhone);
                setCredCurrentPin('');
                setCredNewPin('');
                setCredConfirmPin('');

                const freshStaff = await LoyaltyService.getStoreStaff(store.id);
                setStaffList(freshStaff);

                setCredSuccess(
                  res.phone_changed && res.pin_changed
                    ? 'تم تحديث رقم الجوال والرمز السري للمدير وإلغاء الجلسات القديمة بنجاح ✅'
                    : res.phone_changed
                    ? 'تم تحديث رقم جوال المدير وإلغاء الدخول بالرقم القديم بنجاح ✅'
                    : res.pin_changed
                    ? 'تم تحديث الرمز السري (PIN) للمدير بنجاح ✅'
                    : 'تم حفظ بيانات المدير بنجاح ✅'
                );
                setTimeout(() => setCredSuccess(null), 5000);
              } catch (err: any) {
                setCredError(err?.message || 'تعذر تحديث بيانات دخول المدير');
              } finally {
                setIsSavingCreds(false);
              }
            }}
            className="p-5 rounded-2xl bg-slate-950/90 border border-purple-500/30 space-y-4"
          >
            <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-slate-800/80">
              <div>
                <h4 className="text-sm font-black text-white flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-amber-400" />
                  <span>بيانات دخول المدير العام (الجوال والرمز السري PIN)</span>
                </h4>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  عند تغيير رقم الجوال أو الرمز السري، يتوقف الدخول بالبيانات القديمة فوراً وتنحدث البيانات في لوحة الوكيل والمالك مباشرة.
                </p>
              </div>
              <span className="text-[10px] px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 font-bold">
                مزامنة سحابية فورية 🔒
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-purple-400" />
                  <span>اسم المدير العام / المسؤول:</span>
                </label>
                <input
                  type="text"
                  value={managerName}
                  onChange={(e) => setManagerName(e.target.value)}
                  placeholder="اسم مدير المتجر"
                  className="w-full bg-slate-900 border border-slate-800 focus:border-purple-400 rounded-2xl px-4 py-2.5 text-sm font-bold text-white outline-none transition"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-amber-400" />
                  <span>رقم جوال المدير (لتسجيل الدخول والتواصل):</span>
                </label>
                <input
                  type="text"
                  value={credPhone}
                  onChange={(e) => setCredPhone(e.target.value)}
                  placeholder="0555XXXXXX"
                  dir="ltr"
                  className="w-full bg-slate-900 border border-slate-800 focus:border-amber-400 rounded-2xl px-4 py-2.5 text-sm font-mono font-bold text-amber-300 outline-none transition"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-rose-400" />
                  <span>الرمز السري الحالي (PIN) — للتأكيد:</span>
                </label>
                <div className="relative">
                  <input
                    type={showCredCurrentPin ? 'text' : 'password'}
                    inputMode="numeric"
                    maxLength={6}
                    value={credCurrentPin}
                    onChange={(e) => setCredCurrentPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="مطلوب عند تغيير الجوال أو الرمز"
                    className="w-full bg-slate-900 border border-slate-800 focus:border-rose-400 rounded-2xl pl-10 pr-4 py-2.5 text-sm font-mono font-bold text-white outline-none transition tracking-widest text-center"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCredCurrentPin(!showCredCurrentPin)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-rose-300 transition"
                    title={showCredCurrentPin ? 'إخفاء الرمز' : 'إظهار الرمز'}
                  >
                    {showCredCurrentPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-300 block">
                    الرمز السري الجديد (اختياري):
                  </label>
                  <div className="relative">
                    <input
                      type={showCredNewPin ? 'text' : 'password'}
                      inputMode="numeric"
                      maxLength={6}
                      value={credNewPin}
                      onChange={(e) => setCredNewPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="••••"
                      className="w-full bg-slate-900 border border-slate-800 focus:border-amber-400 rounded-2xl pl-9 pr-3 py-2.5 text-sm font-mono font-bold text-white outline-none transition tracking-widest text-center"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCredNewPin(!showCredNewPin)}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-amber-300 transition"
                      title={showCredNewPin ? 'إخفاء الرمز' : 'إظهار الرمز'}
                    >
                      {showCredNewPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-300 block">
                    تأكيد الرمز الجديد:
                  </label>
                  <div className="relative">
                    <input
                      type={showCredConfirmPin ? 'text' : 'password'}
                      inputMode="numeric"
                      maxLength={6}
                      value={credConfirmPin}
                      onChange={(e) => setCredConfirmPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="••••"
                      className="w-full bg-slate-900 border border-slate-800 focus:border-amber-400 rounded-2xl pl-9 pr-3 py-2.5 text-sm font-mono font-bold text-white outline-none transition tracking-widest text-center"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCredConfirmPin(!showCredConfirmPin)}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-amber-300 transition"
                      title={showCredConfirmPin ? 'إخفاء الرمز' : 'إظهار الرمز'}
                    >
                      {showCredConfirmPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {credError && (
              <div className="p-3 rounded-2xl bg-rose-950/90 border border-rose-500/50 text-rose-200 text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{credError}</span>
              </div>
            )}

            {credSuccess && (
              <div className="p-3 rounded-2xl bg-emerald-950/90 border border-emerald-500/50 text-emerald-200 text-xs font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{credSuccess}</span>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isSavingCreds}
                className="py-2.5 px-5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center gap-2 shadow-md transition disabled:opacity-50"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{isSavingCreds ? 'جاري التحقق والحفظ...' : 'حفظ وتحديث بيانات الدخول 🔒'}</span>
              </button>
            </div>
          </form>

          <form onSubmit={handleSaveLoyaltySettings} className="grid grid-cols-1 md:grid-cols-12 gap-6">
            {/* Max Cashier Invoice Amount */}
            <div className="md:col-span-12 space-y-1.5">
              <label className="text-xs font-bold text-slate-300 block flex items-center gap-1.5">
                <Coins className="w-3.5 h-3.5 text-emerald-400" />
                <span>سقف فاتورة الكاشير بالريال (Max Invoice SAR):</span>
              </label>
              <input
                type="number"
                min={1}
                value={maxCashierInvoiceAmount}
                onChange={(e) => setMaxCashierInvoiceAmount(e.target.value === '' ? '' : Number(e.target.value))}
                placeholder="500"
                className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-400 rounded-2xl px-4 py-3 text-sm font-mono font-bold text-white outline-none transition"
              />
              <p className="text-[10px] text-slate-500">
                الحد الأقصى المسموح لموظفي الكاشير بإدخاله في الفاتورة الواحدة لمنع التلاعب وتجاوز الصلاحيات.
              </p>
            </div>

            {/* تم نقل معدل نقاط الولاء والهدية الترحيبية لقسم برنامج الولاء الموحد تفادياً للتشتت */}
            <div className="md:col-span-12 p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-300 flex items-center justify-between">
              <span className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400" />
                <span>إعدادات معدل احتساب النقاط والهدية الترحيبية للزبائن الجدد أصبحت موحدة داخل قسم: <strong>«برنامج الولاء والمكافآت»</strong>.</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('loyalty');
                  setLoyaltySection('hub');
                }}
                className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[11px] transition"
              >
                انتقال لبرنامج الولاء ⬅️
              </button>
            </div>

            {/* Submit button */}
            <div className="md:col-span-12 flex items-center justify-between pt-3 border-t border-slate-800">
              <span className="text-xs text-slate-500">
                يتم تطبيق سقف الفاتورة فوراً على شاشات الكاشير
              </span>

              <button
                type="submit"
                disabled={updatingSettings}
                className="py-3 px-6 rounded-2xl bg-purple-600 hover:bg-purple-500 text-white font-extrabold text-sm flex items-center space-x-2 rtl:space-x-reverse shadow-md transition disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{updatingSettings ? 'جاري الحفظ...' : 'حفظ سقف الفاتورة وإعدادات الأمان'}</span>
              </button>
            </div>
          </form>

          {settingsSavedMessage && (
            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 text-slate-200 text-xs font-semibold animate-fade-in flex items-center space-x-2 rtl:space-x-reverse">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>{settingsSavedMessage}</span>
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* 📡 5. SUB-SECTION: تنبيهات تليجرام وبوابة الرسائل (Integrations) */}
      {/* ======================================================== */}
      {settingsSection === 'integrations' && (
        <div className="space-y-6 animate-fade-in">
          {/* ========================================== */}
          {/* 🤖 Telegram Bot Integration Card */}
          {/* ========================================== */}
          <div className="rounded-3xl p-6 sm:p-8 bg-blue-900/10 border border-blue-500/30 shadow-xl space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-blue-500/20">
              <div className="flex items-center space-x-3.5 rtl:space-x-reverse">
                <div className="w-12 h-12 rounded-2xl bg-blue-500/20 border border-blue-500/40 flex items-center justify-center text-blue-400">
                  <Send className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-black text-white">
                    تنبيهات بوت تليجرام التفاعلي (مباشر ومجاني)
                  </h3>
                  <p className="text-xs text-slate-400">
                    استقبال إشعارات فورية للطلبات، الحجوزات، واستبدال النقاط مع أزرار تفاعلية لإدارتها مباشرة من تليجرام.
                  </p>
                </div>
              </div>

              {/* Status Badge */}
              {telegramChatId ? (
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-bold self-start sm:self-auto">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                  <span>متصل ومفعّل</span>
                </div>
              ) : (
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 text-xs font-bold self-start sm:self-auto">
                  <span className="w-2 h-2 rounded-full bg-amber-400"></span>
                  <span>غير مربوط حالياً</span>
                </div>
              )}
            </div>

            {/* Quick 1-Click Linking Buttons */}
            <div className="space-y-3">
              <p className="text-sm font-bold text-white">
                اختر طريقة الربط التلقائي بضغطة زر واحدة:
              </p>
              {publicIntegrations?.telegram_enabled && publicIntegrations?.telegram_bot_username ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {/* Button 1: Private chat */}
                    <a 
                      href={`https://t.me/${publicIntegrations.telegram_bot_username}?start=store_${store?.slug || store?.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-4 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm shadow-lg shadow-blue-900/30 transition flex items-center justify-between group"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center">
                          <Send className="w-4 h-4" />
                        </div>
                        <div className="text-right">
                          <div className="font-black text-sm">🔗 ربط بحسابي الخاص</div>
                          <div className="text-[11px] text-blue-100 font-normal">استقبال الطلبات في محادثتك الشخصية</div>
                        </div>
                      </div>
                      <span className="text-xs bg-white/20 px-2.5 py-1 rounded-lg">فتح @{publicIntegrations.telegram_bot_username}</span>
                    </a>

                    {/* Button 2: Group chat */}
                    <a 
                      href={`https://t.me/${publicIntegrations.telegram_bot_username}?startgroup=store_${store?.slug || store?.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-4 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm shadow-lg shadow-indigo-900/30 transition flex items-center justify-between group"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center">
                          <Users className="w-4 h-4" />
                        </div>
                        <div className="text-right">
                          <div className="font-black text-sm">👥 ربط بقروب عمل (للموظفين)</div>
                          <div className="text-[11px] text-indigo-100 font-normal">إضافة البوت للقروب واستقبال الطلبات جماعياً</div>
                        </div>
                      </div>
                      <span className="text-xs bg-white/20 px-2.5 py-1 rounded-lg">اختيار قروب</span>
                    </a>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    💡 بمجرد الضغط على Start أو إضافة البوت (@{publicIntegrations.telegram_bot_username}) للقروب، يلتقط النظام المتجر تلقائياً ويتم تفعيل الإشعارات فوراً.
                  </p>
                </>
              ) : (
                <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-300 text-xs font-bold flex items-center gap-2.5">
                  <AlertCircle className="w-5 h-5 flex-shrink-0 text-amber-400" />
                  <div>
                    <div>خدمة بوت تليجرام غير مفعّلة حالياً على هذه المنصة.</div>
                    <div className="text-[11px] font-normal text-amber-400/80 mt-0.5">يرجى من إدارة المنصة تفعيل بوت التليجرام الخاص بها من مركز التكاملات ليتمكن التجار من الربط بضغطة زر.</div>
                  </div>
                </div>
              )}
            </div>

            {/* If connected, show active Chat ID & Unlink option */}
            {telegramChatId && (
              <div className="flex items-center justify-between bg-emerald-950/30 border border-emerald-500/20 p-4 rounded-2xl">
                <div>
                  <p className="text-xs font-bold text-emerald-300">معرف المحادثة المربوط حالياً:</p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <p className="text-xs font-mono text-emerald-400 tracking-widest">
                      {showTelegramChatId ? telegramChatId : '••••••••••'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowTelegramChatId(!showTelegramChatId)}
                      className="p-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 transition"
                      title={showTelegramChatId ? 'إخفاء المعرّف' : 'إظهار المعرّف'}
                    >
                      {showTelegramChatId ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleUnlinkTelegram}
                  className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-bold transition"
                >
                  إلغاء الربط ✕
                </button>
              </div>
            )}

            {/* Collapsible Manual Settings (Secondary) */}
            <div className="pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowManualTelegram(!showManualTelegram)}
                className="text-xs font-bold text-slate-400 hover:text-slate-200 transition flex items-center gap-1.5"
              >
                <span>⚙️ إعدادات الربط اليدوي للـ Chat ID (خيار ثانوي)</span>
                <span className="text-[10px]">{showManualTelegram ? '▲' : '▼'}</span>
              </button>

              {showManualTelegram && (
                <div className="mt-3 flex flex-col space-y-3 p-4 rounded-2xl bg-slate-950 border border-slate-800 animate-fade-in">
                  <label className="text-xs font-bold text-white">إدخال معرف الشات يدوياً (Chat ID):</label>
                  <div className="flex items-center gap-3">
                    <div className="relative flex-1">
                      <input 
                        type={showTelegramChatId ? 'text' : 'password'}
                        value={telegramChatId}
                        onChange={(e) => setTelegramChatId(e.target.value)}
                        placeholder="••••••••••"
                        className="w-full bg-slate-900 border border-slate-700 focus:border-blue-500 rounded-xl pl-9 pr-4 py-2 text-sm text-white outline-none font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowTelegramChatId(!showTelegramChatId)}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-blue-400 transition"
                        title={showTelegramChatId ? 'إخفاء المعرّف' : 'إظهار المعرّف'}
                      >
                        {showTelegramChatId ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveTelegram}
                      className="py-2 px-5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-sm transition"
                    >
                      تأكيد وحفظ
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* ========================================== */}
          {/* 📡 WhatsApp & Meta Cloud API Integration Card */}
          {/* ========================================== */}
          <div className="mt-8 rounded-3xl p-6 sm:p-8 bg-slate-900/90 border border-slate-800 shadow-xl space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
              <div className="flex items-center space-x-3.5 rtl:space-x-reverse">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
                  <MessageSquare className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-black text-white">
                    بوابة الرسائل وتكامل WhatsApp Cloud API
                  </h3>
                  <p className="text-xs text-slate-400">
                    تهيئة إرسال حملات استرداد العملاء المفقودين (Radar Retention) وإشعارات الولاء
                  </p>
                </div>
              </div>

              {/* Wallets & Quota Quick Badges */}
              <div className="flex items-center gap-2.5 flex-wrap">
                {storeWallet?.meta_access_token && storeWallet?.meta_phone_number_id ? (
                  <div className="px-4 py-2 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold flex items-center gap-2 shadow-sm">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></span>
                    <span>حساب واتساب ميتا الخاص: متصل (إرسال غير محدود) ✅</span>
                  </div>
                ) : (
                  <div className="px-4 py-2 rounded-2xl bg-sky-500/15 border border-sky-500/30 text-sky-300 text-xs font-bold flex items-center gap-2 shadow-sm flex-wrap">
                    <span className="w-2.5 h-2.5 rounded-full bg-sky-400 animate-pulse"></span>
                    <span>رصيد رسائل الواتساب المتاحة:</span>
                    <strong className="font-mono text-white text-sm bg-sky-950/80 px-2.5 py-0.5 rounded-xl border border-sky-500/40">
                      {Math.max(0, (storeWallet?.wa_quota ?? 100) - (storeWallet?.wa_used ?? 0))} / {storeWallet?.wa_quota ?? 100} رسالة
                    </strong>
                    {(storeWallet?.wa_quota ?? 100) <= 100 ? (
                      <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 font-bold">
                        هدية المنصة الترحيبية (OTP) 🎁
                      </span>
                    ) : (
                      <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-bold">
                        باقة معتمدة مشحونة ✅
                      </span>
                    )}
                  </div>
                )}

                {/* زر شحن باقة 1,000 رسالة واتساب */}
                <a
                  href={supportWaNumber ? `https://wa.me/${supportWaNumber}?text=${encodeURIComponent(
                    `السلام عليكم، أرغب في شحن باقة 1,000 رسالة واتساب لمتجري (${store.name}) بسعر (${publicIntegrations?.whatsapp_tier_1000_price ?? 150} ر.س). كود المتجر: ${store.id}`
                  )}` : '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black text-xs flex items-center gap-2 shadow-lg shadow-emerald-600/20 hover:scale-105 active:scale-95 transition"
                >
                  <Coins className="w-4 h-4 text-amber-300" />
                  <span>شحن باقة 1,000 رسالة ({publicIntegrations?.whatsapp_tier_1000_price ?? 150} ر.س) ⚡</span>
                </a>
              </div>
            </div>

            {/* Informative Platform vs Merchant Meta Quota Card */}
            <div className="p-4 sm:p-5 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-300 space-y-3 shadow-md">
              <div className="flex items-center gap-2 font-black text-white text-sm">
                <span className="text-emerald-400 text-base">⚡</span>
                <span>سياسة رسائل الواتساب وخيارات التشغيل المتاحة لمتجرك:</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                يمنحك النظام رصيداً افتتاحياً مجانياً (100 رسالة OTP) كهدية ترحيبية مخصصة حصرياً لبث رموز الدخول وكلمات المرور لعملائك لضمان انطلاق عملك فوراً.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                {/* مسار ميتا المجاني */}
                <div className="p-3.5 rounded-xl bg-blue-950/30 border border-blue-800/40 space-y-1.5">
                  <div className="flex items-center gap-2 text-blue-300 font-bold text-xs">
                    <Zap className="w-3.5 h-3.5 text-blue-400" />
                    <span>الخيار 1: ربط حساب ميتا الخاص بك (مجاناً وبدون حدود)</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    قم بربط حساب فيسبوك/ميتا الخاص بمتجرك أدناه خلال دقيقة واحدة. تخرج الرسائل برقمك الرسمي الموثق وتكون التكلفة على حسابك في ميتا مباشرة دون أي رسوم للمنصة.
                  </p>
                </div>

                {/* مسار باقة المنصة */}
                <div className="p-3.5 rounded-xl bg-emerald-950/30 border border-emerald-800/40 space-y-1.5">
                  <div className="flex items-center gap-2 text-emerald-300 font-bold text-xs">
                    <Coins className="w-3.5 h-3.5 text-emerald-400" />
                    <span>الخيار 2: شراء باقة 1,000 رسالة عبر سيرفر المنصة</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    اشحن باقة 1,000 رسالة مباشرة بسعر ({publicIntegrations?.whatsapp_tier_1000_price ?? 150} ر.س) لإرسال الفواتير الإلكترونية وحملات الاسترداد دون الحاجة لربط ميتا أو إعدادات تقنية.
                  </p>
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveMetaWhatsAppSettings} className="space-y-6">
              {/* Provider Selection */}
              <div className="space-y-3">
                <label className="text-xs font-bold text-slate-300 block">مزود خدمة الإرسال المعتمد</label>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div
                    onClick={() => setWhatsappProvider('direct')}
                    className={`p-4 rounded-2xl border cursor-pointer transition ${
                      whatsappProvider === 'direct'
                        ? 'bg-emerald-500/10 border-emerald-500/40 shadow-lg shadow-emerald-500/5'
                        : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center space-x-2 rtl:space-x-reverse">
                        <Smartphone className="w-5 h-5 text-emerald-400" />
                        <h4 className="text-sm font-black text-white">توجيه مباشر مجاني (wa.me)</h4>
                      </div>
                      {whatsappProvider === 'direct' && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      يفتح محادثة واتساب مع العميل بضغطة زر مع رسالة مجهزة ومخصصة مسبقاً دون الحاجة لحساب بزنس أو مفاتيح API.
                    </p>
                  </div>

                  <div
                    onClick={() => setWhatsappProvider('meta')}
                    className={`p-4 rounded-2xl border cursor-pointer transition ${
                      whatsappProvider === 'meta'
                        ? 'bg-blue-500/10 border-blue-500/40 shadow-lg shadow-blue-500/5'
                        : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center space-x-2 rtl:space-x-reverse">
                        <Zap className="w-5 h-5 text-blue-400" />
                        <h4 className="text-sm font-black text-white">Meta Cloud API (Embedded Signup)</h4>
                      </div>
                      {whatsappProvider === 'meta' && <CheckCircle2 className="w-4 h-4 text-blue-400" />}
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      إرسال آلي صامت في الخلفية عبر خوادم Meta الرسمية الموثقة. يدعم الردود التفاعلية والأزرار الذكية.
                    </p>
                  </div>
                  <div
                    onClick={() => setWhatsappProvider('qr')}
                    className={`p-4 rounded-2xl border cursor-pointer transition ${
                      whatsappProvider === 'qr'
                        ? 'bg-amber-500/10 border-amber-500/40 shadow-lg shadow-amber-500/5'
                        : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center space-x-2 rtl:space-x-reverse">
                        <Smartphone className="w-5 h-5 text-amber-400" />
                        <h4 className="text-sm font-black text-white">واتساب ويب (سيرفر المنصة)</h4>
                      </div>
                      {whatsappProvider === 'qr' && <CheckCircle2 className="w-4 h-4 text-amber-400" />}
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      إرسال آلي صامت ومجاني عبر ربط رقمك كـ (واتساب ويب) بمسح باركود. مثالي للبدء والتجربة.
                    </p>
                  </div>
                </div>
              </div>

              {whatsappProvider === 'meta' && (
                <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4 animate-fade-in">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-blue-950/40 border border-blue-800/40">
                    <div>
                      <h5 className="text-xs font-black text-blue-300">تسجيل الدخول السريع (Meta Embedded Signup)</h5>
                      <p className="text-[11px] text-blue-400/80">
                        قم بربط حساب فيسبوك وتفعيل رقم واتساب المعتمد لمتجرك خلال 60 ثانية.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleConnectMetaEmbeddedSignup}
                      className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-xs transition flex items-center justify-center space-x-2 rtl:space-x-reverse shadow"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>بدء الربط السريع مع Meta</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-300 block">
                        معرف رقم الهاتف (Phone Number ID)
                      </label>
                      <input
                        type="text"
                        value={metaPhoneNumberId}
                        onChange={(e) => setMetaPhoneNumberId(e.target.value)}
                        placeholder="مثال: 109823485729104"
                        className="w-full bg-slate-900 border border-slate-800 focus:border-blue-500 rounded-xl px-4 py-2.5 text-xs font-mono text-white outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-300 block">
                        معرف حساب واتساب للأعمال (WABA ID)
                      </label>
                      <input
                        type="text"
                        value={metaWabaId}
                        onChange={(e) => setMetaWabaId(e.target.value)}
                        placeholder="مثال: 209847192847192"
                        className="w-full bg-slate-900 border border-slate-800 focus:border-blue-500 rounded-xl px-4 py-2.5 text-xs font-mono text-white outline-none"
                      />
                    </div>

                    <div className="sm:col-span-2 space-y-1.5">
                      <label className="text-xs font-semibold text-slate-300 block">
                        مفتاح وصول النظام الدائم (Permanent System Access Token)
                      </label>
                      <div className="relative">
                        <input
                          type={showMetaAccessToken ? 'text' : 'password'}
                          value={metaAccessToken}
                          onChange={(e) => setMetaAccessToken(e.target.value)}
                          placeholder="••••••••••••"
                          className="w-full bg-slate-900 border border-slate-800 focus:border-blue-500 rounded-xl pl-10 pr-4 py-2.5 text-xs font-mono text-white outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowMetaAccessToken(!showMetaAccessToken)}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-blue-400 transition"
                          title={showMetaAccessToken ? 'إخفاء التوكن' : 'إظهار التوكن'}
                        >
                          {showMetaAccessToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {whatsappProvider === 'qr' && (
                <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4 animate-fade-in flex flex-col items-center">
                   <p className="text-sm font-bold text-white mb-2">امسح الباركود لربط رقم المتجر</p>
                   {waQrStatus === 'loading' && <p className="text-amber-400 text-xs animate-pulse">جاري الاتصال بسيرفر الاختبار...</p>}
                   {waQrStatus === 'connected' && <p className="text-emerald-400 font-bold">✅ تم الربط بنجاح! يمكنك الآن تجربة المنصة وتلقي الإشعارات.</p>}
                   {waQrCodeData && (
                      <div className="bg-white p-4 rounded-xl mt-2">
                          {/* Use an external QR generator for the raw data returned by whatsapp-web.js */}
                          <img src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(waQrCodeData)}`} alt="WhatsApp QR Code" />
                      </div>
                   )}
                   <button
                      type="button"
                      onClick={async () => {
                         setWaQrStatus('loading');
                         try {
                            const res = await fetch('https://radar-wa-salah.loca.lt/api/whatsapp/init', {
                               method: 'POST',
                               headers: { 
                                 'Content-Type': 'application/json',
                                 'Bypass-Tunnel-Reminder': 'true'
                               },
                               body: JSON.stringify({ storeId: store.id })
                            });
                            const data = await res.json();
                            if (data.qr_code) {
                               setWaQrCodeData(data.qr_code);
                               setWaQrStatus('ready');
                            } else if (data.message && data.message.includes('ready')) {
                               setWaQrStatus('connected');
                            }
                         } catch (e) {
                            setWaQrStatus('error');
                            console.error(e);
                         }
                      }}
                      className="mt-4 px-6 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black text-xs transition shadow-md"
                   >
                      توليد الباركود
                   </button>
                   <p className="text-[10px] text-slate-500 text-center mt-2">
                       (ملاحظة: هذا الخيار يعمل فقط عند تشغيل سيرفر الاختبار المحلي لديك npx localtunnel)
                   </p>
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <span className="text-xs text-slate-500">
                  {whatsappProvider === 'meta'
                    ? 'سيتم استخدام مفاتيح Meta API الرسمية لإرسال حملات Radar'
                    : 'النظام مجهز بالكامل للتوجيه المباشر المجاني عبر تطبيق واتساب'}
                </span>

                <button
                  type="submit"
                  className="py-2.5 px-6 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-extrabold text-xs flex items-center space-x-2 rtl:space-x-reverse transition shadow-md"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>حفظ إعدادات وتكامل الرسائل</span>
                </button>
              </div>
            </form>

            {metaSavedMessage && (
              <div className="p-3.5 rounded-2xl bg-emerald-950/40 border border-emerald-800/50 text-emerald-300 text-xs font-semibold animate-fade-in flex items-center space-x-2 rtl:space-x-reverse">
                <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{metaSavedMessage}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-Section: Modules Management */}
      {settingsSection === 'modules' && (
        <div className="space-y-6 animate-fade-in">
          {renderModulesCard()}
        </div>
      )}

      {/* Sub-Section 2: Billing */}
      {settingsSection === 'billing' && (() => {
        // 🛡️ During trial (setup_fee_paid === false), no paid plan is active (currentPaidPlan is null)
        const currentPaidPlan: BillingPlan | null =
          isPaidActive
            ? allPlans.find(
                (p) =>
                  (p.id && (p.id === (store as any).subscription_plan_id || p.id === (store as any).plan_id)) ||
                  (p.code && (p.code === (store as any).plan_code || p.code === (store as any).plan_id))
              ) ||
              allPlans.find(
                (p) =>
                  p.name &&
                  (store as any).subscription_plan &&
                  p.name.trim().toLowerCase() === String((store as any).subscription_plan).trim().toLowerCase()
              ) ||
              allPlans.find(
                (p) => p.amount && (store as any).renewal_amount && p.amount === (store as any).renewal_amount
              ) ||
              (allPlans.length > 0 ? allPlans[0] : null)
            : null;

        const activePlans = allPlans
          .filter((p) => p.active !== false)
          .sort((a, b) => (a.tier_level ?? 1) - (b.tier_level ?? 1));

        return (
          <div id="merchant-billing-root" className="space-y-6 animate-fade-in" dir="rtl">
            {/* Toast Notification on Upgrade Success */}
            {upgradeSuccessMessage && (
              <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-2.5 animate-fade-in shadow-xl">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <span>{upgradeSuccessMessage}</span>
              </div>
            )}

            {/* ⏱️ شريط عداد الأيام المتبقية وحالة الاشتراك المباشرة */}
            {(() => {
              const planTrialDays = Number(currentPaidPlan?.trial_days) || 0;
              const totalCycleDays = isTrial
                ? Math.max(1, storeTrialDays)
                : isStoreAnnual
                ? (365 + planTrialDays)
                : (30 + planTrialDays);
              const daysLeft = Math.max(0, Math.ceil(subscriptionInfo?.daysLeft ?? (isTrial ? storeTrialDays : totalCycleDays)));
              const progressPercent = isTrial && storeTrialDays === 0
                ? 0
                : Math.min(100, Math.max(0, Math.round((daysLeft / totalCycleDays) * 100)));

              return (
                <div className="rounded-3xl p-6 sm:p-8 bg-gradient-to-br from-slate-900 via-slate-900/95 to-slate-950 border border-slate-800 shadow-2xl relative overflow-hidden space-y-6">
                  {/* Decorative ambient glow */}
                  <div className="absolute top-0 right-0 w-80 h-80 bg-amber-500/5 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20" />

                  <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                    {/* Left/Main info */}
                    <div className="space-y-3">
                      <div className="flex items-center space-x-3.5 rtl:space-x-reverse">
                        <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                          <CreditCard className="w-6 h-6" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <h3 className="text-base sm:text-lg font-black text-white">
                              إدارة الاشتراكات والفوترة
                            </h3>
                            <span
                              className={`px-3 py-1 rounded-full text-xs font-bold border ${
                                !isTrial && currentPaidPlan
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                  : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                              }`}
                            >
                              {!isTrial && currentPaidPlan
                                ? (() => {
                                    const currentPlanDisplayAnnual = isStoreAnnual || Number(currentPaidPlan.monthly_amount || 0) <= 0;
                                    return `🟢 ${currentPaidPlan.name.startsWith('باقة') || currentPaidPlan.name.startsWith('الباقة') ? currentPaidPlan.name : `باقة ${currentPaidPlan.name}`} (${currentPlanDisplayAnnual ? 'سنوي 🗓️' : 'شهري 🗓️'})`;
                                  })()
                                : storeTrialDays > 0
                                ? `🎁 فترة التجربة المجانية (${storeTrialDays} يوم)`
                                : '⏳ بانتظار تفعيل الاشتراك'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5">
                            {!isTrial && currentPaidPlan
                              ? (() => {
                                  const currentPlanDisplayAnnual = isStoreAnnual || Number(currentPaidPlan.monthly_amount || 0) <= 0;
                                  const displayAmt = currentPlanDisplayAnnual
                                    ? Number(currentPaidPlan.yearly_amount || (Number(currentPaidPlan.monthly_amount || currentPaidPlan.amount || 0) * 10) || currentPaidPlan.amount || 0)
                                    : Number(currentPaidPlan.monthly_amount || currentPaidPlan.amount || 0);
                                  return `اشتراكك مفعل على (${currentPaidPlan.name}) بسعر ${displayAmt.toLocaleString()} ${currentPaidPlan.currency || 'ر.س'} / ${currentPlanDisplayAnnual ? 'سنوياً (12 شهر - شامل شهرين مجاناً 🎁)' : 'شهرياً'}`;
                                })()
                              : 'أنت الآن تستمتع بفترة التجربة المجانية مع كامل المميزات المفتوحة. اشترك في إحدى الباقات لتثبيت الحساب والاستمرار دون انقطاع.'}
                          </p>
                        </div>
                      </div>

                      {/* Expiry Date */}
                      <div className="flex items-center gap-2 text-xs text-slate-400 pt-1">
                        <Calendar className="w-4 h-4 text-slate-500 shrink-0" />
                        <span>تاريخ الاستحقاق والتجديد:</span>
                        <strong className="text-slate-200 font-mono">
                          {store.subscription_end_date
                            ? new Date(store.subscription_end_date).toLocaleDateString('ar-SA', {
                                year: 'numeric',
                                month: 'long',
                                day: 'numeric',
                              })
                            : store.trial_end_date
                            ? new Date(store.trial_end_date).toLocaleDateString('ar-SA', {
                                year: 'numeric',
                                month: 'long',
                                day: 'numeric',
                              })
                            : storeTrialDays > 0
                            ? `${storeTrialDays} يوم من تاريخ إنشاء المتجر`
                            : 'يتطلب تفعيل الاشتراك'}
                        </strong>
                      </div>
                    </div>

                    {/* Right: Big Live Countdown Badge & Action Button */}
                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 shrink-0">
                      {/* Live Days Counter */}
                      <div className="flex items-center gap-3.5 bg-slate-950 border border-slate-800/90 px-5 py-3.5 rounded-2xl shadow-inner">
                        <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-amber-500/20 to-amber-400/10 border border-amber-500/30 flex items-center justify-center shrink-0">
                          <Clock className="w-6 h-6 text-amber-400 animate-pulse" />
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-400 font-medium">
                            {isTrial ? 'المتبقي من التجربة المجانية:' : 'الأيام المتبقية في الاشتراك:'}
                          </div>
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-2xl font-black text-amber-400 font-mono tracking-tight">
                              {daysLeft}
                            </span>
                            <span className="text-xs font-bold text-slate-300">
                              {daysLeft === 1 ? 'يوم واحد' : daysLeft === 2 ? 'يومان' : daysLeft <= 10 ? 'أيام' : 'يوماً'}
                            </span>
                            <span className="text-[10px] text-slate-500 font-mono">
                              / {totalCycleDays} يوم
                            </span>
                          </div>
                        </div>
                      </div>

                    </div>
                  </div>

                  {/* Visual Progress Bar */}
                  <div className="pt-4 border-t border-slate-800/80">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1.5 font-mono">
                      <span>مؤشر صلاحية الفترة الحالية</span>
                      <span className="text-amber-400 font-bold">{progressPercent}% متبقي</span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-950 border border-slate-800/80 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          daysLeft <= 3
                            ? 'bg-gradient-to-r from-rose-500 to-amber-500'
                            : 'bg-gradient-to-r from-amber-500 to-emerald-400'
                        }`}
                        style={{ width: `${Math.max(5, progressPercent)}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 🚀 Active Plans Comparison & Upgrade Section */}
            {showPlansInStoreAdmin ? (
            <div id="merchant-billing-packages" className="rounded-3xl p-6 sm:p-8 bg-slate-900/90 border border-slate-800 shadow-xl space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
                <div className="flex items-center space-x-3.5 rtl:space-x-reverse">
                  <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-amber-500 to-amber-300 flex items-center justify-center text-slate-950 font-black text-xl shadow-lg shadow-amber-500/20 shrink-0">
                    🚀
                  </div>
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h4 className="text-base sm:text-lg font-black text-white">
                        باقات وخطط الاشتراك المتاحة (الترقية وتغيير الباقة)
                      </h4>
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30">
                        {activePlans.length} باقات نشطة
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                      اختر الخطة المناسبة لحجم ونمو نشاطك. يتم احتساب مدة الصلاحية وتفعيل الميزات فوراً.
                    </p>
                  </div>
                </div>

                {/* 🔄 Billing Cycle Switcher (hidden when all plans are annual-only) */}
                {activePlans.some((p) => Number(p.monthly_amount || 0) > 0) ? (
                  <div className="p-1 rounded-full bg-slate-950 border border-slate-800 flex items-center text-xs font-bold self-center sm:self-auto shadow-inner">
                    <button
                      type="button"
                      onClick={() => setMerchantBillingCycle('MONTHLY')}
                      className={`px-5 py-2 rounded-full transition-all duration-200 ${
                        merchantBillingCycle === 'MONTHLY'
                          ? 'bg-amber-500 text-slate-950 font-black shadow-md'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      شهري
                    </button>
                    <button
                      type="button"
                      onClick={() => setMerchantBillingCycle('YEARLY')}
                      className={`px-5 py-2 rounded-full transition-all duration-200 flex items-center gap-1.5 ${
                        merchantBillingCycle === 'YEARLY'
                          ? 'bg-emerald-500 text-slate-950 font-black shadow-md'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <span>سنوي</span>
                      <span className="text-[10px] bg-slate-950 text-emerald-400 px-2 py-0.5 rounded-full font-black">
                        شهرين مجاناً 🎁
                      </span>
                    </button>
                  </div>
                ) : (
                  <span className="px-4 py-2 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-black self-center sm:self-auto">
                    🗓️ اشتراكات سنوية فقط (12 شهر)
                  </span>
                )}
              </div>

              {activePlans.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  لا توجد باقات مفعلة حالياً في النظام.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {activePlans.map((plan) => {
                    const hasMonthlyOption = Number(plan.monthly_amount || 0) > 0;
                    const effectiveCycle = hasMonthlyOption ? merchantBillingCycle : 'YEARLY';
                    const isYearly = effectiveCycle === 'YEARLY';
                    const planDisplayPrice = isYearly
                      ? (plan.yearly_amount ?? ((plan.monthly_amount || plan.amount) * 10))
                      : (plan.monthly_amount ?? plan.amount);

                    const isSamePlan =
                      !isTrial &&
                      Boolean(store.setup_fee_paid) &&
                      currentPaidPlan !== null &&
                      (plan.id === currentPaidPlan.id || (Boolean(plan.code) && plan.code === currentPaidPlan.code) || plan.name === currentPaidPlan.name);

                    const currentPlanTier = currentPaidPlan?.tier_level ?? 1;
                    const thisPlanTier = plan.tier_level ?? 1;

                    // Exact match: current plan AND current cycle
                    const isExactCurrent = isSamePlan && (isYearly ? isStoreAnnual : !isStoreAnnual);

                    // Strict lower tier: prohibited across all cycles
                    const isLowerTier =
                      !isTrial &&
                      Boolean(store.setup_fee_paid) &&
                      currentPaidPlan !== null &&
                      thisPlanTier < currentPlanTier;

                    // Same tier non-upgrade (e.g. attempting to downgrade yearly to monthly on same tier, or exact current)
                    const isSameTierBlocked =
                      !isTrial &&
                      Boolean(store.setup_fee_paid) &&
                      currentPaidPlan !== null &&
                      thisPlanTier === currentPlanTier &&
                      (isExactCurrent || (!isYearly && isStoreAnnual));

                    // Eligible upgrade: higher tier, or same tier moving from monthly to yearly
                    const isHigherTier =
                      !isTrial &&
                      Boolean(store.setup_fee_paid) &&
                      currentPaidPlan !== null &&
                      !isExactCurrent &&
                      !isLowerTier &&
                      (thisPlanTier > currentPlanTier || (thisPlanTier === currentPlanTier && isYearly && !isStoreAnnual));

                    const planKey = plan.id || plan.code || plan.name;
                    const isUpgradingThis = isUpgradingPlanId === planKey;

                    const proration =
                      isHigherTier && currentPaidPlan
                        ? LoyaltyService.calculateProratedUpgrade(store, currentPaidPlan, plan, effectiveCycle)
                        : null;

                    const isFeatured = plan.code === 'ADVANCED' || plan.tier_level === 2 || Boolean(plan.badge_text);

                    return (
                      <div
                        key={plan.id || plan.code}
                        className={`rounded-3xl p-6 sm:p-7 space-y-6 flex flex-col justify-between transition-all duration-300 relative ${
                          isExactCurrent
                            ? 'bg-gradient-to-b from-slate-900 to-slate-950 border-2 border-emerald-500 shadow-2xl shadow-emerald-500/20 ring-2 ring-emerald-500/30'
                            : isFeatured
                            ? 'bg-gradient-to-b from-slate-900 to-slate-950 border-2 border-amber-500/60 shadow-xl shadow-amber-500/10'
                            : isLowerTier || isSameTierBlocked
                            ? 'bg-slate-950/50 border border-slate-800/80 opacity-70'
                            : 'bg-slate-950/80 border border-slate-800 hover:border-amber-500/40 hover:shadow-lg'
                        }`}
                      >
                        {isExactCurrent ? (
                          <div className="absolute -top-3.5 right-6 px-4 py-1.5 rounded-full bg-gradient-to-r from-emerald-500 via-teal-400 to-emerald-500 text-slate-950 text-xs font-black shadow-lg shadow-emerald-500/30 flex items-center gap-1.5 animate-bounce">
                            <CheckCircle2 className="w-4 h-4 text-slate-950 stroke-[2.5]" />
                            <span>باقتك الحالية النشطة ✅</span>
                          </div>
                        ) : plan.badge_text ? (
                          <div className="absolute -top-3.5 right-6 px-3.5 py-1 rounded-full bg-gradient-to-r from-amber-500 to-amber-300 text-slate-950 text-[11px] font-black shadow-lg shadow-amber-500/20">
                            {plan.badge_text}
                          </div>
                        ) : null}

                        <div className="space-y-4">
                          {/* Plan Duration / Tier Badge */}
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold px-3 py-1 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 font-mono">
                              {isYearly ? '🗓️ اشتراك سنوي (12 شهر)' : '🗓️ اشتراك شهري'}
                            </span>

                            {isLowerTier ? (
                              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-lg bg-slate-800 text-slate-400 border border-slate-700/50">
                                🔒 باقة سابقة
                              </span>
                            ) : isHigherTier ? (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
                                ⚡ ترقية متاحة
                              </span>
                            ) : !store.setup_fee_paid && isTrial && plan.trial_days && plan.trial_days > 0 ? (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                                تجربة {plan.trial_days} يوم
                              </span>
                            ) : null}
                          </div>

                          {/* Title & Description */}
                          <div>
                            <h5 className="text-xl font-black text-white">{plan.name}</h5>
                            {plan.description && (
                              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                                {plan.description}
                              </p>
                            )}
                          </div>

                          {/* Price Tag with Smart Proration Breakdown (Only for higher tiers) */}
                          {isHigherTier && proration && proration.hasProrationDiscount ? (
                            <div className="p-4 rounded-2xl bg-slate-900/90 border border-emerald-500/30 space-y-2.5">
                              <div className="flex items-baseline justify-between">
                                <div>
                                  <span className="text-3xl font-black text-emerald-400 font-mono">
                                    {proration.netUpgradeAmount.toLocaleString()}
                                  </span>
                                  <span className="text-xs text-slate-400 font-bold mr-1.5">
                                    {plan.currency || 'ر.س'}
                                  </span>
                                </div>
                                <span className="text-[10px] text-emerald-400 font-bold px-2 py-0.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                                  سداد فرق الترقية ⚡
                                </span>
                              </div>

                              <div className="pt-2 border-t border-slate-800/80 space-y-1 text-[11px]">
                                <div className="flex items-center justify-between text-slate-400">
                                  <span>السعر الأساسي ({isYearly ? 'سنوي' : 'شهري'}):</span>
                                  <span className="font-mono">{planDisplayPrice.toLocaleString()} ر.س</span>
                                </div>
                                <div className="flex items-center justify-between text-emerald-400 font-bold">
                                  <span>💡 رصيد باقتك السابقة المخصوم:</span>
                                  <span className="font-mono">-{proration.unusedCredit.toLocaleString()} ر.س</span>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800/90 space-y-1.5">
                              <div className="flex items-baseline justify-between">
                                <div>
                                  <span className={`text-3xl font-black font-mono ${isLowerTier ? 'text-slate-400' : 'text-amber-400'}`}>
                                    {planDisplayPrice.toLocaleString()}
                                  </span>
                                  <span className="text-xs text-slate-400 font-bold mr-1.5">
                                    {plan.currency || 'ر.س'}
                                  </span>
                                </div>
                                <span className="text-xs text-slate-400 font-medium">
                                  / {isYearly ? 'سنوياً' : 'شهرياً'}
                                </span>
                              </div>
                              {isYearly && Number(plan.monthly_amount || 0) > 0 ? (
                                <div className="text-[10px] text-emerald-400 font-bold flex items-center justify-between">
                                  <span>وفرت قيمة شهرين كاملين 🎉</span>
                                  <span className="font-mono">توفير {plan.monthly_amount! * 2} ر.س</span>
                                </div>
                              ) : isYearly ? (
                                <div className="text-[10px] text-emerald-400 font-bold flex items-center justify-between">
                                  <span>تُعادل {Math.round(Number(planDisplayPrice) / 12)} ر.س/شهر</span>
                                  <span>تُدفع سنوياً</span>
                                </div>
                              ) : null}
                              {(Number(plan.extra_branch_yearly_price || plan.extra_branch_price || 0) > 0) && (
                                <div className="text-[10px] text-slate-400 pt-1 border-t border-slate-800/60 flex items-center justify-between">
                                  <span>فرع إضافي:</span>
                                  <span className="font-mono text-slate-300">
                                    +{isYearly ? (plan.extra_branch_yearly_price ?? Number(plan.extra_branch_price || 0) * 10) : plan.extra_branch_price} ر.س / {isYearly ? 'سنوياً' : 'شهرياً'}
                                  </span>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Cumulative Note (e.g. "كل اللي في الأساسية، وفوقها:") */}
                          {plan.cumulative_note && (
                            <div className="pt-2">
                              <span className="text-xs font-black text-amber-400 flex items-center gap-1.5">
                                <span>⚡</span>
                                <span>{plan.cumulative_note}</span>
                              </span>
                            </div>
                          )}

                          {/* Features List */}
                          <div className="space-y-2 pt-2 border-t border-slate-800/60">
                            <span className="text-[11px] font-bold text-slate-400 block">المميزات المضمنة:</span>
                            <ul className="space-y-2 text-xs text-slate-300">
                              {(plan.features_list && plan.features_list.length > 0 ? plan.features_list : (plan.features || [])).map((feat, fIdx) => (
                                <li key={fIdx} className="flex items-start gap-2 leading-relaxed">
                                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                                  <span>{feat}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        </div>

                        {/* Action Button: Frozen for lower/previous tiers */}
                        <div className="pt-4 mt-2 border-t border-slate-800/80">
                          {isExactCurrent ? (
                            <div className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500/20 to-teal-500/10 border-2 border-emerald-500/40 text-emerald-300 text-xs font-black flex items-center justify-center gap-2 shadow-inner select-none">
                              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                              <span>باقتك الحالية (نشطة ومفعلة) ✅</span>
                            </div>
                          ) : isLowerTier || isSameTierBlocked ? (
                            <div className="w-full py-3.5 rounded-2xl bg-slate-900/90 border border-slate-800 text-slate-500 text-xs font-bold flex items-center justify-center gap-2 cursor-not-allowed select-none opacity-60">
                              <Lock className="w-4 h-4 text-slate-500" />
                              <span>باقة سابقة (غير متاحة للترقية) 🔒</span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleUpgradePlan(plan)}
                              disabled={isUpgradingThis}
                              className="w-full py-3.5 rounded-2xl font-black text-xs shadow-xl transition flex items-center justify-center gap-2 disabled:opacity-50 hover:scale-[1.01] active:scale-[0.99] bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-400 hover:to-amber-300 text-slate-950 shadow-amber-500/20"
                            >
                              {isUpgradingThis ? (
                                <>
                                  <RefreshCw className="w-4 h-4 animate-spin" />
                                  <span>جاري حساب الترقية...</span>
                                </>
                              ) : isHigherTier ? (
                                <span>ترقية الباقة (ادفع الفرق فقط ⚡)</span>
                              ) : (
                                <span>اشترك الآن</span>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            ) : (
              <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/90 border border-slate-800 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h4 className="text-sm sm:text-base font-black text-white">إدارة الاشتراك والترقية</h4>
                  <p className="text-xs text-slate-400">
                    تفعيل أو ترقية الباقات يتم حالياً عبر التواصل المباشر مع فريق {getActiveTenantConfig().brandName}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openSubscriptionWhatsapp(store.subscription_plan || 'تفعيل / ترقية الاشتراك', merchantBillingCycle, subscriptionInfo?.renewalAmount || 0)}
                  className="px-5 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center gap-2 shrink-0 shadow-lg shadow-emerald-500/20 transition"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>التواصل لتفعيل أو ترقية الباقة 💬</span>
                </button>
              </div>
            )}

            {/* Invoices History Table Card */}
            <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/90 border border-slate-800 shadow-xl space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center space-x-2 rtl:space-x-reverse">
                  <FileText className="w-5 h-5 text-amber-400" />
                  <h4 className="text-sm font-black text-white">سجل الفواتير والمدفوعات الإلكترونية</h4>
                </div>
                <span className="text-xs font-mono text-slate-400">{invoices.length} فواتير مسجلة</span>
              </div>

              {invoices.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 space-y-2">
                  <FileText className="w-8 h-8 mx-auto text-slate-600" />
                  <p>لا توجد فواتير مسجلة بعد. ستظهر هنا الفواتير فور إتمام أول عملية دفع.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400">
                        <th className="py-3 px-3">رقم الفاتورة</th>
                        <th className="py-3 px-3">نوع العملية</th>
                        <th className="py-3 px-3">المبلغ</th>
                        <th className="py-3 px-3">وسيلة الدفع</th>
                        <th className="py-3 px-3">التاريخ</th>
                        <th className="py-3 px-3">الحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 font-mono">
                      {invoices.map((inv) => (
                        <tr key={inv.id} className="hover:bg-slate-800/30 transition">
                          <td className="py-3 px-3 font-bold text-white select-all">{inv.invoice_number}</td>
                          <td className="py-3 px-3 font-sans">
                            {inv.invoice_type === 'upgrade' && (
                              <span className="text-emerald-400 font-bold flex items-center gap-1">
                                <span>⚡</span>
                                <span>ترقية باقة {inv.metadata?.billing_cycle === 'YEARLY' ? '(سنوي)' : '(شهري)'}</span>
                              </span>
                            )}
                            {inv.invoice_type === 'setup' && (
                              <span className="text-blue-400 font-bold flex items-center gap-1">
                                <span>🚀</span>
                                <span>اشتراك تأسيس {inv.metadata?.billing_cycle === 'YEARLY' ? '(سنوي)' : '(شهري)'}</span>
                              </span>
                            )}
                            {inv.invoice_type === 'renewal' && (
                              <span className="text-amber-400 font-bold flex items-center gap-1">
                                <span>🔄</span>
                                <span>تجديد اشتراك {inv.metadata?.billing_cycle === 'YEARLY' ? '(سنوي)' : '(شهري)'}</span>
                              </span>
                            )}
                            {inv.invoice_type === 'extra_cashier' && (
                              <span className="text-purple-400 font-bold">مقعد كاشير إضافي</span>
                            )}
                            {!['upgrade', 'setup', 'renewal', 'extra_cashier'].includes(inv.invoice_type || '') && (
                              <span className="text-slate-300 font-bold">{inv.invoice_type || 'سداد اشتراك'}</span>
                            )}
                          </td>
                          <td className="py-3 px-3 font-bold text-amber-400 font-mono">
                            {inv.amount} {inv.currency}
                          </td>
                          <td className="py-3 px-3 uppercase text-slate-300 font-sans">
                            {inv.payment_method || 'مدى'}
                          </td>
                          <td className="py-3 px-3 text-slate-400 font-sans">
                            {inv.created_at ? new Date(inv.created_at).toLocaleDateString('ar-SA') : '-'}
                          </td>
                          <td className="py-3 px-3">
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold font-sans">
                              مدفوعة بنجاح ✅
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        );
      })()}
        </div>
      )}

      {/* ========================================== */}
      {/* ➕ Modals (Outside tabs for clean overlays) */}
      {/* ========================================== */}

      {/* ➕ Modal: Add / Edit Tier */}
      {isTierModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-fade-in">
          <div className="max-w-md w-full max-h-[88dvh] overflow-y-auto rounded-3xl p-5 sm:p-8 bg-slate-900 border border-slate-800 relative shadow-2xl">
            <button
              onClick={() => setIsTierModalOpen(false)}
              className="absolute top-5 left-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 rtl:space-x-reverse mb-6">
              <div className="w-12 h-12 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300">
                <Award className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">
                  {editingTier ? 'تعديل رتبة ولاء' : 'إضافة رتبة ولاء جديدة'}
                </h3>
                <p className="text-xs text-slate-400">حدد اسم الرتبة وعدد نقاط الـ XP للوصول إليها</p>
              </div>
            </div>

            <form onSubmit={handleSaveTierSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">اسم الرتبة</label>
                <input
                  type="text"
                  value={tierNameInput}
                  onChange={(e) => setTierNameInput(e.target.value)}
                  placeholder="مثال: VIP Gold أو النخبة"
                  className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl px-4 py-2.5 text-sm font-bold text-white placeholder-slate-600 outline-none transition"
                  required
                  autoFocus
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">
                  النقاط التراكمية المطلوبة (Required Lifetime XP)
                </label>
                <input
                  type="number"
                  min="0"
                  value={tierXpInput}
                  onChange={(e) => setTierXpInput(e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder="0"
                  className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl px-4 py-2.5 text-sm font-mono font-bold text-white placeholder-slate-600 outline-none transition"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">لون شارة الرتبة</label>
                <div className="flex items-center gap-2">
                  {['#94A3B8', '#3B82F6', '#F59E0B', '#10B981', '#8B5CF6', '#EC4899', '#EF4444'].map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setTierBadgeColorInput(color)}
                      className={`w-8 h-8 rounded-xl border-2 transition ${
                        tierBadgeColorInput === color ? 'border-white scale-110 shadow-md' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: color }}
                    ></button>
                  ))}
                </div>
              </div>

              <div className="pt-3 flex items-center space-x-3 rtl:space-x-reverse">
                <button
                  type="submit"
                  className="flex-1 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-sm transition shadow-md"
                >
                  {editingTier ? 'حفظ التعديلات' : 'إضافة الرتبة'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsTierModalOpen(false)}
                  className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 text-xs font-semibold"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ✏️ Modal: Edit Customer Details */}
      {isEditCustomerOpen && editingCustomer && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-fade-in">
          <div className="max-w-md w-full max-h-[88dvh] overflow-y-auto rounded-3xl p-5 sm:p-8 bg-slate-900 border border-slate-800 relative shadow-2xl">
            <button
              onClick={() => setIsEditCustomerOpen(false)}
              className="absolute top-5 left-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 rtl:space-x-reverse mb-6">
              <div className="w-12 h-12 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300">
                <User className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">تعديل بيانات العميل</h3>
                <p className="text-xs text-slate-400">تحديث الاسم ورقم الجوال في قاعدة البيانات</p>
              </div>
            </div>

            <form onSubmit={handleSaveCustomerEdit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">اسم العميل</label>
                <input
                  type="text"
                  value={editCustomerName}
                  onChange={(e) => setEditCustomerName(e.target.value)}
                  placeholder="مثال: عبد الله القرني"
                  className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl px-4 py-2.5 text-sm font-bold text-white placeholder-slate-600 outline-none transition"
                  autoFocus
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">رقم الجوال</label>
                <input
                  type="tel"
                  value={editCustomerPhone}
                  onChange={(e) => setEditCustomerPhone(e.target.value)}
                  placeholder="05xxxxxxxx"
                  dir="ltr"
                  className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl px-4 py-2.5 text-sm font-mono text-white placeholder-slate-600 outline-none transition text-center"
                  required
                />
              </div>

              {/* 🎁 Special Date (اليوم المفضل) - Editable by store admin with Annual Benefit Tracking */}
              {(() => {
                const curYear = new Date().getFullYear();
                const claimedYear = editingCustomer.special_date_claimed_year;
                const nextYear =
                  editingCustomer.special_date_next_eligible_year ||
                  (claimedYear === curYear ? curYear + 1 : curYear);
                const claimedThisYear = claimedYear === curYear || nextYear > curYear;

                return (
                  <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                        <span>🎁</span>
                        <span>توثيق اليوم المفضل (خاص بالإدارة)</span>
                      </span>
                      <span className="text-[10px] text-amber-400 font-mono">
                        {editCustomerSpecialDate ? `مسجل: ${editCustomerSpecialDate}` : 'غير مسجل'}
                      </span>
                    </div>

                    {/* Annual Eligibility Alert */}
                    <div
                      className={`p-2.5 rounded-xl border text-[11px] font-bold leading-relaxed ${
                        claimedThisYear
                          ? 'bg-rose-500/10 border-rose-500/40 text-rose-200'
                          : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      }`}
                    >
                      {claimedThisYear ? (
                        <div>
                          <span>
                            ⚠️ تنبيه للإدارة: هذا العميل استفاد بالفعل من عرض/هدية المناسبة لعام {curYear}
                          </span>
                          <span className="block text-[10px] text-rose-300/80 font-normal mt-0.5">
                            الاستحقاق التلقائي القادم: عام {nextYear}. يمكنك التحديث مع الترحيل للعام المقبل أو السماح بهدية جديدة هذا العام.
                          </span>
                        </div>
                      ) : (
                        <span>
                          ✅ لم يستفد العميل من هدية المناسبة لعام {curYear} بعد (مؤهل لهذا العام).
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-1">تاريخ اليوم والشهر (MM-DD)</label>
                        <input
                          type="text"
                          value={editCustomerSpecialDate}
                          onChange={(e) => setEditCustomerSpecialDate(e.target.value)}
                          placeholder="مثال: 05-18"
                          className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white placeholder-slate-500 outline-none font-mono text-center"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] text-slate-400 block mb-1">نوع المناسبة</label>
                        <select
                          value={editCustomerSpecialDateType}
                          onChange={(e) => setEditCustomerSpecialDateType(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-white outline-none"
                        >
                          <option value="يوم ميلادي">يوم ميلادي 🎂</option>
                          <option value="يوم زواجي">يوم زواجي 💍</option>
                          <option value="يوم الأم">يوم الأم 👩‍👧</option>
                          <option value="يوم التخرج">يوم التخرج 🎓</option>
                          <option value="أفضل يوم بحياتي">أفضل يوم بحياتي ✨</option>
                          <option value="مناسبة خاصة">مناسبة خاصة 🌸</option>
                        </select>
                      </div>
                    </div>

                    {/* Merchant Choice: Defer to Next Year vs Allow Gift in Current Year */}
                    {editCustomerSpecialDate.trim() && (
                      <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                        <label className="text-[11px] font-bold text-slate-300 block">
                          صلاحية التاجر لهدية المناسبة عند الحفظ:
                        </label>
                        <div className="grid grid-cols-1 gap-1.5">
                          <label
                            className={`flex items-start gap-2 p-2.5 rounded-xl border cursor-pointer transition ${
                              editSpecialDatePolicy === 'defer_next_year' || (editSpecialDatePolicy === 'auto' && claimedThisYear)
                                ? 'bg-amber-500/15 border-amber-500/50 text-amber-200'
                                : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                            }`}
                          >
                            <input
                              type="radio"
                              name="specialDateGiftPolicy"
                              checked={editSpecialDatePolicy === 'defer_next_year'}
                              onChange={() => setEditSpecialDatePolicy('defer_next_year')}
                              className="mt-0.5 accent-amber-500"
                            />
                            <div className="text-[11px]">
                              <strong className="block font-black">
                                التحديث مع الترحيل التلقائي للعام المقبل ({curYear + 1}) 🔒
                              </strong>
                              <span className="text-[10px] opacity-80">
                                يحدّث التاريخ الجديد ويرحّل استحقاق الهدية أوتوماتيكياً للسنة القادمة لمنع تكرارها بنفس العام.
                              </span>
                            </div>
                          </label>

                          <label
                            className={`flex items-start gap-2 p-2.5 rounded-xl border cursor-pointer transition ${
                              editSpecialDatePolicy === 'allow_current_year'
                                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-200'
                                : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                            }`}
                          >
                            <input
                              type="radio"
                              name="specialDateGiftPolicy"
                              checked={editSpecialDatePolicy === 'allow_current_year'}
                              onChange={() => setEditSpecialDatePolicy('allow_current_year')}
                              className="mt-0.5 accent-emerald-500"
                            />
                            <div className="text-[11px]">
                              <strong className="block font-black">
                                التحديث مع السماح بإعطاء الهدية في نفس العام ({curYear}) 🎁
                              </strong>
                              <span className="text-[10px] opacity-80">
                                خيار خاص بالتاجر لإعادة تفعيل استحقاق الهدية خلال العام الحالي.
                              </span>
                            </div>
                          </label>
                        </div>

                        {!claimedThisYear && editingCustomer.special_date && (
                          <button
                            type="button"
                            disabled={isMarkingSpecialGift}
                            onClick={handleMarkSpecialGiftClaimedNow}
                            className="w-full mt-1 py-2 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-black text-[11px] transition disabled:opacity-50"
                          >
                            {isMarkingSpecialGift
                              ? 'جاري التوثيق...'
                              : `توثيق صرف هدية المناسبة لعام ${curYear} وترحيلها تلقائياً لـ ${curYear + 1} ✅`}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="pt-2 flex items-center space-x-3 rtl:space-x-reverse">
                <button
                  type="submit"
                  className="flex-1 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-sm transition shadow-md"
                >
                  حفظ البيانات
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditCustomerOpen(false)}
                  className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 text-xs font-semibold"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 🔔 Modal: Direct / Broadcast Customer & Wallet Notification */}
      {isCustomerNotificationOpen && (isCustomerBroadcastMode || selectedCustomerForNotification) && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-fade-in">
          <div className="max-w-lg w-full max-h-[88dvh] overflow-y-auto rounded-3xl p-5 sm:p-7 bg-slate-900 border border-slate-800 relative shadow-2xl space-y-5 text-right">
            <button
              onClick={() => {
                setIsCustomerNotificationOpen(false);
                setIsCustomerBroadcastMode(false);
              }}
              className="absolute top-5 left-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 rtl:space-x-reverse">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
                <Bell className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-black text-white">
                  {isCustomerBroadcastMode ? 'إرسال إشعار جماعي لجميع العملاء 📢' : 'إرسال إشعار فوري للعميل وبطاقة المحفظة'}
                </h3>
                <p className="text-xs text-slate-400">
                  يصل مباشرة لتطبيق العميل + شاشة قفل Apple Wallet و Google Wallet
                </p>
              </div>
            </div>

            {/* Customer / Broadcast Snapshot Box */}
            {isCustomerBroadcastMode ? (
              <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-amber-500/20 text-amber-300 font-black flex items-center justify-center text-xs">
                    📢
                  </div>
                  <div>
                    <strong className="text-white block">جميع عملاء {store.name}</strong>
                    <span className="text-[11px] text-amber-200/80">إشعار سحابي + دفع إشعارات بطاقات المحفظة</span>
                  </div>
                </div>
                <span className="text-[11px] font-bold text-amber-300 font-mono">{customers.length} عميل</span>
              </div>
            ) : selectedCustomerForNotification && (
              <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800/80 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-slate-800 text-slate-200 font-bold flex items-center justify-center text-xs">
                    {selectedCustomerForNotification.name ? selectedCustomerForNotification.name.charAt(0) : 'ع'}
                  </div>
                  <div>
                    <strong className="text-white block">{selectedCustomerForNotification.name || 'عميل'}</strong>
                    <span className="text-[11px] font-mono text-slate-400" dir="ltr">{selectedCustomerForNotification.phone}</span>
                  </div>
                </div>

                {selectedCustomerForNotification.special_date ? (
                  <div className="text-left">
                    <span className="inline-flex items-center gap-1 text-[10px] px-2.5 py-1 rounded-full bg-pink-500/15 text-pink-300 border border-pink-500/30 font-bold">
                      <span>🎉</span>
                      <span>{selectedCustomerForNotification.special_date_type || 'مناسبة خاصة'}: {selectedCustomerForNotification.special_date}</span>
                    </span>
                  </div>
                ) : (
                  <span className="text-[10px] text-slate-500 font-medium">
                    الرصيد: {formatCustomerBalanceText(selectedCustomerForNotification.wallet_balance, currentWalletConfig.loyalty_mode, stampsTargetCount)}
                  </span>
                )}
              </div>
            )}

            {/* Quick Templates */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-300 block">نماذج رسائل سريعة:</label>
              <div className="flex gap-1.5 flex-wrap">
                {!isCustomerBroadcastMode && selectedCustomerForNotification && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerNotifTitle(`تهنئة بمناسبة ${selectedCustomerForNotification.special_date_type || 'يومك المميز'} 🎉`);
                      setCustomerNotifBody(`أهلاً بك يا ${selectedCustomerForNotification.name || 'عميلنا العزيز'}! 🌸 يسعدنا في ${store.name} مشاركتك فرحتك بيومك المفضل، تنتظرك مفاجأة وضيافة خاصة في زيارتك القادمة ✨`);
                    }}
                    className="px-2.5 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-pink-300 border border-pink-500/20 transition flex items-center gap-1"
                  >
                    <span>🎂</span>
                    <span>تهنئة باليوم المفضل</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (loyaltyCopy.isStamps) {
                      setCustomerNotifTitle(`هدية أختام ولاء في بطاقتك 🎁`);
                      setCustomerNotifBody(`أهلاً بك${selectedCustomerForNotification?.name ? ` يا ${selectedCustomerForNotification.name}` : ' عميلنا العزيز'}! يسعدنا منحك أختام ولاء إضافية ومكافآت مميزة في بطاقتك بـ ${store.name}!`);
                    } else if (loyaltyCopy.isCashback) {
                      setCustomerNotifTitle(`هدية رصيد إضافي في محفظتك 🎁`);
                      setCustomerNotifBody(`أهلاً بك${selectedCustomerForNotification?.name ? ` يا ${selectedCustomerForNotification.name}` : ' عميلنا العزيز'}! يسعدنا إضافة رصيد ولاء جديد في محفظتك بـ ${store.name}!`);
                    } else {
                      setCustomerNotifTitle(`هدية ونقاط ولاء في محفظتك 🎁`);
                      setCustomerNotifBody(`أهلاً بك${selectedCustomerForNotification?.name ? ` يا ${selectedCustomerForNotification.name}` : ' عميلنا العزيز'}! يسعدنا إهداؤك نقاط ولاء إضافية في محفظتك، استمتع بزيارتك القادمة لـ ${store.name}!`);
                    }
                  }}
                  className="px-2.5 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-amber-300 border border-amber-500/20 transition flex items-center gap-1"
                >
                  <span>🎁</span>
                  <span>{loyaltyCopy.isStamps ? 'هدية أختام ولاء' : loyaltyCopy.isCashback ? 'هدية رصيد ولاء' : 'هدية نقاط ولاء'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCustomerNotifTitle(`عرض حصري وضيافة خاصة 🌟`);
                    setCustomerNotifBody(`نحن بانتظارك في ${store.name}! يتوفر لك عرض خاص وامتيازات حصرية جاهزة للاستبدال.`);
                  }}
                  className="px-2.5 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-emerald-300 border border-emerald-500/20 transition flex items-center gap-1"
                >
                  <span>🌟</span>
                  <span>عرض حصري</span>
                </button>
              </div>
            </div>

            <form onSubmit={handleSendCustomerNotification} className="space-y-3.5">
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-300 block">عنوان الإشعار</label>
                <input
                  type="text"
                  value={customerNotifTitle}
                  onChange={(e) => setCustomerNotifTitle(e.target.value)}
                  placeholder="مثال: هدية خاصة في محفظتك 🎁"
                  className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500/60 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-500 outline-none transition"
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-300 block">نص الإشعار</label>
                <textarea
                  value={customerNotifBody}
                  onChange={(e) => setCustomerNotifBody(e.target.value)}
                  placeholder="اكتب تفاصيل التهنئة أو العرض..."
                  rows={3}
                  className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500/60 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-500 outline-none transition resize-none leading-relaxed"
                  required
                />
              </div>

              {!isCustomerBroadcastMode && selectedCustomerForNotification?.special_date && (() => {
                const curYear = new Date().getFullYear();
                const alreadyClaimed =
                  selectedCustomerForNotification.special_date_claimed_year === curYear ||
                  (selectedCustomerForNotification.special_date_next_eligible_year ?? 0) > curYear;
                return (
                  <div
                    className={`p-3 rounded-xl border text-xs space-y-2 ${
                      alreadyClaimed
                        ? 'bg-rose-500/10 border-rose-500/35 text-rose-200'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    }`}
                  >
                    <div className="font-bold text-[11px]">
                      {alreadyClaimed
                        ? `⚠️ تنبيه: هذا العميل استفاد من هدية المناسبة لعام ${curYear} (موعده القادم ${selectedCustomerForNotification.special_date_next_eligible_year || curYear + 1}).`
                        : `✅ العميل مؤهل لهدية مناسبته لعام ${curYear}.`}
                    </div>
                    {!alreadyClaimed && (
                      <label className="flex items-center gap-2 text-[11px] font-bold text-white cursor-pointer">
                        <input
                          type="checkbox"
                          checked={markNotifAsSpecialClaimed}
                          onChange={(e) => setMarkNotifAsSpecialClaimed(e.target.checked)}
                          className="w-4 h-4 accent-amber-500 rounded"
                        />
                        <span>
                          توثيق صرف هدية المناسبة لعام {curYear} وترحيل الاستحقاق تلقائياً لعام {curYear + 1}
                        </span>
                      </label>
                    )}
                  </div>
                );
              })()}

              {/* Sound Effect Selector */}
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-950 border border-slate-800/80">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-300 font-bold">النغمة الصوتية:</span>
                  <select
                    value={customerNotifSound}
                    onChange={(e: any) => setCustomerNotifSound(e.target.value)}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white outline-none"
                  >
                    <option value="notification">تنبيه رسمي 🔔</option>
                    <option value="success">احتفال وإنجاز 🎉</option>
                    <option value="redeem">مكافأة واستبدال 🎁</option>
                    <option value="commission">رنين عملات 🪙</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => playBeepSound(customerNotifSound)}
                  className="text-[11px] text-amber-400 hover:text-amber-300 font-bold px-2 py-1 rounded bg-amber-500/10 border border-amber-500/20 transition"
                >
                  🔊 تجربة الصوت
                </button>
              </div>

              <div className="pt-2 flex items-center space-x-3 rtl:space-x-reverse">
                <button
                  type="submit"
                  disabled={isSendingCustomerNotif || !customerNotifTitle.trim() || !customerNotifBody.trim()}
                  className="flex-1 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-black text-xs transition shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  <span>{isSendingCustomerNotif ? 'جاري الإرسال والدفع للمحفظة...' : 'إرسال للتطبيق والمحفظة الآن 🔔'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsCustomerNotificationOpen(false);
                    setIsCustomerBroadcastMode(false);
                  }}
                  className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 text-xs font-semibold"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ⚡ Modal: Adjust Customer Points */}
      {isAdjustPointsOpen && selectedCustomerForAdjust && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-fade-in">
          <div className="max-w-md w-full max-h-[88dvh] overflow-y-auto rounded-3xl p-5 sm:p-8 bg-slate-900 border border-slate-800 relative shadow-2xl">
            <button
              onClick={() => setIsAdjustPointsOpen(false)}
              className="absolute top-5 left-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 rtl:space-x-reverse mb-6">
              <div className="w-12 h-12 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300">
                <Zap className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">{loyaltyCopy.adjustTitle}</h3>
                <p className="text-xs text-slate-400">
                  العميل: {selectedCustomerForAdjust.name || selectedCustomerForAdjust.phone} (الرصيد الحالي: {formatCustomerBalanceText(selectedCustomerForAdjust.wallet_balance, currentWalletConfig.loyalty_mode, stampsTargetCount)})
                </p>
              </div>
            </div>

            <form onSubmit={handleAdjustPointsSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">
                  {loyaltyCopy.adjustInputLabel}
                </label>
                <input
                  type="number"
                  value={adjustPointsDelta}
                  onChange={(e) => setAdjustPointsDelta(e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder={loyaltyCopy.adjustPlaceholder}
                  className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl px-4 py-2.5 text-lg font-mono font-bold text-white placeholder-slate-600 outline-none transition text-center"
                  required
                  autoFocus
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">سبب التعديل</label>
                <input
                  type="text"
                  value={adjustPointsReason}
                  onChange={(e) => setAdjustPointsReason(e.target.value)}
                  placeholder={`مثال: ${loyaltyCopy.defaultAdjustReason} أو تعويض عن طلب`}
                  className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl px-4 py-2.5 text-xs text-white placeholder-slate-600 outline-none transition"
                  required
                />
              </div>

              {adjustPointsError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-semibold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{adjustPointsError}</span>
                </div>
              )}

              <div className="pt-2 flex items-center space-x-3 rtl:space-x-reverse">
                <button
                  type="submit"
                  disabled={isAdjustingPoints}
                  className="flex-1 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 disabled:cursor-not-allowed text-black font-extrabold text-sm transition shadow-md"
                >
                  {isAdjustingPoints ? 'جاري الحفظ...' : loyaltyCopy.adjustSubmitLabel}
                </button>
                <button
                  type="button"
                  disabled={isAdjustingPoints}
                  onClick={() => setIsAdjustPointsOpen(false)}
                  className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-400 text-xs font-semibold"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ➕ Modal: Add New Staff Member */}
      {isAddStaffOpen && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-fade-in overflow-y-auto">
          <div className="max-w-md w-full max-h-[90dvh] overflow-y-auto rounded-3xl p-5 sm:p-8 bg-slate-900 border border-slate-800 relative shadow-2xl">
            <button
              type="button"
              onClick={() => { setIsAddStaffOpen(false); setAddStaffError(null); }}
              className="absolute top-5 left-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 rtl:space-x-reverse mb-6">
              <div className="w-12 h-12 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300">
                <UserPlus className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">إضافة موظف جديد للمتجر</h3>
                <p className="text-xs text-slate-400">حدد الاسم والصلاحية وطريقة المسح</p>
              </div>
            </div>

            <form onSubmit={handleAddStaffSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">اسم الموظف</label>
                <input
                  type="text"
                  value={newStaffName}
                  onChange={(e) => setNewStaffName(e.target.value)}
                  placeholder={!activeStoreModules.pos ? 'مثال: خالد (موظف مسح الولاء)' : 'مثال: خالد الكاشير'}
                  className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-600 outline-none transition"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 flex items-center space-x-1 rtl:space-x-reverse">
                  <Phone className="w-3.5 h-3.5 text-slate-400" />
                  <span>رقم الجوال (لتسجيل الدخول الآمن)</span>
                </label>
                <input
                  type="tel"
                  value={newStaffPhone}
                  onChange={(e) => setNewStaffPhone(e.target.value)}
                  placeholder="05xxxxxxxx"
                  dir="ltr"
                  className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl px-4 py-2.5 text-sm font-mono text-white placeholder-slate-600 outline-none transition text-center"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">نوع الصلاحية (Role)</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewStaffRole('cashier')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition flex flex-col items-center justify-center space-y-1 ${
                      newStaffRole === 'cashier'
                        ? 'bg-slate-800 border-slate-600 text-white shadow-sm'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <span>{!activeStoreModules.pos ? 'موظف ماسح ولاء 📷' : 'كاشير (Cashier)'}</span>
                    <span className="text-[10px] text-slate-500 font-normal">
                      {!activeStoreModules.pos ? 'شاشة مسح الباركود والنقاط والعروض' : 'شاشة المسح ونقاط الفواتير'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setNewStaffRole('admin')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition flex flex-col items-center justify-center space-y-1 ${
                      newStaffRole === 'admin'
                        ? 'bg-slate-800 border-slate-600 text-white shadow-sm'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <span>مدير (Admin)</span>
                    <span className="text-[10px] text-slate-500 font-normal">إدارة الموظفين والسياسات</span>
                  </button>
                </div>
              </div>

              {newStaffRole === 'cashier' && (
                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                  <label className="text-xs font-medium text-slate-300 block">
                    {!activeStoreModules.pos
                      ? 'صلاحية المسح ومكافحة التلاعب لهذا الموظف:'
                      : 'صلاحية المسح ومكافحة التلاعب لهذا الكاشير:'}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setNewStaffCanManual(false)}
                      className={`py-2 px-2.5 rounded-xl border text-[11px] font-medium transition flex items-center justify-center space-x-1 rtl:space-x-reverse ${
                        !newStaffCanManual
                          ? 'bg-slate-800 border-slate-600 text-white'
                          : 'bg-slate-900 border-slate-800 text-slate-400'
                      }`}
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>مسح إجباري فقط 🔒</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setNewStaffCanManual(true)}
                      className={`py-2 px-2.5 rounded-xl border text-[11px] font-medium transition flex items-center justify-center space-x-1 rtl:space-x-reverse ${
                        newStaffCanManual
                          ? 'bg-slate-800 border-slate-600 text-white'
                          : 'bg-slate-900 border-slate-800 text-slate-400'
                      }`}
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      <span>إدخال يدوي مسموح</span>
                    </button>
                  </div>
                </div>
              )}

              {branches.length > 0 && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 flex items-center space-x-1 rtl:space-x-reverse">
                    <Building2 className="w-3.5 h-3.5 text-amber-400" />
                    <span>الفرع المعين له الموظف</span>
                  </label>
                  <select
                    value={newStaffBranchId || branches[0]?.id || ''}
                    onChange={(e) => setNewStaffBranchId(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-xl px-3.5 py-2.5 text-xs text-white font-bold outline-none"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        🏢 {b.name} {b.is_main ? '(الرئيسي)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 flex items-center space-x-1 rtl:space-x-reverse">
                  <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                  <span>رمز الدخول السريع (PIN Code)</span>
                </label>
                <div className="relative">
                  <input
                    type={showNewStaffPin ? 'text' : 'password'}
                    inputMode="numeric"
                    maxLength={6}
                    value={newStaffPin}
                    onChange={(e) => setNewStaffPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl pl-10 pr-4 py-2.5 text-sm font-mono text-white placeholder-slate-600 outline-none transition tracking-widest text-center"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewStaffPin(!showNewStaffPin)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-amber-400 transition"
                    title={showNewStaffPin ? 'إخفاء الرمز' : 'إظهار الرمز'}
                  >
                    {showNewStaffPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {addStaffError && (
                <div className="p-3 rounded-2xl bg-rose-950/90 border border-rose-500/50 text-rose-200 text-xs font-bold leading-relaxed">
                  ❌ {addStaffError}
                </div>
              )}

              <div className="sticky bottom-0 bg-slate-900 pt-3 pb-1 border-t border-slate-800 flex items-center space-x-3 rtl:space-x-reverse">
                <button
                  type="submit"
                  disabled={isAddingStaff}
                  className="flex-1 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-sm transition shadow-md disabled:opacity-50"
                >
                  {isAddingStaff ? 'جاري الحفظ...' : 'حفظ وإضافة الموظف'}
                </button>
                <button
                  type="button"
                  onClick={() => { setIsAddStaffOpen(false); setAddStaffError(null); }}
                  className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 text-xs font-semibold"
                >
                  إلغاء
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* 🔑 Modal: Edit Staff PIN Code (تعديل الرقم السري للموظف) */}
      {isEditStaffPinModalOpen && editingStaffForPin && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-fade-in">
          <div className="max-w-sm w-full max-h-[88dvh] overflow-y-auto rounded-3xl p-5 sm:p-8 bg-slate-900 border border-slate-800 relative shadow-2xl">
            <button
              onClick={() => {
                setIsEditStaffPinModalOpen(false);
                setEditingStaffForPin(null);
              }}
              className="absolute top-5 left-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 rtl:space-x-reverse mb-6">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
                <KeyRound className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">تعديل الرقم السري للموظف</h3>
                <p className="text-xs text-slate-400">
                  {editingStaffForPin.name} (
                  {editingStaffForPin.role === 'admin'
                    ? 'مدير المتجر'
                    : !activeStoreModules.pos
                    ? 'موظف ماسح ولاء'
                    : 'كاشير'}
                  )
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveStaffPin} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">
                  الرقم السري الجديد (4 إلى 6 أرقام):
                </label>
                <div className="relative">
                  <input
                    type={showEditStaffPin ? 'text' : 'password'}
                    inputMode="numeric"
                    maxLength={6}
                    value={editStaffPinValue}
                    onChange={(e) => setEditStaffPinValue(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••"
                    dir="ltr"
                    className="w-full bg-slate-950 border border-slate-700 focus:border-amber-400 rounded-xl pl-10 pr-4 py-3 text-lg font-mono font-bold text-amber-400 tracking-widest text-center outline-none transition"
                    required
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setShowEditStaffPin(!showEditStaffPin)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-amber-300 transition"
                    title={showEditStaffPin ? 'إخفاء الرمز' : 'إظهار الرمز'}
                  >
                    {showEditStaffPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="pt-2 flex items-center space-x-3 rtl:space-x-reverse">
                <button
                  type="submit"
                  disabled={!editStaffPinValue.trim()}
                  className="flex-1 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-sm transition shadow-md disabled:opacity-50"
                >
                  حفظ الرمز السري
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditStaffPinModalOpen(false);
                    setEditingStaffForPin(null);
                  }}
                  className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 text-xs font-semibold"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 🧠 Modal: AI Menu Auto-Builder (سحب المنيو بالذكاء الاصطناعي) */}
      <MenuAutoBuilderModal
        isOpen={isAiMenuBuilderOpen}
        onClose={() => setIsAiMenuBuilderOpen(false)}
        storeId={store.id}
        existingCategories={globalCategories.map((c) => c.name)}
        onItemsSaved={(newItems) => {
          setCatalogItems((prev) => [...newItems, ...prev]);
          LoyaltyEvents.emit({ type: 'CATALOG_UPDATED', storeId: store.id });
          LoyaltyEvents.emit({ type: 'STORE_UPDATED', storeId: store.id });
          setCatalogActionSuccess(`تم بنجاح إضافة ${newItems.length} صنف بالذكاء الاصطناعي إلى المنيو! 🎉`);
          setTimeout(() => setCatalogActionSuccess(null), 4000);
        }}
      />

      {/* 🍔 Modal: Add / Edit Product (إضافة أو تعديل منتج في المنيو) */}
      {isProductModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="max-w-xl w-full rounded-3xl p-6 sm:p-8 bg-slate-900 border border-slate-800 relative shadow-2xl max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setIsProductModalOpen(false)}
              className="absolute top-5 left-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 rtl:space-x-reverse mb-6">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
                <ShoppingBag className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">
                  {editingCatalogItem ? 'تعديل منتج في المنيو 🍔' : 'إضافة منتج جديد للمنيو 🍔'}
                </h3>
                <p className="text-xs text-slate-400">أصناف الطعام، المشروبات، والمنتجات العادية مع الأقسام والإضافات</p>
              </div>
            </div>

            <form onSubmit={handleSaveProductSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">اسم المنتج / الصنف:</label>
                <input
                  type="text"
                  value={catNameInput}
                  onChange={(e) => setCatNameInput(e.target.value)}
                  placeholder="مثال: برجر دبل لحم بلدي، قهوة كيمكس، إلخ"
                  className="w-full bg-slate-950 border border-slate-800 focus:border-amber-400 rounded-xl px-4 py-2.5 text-xs text-white outline-none"
                  required
                  autoFocus
                />
              </div>

              {/* 🏷️ Interactive Product Categories Chips */}
              <div className="space-y-2 p-3.5 rounded-2xl bg-slate-950 border border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-amber-400" />
                    <span>القسم / التصنيف (اختر وسماً أو أضف قسماً جديداً):</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowInlineCatAdder(!showInlineCatAdder)}
                    className="text-[11px] text-amber-400 hover:text-amber-300 font-bold flex items-center gap-1"
                  >
                    <span>{showInlineCatAdder ? 'إغلاق ✕' : '+ قسم جديد'}</span>
                  </button>
                </div>

                {/* Inline Quick Category Creator */}
                {showInlineCatAdder && (
                  <div className="p-2.5 rounded-xl bg-slate-900 border border-amber-500/30 flex items-center gap-2 animate-fade-in">
                    <input
                      type="text"
                      value={inlineCatNameInput}
                      onChange={(e) => setInlineCatNameInput(e.target.value)}
                      placeholder="اسم القسم الجديد (مثال: برجر، حلويات، عصائر)..."
                      className="flex-1 bg-slate-950 border border-slate-800 focus:border-amber-400 rounded-lg px-3 py-1.5 text-xs text-white outline-none"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleQuickAddInlineCategory('product');
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => handleQuickAddInlineCategory('product')}
                      className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold shrink-0 transition"
                    >
                      حفظ واختيار
                    </button>
                  </div>
                )}

                {/* Category Chips List */}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {globalCategories
                    .filter((c) => c.type === 'product')
                    .map((cat) => {
                      const isSelected = catCategoryInput === cat.name;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setCatCategoryInput(cat.name)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1 border ${
                            isSelected
                              ? 'bg-amber-500 text-black border-amber-400 shadow-md scale-105'
                              : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                          }`}
                        >
                          <span>{isSelected ? '✓' : ''}</span>
                          <span>{cat.name}</span>
                        </button>
                      );
                    })}
                </div>

                <div className="pt-1.5">
                  <input
                    type="text"
                    value={catCategoryInput}
                    onChange={(e) => setCatCategoryInput(e.target.value)}
                    placeholder="أو اكتب اسم القسم يدوياً هنا..."
                    className="w-full bg-slate-900/60 border border-slate-800 rounded-lg px-3 py-1.5 text-[11px] text-slate-300 outline-none focus:border-amber-400"
                    required
                  />
                </div>
              </div>

              {/* Price & Description */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 block">السعر الأساسي (بالريال):</label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={catPriceInput}
                    onChange={(e) => setCatPriceInput(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="25"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-amber-400 rounded-xl px-4 py-2.5 text-xs font-mono font-bold text-amber-400 text-center outline-none"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 block">الوصف والمكونات (اختياري):</label>
                  <input
                    type="text"
                    value={catDescInput}
                    onChange={(e) => setCatDescInput(e.target.value)}
                    placeholder="مثال: قطعة لحم بلاك أنجوس مع جبنة شيدر صوص خاص"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-amber-400 rounded-xl px-4 py-2.5 text-xs text-white outline-none"
                  />
                </div>
              </div>

              {/* Image Uploader */}
              <div className="space-y-2 p-3 rounded-2xl bg-slate-950 border border-slate-800">
                <label className="text-xs font-bold text-slate-300 block">صورة المنتج (مع ضغط تلقائي للحجم):</label>
                <input
                  ref={catFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleCatImageFileChange}
                  className="hidden"
                />
                <div className="flex items-center gap-3">
                  {catImageUrlInput ? (
                    <div className="relative">
                      <img
                        src={catImageUrlInput}
                        alt="Preview"
                        className="w-14 h-14 rounded-xl object-cover border border-slate-700 bg-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => setCatImageUrlInput('')}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-rose-600 text-white rounded-full flex items-center justify-center text-[10px]"
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <div className="w-14 h-14 rounded-xl bg-slate-900 border border-dashed border-slate-800 flex items-center justify-center text-slate-500 text-xl">
                      🍔
                    </div>
                  )}

                  <div className="flex-1 space-y-1.5">
                    <input
                      type="text"
                      value={catImageUrlInput}
                      onChange={(e) => setCatImageUrlInput(e.target.value)}
                      placeholder="رابط صورة مباشر أو ارفع من جهازك..."
                      className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => catFileInputRef.current?.click()}
                      disabled={isCatImageCompressing}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-bold border border-slate-700 transition"
                    >
                      {isCatImageCompressing ? 'جاري الضغط...' : 'اختر صورة من جهازك'}
                    </button>
                  </div>
                </div>
              </div>

              {/* 🏷️ Quick Tags from Global Modifier Groups */}
              {globalModifierGroups.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-amber-400" />
                      <span>وسوم الإضافات السريعة (اختر من مكتبة الإضافات المسبقة):</span>
                    </span>
                    <span className="text-[10px] text-slate-400">انقر للربط المباشر</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {globalModifierGroups.map((gMod) => {
                      const isAttached = catModifierGroups.some((g) => g.id === gMod.id || g.name === gMod.name);
                      return (
                        <button
                          key={gMod.id}
                          type="button"
                          onClick={() => handleToggleGlobalModifierOnItem(gMod)}
                          className={`px-2.5 py-1 rounded-xl text-xs font-bold transition flex items-center gap-1 border ${
                            isAttached
                              ? 'bg-amber-500 text-black border-amber-400 shadow-sm'
                              : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                          }`}
                        >
                          <span>{isAttached ? '✓' : '+'}</span>
                          <span>{gMod.name}</span>
                          <span className="text-[10px] opacity-75 font-mono">({gMod.options.length})</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Interactive Modifiers Groups Builder */}
              <div className="space-y-3 p-3.5 rounded-2xl bg-slate-950 border border-slate-800">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="text-xs font-bold text-slate-200 block">
                      مجموعات الإضافات المرفقة بهذا المنتج:
                    </label>
                    <span className="text-[10px] text-slate-400">
                      يمكنك تخصيص الأسعار والخيارات الخاصة بهذا الصنف تحديداً
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddModifierGroup}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-400 border border-slate-700 text-xs font-bold flex items-center gap-1 transition"
                  >
                    <Plus className="w-3 h-3" />
                    <span>+ مجموعة مخصصة</span>
                  </button>
                </div>

                {catModifierGroups.map((grp, gIdx) => (
                  <div key={grp.id || gIdx} className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        value={grp.title}
                        onChange={(e) => {
                          const updated = [...catModifierGroups];
                          updated[gIdx].title = e.target.value;
                          setCatModifierGroups(updated);
                        }}
                        placeholder="عنوان المجموعة (مثال: الإضافات)"
                        className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-white font-bold flex-1"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveModifierGroup(grp.id)}
                        className="text-rose-400 hover:text-rose-300 text-xs"
                      >
                        حذف المجموعة ✕
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {grp.options.map((opt, oIdx) => (
                        <div key={opt.id || oIdx} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={opt.name}
                            onChange={(e) => {
                              const updated = [...catModifierGroups];
                              updated[gIdx].options[oIdx].name = e.target.value;
                              setCatModifierGroups(updated);
                            }}
                            placeholder="اسم الإضافة (مثال: جبنة إضافية)"
                            className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-white flex-1"
                          />
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-slate-400">+</span>
                            <input
                              type="number"
                              min="0"
                              step="0.5"
                              value={opt.price_delta}
                              onChange={(e) => {
                                const updated = [...catModifierGroups];
                                updated[gIdx].options[oIdx].price_delta = Number(e.target.value);
                                setCatModifierGroups(updated);
                              }}
                              placeholder="0"
                              className="w-16 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-xs text-center font-mono text-amber-400"
                            />
                            <span className="text-[10px] text-slate-400">ر.س</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveModifierOption(grp.id, opt.id)}
                            className="text-slate-500 hover:text-rose-400 text-xs px-1"
                          >
                            ✕
                          </button>
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={() => handleAddModifierOption(grp.id)}
                        className="text-[11px] text-amber-400 hover:text-amber-300 font-bold block pt-1"
                      >
                        + إضافة خيار جديد للمجموعة
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Channel Visibility Selector */}
              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-300 font-bold">مكان الظهور للعرض والطلب:</span>
                  <span className="text-[10px] text-slate-400">
                    {catShowInPos && catShowInWeb
                      ? 'يظهر في الكاشير وتطبيق الويب'
                      : catShowInPos
                      ? 'حصري لشاشة الكاشير فقط'
                      : catShowInWeb
                      ? 'حصري لتطبيق الويب فقط'
                      : 'مخفي من كلا القناتين'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => { setCatShowInPos(true); setCatShowInWeb(true); }}
                    className={`py-2 px-2.5 rounded-xl font-bold border transition text-center ${
                      catShowInPos && catShowInWeb
                        ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/50'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    🖥️📱 كلاهما
                  </button>
                  <button
                    type="button"
                    onClick={() => { setCatShowInPos(true); setCatShowInWeb(false); }}
                    className={`py-2 px-2.5 rounded-xl font-bold border transition text-center ${
                      catShowInPos && !catShowInWeb
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    🖥️ الكاشير فقط
                  </button>
                  <button
                    type="button"
                    onClick={() => { setCatShowInPos(false); setCatShowInWeb(true); }}
                    className={`py-2 px-2.5 rounded-xl font-bold border transition text-center ${
                      !catShowInPos && catShowInWeb
                        ? 'bg-sky-500/20 text-sky-300 border-sky-500/50'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    📱 الويب فقط
                  </button>
                </div>
              </div>

              {/* Status Toggle */}
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs">
                <span className="text-slate-300 font-medium">حالة التوفر للطلب الفوري:</span>
                <button
                  type="button"
                  onClick={() => setCatIsAvailable(!catIsAvailable)}
                  className={`px-3 py-1 rounded-full text-xs font-bold border transition ${
                    catIsAvailable
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                      : 'bg-rose-500/15 text-rose-400 border-rose-500/40'
                  }`}
                >
                  {catIsAvailable ? '● متاح للطلب' : '○ غير متوفر مؤقتاً'}
                </button>
              </div>

              <div className="pt-2 flex items-center space-x-3 rtl:space-x-reverse">
                <button
                  type="submit"
                  className="flex-1 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-sm transition shadow-md"
                >
                  {editingCatalogItem ? 'حفظ تعديلات المنتج 🍔' : 'إضافة المنتج للمنيو 🍔'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsProductModalOpen(false)}
                  className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 text-xs font-semibold"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 💇‍♂️ Modal: Add / Edit Service (إضافة أو تعديل خدمة وموعد) */}
      {isServiceModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="max-w-xl w-full rounded-3xl p-6 sm:p-8 bg-slate-900 border border-slate-800 relative shadow-2xl max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setIsServiceModalOpen(false)}
              className="absolute top-5 left-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 rtl:space-x-reverse mb-6">
              <div className="w-12 h-12 rounded-2xl bg-blue-500/10 border border-blue-500/30 flex items-center justify-center text-blue-400">
                <Scissors className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">
                  {editingCatalogItem ? 'تعديل خدمة حجز 💇‍♂️' : 'إضافة خدمة جديدة للحجز والمواعيد 💇‍♂️'}
                </h3>
                <p className="text-xs text-slate-400">خدمات الصالون، العناية، الاستشارات، المواعيد والباقات التي تتطلب حجز موعد ومختص</p>
              </div>
            </div>

            <form onSubmit={handleSaveServiceSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">اسم الخدمة:</label>
                <input
                  type="text"
                  value={catNameInput}
                  onChange={(e) => setCatNameInput(e.target.value)}
                  placeholder="مثال: قص وتصفيف شعر VIP، تنظيف بشرة ملكي، استشارة خاصة"
                  className="w-full bg-slate-950 border border-slate-800 focus:border-blue-400 rounded-xl px-4 py-2.5 text-xs text-white outline-none"
                  required
                  autoFocus
                />
              </div>

              {/* 🏷️ Interactive Service Categories Chips */}
              <div className="space-y-2 p-3.5 rounded-2xl bg-slate-950 border border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-blue-400" />
                    <span>قسم الخدمة (اختر وسماً أو أضف قسماً جديداً):</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowInlineCatAdder(!showInlineCatAdder)}
                    className="text-[11px] text-blue-400 hover:text-blue-300 font-bold flex items-center gap-1"
                  >
                    <span>{showInlineCatAdder ? 'إغلاق ✕' : '+ قسم خدمات جديد'}</span>
                  </button>
                </div>

                {/* Inline Quick Service Category Creator */}
                {showInlineCatAdder && (
                  <div className="p-2.5 rounded-xl bg-slate-900 border border-blue-500/30 flex items-center gap-2 animate-fade-in">
                    <input
                      type="text"
                      value={inlineCatNameInput}
                      onChange={(e) => setInlineCatNameInput(e.target.value)}
                      placeholder="اسم قسم الخدمات الجديد (مثال: حلاقة، عناية بالبشرة، سبا)..."
                      className="flex-1 bg-slate-950 border border-slate-800 focus:border-blue-400 rounded-lg px-3 py-1.5 text-xs text-white outline-none"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleQuickAddInlineCategory('service');
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => handleQuickAddInlineCategory('service')}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shrink-0 transition"
                    >
                      حفظ واختيار
                    </button>
                  </div>
                )}

                {/* Service Category Chips List */}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {globalCategories
                    .filter((c) => c.type === 'service')
                    .map((cat) => {
                      const isSelected = catCategoryInput === cat.name;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setCatCategoryInput(cat.name)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1 border ${
                            isSelected
                              ? 'bg-blue-600 text-white border-blue-500 shadow-md scale-105'
                              : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                          }`}
                        >
                          <span>{isSelected ? '✓' : ''}</span>
                          <span>{cat.name}</span>
                        </button>
                      );
                    })}
                </div>

                <div className="pt-1.5">
                  <input
                    type="text"
                    value={catCategoryInput}
                    onChange={(e) => setCatCategoryInput(e.target.value)}
                    placeholder="أو اكتب اسم قسم الخدمة يدوياً..."
                    className="w-full bg-slate-900/60 border border-slate-800 rounded-lg px-3 py-1.5 text-[11px] text-slate-300 outline-none focus:border-blue-400"
                    required
                  />
                </div>
              </div>

              {/* Service Duration & Price */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-300 block">مدة الجلسة (بالدقائق):</label>
                    <span className="text-[10px] text-blue-400 font-mono font-bold">
                      {catDurationInput || 30} دقيقة
                    </span>
                  </div>
                  <input
                    type="number"
                    min="5"
                    step="5"
                    value={catDurationInput}
                    onChange={(e) => setCatDurationInput(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="30"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-blue-400 rounded-xl px-4 py-2 text-xs font-mono text-white text-center outline-none"
                    required
                  />
                  {/* Quick Duration Buttons */}
                  <div className="flex gap-1 pt-0.5">
                    {[15, 30, 45, 60, 90, 120].map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setCatDurationInput(mins)}
                        className={`flex-1 py-1 rounded-lg text-[10px] font-mono font-bold border transition ${
                          catDurationInput === mins
                            ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                            : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                        }`}
                      >
                        {mins}د
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 block">سعر الخدمة (بالريال):</label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={catPriceInput}
                    onChange={(e) => setCatPriceInput(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="50"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-blue-400 rounded-xl px-4 py-2.5 text-xs font-mono font-bold text-amber-400 text-center outline-none"
                    required
                  />
                </div>
              </div>

              {/* Description & Details */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">تفاصيل وما تشمله الخدمة (اختياري):</label>
                <textarea
                  value={catDescInput}
                  onChange={(e) => setCatDescInput(e.target.value)}
                  placeholder="مثال: غسيل شعر مع ماسك ترطيب، وتصفيف سيشوار مع زيت معالج..."
                  rows={2}
                  className="w-full bg-slate-950 border border-slate-800 focus:border-blue-400 rounded-xl px-4 py-2 text-xs text-white outline-none"
                />
              </div>

              {/* Image Uploader */}
              <div className="space-y-2 p-3 rounded-2xl bg-slate-950 border border-slate-800">
                <label className="text-xs font-bold text-slate-300 block">صورة الخدمة (مع ضغط تلقائي للحجم):</label>
                <input
                  ref={catFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleCatImageFileChange}
                  className="hidden"
                />
                <div className="flex items-center gap-3">
                  {catImageUrlInput ? (
                    <div className="relative">
                      <img
                        src={catImageUrlInput}
                        alt="Preview"
                        className="w-14 h-14 rounded-xl object-cover border border-slate-700 bg-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => setCatImageUrlInput('')}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-rose-600 text-white rounded-full flex items-center justify-center text-[10px]"
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <div className="w-14 h-14 rounded-xl bg-slate-900 border border-dashed border-slate-800 flex items-center justify-center text-slate-500 text-xl">
                      💇‍♂️
                    </div>
                  )}

                  <div className="flex-1 space-y-1.5">
                    <input
                      type="text"
                      value={catImageUrlInput}
                      onChange={(e) => setCatImageUrlInput(e.target.value)}
                      placeholder="رابط صورة مباشر أو ارفع من جهازك..."
                      className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => catFileInputRef.current?.click()}
                      disabled={isCatImageCompressing}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-bold border border-slate-700 transition"
                    >
                      {isCatImageCompressing ? 'جاري الضغط...' : 'اختر صورة من جهازك'}
                    </button>
                  </div>
                </div>
              </div>

              {/* 🏷️ Service Upgrades & Add-ons */}
              {globalModifierGroups.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-blue-400" />
                      <span>ترقيات وخيارات الخدمة الإضافية (اختر من مكتبة الإضافات):</span>
                    </span>
                    <span className="text-[10px] text-slate-400">انقر للربط المباشر</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {globalModifierGroups.map((gMod) => {
                      const isAttached = catModifierGroups.some((g) => g.id === gMod.id || g.name === gMod.name);
                      return (
                        <button
                          key={gMod.id}
                          type="button"
                          onClick={() => handleToggleGlobalModifierOnItem(gMod)}
                          className={`px-2.5 py-1 rounded-xl text-xs font-bold transition flex items-center gap-1 border ${
                            isAttached
                              ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                              : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                          }`}
                        >
                          <span>{isAttached ? '✓' : '+'}</span>
                          <span>{gMod.name}</span>
                          <span className="text-[10px] opacity-75 font-mono">({gMod.options.length})</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Interactive Service Modifiers Builder */}
              <div className="space-y-3 p-3.5 rounded-2xl bg-slate-950 border border-slate-800">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="text-xs font-bold text-slate-200 block">
                      خيارات وترقيات مخصصة لهذه الخدمة:
                    </label>
                    <span className="text-[10px] text-slate-400">
                      مثل: إضافة مساج رأس، ماسك إضافي، زيت خاص
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddModifierGroup}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-blue-400 border border-slate-700 text-xs font-bold flex items-center gap-1 transition"
                  >
                    <Plus className="w-3 h-3" />
                    <span>+ ترقية مخصصة</span>
                  </button>
                </div>

                {catModifierGroups.map((grp, gIdx) => (
                  <div key={grp.id || gIdx} className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        value={grp.title}
                        onChange={(e) => {
                          const updated = [...catModifierGroups];
                          updated[gIdx].title = e.target.value;
                          setCatModifierGroups(updated);
                        }}
                        placeholder="عنوان الترقية (مثال: خدمات إضافية)"
                        className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-white font-bold flex-1"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveModifierGroup(grp.id)}
                        className="text-rose-400 hover:text-rose-300 text-xs"
                      >
                        حذف ✕
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {grp.options.map((opt, oIdx) => (
                        <div key={opt.id || oIdx} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={opt.name}
                            onChange={(e) => {
                              const updated = [...catModifierGroups];
                              updated[gIdx].options[oIdx].name = e.target.value;
                              setCatModifierGroups(updated);
                            }}
                            placeholder="اسم الخيار (مثال: صبغة شعر)"
                            className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-white flex-1"
                          />
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-slate-400">+</span>
                            <input
                              type="number"
                              min="0"
                              step="0.5"
                              value={opt.price_delta}
                              onChange={(e) => {
                                const updated = [...catModifierGroups];
                                updated[gIdx].options[oIdx].price_delta = Number(e.target.value);
                                setCatModifierGroups(updated);
                              }}
                              placeholder="0"
                              className="w-16 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-xs text-center font-mono text-amber-400"
                            />
                            <span className="text-[10px] text-slate-400">ر.س</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveModifierOption(grp.id, opt.id)}
                            className="text-slate-500 hover:text-rose-400 text-xs px-1"
                          >
                            ✕
                          </button>
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={() => handleAddModifierOption(grp.id)}
                        className="text-[11px] text-blue-400 hover:text-blue-300 font-bold block pt-1"
                      >
                        + إضافة خيار جديد للترقية
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Channel Visibility Selector */}
              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-300 font-bold">مكان الظهور للعرض والحجز:</span>
                  <span className="text-[10px] text-slate-400">
                    {catShowInPos && catShowInWeb
                      ? 'يظهر في الكاشير وتطبيق الويب'
                      : catShowInPos
                      ? 'حصري لشاشة الكاشير فقط'
                      : catShowInWeb
                      ? 'حصري لتطبيق الويب فقط'
                      : 'مخفي من كلا القناتين'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => { setCatShowInPos(true); setCatShowInWeb(true); }}
                    className={`py-2 px-2.5 rounded-xl font-bold border transition text-center ${
                      catShowInPos && catShowInWeb
                        ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/50'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    🖥️📱 كلاهما
                  </button>
                  <button
                    type="button"
                    onClick={() => { setCatShowInPos(true); setCatShowInWeb(false); }}
                    className={`py-2 px-2.5 rounded-xl font-bold border transition text-center ${
                      catShowInPos && !catShowInWeb
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    🖥️ الكاشير فقط
                  </button>
                  <button
                    type="button"
                    onClick={() => { setCatShowInPos(false); setCatShowInWeb(true); }}
                    className={`py-2 px-2.5 rounded-xl font-bold border transition text-center ${
                      !catShowInPos && catShowInWeb
                        ? 'bg-sky-500/20 text-sky-300 border-sky-500/50'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    📱 الويب فقط
                  </button>
                </div>
              </div>

              {/* Status Toggle */}
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs">
                <span className="text-slate-300 font-medium">حالة التوفر للحجز والمواعيد:</span>
                <button
                  type="button"
                  onClick={() => setCatIsAvailable(!catIsAvailable)}
                  className={`px-3 py-1 rounded-full text-xs font-bold border transition ${
                    catIsAvailable
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                      : 'bg-rose-500/15 text-rose-400 border-rose-500/40'
                  }`}
                >
                  {catIsAvailable ? '● متاحة للحجز' : '○ معطلة مؤقتاً'}
                </button>
              </div>

              <div className="pt-2 flex items-center space-x-3 rtl:space-x-reverse">
                <button
                  type="submit"
                  className="flex-1 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-sm transition shadow-md"
                >
                  {editingCatalogItem ? 'حفظ تعديلات الخدمة 💇‍♂️' : 'إضافة الخدمة للحجز 💇‍♂️'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsServiceModalOpen(false)}
                  className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 text-xs font-semibold"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 💇‍♂️ Modal: Add / Edit Specialist (إضافة أو تعديل مختص / موظف خدمة) */}
      {isSpecialistModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="max-w-md w-full rounded-3xl p-6 sm:p-8 bg-slate-900 border border-slate-800 relative shadow-2xl max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setIsSpecialistModalOpen(false)}
              className="absolute top-5 left-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 rtl:space-x-reverse mb-6">
              <div className="w-12 h-12 rounded-2xl bg-blue-500/10 border border-blue-500/30 flex items-center justify-center text-blue-400">
                <UserCheck className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">
                  {editingSpecialist ? 'تعديل بيانات المختص' : 'إضافة مختص / مقدم خدمة جديد'}
                </h3>
                <p className="text-xs text-slate-400">حدد الاسم، التخصص، الجوال، وأوقات العمل</p>
              </div>
            </div>

            <form onSubmit={handleSaveSpecialistSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">اسم المختص / الموظف:</label>
                <input
                  type="text"
                  value={specNameInput}
                  onChange={(e) => setSpecNameInput(e.target.value)}
                  placeholder="مثال: أحمد الحلاق أو د. سارة"
                  className="w-full bg-slate-950 border border-slate-800 focus:border-blue-400 rounded-xl px-4 py-2.5 text-xs text-white outline-none"
                  required
                />
              </div>

              {/* 🏢 Branch Selection for Specialist */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">فرع العمل المخصص للمختص:</label>
                <select
                  value={specBranchIdInput}
                  onChange={(e) => setSpecBranchIdInput(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 focus:border-blue-400 rounded-xl px-4 py-2.5 text-xs text-white outline-none"
                >
                  <option value="">📍 جميع الفروع (متاح بكل الفروع)</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} {b.city ? `(${b.city})` : ''} {b.is_main ? '⭐' : ''}
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-slate-500">
                  عند تخصيص فرع، سيظهر هذا المختص فقط للعملاء عند اختيارهم هذا الفرع حصراً لمنع خلط المواعيد.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">المسمى الوظيفي / التخصص:</label>
                <input
                  type="text"
                  value={specSpecialtyInput}
                  onChange={(e) => setSpecSpecialtyInput(e.target.value)}
                  placeholder="مثال: أخصائي حلاقة وتصفيف، أخصائية عناية..."
                  className="w-full bg-slate-950 border border-slate-800 focus:border-blue-400 rounded-xl px-4 py-2.5 text-xs text-white outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">رقم الجوال (اختياري للتواصل):</label>
                <input
                  type="tel"
                  value={specPhoneInput}
                  onChange={(e) => setSpecPhoneInput(e.target.value)}
                  placeholder="05xxxxxxxx"
                  dir="ltr"
                  className="w-full bg-slate-950 border border-slate-800 focus:border-blue-400 rounded-xl px-4 py-2.5 text-xs font-mono text-white text-center outline-none"
                />
              </div>

              {/* Image / Avatar Uploader */}
              <div className="space-y-2 p-3 rounded-2xl bg-slate-950 border border-slate-800">
                <label className="text-xs font-bold text-slate-300 block">صورة المختص / الموظف (مع ضغط تلقائي للحجم):</label>
                <input
                  ref={specFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleSpecAvatarFileChange}
                  className="hidden"
                />
                <div className="flex items-center gap-3">
                  {specAvatarUrlInput ? (
                    <div className="relative shrink-0">
                      <img
                        src={specAvatarUrlInput}
                        alt="Specialist Avatar"
                        className="w-14 h-14 rounded-2xl object-cover border border-slate-700 bg-slate-900 shadow-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setSpecAvatarUrlInput('')}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-rose-600 hover:bg-rose-500 text-white rounded-full flex items-center justify-center text-[10px] shadow"
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <div className="w-14 h-14 rounded-2xl bg-slate-900 border border-dashed border-slate-800 flex items-center justify-center text-slate-500 text-xl shrink-0">
                      💇‍♂️
                    </div>
                  )}

                  <div className="flex-1 space-y-1.5">
                    <input
                      type="text"
                      value={specAvatarUrlInput}
                      onChange={(e) => setSpecAvatarUrlInput(e.target.value)}
                      placeholder="رابط صورة مباشر أو ارفع من جهازك..."
                      className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-blue-400"
                    />
                    <button
                      type="button"
                      onClick={() => specFileInputRef.current?.click()}
                      disabled={isSpecImageCompressing}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-bold border border-slate-700 transition flex items-center gap-1.5"
                    >
                      <span>{isSpecImageCompressing ? 'جاري الضغط...' : 'اختر صورة من جهازك 📷'}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* 🏷️ Service Categories / Specialties (أقسام وتخصصات المختص) */}
              <div className="space-y-2 p-3.5 rounded-2xl bg-slate-950 border border-slate-800">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-200 block">
                    الأقسام والخدمات المؤهل لها (تحديد متعدد):
                  </label>
                  <span className="text-[10px] text-blue-400 font-mono font-bold">
                    {specCategoriesInput.includes('ALL')
                      ? '⭐ شامل كل الأقسام'
                      : `${specCategoriesInput.length} أقسام محددة`}
                  </span>
                </div>
                <p className="text-[10px] text-slate-400">
                  لن يظهر هذا المختص للعميل إلا عند طلب الخدمات التابعة للأقسام المحددة هنا
                </p>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {/* Option: ALL */}
                  <button
                    type="button"
                    onClick={() => {
                      if (specCategoriesInput.includes('ALL')) {
                        setSpecCategoriesInput([]);
                      } else {
                        setSpecCategoriesInput(['ALL']);
                      }
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1 border ${
                      specCategoriesInput.includes('ALL')
                        ? 'bg-amber-500 text-black border-amber-400 shadow-md font-extrabold'
                        : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                    }`}
                  >
                    <span>{specCategoriesInput.includes('ALL') ? '✓' : ''}</span>
                    <span>⭐ جميع الأقسام (شامل)</span>
                  </button>

                  {/* Dynamic Service Categories */}
                  {globalCategories
                    .filter((c) => c.type === 'service')
                    .map((cat) => {
                      const isSelected =
                        !specCategoriesInput.includes('ALL') && specCategoriesInput.includes(cat.name);
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => {
                            let next: string[];
                            if (specCategoriesInput.includes('ALL')) {
                              next = [cat.name];
                            } else if (specCategoriesInput.includes(cat.name)) {
                              next = specCategoriesInput.filter((c) => c !== cat.name);
                            } else {
                              next = [...specCategoriesInput, cat.name];
                            }
                            if (next.length === 0) next = ['ALL'];
                            setSpecCategoriesInput(next);
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1 border ${
                            isSelected
                              ? 'bg-blue-600 text-white border-blue-500 shadow-md font-bold'
                              : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                          }`}
                        >
                          <span>{isSelected ? '✓' : ''}</span>
                          <span>{cat.name}</span>
                        </button>
                      );
                    })}
                </div>
              </div>

              {/* Working Hours */}
              <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                <label className="text-xs font-bold text-slate-200 block">ساعات العمل المتاحة للحجز:</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <TimePicker12h
                    label="من الساعة:"
                    value={specStartTime}
                    onChange={setSpecStartTime}
                    defaultPeriod="AM"
                  />
                  <TimePicker12h
                    label="إلى الساعة:"
                    value={specEndTime}
                    onChange={setSpecEndTime}
                    defaultPeriod="PM"
                  />
                </div>
              </div>

              {/* Working Days */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">أيام العمل الأسبوعية:</label>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'Sun', label: 'الأحد' },
                    { id: 'Mon', label: 'الاثنين' },
                    { id: 'Tue', label: 'الثلاثاء' },
                    { id: 'Wed', label: 'الأربعاء' },
                    { id: 'Thu', label: 'الخميس' },
                    { id: 'Fri', label: 'الجمعة' },
                    { id: 'Sat', label: 'السبت' },
                  ].map((day) => {
                    const isSelected = specWorkingDays.includes(day.id);
                    return (
                      <button
                        key={day.id}
                        type="button"
                        onClick={() => {
                          if (isSelected) {
                            setSpecWorkingDays(specWorkingDays.filter((d) => d !== day.id));
                          } else {
                            setSpecWorkingDays([...specWorkingDays, day.id]);
                          }
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition border ${
                          isSelected
                            ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                            : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                        }`}
                      >
                        {day.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 flex items-center space-x-3 rtl:space-x-reverse">
                <button
                  type="submit"
                  className="flex-1 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-sm transition shadow-md"
                >
                  حفظ المختص
                </button>
                <button
                  type="button"
                  onClick={() => setIsSpecialistModalOpen(false)}
                  className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 text-xs font-semibold"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 🏷️ Modal: Add / Edit Global Category */}
      {isCategoryModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="max-w-sm w-full max-h-[88dvh] overflow-y-auto rounded-3xl p-5 sm:p-8 bg-slate-900 border border-slate-800 relative shadow-2xl">
            <button
              type="button"
              onClick={() => setIsCategoryModalOpen(false)}
              className="absolute top-5 left-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 rtl:space-x-reverse mb-6">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
                <Layers className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">
                  {editingCategory ? 'تعديل القسم' : 'إضافة قسم جديد'}
                </h3>
                <p className="text-xs text-slate-400">حدد اسم ونوع القسم للمنتجات أو الخدمات</p>
              </div>
            </div>

            <form onSubmit={handleSaveCategorySubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">اسم القسم:</label>
                <input
                  type="text"
                  value={categoryNameInput}
                  onChange={(e) => setCategoryNameInput(e.target.value)}
                  placeholder="مثال: وجبات رئيسية، مشروبات باردة، خدمات الحلاقة..."
                  className="w-full bg-slate-950 border border-slate-800 focus:border-amber-400 rounded-xl px-4 py-2.5 text-xs text-white outline-none"
                  required
                  autoFocus
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">نوع القسم:</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCategoryTypeInput('product')}
                    className={`p-2.5 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                      categoryTypeInput === 'product'
                        ? 'bg-amber-500/10 border-amber-500/40 text-amber-300 shadow-sm'
                        : 'bg-slate-950 border-slate-800 text-slate-400'
                    }`}
                  >
                    <span>🍔 منتجات ومنيو</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCategoryTypeInput('service')}
                    className={`p-2.5 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                      categoryTypeInput === 'service'
                        ? 'bg-blue-500/10 border-blue-500/40 text-blue-300 shadow-sm'
                        : 'bg-slate-950 border-slate-800 text-slate-400'
                    }`}
                  >
                    <span>💇‍♂️ خدمات ومواعيد</span>
                  </button>
                </div>
              </div>

              <div className="pt-2 flex items-center space-x-3 rtl:space-x-reverse">
                <button
                  type="submit"
                  className="flex-1 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-sm transition shadow-md"
                >
                  حفظ القسم
                </button>
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(false)}
                  className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 text-xs font-semibold"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 🏷️ Modal: Add / Edit Global Modifier Group */}
      {isModifierGroupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="max-w-md w-full rounded-3xl p-6 sm:p-8 bg-slate-900 border border-slate-800 relative shadow-2xl max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setIsModifierGroupModalOpen(false)}
              className="absolute top-5 left-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 rtl:space-x-reverse mb-6">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
                <Tag className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">
                  {editingModifierGroup ? 'تعديل مجموعة الإضافات' : 'إضافة مجموعة خيارات جديدة'}
                </h3>
                <p className="text-xs text-slate-400">حدد اسم المجموعة، الوسم، والخيارات مع فارق السعر</p>
              </div>
            </div>

            <form onSubmit={handleSaveModifierGroupSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 block">اسم المجموعة:</label>
                  <input
                    type="text"
                    value={modGroupNameInput}
                    onChange={(e) => setModGroupNameInput(e.target.value)}
                    placeholder="مثال: حجم المشروب"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-amber-400 rounded-xl px-4 py-2.5 text-xs text-white outline-none font-bold"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 block">الوسم التعريفي (Tag):</label>
                  <input
                    type="text"
                    value={modGroupTagInput}
                    onChange={(e) => setModGroupTagInput(e.target.value)}
                    placeholder="size أو sauce"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-amber-400 rounded-xl px-4 py-2.5 text-xs font-mono text-white outline-none"
                  />
                </div>
              </div>

              {/* Behavior toggles */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setModGroupRequired(!modGroupRequired)}
                  className={`p-2.5 rounded-xl border font-bold transition flex items-center justify-center gap-1 ${
                    modGroupRequired
                      ? 'bg-amber-500/10 border-amber-500/40 text-amber-300'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  <span>{modGroupRequired ? '⚠️ إجباري الاختيار' : '💡 اختياري'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setModGroupAllowMultiple(!modGroupAllowMultiple)}
                  className={`p-2.5 rounded-xl border font-bold transition flex items-center justify-center gap-1 ${
                    modGroupAllowMultiple
                      ? 'bg-amber-500/10 border-amber-500/40 text-amber-300'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  <span>{modGroupAllowMultiple ? 'متعدد الخيارات' : 'خيار واحد فقط'}</span>
                </button>
              </div>

              {/* Options Builder */}
              <div className="space-y-2 p-3.5 rounded-2xl bg-slate-950 border border-slate-800">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-200 block">الخيارات والأسعار الإضافية:</label>
                  <button
                    type="button"
                    onClick={handleAddOptionToGlobalGroup}
                    className="text-xs text-amber-400 hover:text-amber-300 font-bold"
                  >
                    + إضافة خيار
                  </button>
                </div>

                <div className="space-y-2">
                  {modGroupOptions.map((opt, idx) => (
                    <div key={opt.id || idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={opt.name}
                        onChange={(e) => {
                          const updated = [...modGroupOptions];
                          updated[idx].name = e.target.value;
                          setModGroupOptions(updated);
                        }}
                        placeholder="اسم الخيار (مثال: حجم كبير، صوص ثوم...)"
                        className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white flex-1"
                        required
                      />
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] text-slate-400">+</span>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={opt.price_delta}
                          onChange={(e) => {
                            const updated = [...modGroupOptions];
                            updated[idx].price_delta = Number(e.target.value);
                            setModGroupOptions(updated);
                          }}
                          placeholder="0"
                          className="w-16 bg-slate-900 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-center font-mono text-amber-400"
                        />
                        <span className="text-[10px] text-slate-400">ر.س</span>
                      </div>
                      {modGroupOptions.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveOptionFromGlobalGroup(opt.id)}
                          className="text-slate-500 hover:text-rose-400 text-xs px-1"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-2 flex items-center space-x-3 rtl:space-x-reverse">
                <button
                  type="submit"
                  className="flex-1 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-sm transition shadow-md"
                >
                  حفظ مجموعة الخيارات
                </button>
                <button
                  type="button"
                  onClick={() => setIsModifierGroupModalOpen(false)}
                  className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 text-xs font-semibold"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ➕ Modal: Add / Edit Privilege & Coupon */}
      {isPrivilegeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="max-w-lg w-full rounded-3xl p-6 sm:p-8 bg-slate-900 border border-slate-800 relative shadow-2xl max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setIsPrivilegeModalOpen(false)}
              className="absolute top-5 left-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 rtl:space-x-reverse mb-6">
              <div className="w-12 h-12 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300">
                <Gift className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">
                  {editingPrivilege ? 'تعديل الامتياز / الكوبون' : 'إضافة امتياز / كوبون جديد'}
                </h3>
                <p className="text-xs text-slate-400">
                  {loyaltyCopy.isStamps
                    ? 'حدد التكلفة بالأختام (أو 0 لعرض مجاني)، المخزون الأقصى، وساعات الصرف المسموحة'
                    : loyaltyCopy.isCashback
                    ? 'حدد التكلفة من الرصيد، المخزون الأقصى، وساعات الصرف المسموحة'
                    : 'حدد التكلفة بالنقاط، المخزون الأقصى، وساعات الصرف المسموحة'}
                </p>
              </div>
            </div>

            <form onSubmit={handleSavePrivilegeSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">عنوان العرض / الكوبون</label>
                <input
                  type="text"
                  value={privTitleInput}
                  onChange={(e) => setPrivTitleInput(e.target.value)}
                  placeholder="مثال: خصم 20%، مشروب مجاني..."
                  className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-600 outline-none transition"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">وصف وتفاصيل الامتياز</label>
                <textarea
                  value={privDescInput}
                  onChange={(e) => setPrivDescInput(e.target.value)}
                  rows={2}
                  placeholder="شرح شروط ومميزات هذا العرض للعميل..."
                  className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl px-4 py-2 text-xs text-white placeholder-slate-600 outline-none transition"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 block">
                    {loyaltyCopy.isStamps
                      ? 'التكلفة بالأختام (0 = مجاني)'
                      : loyaltyCopy.isCashback
                      ? 'التكلفة من الرصيد (ر.س)'
                      : 'التكلفة بالنقاط (Points)'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={privCostPoints}
                    onChange={(e) => setPrivCostPoints(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder={loyaltyCopy.isStamps ? '0' : loyaltyCopy.isCashback ? '25' : '50'}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl px-4 py-2.5 text-sm font-mono font-bold text-white outline-none transition"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 block">المخزون الإجمالي المتاح</label>
                  <input
                    type="number"
                    min="1"
                    value={privQuantityLimit}
                    onChange={(e) => setPrivQuantityLimit(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="فارغ = لا نهائي"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl px-4 py-2.5 text-sm font-mono text-white placeholder-slate-600 outline-none transition"
                  />
                  <span className="text-[10px] text-slate-500 block">إجمالي ما يمكن صرفه</span>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 block">الحد لكل عميل</label>
                  <input
                    type="number"
                    min="1"
                    value={privPerCustomerLimit}
                    onChange={(e) => setPrivPerCustomerLimit(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="مثلاً: 1"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl px-4 py-2.5 text-sm font-mono font-bold text-white placeholder-slate-600 outline-none transition"
                  />
                  <span className="text-[10px] text-slate-500 block">مرات الشراء المسموحة</span>
                </div>
              </div>

              {loyaltyCopy.supportsTiers && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 block">الرتبة المطلوبة لفتح العرض</label>
                  <select
                    value={privRequiredTierId}
                    onChange={(e) => setPrivRequiredTierId(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-slate-700 rounded-xl px-4 py-2.5 text-xs text-white outline-none font-medium"
                  >
                    <option value="">متاح لجميع العملاء (ضيف فما فوق)</option>
                    {tiers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.tier_name} ({t.required_xp} XP)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Time-Lock Hours (12h AM/PM with preset minutes) */}
              <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5">
                <label className="text-xs font-bold text-slate-200 flex items-center space-x-1.5 rtl:space-x-reverse">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  <span>ساعات الصرف المسموحة للكوبون (نظام 12 ساعة):</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <TimePicker12h
                    label="من الساعة:"
                    value={privStartTime}
                    onChange={setPrivStartTime}
                    defaultPeriod="PM"
                  />
                  <TimePicker12h
                    label="إلى الساعة:"
                    value={privEndTime}
                    onChange={setPrivEndTime}
                    defaultPeriod="PM"
                  />
                </div>
                <p className="text-[10px] text-slate-500 leading-tight">
                  * إذا تركته فارغاً سيكون الكوبون متاحاً للصرف 24/7 دون تجميد.
                </p>
              </div>

              {/* Privilege Image Upload with Auto-Compression */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-slate-300 block">
                  صورة العرض / الكوبون:
                </label>

                <input
                  ref={privFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePrivFileChange}
                  className="hidden"
                />

                <div className="flex items-center space-x-4 rtl:space-x-reverse">
                  {privImageUrl ? (
                    <div className="relative group shrink-0">
                      <img
                        src={privImageUrl}
                        alt="Privilege Preview"
                        className="w-16 h-16 rounded-2xl object-cover border border-slate-700 shadow-md bg-slate-950"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setPrivImageUrl('');
                          setPrivLogoStats(null);
                        }}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-rose-600 text-white rounded-full flex items-center justify-center text-[10px] shadow hover:bg-rose-500 transition"
                        title="حذف الصورة"
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <div className="w-16 h-16 rounded-2xl bg-slate-900 border-2 border-dashed border-slate-800 flex items-center justify-center text-slate-500 shrink-0">
                      <ImageIcon className="w-6 h-6" />
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => privFileInputRef.current?.click()}
                    disabled={isPrivCompressing}
                    className="py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center space-x-2 rtl:space-x-reverse transition"
                  >
                    <Upload className="w-4 h-4 text-slate-400" />
                    <span>{isPrivCompressing ? 'جاري ضغط الصورة...' : 'اختر صورة من جهازك'}</span>
                  </button>
                </div>

                {privLogoStats && (
                  <p className="text-[11px] text-emerald-400 font-medium">
                    تم ضغط الصورة بنسبة <strong>{privLogoStats.savingsPercent}%</strong> (الحجم: {privLogoStats.compressedSizeKB} KB)
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between pt-2">
                <label className="flex items-center space-x-2 rtl:space-x-reverse text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={privIsActive}
                    onChange={(e) => setPrivIsActive(e.target.checked)}
                    className="w-4 h-4 rounded bg-slate-900 border-slate-700 text-amber-500"
                  />
                  <span>تفعيل هذا الامتياز (Active)</span>
                </label>

                <label className="flex items-center space-x-2 rtl:space-x-reverse text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={privIsHidden}
                    onChange={(e) => setPrivIsHidden(e.target.checked)}
                    className="w-4 h-4 rounded bg-slate-900 border-slate-700 text-amber-500"
                  />
                  <span>إخفاء العرض عن العملاء (Hidden)</span>
                </label>
              </div>

              {privFormError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-semibold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{privFormError}</span>
                </div>
              )}

              <div className="pt-3 flex items-center space-x-3 rtl:space-x-reverse border-t border-slate-800">
                <button
                  type="submit"
                  disabled={isSavingPrivilege}
                  className="flex-1 py-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 disabled:cursor-not-allowed text-black font-extrabold text-sm transition shadow-md"
                >
                  {isSavingPrivilege ? 'جاري الحفظ...' : editingPrivilege ? 'حفظ التعديلات' : 'إنشاء الامتياز والكوبون'}
                </button>
                <button
                  type="button"
                  disabled={isSavingPrivilege}
                  onClick={() => setIsPrivilegeModalOpen(false)}
                  className="px-4 py-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-400 text-xs font-semibold"
                >
                  إلغاء
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* 💳 Modal: Cashier Capacity Paywall (200 SAR One-time) */}
      {isCashierPaywallOpen && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-fade-in">
          <div className="max-w-md w-full max-h-[88dvh] overflow-y-auto rounded-3xl p-5 sm:p-8 bg-slate-900 border border-amber-500/30 relative shadow-2xl">
            <div className="absolute top-0 right-0 w-48 h-48 bg-amber-500/10 rounded-full blur-3xl pointer-events-none -mr-16 -mt-16"></div>

            <button
              onClick={() => setIsCashierPaywallOpen(false)}
              className="absolute top-5 left-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition z-10"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="relative z-10 space-y-5">
              <div className="flex items-center space-x-3.5 rtl:space-x-reverse">
                <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shadow-inner">
                  <CreditCard className="w-7 h-7" />
                </div>
                <div>
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 text-[10px] font-black uppercase tracking-wider">
                    ترقية الطاقة الاستيعابية
                  </span>
                  <h3 className="text-xl font-black text-white mt-1">
                    {!activeStoreModules.pos ? 'إضافة مقعد ماسح ولاء إضافي' : 'إضافة مقعد كاشير إضافي'}
                  </h3>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                <div className="flex items-baseline justify-between border-b border-slate-800/80 pb-3">
                  <span className="text-xs text-slate-400 font-medium">رسوم التأسيس والربط:</span>
                  <div className="flex items-baseline gap-1">
                    <span className="text-2xl font-black text-amber-400 font-mono">200</span>
                    <span className="text-xs font-bold text-slate-300">ريال سعودي</span>
                  </div>
                </div>

                <div className="text-xs text-slate-400 space-y-2">
                  <div className="flex items-center space-x-2 rtl:space-x-reverse text-slate-300">
                    <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>رسوم تأسيس تُدفع لمرة واحدة فقط (One-time Setup)</span>
                  </div>
                  <div className="flex items-center space-x-2 rtl:space-x-reverse text-slate-300">
                    <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>صلاحيات مستقلة وسجل تدقيق أمني (Audit Trail) خاص بكل موظف</span>
                  </div>
                  <div className="flex items-center space-x-2 rtl:space-x-reverse text-slate-300">
                    <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>
                      {!activeStoreModules.pos
                        ? 'تفعيل فوري للمقعد دون انقطاع العمل في أجهزة مسح الولاء'
                        : 'تفعيل فوري للمقعد دون انقطاع العمل في نقاط البيع'}
                    </span>
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed text-center">
                لقد بلغت الحد الأقصى الافتراضي ({storeWallet?.cashier_limit || 2} {!activeStoreModules.pos ? 'حسابات موظفي مسح ولاء' : 'حسابات كاشير'}). يمكنك إتمام التفعيل الفوري الآن للمتابعة.
              </p>

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={handlePurchaseExtraCashier}
                  disabled={isProcessingUpgrade}
                  className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-black font-black text-sm shadow-lg shadow-amber-500/20 transition flex items-center justify-center space-x-2 rtl:space-x-reverse disabled:opacity-50"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>{isProcessingUpgrade ? 'جاري التفعيل ومعالجة الطلب...' : 'دفع 200 ر.س وتفعيل فوري (Sandbox) 💳'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsCashierPaywallOpen(false)}
                  className="w-full py-2.5 rounded-xl bg-transparent hover:bg-slate-800 text-slate-400 text-xs font-semibold transition text-center"
                >
                  إلغاء والعودة
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ⚠️ Modal: Security Warning on Granting Manual Phone Input */}
      {securityWarningStaff && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="max-w-md w-full max-h-[88dvh] overflow-y-auto rounded-3xl p-5 sm:p-8 bg-slate-900 border border-rose-500/40 relative shadow-2xl">
            <div className="absolute top-0 right-0 w-48 h-48 bg-rose-500/10 rounded-full blur-3xl pointer-events-none -mr-16 -mt-16"></div>

            <div className="relative z-10 space-y-5">
              <div className="flex items-center space-x-3.5 rtl:space-x-reverse">
                <div className="w-14 h-14 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400 shadow-inner">
                  <AlertTriangle className="w-7 h-7" />
                </div>
                <div>
                  <span className="px-2.5 py-0.5 rounded-full bg-rose-500/10 border border-rose-500/20 text-rose-400 text-[10px] font-black uppercase tracking-wider">
                    تحذير أمني عالي الخطورة
                  </span>
                  <h3 className="text-lg font-black text-white mt-1">صلاحية إدخال الجوال يدوياً</h3>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-rose-950/20 border border-rose-900/40 text-rose-200 text-xs space-y-2.5 leading-relaxed">
                <p>
                  أنت على وشك منح الموظف <strong className="text-white underline">{securityWarningStaff.name}</strong> إمكانية إدخال أرقام الجوالات يدوياً في {!activeStoreModules.pos ? 'شاشة مسح الولاء' : 'شاشة الكاشير'}.
                </p>
                <div className="p-3 rounded-xl bg-black/40 border border-rose-800/30 space-y-1 text-[11px] text-slate-300">
                  <p className="font-bold text-rose-300">⚠️ المخاطر المحتملة (Risk of Fraud):</p>
                  <p>• قد يقوم الموظف بتسجيل نقاط لحسابات وهمية أو أشخاص غير متواجدين في المتجر.</p>
                  <p>• النظام الآمن الموصى به يعتمد حصرياً على مسح كاميرا QR لإثبات الحضور الفعلي للعميل.</p>
                  <p>• سيتم وسم وتتبع أي عملية يدوية في سجل التدقيق المالي والأمني (Audit Logs).</p>
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleConfirmGrantManualPermission}
                  className="w-full py-3.5 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs shadow-lg shadow-rose-600/20 transition flex items-center justify-center space-x-2 rtl:space-x-reverse"
                >
                  <Unlock className="w-4 h-4" />
                  <span>أتحمل المسؤولية، تأكيد ومنح الصلاحية للموظف</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSecurityWarningStaff(null)}
                  className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition text-center"
                >
                  تراجع (الإبقاء على الوضع الآمن فقط)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ⚠️ Modal: WhatsApp Quota Exhausted */}
      {isQuotaExhaustedModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-fade-in">
          <div className="max-w-md w-full max-h-[88dvh] overflow-y-auto rounded-3xl p-5 sm:p-8 bg-slate-900 border border-amber-500/30 relative shadow-2xl">
            <button
              onClick={() => setIsQuotaExhaustedModalOpen(false)}
              className="absolute top-5 left-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="space-y-4 text-center">
              <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 mx-auto">
                <AlertCircle className="w-7 h-7" />
              </div>

              <h3 className="text-lg font-black text-white">
                تم استهلاك رصيد رسائل واتساب الشهري
              </h3>

              <p className="text-xs text-slate-400 leading-relaxed">
                لقد استنفدت كامل الباقة الشهرية لرسائل واتساب المباشرة ({storeWallet?.wa_quota ?? 0} رسالة متبقية). يمكنك دائماً استخدام ميزة التوجيه المباشر المجاني wa.me أو شحن رصيد إضافي.
              </p>

              <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-300 text-right space-y-1.5 font-mono">
                <div className="flex justify-between">
                  <span className="text-slate-500">الرصيد المتاح:</span>
                  <span className="text-rose-400 font-bold">0 رسالة</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">حالة التجديد:</span>
                  <span className="text-slate-300">أول كل شهر ميلادي تلقائياً</span>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setIsQuotaExhaustedModalOpen(false)}
                  className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs transition"
                >
                  حسناً، فهمت ذلك
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ⚡ Modal: Upgrade Proration Breakdown (سعر الباقة - الرصيد المتبقي = الصافي المطلوب) */}
      {upgradeBreakdownModal && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-fade-in" dir="rtl">
          <div className="max-w-md w-full max-h-[88dvh] overflow-y-auto rounded-3xl p-5 sm:p-7 bg-slate-900 border border-amber-500/40 relative shadow-2xl space-y-6">
            <div className="absolute top-0 right-0 w-48 h-48 bg-amber-500/10 rounded-full blur-3xl pointer-events-none -mr-16 -mt-16"></div>

            <div className="flex items-center justify-between pb-3 border-b border-slate-800 relative z-10">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 font-bold">
                  ⚡
                </div>
                <div>
                  <h4 className="text-base font-black text-white">تفاصيل ترقية الباقة والخصم</h4>
                  <span className="text-[11px] text-slate-400">حساب الفروقات التناسبية المعتمد</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUpgradeBreakdownModal(null)}
                className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 relative z-10 text-xs">
              {/* Target Plan Header */}
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between">
                <div>
                  <span className="text-[10px] text-slate-400 font-bold block mb-0.5">الباقة الجديدة المطلوبة:</span>
                  <span className="text-base font-black text-white">{upgradeBreakdownModal.plan.name}</span>
                </div>
                <div className="text-left">
                  <span className={`text-[11px] font-bold px-3 py-1 rounded-full ${
                    upgradeBreakdownModal.targetCycle === 'YEARLY'
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                  }`}>
                    {upgradeBreakdownModal.targetCycle === 'YEARLY' ? 'سنوي (وفرت شهرين 🎁)' : 'شهري'}
                  </span>
                </div>
              </div>

              {/* Formula & Financial Breakdown */}
              <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800/80 space-y-2.5">
                <div className="flex items-center justify-between text-slate-300">
                  <span>سعر الباقة المستهدفة ({upgradeBreakdownModal.targetCycle === 'YEARLY' ? 'سنوياً' : 'شهرياً'}):</span>
                  <span className="font-mono font-bold text-white">{upgradeBreakdownModal.originalPrice.toLocaleString()} ر.س</span>
                </div>

                {upgradeBreakdownModal.unusedCredit > 0 && (
                  <div className="flex items-center justify-between text-emerald-400 font-bold bg-emerald-500/10 p-2.5 rounded-xl border border-emerald-500/20">
                    <div className="flex items-center gap-1.5">
                      <span>💡 رصيد باقتك السابقة المخصوم:</span>
                      <span className="text-[10px] text-emerald-300/80">({upgradeBreakdownModal.remainingDays} يوم متبقي)</span>
                    </div>
                    <span className="font-mono font-black">-{upgradeBreakdownModal.unusedCredit.toLocaleString()} ر.س</span>
                  </div>
                )}

                <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-slate-400 text-[11px]">
                  <span>المبلغ قبل الضريبة:</span>
                  <span className="font-mono">{upgradeBreakdownModal.netBeforeVat.toLocaleString()} ر.س</span>
                </div>

                <div className="flex items-center justify-between text-slate-400 text-[11px]">
                  <span>ضريبة القيمة المضافة (15%):</span>
                  <span className="font-mono">{upgradeBreakdownModal.vatAmount.toLocaleString()} ر.س</span>
                </div>

                <div className="pt-3 border-t-2 border-dashed border-slate-800 flex items-baseline justify-between">
                  <span className="text-sm font-black text-amber-400">الصافي المطلوب دفعه الآن:</span>
                  <div className="text-left">
                    <span className="text-2xl font-black font-mono text-emerald-400">
                      {upgradeBreakdownModal.netAmount.toLocaleString()}
                    </span>
                    <span className="text-xs text-slate-400 font-bold mr-1">ر.س (شامل الضريبة)</span>
                  </div>
                </div>
              </div>

              {isWhatsappTransferMode && platformPaymentConfig?.bank_details && (
                <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-1.5 text-right">
                  <span className="text-xs font-black text-emerald-300 block">🏦 بيانات التحويل البنكي الرسمية:</span>
                  <div className="text-[11px] text-slate-200 space-y-1">
                    <div>البنك: <strong>{platformPaymentConfig.bank_details.bank_name}</strong></div>
                    <div>اسم الحساب: <strong>{platformPaymentConfig.bank_details.account_name}</strong></div>
                    {platformPaymentConfig.bank_details.iban && (
                      <div className="font-mono text-amber-300 select-all" dir="ltr">
                        IBAN: {platformPaymentConfig.bank_details.iban}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="pt-2 flex items-center gap-3 relative z-10">
              <button
                type="button"
                onClick={() => setUpgradeBreakdownModal(null)}
                className="flex-1 py-3 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-400 hover:text-white font-bold text-xs border border-slate-800 transition"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmUpgradeCheckout}
                className="flex-2 w-full py-3 rounded-xl bg-gradient-to-r from-emerald-500 via-emerald-400 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs shadow-xl shadow-emerald-500/20 transition flex items-center justify-center gap-2"
              >
                <span>
                  {isWhatsappTransferMode
                    ? 'إرسال طلب التحويل والتفعيل عبر الواتساب 💬'
                    : 'المتابعة للسداد وتأكيد الترقية 💳'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 💳 Online / Sandbox Payment Checkout Modal */}
      {sandboxPaymentConfig && !isWhatsappTransferMode && (
        <SandboxPaymentModal
          isOpen={sandboxPaymentConfig.isOpen}
          onClose={() => setSandboxPaymentConfig(null)}
          title={sandboxPaymentConfig.title}
          itemDescription={sandboxPaymentConfig.itemDescription}
          amount={sandboxPaymentConfig.amount}
          currency="ر.س"
          storeName={store.name}
          provider={platformPaymentConfig?.provider || 'sandbox'}
          gatewayMode={isLiveOnlineGateway ? 'live' : 'sandbox'}
          onProcessPayment={handleProcessSandboxPayment}
        />
      )}

      {/* 🎉 Modal: Payment & Subscription Success Invoice Receipt */}
      {paymentSuccessModal && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="max-w-md w-full max-h-[88dvh] overflow-y-auto rounded-3xl p-5 sm:p-8 bg-slate-900 border border-emerald-500/40 relative shadow-2xl">
            <div className="absolute top-0 right-0 w-48 h-48 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none -mr-16 -mt-16"></div>

            <button
              onClick={() => setPaymentSuccessModal(null)}
              className="absolute top-5 left-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition z-10"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="relative z-10 space-y-5 text-center">
              <div className="w-16 h-16 rounded-3xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 mx-auto shadow-inner">
                <CheckCircle2 className="w-9 h-9" />
              </div>

              <div>
                <span className="px-3 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[10px] font-black uppercase tracking-wider">
                  تم استلام وتأكيد الدفع بنجاح
                </span>
                <h3 className="text-xl font-black text-white mt-1.5">
                  {paymentSuccessModal.invoice_type === 'setup'
                    ? '🎉 تم تفعيل المتجر واشتراك الشهر الأول!'
                    : '🎉 تم تجديد الاشتراك الشهري بنجاح!'}
                </h3>
              </div>

              {/* Receipt Summary Card */}
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2 text-xs text-right font-mono">
                <div className="flex justify-between items-center py-1 border-b border-slate-900">
                  <span className="text-slate-400 font-sans">رقم الفاتورة الإلكترونية:</span>
                  <span className="text-white font-bold">{paymentSuccessModal.invoice_number}</span>
                </div>
                <div className="flex justify-between items-center py-1 border-b border-slate-900">
                  <span className="text-slate-400 font-sans">المبلغ المسدد:</span>
                  <span className="text-emerald-400 font-bold text-sm">
                    {paymentSuccessModal.amount} {paymentSuccessModal.currency}
                  </span>
                </div>
                <div className="flex justify-between items-center py-1 border-b border-slate-900">
                  <span className="text-slate-400 font-sans">بوابة الدفع:</span>
                  <span className="text-slate-300 uppercase font-sans">
                    {paymentSuccessModal.payment_method} ({paymentSuccessModal.gateway})
                  </span>
                </div>
                <div className="flex justify-between items-center py-1">
                  <span className="text-slate-400 font-sans">تاريخ الانتهاء الجديد:</span>
                  <span className="text-amber-400 font-bold">
                    {store.subscription_end_date
                      ? new Date(store.subscription_end_date).toLocaleDateString('ar-SA')
                      : '+30 يوماً'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setPaymentSuccessModal(null)}
                className="w-full py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-black font-extrabold text-sm transition shadow-lg shadow-emerald-500/20"
              >
                متابعة إلى لوحة التحكم 🚀
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default StoreAdmin;
