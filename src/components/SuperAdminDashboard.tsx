import React, { useState, useEffect, useRef, useMemo } from 'react';
import { StoreVatModeSection } from './merchant/StoreVatModeSection';
import { Store, StoreOnboardingPayload, MerchantLead, LeadStatus, StoreInvoice, UnifiedLifecycleStage, UnifiedStageInfo, resolveUnifiedStage, getStoreUnifiedStage, getStoreActiveModules } from '../types';
import { LoyaltyService, normalizePhone, getSupabaseClient, invalidateAdminStoresCache } from '../lib/supabase';
import { getActiveTenantConfig, subscribeTenantBranding } from '../config/tenant';
import { BUSINESS_TEMPLATES, BUSINESS_TEMPLATE_LIST, BusinessTemplateId, getBusinessTemplate } from '../config/businessTemplates';
import { LoyaltyEvents, LoyaltyEventPayload } from '../lib/events';
import { debounce } from '../lib/debounce';
import { useAuth } from '../context/AuthContext';
import { compressImage, CompressionResult } from '../lib/imageCompressor';
import { generateSafeSlug, resolveUniqueStoreSlug, isDemoStore, isDemoStoreSlug } from '../lib/slugUtils';
import { DEMO_STORE_SLUG } from '../lib/demoStoreSeed';
import { WalletPassService } from '../lib/walletPassService';
import {
  Crown,
  PlusCircle,
  Store as StoreIcon,
  ShieldCheck,
  Globe,
  Smartphone,
  ExternalLink,
  Lock,
  Power,
  Sparkles,
  CheckCircle2,
  Copy,
  Users,
  Palette,
  Phone,
  ShoppingBag,
  Calendar,
  Layers,
  KeyRound,
  ArrowUpRight,
  TrendingUp,
  Upload,
  Image as ImageIcon,
  Check,
  X,
  Share2,
  Coins,
  MessageSquare,
  DollarSign,
  Edit3,
  Save,
  Trash2,
  AlertTriangle,
  CreditCard,
  Receipt,
  CalendarPlus,
  Gift,
  Clock,
  Search,
  RefreshCw,
  Bell,
  Volume2,
  Send,
  Banknote,
  Sun,
  Moon,
  ArrowRight,
  ArrowLeft,
  MoreVertical,
  LayoutGrid,
  Coffee,
  Car,
  Scissors,
  Truck,
  Monitor,
  Package,
  QrCode,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { LoyaltyQrPosterModal } from './merchant/LoyaltyQrPosterModal';
import { SuperAdminLeadsConsole } from './SuperAdminLeadsConsole';
import { SuperAdminPartnersConsole } from './SuperAdminPartnersConsole';
import { SuperAdminBillingConsole } from './SuperAdminBillingConsole';
import { SuperAdminIntegrationsHub } from './SuperAdminIntegrationsHub';
import { SuperAdminTeamConsole } from './SuperAdminTeamConsole';
import { ManualSubscriptionModal } from './ManualSubscriptionModal';
import {
  SuperAdminUser,
  AdminRole,
  AdminPermissions,
  DEFAULT_SUPER_ADMIN_PERMISSIONS,
  PartnerAccount,
} from '../types';
import { SendNotificationModal } from './SendNotificationModal';
import { NotificationBell } from './NotificationBell';
import { clearAllInboxNotifications } from '../lib/notifications';
import { playBeepSound } from '../lib/sound';

interface SuperAdminDashboardProps {
  onSelectStore: (store: Store, targetTab?: 'cashier' | 'scanner' | 'customer' | 'admin') => void;
}

export type SuperAdminSubTab = 'hub' | 'stores' | 'partners' | 'billing' | 'integrations' | 'team';

export const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({ onSelectStore }) => {
  const [qrPosterStore, setQrPosterStore] = useState<Store | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<SuperAdminSubTab>(() => {
    if (typeof window === 'undefined') return 'hub';
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    if (tabParam === 'stores' || tabParam === 'partners' || tabParam === 'billing' || tabParam === 'team' || tabParam === 'integrations') {
      return tabParam as SuperAdminSubTab;
    }
    return 'hub';
  });

  const [themeMode, setThemeMode] = useState<'dark' | 'light'>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('radar_superadmin_theme') as 'dark' | 'light') || 'dark';
    }
    return 'dark';
  });

  const toggleTheme = () => {
    const next = themeMode === 'dark' ? 'light' : 'dark';
    setThemeMode(next);
    if (typeof window !== 'undefined') {
      localStorage.setItem('radar_superadmin_theme', next);
    }
  };

  const isDark = themeMode === 'dark';
  const [isHeaderMenuOpen, setIsHeaderMenuOpen] = useState(false);
  const [activeStoreMenuId, setActiveStoreMenuId] = useState<string | null>(null);

  const [currentAdminUser, setCurrentAdminUser] = useState<SuperAdminUser | null>(null);
  const [, setBrandingTick] = useState(0);

  useEffect(() => {
    return subscribeTenantBranding(() => {
      setBrandingTick((t) => t + 1);
    });
  }, []);

  const canPerform = (perm: keyof AdminPermissions): boolean => {
    if (!currentAdminUser) return true;
    if (currentAdminUser.role === 'super_admin' || currentAdminUser.role === 'tenant_admin') return true;
    return Boolean(currentAdminUser.permissions?.[perm]);
  };

  const handleSubTabChange = (newTab: SuperAdminSubTab) => {
    setActiveSubTab(newTab);
    const url = new URL(window.location.href);
    if (newTab !== 'hub') {
      url.searchParams.set('tab', newTab);
    } else {
      url.searchParams.delete('tab');
    }
    window.history.replaceState({}, '', url.toString());
  };

  const [allLeads, setAllLeads] = useState<MerchantLead[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem('radar_local_leads');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });
  const [isOnboardingModalOpen, setIsOnboardingModalOpen] = useState(false);
  const [isRefreshingData, setIsRefreshingData] = useState(false);
  const isFetchingRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const [stores, setStores] = useState<Store[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem('radar_local_stores');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {}
    return [];
  });

  const [storesAnalytics, setStoresAnalytics] = useState<
    Record<string, { customerCount: number; totalSales: number; totalPoints: number; staffCount: number }>
  >(() => {
    if (typeof window === 'undefined') return {};
    try {
      const rawStores = localStorage.getItem('radar_local_stores');
      const rawCust = localStorage.getItem('radar_local_customers');
      const rawLogs = localStorage.getItem('radar_local_logs');
      const rawStaff = localStorage.getItem('radar_local_staff');
      if (rawStores) {
        const parsedStores: Store[] = JSON.parse(rawStores);
        const parsedCust = rawCust ? JSON.parse(rawCust) : [];
        const parsedLogs = rawLogs ? JSON.parse(rawLogs) : [];
        const parsedStaff = rawStaff ? JSON.parse(rawStaff) : [];
        const initialMap: Record<string, any> = {};
        for (const s of parsedStores) {
          const sCust = Array.isArray(parsedCust) ? parsedCust.filter((c: any) => c.store_id === s.id).length : 0;
          const sStaff = Array.isArray(parsedStaff) ? parsedStaff.filter((st: any) => st.store_id === s.id).length : 0;
          const sLogs = Array.isArray(parsedLogs) ? parsedLogs.filter((l: any) => l.store_id === s.id) : [];
          initialMap[s.id] = {
            customerCount: sCust,
            staffCount: sStaff,
            totalSales: sLogs.reduce((sum: number, l: any) => sum + (Number(l.purchase_amount) || 0), 0),
            totalPoints: sLogs.reduce((sum: number, l: any) => sum + (l.points_changed > 0 ? l.points_changed : 0), 0),
          };
        }
        return initialMap;
      }
    } catch {}
    return {};
  });

  const [loading, setLoading] = useState(() => {
    if (typeof window === 'undefined') return true;
    const raw = localStorage.getItem('radar_local_stores');
    return !raw || raw === '[]';
  });
  const [isCreating, setIsCreating] = useState(false);

  // Form State
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [customDomain, setCustomDomain] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [logoStats, setLogoStats] = useState<CompressionResult | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);

  const [primaryColor, setPrimaryColor] = useState('#0F172A');
  const [secondaryColor, setSecondaryColor] = useState('#F59E0B');
  const [managerName, setManagerName] = useState('');
  const [managerContact, setManagerContact] = useState('');
  const [managerPin, setManagerPin] = useState('9999');
  const [createStoreTrialDays, setCreateStoreTrialDays] = useState<number>(7);
  const [createStorePartnerId, setCreateStorePartnerId] = useState<string>('');
  const [availablePartners, setAvailablePartners] = useState<PartnerAccount[]>([]);
  const [activeFoundingLead, setActiveFoundingLead] = useState<MerchantLead | null>(null);
  const [isSlugManuallyEdited, setIsSlugManuallyEdited] = useState(false);

  useEffect(() => {
    if (!isOnboardingModalOpen) return;
    LoyaltyService.getPlatformPaymentConfig()
      .then((payCfg) => {
        if (payCfg && typeof payCfg.default_trial_days === 'number') {
          setCreateStoreTrialDays(Math.min(30, Math.max(0, payCfg.default_trial_days)));
        }
      })
      .catch(() => {});

    LoyaltyService.getAllPartners()
      .then((list) => {
        if (!Array.isArray(list)) return;
        setAvailablePartners(list);
        if (activeFoundingLead) {
          const refLower = (activeFoundingLead.referral_code || '').trim().toLowerCase();
          const matched = list.find(
            (p) =>
              (activeFoundingLead.affiliate_id &&
                (p.id === activeFoundingLead.affiliate_id || p.affiliate_id === activeFoundingLead.affiliate_id)) ||
              (refLower &&
                ((p.referral_code || '').toLowerCase() === refLower ||
                  (p.affiliates?.referral_code || '').toLowerCase() === refLower ||
                  (p.slug || '').toLowerCase() === refLower))
          );
          if (matched) setCreateStorePartnerId(matched.id);
        } else {
          setCreateStorePartnerId('');
        }
      })
      .catch(() => {});
  }, [isOnboardingModalOpen, activeFoundingLead]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Delete Store State
  const [storeToDelete, setStoreToDelete] = useState<Store | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Reset Platform State
  const [isResetPlatformModalOpen, setIsResetPlatformModalOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  // 🔑 Change Admin Password State
  const [isChangePasswordModalOpen, setIsChangePasswordModalOpen] = useState(false);
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [confirmAdminPassword, setConfirmAdminPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [isUpdatingAdminPassword, setIsUpdatingAdminPassword] = useState(false);
  const [changePasswordError, setChangePasswordError] = useState<string | null>(null);
  const [changePasswordSuccess, setChangePasswordSuccess] = useState<string | null>(null);

  // Edit Store Modal State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingStore, setEditingStore] = useState<Store | null>(null);
  const [editName, setEditName] = useState('');
  const [editSlug, setEditSlug] = useState('');
  const [editCustomDomain, setEditCustomDomain] = useState('');
  const [editManagerName, setEditManagerName] = useState('');
  const [editManagerContact, setEditManagerContact] = useState('');
  const [editPrimaryColor, setEditPrimaryColor] = useState('#0F172A');
  const [editSecondaryColor, setEditSecondaryColor] = useState('#F59E0B');
  const [editPointsPerRiyal, setEditPointsPerRiyal] = useState(1.0);
  const [editLogoUrl, setEditLogoUrl] = useState('');
  const [editLogoStats, setEditLogoStats] = useState<CompressionResult | null>(null);
  const [editIsCompressing, setEditIsCompressing] = useState(false);
  const [editIsSaving, setEditIsSaving] = useState(false);
  const [editErrorMessage, setEditErrorMessage] = useState<string | null>(null);
  const [editSuccessMessage, setEditSuccessMessage] = useState<string | null>(null);
  const editFileInputRef = useRef<HTMLInputElement | null>(null);

  // 🎛️ Store Modules SaaS Control State (Owner & Merchant)
  const [createStoreMode, setCreateStoreMode] = useState<'full' | 'loyalty_only' | 'pos_only'>(() => {
    const tMode = getActiveTenantConfig().operatingMode;
    if (tMode === 'loyalty_only') return 'loyalty_only';
    if (tMode === 'pos_only') return 'pos_only';
    return 'full';
  });
  const [createBusinessType, setCreateBusinessType] = useState<BusinessTemplateId>('custom');
  const [editOwnerEnableOrders, setEditOwnerEnableOrders] = useState(true);
  const [editOwnerEnableBookings, setEditOwnerEnableBookings] = useState(true);
  const [editOwnerEnableLoyalty, setEditOwnerEnableLoyalty] = useState(true);
  const [editOwnerEnablePos, setEditOwnerEnablePos] = useState(true);
  const [editOwnerEnableKds, setEditOwnerEnableKds] = useState(true);
  const [editOwnerEnableDrivers, setEditOwnerEnableDrivers] = useState(true);
  const [editOwnerEnableInventory, setEditOwnerEnableInventory] = useState(true);
  const [editBusinessType, setEditBusinessType] = useState<string>('custom');
  const [editEnableOrders, setEditEnableOrders] = useState(true);
  const [editEnableBookings, setEditEnableBookings] = useState(true);
  const [editEnableLoyalty, setEditEnableLoyalty] = useState(true);
  const [editWaQuota, setEditWaQuota] = useState<number>(100);
  const [editWaUsed, setEditWaUsed] = useState<number>(0);
  const [editLoyaltyLockStatus, setEditLoyaltyLockStatus] = useState<{
    is_locked: boolean;
    active_balance_customers: number;
    has_loyalty_events: boolean;
  }>({ is_locked: false, active_balance_customers: 0, has_loyalty_events: false });
  const [isSwitchingLoyaltyMode, setIsSwitchingLoyaltyMode] = useState(false);
  const [resetBalancesOnSwitch, setResetBalancesOnSwitch] = useState(true);

  const applyIndustryPreset = (
    preset: 'restaurant_cafe' | 'salon_spa' | 'car_wash' | 'retail_loyalty' | 'pos_only' | 'enterprise'
  ) => {
    const tAllowed = getActiveTenantConfig().allowedModules;
    if (preset === 'pos_only' || preset === 'enterprise') {
      setEditBusinessType('custom');
      const withLoyalty = preset === 'enterprise';
      setEditOwnerEnableOrders(Boolean(tAllowed.orders));
      setEditOwnerEnableBookings(Boolean(tAllowed.bookings));
      setEditOwnerEnableLoyalty(withLoyalty && Boolean(tAllowed.loyalty));
      setEditOwnerEnablePos(Boolean(tAllowed.pos));
      setEditOwnerEnableKds(Boolean(tAllowed.kds));
      setEditOwnerEnableDrivers(Boolean(tAllowed.drivers));
      setEditOwnerEnableInventory(Boolean(tAllowed.inventory));
      setEditEnableOrders(Boolean(tAllowed.orders));
      setEditEnableBookings(Boolean(tAllowed.bookings));
      setEditEnableLoyalty(withLoyalty && Boolean(tAllowed.loyalty));
      return;
    }

    const tpl = BUSINESS_TEMPLATES[preset];
    setEditBusinessType(tpl.id);
    setEditOwnerEnableOrders(tpl.defaultModules.orders && Boolean(tAllowed.orders));
    setEditOwnerEnableBookings(tpl.defaultModules.bookings && Boolean(tAllowed.bookings));
    setEditOwnerEnableLoyalty(tpl.defaultModules.loyalty && Boolean(tAllowed.loyalty));
    setEditOwnerEnablePos(tpl.defaultModules.pos && Boolean(tAllowed.pos));
    setEditOwnerEnableKds(tpl.defaultModules.kds && Boolean(tAllowed.kds));
    setEditOwnerEnableDrivers(tpl.defaultModules.drivers && Boolean(tAllowed.drivers));
    setEditOwnerEnableInventory(tpl.defaultModules.inventory && Boolean(tAllowed.inventory));
    setEditEnableOrders(tpl.defaultModules.orders && Boolean(tAllowed.orders));
    setEditEnableBookings(tpl.defaultModules.bookings && Boolean(tAllowed.bookings));
    setEditEnableLoyalty(tpl.defaultModules.loyalty && Boolean(tAllowed.loyalty));
  };

  // Success Onboarding Modal Card State
  const [onboardedResult, setOnboardedResult] = useState<{
    store: Store;
    managerName: string;
    managerPin: string;
    portalUrl: string;
  } | null>(null);

  // 👑 Super Admin Manual Extension & Override Modal State
  const [isOverrideModalOpen, setIsOverrideModalOpen] = useState(false);
  const [overrideStore, setOverrideStore] = useState<Store | null>(null);
  const [overrideDays, setOverrideDays] = useState<number>(7);
  const [overrideReasonCategory, setOverrideReasonCategory] = useState<
    'SUPPORT_ISSUE' | 'SALES_PROMOTION' | 'PAYMENT_GRACE' | 'VIP_COURTESY' | 'OTHER'
  >('SUPPORT_ISSUE');
  const [overrideNotes, setOverrideNotes] = useState('');
  const [isSubmittingOverride, setIsSubmittingOverride] = useState(false);
  const [overrideSuccessMessage, setOverrideSuccessMessage] = useState<string | null>(null);
  const [overrideErrorMessage, setOverrideErrorMessage] = useState<string | null>(null);

  const handleOpenOverrideModal = (storeToOverride: Store) => {
    setOverrideStore(storeToOverride);
    setOverrideDays(7);
    setOverrideReasonCategory('SUPPORT_ISSUE');
    setOverrideNotes('');
    setOverrideErrorMessage(null);
    setOverrideSuccessMessage(null);
    setIsOverrideModalOpen(true);
  };

  // 🔔 Send Notification Modal State
  const [notificationModalData, setNotificationModalData] = useState<{
    isOpen: boolean;
    targetType: 'store' | 'partner' | 'all_stores' | 'all_partners' | 'broadcast';
    targetName: string;
    targetId?: string;
  }>({
    isOpen: false,
    targetType: 'broadcast',
    targetName: 'جميع المشتركين',
  });

  const [isNotifMenuOpen, setIsNotifMenuOpen] = useState(false);
  const [notifHistory, setNotifHistory] = useState<any[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem('radar_admin_notifications_history');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const handleOpenStoreNotification = (s: Store) => {
    setNotificationModalData({
      isOpen: true,
      targetType: 'store',
      targetName: s.name,
      targetId: s.id,
    });
  };

  const handleOpenBroadcastNotification = () => {
    setNotificationModalData({
      isOpen: true,
      targetType: 'broadcast',
      targetName: 'جميع المتاجر والشركاء (إرسال عام)',
    });
  };

  const handleSubmitOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideStore) return;
    if (overrideDays <= 0) {
      setOverrideErrorMessage('يرجى تحديد عدد أيام أكبر من صفر');
      return;
    }

    setIsSubmittingOverride(true);
    setOverrideErrorMessage(null);
    setOverrideSuccessMessage(null);

    const categoryLabels: Record<string, string> = {
      SUPPORT_ISSUE: 'تعويض عن مشكلة تقنية أو دعم فني',
      SALES_PROMOTION: 'مكافأة / عرض ترويجي واستقطاب',
      PAYMENT_GRACE: 'مهلة سداد استثنائية مؤقتة',
      VIP_COURTESY: 'مجاملة عميل استراتيجي VIP',
      OTHER: 'أخرى',
    };

    const formattedReason = `[${categoryLabels[overrideReasonCategory] || overrideReasonCategory}] ${
      overrideNotes.trim() ? overrideNotes.trim() : 'تمديد يدوي من الإدارة'
    }`;

    try {
      const res = await LoyaltyService.grantStoreComplimentaryDays(
        overrideStore.id,
        overrideDays,
        formattedReason,
        'SUPER_ADMIN',
        overrideNotes
      );

      if (!res.success || !res.store) {
        setOverrideErrorMessage(res.error || 'فشل تمديد الاشتراك');
        return;
      }

      setStores((prev) => prev.map((s) => (s.id === overrideStore.id ? res.store! : s)));
      setOverrideSuccessMessage(`تم بنجاح منح +${overrideDays} يوماً للمتجر وتوثيق العملية في السجل المالي العام! 🚀`);
      setTimeout(() => {
        setIsOverrideModalOpen(false);
        setOverrideSuccessMessage(null);
      }, 1500);
    } catch (err: any) {
      setOverrideErrorMessage(err.message || 'حدث خطأ أثناء تمديد المتجر');
    } finally {
      setIsSubmittingOverride(false);
    }
  };

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const { role, login: authLogin, logout: authLogout } = useAuth();

  // Master Security Gate State (🔒 حماية بوابة المالك بجلسة مشفرة من السيرفر)
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  useEffect(() => {
    const tenant = getActiveTenantConfig(); document.title = `لوحة المالك | ${tenant.brandName}`;
  }, []);

  useEffect(() => {
    let isMounted = true;
    const verifyAuth = async () => {
      if (role !== 'super_admin') {
        if (isMounted) setIsAuthenticated(false);
        return;
      }
      const check = await LoyaltyService.verifySuperAdminSession();
      if (isMounted) {
        setIsAuthenticated(Boolean(check.is_super_admin));
        if (check.user) {
          setCurrentAdminUser(check.user);
        }
      }
    };
    verifyAuth();
    return () => { isMounted = false; };
  }, [role]);

  const handleMasterLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminEmail.trim() || !adminPassword.trim()) {
      setPinError('يرجى إدخال البريد الإلكتروني وكلمة المرور');
      return;
    }

    setIsAuthenticating(true);
    setPinError(null);

    try {
      const res = await LoyaltyService.superAdminSignIn(adminEmail, adminPassword);
      if (res.success) {
        const check = await LoyaltyService.verifySuperAdminSession();
        if (check.user) {
          setCurrentAdminUser(check.user);
        }
        authLogin('super_admin', {
          id: check.user?.id || res.user?.id || 'super_admin_session',
          name: check.user?.full_name || 'مالك المنصة (Super Admin)',
          phone: check.user?.email || res.user?.email || adminEmail,
        });
        setIsAuthenticated(true);
        setPinError(null);
      } else {
        setPinError(res.error || 'بيانات الدخول غير صحيحة');
      }
    } catch (err: any) {
      setPinError(err.message || 'حدث خطأ أثناء تسجيل الدخول');
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleMasterLogout = async () => {
    setIsAuthenticated(false);
    setCurrentAdminUser(null);
    setAdminEmail('');
    setAdminPassword('');
    clearAllInboxNotifications({ portal: 'super_admin' });
    await authLogout('super_admin');
  };

  const handleConfirmDeleteStore = async () => {
    if (!storeToDelete) return;
    setIsDeleting(true);
    try {
      await LoyaltyService.deleteStore(storeToDelete.id);
      setStores((prev) => prev.filter((s) => s.id !== storeToDelete.id));
      setStoreToDelete(null);
    } catch (e) {
      console.error('Failed to delete store', e);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleConfirmResetPlatform = async () => {
    setIsResetting(true);
    try {
      await LoyaltyService.resetAllPlatformData();
      setStores([]);
      setStoresAnalytics({});
      setIsResetPlatformModalOpen(false);
    } catch (e) {
      console.error('Failed to reset platform', e);
    } finally {
      setIsResetting(false);
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangePasswordError(null);
    setChangePasswordSuccess(null);

    if (newAdminPassword.length < 6) {
      setChangePasswordError('كلمة المرور يجب ألا تقل عن 6 خانات');
      return;
    }

    if (newAdminPassword !== confirmAdminPassword) {
      setChangePasswordError('كلمتا المرور غير متطابقتين');
      return;
    }

    setIsUpdatingAdminPassword(true);
    try {
      const supabase = getSupabaseClient();
      if (!supabase) {
        setChangePasswordError('تعذر الاتصال بقاعدة البيانات');
        return;
      }
      const { error } = await supabase.auth.updateUser({
        password: newAdminPassword,
      });

      if (error) {
        setChangePasswordError(error.message || 'فشل تحديث كلمة المرور');
        return;
      }

      setChangePasswordSuccess('تم تحديث كلمة المرور بنجاح! يمكنك استخدامها لتسجيل الدخول مستقبلاً.');
      try {
        confetti({
          particleCount: 50,
          spread: 60,
          origin: { y: 0.7 },
        });
      } catch (e) {
        // Confetti fallback
      }
      setTimeout(() => {
        setIsChangePasswordModalOpen(false);
        setNewAdminPassword('');
        setConfirmAdminPassword('');
        setChangePasswordSuccess(null);
      }, 2000);
    } catch (err: any) {
      setChangePasswordError(err?.message || 'حدث خطأ غير متوقع');
    } finally {
      setIsUpdatingAdminPassword(false);
    }
  };

  const copyToClipboard = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2500);
  };

  const handleOpenEditStore = (storeToEdit: Store) => {
    setEditingStore(storeToEdit);
    setEditName(storeToEdit.name || '');
    setEditSlug(storeToEdit.slug || '');
    setEditCustomDomain(storeToEdit.custom_domain || '');
    setEditManagerName(storeToEdit.manager_name || '');
    setEditManagerContact(storeToEdit.manager_contact || '');
    setEditPrimaryColor(storeToEdit.primary_color || '#0F172A');
    setEditSecondaryColor(storeToEdit.secondary_color || '#F59E0B');
    setEditPointsPerRiyal(storeToEdit.points_per_riyal || 1.0);
    setEditLogoUrl(storeToEdit.logo_url || '');
    setEditLogoStats(null);
    const activeMods = getStoreActiveModules(storeToEdit);
    setEditOwnerEnableOrders(activeMods.ownerOrders);
    setEditOwnerEnableBookings(activeMods.ownerBookings);
    setEditOwnerEnableLoyalty(activeMods.ownerLoyalty);
    setEditOwnerEnablePos(activeMods.ownerPos);
    setEditOwnerEnableKds(activeMods.ownerKds);
    setEditOwnerEnableDrivers(activeMods.ownerDrivers);
    setEditOwnerEnableInventory(activeMods.ownerInventory);
    setEditBusinessType(activeMods.businessType || 'custom');
    setEditEnableOrders(activeMods.merchantOrders);
    setEditEnableBookings(activeMods.merchantBookings);
    setEditEnableLoyalty(activeMods.merchantLoyalty);
    setEditWaQuota(100);
    setEditWaUsed(0);
    LoyaltyService.getStoreWallet(storeToEdit.id).then((w) => {
      setEditWaQuota(w.wa_quota ?? 100);
      setEditWaUsed(w.wa_used ?? 0);
    }).catch(() => {});
    setEditLoyaltyLockStatus({ is_locked: false, active_balance_customers: 0, has_loyalty_events: false });
    setResetBalancesOnSwitch(true);
    LoyaltyService.getStoreLoyaltyLockStatus(storeToEdit.id)
      .then((res) =>
        setEditLoyaltyLockStatus({
          is_locked: res.is_locked,
          active_balance_customers: res.active_balance_customers,
          has_loyalty_events: res.has_loyalty_events,
        })
      )
      .catch(() => {});
    setEditErrorMessage(null);
    setEditSuccessMessage(null);
    setIsEditModalOpen(true);
  };

  const handleEditLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setEditIsCompressing(true);
    try {
      const result = await compressImage(file, 400, 400, 0.85, 'image/png', 'logos');
      setEditLogoUrl(result.dataUrl);
      setEditLogoStats(result);
    } catch (err) {
      console.error('Failed to compress image:', err);
      setEditErrorMessage('حدث خطأ أثناء معالجة وضغط الصورة');
    } finally {
      setEditIsCompressing(false);
    }
  };

  const handleSaveEditStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStore) return;
    if (!editName.trim() || !editSlug.trim()) {
      setEditErrorMessage('اسم المتجر والرابط مطلوبان');
      return;
    }

    const cleanEditPhone = editManagerContact.trim();
    const normEditPhone = normalizePhone(cleanEditPhone);
    if (!cleanEditPhone || normEditPhone.length < 8 || normEditPhone === '500000000') {
      setEditErrorMessage('يرجى إدخال رقم جوال صحيح لمدير المتجر');
      return;
    }

    const origNormPhone = normalizePhone(editingStore.manager_contact);
    if (normEditPhone !== origNormPhone) {
      const dupEditStore = stores.find(
        (s) => s.id !== editingStore.id && normalizePhone(s.manager_contact) === normEditPhone
      );
      if (dupEditStore) {
        setEditErrorMessage(
          `رقم الجوال مسجل بالفعل لدى هذا الوكيل باسم متجر «${dupEditStore.name}» (${dupEditStore.store_code || dupEditStore.slug}). لا يمكن تسجيل متجرين بنفس الرقم تحت نفس الوكيل.`
        );
        return;
      }
    }

    const editLoyaltyMode = WalletPassService.getWalletConfig(editingStore).loyalty_mode;
    const isEditPointsMode =
      editOwnerEnableLoyalty &&
      editEnableLoyalty &&
      editLoyaltyMode !== 'stamps' &&
      editLoyaltyMode !== 'cashback';

    if (isEditPointsMode && Number(editPointsPerRiyal) < 1) {
      setEditErrorMessage('معامل النقاط يجب أن يكون 1 أو أكثر (لا يمكن أن يقل عن 1)');
      return;
    }

    const safeEditPoints = Math.max(
      1,
      Number(isEditPointsMode ? editPointsPerRiyal : editingStore.points_per_riyal) || 1
    );

    setEditIsSaving(true);
    setEditErrorMessage(null);
    setEditSuccessMessage(null);

    try {
      const cleanCustomDomain = editCustomDomain.trim()
        ? editCustomDomain.trim().replace(/^https?:\/\//, '').replace(/\/$/, '')
        : null;

      const safeEditSlug = generateSafeSlug(editSlug.trim());
      const finalUniqueSlug = await resolveUniqueStoreSlug(safeEditSlug, stores, editingStore.id);

      const updated = await LoyaltyService.updateStoreSettings(editingStore.id, {
        name: editName.trim(),
        slug: finalUniqueSlug,
        custom_domain: cleanCustomDomain,
        manager_name: editManagerName.trim() || editingStore.manager_name,
        manager_contact: cleanEditPhone,
        primary_color: editPrimaryColor,
        secondary_color: editSecondaryColor,
        points_per_riyal: safeEditPoints,
        logo_url: editLogoUrl || editingStore.logo_url,
        owner_enable_orders: editOwnerEnableOrders,
        owner_enable_bookings: editOwnerEnableBookings,
        owner_enable_loyalty: editOwnerEnableLoyalty,
        owner_enable_pos: editOwnerEnablePos,
        owner_enable_kds: editOwnerEnableKds,
        owner_enable_drivers: editOwnerEnableDrivers,
        owner_enable_inventory: editOwnerEnableInventory,
        business_type: editBusinessType as any,
        enable_orders: editOwnerEnableOrders ? editEnableOrders : false,
        enable_bookings: editOwnerEnableBookings ? editEnableBookings : false,
        enable_loyalty: editOwnerEnableLoyalty ? editEnableLoyalty : false,
        enable_pos: editOwnerEnablePos ? (editingStore.enable_pos !== false) : false,
        enable_kds: editOwnerEnableKds ? (editingStore.enable_kds !== false) : false,
        enable_drivers: editOwnerEnableDrivers ? (editingStore.enable_drivers !== false) : false,
        enable_inventory: editOwnerEnableInventory ? (editingStore.enable_inventory !== false) : false,
      });

      // Update store wallet WhatsApp quota in DB
      try {
        await LoyaltyService.updateStoreWallet(editingStore.id, {
          wa_quota: editWaQuota,
        });
      } catch (walletErr) {
        console.warn('Could not update store wallet quota:', walletErr);
      }

      if (updated) {
        setStores(stores.map((s) => (s.id === editingStore.id ? updated : s)));
        setEditSuccessMessage('تم حفظ وتحديث هوية وبيانات المتجر والدومين بنجاح! 🚀');
        setTimeout(() => {
          setIsEditModalOpen(false);
        }, 1200);
      }
    } catch (err: any) {
      const msg = String(err?.message || 'حدث خطأ أثناء حفظ التعديلات').replace(
        /^(DUPLICATE_STORE_PHONE|INVALID_STORE_PHONE|SLUG_TAKEN):\s*/i,
        ''
      );
      setEditErrorMessage(msg);
    } finally {
      setEditIsSaving(false);
    }
  };

  // Financial Log & Invoices State
  const [allInvoices, setAllInvoices] = useState<Record<string, StoreInvoice[]>>({});
  const [selectedStoreForFinancials, setSelectedStoreForFinancials] = useState<Store | null>(null);
  const [isManualSubModalOpen, setIsManualSubModalOpen] = useState(false);
  const [selectedStoreForManualSub, setSelectedStoreForManualSub] = useState<Store | null>(null);

  // 🏛️ 5-Stage Status Filter & Search State
  const [storeStageFilter, setStoreStageFilter] = useState<'ALL' | UnifiedLifecycleStage>('ALL');
  const [storeSearchQuery, setStoreSearchQuery] = useState('');

  const handleUpdateStoreStage = async (targetStore: Store, newStage: UnifiedLifecycleStage) => {
    try {
      const isPaid = newStage === 'مشترك مدفوع';
      const isSuspended = newStage === 'تحت المراجعة';
      const isTrial = !isPaid && !isSuspended;

      await LoyaltyService.updateStoreSettings(targetStore.id, {
        status: isPaid ? 'active' : isSuspended ? 'suspended' : 'trial',
        subscription_status: isPaid ? 'active' : isSuspended ? 'suspended' : 'trial',
        setup_fee_paid: isPaid,
        lifecycle_stage: newStage,
      });

      // Also sync matching lead status in real-time
      try {
        const allLeads = await LoyaltyService.getAllLeads();
        const targetPhone = normalizePhone(targetStore.manager_contact);
        const matchingLead = allLeads.find(
          (l) =>
            l.converted_store_id === targetStore.id ||
            (l.phone && normalizePhone(l.phone) === targetPhone) ||
            (l.store_name && l.store_name.trim().toLowerCase() === targetStore.name.trim().toLowerCase())
        );
        if (matchingLead) {
          const leadStatus: LeadStatus = isPaid ? 'CONVERTED' : isSuspended ? 'PENDING' : 'CONVERTED';
          await LoyaltyService.updateLeadStatus(matchingLead.id, leadStatus);
        }
      } catch {}

      await loadStores();
    } catch (e) {
      console.error('Failed to update store stage', e);
    }
  };

  const loadStores = async (isManual: boolean = false) => {
    // 🛡️ Concurrency Guard: Prevent overlapping server queries
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;

    if (isManual && isMountedRef.current) {
      setIsRefreshingData(true);
    } else if (stores.length === 0 && isMountedRef.current) {
      setLoading(true);
    }

    // 🛡️ Fail-safe timeout: strictly ensures spinning and loading indicators revert to false
    const safetyTimeout = setTimeout(() => {
      isFetchingRef.current = false;
      if (isMountedRef.current) {
        setIsRefreshingData(false);
        setLoading(false);
      }
    }, 6000);

    try {
      const [{ stores: validStores, analytics }, invs, leads] = await Promise.all([
        LoyaltyService.getSuperAdminStoresSummary(),
        LoyaltyService.getAllInvoices(),
        LoyaltyService.getAllLeads(),
      ]);
      if (isMountedRef.current) {
        setStores(validStores);
        setStoresAnalytics(analytics);
        setAllInvoices(invs || {});
        setAllLeads(leads || []);
      }
    } catch (e) {
      console.error('Failed to load stores summary:', e);
    } finally {
      clearTimeout(safetyTimeout);
      isFetchingRef.current = false;
      if (isMountedRef.current) {
        setLoading(false);
        setIsRefreshingData(false);
      }
    }
  };

  const debouncedLoadStores = useMemo(
    () =>
      debounce(() => {
        invalidateAdminStoresCache();
        loadStores(false);
      }, 500),
    []
  );

  useEffect(() => {
    if (!isAuthenticated) return;
    loadStores(false);

    const handleWindowFocus = () => {
      invalidateAdminStoresCache();
      loadStores(false);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        invalidateAdminStoresCache();
        loadStores(false);
      }
    };
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    const unsubscribe = LoyaltyEvents.listen((event: LoyaltyEventPayload) => {
      if (
        event.type === 'STORE_UPDATED' ||
        event.type === 'PAYMENT_COMPLETED' ||
        event.type === 'SUBSCRIPTION_UPDATED' ||
        event.type === 'LEAD_UPDATED' ||
        event.type === 'CUSTOMER_UPDATED' ||
        event.type === 'COUPON_PURCHASED'
      ) {
        debouncedLoadStores();
      }
    });

    return () => {
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      unsubscribe();
      debouncedLoadStores.cancel();
    };
  }, [isAuthenticated, debouncedLoadStores]);

  // 🛡️ عزل المتاجر الحقيقية عن متاجر وحركات الديمو
  const realStores = useMemo(() => {
    return stores.filter((s) => !isDemoStore(s));
  }, [stores]);

  const demoStores = useMemo(() => {
    return stores.filter((s) => isDemoStore(s));
  }, [stores]);

  const [isResettingDemo, setIsResettingDemo] = useState(false);

  const handleResetDemoStore = async () => {
    if (isResettingDemo) return;
    setIsResettingDemo(true);
    try {
      const res = await LoyaltyService.resetDemoStore();
      setSuccessMessage(res.message);
      await loadStores();
      confetti({
        particleCount: 50,
        spread: 60,
        origin: { y: 0.6 },
      });
      setTimeout(() => setSuccessMessage(null), 3000);
    } catch (e: any) {
      setErrorMessage('فشل تصفير متجر الديمو: ' + (e?.message || 'خطأ غير معروف'));
      setTimeout(() => setErrorMessage(null), 3000);
    } finally {
      setIsResettingDemo(false);
    }
  };

  // Total platform customer count across REAL stores only
  const totalPlatformCustomers = useMemo(() => {
    return realStores.reduce((sum, s) => {
      const analytics = storesAnalytics[s.id];
      return sum + (analytics?.customerCount || 0);
    }, 0);
  }, [realStores, storesAnalytics]);

  // Total platform sales across REAL stores only
  const totalPlatformSales = useMemo(() => {
    return realStores.reduce((sum, s) => {
      const analytics = storesAnalytics[s.id];
      return sum + (analytics?.totalSales || 0);
    }, 0);
  }, [realStores, storesAnalytics]);

  // Unconverted Leads (leads that have not yet been registered as a store and are not demo)
  const unconvertedLeads = useMemo(() => {
    const storeIds = new Set(stores.map((s) => s.id));
    const storePhones = new Set(stores.map((s) => normalizePhone(s.manager_contact)));
    const storeNames = new Set(stores.map((s) => s.name.trim().toLowerCase()));

    return allLeads.filter((l) => {
      if (l.is_demo === true) return false;
      if (l.referral_code?.toLowerCase().startsWith('demo-')) return false;
      if (l.business_type === 'PARTNER_APPLICANT' && l.status === 'CONVERTED') return false;
      if (l.converted_store_id && storeIds.has(l.converted_store_id)) return false;
      if (l.phone && storePhones.has(normalizePhone(l.phone))) return false;
      if (l.store_name && storeNames.has(l.store_name.trim().toLowerCase())) return false;
      return true;
    });
  }, [allLeads, stores]);

  // Pipeline counts for all 5 stages (Calculated strictly from REAL stores & leads)
  const pipelineCounts = useMemo(() => {
    const counts: Record<string, number> = {
      ALL: realStores.length + unconvertedLeads.length,
      'طلب جديد': 0,
      'جاري التأسيس': 0,
      'تم التأسيس': 0,
      'تحت المراجعة': 0,
      'مشترك مدفوع': 0,
    };

    for (const s of realStores) {
      const stage = getStoreUnifiedStage(s);
      if (counts[stage] !== undefined) {
        counts[stage]++;
      }
    }

    for (const l of unconvertedLeads) {
      const stage = resolveUnifiedStage(l).label;
      if (counts[stage] !== undefined) {
        counts[stage]++;
      }
    }

    return counts;
  }, [realStores, unconvertedLeads]);

  // Filtered stores and leads based on storeStageFilter and storeSearchQuery
  const filteredStores = useMemo(() => {
    return stores.filter((s): s is Store => {
      if (!s || !s.id) return false;
      const stage = getStoreUnifiedStage(s);
      const matchesFilter = storeStageFilter === 'ALL' || stage === storeStageFilter;
      const q = storeSearchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        s.name.toLowerCase().includes(q) ||
        (s.slug || '').toLowerCase().includes(q) ||
        (s.manager_contact || '').includes(q) ||
        (s.manager_name || '').toLowerCase().includes(q);
      return matchesFilter && matchesSearch;
    });
  }, [stores, storeStageFilter, storeSearchQuery]);

  const filteredLeads = useMemo(() => {
    return unconvertedLeads.filter((l) => {
      const stage = resolveUnifiedStage(l).label;
      const matchesFilter = storeStageFilter === 'ALL' || stage === storeStageFilter;
      const q = storeSearchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        (l.store_name || '').toLowerCase().includes(q) ||
        (l.phone || '').includes(q) ||
        (l.manager_name || '').toLowerCase().includes(q) ||
        (l.referral_code || '').toLowerCase().includes(q);
      return matchesFilter && matchesSearch;
    });
  }, [unconvertedLeads, storeStageFilter, storeSearchQuery]);

  const handleUpdateLeadStage = async (lead: MerchantLead, newStage: UnifiedLifecycleStage) => {
    try {
      const statusMap: Record<UnifiedLifecycleStage, LeadStatus> = {
        'طلب جديد': 'PENDING',
        'جاري التأسيس': 'CONVERTING',
        'تم التأسيس': 'CONVERTED',
        'تحت المراجعة': 'CONTACTED',
        'مشترك مدفوع': 'CONVERTED',
      };
      await LoyaltyService.updateLeadStatus(lead.id, statusMap[newStage]);
      await loadStores();
    } catch (err) {
      console.error('Failed to update lead stage', err);
    }
  };

  const handleNameChange = async (val: string) => {
    setName(val);
    if (!isSlugManuallyEdited || !slug.trim()) {
      const candidateSlug = generateSafeSlug(val);
      if (candidateSlug) {
        const uniqueSlug = await resolveUniqueStoreSlug(candidateSlug, stores);
        setSlug(uniqueSlug);
      } else {
        setSlug('');
      }
    }
  };

  // معالجة وضغط الصورة المرفوعة من الجوال أو الكمبيوتر
  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsCompressing(true);
    try {
      // ضغط الشعار بصيغة PNG نقية لتوافقه 100% مع محفظة آبل وقوقل
      const result = await compressImage(file, 400, 400, 0.85, 'image/png', 'logos');
      setLogoUrl(result.dataUrl);
      setLogoStats(result);
    } catch (err) {
      console.error('Failed to compress image:', err);
      setErrorMessage('حدث خطأ أثناء معالجة وضغط الصورة');
    } finally {
      setIsCompressing(false);
    }
  };

  const handleFoundStoreFromLead = async (lead: MerchantLead) => {
    setActiveFoundingLead(lead);
    setName(lead.store_name || '');
    setIsSlugManuallyEdited(false);

    // Pre-select initial operating mode matching what the lead registered for (clamped by tenant ceiling)
    const tCfg = getActiveTenantConfig();
    if (tCfg.operatingMode === 'loyalty_only' || !tCfg.allowedModules.pos) {
      setCreateStoreMode('loyalty_only');
    } else if (tCfg.operatingMode === 'pos_only' || !tCfg.allowedModules.loyalty) {
      setCreateStoreMode('pos_only');
    } else if (lead.requested_mode === 'loyalty') {
      setCreateStoreMode('loyalty_only');
    } else if (lead.requested_mode === 'pos') {
      setCreateStoreMode('pos_only');
    } else {
      setCreateStoreMode('full');
    }

    // Generate clean URL-safe transliterated unique English slug (e.g. bin-walia)
    const uniqueSlug = await resolveUniqueStoreSlug(lead.store_name || '', stores);
    setSlug(uniqueSlug);

    setManagerName(lead.manager_name || '');
    setManagerContact(lead.phone || '');
    setIsOnboardingModalOpen(true);
  };

  const handleCreateStoreSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !managerName.trim()) {
      setErrorMessage('يرجى تعبئة الحقول الأساسية (اسم المتجر واسم المدير)');
      return;
    }

    const cleanContact = managerContact.trim();
    const normContact = normalizePhone(cleanContact);
    if (!cleanContact || normContact.length < 8 || normContact === '500000000') {
      setErrorMessage('يرجى إدخال رقم جوال صحيح لمدير المتجر (فريد لكل متجر داخل نفس الوكيل)');
      return;
    }

    const dupStore = stores.find((s) => normalizePhone(s.manager_contact) === normContact);
    if (dupStore) {
      setErrorMessage(
        `رقم الجوال مسجل بالفعل لدى هذا الوكيل باسم متجر «${dupStore.name}» (${dupStore.store_code || dupStore.slug}). لا يمكن تسجيل متجرين بنفس الرقم تحت نفس الوكيل.`
      );
      return;
    }

    setIsCreating(true);
    setErrorMessage(null);

    try {
      const cleanCustomDomain = customDomain.trim()
        ? customDomain.trim().replace(/^https?:\/\//, '').replace(/\/$/, '')
        : undefined;

      const rawSlug = slug.trim() || generateSafeSlug(name.trim()) || `store-${Date.now().toString().slice(-4)}`;
      const safeSlug = generateSafeSlug(rawSlug);
      const finalUniqueSlug = await resolveUniqueStoreSlug(safeSlug, stores);

      const selectedPartner = availablePartners.find((p) => p.id === createStorePartnerId);
      const resolvedReferralCode =
        selectedPartner?.affiliates?.referral_code ||
        selectedPartner?.referral_code ||
        selectedPartner?.slug ||
        activeFoundingLead?.referral_code ||
        null;

      const payload: StoreOnboardingPayload = {
        name: name.trim(),
        slug: finalUniqueSlug,
        custom_domain: cleanCustomDomain,
        logo_url:
          logoUrl ||
          'https://images.unsplash.com/photo-1554118811-1e0d58224f24?w=150&auto=format&fit=crop&q=80',
        primary_color: primaryColor,
        secondary_color: secondaryColor,
        points_per_riyal: 1,
        manager_name: managerName.trim(),
        manager_contact: cleanContact,
        manager_pin: managerPin.trim() || '9999',
        trial_days: Math.min(30, Math.max(0, Math.round(Number(createStoreTrialDays) || 0))),
        partner_id: selectedPartner?.id || null,
        referral_code: resolvedReferralCode,
      };

      const result = await LoyaltyService.createStoreConcierge(payload);

      // 🎛️ Apply initial operating mode & tenant license ceiling to the newly created store
      try {
        const tCfg = getActiveTenantConfig();
        const tAllowed = tCfg.allowedModules;
        const effectiveCreateMode =
          tCfg.operatingMode === 'loyalty_only'
            ? 'loyalty_only'
            : tCfg.operatingMode === 'pos_only'
            ? 'pos_only'
            : createStoreMode;

        const isLoyaltyOnly = effectiveCreateMode === 'loyalty_only';
        const isPosOnly = effectiveCreateMode === 'pos_only';
        const tpl = getBusinessTemplate(isLoyaltyOnly ? 'retail_loyalty' : createBusinessType);

        await LoyaltyService.updateStoreSettings(result.store.id, {
          business_type: tpl.id,
          owner_enable_loyalty: !isPosOnly && tpl.defaultModules.loyalty && Boolean(tAllowed.loyalty),
          enable_loyalty: !isPosOnly && tpl.defaultModules.loyalty && Boolean(tAllowed.loyalty),
          owner_enable_pos: !isLoyaltyOnly && tpl.defaultModules.pos && Boolean(tAllowed.pos),
          enable_pos: !isLoyaltyOnly && tpl.defaultModules.pos && Boolean(tAllowed.pos),
          owner_enable_orders: !isLoyaltyOnly && tpl.defaultModules.orders && Boolean(tAllowed.orders),
          enable_orders: !isLoyaltyOnly && tpl.defaultModules.orders && Boolean(tAllowed.orders),
          owner_enable_bookings: !isLoyaltyOnly && tpl.defaultModules.bookings && Boolean(tAllowed.bookings),
          enable_bookings: !isLoyaltyOnly && tpl.defaultModules.bookings && Boolean(tAllowed.bookings),
          owner_enable_kds: !isLoyaltyOnly && tpl.defaultModules.kds && Boolean(tAllowed.kds),
          enable_kds: !isLoyaltyOnly && tpl.defaultModules.kds && Boolean(tAllowed.kds),
          owner_enable_drivers: !isLoyaltyOnly && tpl.defaultModules.drivers && Boolean(tAllowed.drivers),
          enable_drivers: !isLoyaltyOnly && tpl.defaultModules.drivers && Boolean(tAllowed.drivers),
          owner_enable_inventory: !isLoyaltyOnly && tpl.defaultModules.inventory && Boolean(tAllowed.inventory),
          enable_inventory: !isLoyaltyOnly && tpl.defaultModules.inventory && Boolean(tAllowed.inventory),
          fulfillment_settings: {
            allow_dine_in: tpl.defaultFulfillment.allow_dine_in,
            allow_takeaway: tpl.defaultFulfillment.allow_takeaway,
            allow_delivery: tpl.defaultFulfillment.allow_delivery,
          } as any,
        });
      } catch (modErr) {
        console.warn('[SuperAdmin] Apply initial store operating mode warning:', modErr);
      }

      // 💰 If founded directly from an existing lead, auto-convert the lead and distribute affiliate commissions
      if (activeFoundingLead) {
        try {
          await LoyaltyService.convertLeadToStore(activeFoundingLead.id, result.store.id);
        } catch (convErr) {
          console.warn('[SuperAdmin] Auto convert lead to store error:', convErr);
        }
        setActiveFoundingLead(null);
      }

      confetti({
        particleCount: 120,
        spread: 90,
        origin: { y: 0.5 },
        colors: [secondaryColor, '#F59E0B', '#10B981', '#FFFFFF'],
      });

      setIsOnboardingModalOpen(false);

      setOnboardedResult({
        store: result.store,
        managerName: payload.manager_name,
        managerPin: payload.manager_pin,
        portalUrl: `/${result.store.slug}`,
      });

      // Reset Form
      setName('');
      setSlug('');
      setIsSlugManuallyEdited(false);
      setCustomDomain('');
      setLogoUrl('');
      setLogoStats(null);
      setManagerName('');
      setManagerContact('');
      setManagerPin('9999');
      setCreateStorePartnerId('');
      setCreateStoreTrialDays(7);

      await loadStores();
    } catch (err: any) {
      setErrorMessage(err.message || 'فشلت عملية تأسيس المتجر');
    } finally {
      setIsCreating(false);
    }
  };

  const handleToggleSubscription = async (targetStore: Store) => {
    try {
      const currentActive = targetStore.subscription_active !== false && targetStore.status !== 'suspended';
      const updatedStatus = await LoyaltyService.toggleStoreSubscription(
        targetStore.id,
        currentActive
      );
      setStores(
        stores.map((s) =>
          s.id === targetStore.id || s.slug === targetStore.slug
            ? {
                ...s,
                subscription_active: updatedStatus,
                status: updatedStatus ? (s.setup_fee_paid ? 'active' : 'trial') : 'suspended',
                subscription_status: updatedStatus ? (s.setup_fee_paid ? 'active' : 'trial') : 'suspended',
              }
            : s
        )
      );
      setSuccessMessage(
        updatedStatus
          ? `تم بنجاح تنشيط وتشغيل متجر [${targetStore.name}] 🟢`
          : `تم بنجاح إيقاف متجر [${targetStore.name}] مؤقتاً 🔴`
      );
      setTimeout(() => setSuccessMessage(null), 3500);
      await loadStores();
    } catch (err: any) {
      setErrorMessage(err.message || 'فشل في تغيير حالة المتجر');
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="max-w-md mx-auto py-12 px-4 animate-fade-in text-center">
        <div className="rounded-3xl p-8 bg-slate-900/90 border-2 border-amber-500/40 shadow-2xl backdrop-blur-2xl space-y-6">
          <div className="w-24 h-24 mx-auto rounded-full p-2 bg-slate-950/80 border border-slate-700/80 shadow-xl flex items-center justify-center overflow-hidden">
            {getActiveTenantConfig().logoUrl ? (
              <img
                src={getActiveTenantConfig().logoUrl}
                alt={getActiveTenantConfig().brandName}
                className="w-full h-full object-cover rounded-full"
                onError={(e) => {
                  e.currentTarget.onerror = null;
                }}
              />
            ) : (
              <span className="text-amber-400 font-black text-2xl">{getActiveTenantConfig().brandName.slice(0, 2)}</span>
            )}
          </div>

          <div className="space-y-2">
            <h2 className="text-xl font-black text-white">بوابة مالك المنصة (Super Admin)</h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              هذه المنطقة مخصصة لإدارة المنصة والمتاجر. يرجى تسجيل الدخول بحساب المالك المعتمد للمتابعة.
            </p>
          </div>

          <form onSubmit={handleMasterLogin} className="space-y-4">
            <div className="space-y-1.5 text-right">
              <label className="text-xs font-bold text-slate-300 block">البريد الإلكتروني للمسؤول</label>
              <input
                type="email"
                value={adminEmail}
                onChange={(e) => {
                  setAdminEmail(e.target.value);
                  setPinError(null);
                }}
                placeholder="admin@domain.com"
                className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-2xl px-4 py-3.5 text-right text-sm text-amber-400 font-mono outline-none transition"
                autoFocus
                required
              />
            </div>

            <div className="space-y-1.5 text-right">
              <label className="text-xs font-bold text-slate-300 block">كلمة المرور</label>
              <input
                type="password"
                value={adminPassword}
                onChange={(e) => {
                  setAdminPassword(e.target.value);
                  setPinError(null);
                }}
                placeholder="••••••••••••"
                className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-2xl px-4 py-3.5 text-right text-sm text-amber-400 font-mono outline-none transition"
                required
              />
            </div>

            {pinError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-bold">
                {pinError}
              </div>
            )}

            <button
              type="submit"
              disabled={isAuthenticating}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-slate-950 font-black text-sm shadow-xl shadow-amber-500/20 transition flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isAuthenticating ? (
                <span>جارٍ التحقق من الهوية السحابية...</span>
              ) : (
                <>
                  <Crown className="w-4 h-4" />
                  <span>تسجيل الدخول للمنصة</span>
                </>
              )}
            </button>
          </form>

          <div className="pt-2 border-t border-slate-800/80 text-[11px] text-slate-500 font-mono">
            {getActiveTenantConfig().brandEnglishName || getActiveTenantConfig().brandName} Multi-Tenant Engine • Server-Verified Session
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-superadmin-theme={themeMode}
      className={`min-h-screen transition-colors p-3 sm:p-6 lg:p-8 font-sans ${
        isDark ? 'superadmin-dark bg-[#080C13] text-slate-100' : 'superadmin-light bg-[#FAF9F5] text-slate-900'
      }`}
    >
      <div className="max-w-7xl mx-auto space-y-8">
      {/* Toast Feedback */}
      {(successMessage || errorMessage) && (
        <div className="fixed bottom-6 right-6 z-50 animate-bounce max-w-md">
          {successMessage && (
            <div className="p-4 rounded-2xl bg-emerald-500/90 text-slate-950 font-bold text-sm shadow-2xl border border-emerald-400/50 backdrop-blur-lg flex items-center gap-3">
              <span className="text-xl">✅</span>
              <span>{successMessage}</span>
            </div>
          )}
          {errorMessage && (
            <div className="p-4 rounded-2xl bg-rose-500/90 text-white font-bold text-sm shadow-2xl border border-rose-400/50 backdrop-blur-lg flex items-center gap-3">
              <span className="text-xl">⚠️</span>
              <span>{errorMessage}</span>
            </div>
          )}
        </div>
      )}
      
      {/* 👑 Super Admin Executive Command Header */}
      <div className={`relative rounded-3xl p-5 sm:p-7 border transition-all duration-300 shadow-2xl backdrop-blur-xl ${
        isDark ? 'bg-[#0E1622]/95 border-white/10 text-white' : 'bg-white border-slate-200 text-slate-900'
      }`}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          
          {/* Right Side: Dynamic White-Label Brand Info */}
          <div className="flex items-center gap-3.5 sm:gap-4 min-w-0 flex-1">
            <div className="w-14 h-14 sm:w-16 sm:h-16 min-w-[56px] max-w-[56px] sm:min-w-[64px] sm:max-w-[64px] h-[56px] min-h-[56px] max-h-[56px] sm:h-[64px] sm:min-h-[64px] sm:max-h-[64px] rounded-full p-1 bg-slate-950/80 border border-white/15 shadow-lg flex items-center justify-center overflow-hidden shrink-0">
              {getActiveTenantConfig().logoUrl ? (
                <img
                  src={getActiveTenantConfig().logoUrl}
                  alt={getActiveTenantConfig().brandName}
                  className="w-full h-full object-cover rounded-full"
                />
              ) : (
                <span className="w-full h-full bg-slate-950 text-[#CCFF00] rounded-xl flex items-center justify-center font-black text-lg">
                  {getActiveTenantConfig().brandName.slice(0, 2)}
                </span>
              )}
            </div>

            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-lg sm:text-2xl font-black tracking-tight">
                  لوحة القيادة التنفيذية | {getActiveTenantConfig().brandName}
                </h2>
                {currentAdminUser && (
                  <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border shrink-0 ${
                    isDark ? 'bg-[#CCFF00]/15 text-[#CCFF00] border-[#CCFF00]/30' : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  }`}>
                    👤 {currentAdminUser.full_name} ({currentAdminUser.role === 'super_admin' ? 'مالك المنظومة' : currentAdminUser.role === 'tenant_admin' ? 'مدير الوكالة' : 'مدير معتمد'})
                  </span>
                )}
              </div>
              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                المركز الموحد لإدارة شبكة الفروع، المتاجر، الشركاء، والعمليات المالية
              </p>
            </div>
          </div>

          {/* Left Side: Clean Executive Control Hub */}
          <div className="flex items-center gap-2 sm:gap-3 flex-wrap shrink-0 self-end lg:self-auto">
            
            {/* Active Stores Status Pill */}
            <div className={`px-3.5 py-2 rounded-2xl border flex items-center gap-2 text-xs font-bold ${
              isDark ? 'bg-[#080C13] border-white/10 text-emerald-400' : 'bg-slate-50 border-slate-200 text-emerald-700'
            }`}>
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>المتاجر النشطة:</span>
              <strong className="font-mono text-sm">{realStores.filter((s) => s.subscription_active).length} / {realStores.length}</strong>
            </div>

            {/* 🌙 / ☀️ Theme Switcher */}
            <button
              type="button"
              onClick={toggleTheme}
              className={`p-2.5 rounded-2xl border transition flex items-center gap-1.5 text-xs font-bold ${
                isDark
                  ? 'bg-white/5 border-white/10 text-yellow-300 hover:bg-white/10'
                  : 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
              }`}
              title={isDark ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن'}
            >
              {isDark ? <Sun className="w-4 h-4 text-[#CCFF00]" /> : <Moon className="w-4 h-4 text-slate-700" />}
              <span className="hidden sm:inline">{isDark ? 'فاتح' : 'داكن'}</span>
            </button>

            {/* 🔔 Notifications Center Bell */}
            <NotificationBell
              portalName="لوحة المالك (Super Admin)"
              portalFilter="super_admin"
              className={`p-2.5 rounded-2xl border text-xs font-bold transition flex items-center gap-1.5 ${
                isDark ? 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10' : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200'
              }`}
            />

            {/* 📢 Broadcast Notification */}
            {canPerform('can_send_notifications') && (
              <button
                type="button"
                onClick={handleOpenBroadcastNotification}
                className="px-3.5 py-2.5 rounded-2xl bg-[#CCFF00] hover:bg-[#b8e600] text-slate-950 text-xs font-black transition flex items-center gap-1.5 shadow-md shadow-[#CCFF00]/20"
                title="إرسال إشعار فوري لجميع المتاجر والشركاء"
              >
                <Send className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">إشعار عام 📢</span>
              </button>
            )}

            {/* ⋯ Advanced Operations Menu (Safely Hides Reset Button) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsHeaderMenuOpen(!isHeaderMenuOpen)}
                className={`p-2.5 rounded-2xl border transition flex items-center justify-center ${
                  isDark ? 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10' : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200'
                }`}
                title="خيارات إضافية"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {isHeaderMenuOpen && (
                <div className={`absolute left-0 mt-2 w-52 rounded-2xl p-2 border shadow-2xl z-50 animate-fade-in ${
                  isDark ? 'bg-[#0E1622] border-white/15 text-slate-200' : 'bg-white border-slate-200 text-slate-800'
                }`}>
                  <button
                    type="button"
                    onClick={() => {
                      setIsHeaderMenuOpen(false);
                      handleMasterLogout();
                    }}
                    className={`w-full p-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition text-right ${
                      isDark ? 'hover:bg-white/5 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5 text-amber-400" />
                    <span>قفل وتسجيل الخروج</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsHeaderMenuOpen(false);
                      setChangePasswordError(null);
                      setChangePasswordSuccess(null);
                      setNewAdminPassword('');
                      setConfirmAdminPassword('');
                      setIsChangePasswordModalOpen(true);
                    }}
                    className={`w-full p-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition text-right mt-1 ${
                      isDark ? 'hover:bg-white/5 text-amber-300' : 'hover:bg-slate-100 text-amber-600'
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                    <span>تغيير كلمة المرور</span>
                  </button>

                  {stores.length > 0 && canPerform('can_reset_platform') && currentAdminUser?.role === 'super_admin' && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsHeaderMenuOpen(false);
                        setIsResetPlatformModalOpen(true);
                      }}
                      className="w-full p-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition text-right text-rose-400 hover:bg-rose-500/10 mt-1"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                      <span>تصفير المنصة بالكامل ⚠️</span>
                    </button>
                  )}
                </div>
              )}
            </div>

          </div>

        </div>
      </div>

      {/* ==================================================================== */}
      {/* 🧭 NAVIGATION: HUB vs FOCUSED SUB-SECTION */}
      {/* ==================================================================== */}
      {activeSubTab === 'hub' ? (
        <div className="space-y-6 animate-fade-in">
          
          {/* Master Overview & Key Network Metrics */}
          <div className={`rounded-3xl p-6 border shadow-2xl relative overflow-hidden transition-colors ${
            isDark ? 'bg-[#0E1622] border-white/10' : 'bg-white border-slate-200'
          }`}>
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#CCFF00] animate-ping" />
                  <span className={`text-xs font-bold ${isDark ? 'text-[#CCFF00]' : 'text-emerald-700'}`}>
                    مركز التحكم الشامل بالمنظومة (Executive Hub)
                  </span>
                </div>
                <h3 className={`text-xl sm:text-2xl font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>
                  أقسام وإدارة المنصة المركزية ⚡
                </h3>
                <p className={`text-xs sm:text-sm max-w-2xl leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  اختر أحد الأقسام بالأسفل لإدارته والتحكم فيه بالكامل. عند فتح أي قسم يختفي باقي الأقسام للتركيز ويمكنك العودة في أي لحظة.
                </p>
              </div>

              {/* Primary Action Button */}
              {canPerform('can_manage_stores') && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveFoundingLead(null);
                    setName('');
                    setSlug('');
                    setCustomDomain('');
                    setLogoUrl('');
                    setLogoStats(null);
                    setManagerName('');
                    setManagerContact('');
                    setManagerPin('9999');
                    setIsOnboardingModalOpen(true);
                  }}
                  className="px-6 py-3.5 rounded-2xl bg-[#CCFF00] hover:bg-[#b8e600] text-slate-950 font-black text-xs sm:text-sm shadow-xl shadow-[#CCFF00]/20 transition transform active:scale-95 flex items-center justify-center gap-2 self-start lg:self-auto shrink-0"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>تأسيس متجر جديد ✨</span>
                </button>
              )}

            </div>

            {/* 4 Overview Metric Boxes */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-6">
              <div className={`p-4 rounded-2xl border ${isDark ? 'bg-[#080C13] border-white/5' : 'bg-slate-50 border-slate-200'}`}>
                <span className="text-[11px] text-slate-400 block font-bold">مبيعات شبكة المتاجر</span>
                <span className="text-xl font-black text-emerald-400 font-mono">
                  {totalPlatformSales.toLocaleString()} <span className="text-xs font-sans">ر.س</span>
                </span>
              </div>
              <div className={`p-4 rounded-2xl border ${isDark ? 'bg-[#080C13] border-white/5' : 'bg-slate-50 border-slate-200'}`}>
                <span className="text-[11px] text-slate-400 block font-bold">عملاء الولاء المسجلون</span>
                <span className="text-xl font-black text-cyan-400 font-mono">
                  {totalPlatformCustomers.toLocaleString()} <span className="text-xs font-sans">عميل</span>
                </span>
              </div>
              <div className={`p-4 rounded-2xl border ${isDark ? 'bg-[#080C13] border-white/5' : 'bg-slate-50 border-slate-200'}`}>
                <span className="text-[11px] text-slate-400 block font-bold">المتاجر والطلبات</span>
                <span className="text-xl font-black text-amber-400 font-mono">
                  {stores.length + unconvertedLeads.length} <span className="text-xs font-sans">متجر</span>
                </span>
              </div>
              <div className={`p-4 rounded-2xl border ${isDark ? 'bg-[#080C13] border-white/5' : 'bg-slate-50 border-slate-200'}`}>
                <span className="text-[11px] text-slate-400 block font-bold">طلبات جديدة معلقة</span>
                <span className="text-xl font-black text-purple-400 font-mono">
                  {unconvertedLeads.length} <span className="text-xs font-sans">طلب</span>
                </span>
              </div>
            </div>

          </div>

          {/* 🔲 THE 5 MASTER EXECUTIVE SECTION CARDS */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            
            {/* Card 1: Stores & Leads */}
            <div
              onClick={() => handleSubTabChange('stores')}
              className={`rounded-3xl p-6 border transition-all duration-300 text-right flex flex-col justify-between shadow-xl hover:shadow-2xl hover:-translate-y-1 cursor-pointer group ${
                isDark ? 'bg-[#0E1622] hover:bg-[#121B2A] border-white/10 hover:border-[#CCFF00]/40' : 'bg-white hover:bg-slate-50 border-slate-200 hover:border-emerald-500/40'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 group-hover:scale-110 transition-transform">
                    <StoreIcon className="w-6 h-6" />
                  </div>
                  <span className={`text-[11px] font-mono font-bold px-3 py-1 rounded-full border ${
                    isDark ? 'bg-[#080C13] border-white/10 text-amber-300' : 'bg-slate-100 border-slate-200 text-amber-800'
                  }`}>
                    {stores.length + unconvertedLeads.length} متجر وطلب
                  </span>
                </div>

                <div className="space-y-1.5">
                  <h4 className="text-lg font-black group-hover:text-[#CCFF00] transition-colors">
                    شبكة المتاجر والطلبات
                  </h4>
                  <p className={`text-xs leading-relaxed line-clamp-2 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    متابعة كافة المتاجر، الكاشيرات، بوابات الزبائن (PWA)، كاشير المبيعات (POS)، وتأسيس المتاجر الجديدة.
                  </p>
                </div>
              </div>

              <div className="pt-4 mt-6 border-t border-white/5 flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-400">
                  {realStores.filter((s) => s.subscription_active).length} متجر نشط
                </span>
                <span className="text-xs font-black text-[#CCFF00] flex items-center gap-1 group-hover:-translate-x-1 transition-transform">
                  <span>فتح القسم</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </span>
              </div>
            </div>

            {/* Card 2: Partners & Affiliates */}
            {canPerform('can_manage_partners') && (
              <div
                onClick={() => handleSubTabChange('partners')}
                className={`rounded-3xl p-6 border transition-all duration-300 text-right flex flex-col justify-between shadow-xl hover:shadow-2xl hover:-translate-y-1 cursor-pointer group ${
                  isDark ? 'bg-[#0E1622] hover:bg-[#121B2A] border-white/10 hover:border-[#CCFF00]/40' : 'bg-white hover:bg-slate-50 border-slate-200 hover:border-emerald-500/40'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 group-hover:scale-110 transition-transform">
                      <Users className="w-6 h-6" />
                    </div>
                    <span className={`text-[11px] font-mono font-bold px-3 py-1 rounded-full border ${
                      isDark ? 'bg-[#080C13] border-white/10 text-cyan-300' : 'bg-slate-100 border-slate-200 text-cyan-800'
                    }`}>
                      برنامج الشركاء
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <h4 className="text-lg font-black group-hover:text-[#CCFF00] transition-colors">
                      شركاء المبيعات والمسوقين
                    </h4>
                    <p className={`text-xs leading-relaxed line-clamp-2 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      توليد وتتبع أكواد الإحالة (rXXXX)، مراقبة زيارات الروابط، واحتساب وتسوية العمولات المستحقة.
                    </p>
                  </div>
                </div>

                <div className="pt-4 mt-6 border-t border-white/5 flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-400">
                    تسوية وصرف العمولات
                  </span>
                  <span className="text-xs font-black text-[#CCFF00] flex items-center gap-1 group-hover:-translate-x-1 transition-transform">
                    <span>فتح القسم</span>
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            )}

            {/* Card 3: Billing & Financials */}
            {(canPerform('can_view_financials') || canPerform('can_manage_billing')) && (
              <div
                onClick={() => handleSubTabChange('billing')}
                className={`rounded-3xl p-6 border transition-all duration-300 text-right flex flex-col justify-between shadow-xl hover:shadow-2xl hover:-translate-y-1 cursor-pointer group ${
                  isDark ? 'bg-[#0E1622] hover:bg-[#121B2A] border-white/10 hover:border-[#CCFF00]/40' : 'bg-white hover:bg-slate-50 border-slate-200 hover:border-emerald-500/40'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 group-hover:scale-110 transition-transform">
                      <CreditCard className="w-6 h-6" />
                    </div>
                    <span className={`text-[11px] font-mono font-bold px-3 py-1 rounded-full border ${
                      isDark ? 'bg-[#080C13] border-white/10 text-emerald-300' : 'bg-slate-100 border-slate-200 text-emerald-800'
                    }`}>
                      السجل المالي العام
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <h4 className="text-lg font-black group-hover:text-[#CCFF00] transition-colors">
                      الفوترة والاشتراكات والسيولة
                    </h4>
                    <p className={`text-xs leading-relaxed line-clamp-2 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      متابعة التدفقات المالية، صافي دخل المنصة، رسوم بوابات الدفع، سندات القبض، وحاسبة الأرباح.
                    </p>
                  </div>
                </div>

                <div className="pt-4 mt-6 border-t border-white/5 flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-400">
                    تدفقات موثقة
                  </span>
                  <span className="text-xs font-black text-[#CCFF00] flex items-center gap-1 group-hover:-translate-x-1 transition-transform">
                    <span>فتح القسم</span>
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            )}

            {/* Card 4: Integrations & APIs */}
            {(currentAdminUser?.role === 'super_admin' || canPerform('can_manage_admins')) && (
              <div
                onClick={() => handleSubTabChange('integrations')}
                className={`rounded-3xl p-6 border transition-all duration-300 text-right flex flex-col justify-between shadow-xl hover:shadow-2xl hover:-translate-y-1 cursor-pointer group ${
                  isDark ? 'bg-[#0E1622] hover:bg-[#121B2A] border-white/10 hover:border-[#CCFF00]/40' : 'bg-white hover:bg-slate-50 border-slate-200 hover:border-emerald-500/40'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="w-12 h-12 rounded-2xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-400 group-hover:scale-110 transition-transform">
                      <KeyRound className="w-6 h-6" />
                    </div>
                    <span className={`text-[11px] font-mono font-bold px-3 py-1 rounded-full border ${
                      isDark ? 'bg-[#080C13] border-white/10 text-purple-300' : 'bg-slate-100 border-slate-200 text-purple-800'
                    }`}>
                      ربط سحابي
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <h4 className="text-lg font-black group-hover:text-[#CCFF00] transition-colors">
                      التكاملات ومفاتيح الربط و API
                    </h4>
                    <p className={`text-xs leading-relaxed line-clamp-2 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      إدارة مفاتيح الـ API، بوابات الدفع الإلكتروني، إشعارات الويب، والمساعد الذكي.
                    </p>
                  </div>
                </div>

                <div className="pt-4 mt-6 border-t border-white/5 flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-400">
                    مفاتيح مشفرة
                  </span>
                  <span className="text-xs font-black text-[#CCFF00] flex items-center gap-1 group-hover:-translate-x-1 transition-transform">
                    <span>فتح القسم</span>
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            )}

            {/* Card 5: Team & Access RBAC */}
            {(currentAdminUser?.role === 'super_admin' || canPerform('can_manage_admins')) && (
              <div
                onClick={() => handleSubTabChange('team')}
                className={`rounded-3xl p-6 border transition-all duration-300 text-right flex flex-col justify-between shadow-xl hover:shadow-2xl hover:-translate-y-1 cursor-pointer group ${
                  isDark ? 'bg-[#0E1622] hover:bg-[#121B2A] border-white/10 hover:border-[#CCFF00]/40' : 'bg-white hover:bg-slate-50 border-slate-200 hover:border-emerald-500/40'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="w-12 h-12 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 group-hover:scale-110 transition-transform">
                      <ShieldCheck className="w-6 h-6" />
                    </div>
                    <span className={`text-[11px] font-mono font-bold px-3 py-1 rounded-full border ${
                      isDark ? 'bg-[#080C13] border-white/10 text-rose-300' : 'bg-slate-100 border-slate-200 text-rose-800'
                    }`}>
                      صلاحيات RBAC
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <h4 className="text-lg font-black group-hover:text-[#CCFF00] transition-colors">
                      فريق الإدارة والأدوار والصلاحيات
                    </h4>
                    <p className={`text-xs leading-relaxed line-clamp-2 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      إدارة المشرفين، تخصيص الصلاحيات الدقيقة لكل موظف، وسجلات تدقيق العمليات والأمان.
                    </p>
                  </div>
                </div>

                <div className="pt-4 mt-6 border-t border-white/5 flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-400">
                    أمان وعزل كامل
                  </span>
                  <span className="text-xs font-black text-[#CCFF00] flex items-center gap-1 group-hover:-translate-x-1 transition-transform">
                    <span>فتح القسم</span>
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            )}

          </div>

        </div>
      ) : (
        /* ⬅️ FOCUSED WORKSPACE NAVIGATION BREADCRUMB HEADER (Active when a section is open) */
        <div className={`rounded-2xl p-3.5 sm:p-4 border shadow-xl backdrop-blur-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 sticky top-2 z-30 animate-fade-in transition-colors ${
          isDark ? 'bg-[#0E1622]/95 border-white/10 text-white' : 'bg-white/95 border-slate-200 text-slate-900'
        }`}>
          {/* Back to Hub Button & Section Title */}
          <div className="flex items-center gap-3 flex-wrap min-w-0">
            <button
              type="button"
              onClick={() => handleSubTabChange('hub')}
              className="px-4 py-2.5 rounded-xl bg-[#CCFF00] hover:bg-[#b8e600] text-slate-950 font-black text-xs sm:text-sm flex items-center gap-2 shadow-lg shadow-[#CCFF00]/20 transition-all hover:scale-[1.02] active:scale-95 shrink-0"
            >
              <ArrowRight className="w-4 h-4" />
              <span>العودة للوحة الرئيسية (كافة الأقسام)</span>
            </button>

            <div className={`h-6 w-px hidden sm:block ${isDark ? 'bg-white/10' : 'bg-slate-200'}`} />

            <div className="flex items-center gap-2.5 min-w-0">
              <span className="text-xs sm:text-sm font-black flex items-center gap-2 truncate">
                {activeSubTab === 'stores' && <>🏬 دليل وشبكة المتاجر والطلبات</>}
                {activeSubTab === 'partners' && <>🤝 شركاء المبيعات والمسوقين</>}
                {activeSubTab === 'billing' && <>💳 المركز المالي العام والفوترة والاشتراكات</>}
                {activeSubTab === 'integrations' && <>⚙️ التكاملات ومفاتيح الربط و API</>}
                {activeSubTab === 'team' && <>👥 فريق الإدارة والأدوار والصلاحيات</>}
              </span>
            </div>
          </div>

          {/* Quick Jump Dropdown */}
          <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
            <span className={`text-[11px] hidden lg:inline font-bold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>انتقال سريع:</span>
            <select
              value={activeSubTab}
              onChange={(e) => handleSubTabChange(e.target.value as any)}
              className={`text-xs font-bold rounded-xl px-3 py-2 outline-none border transition cursor-pointer ${
                isDark ? 'bg-[#080C13] border-white/10 text-white focus:border-[#CCFF00]' : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-emerald-500'
              }`}
            >
              <option value="hub">⬅️ لوحة الأقسام (الرئيسية)</option>
              <option value="stores">🏬 شبكة المتاجر والطلبات</option>
              {canPerform('can_manage_partners') && <option value="partners">🤝 شركاء المبيعات والمسوقين</option>}
              {(canPerform('can_view_financials') || canPerform('can_manage_billing')) && <option value="billing">💳 الفوترة والمركز المالي</option>}
              {(currentAdminUser?.role === 'super_admin' || canPerform('can_manage_admins')) && <option value="integrations">⚙️ التكاملات ومفاتيح الربط</option>}
              {(currentAdminUser?.role === 'super_admin' || canPerform('can_manage_admins')) && <option value="team">👥 فريق الإدارة والصلاحيات</option>}
            </select>
          </div>
        </div>
      )}

      {/* Sub-Components Renders */}
      <div className={activeSubTab === 'partners' ? 'block' : 'hidden'}>
        <SuperAdminPartnersConsole isDark={isDark} />
      </div>

      <div className={activeSubTab === 'integrations' ? 'block' : 'hidden'}>
        <SuperAdminIntegrationsHub isDark={isDark} />
      </div>

      <div className={activeSubTab === 'billing' ? 'block' : 'hidden'}>
        <SuperAdminBillingConsole isDark={isDark} />
      </div>

      <div className={activeSubTab === 'team' ? 'block' : 'hidden'}>
        <SuperAdminTeamConsole currentUser={currentAdminUser} isDark={isDark} />
      </div>

      <div className={activeSubTab === 'stores' ? 'block space-y-8' : 'hidden'}>
        {/* 🌟 Header Action Bar */}
        <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 sm:p-6 rounded-3xl border shadow-xl backdrop-blur-xl transition-colors ${
          isDark ? 'bg-[#0E1622] border-white/10 text-white' : 'bg-white border-slate-200 text-slate-900 shadow-md'
        }`}>
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <StoreIcon className="w-6 h-6 text-amber-500" />
              <h3 className={`text-xl font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>دليل ومتابعة المتاجر والطلبات</h3>
              <span className={`text-xs font-mono font-bold px-2.5 py-0.5 rounded-full border ${
                isDark ? 'bg-amber-500/20 text-amber-300 border-amber-500/40' : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}>
                {stores.length + unconvertedLeads.length} متجر وطلب
              </span>
            </div>
            <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              إدارة شاملة وموحدة لجميع المتاجر النشطة، طلبات الانضمام، المراحل، والفوترة في شاشة واحدة.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => loadStores(true)}
              disabled={isRefreshingData}
              className={`px-4 py-3 rounded-2xl text-xs font-bold transition flex items-center gap-2 border shadow-sm ${
                isDark ? 'bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border-slate-700' : 'bg-slate-100 hover:bg-slate-200 text-slate-700 hover:text-slate-900 border-slate-200'
              }`}
              title="تحديث البيانات من السيرفر"
            >
              <RefreshCw className={`w-4 h-4 text-amber-500 ${isRefreshingData ? 'animate-spin' : ''}`} />
              <span>{isRefreshingData ? 'جاري التحديث...' : 'تحديث البيانات'}</span>
            </button>

            {canPerform('can_manage_stores') && (
              <button
                onClick={() => {
                  setActiveFoundingLead(null);
                  setName('');
                  setSlug('');
                  setCustomDomain('');
                  setLogoUrl('');
                  setLogoStats(null);
                  setManagerName('');
                  setManagerContact('');
                  setManagerPin('9999');
                  setIsOnboardingModalOpen(true);
                }}
                className="px-5 py-3 rounded-2xl bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-400 hover:to-amber-300 text-slate-950 font-black text-xs sm:text-sm shadow-xl shadow-amber-500/20 transition flex items-center gap-2 transform active:scale-95"
              >
                <PlusCircle className="w-5 h-5" />
                <span>➕ تأسيس متجر جديد (Concierge Onboarding)</span>
              </button>
            )}
          </div>
        </div>

        {/* 📊 Top Global Platform Metrics Row (Image 2 + Platform Totals) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
          {/* 1. طلب جديد */}
          <div className={`p-4 rounded-2xl border transition space-y-1.5 shadow-lg relative overflow-hidden group ${
            isDark ? 'bg-[#0E1622] border-blue-500/30 hover:border-blue-500/60' : 'bg-white border-blue-200 hover:border-blue-400'
          }`}>
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-bold ${isDark ? 'text-blue-400' : 'text-blue-600'}`}>طلب جديد 🆕</span>
              <span className="text-base">📥</span>
            </div>
            <span className={`text-2xl font-black font-mono block ${isDark ? 'text-white' : 'text-slate-900'}`}>
              {pipelineCounts['طلب جديد'] || 0}
            </span>
            <span className={`text-[10px] block truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>بانتظار البدء والتأسيس</span>
          </div>

          {/* 2. جاري التأسيس */}
          <div className={`p-4 rounded-2xl border transition space-y-1.5 shadow-lg relative overflow-hidden group ${
            isDark ? 'bg-[#0E1622] border-amber-500/30 hover:border-amber-500/60' : 'bg-white border-amber-200 hover:border-amber-400'
          }`}>
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-bold ${isDark ? 'text-amber-400' : 'text-amber-600'}`}>جاري التأسيس ⚙️</span>
              <span className="text-base">🛠️</span>
            </div>
            <span className={`text-2xl font-black font-mono block ${isDark ? 'text-amber-400' : 'text-amber-600'}`}>
              {pipelineCounts['جاري التأسيس'] || 0}
            </span>
            <span className={`text-[10px] block truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>جاري إعداد الهوية والبوابات</span>
          </div>

          {/* 3. تم التأسيس */}
          <div className={`p-4 rounded-2xl border transition space-y-1.5 shadow-lg relative overflow-hidden group ${
            isDark ? 'bg-[#0E1622] border-teal-500/30 hover:border-teal-500/60' : 'bg-white border-teal-200 hover:border-teal-400'
          }`}>
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-bold ${isDark ? 'text-teal-400' : 'text-teal-600'}`}>تم التأسيس 🚀</span>
              <span className="text-base">⚡</span>
            </div>
            <span className={`text-2xl font-black font-mono block ${isDark ? 'text-teal-300' : 'text-teal-700'}`}>
              {pipelineCounts['تم التأسيس'] || 0}
            </span>
            <span className={`text-[10px] block truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>بوابات جاهزة / فترة تجربة</span>
          </div>

          {/* 4. تحت المراجعة */}
          <div className={`p-4 rounded-2xl border transition space-y-1.5 shadow-lg relative overflow-hidden group ${
            isDark ? 'bg-[#0E1622] border-purple-500/30 hover:border-purple-500/60' : 'bg-white border-purple-200 hover:border-purple-400'
          }`}>
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-bold ${isDark ? 'text-purple-400' : 'text-purple-600'}`}>تحت المراجعة ⏳</span>
              <span className="text-base">📋</span>
            </div>
            <span className={`text-2xl font-black font-mono block ${isDark ? 'text-purple-300' : 'text-purple-700'}`}>
              {pipelineCounts['تحت المراجعة'] || 0}
            </span>
            <span className={`text-[10px] block truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>موقوف أو بانتظار الاعتماد</span>
          </div>

          {/* 5. مشترك مدفوع */}
          <div className={`p-4 rounded-2xl border-2 transition space-y-1.5 shadow-xl relative overflow-hidden group ${
            isDark ? 'bg-gradient-to-br from-emerald-950/50 to-[#0E1622] border-emerald-500/50 hover:border-emerald-400' : 'bg-gradient-to-br from-emerald-50 to-white border-emerald-300 hover:border-emerald-500'
          }`}>
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-bold flex items-center gap-1 ${isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>
                <span>مشترك مدفوع</span>
                <Crown className="w-3.5 h-3.5 text-amber-500" />
              </span>
              <span className="text-base">👑</span>
            </div>
            <span className={`text-2xl font-black font-mono block ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`}>
              {pipelineCounts['مشترك مدفوع'] || 0}
            </span>
            <span className={`text-[10px] block truncate font-medium ${isDark ? 'text-emerald-400/80' : 'text-emerald-700/80'}`}>اشتراكات مفعلة ومسددة</span>
          </div>

          {/* 6. إجمالي زبائن المتاجر (مطلب إضافي من المستخدم) */}
          <div className={`p-4 rounded-2xl border transition space-y-1.5 shadow-xl relative overflow-hidden group ${
            isDark ? 'bg-gradient-to-br from-sky-950/50 to-[#0E1622] border-sky-500/40 hover:border-sky-400' : 'bg-gradient-to-br from-sky-50 to-white border-sky-200 hover:border-sky-400'
          }`}>
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-bold flex items-center gap-1 ${isDark ? 'text-sky-400' : 'text-sky-700'}`}>
                <Users className="w-3.5 h-3.5 text-sky-500" />
                <span>زبائن المتاجر</span>
              </span>
              <span className="text-base">👥</span>
            </div>
            <span className={`text-2xl font-black font-mono block ${isDark ? 'text-sky-300' : 'text-sky-700'}`}>
              {totalPlatformCustomers.toLocaleString()}
            </span>
            <span className={`text-[10px] block truncate ${isDark ? 'text-sky-400/80' : 'text-sky-600'}`}>إجمالي الزبائن والعملاء</span>
          </div>

          {/* 7. إجمالي مبيعات المتاجر النشطة */}
          <div className={`p-4 rounded-2xl border transition space-y-1.5 shadow-xl relative overflow-hidden group ${
            isDark ? 'bg-gradient-to-br from-amber-950/40 to-[#0E1622] border-amber-500/40 hover:border-amber-400' : 'bg-gradient-to-br from-amber-50 to-white border-amber-200 hover:border-amber-400'
          }`}>
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-bold flex items-center gap-1 ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>
                <DollarSign className="w-3.5 h-3.5 text-amber-500" />
                <span>إجمالي مبيعات المتاجر</span>
              </span>
              <span className="text-base">💰</span>
            </div>
            <span className={`text-xl sm:text-2xl font-black font-mono block truncate ${isDark ? 'text-amber-300' : 'text-amber-700'}`}>
              {totalPlatformSales.toLocaleString()} <span className="text-xs font-normal">ر.س</span>
            </span>
            <span className={`text-[10px] block truncate ${isDark ? 'text-amber-400/80' : 'text-amber-600'}`}>إجمالي إيرادات المتاجر النشطة</span>
          </div>
        </div>

        {/* ☕ بيئة العرض والتجربة التفاعلية المعزولة (Demo Cafe Showcase & Instant Reset) */}
        <div className={`relative rounded-3xl border-2 p-5 sm:p-6 shadow-xl overflow-hidden transition-colors ${
          isDark ? 'bg-gradient-to-r from-cyan-950/40 via-[#0E1622] to-indigo-950/40 border-cyan-500/30' : 'bg-gradient-to-r from-cyan-50/80 via-white to-indigo-50/80 border-cyan-200 text-slate-900 shadow-md'
        }`}>
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="flex items-start gap-4">
              <div className={`w-12 h-12 rounded-2xl border flex items-center justify-center text-2xl shrink-0 shadow-inner ${
                isDark ? 'bg-cyan-500/20 border-cyan-500/40' : 'bg-cyan-100 border-cyan-300'
              }`}>
                ☕
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className={`text-base sm:text-lg font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>سديم كافيه ومخبوزات (Demo Cafe)</h4>
                  <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border font-bold ${
                    isDark ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40' : 'bg-cyan-100 text-cyan-800 border-cyan-200'
                  }`}>
                    معزول تماماً عن أرقام البزنس 🛡️
                  </span>
                  <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                    isDark ? 'bg-slate-800 text-slate-300 border-slate-700' : 'bg-slate-100 text-slate-700 border-slate-300'
                  }`}>
                    /demo-cafe
                  </span>
                </div>
                <p className={`text-xs max-w-2xl leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                  متجر تجريبي واقعي متكامل (سديم كافيه ومخبوزات - فرعان، منيو 19 منتجاً، طاولات، موظفون، وسجل مبيعات حية). يمكنك تجربته أو تصفير بياناته في أي لحظة.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <a
                href="/?store=demo-cafe&portal=customer"
                target="_blank"
                rel="noreferrer"
                className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold transition flex items-center gap-1.5 shadow-sm ${
                  isDark ? 'bg-[#080C13] hover:bg-slate-800 border-white/10 text-cyan-300' : 'bg-white hover:bg-cyan-50 border-cyan-200 text-cyan-800'
                }`}
                title="فتح محفظة العميل لمتجر الديمو"
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>محفظة العميل</span>
              </a>

              <a
                href="/?store=demo-cafe&portal=cashier"
                target="_blank"
                rel="noreferrer"
                className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold transition flex items-center gap-1.5 shadow-sm ${
                  isDark ? 'bg-[#080C13] hover:bg-slate-800 border-white/10 text-amber-300' : 'bg-white hover:bg-amber-50 border-amber-200 text-amber-800'
                }`}
                title="فتح نقطة البيع (PIN: 1234)"
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>نقطة البيع (1234)</span>
              </a>

              <a
                href="/?store=demo-cafe&portal=admin"
                target="_blank"
                rel="noreferrer"
                className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold transition flex items-center gap-1.5 shadow-sm ${
                  isDark ? 'bg-[#080C13] hover:bg-slate-800 border-white/10 text-emerald-300' : 'bg-white hover:bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}
                title="فتح لوحة إدارة المتجر (PIN: 9999)"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>إدارة المتجر (9999)</span>
              </a>

              <button
                onClick={handleResetDemoStore}
                disabled={isResettingDemo}
                className={`px-4 py-2.5 rounded-xl border text-xs font-black transition flex items-center gap-1.5 shadow-md active:scale-95 disabled:opacity-50 ${
                  isDark ? 'bg-cyan-500/20 hover:bg-cyan-500 text-cyan-300 hover:text-slate-950 border-cyan-500/40' : 'bg-cyan-600 hover:bg-cyan-700 text-white border-cyan-600'
                }`}
                title="تصفير وحذف جميع حركات وعملاء الديمو وإعادته لنقطة الصفر الأصلية"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isResettingDemo ? 'animate-spin' : ''}`} />
                <span>{isResettingDemo ? 'جاري التصفير...' : '🔄 تصفير متجر الديمو (Reset)'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* 🔍 Search & 5-Stage Filter Bar */}
        <div className={`p-4 rounded-3xl border space-y-3 shadow-lg transition-colors ${
          isDark ? 'bg-[#0E1622] border-white/10' : 'bg-white border-slate-200 shadow-sm'
        }`}>
          <div className={`flex items-center gap-2 p-2.5 rounded-2xl border ${
            isDark ? 'bg-[#080C13] border-white/10' : 'bg-slate-50 border-slate-200'
          }`}>
            <Search className="w-4 h-4 text-slate-400 mr-2 shrink-0" />
            <input
              type="text"
              value={storeSearchQuery}
              onChange={(e) => setStoreSearchQuery(e.target.value)}
              placeholder="ابحث باسم المتجر، الرابط المخصص (/slug)، جوال المدير، أو اسم المسؤول..."
              className={`bg-transparent text-xs sm:text-sm outline-none w-full ${isDark ? 'text-white placeholder-slate-500' : 'text-slate-900 placeholder-slate-400'}`}
            />
            {storeSearchQuery && (
              <button onClick={() => setStoreSearchQuery('')} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {[
              { id: 'ALL', label: 'الكل 🌐' },
              { id: 'طلب جديد', label: 'طلب جديد 🆕' },
              { id: 'جاري التأسيس', label: 'جاري التأسيس ⚙️' },
              { id: 'تم التأسيس', label: 'تم التأسيس 🚀' },
              { id: 'تحت المراجعة', label: 'تحت المراجعة ⏳' },
              { id: 'مشترك مدفوع', label: 'مشترك مدفوع 👑' },
            ].map((tab) => {
              const count = tab.id === 'ALL'
                ? pipelineCounts['ALL'] || 0
                : pipelineCounts[tab.id] || 0;
              return (
                <button
                  key={tab.id}
                  onClick={() => setStoreStageFilter(tab.id as any)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap flex items-center gap-1.5 ${
                    storeStageFilter === tab.id
                      ? 'bg-amber-500 text-slate-950 font-black shadow-lg shadow-amber-500/20'
                      : isDark
                        ? 'bg-[#080C13] text-slate-400 hover:text-white border border-white/10'
                        : 'bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded-md ${
                    storeStageFilter === tab.id
                      ? 'bg-black/20 text-slate-950'
                      : isDark ? 'bg-slate-900 text-slate-400' : 'bg-slate-200 text-slate-700'
                  }`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 🏪 Master Unified Stores & Leads Directory Listing */}
        <div className="space-y-5">
          {filteredStores.length === 0 && filteredLeads.length === 0 ? (
            <div className="p-12 rounded-3xl bg-slate-900/50 border border-dashed border-slate-800 text-center space-y-4">
              <div className="w-16 h-16 rounded-3xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 mx-auto text-3xl font-bold">
                🏪
              </div>
              <h4 className="text-base font-bold text-white">لا توجد عناصر مطابقة للفلتر أو البحث المحدد</h4>
              <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                يمكنك تغيير تصنيف الفلتر أو البحث، أو تأسيس متجر جديد بالضغط على الزر أدناه.
              </p>
              <button
                onClick={() => {
                  setActiveFoundingLead(null);
                  setName('');
                  setSlug('');
                  setCustomDomain('');
                  setLogoUrl('');
                  setLogoStats(null);
                  setManagerName('');
                  setManagerContact('');
                  setManagerPin('9999');
                  setIsOnboardingModalOpen(true);
                }}
                className="px-6 py-3 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition inline-flex items-center gap-2 shadow-lg shadow-amber-500/20"
              >
                <PlusCircle className="w-4 h-4" />
                <span>تأسيس متجر جديد الآن 🚀</span>
              </button>
            </div>
          ) : (
            <>
              {/* 1. Stores Cards */}
              {filteredStores.map((s) => {
                const stats = (s.id && storesAnalytics[s.id]) || {
                  customerCount: 0,
                  totalSales: 0,
                  totalPoints: 0,
                  staffCount: 1,
                };
                const storeInvs = (s.id && allInvoices[s.id]) || [];
                const totalPaid = storeInvs.filter((i) => i.status === 'paid').reduce((sum, i) => sum + i.amount, 0);
                const stageInfo = resolveUnifiedStage(s);

                return (
                  <div
                    key={s.id}
                    className={`p-6 sm:p-7 rounded-3xl border transition space-y-5 relative overflow-hidden shadow-2xl backdrop-blur-xl ${
                      isDark
                        ? 'bg-[#0E1622] border-white/10 hover:border-amber-500/40 text-white'
                        : 'bg-white border-slate-200 hover:border-amber-500/40 text-slate-900 shadow-md'
                    }`}
                  >
                    <div
                      className="absolute top-0 right-0 left-0 h-1.5"
                      style={{ background: `linear-gradient(to right, ${s.primary_color || '#0F172A'}, ${s.secondary_color || '#F59E0B'})` }}
                    ></div>

                    {/* Top Store Info & Status */}
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-1">
                      <div className="flex items-center space-x-3.5 rtl:space-x-reverse">
                        {s.logo_url ? (
                          <img
                            src={s.logo_url}
                            alt={s.name}
                            className={`w-16 h-16 rounded-2xl object-cover border shadow-md flex-shrink-0 ${
                              isDark ? 'border-slate-700' : 'border-slate-200'
                            }`}
                          />
                        ) : (
                          <div
                            className="w-16 h-16 rounded-2xl flex items-center justify-center font-bold text-2xl border shadow-inner flex-shrink-0"
                            style={{
                              backgroundColor: s.primary_color || '#0F172A',
                              borderColor: s.secondary_color || '#F59E0B',
                              color: s.secondary_color || '#F59E0B',
                            }}
                          >
                            {(s.name || 'متجر').slice(0, 2)}
                          </div>
                        )}
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className={`font-bold text-base sm:text-lg ${isDark ? 'text-white' : 'text-slate-900'}`}>{s.name}</h4>
                            {s.store_code && (
                              <span
                                title="معرف المتجر الفريد"
                                className={`text-[10px] font-mono px-2.5 py-0.5 rounded-full border font-extrabold tracking-wider ${
                                  isDark ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                }`}
                              >
                                {s.store_code}
                              </span>
                            )}
                            <span className={`text-[10px] font-mono px-2.5 py-0.5 rounded-full border font-bold ${
                              isDark ? 'bg-slate-800 text-amber-400 border-slate-700' : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}>
                              /{s.slug}
                            </span>

                            {isDemoStore(s) && (
                              <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border font-bold flex items-center gap-1 ${
                                isDark ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40' : 'bg-cyan-50 text-cyan-800 border-cyan-200'
                              }`}>
                                <span>🎯 متجر تجريبي (DEMO)</span>
                              </span>
                            )}
                            
                            {/* 🏷️ Unified 5-Stage Status Badge */}
                            <span className={`text-[10px] font-bold px-3 py-0.5 rounded-full border flex items-center gap-1 ${stageInfo.badgeClass}`}>
                              <span>{stageInfo.icon}</span>
                              <span>{stageInfo.label}</span>
                            </span>

                            {s.subscription_status === 'suspended' || !s.subscription_active ? (
                              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-400 border border-rose-500/30">
                                معلق 🔴
                              </span>
                            ) : null}

                            {stageInfo.isPaidActive ? (
                              <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border flex items-center gap-1 ${
                                isDark ? 'bg-purple-500/15 text-purple-300 border-purple-500/30' : 'bg-purple-50 text-purple-800 border-purple-200'
                              }`}>
                                <Sparkles className="w-3 h-3 text-purple-400" />
                                <span>{s.subscription_plan || 'الباقة الأساسية'}</span>
                              </span>
                            ) : (
                              <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border flex items-center gap-1 ${
                                isDark ? 'bg-teal-500/15 text-teal-300 border-teal-500/30' : 'bg-teal-50 text-teal-800 border-teal-200'
                              }`}>
                                <Clock className="w-3 h-3 text-teal-400" />
                                <span>
                                  {(() => {
                                    const tDays =
                                      s.trial_start_date && s.trial_end_date
                                        ? Math.max(
                                            0,
                                            Math.round(
                                              (new Date(s.trial_end_date).getTime() - new Date(s.trial_start_date).getTime()) /
                                                86400000
                                            )
                                          )
                                        : null;
                                    if (tDays === 0) return 'بانتظار التفعيل (بدون مجاني)';
                                    if (tDays) return `فترة تجربة مجانية (${tDays} يوم)`;
                                    return 'فترة تجربة مجانية';
                                  })()}
                                </span>
                              </span>
                            )}
                            {s.in_grace_period && (
                              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-orange-500/15 text-orange-400 border border-orange-500/30 flex items-center gap-1 animate-pulse">
                                <Clock className="w-3 h-3 text-orange-400" />
                                <span>فترة سماح ({s.grace_period_days ?? 3} أيام)</span>
                              </span>
                            )}
                            {s.complimentary_days_granted && s.complimentary_days_granted > 0 ? (
                              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 flex items-center gap-1">
                                <Gift className="w-3 h-3 text-indigo-400" />
                                <span>+{s.complimentary_days_granted} أيام ممنوحة</span>
                              </span>
                            ) : null}
                            {s.custom_domain && (
                              <span className={`text-[10px] font-mono px-2.5 py-0.5 rounded-full border flex items-center gap-1 font-bold ${
                                isDark ? 'bg-blue-500/10 text-blue-400 border-blue-500/30' : 'bg-blue-50 text-blue-800 border-blue-200'
                              }`}>
                                <Globe className="w-3 h-3 text-blue-400" />
                                <span>{s.custom_domain}</span>
                              </span>
                            )}
                          </div>
                          
                          {/* Manager Contact & Phone */}
                          <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs mt-1.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            <span>المدير: <strong className={isDark ? 'text-white' : 'text-slate-900'}>{s.manager_name || 'المدير العام'}</strong></span>
                            <span>•</span>
                            <span className="flex items-center space-x-1 rtl:space-x-reverse text-amber-500 font-mono font-bold" dir="ltr">
                              <Phone className="w-3 h-3 text-amber-500" />
                              <span>{s.manager_contact || '05xxxxxxxx'}</span>
                            </span>
                            {(() => {
                              const storeMods = getStoreActiveModules(s);
                              if (!storeMods.loyalty) return null;
                              const wCfg = WalletPassService.getWalletConfig(s);
                              if (wCfg.loyalty_mode === 'stamps') {
                                return (
                                  <>
                                    <span>•</span>
                                    <span>الولاء: <strong className="text-amber-400">أختام ({wCfg.stamps_target || 6})</strong></span>
                                  </>
                                );
                              }
                              if (wCfg.loyalty_mode === 'cashback') {
                                return (
                                  <>
                                    <span>•</span>
                                    <span>الولاء: <strong className="text-sky-400">كاش باك</strong></span>
                                  </>
                                );
                              }
                              return (
                                <>
                                  <span>•</span>
                                  <span>الولاء: <strong className="text-emerald-500">نقاط ({s.points_per_riyal || 1}x)</strong></span>
                                </>
                              );
                            })()}
                          </div>

                          {/* 🎛️ Active Modules SaaS Status Chips */}
                          <div className="flex items-center gap-1.5 flex-wrap mt-2">
                            <span
                              title={s.owner_enable_orders === false ? 'محظور من باقة المنصة (المالك)' : s.enable_orders === false ? 'معطل باختيار التاجر' : 'موديول الطلبات والمنيو نشط'}
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md border flex items-center gap-1 ${
                                s.owner_enable_orders === false
                                  ? 'bg-rose-500/10 text-rose-400 border-rose-500/30 line-through'
                                  : s.enable_orders === false
                                  ? 'bg-slate-800 text-slate-400 border-slate-700'
                                  : 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                              }`}
                            >
                              <ShoppingBag className="w-2.5 h-2.5" />
                              <span>منيو {s.owner_enable_orders === false ? '🔒' : s.enable_orders === false ? '⏸️' : '✅'}</span>
                            </span>

                            <span
                              title={s.owner_enable_bookings === false ? 'محظور من باقة المنصة (المالك)' : s.enable_bookings === false ? 'معطل باختيار التاجر' : 'موديول الحجوزات والمواعيد نشط'}
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md border flex items-center gap-1 ${
                                s.owner_enable_bookings === false
                                  ? 'bg-rose-500/10 text-rose-400 border-rose-500/30 line-through'
                                  : s.enable_bookings === false
                                  ? 'bg-slate-800 text-slate-400 border-slate-700'
                                  : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                              }`}
                            >
                              <Calendar className="w-2.5 h-2.5" />
                              <span>حجوزات {s.owner_enable_bookings === false ? '🔒' : s.enable_bookings === false ? '⏸️' : '✅'}</span>
                            </span>

                            <span
                              title={s.owner_enable_loyalty === false ? 'محظور من باقة المنصة (المالك)' : s.enable_loyalty === false ? 'معطل باختيار التاجر' : 'موديول برنامج الولاء نشط'}
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md border flex items-center gap-1 ${
                                s.owner_enable_loyalty === false
                                  ? 'bg-rose-500/10 text-rose-400 border-rose-500/30 line-through'
                                  : s.enable_loyalty === false
                                  ? 'bg-slate-800 text-slate-400 border-slate-700'
                                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              }`}
                            >
                              <Gift className="w-2.5 h-2.5" />
                              <span>ولاء {s.owner_enable_loyalty === false ? '🔒' : s.enable_loyalty === false ? '⏸️' : '✅'}</span>
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Store Controls Bar */}
                      <div className="flex items-center space-x-2 rtl:space-x-reverse self-start lg:self-auto flex-wrap gap-y-2">
                        {/* 🏛️ Quick 5-Stage Status Selector */}
                        <select
                          value={getStoreUnifiedStage(s)}
                          onChange={(e) => handleUpdateStoreStage(s, e.target.value as UnifiedLifecycleStage)}
                          className={`text-xs font-bold rounded-xl px-3 py-2 outline-none cursor-pointer transition shadow-inner border ${
                            isDark
                              ? 'bg-slate-950 border-slate-700 hover:border-[#CCFF00] text-amber-300'
                              : 'bg-slate-50 border-slate-300 hover:border-emerald-500 text-slate-800'
                          }`}
                          title="تغيير مرحلة المتجر في خط الأنابيب (يتم التحديث فورياً)"
                        >
                          <option value="طلب جديد">طلب جديد 🆕</option>
                          <option value="جاري التأسيس">جاري التأسيس ⚙️</option>
                          <option value="تم التأسيس">تم التأسيس 🚀</option>
                          <option value="تحت المراجعة">تحت المراجعة ⏳</option>
                          <option value="مشترك مدفوع">مشترك مدفوع 👑</option>
                        </select>

                        {/* WhatsApp Handover Quick Button */}
                        <button
                          onClick={() => {
                            const isScannerMode = !getStoreActiveModules(s).pos;
                            const cleanDomain = s.custom_domain
                              ? `https://${s.custom_domain.replace(/^https?:\/\//, '').replace(/\/$/, '')}`
                              : `${window.location.origin}/${s.slug}`;
                            const adminUrl = `${cleanDomain}/admin`;
                            const cashierUrl = `${cleanDomain}/${isScannerMode ? 'scan' : 'cashier'}`;
                            const custUrl = s.custom_domain ? `${cleanDomain}/` : cleanDomain;

                            const cleanPhone = (s.manager_contact || '').replace(/\D/g, '');
                            const intlPhone = cleanPhone.startsWith('0') ? '966' + cleanPhone.substring(1) : cleanPhone;
                            const staffPortalHeading = isScannerMode
                              ? '📷 *2. رابط بوابة ماسح الولاء للموظفين:*'
                              : '⚡ *2. رابط شاشة الكاشير السريعة (POS):*';
                            const plainText = `مرحباً بك ${s.name} ⚡\nروابط نظام الولاء والمكافآت (${getActiveTenantConfig().brandEnglishName || getActiveTenantConfig().brandName}) لمتجركم:\n\n💼 *1. رابط لوحة تحكم وإدارة المتجر (المدير):*\n${adminUrl}\n\n${staffPortalHeading}\n${cashierUrl}\n\n📱 *3. رابط بطاقة ومحفظة الزبائن:*\n${custUrl}`;
                            const encodedMsg = encodeURIComponent(plainText);
                            const waUrl = intlPhone ? `https://wa.me/${intlPhone}?text=${encodedMsg}` : `https://wa.me/?text=${encodedMsg}`;
                            window.open(waUrl, '_blank');
                          }}
                          className={`p-2.5 rounded-xl border transition text-xs font-bold ${
                            isDark
                              ? 'bg-emerald-600/20 hover:bg-emerald-600 text-emerald-400 hover:text-white border-emerald-500/30'
                              : 'bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white border-emerald-200'
                          }`}
                          title="إرسال روابط المتجر واللوحة عبر واتساب"
                        >
                          <Share2 className="w-4 h-4" />
                        </button>

                        {/* Active / Suspended Toggle */}
                        <button
                          onClick={() => handleToggleSubscription(s)}
                          className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center space-x-1.5 rtl:space-x-reverse border transition ${
                            s.subscription_active
                              ? isDark ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-red-500/10 hover:text-red-400' : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : isDark ? 'bg-red-500/10 text-red-400 border-red-500/30 hover:bg-emerald-500/10 hover:text-emerald-400' : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                          title={s.subscription_active ? 'اضغط لإيقاف المتجر' : 'اضغط لتفعيل المتجر'}
                        >
                          <Power className="w-3.5 h-3.5" />
                          <span>{s.subscription_active ? 'نشط 🟢' : 'موقوف 🔴'}</span>
                        </button>

                        {/* ⋯ Store Management Dropdown Menu */}
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => setActiveStoreMenuId(activeStoreMenuId === s.id ? null : s.id)}
                            className={`p-2 rounded-xl border transition flex items-center justify-center ${
                              isDark ? 'bg-slate-800/80 hover:bg-slate-700 text-slate-300 border-slate-700' : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
                            }`}
                            title="خيارات إضافية للمتجر"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>

                          {activeStoreMenuId === s.id && (
                            <div className={`absolute left-0 mt-2 w-48 rounded-2xl p-1.5 border shadow-2xl z-40 animate-fade-in ${
                              isDark ? 'bg-[#0E1622] border-white/15 text-slate-200' : 'bg-white border-slate-200 text-slate-800'
                            }`}>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveStoreMenuId(null);
                                  handleOpenEditStore(s);
                                }}
                                className={`w-full p-2 rounded-xl text-xs font-bold flex items-center gap-2 transition text-right ${
                                  isDark ? 'hover:bg-white/5 text-amber-300' : 'hover:bg-slate-100 text-amber-700'
                                }`}
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>تعديل الهوية والدومين</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setActiveStoreMenuId(null);
                                  handleOpenStoreNotification(s);
                                }}
                                className={`w-full p-2 rounded-xl text-xs font-bold flex items-center gap-2 transition text-right ${
                                  isDark ? 'hover:bg-white/5 text-blue-300' : 'hover:bg-slate-100 text-blue-700'
                                }`}
                              >
                                <Bell className="w-3.5 h-3.5" />
                                <span>إرسال إشعار فوري</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setActiveStoreMenuId(null);
                                  handleOpenOverrideModal(s);
                                }}
                                className={`w-full p-2 rounded-xl text-xs font-bold flex items-center gap-2 transition text-right ${
                                  isDark ? 'hover:bg-white/5 text-indigo-300' : 'hover:bg-slate-100 text-indigo-700'
                                }`}
                              >
                                <CalendarPlus className="w-3.5 h-3.5" />
                                <span>منح أيام وتمديد يدوي</span>
                              </button>

                              {isDemoStore(s) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveStoreMenuId(null);
                                    handleResetDemoStore();
                                  }}
                                  disabled={isResettingDemo}
                                  className={`w-full p-2 rounded-xl text-xs font-bold flex items-center gap-2 transition text-right ${
                                    isDark ? 'hover:bg-white/5 text-cyan-300' : 'hover:bg-slate-100 text-cyan-700'
                                  }`}
                                >
                                  <RefreshCw className={`w-3.5 h-3.5 ${isResettingDemo ? 'animate-spin' : ''}`} />
                                  <span>تصفير بيانات الديمو</span>
                                </button>
                              )}

                              {canPerform('can_delete_stores') && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveStoreMenuId(null);
                                    setStoreToDelete(s);
                                  }}
                                  className="w-full p-2 rounded-xl text-xs font-bold flex items-center gap-2 transition text-right text-rose-400 hover:bg-rose-500/10 mt-1"
                                >
                                  <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                                  <span>حذف المتجر نهائياً</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* 📊 4 Mini-KPI boxes (Image 1 features) */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 text-xs">
                      {/* 1. العملاء والزوار */}
                      <div className={`p-3.5 rounded-2xl border flex items-center justify-between ${
                        isDark ? 'bg-[#080C13] border-white/10' : 'bg-slate-50 border-slate-200'
                      }`}>
                        <div>
                          <span className={`text-[11px] block font-sans ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>العملاء والزوار</span>
                          <span className={`text-lg font-black font-mono ${isDark ? 'text-white' : 'text-slate-900'}`}>{stats.customerCount.toLocaleString()}</span>
                        </div>
                        <Users className="w-4 h-4 text-blue-500" />
                      </div>

                      {/* 2. إجمالي المبيعات */}
                      <div className={`p-3.5 rounded-2xl border flex items-center justify-between ${
                        isDark ? 'bg-[#080C13] border-white/10' : 'bg-slate-50 border-slate-200'
                      }`}>
                        <div>
                          <span className={`text-[11px] block font-sans ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>إجمالي المبيعات</span>
                          <span className={`text-lg font-black font-mono ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`}>
                            {stats.totalSales.toLocaleString()} <span className="text-[10px] font-normal">ر.س</span>
                          </span>
                        </div>
                        <DollarSign className="w-4 h-4 text-emerald-500" />
                      </div>

                      {/* 3. النقاط الممنوحة */}
                      <div className={`p-3.5 rounded-2xl border flex items-center justify-between ${
                        isDark ? 'bg-[#080C13] border-white/10' : 'bg-slate-50 border-slate-200'
                      }`}>
                        <div>
                          <span className={`text-[11px] block font-sans ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>النقاط الممنوحة للعملاء</span>
                          <span className={`text-lg font-black font-mono ${isDark ? 'text-amber-400' : 'text-amber-600'}`}>
                            +{stats.totalPoints.toLocaleString()} <span className="text-[10px] font-normal">XP</span>
                          </span>
                        </div>
                        <Coins className="w-4 h-4 text-amber-500" />
                      </div>

                      {/* 4. طاقم العمل */}
                      <div className={`p-3.5 rounded-2xl border flex items-center justify-between ${
                        isDark ? 'bg-[#080C13] border-white/10' : 'bg-slate-50 border-slate-200'
                      }`}>
                        <div>
                          <span className={`text-[11px] block font-sans ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>طاقم العمل</span>
                          <span className={`text-lg font-black font-mono ${isDark ? 'text-purple-400' : 'text-purple-600'}`}>{stats.staffCount.toLocaleString()}</span>
                        </div>
                        <Users className="w-4 h-4 text-purple-500" />
                      </div>
                    </div>

                    {/* 💳 Dedicated Financial Log Quick Summary & Action Bar */}
                    <div className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                      isDark ? 'bg-[#080C13] border-amber-500/20 text-white' : 'bg-amber-50/50 border-amber-200 text-slate-900'
                    }`}>
                      <div className="flex items-center space-x-3 rtl:space-x-reverse">
                        <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                          isDark ? 'bg-amber-500/10 border-amber-500/30 text-amber-400' : 'bg-amber-100 border-amber-300 text-amber-700'
                        }`}>
                          <Receipt className="w-4.5 h-4.5" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`text-xs font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>
                              {stageInfo.isPaidActive ? (s.subscription_plan || 'الباقة الأساسية') : 'فترة تجربة مجانية (14 يوم)'}
                            </span>
                            <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full font-bold ${
                              stageInfo.isPaidActive
                                ? isDark ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                : isDark ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30' : 'bg-teal-100 text-teal-800 border border-teal-200'
                            }`}>
                              {stageInfo.isPaidActive ? 'مدفوع ومثبت 👑' : 'فترة تجربة مجانية 🚀'}
                            </span>
                          </div>
                          <span className={`text-[11px] block font-mono mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            المحصل: <strong className={`font-bold ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`}>{totalPaid.toLocaleString()} ر.س</strong> ({storeInvs.length} فواتير مسجلة)
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStoreForManualSub(s);
                            setIsManualSubModalOpen(true);
                          }}
                          className={`px-3 py-2 rounded-xl border transition text-xs font-bold flex items-center justify-center space-x-1.5 rtl:space-x-reverse shadow-sm ${
                            isDark
                              ? 'bg-emerald-500/10 hover:bg-emerald-500 text-emerald-400 hover:text-slate-950 border-emerald-500/30'
                              : 'bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white border-emerald-200'
                          }`}
                          title="تفعيل أو تجديد الاشتراك كاش / تحويل"
                        >
                          <Banknote className="w-4 h-4" />
                          <span>تفعيل كاش 💵</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setSelectedStoreForFinancials(s)}
                          className={`px-3.5 py-2 rounded-xl border transition text-xs font-bold flex items-center justify-center space-x-1.5 rtl:space-x-reverse shadow-sm ${
                            isDark
                              ? 'bg-amber-500/10 hover:bg-amber-500 text-amber-400 hover:text-slate-950 border-amber-500/30'
                              : 'bg-amber-50 hover:bg-amber-500 text-amber-700 hover:text-white border-amber-200'
                          }`}
                        >
                          <CreditCard className="w-4 h-4" />
                          <span>كشف الحساب ({storeInvs.length})</span>
                        </button>
                      </div>
                    </div>

                    {/* Portal Quick Access Buttons */}
                    <div className={`pt-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs ${
                      isDark ? 'border-slate-800/80' : 'border-slate-200'
                    }`}>
                      <span className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>معاينة البوابات كـ:</span>

                      <div className="flex items-center flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setQrPosterStore(s)}
                          className={`px-3.5 py-2 rounded-xl font-semibold flex items-center space-x-1.5 rtl:space-x-reverse transition ${
                            isDark ? 'bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200'
                          }`}
                        >
                          <QrCode className="w-4 h-4 text-purple-400" />
                          <span>باركود المتجر</span>
                        </button>

                        <button
                          onClick={() => onSelectStore(s, 'customer')}
                          className={`px-3.5 py-2 rounded-xl font-semibold flex items-center space-x-1.5 rtl:space-x-reverse transition ${
                            isDark ? 'bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200'
                          }`}
                        >
                          <Smartphone className="w-4 h-4 text-amber-500" />
                          <span>بوابة الزبون (PWA)</span>
                        </button>

                        <button
                          onClick={() => onSelectStore(s, !getStoreActiveModules(s).pos ? 'scanner' : 'cashier')}
                          className={`px-3.5 py-2 rounded-xl font-semibold flex items-center space-x-1.5 rtl:space-x-reverse transition ${
                            isDark ? 'bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200'
                          }`}
                        >
                          <Globe className="w-4 h-4 text-blue-500" />
                          <span>{!getStoreActiveModules(s).pos ? 'بوابة ماسح الولاء 📷' : 'بوابة الكاشير (POS)'}</span>
                        </button>

                        <button
                          onClick={() => onSelectStore(s, 'admin')}
                          className={`px-3.5 py-2 rounded-xl font-semibold flex items-center space-x-1.5 rtl:space-x-reverse transition ${
                            isDark ? 'bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200'
                          }`}
                        >
                          <StoreIcon className="w-4 h-4 text-emerald-500" />
                          <span>لوحة التاجر</span>
                        </button>
                      </div>
                    </div>

                  </div>
                );
              })}

              {/* 2. Unconverted Leads Cards */}
              {filteredLeads.map((l) => {
                const stageInfo = resolveUnifiedStage(l);
                return (
                  <div
                    key={l.id}
                    className={`p-5 sm:p-6 rounded-3xl border border-dashed transition space-y-4 relative overflow-hidden shadow-lg ${
                      isDark
                        ? 'bg-[#0E1622]/60 border-slate-700 hover:border-amber-500/50 text-white'
                        : 'bg-white border-slate-300 hover:border-amber-500/50 text-slate-900 shadow-sm'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {l.business_type === 'PARTNER_APPLICANT' ? (
                            <span className="px-2.5 py-0.5 rounded-full border text-[10px] font-black bg-purple-500/20 text-purple-300 border-purple-500/40 flex items-center gap-1">
                              <span>👥</span>
                              <span>طلب انضمام شريك مسوق</span>
                            </span>
                          ) : (
                            <span className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold ${
                              isDark ? 'bg-blue-500/20 text-blue-300 border-blue-500/40' : 'bg-blue-50 text-blue-800 border-blue-200'
                            }`}>
                              طلب تاجر جديد 📥
                            </span>
                          )}
                          <h4 className={`font-bold text-base ${isDark ? 'text-white' : 'text-slate-900'}`}>{l.store_name}</h4>
                          {l.requested_mode === 'loyalty' && (
                            <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full border bg-amber-500/15 text-amber-300 border-amber-500/30">
                              🎁 طلب نظام الولاء فقط
                            </span>
                          )}
                          {l.requested_mode === 'pos' && (
                            <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full border bg-emerald-500/15 text-emerald-300 border-emerald-500/30">
                              🧾 طلب نظام الكاشير فقط
                            </span>
                          )}
                          <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border flex items-center gap-1 ${stageInfo.badgeClass}`}>
                            <span>{stageInfo.icon}</span>
                            <span>{stageInfo.label}</span>
                          </span>
                        </div>
                        <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs mt-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          <span>المسؤول: <strong className={isDark ? 'text-white' : 'text-slate-900'}>{l.manager_name}</strong></span>
                          <span>•</span>
                          <span className="font-mono text-amber-500 font-bold" dir="ltr">{l.phone}</span>
                          {l.city && <span>• المدينة: {l.city}</span>}
                          {l.business_type && <span>• النشاط: {l.business_type}</span>}
                          {l.referral_code && (
                            <span className={`font-mono font-bold px-2 py-0.5 rounded-md border ${
                              isDark ? 'bg-purple-500/10 text-purple-300 border-purple-500/20' : 'bg-purple-50 text-purple-800 border-purple-200'
                            }`}>
                              🤝 كود الشريك: {l.referral_code}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
                        {/* Quick Stage Switcher */}
                        <select
                          value={stageInfo.label}
                          onChange={(e) => handleUpdateLeadStage(l, e.target.value as UnifiedLifecycleStage)}
                          className={`text-xs font-bold rounded-xl px-3 py-2 outline-none cursor-pointer border ${
                            isDark
                              ? 'bg-[#080C13] border-slate-700 text-amber-300'
                              : 'bg-slate-50 border-slate-300 text-slate-800'
                          }`}
                        >
                          <option value="طلب جديد">طلب جديد 🆕</option>
                          <option value="جاري التأسيس">جاري التأسيس ⚙️</option>
                          <option value="تم التأسيس">تم التأسيس 🚀</option>
                          <option value="تحت المراجعة">تحت المراجعة ⏳</option>
                          <option value="مشترك مدفوع">مشترك مدفوع 👑</option>
                        </select>

                        {/* Founding Button / Partner Activation */}
                        {l.business_type === 'PARTNER_APPLICANT' ? (
                          <button
                            type="button"
                            onClick={() => handleSubTabChange('partners')}
                            className="px-4 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-amber-500 hover:from-purple-500 hover:to-amber-400 text-white font-black text-xs transition flex items-center gap-1.5 shadow-md shadow-purple-500/20"
                          >
                            <span>👥 اعتماد وتفعيل كشريك الآن</span>
                          </button>
                        ) : (
                          <button
                            onClick={() => handleFoundStoreFromLead(l)}
                            className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs transition flex items-center gap-1.5 shadow-md shadow-emerald-500/20"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>تأسيس المتجر الآن 🚀</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>
      </div>

      {/* 🚀 Modal: Concierge Store Onboarding Form */}
      {isOnboardingModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in overflow-y-auto">
          <div className="glass-card max-w-2xl w-full rounded-3xl p-6 sm:p-8 border-2 border-amber-500/50 shadow-2xl relative space-y-6 my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div className="flex items-center space-x-2.5 rtl:space-x-reverse">
                <Sparkles className="w-6 h-6 text-amber-400" />
                <div>
                  <h3 className="text-lg font-bold text-white">تأسيس متجر جديد (Concierge Onboarding)</h3>
                  <p className="text-xs text-slate-400">إعداد هوية المتجر وحساب المدير العام والروابط المخصصة</p>
                </div>
              </div>
              <button
                onClick={() => setIsOnboardingModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 🎯 Linked Lead Notification Banner */}
            {activeFoundingLead && (
              <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-500/20 via-amber-500/10 to-transparent border border-amber-500/40 flex items-center justify-between gap-3 animate-fadeIn">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-amber-500 text-black text-[10px] font-black">
                      ربط بطلب عميل محتمل 🎯
                    </span>
                    <h4 className="text-xs font-bold text-white">{activeFoundingLead.store_name}</h4>
                  </div>
                  <p className="text-[11px] text-slate-300">
                    المسؤول: <strong>{activeFoundingLead.manager_name}</strong> ({activeFoundingLead.phone})
                    {activeFoundingLead.referral_code && (
                      <span className="mr-2 rtl:ml-2 text-amber-400 font-mono">
                        • كود الشريك: {activeFoundingLead.referral_code}
                      </span>
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveFoundingLead(null);
                    setName('');
                    setSlug('');
                    setManagerName('');
                    setManagerContact('');
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-medium transition shrink-0"
                  title="إلغاء ربط الطلب وتأسيس متجر عام"
                >
                  إلغاء الربط ✕
                </button>
              </div>
            )}

            <form onSubmit={handleCreateStoreSubmit} className="space-y-4">
              {/* Store Name & Slug Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300 block">
                    اسم المتجر / العلامة التجارية
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => handleNameChange(e.target.value)}
                    placeholder="مثال: نون أو دكتور بطاطس 🍟"
                    className="w-full bg-slate-900 border border-slate-700 focus:border-amber-500 rounded-2xl px-4 py-3 text-sm text-white placeholder-slate-600 outline-none transition"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300 block">
                    الرابط المخصص الفريد (Store Slug)
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={slug}
                      onChange={(e) => {
                        setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-'));
                        setIsSlugManuallyEdited(true);
                      }}
                      placeholder="noon"
                      className="w-full bg-slate-900 border border-slate-700 focus:border-amber-500 rounded-2xl px-4 py-3 text-sm font-mono text-amber-400 placeholder-slate-600 outline-none transition"
                      required
                    />
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-500 pointer-events-none">
                      /app/{slug || 'slug'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Custom Domain */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-300 block">
                    🌐 الدومين المخصص (Custom Domain - اختياري)
                  </label>
                  <span className="text-[10px] text-slate-500">مثل: vip.noon.com</span>
                </div>
                <input
                  type="text"
                  value={customDomain}
                  onChange={(e) => setCustomDomain(e.target.value.toLowerCase().trim())}
                  placeholder="loyalty.brand.com"
                  className="w-full bg-slate-900 border border-slate-700 focus:border-amber-500 rounded-2xl px-4 py-3 text-sm font-mono text-blue-400 placeholder-slate-600 outline-none transition"
                />
              </div>

              {/* Logo Upload */}
              <div className="space-y-2 p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-amber-400 flex items-center space-x-1.5 rtl:space-x-reverse">
                    <ImageIcon className="w-4 h-4 text-amber-400" />
                    <span>شعار المتجر (رفع من جهازك/جوالك):</span>
                  </label>
                  {isCompressing && (
                    <span className="text-[10px] text-amber-300 animate-pulse font-bold">
                      جاري الضغط الفوري... ⚡
                    </span>
                  )}
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleLogoFileChange}
                  className="hidden"
                />

                <div className="flex items-center space-x-3 rtl:space-x-reverse">
                  {logoUrl ? (
                    <div className="relative w-16 h-16 rounded-2xl border border-amber-500/50 p-1 bg-slate-950 flex-shrink-0 group">
                      <img
                        src={logoUrl}
                        alt="Logo Preview"
                        className="w-full h-full object-cover rounded-xl"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setLogoUrl('');
                          setLogoStats(null);
                        }}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center text-xs shadow-md"
                        title="حذف الشعار"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <div className="w-16 h-16 rounded-2xl border-2 border-dashed border-slate-700 flex items-center justify-center text-slate-500 flex-shrink-0">
                      <ImageIcon className="w-6 h-6" />
                    </div>
                  )}

                  <div className="flex-1">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center justify-center space-x-1.5 rtl:space-x-reverse transition border border-slate-700"
                    >
                      <Upload className="w-3.5 h-3.5 text-amber-400" />
                      <span>{logoUrl ? 'تغيير الصورة' : 'اختر صورة من الجوال أو الكمبيوتر'}</span>
                    </button>

                    {logoStats && (
                      <p className="text-[10px] text-emerald-400 mt-1.5 flex items-center space-x-1 rtl:space-x-reverse">
                        <Check className="w-3 h-3" />
                        <span>
                          تم الضغط بنجاح: من <strong>{logoStats.originalSizeKB} KB</strong> إلى{' '}
                          <strong>{logoStats.compressedSizeKB} KB</strong> (وفّرنا{' '}
                          {logoStats.reductionPercentage}%)
                        </span>
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Manager Details */}
              <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-3">
                <p className="text-xs font-bold text-amber-400 flex items-center space-x-1 rtl:space-x-reverse">
                  <span>👤 بيانات مدير المتجر الأول (Admin Account):</span>
                </p>

                <div className="space-y-1.5">
                  <label className="text-[11px] text-slate-300 block">اسم المدير العام</label>
                  <input
                    type="text"
                    value={managerName}
                    onChange={(e) => setManagerName(e.target.value)}
                    placeholder="مثال: خالد السالم"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-xl px-3 py-2 text-xs text-white outline-none"
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-300 block">رقم الجوال (إلزامي وفريد داخل الوكالة)</label>
                    <input
                      type="text"
                      value={managerContact}
                      onChange={(e) => setManagerContact(e.target.value)}
                      placeholder="0555XXXXXX"
                      className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-xl px-3 py-2 text-xs text-white outline-none font-mono"
                      dir="ltr"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-300 block">رمز الدخول (PIN)</label>
                    <input
                      type="text"
                      maxLength={6}
                      value={managerPin}
                      onChange={(e) => setManagerPin(e.target.value)}
                      placeholder="9999"
                      className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-xl px-3 py-2 text-xs text-amber-400 font-mono font-bold tracking-widest text-center outline-none"
                      required
                    />
                  </div>
                </div>
              </div>

              {/* 🎛️ تحديد موديل تشغيل المتجر من البداية (حسب رخصة الوكيل من منصة الأثر) */}
              {(() => {
                const tCfg = getActiveTenantConfig();
                const tMode = tCfg.operatingMode || 'full';
                const tAllowed = tCfg.allowedModules;
                const canLoyalty = Boolean(tAllowed.loyalty);
                const canPos = Boolean(tAllowed.pos || tAllowed.orders || tAllowed.bookings);

                return (
                  <div className="p-4 rounded-2xl bg-slate-900/90 border border-emerald-500/30 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                        <Crown className="w-4 h-4" />
                        <span>موديل تشغيل المتجر (Store Operating Model):</span>
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 font-bold">
                        {tMode === 'loyalty_only'
                          ? 'رخصة الوكالة: ولاء فقط'
                          : tMode === 'pos_only'
                          ? 'رخصة الوكالة: مبيعات وكاشير فقط'
                          : 'رخصة الوكالة: شاملة'}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        disabled={!canLoyalty}
                        onClick={() => setCreateStoreMode('loyalty_only')}
                        className={`p-2.5 rounded-xl border text-right transition ${
                          (tMode === 'loyalty_only' || createStoreMode === 'loyalty_only') && canLoyalty
                            ? 'bg-emerald-500/20 border-emerald-400 text-white font-black'
                            : !canLoyalty
                            ? 'bg-slate-950/40 border-slate-800 text-slate-600 cursor-not-allowed'
                            : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <span className="text-xs block">🎁 ولاء فقط</span>
                        <span className="text-[10px] text-slate-400 block mt-0.5">بطاقات أختام أو نقاط ومكافآت</span>
                      </button>

                      <button
                        type="button"
                        disabled={!canPos}
                        onClick={() => setCreateStoreMode('pos_only')}
                        className={`p-2.5 rounded-xl border text-right transition ${
                          (tMode === 'pos_only' || createStoreMode === 'pos_only') && canPos && tMode !== 'loyalty_only'
                            ? 'bg-sky-500/20 border-sky-400 text-white font-black'
                            : !canPos
                            ? 'bg-slate-950/40 border-slate-800 text-slate-600 cursor-not-allowed'
                            : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <span className="text-xs block">🧾 مبيعات وكاشير</span>
                        <span className="text-[10px] text-slate-400 block mt-0.5">كاشير وطلبات ومطبخ</span>
                      </button>

                      <button
                        type="button"
                        disabled={!canLoyalty || !canPos}
                        onClick={() => setCreateStoreMode('full')}
                        className={`p-2.5 rounded-xl border text-right transition ${
                          createStoreMode === 'full' && canLoyalty && canPos && tMode !== 'loyalty_only' && tMode !== 'pos_only'
                            ? 'bg-amber-500/20 border-amber-400 text-white font-black'
                            : !canLoyalty || !canPos
                            ? 'bg-slate-950/40 border-slate-800 text-slate-600 cursor-not-allowed'
                            : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <span className="text-xs block">👑 شامل الكل</span>
                        <span className="text-[10px] text-slate-400 block mt-0.5">ولاء + مبيعات وكاشير</span>
                      </button>
                    </div>

                    {tMode !== 'loyalty_only' && createStoreMode !== 'loyalty_only' && (
                      <div className="pt-2 border-t border-slate-800/80 space-y-2">
                        <span className="text-[11px] font-bold text-slate-300 block">
                          🎯 نموذج التخصص الجاهز (لتخصيص الشاشات والموديولات تلقائياً):
                        </span>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                          {BUSINESS_TEMPLATE_LIST.map((tpl) => {
                            const isSelected = createBusinessType === tpl.id;
                            return (
                              <button
                                key={tpl.id}
                                type="button"
                                onClick={() => setCreateBusinessType(tpl.id)}
                                className={`p-2 rounded-xl border text-right transition ${
                                  isSelected
                                    ? 'bg-amber-500/20 border-amber-400 text-white font-bold'
                                    : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                                }`}
                              >
                                <span className="text-[11px] block">
                                  {tpl.icon} {tpl.label}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Brand Customization Colors */}
              <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-3">
                <p className="text-xs font-bold text-amber-400 flex items-center space-x-1 rtl:space-x-reverse">
                  <Palette className="w-4 h-4 text-amber-400" />
                  <span>تخصيص هوية وألوان المتجر (White-Label Theme):</span>
                </p>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">اللون الأساسي (Primary)</label>
                    <div className="flex items-center space-x-2 rtl:space-x-reverse">
                      <input
                        type="color"
                        value={primaryColor}
                        onChange={(e) => setPrimaryColor(e.target.value)}
                        className="w-9 h-9 rounded-xl cursor-pointer bg-transparent border-0"
                      />
                      <span className="text-xs font-mono text-slate-300">{primaryColor}</span>
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">اللون الثانوي (Secondary)</label>
                    <div className="flex items-center space-x-2 rtl:space-x-reverse">
                      <input
                        type="color"
                        value={secondaryColor}
                        onChange={(e) => setSecondaryColor(e.target.value)}
                        className="w-9 h-9 rounded-xl cursor-pointer bg-transparent border-0"
                      />
                      <span className="text-xs font-mono text-slate-300">{secondaryColor}</span>
                    </div>
                  </div>
                </div>

                {/* Preset Themes */}
                <div className="pt-2 flex flex-wrap gap-1.5">
                  {[
                    { name: 'بطاطس برتقالي', p: '#7C2D12', s: '#F97316' },
                    { name: 'كافيه ذهبي', p: '#0F172A', s: '#F59E0B' },
                    { name: 'لاونج زمردي', p: '#064E3B', s: '#10B981' },
                    { name: 'فاخر بنفسجي', p: '#2E1065', s: '#A855F7' },
                  ].map((preset, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setPrimaryColor(preset.p);
                        setSecondaryColor(preset.s);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 border border-slate-700 transition"
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* ⏱️ Manual Trial Period (0 to 30 days) & Partner/Marketer Attribution */}
              <div className="p-4 rounded-2xl bg-slate-900/90 border border-amber-500/30 space-y-4">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <label className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                      <Clock className="w-4 h-4" />
                      <span>مدة الاشتراك المجاني الافتتاحية (0 إلى 30 يوماً):</span>
                    </label>
                    <span className="text-xs font-mono font-black px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      {createStoreTrialDays === 0 ? 'بدون مجاني (0 يوم)' : `${createStoreTrialDays} يوم مجاني`}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {[
                      { days: 0, label: 'بدون (0 يوم)' },
                      { days: 7, label: '7 أيام (افتراضي)' },
                      { days: 14, label: '14 يوماً' },
                      { days: 30, label: '30 يوماً' },
                    ].map((preset) => (
                      <button
                        key={preset.days}
                        type="button"
                        onClick={() => setCreateStoreTrialDays(preset.days)}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                          createStoreTrialDays === preset.days
                            ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-sm'
                            : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                    <div className="flex items-center gap-1.5 mr-auto">
                      <span className="text-[11px] text-slate-400">تخصيص:</span>
                      <input
                        type="number"
                        min={0}
                        max={30}
                        value={createStoreTrialDays}
                        onChange={(e) => {
                          const raw = e.target.value === '' ? 0 : Number(e.target.value);
                          setCreateStoreTrialDays(Math.min(30, Math.max(0, Math.round(raw))));
                        }}
                        className="w-16 bg-slate-950 border border-slate-700 focus:border-amber-500 rounded-xl px-2 py-1 text-xs font-mono font-bold text-amber-400 text-center outline-none"
                      />
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-400">
                    {createStoreTrialDays === 0
                      ? '⚠️ سيتم إنشاء المتجر بدون مدة مجانية وبحالة "بانتظار التفعيل" حتى يتم السداد أو التفعيل اليدوي.'
                      : `📅 تنتهي الفترة المجانية في: ${new Date(Date.now() + createStoreTrialDays * 86400000).toLocaleDateString('ar-SA', { year: 'numeric', month: 'long', day: 'numeric' })}`}
                  </p>
                </div>

                {/* Partner / Marketer Attribution */}
                <div className="pt-3 border-t border-slate-800 space-y-1.5">
                  <label className="text-xs font-bold text-purple-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                    <span>الشريك / المسوق المُحيل (اختياري — لحفظ العمولة):</span>
                  </label>
                  <select
                    value={createStorePartnerId}
                    onChange={(e) => setCreateStorePartnerId(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-purple-500 rounded-xl px-3 py-2.5 text-xs text-white outline-none"
                  >
                    <option value="">-- بدون شريك (تسجيل مباشر للمنصة) --</option>
                    {availablePartners
                      .filter((p) => p.active !== false)
                      .map((p) => {
                        const code = p.affiliates?.referral_code || p.referral_code || p.slug;
                        return (
                          <option key={p.id} value={p.id}>
                            {p.display_name} {code ? `(${code})` : ''}
                          </option>
                        );
                      })}
                  </select>
                </div>
              </div>

              {errorMessage && (
                <div className="p-3.5 rounded-2xl bg-red-950/60 border border-red-500/40 text-red-300 text-xs">
                  ⚠️ {errorMessage}
                </div>
              )}

              {/* Submit Button */}
              <div className="flex items-center gap-3 pt-2">
                <button
                  type="submit"
                  disabled={isCreating}
                  className="flex-1 py-4 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-extrabold text-sm sm:text-base shadow-xl shadow-amber-500/25 flex items-center justify-center space-x-2 rtl:space-x-reverse transition disabled:opacity-50"
                >
                  {isCreating ? (
                    <span className="inline-block animate-spin">⚡</span>
                  ) : (
                    <>
                      <PlusCircle className="w-5 h-5" />
                      <span>تأسيس المتجر وتوليد المفاتيح 🚀</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setIsOnboardingModalOpen(false)}
                  className="px-5 py-4 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-sm transition"
                >
                  إلغاء
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* ✏️ Modal: Edit Store Details & Branding */}
      {isEditModalOpen && editingStore && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in overflow-y-auto">
          <div className="glass-card max-w-2xl w-full rounded-3xl p-6 sm:p-8 border-2 border-amber-500/50 shadow-2xl relative space-y-6 my-8">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div className="flex items-center space-x-2.5 rtl:space-x-reverse">
                <Edit3 className="w-6 h-6 text-amber-400" />
                <div>
                  <h3 className="text-lg font-bold text-white">تعديل بيانات وهوية المتجر والدومين</h3>
                  <p className="text-xs text-slate-400">تحديث فوري ينعكس على بوابات الزبائن والكاشير ولوحة التاجر</p>
                </div>
              </div>
              <button
                onClick={() => setIsEditModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditStore} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Store Name */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300 block">اسم المتجر</label>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 focus:border-amber-500 rounded-2xl px-4 py-2.5 text-sm text-white outline-none"
                    required
                  />
                </div>

                {/* Slug */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300 block">الرابط الفريد (Slug)</label>
                  <input
                    type="text"
                    value={editSlug}
                    onChange={(e) => setEditSlug(e.target.value.toLowerCase().trim())}
                    className="w-full bg-slate-900 border border-slate-700 focus:border-amber-500 rounded-2xl px-4 py-2.5 text-sm font-mono text-amber-400 outline-none"
                    required
                  />
                </div>
              </div>

              {/* Custom Domain */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-300 block">
                    🌐 الدومين المخصص (Custom Domain)
                  </label>
                  <span className="text-[10px] text-slate-500">مثال: vip.batates.com أو loyalty.brand.sa</span>
                </div>
                <input
                  type="text"
                  value={editCustomDomain}
                  onChange={(e) => setEditCustomDomain(e.target.value.toLowerCase().trim())}
                  placeholder="vip.yourdomain.com"
                  className="w-full bg-slate-900 border border-slate-700 focus:border-amber-500 rounded-2xl px-4 py-2.5 text-sm font-mono text-blue-400 outline-none"
                />
              </div>

              {/* Logo Upload */}
              <div className="space-y-2 p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-amber-400 flex items-center space-x-1.5 rtl:space-x-reverse">
                    <ImageIcon className="w-4 h-4 text-amber-400" />
                    <span>تغيير الشعار (رفع مضغوط WebP تلقائياً):</span>
                  </label>
                  {editIsCompressing && (
                    <span className="text-[10px] text-amber-300 animate-pulse font-bold">
                      جاري الضغط الفوري... ⚡
                    </span>
                  )}
                </div>

                <input
                  ref={editFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleEditLogoFileChange}
                  className="hidden"
                />

                <div className="flex items-center space-x-3 rtl:space-x-reverse">
                  {editLogoUrl ? (
                    <div className="relative w-16 h-16 rounded-2xl border border-amber-500/50 p-1 bg-slate-950 flex-shrink-0 group">
                      <img
                        src={editLogoUrl}
                        alt="Logo Preview"
                        className="w-full h-full object-cover rounded-xl"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setEditLogoUrl('');
                          setEditLogoStats(null);
                        }}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center text-xs shadow-md"
                        title="حذف الشعار"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <div className="w-16 h-16 rounded-2xl border-2 border-dashed border-slate-700 flex items-center justify-center text-slate-500 flex-shrink-0">
                      <ImageIcon className="w-6 h-6" />
                    </div>
                  )}

                  <div className="flex-1">
                    <button
                      type="button"
                      onClick={() => editFileInputRef.current?.click()}
                      className="w-full py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center justify-center space-x-1.5 rtl:space-x-reverse transition border border-slate-700"
                    >
                      <Upload className="w-3.5 h-3.5 text-amber-400" />
                      <span>{editLogoUrl ? 'تغيير الصورة' : 'اختر صورة من الجوال أو الكمبيوتر'}</span>
                    </button>

                    {editLogoStats && (
                      <p className="text-[10px] text-emerald-400 mt-1.5 flex items-center space-x-1 rtl:space-x-reverse">
                        <Check className="w-3 h-3" />
                        <span>
                          تم الضغط: من <strong>{editLogoStats.originalSizeKB} KB</strong> إلى{' '}
                          <strong>{editLogoStats.compressedSizeKB} KB</strong> (وفّرنا{' '}
                          {editLogoStats.reductionPercentage}%)
                        </span>
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Manager Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300 block">اسم المدير العام</label>
                  <input
                    type="text"
                    value={editManagerName}
                    onChange={(e) => setEditManagerName(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 focus:border-amber-500 rounded-2xl px-4 py-2.5 text-sm text-white outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300 block">رقم جوال المدير (تسجيل الدخول والتواصل)</label>
                  <input
                    type="text"
                    value={editManagerContact}
                    onChange={(e) => setEditManagerContact(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 focus:border-amber-500 rounded-2xl px-4 py-2.5 text-sm font-mono text-amber-400 outline-none"
                    dir="ltr"
                    required
                  />
                </div>
              </div>

              {/* Colors & Points */}
              <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-3">
                <p className="text-xs font-bold text-amber-400 flex items-center space-x-1 rtl:space-x-reverse">
                  <Palette className="w-4 h-4 text-amber-400" />
                  <span>تخصيص هوية وألوان المتجر (White-Label):</span>
                </p>

                {(() => {
                  const showEditPointsPerRiyal = (() => {
                    if (!editingStore || !editOwnerEnableLoyalty || !editEnableLoyalty) return false;
                    const mode = WalletPassService.getWalletConfig(editingStore).loyalty_mode;
                    return mode !== 'stamps' && mode !== 'cashback';
                  })();

                  return (
                    <div className={`grid ${showEditPointsPerRiyal ? 'grid-cols-3' : 'grid-cols-2'} gap-3`}>
                      <div>
                        <label className="text-[11px] text-slate-400 block mb-1">اللون الأساسي</label>
                        <div className="flex items-center space-x-2 rtl:space-x-reverse">
                          <input
                            type="color"
                            value={editPrimaryColor}
                            onChange={(e) => setEditPrimaryColor(e.target.value)}
                            className="w-8 h-8 rounded-xl cursor-pointer bg-transparent border-0"
                          />
                          <span className="text-xs font-mono text-slate-300">{editPrimaryColor}</span>
                        </div>
                      </div>

                      <div>
                        <label className="text-[11px] text-slate-400 block mb-1">اللون الثانوي</label>
                        <div className="flex items-center space-x-2 rtl:space-x-reverse">
                          <input
                            type="color"
                            value={editSecondaryColor}
                            onChange={(e) => setEditSecondaryColor(e.target.value)}
                            className="w-8 h-8 rounded-xl cursor-pointer bg-transparent border-0"
                          />
                          <span className="text-xs font-mono text-slate-300">{editSecondaryColor}</span>
                        </div>
                      </div>

                      {showEditPointsPerRiyal && (
                        <div>
                          <label className="text-[11px] text-slate-400 block mb-1">النقاط لكل ريال</label>
                          <input
                            type="number"
                            step="1"
                            min="1"
                            value={editPointsPerRiyal}
                            onChange={(e) => setEditPointsPerRiyal(Math.max(1, Number(e.target.value)))}
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs font-mono text-emerald-400 font-bold text-center outline-none"
                          />
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Preset Themes */}
                <div className="pt-2 flex flex-wrap gap-1.5">
                  {[
                    { name: 'بطاطس برتقالي', p: '#7C2D12', s: '#F97316' },
                    { name: 'كافيه ذهبي', p: '#0F172A', s: '#F59E0B' },
                    { name: 'لاونج زمردي', p: '#064E3B', s: '#10B981' },
                    { name: 'فاخر بنفسجي', p: '#2E1065', s: '#A855F7' },
                  ].map((preset, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setEditPrimaryColor(preset.p);
                        setEditSecondaryColor(preset.s);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 border border-slate-700 transition"
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* 🔒 Smart Loyalty Lock & Agency Override */}
              {editingStore && editOwnerEnableLoyalty && editEnableLoyalty && (() => {
                const currentMode = WalletPassService.getWalletConfig(editingStore).loyalty_mode === 'stamps' ? 'stamps' : 'points';
                const targetMode = currentMode === 'stamps' ? 'points' : 'stamps';
                const isLocked = editLoyaltyLockStatus.is_locked;

                return (
                  <div className="p-4 rounded-2xl bg-slate-900/90 border border-amber-500/30 space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <Lock className="w-4 h-4 text-amber-400" />
                        <span className="text-xs font-black text-white">نمط الولاء وقفل الحماية (Smart Loyalty Lock)</span>
                      </div>
                      <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                        isLocked
                          ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                          : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                      }`}>
                        {isLocked
                          ? `🔒 مقفل للتاجر (${editLoyaltyLockStatus.active_balance_customers} عميل برصيد)`
                          : '🔓 مفتوح للتاجر (بدون أرصدة)'}
                      </span>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-950/70 p-3 rounded-xl border border-slate-800">
                      <div className="text-xs text-slate-300">
                        النمط النشط حالياً:{' '}
                        <strong className={currentMode === 'stamps' ? 'text-amber-400' : 'text-purple-400'}>
                          {currentMode === 'stamps' ? '☕ بطاقة الأختام التراكمية' : '⭐ نظام النقاط ومستويات VIP'}
                        </strong>
                      </div>
                      <button
                        type="button"
                        disabled={isSwitchingLoyaltyMode}
                        onClick={async () => {
                          const targetLabel = targetMode === 'stamps' ? 'بطاقة الأختام' : 'نظام النقاط';
                          const confirmText = isLocked && resetBalancesOnSwitch
                            ? `هل أنت متأكد من تحويل متجر «${editingStore.name}» إلى (${targetLabel}) مع تصفير أرصدة العملاء الحالية لمنع التداخل؟`
                            : `هل أنت متأكد من تحويل متجر «${editingStore.name}» إلى (${targetLabel})؟`;
                          if (!window.confirm(confirmText)) return;

                          setIsSwitchingLoyaltyMode(true);
                          setEditErrorMessage(null);
                          setEditSuccessMessage(null);
                          try {
                            const res = await LoyaltyService.adminSwitchStoreLoyaltyModeSecure(
                              editingStore.id,
                              targetMode,
                              isLocked ? resetBalancesOnSwitch : false
                            );
                            setEditingStore(res.store);
                            setStores((prev) => prev.map((s) => (s.id === res.store.id ? res.store : s)));
                            const nextLock = await LoyaltyService.getStoreLoyaltyLockStatus(res.store.id);
                            setEditLoyaltyLockStatus({
                              is_locked: nextLock.is_locked,
                              active_balance_customers: nextLock.active_balance_customers,
                              has_loyalty_events: nextLock.has_loyalty_events,
                            });
                            setEditSuccessMessage(
                              `تم تحويل نمط الولاء إلى (${targetLabel}) بنجاح!${
                                res.reset_customers_count > 0
                                  ? ` (تم تصفير أرصدة ${res.reset_customers_count} عميل)`
                                  : ''
                              }`
                            );
                          } catch (err: any) {
                            setEditErrorMessage(err?.message || 'تعذر تحويل نمط الولاء');
                          } finally {
                            setIsSwitchingLoyaltyMode(false);
                          }
                        }}
                        className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 text-xs font-bold transition disabled:opacity-50"
                      >
                        {isSwitchingLoyaltyMode
                          ? 'جاري التحويل...'
                          : targetMode === 'points'
                          ? '🔄 التحويل إلى نظام النقاط'
                          : '🔄 التحويل إلى بطاقة الأختام'}
                      </button>
                    </div>

                    {isLocked && (
                      <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={resetBalancesOnSwitch}
                          onChange={(e) => setResetBalancesOnSwitch(e.target.checked)}
                          className="rounded border-slate-700 bg-slate-950 text-amber-500 focus:ring-amber-500"
                        />
                        <span>تصفير أرصدة العملاء الحالية قبل التحويل (موصى به لمنع تحوّل النقاط إلى أختام أو العكس)</span>
                      </label>
                    )}
                  </div>
                );
              })()}

              {/* 🎛️ تحكم باقة وموديولات المتجر (مقيد بسقف رخصة الوكالة من منصة الأثر) */}
              {(() => {
                const tCfg = getActiveTenantConfig();
                const tAllowed = tCfg.allowedModules;
                const tMode = tCfg.operatingMode || 'full';

                return (
                  <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-4">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-800/80 flex-wrap gap-2">
                      <div className="flex items-center space-x-2 rtl:space-x-reverse">
                        <Crown className="w-4 h-4 text-amber-400" />
                        <span className="text-xs font-black text-white">صلاحيات باقة المتجر والموديولات (SaaS Module Control)</span>
                      </div>
                      <span className="text-[10px] text-amber-300 font-mono bg-amber-500/10 px-2.5 py-0.5 rounded-full border border-amber-500/30 font-bold">
                        {tMode === 'loyalty_only'
                          ? 'رخصة الوكالة: ولاء فقط 🎁'
                          : tMode === 'pos_only'
                          ? 'رخصة الوكالة: مبيعات وكاشير فقط 🧾'
                          : 'تحكم باقة المتجر 👑'}
                      </span>
                    </div>

                    {/* 🎯 One-Click Industry Presets (تحديد باقة النشاط بنقرة واحدة) */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-slate-300">⚡ تعيين باقة النشاط بنقرة واحدة (Industry Presets):</span>
                        <span className="text-[10px] text-slate-500 font-mono">يحدد الموديولات آلياً حسب رخصة الوكالة</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                        <button
                          type="button"
                          disabled={!tAllowed.orders && !tAllowed.pos}
                          onClick={() => applyIndustryPreset('restaurant_cafe')}
                          className={`p-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 transition ${
                            !tAllowed.orders && !tAllowed.pos
                              ? 'bg-slate-950/30 border-slate-800 text-slate-600 cursor-not-allowed'
                              : editOwnerEnableOrders && !editOwnerEnableBookings && editOwnerEnableKds
                              ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-md font-black'
                              : 'bg-slate-950/80 border-slate-800 text-slate-300 hover:border-amber-500/40'
                          }`}
                        >
                          <Coffee className="w-3.5 h-3.5 text-amber-400" />
                          <span>مطعم / كافيه</span>
                        </button>

                        <button
                          type="button"
                          disabled={!tAllowed.bookings && !tAllowed.pos}
                          onClick={() => applyIndustryPreset('salon_spa')}
                          className={`p-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 transition ${
                            !tAllowed.bookings && !tAllowed.pos
                              ? 'bg-slate-950/30 border-slate-800 text-slate-600 cursor-not-allowed'
                              : !editOwnerEnableOrders && editOwnerEnableBookings && !editOwnerEnableKds && !editOwnerEnableDrivers
                              ? 'bg-purple-500 text-white border-purple-400 shadow-md font-black'
                              : 'bg-slate-950/80 border-slate-800 text-slate-300 hover:border-purple-500/40'
                          }`}
                        >
                          <Scissors className="w-3.5 h-3.5 text-purple-400" />
                          <span>صالون وعيادة</span>
                        </button>

                        <button
                          type="button"
                          disabled={!tAllowed.bookings && !tAllowed.drivers}
                          onClick={() => applyIndustryPreset('car_wash')}
                          className={`p-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 transition ${
                            !tAllowed.bookings && !tAllowed.drivers
                              ? 'bg-slate-950/30 border-slate-800 text-slate-600 cursor-not-allowed'
                              : !editOwnerEnableOrders && editOwnerEnableBookings && editOwnerEnableDrivers
                              ? 'bg-cyan-500 text-slate-950 border-cyan-400 shadow-md font-black'
                              : 'bg-slate-950/80 border-slate-800 text-slate-300 hover:border-cyan-500/40'
                          }`}
                        >
                          <Car className="w-3.5 h-3.5 text-cyan-400" />
                          <span>مغسلة وميداني</span>
                        </button>

                        <button
                          type="button"
                          disabled={!tAllowed.loyalty}
                          onClick={() => applyIndustryPreset('retail_loyalty')}
                          className={`p-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 transition ${
                            !tAllowed.loyalty
                              ? 'bg-slate-950/30 border-slate-800 text-slate-600 cursor-not-allowed'
                              : !editOwnerEnableOrders &&
                                !editOwnerEnableBookings &&
                                !editOwnerEnablePos &&
                                !editOwnerEnableKds &&
                                !editOwnerEnableDrivers &&
                                !editOwnerEnableInventory &&
                                editOwnerEnableLoyalty
                              ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-md font-black'
                              : 'bg-slate-950/80 border-slate-800 text-slate-300 hover:border-emerald-500/40'
                          }`}
                        >
                          <Gift className="w-3.5 h-3.5 text-emerald-400" />
                          <span>ولاء فقط</span>
                        </button>

                        <button
                          type="button"
                          disabled={!tAllowed.pos && !tAllowed.orders}
                          onClick={() => applyIndustryPreset('pos_only')}
                          className={`p-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 transition ${
                            !tAllowed.pos && !tAllowed.orders
                              ? 'bg-slate-950/30 border-slate-800 text-slate-600 cursor-not-allowed'
                              : !editOwnerEnableLoyalty && editOwnerEnablePos
                              ? 'bg-sky-500 text-slate-950 border-sky-400 shadow-md font-black'
                              : 'bg-slate-950/80 border-slate-800 text-slate-300 hover:border-sky-500/40'
                          }`}
                        >
                          <Receipt className="w-3.5 h-3.5 text-sky-400" />
                          <span>مبيعات فقط</span>
                        </button>

                        <button
                          type="button"
                          disabled={!tAllowed.loyalty || !tAllowed.pos}
                          onClick={() => applyIndustryPreset('enterprise')}
                          className={`p-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 transition ${
                            !tAllowed.loyalty || !tAllowed.pos
                              ? 'bg-slate-950/30 border-slate-800 text-slate-600 cursor-not-allowed'
                              : editOwnerEnableOrders && editOwnerEnableBookings && editOwnerEnableKds && editOwnerEnableDrivers && editOwnerEnableLoyalty
                              ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 border-amber-300 shadow-md font-black'
                              : 'bg-slate-950/80 border-slate-800 text-slate-300 hover:border-amber-400'
                          }`}
                        >
                          <Crown className="w-3.5 h-3.5 text-amber-300" />
                          <span>باقة شاملة 👑</span>
                        </button>
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      التحكم الدقيق في ميزات باقة المتجر. الأنظمة غير المشمولة في رخصة الوكالة من منصة الأثر تكون مقفلة تلقائياً:
                    </p>

                    {/* 🔲 Operational Modules Matrix (7 Specialized Modules) */}
                    <div className="space-y-3 pt-1">
                      
                      {/* Pillar 1: موديولات البيع والحركة (Sales & Bookings) */}
                      <div className="space-y-2">
                        <span className="text-[10px] font-black text-amber-400 uppercase tracking-wider block">
                          🛍️ موديولات البيع والحجوزات (Sales & Front-Office)
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          {/* 1. Orders Module */}
                          <div className={`p-3 rounded-2xl border transition ${editOwnerEnableOrders && tAllowed.orders ? 'bg-slate-950/80 border-blue-500/30' : 'bg-rose-950/20 border-rose-500/30 opacity-70'}`}>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-black text-white flex items-center gap-1.5">
                                <ShoppingBag className="w-3.5 h-3.5 text-blue-400" />
                                <span>الطلبات والمنيو</span>
                              </span>
                              <button
                                type="button"
                                disabled={!tAllowed.orders}
                                onClick={() => {
                                  if (!tAllowed.orders) return;
                                  const next = !editOwnerEnableOrders;
                                  setEditOwnerEnableOrders(next);
                                  setEditEnableOrders(next);
                                  if (next && editBusinessType === 'retail_loyalty') setEditBusinessType('custom');
                                }}
                                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition ${
                                  !tAllowed.orders
                                    ? 'bg-slate-900 text-slate-500 border-slate-800 cursor-not-allowed'
                                    : editOwnerEnableOrders
                                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30'
                                    : 'bg-rose-500/20 text-rose-300 border-rose-500/40 hover:bg-rose-500/30'
                                }`}
                              >
                                {!tAllowed.orders ? 'مقفل من المنصة الأم 🔒' : editOwnerEnableOrders ? 'مشمول ✅' : 'محظور 🔒'}
                              </button>
                            </div>
                            <p className="text-[10px] text-slate-400 leading-tight">الطلبات الفورية، السلة، محلي وسفري وتوصيل</p>
                          </div>

                          {/* 2. Bookings Module */}
                          <div className={`p-3 rounded-2xl border transition ${editOwnerEnableBookings && tAllowed.bookings ? 'bg-slate-950/80 border-purple-500/30' : 'bg-rose-950/20 border-rose-500/30 opacity-70'}`}>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-black text-white flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5 text-purple-400" />
                                <span>الحجوزات والخدمات</span>
                              </span>
                              <button
                                type="button"
                                disabled={!tAllowed.bookings}
                                onClick={() => {
                                  if (!tAllowed.bookings) return;
                                  const next = !editOwnerEnableBookings;
                                  setEditOwnerEnableBookings(next);
                                  setEditEnableBookings(next);
                                  if (next && editBusinessType === 'retail_loyalty') setEditBusinessType('custom');
                                }}
                                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition ${
                                  !tAllowed.bookings
                                    ? 'bg-slate-900 text-slate-500 border-slate-800 cursor-not-allowed'
                                    : editOwnerEnableBookings
                                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30'
                                    : 'bg-rose-500/20 text-rose-300 border-rose-500/40 hover:bg-rose-500/30'
                                }`}
                              >
                                {!tAllowed.bookings ? 'مقفل من المنصة الأم 🔒' : editOwnerEnableBookings ? 'مشمول ✅' : 'محظور 🔒'}
                              </button>
                            </div>
                            <p className="text-[10px] text-slate-400 leading-tight">حجوزات المواعيد، الفترات وجدولة المختصين</p>
                          </div>

                          {/* 3. POS Cashier Module */}
                          <div className={`p-3 rounded-2xl border transition ${editOwnerEnablePos && tAllowed.pos ? 'bg-slate-950/80 border-teal-500/30' : 'bg-rose-950/20 border-rose-500/30 opacity-70'}`}>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-black text-white flex items-center gap-1.5">
                                <Receipt className="w-3.5 h-3.5 text-teal-400" />
                                <span>الكاشير والورديات</span>
                              </span>
                              <button
                                type="button"
                                disabled={!tAllowed.pos}
                                onClick={() => {
                                  if (!tAllowed.pos) return;
                                  const next = !editOwnerEnablePos;
                                  setEditOwnerEnablePos(next);
                                  if (next && editBusinessType === 'retail_loyalty') setEditBusinessType('custom');
                                }}
                                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition ${
                                  !tAllowed.pos
                                    ? 'bg-slate-900 text-slate-500 border-slate-800 cursor-not-allowed'
                                    : editOwnerEnablePos
                                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30'
                                    : 'bg-rose-500/20 text-rose-300 border-rose-500/40 hover:bg-rose-500/30'
                                }`}
                              >
                                {!tAllowed.pos ? 'مقفل من المنصة الأم 🔒' : editOwnerEnablePos ? 'مشمول ✅' : 'محظور 🔒'}
                              </button>
                            </div>
                            <p className="text-[10px] text-slate-400 leading-tight">شاشة نقطة البيع، إغلاق الوردية، والنقدية</p>
                          </div>
                        </div>
                      </div>

                      {/* الوضع الضريبي للمنشأة: بضريبة 15% أو بدون ضريبة (تحكم الوكيل) */}
                      {editingStore && (
                        <StoreVatModeSection
                          store={editingStore}
                          onSaved={(updated) => {
                            setEditingStore(updated);
                            setStores((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
                          }}
                        />
                      )}

                      {/* Pillar 2: موديولات العمليات والتشغيل اللوجستي (Operations & Kitchen & Fleet) */}
                      <div className="space-y-2 pt-1">
                        <span className="text-[10px] font-black text-amber-400 uppercase tracking-wider block">
                          ⚙️ موديولات التشغيل واللوجستيات (Operations & Fleet)
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          {/* 4. Kitchen KDS & Tables */}
                          <div className={`p-3 rounded-2xl border transition ${editOwnerEnableKds && tAllowed.kds ? 'bg-slate-950/80 border-cyan-500/30' : 'bg-rose-950/20 border-rose-500/30 opacity-70'}`}>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-black text-white flex items-center gap-1.5">
                                <Monitor className="w-3.5 h-3.5 text-cyan-400" />
                                <span>شاشة المطبخ KDS</span>
                              </span>
                              <button
                                type="button"
                                disabled={!tAllowed.kds}
                                onClick={() => {
                                  if (!tAllowed.kds) return;
                                  const next = !editOwnerEnableKds;
                                  setEditOwnerEnableKds(next);
                                  if (next && editBusinessType === 'retail_loyalty') setEditBusinessType('custom');
                                }}
                                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition ${
                                  !tAllowed.kds
                                    ? 'bg-slate-900 text-slate-500 border-slate-800 cursor-not-allowed'
                                    : editOwnerEnableKds
                                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30'
                                    : 'bg-rose-500/20 text-rose-300 border-rose-500/40 hover:bg-rose-500/30'
                                }`}
                              >
                                {!tAllowed.kds ? 'مقفل من المنصة الأم 🔒' : editOwnerEnableKds ? 'مشمول ✅' : 'محظور 🔒'}
                              </button>
                            </div>
                            <p className="text-[10px] text-slate-400 leading-tight">عرض وتحديث الطلبات لحظياً وإدارة الصالة</p>
                          </div>

                          {/* 5. Driver Fleet Portal */}
                          <div className={`p-3 rounded-2xl border transition ${editOwnerEnableDrivers && tAllowed.drivers ? 'bg-slate-950/80 border-orange-500/30' : 'bg-rose-950/20 border-rose-500/30 opacity-70'}`}>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-black text-white flex items-center gap-1.5">
                                <Truck className="w-3.5 h-3.5 text-orange-400" />
                                <span>أسطول السائقين</span>
                              </span>
                              <button
                                type="button"
                                disabled={!tAllowed.drivers}
                                onClick={() => {
                                  if (!tAllowed.drivers) return;
                                  const next = !editOwnerEnableDrivers;
                                  setEditOwnerEnableDrivers(next);
                                  if (next && editBusinessType === 'retail_loyalty') setEditBusinessType('custom');
                                }}
                                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition ${
                                  !tAllowed.drivers
                                    ? 'bg-slate-900 text-slate-500 border-slate-800 cursor-not-allowed'
                                    : editOwnerEnableDrivers
                                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30'
                                    : 'bg-rose-500/20 text-rose-300 border-rose-500/40 hover:bg-rose-500/30'
                                }`}
                              >
                                {!tAllowed.drivers ? 'مقفل من المنصة الأم 🔒' : editOwnerEnableDrivers ? 'مشمول ✅' : 'محظور 🔒'}
                              </button>
                            </div>
                            <p className="text-[10px] text-slate-400 leading-tight">بوابة السائق وتوزيع واستلام طلبات التوصيل</p>
                          </div>

                          {/* 6. Inventory & Recipe Costing */}
                          <div className={`p-3 rounded-2xl border transition ${editOwnerEnableInventory && tAllowed.inventory ? 'bg-slate-950/80 border-amber-500/30' : 'bg-rose-950/20 border-rose-500/30 opacity-70'}`}>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-black text-white flex items-center gap-1.5">
                                <Package className="w-3.5 h-3.5 text-amber-400" />
                                <span>المخزون والوصفات</span>
                              </span>
                              <button
                                type="button"
                                disabled={!tAllowed.inventory}
                                onClick={() => {
                                  if (!tAllowed.inventory) return;
                                  const next = !editOwnerEnableInventory;
                                  setEditOwnerEnableInventory(next);
                                  if (next && editBusinessType === 'retail_loyalty') setEditBusinessType('custom');
                                }}
                                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition ${
                                  !tAllowed.inventory
                                    ? 'bg-slate-900 text-slate-500 border-slate-800 cursor-not-allowed'
                                    : editOwnerEnableInventory
                                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30'
                                    : 'bg-rose-500/20 text-rose-300 border-rose-500/40 hover:bg-rose-500/30'
                                }`}
                              >
                                {!tAllowed.inventory ? 'مقفل من المنصة الأم 🔒' : editOwnerEnableInventory ? 'مشمول ✅' : 'محظور 🔒'}
                              </button>
                            </div>
                            <p className="text-[10px] text-slate-400 leading-tight">المواد الخام، تكاليف الأطباق وقارئ الفواتير</p>
                          </div>
                        </div>
                      </div>

                      {/* Pillar 3: موديولات العملاء والولاء (Growth & Loyalty) */}
                      <div className="space-y-2 pt-1">
                        <span className="text-[10px] font-black text-amber-400 uppercase tracking-wider block">
                          🎁 موديولات نمو وولاء العملاء (Growth & Loyalty)
                        </span>
                        <div className="grid grid-cols-1 gap-2.5">
                          {/* 7. Loyalty Module */}
                          <div className={`p-3 rounded-2xl border transition ${editOwnerEnableLoyalty && tAllowed.loyalty ? 'bg-slate-950/80 border-emerald-500/30' : 'bg-rose-950/20 border-rose-500/30 opacity-70'}`}>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-black text-white flex items-center gap-1.5">
                                <Gift className="w-3.5 h-3.5 text-emerald-400" />
                                <span>برنامج الولاء والبطاقات الرقمية (Apple Wallet & QR)</span>
                              </span>
                              <button
                                type="button"
                                disabled={!tAllowed.loyalty}
                                onClick={() => {
                                  if (!tAllowed.loyalty) return;
                                  setEditOwnerEnableLoyalty(!editOwnerEnableLoyalty);
                                }}
                                className={`px-2.5 py-0.5 rounded-lg text-[10px] font-bold border transition ${
                                  !tAllowed.loyalty
                                    ? 'bg-slate-900 text-slate-500 border-slate-800 cursor-not-allowed'
                                    : editOwnerEnableLoyalty
                                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30'
                                    : 'bg-rose-500/20 text-rose-300 border-rose-500/40 hover:bg-rose-500/30'
                                }`}
                              >
                                {!tAllowed.loyalty ? 'مقفل من المنصة الأم 🔒' : editOwnerEnableLoyalty ? 'مشمول بالباقة ✅' : 'محظور/غير مشمول 🔒'}
                              </button>
                            </div>
                            <p className="text-[10px] text-slate-400 leading-tight">برنامج النقاط، مستويات العضوية، البطاقات الرقمية بالمحفظة، وقسائم وكوبونات المكافآت</p>
                          </div>
                        </div>
                      </div>

                  {/* WhatsApp Messages Quota Management */}
                  <div className="space-y-2 pt-2 border-t border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>رصيد رسائل الواتساب للمتجر (WhatsApp Quota)</span>
                      </span>
                      <span className="text-[11px] font-mono text-slate-300">
                        المستهلك: <strong className="text-amber-400">{editWaUsed}</strong> / المتاح: <strong className="text-emerald-400">{Math.max(0, editWaQuota - editWaUsed)}</strong> رسالة
                      </span>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <label className="text-xs font-bold text-slate-200 block">
                            إجمالي رصيد الرسائل المعتمد للمتجر:
                          </label>
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            الرصيد الافتتاحي المجاني للمتاجر الجديدة هو 100 رسالة OTP.
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <input
                            type="number"
                            min="0"
                            step="50"
                            value={editWaQuota}
                            onChange={(e) => setEditWaQuota(Number(e.target.value) || 0)}
                            className="w-24 bg-slate-900 border border-slate-700 focus:border-emerald-500 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-white text-center outline-none"
                          />
                          <span className="text-xs text-slate-400 font-bold">رسالة</span>
                        </div>
                      </div>

                      {/* Quick Quota Buttons */}
                      <div className="flex items-center gap-2 pt-1 flex-wrap border-t border-slate-850">
                        <span className="text-[11px] text-slate-400 font-bold">شحن فوري:</span>
                        <button
                          type="button"
                          onClick={() => setEditWaQuota(prev => (prev || 0) + 1000)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 font-mono text-xs font-bold transition active:scale-95"
                        >
                          +1,000 رسالة
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditWaQuota(prev => (prev || 0) + 2000)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 font-mono text-xs font-bold transition active:scale-95"
                        >
                          +2,000 رسالة
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditWaQuota(100)}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs transition active:scale-95"
                          title="إعادة ضبط لهدية المنصة الترحيبية"
                        >
                          الافتتاحي (100 رسالة)
                        </button>
                      </div>
                    </div>
                  </div>

                </div>
              </div>
                );
              })()}

              {editErrorMessage && (
                <div className="p-3.5 rounded-2xl bg-red-950/60 border border-red-500/40 text-red-300 text-xs">
                  ⚠️ {editErrorMessage}
                </div>
              )}

              {editSuccessMessage && (
                <div className="p-3.5 rounded-2xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 text-xs">
                  ✅ {editSuccessMessage}
                </div>
              )}

              <div className="flex items-center space-x-3 rtl:space-x-reverse pt-2">
                <button
                  type="submit"
                  disabled={editIsSaving}
                  className="flex-1 py-3.5 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-extrabold text-sm shadow-xl shadow-amber-500/25 flex items-center justify-center space-x-2 rtl:space-x-reverse transition disabled:opacity-50"
                >
                  {editIsSaving ? (
                    <span className="inline-block animate-spin">⚡</span>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      <span>حفظ التعديلات وتحديث المتجر 💾</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  className="px-5 py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-sm"
                >
                  إلغاء
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* 🎉 Onboarding Success Modal Card */}
      {onboardedResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in overflow-y-auto">
          <div className="glass-card max-w-xl w-full rounded-3xl p-6 sm:p-8 border-2 border-emerald-500 shadow-2xl relative space-y-6 my-8">
            
            <div className="flex items-center space-x-3 rtl:space-x-reverse">
              <div className="w-14 h-14 rounded-3xl bg-emerald-500/20 border-2 border-emerald-500 flex items-center justify-center text-3xl shrink-0">
                🎉
              </div>
              <div>
                <h3 className="text-xl font-black text-white">تم تأسيس المتجر وتسجيله في Supabase!</h3>
                <p className="text-xs text-emerald-400">
                  تم إنشاء حساب المتجر وحساب المدير والروابط المخصصة فورياً بنجاح.
                </p>
              </div>
            </div>

            {/* Links & Credentials Box */}
            <div className="space-y-3 font-mono text-xs">
              
              {/* 1. Merchant Admin Link (Primary & Highlighted) */}
              <div className="p-4 rounded-2xl bg-emerald-950/30 border-2 border-emerald-500/50 space-y-2 shadow-lg shadow-emerald-950/40">
                <div className="flex items-center justify-between">
                  <span className="text-emerald-400 font-bold flex items-center gap-1.5 text-sm">
                    <StoreIcon className="w-4 h-4" />
                    <span>💼 1. رابط لوحة تحكم وإدارة المتجر (المدير):</span>
                  </span>
                  <button
                    onClick={() => {
                      const cleanBase = onboardedResult.store.custom_domain
                        ? `https://${onboardedResult.store.custom_domain.replace(/^https?:\/\//, '').replace(/\/$/, '')}`
                        : `${window.location.origin}/${onboardedResult.store.slug}`;
                      copyToClipboard(`${cleanBase}/admin`, 'admin');
                    }}
                    className="px-3 py-1 rounded-xl bg-emerald-500/20 hover:bg-emerald-500 hover:text-black text-emerald-300 flex items-center gap-1 text-[11px] font-bold border border-emerald-500/30 transition"
                  >
                    {copiedKey === 'admin' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'admin' ? 'تم النسخ!' : 'نسخ الرابط'}</span>
                  </button>
                </div>
                <div className="text-xs text-emerald-200 break-all bg-slate-900/90 p-2.5 rounded-xl border border-emerald-500/30 select-all font-mono font-bold">
                  {onboardedResult.store.custom_domain
                    ? `https://${onboardedResult.store.custom_domain.replace(/^https?:\/\//, '').replace(/\/$/, '')}/admin`
                    : `${window.location.origin}/${onboardedResult.store.slug}/admin`}
                </div>
                <div className="flex flex-wrap justify-between items-center gap-2 text-[11px] pt-1 text-slate-300 bg-emerald-500/10 p-2 rounded-xl border border-emerald-500/20">
                  <span>المدير المسؤول: <strong className="text-white">{onboardedResult.managerName}</strong></span>
                  {onboardedResult.store.store_code && (
                    <span>معرف المتجر: <strong className="text-indigo-300 font-mono bg-slate-950 px-2 py-0.5 rounded-lg border border-indigo-400/30">{onboardedResult.store.store_code}</strong></span>
                  )}
                  <span>رمز الدخول السري (PIN): <strong className="text-amber-400 font-mono tracking-widest text-sm bg-slate-950 px-2.5 py-1 rounded-lg border border-amber-400/40">{onboardedResult.managerPin}</strong></span>
                </div>
              </div>

              {/* 2. Cashier POS / Loyalty Scanner Link */}
              <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-blue-400 font-bold flex items-center gap-1">
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>
                      {!getStoreActiveModules(onboardedResult.store).pos
                        ? '📷 2. رابط بوابة ماسح الولاء للموظفين:'
                        : '⚡ 2. رابط شاشة الكاشير السريعة (POS):'}
                    </span>
                  </span>
                  <button
                    onClick={() => {
                      const portalSeg = !getStoreActiveModules(onboardedResult.store).pos ? 'scan' : 'cashier';
                      const cleanBase = onboardedResult.store.custom_domain
                        ? `https://${onboardedResult.store.custom_domain.replace(/^https?:\/\//, '').replace(/\/$/, '')}`
                        : `${window.location.origin}/${onboardedResult.store.slug}`;
                      copyToClipboard(`${cleanBase}/${portalSeg}`, 'pos');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1 text-[11px]"
                  >
                    {copiedKey === 'pos' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'pos' ? 'تم النسخ!' : 'نسخ الرابط'}</span>
                  </button>
                </div>
                <div className="text-[11px] text-slate-300 break-all bg-slate-900/90 p-2 rounded-xl border border-slate-800 select-all">
                  {onboardedResult.store.custom_domain
                    ? `https://${onboardedResult.store.custom_domain.replace(/^https?:\/\//, '').replace(/\/$/, '')}/${!getStoreActiveModules(onboardedResult.store).pos ? 'scan' : 'cashier'}`
                    : `${window.location.origin}/${onboardedResult.store.slug}/${!getStoreActiveModules(onboardedResult.store).pos ? 'scan' : 'cashier'}`}
                </div>
              </div>

              {/* 3. Customer Wallet Link */}
              <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-amber-400 font-bold flex items-center gap-1">
                    <Globe className="w-3.5 h-3.5" />
                    <span>📱 3. رابط بطاقة ومحفظة الزبائن (PWA):</span>
                  </span>
                  <button
                    onClick={() => {
                      const url = onboardedResult.store.custom_domain
                        ? `https://${onboardedResult.store.custom_domain.replace(/^https?:\/\//, '').replace(/\/$/, '')}/`
                        : `${window.location.origin}/${onboardedResult.store.slug}`;
                      copyToClipboard(url, 'cust');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1 text-[11px]"
                  >
                    {copiedKey === 'cust' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'cust' ? 'تم النسخ!' : 'نسخ الرابط'}</span>
                  </button>
                </div>
                <div className="text-[11px] text-slate-300 break-all bg-slate-900/90 p-2 rounded-xl border border-slate-800 select-all">
                  {onboardedResult.store.custom_domain
                    ? `https://${onboardedResult.store.custom_domain.replace(/^https?:\/\//, '').replace(/\/$/, '')}/`
                    : `${window.location.origin}/${onboardedResult.store.slug}`}
                </div>
                <p className="text-[10px] text-slate-400">
                  * هذا الرابط مخصص لنشره للزبائن أو وضعه في البايو أو طباعة باركود الانضمام لبرنامج الولاء.
                </p>
              </div>

            </div>

            {/* Actions */}
            <div className="space-y-3">
              {/* WhatsApp Share Button */}
              <button
                onClick={() => {
                  const isScannerMode = !getStoreActiveModules(onboardedResult.store).pos;
                  const cleanBase = onboardedResult.store.custom_domain
                    ? `https://${onboardedResult.store.custom_domain.replace(/^https?:\/\//, '').replace(/\/$/, '')}`
                    : `${window.location.origin}/${onboardedResult.store.slug}`;
                  const adminUrl = `${cleanBase}/admin`;
                  const cashierUrl = `${cleanBase}/${isScannerMode ? 'scan' : 'cashier'}`;
                  const custUrl = onboardedResult.store.custom_domain ? `${cleanBase}/` : cleanBase;

                  const cleanPhone = (onboardedResult.store.manager_contact || '').replace(/\D/g, '');
                  const intlPhone = cleanPhone.startsWith('0') ? '966' + cleanPhone.substring(1) : cleanPhone;
                  const staffPortalTitle = isScannerMode
                    ? '📷 *2. رابط بوابة ماسح الولاء للموظفين:*'
                    : '⚡ *2. رابط شاشة الكاشير السريعة (POS):*';

                  const plainText = `مرحباً بك ${onboardedResult.store.name} ⚡\nتم بنجاح تفعيل وتشغيل نظام الولاء والمكافآت (${getActiveTenantConfig().brandEnglishName || getActiveTenantConfig().brandName}) لمتجركم!\n\n💼 *1. رابط لوحة تحكم وإدارة المتجر (المدير):*\n${adminUrl}\n🔑 رمز الدخول السري (PIN): ${onboardedResult.managerPin}\n(من هنا تختار نظام الولاء وتدير العروض والمكافآت والموظفين)\n\n${staffPortalTitle}\n${cashierUrl}\n(شاشة مسح باركود الزبائن وصرف الكوبونات)\n\n📱 *3. رابط بطاقة ومحفظة الزبائن:*\n${custUrl}\n(الرابط المخصص لنشره للزبائن أو وضعه في البايو للتسجيل)\n\nنتمنى لكم تجربة مميزة ومبيعات مضاعفة! 🚀`;
                  
                  const encodedMsg = encodeURIComponent(plainText);
                  const waUrl = intlPhone ? `https://wa.me/${intlPhone}?text=${encodedMsg}` : `https://wa.me/?text=${encodedMsg}`;
                  window.open(waUrl, '_blank');
                }}
                className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-sm flex items-center justify-center space-x-2 rtl:space-x-reverse transition shadow-lg"
              >
                <span>💬 إرسال الروابط وبيانات الدخول للتاجر عبر واتساب</span>
              </button>

              <div className="flex items-center space-x-3 rtl:space-x-reverse">
                <button
                  onClick={() => {
                    onSelectStore(onboardedResult.store, 'admin');
                    setOnboardedResult(null);
                  }}
                  className="flex-1 py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-sm transition flex items-center justify-center gap-1.5"
                >
                  <StoreIcon className="w-4 h-4" />
                  <span>الدخول فوراً للوحة التاجر 💼</span>
                </button>

                <button
                  onClick={() => setOnboardedResult(null)}
                  className="px-5 py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-sm"
                >
                  إغلاق
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* 🗑️ Modal: Delete Single Store Confirmation */}
      {storeToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="glass-card max-w-md w-full rounded-3xl p-6 sm:p-8 border-2 border-rose-500/50 shadow-2xl relative space-y-6">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 mx-auto">
              <AlertTriangle className="w-7 h-7" />
            </div>

            <div className="text-center space-y-2">
              <h3 className="text-lg font-black text-white">تأكيد حذف المتجر نهائياً</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                هل أنت متأكد من رغبتك في حذف متجر <strong className="text-rose-400">({storeToDelete.name})</strong> وكافة البيانات المرتبطة به؟
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-400 space-y-1.5">
              <p className="text-rose-400 font-bold">⚠️ سيتم حذف ما يلي فوراً:</p>
              <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-400">
                <li>حسابات الموظفين ومدراء المتجر</li>
                <li>سجلات نقاط الزبائن ومحفظاتهم</li>
                <li>سجل العمليات والطلبات (Audit Logs)</li>
                <li>مستويات العضوية (Tiers) والمكافآت</li>
              </ul>
            </div>

            <div className="flex items-center space-x-3 rtl:space-x-reverse">
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDeleteStore}
                className="flex-1 py-3.5 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-xs sm:text-sm shadow-lg shadow-rose-600/30 transition flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {isDeleting ? (
                  <span className="inline-block animate-spin">⚡</span>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    <span>تأكيد الحذف النهائي 🗑️</span>
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setStoreToDelete(null)}
                className="px-5 py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs sm:text-sm transition disabled:opacity-50"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 🔑 Modal: Change Admin Password */}
      {isChangePasswordModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="glass-card max-w-md w-full rounded-3xl p-6 sm:p-8 border border-amber-500/30 shadow-2xl relative space-y-6 bg-slate-900">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                  <KeyRound className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white">تغيير كلمة المرور</h3>
                  <p className="text-xs text-slate-400">تحديث كلمة مرور حسابك كمسؤول المنصة</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsChangePasswordModalOpen(false)}
                className="p-1.5 rounded-xl bg-slate-800 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {changePasswordError && (
              <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 flex-shrink-0" />
                <span>{changePasswordError}</span>
              </div>
            )}

            {changePasswordSuccess && (
              <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                <span>{changePasswordSuccess}</span>
              </div>
            )}

            <form onSubmit={handleChangeAdminPassword} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1.5">
                  كلمة المرور الجديدة *
                </label>
                <div className="relative">
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    dir="ltr"
                    value={newAdminPassword}
                    onChange={(e) => setNewAdminPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-2xl px-4 py-3 text-xs text-white placeholder-slate-600 outline-none transition font-mono tracking-wider"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                  >
                    {showNewPassword ? 'إخفاء' : 'عرض'}
                  </button>
                </div>
                <p className="text-[10px] text-slate-400 mt-1">يجب ألا تقل عن 6 خانات</p>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1.5">
                  تأكيد كلمة المرور الجديدة *
                </label>
                <div className="relative">
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    dir="ltr"
                    value={confirmAdminPassword}
                    onChange={(e) => setConfirmAdminPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-2xl px-4 py-3 text-xs text-white placeholder-slate-600 outline-none transition font-mono tracking-wider"
                  />
                </div>
              </div>

              <div className="flex items-center space-x-3 rtl:space-x-reverse pt-2">
                <button
                  type="submit"
                  disabled={isUpdatingAdminPassword}
                  className="flex-1 py-3.5 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-extrabold text-xs sm:text-sm shadow-lg shadow-amber-500/20 transition flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {isUpdatingAdminPassword ? (
                    <span className="inline-block animate-spin">⚡</span>
                  ) : (
                    <>
                      <KeyRound className="w-4 h-4" />
                      <span>تحديث كلمة المرور</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={isUpdatingAdminPassword}
                  onClick={() => setIsChangePasswordModalOpen(false)}
                  className="px-5 py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs sm:text-sm transition disabled:opacity-50"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {isResetPlatformModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in">
          <div className="glass-card max-w-md w-full rounded-3xl p-6 sm:p-8 border-2 border-rose-500/50 shadow-2xl relative space-y-6">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 mx-auto">
              <Trash2 className="w-7 h-7" />
            </div>

            <div className="text-center space-y-2">
              <h3 className="text-lg font-black text-white">تصفير المنصة بالكامل (Hard Reset)</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                هل أنت متأكد من حذف <strong className="text-rose-400">جميع المتاجر ({stores.length})</strong> وتفريغ قاعدة البيانات والذاكرة بالكامل؟
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/30 text-xs text-rose-300">
              ⚠️ هذا الإجراء سيعيد المنصة إلى حالتها الصفرية الأولى بدون أي متاجر أو عملاء أو بيانات سابقة.
            </div>

            <div className="flex items-center space-x-3 rtl:space-x-reverse">
              <button
                type="button"
                disabled={isResetting}
                onClick={handleConfirmResetPlatform}
                className="flex-1 py-3.5 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-xs sm:text-sm shadow-lg shadow-rose-600/30 transition flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {isResetting ? (
                  <span className="inline-block animate-spin">⚡</span>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    <span>تأكيد تصفير كل المنصة 💥</span>
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={isResetting}
                onClick={() => setIsResetPlatformModalOpen(false)}
                className="px-5 py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs sm:text-sm transition disabled:opacity-50"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 💳 Modal: Super Admin Store Financial Log & Invoices Breakdown */}
      {selectedStoreForFinancials && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in overflow-y-auto">
          <div className="glass-card max-w-3xl w-full rounded-3xl p-6 sm:p-8 border-2 border-amber-500/50 shadow-2xl relative space-y-6 my-8">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div className="flex items-center space-x-3 rtl:space-x-reverse">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                  <Receipt className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-white">
                    السجل المالي والمدفوعات لمتجر: {selectedStoreForFinancials.name}
                  </h3>
                  <p className="text-xs text-slate-400">
                    كشف حساب تفصيلي بالباقات، المبالغ المحصلة، بوابات الدفع، وأرقام الفواتير
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedStoreForManualSub(selectedStoreForFinancials);
                    setIsManualSubModalOpen(true);
                  }}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs transition flex items-center gap-1.5 shadow-lg shadow-emerald-500/20"
                >
                  <Banknote className="w-4 h-4" />
                  <span>تفعيل كاش 💵</span>
                </button>
                <button
                  onClick={() => setSelectedStoreForFinancials(null)}
                  className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Financial Overview Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-1">
                <span className="text-slate-500 text-[11px] block">الباقة الحالية</span>
                <span className="text-sm font-black text-amber-400 block truncate">
                  {selectedStoreForFinancials.subscription_plan && selectedStoreForFinancials.subscription_plan !== 'trial'
                    ? selectedStoreForFinancials.subscription_plan
                    : 'فترة تجريبية (بدون باقة)'}
                </span>
                <span className="text-[10px] text-slate-400 font-mono">
                  {selectedStoreForFinancials.setup_fee_paid ? '🟢 اشتراك نشط' : '🎁 قيد التجربة'}
                </span>
              </div>

              <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-1">
                <span className="text-slate-500 text-[11px] block">إجمالي المبالغ المحصلة</span>
                <span className="text-lg font-black text-emerald-400 font-mono block">
                  {(allInvoices[selectedStoreForFinancials.id] || [])
                    .filter((i) => i.status === 'paid')
                    .reduce((sum, i) => sum + i.amount, 0)}{' '}
                  ر.س
                </span>
                <span className="text-[10px] text-slate-400">
                  عدد الفواتير: {(allInvoices[selectedStoreForFinancials.id] || []).length}
                </span>
              </div>

              <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-1">
                <span className="text-slate-500 text-[11px] block">تاريخ التجديد / الانتهاء</span>
                <span className="text-sm font-black text-white font-mono block">
                  {selectedStoreForFinancials.subscription_end_date
                    ? new Date(selectedStoreForFinancials.subscription_end_date).toLocaleDateString('ar-SA')
                    : '—'}
                </span>
                <span className="text-[10px] text-slate-400">
                  رسوم التجديد: {selectedStoreForFinancials.renewal_amount || 195} ر.س
                </span>
              </div>
            </div>

            {/* Invoices Breakdown Table */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-amber-400" />
                <span>سجل العمليات والفواتير الضريبية:</span>
              </h4>

              {(!allInvoices[selectedStoreForFinancials.id] || allInvoices[selectedStoreForFinancials.id].length === 0) ? (
                <div className="p-8 rounded-2xl bg-slate-950/50 border border-dashed border-slate-800 text-center text-xs text-slate-500 space-y-2">
                  <CreditCard className="w-8 h-8 text-slate-600 mx-auto" />
                  <p>لا توجد مدفوعات أو فواتير مسجلة لهذا المتجر حتى الآن.</p>
                  <p className="text-[11px]">المتجر قيد التجربة أو بانتظار سداد رسوم التأسيس والاشتراك.</p>
                </div>
              ) : (
                <div className="rounded-2xl border border-slate-800 overflow-hidden bg-slate-950/60 shadow-inner">
                  <div className="overflow-x-auto">
                    <table className="w-full text-right border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-800 bg-slate-900/80 text-[11px] font-bold text-slate-400">
                          <th className="py-3 px-3.5">رقم الفاتورة</th>
                          <th className="py-3 px-3.5">الباقة / البيان</th>
                          <th className="py-3 px-3.5">المبلغ</th>
                          <th className="py-3 px-3.5">طريقة الدفع</th>
                          <th className="py-3 px-3.5">معرف المعاملة</th>
                          <th className="py-3 px-3.5">التاريخ والوقت</th>
                          <th className="py-3 px-3.5 text-center">الحالة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {allInvoices[selectedStoreForFinancials.id].map((inv) => (
                          <tr key={inv.id} className="hover:bg-slate-800/30 transition">
                            <td className="py-3 px-3.5 font-mono text-amber-400 font-bold">
                              {inv.invoice_number}
                            </td>
                            <td className="py-3 px-3.5 text-white font-medium">
                              {inv.plan_name ||
                                (inv.invoice_type === 'setup'
                                  ? 'رسوم تأسيس المتجر'
                                  : inv.invoice_type === 'upgrade'
                                  ? 'ترقية باقة'
                                  : inv.invoice_type === 'extra_cashier'
                                  ? 'كاشير إضافي'
                                  : 'تجديد اشتراك')}
                            </td>
                            <td className="py-3 px-3.5 font-mono text-emerald-400 font-black text-sm">
                              {inv.amount.toLocaleString()} {inv.currency || 'SAR'}
                            </td>
                            <td className="py-3 px-3.5">
                              <span className="px-2 py-0.5 rounded-lg bg-slate-900 border border-slate-700 text-[11px] font-mono font-bold text-slate-300 inline-flex items-center gap-1">
                                {inv.payment_method === 'mada'
                                  ? '💳 مدى Mada'
                                  : inv.payment_method === 'visa' || inv.payment_method === 'mastercard' || inv.payment_method === 'credit_card'
                                  ? '💳 فيزا/ماستر'
                                  : inv.payment_method === 'apple_pay'
                                  ? '🍏 Apple Pay'
                                  : inv.gateway === 'sandbox'
                                  ? '🧪 Sandbox'
                                  : inv.payment_method || '💳 بطاقة'}
                              </span>
                            </td>
                            <td className="py-3 px-3.5 font-mono text-slate-500 text-[10px] max-w-[120px] truncate" title={inv.gateway_payment_id}>
                              {inv.gateway_payment_id || '—'}
                            </td>
                            <td className="py-3 px-3.5 font-mono text-slate-400 text-[11px]">
                              {new Date(inv.paid_at || inv.created_at || Date.now()).toLocaleString('ar-SA', {
                                year: 'numeric',
                                month: 'numeric',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </td>
                            <td className="py-3 px-3.5 text-center">
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                مكتمل ✅
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setSelectedStoreForFinancials(null)}
                className="px-5 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs transition"
              >
                إغلاق الكشف ✕
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 🎁 Modal: Super Admin Manual Override & Subscription Extension */}
      {isOverrideModalOpen && overrideStore && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in overflow-y-auto">
          <div className="glass-card max-w-lg w-full rounded-3xl p-6 sm:p-8 border-2 border-indigo-500/50 shadow-2xl relative space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div className="flex items-center space-x-2.5 rtl:space-x-reverse">
                <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
                  <CalendarPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">منح أيام إضافية وتمديد يدوي</h3>
                  <p className="text-xs text-slate-400">Super Admin Manual Extension & Override</p>
                </div>
              </div>
              <button
                onClick={() => setIsOverrideModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Target Store Header Summary */}
            <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 flex items-center justify-between">
              <div>
                <span className="text-[11px] text-slate-400 block font-sans">المتجر المستهدف:</span>
                <span className="text-base font-black text-white">{overrideStore.name}</span>
                <span className="text-xs text-amber-400 font-mono block mt-0.5">/{overrideStore.slug}</span>
              </div>
              <div className="text-left">
                <span className="text-[11px] text-slate-400 block">نهاية الاشتراك الحالية:</span>
                <span className="text-xs font-mono font-bold text-slate-200">
                  {overrideStore.subscription_end_date
                    ? new Date(overrideStore.subscription_end_date).toLocaleDateString('ar-SA')
                    : 'فترة تجربة'}
                </span>
                {overrideStore.complimentary_days_granted && overrideStore.complimentary_days_granted > 0 ? (
                  <span className="text-[10px] text-indigo-400 font-mono block mt-0.5">
                    (سابقاً: +{overrideStore.complimentary_days_granted} أيام)
                  </span>
                ) : null}
              </div>
            </div>

            {overrideSuccessMessage && (
              <div className="p-3.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-2 animate-fade-in">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{overrideSuccessMessage}</span>
              </div>
            )}

            {overrideErrorMessage && (
              <div className="p-3.5 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-bold flex items-center gap-2 animate-fade-in">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{overrideErrorMessage}</span>
              </div>
            )}

            <form onSubmit={handleSubmitOverride} className="space-y-4">
              {/* Days Selector Presets */}
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-2">
                  عدد الأيام المراد إضافتها وتمديدها:
                </label>
                <div className="grid grid-cols-4 gap-2 mb-3">
                  {[3, 7, 14, 30].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setOverrideDays(d)}
                      className={`py-2 px-3 rounded-xl text-xs font-mono font-bold transition border ${
                        overrideDays === d
                          ? 'bg-indigo-600 text-white border-indigo-400 shadow-md shadow-indigo-600/30'
                          : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      +{d} {d === 3 ? 'أيام' : 'يوماً'}
                    </button>
                  ))}
                </div>
                <div className="relative">
                  <input
                    type="number"
                    min="1"
                    max="365"
                    value={overrideDays}
                    onChange={(e) => setOverrideDays(Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white font-mono focus:border-indigo-500 outline-none"
                    placeholder="أو أدخل عدد الأيام يدوياً..."
                    required
                  />
                  <span className="absolute left-3 top-2.5 text-xs text-slate-500 font-mono">أيام</span>
                </div>
              </div>

              {/* Reason Category */}
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  تصنيف وسبب التمديد:
                </label>
                <select
                  value={overrideReasonCategory}
                  onChange={(e) => setOverrideReasonCategory(e.target.value as any)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-200 focus:border-indigo-500 outline-none"
                >
                  <option value="SUPPORT_ISSUE">تعويض عن مشكلة تقنية أو دعم فني (SUPPORT_ISSUE)</option>
                  <option value="SALES_PROMOTION">مكافأة / عرض ترويجي واستقطاب (SALES_PROMOTION)</option>
                  <option value="PAYMENT_GRACE">مهلة سداد استثنائية مؤقتة (PAYMENT_GRACE)</option>
                  <option value="VIP_COURTESY">مجاملة عميل استراتيجي VIP (VIP_COURTESY)</option>
                  <option value="OTHER">أخرى (OTHER)</option>
                </select>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  ملاحظات وتفاصيل القرار الإداري:
                </label>
                <textarea
                  rows={2}
                  value={overrideNotes}
                  onChange={(e) => setOverrideNotes(e.target.value)}
                  placeholder="مثال: تم تمديد 7 أيام إضافية كتعويض عن بطء استجابة بوابة الدفع..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-white focus:border-indigo-500 outline-none resize-none"
                />
              </div>

              {/* Audit Trail Immutable Ledger Notice */}
              <div className="p-3.5 rounded-2xl bg-indigo-950/40 border border-indigo-500/30 text-[11px] text-indigo-200 leading-relaxed flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                <span>
                  <strong>سجل مالي رقابي غير قابل للتعديل:</strong> سيتم تدوين قيد تسوية إدارية <code className="font-mono text-amber-300">ADJUSTMENT</code> بقيمة <strong>0.00 ر.س</strong> تلقائياً في السجل المالي لتوثيق هذا القرار مع اسم المشرف والتاريخ.
                </span>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end space-x-3 rtl:space-x-reverse pt-2">
                <button
                  type="button"
                  onClick={() => setIsOverrideModalOpen(false)}
                  disabled={isSubmittingOverride}
                  className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingOverride}
                  className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 to-indigo-600 hover:from-indigo-400 hover:to-indigo-500 text-white text-xs font-bold shadow-lg shadow-indigo-500/25 transition flex items-center space-x-2 rtl:space-x-reverse disabled:opacity-50"
                >
                  {isSubmittingOverride ? (
                    <span>جاري التمديد وتدوين القيد...</span>
                  ) : (
                    <>
                      <CalendarPlus className="w-4 h-4" />
                      <span>تأكيد ومنح الأيام الإضافية ⚡</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 🔔 Send Notification Modal */}
      <SendNotificationModal
        isOpen={notificationModalData.isOpen}
        onClose={() => setNotificationModalData((prev) => ({ ...prev, isOpen: false }))}
        targetType={notificationModalData.targetType}
        targetName={notificationModalData.targetName}
        targetId={notificationModalData.targetId}
        onSuccess={(notif) => {
          setNotifHistory((prev) => [notif, ...prev]);
        }}
      />

      {/* 💵 Manual Store Subscription Activation (Cash / Bank Transfer) Modal */}
      <ManualSubscriptionModal
        isOpen={isManualSubModalOpen}
        onClose={() => {
          setIsManualSubModalOpen(false);
          setSelectedStoreForManualSub(null);
        }}
        stores={stores}
        preSelectedStoreId={selectedStoreForManualSub?.id}
        onSuccess={(updatedStore, invoice) => {
          setStores((prev) => prev.map((s) => (s.id === updatedStore.id ? updatedStore : s)));
          if (selectedStoreForFinancials && selectedStoreForFinancials.id === updatedStore.id) {
            setSelectedStoreForFinancials(updatedStore);
          }
          if (invoice) {
            setAllInvoices((prev) => ({
              ...prev,
              [updatedStore.id]: [invoice, ...(prev[updatedStore.id] || [])],
            }));
          }
          confetti({ particleCount: 70, spread: 60, origin: { y: 0.7 } });
        }}
      />

      {/* 🎫 Quick Store Loyalty QR Poster & Stand Preview */}
      {qrPosterStore && (
        <LoyaltyQrPosterModal
          isOpen={Boolean(qrPosterStore)}
          onClose={() => setQrPosterStore(null)}
          store={qrPosterStore}
          customerUrl={
            qrPosterStore.custom_domain
              ? `https://${qrPosterStore.custom_domain.replace(/^https?:\/\//, '').replace(/\/$/, '')}/`
              : `${typeof window !== 'undefined' ? window.location.origin : ''}/${qrPosterStore.slug}`
          }
        />
      )}

      </div>
    </div>
  );
};
