import React, { useState, useEffect } from 'react';
import { Store, StoreStaff, StoreBranch, getStoreActiveModules } from '../types';
import { LoyaltyService, cleanBranchUUID } from '../lib/supabase';
import { LoyaltyEvents } from '../lib/events';
import { useAuth } from '../context/AuthContext';
import { ensureAudioUnlocked } from '../lib/sound';
import { getActiveTenantConfig } from '../config/tenant';
import {
  ShieldCheck,
  Lock,
  Phone,
  KeyRound,
  Sparkles,
  AlertCircle,
  CheckCircle2,
  Send,
  User,
  Eye,
  EyeOff,
  ArrowRight,
  HelpCircle,
  RefreshCw,
  Building2,
} from 'lucide-react';
import confetti from 'canvas-confetti';

interface StaffLoginGateProps {
  store: Store;
  requiredRole: 'admin' | 'cashier';
  onAuthenticated: (staff: StoreStaff) => void;
  scannerOnlyMode?: boolean;
}

export const StaffLoginGate: React.FC<StaffLoginGateProps> = ({
  store,
  requiredRole,
  onAuthenticated,
  scannerOnlyMode,
}) => {
  const isScannerMode = Boolean(scannerOnlyMode) || !getStoreActiveModules(store).pos;
  const { login: authLogin } = useAuth();

  // Mode: 'LOGIN' | 'FORGOT_PIN'
  const [mode, setMode] = useState<'LOGIN' | 'FORGOT_PIN'>('LOGIN');
  const activeTenant = getActiveTenantConfig();

  // Branch Selection State
  const [branches, setBranches] = useState<StoreBranch[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [loadingBranches, setLoadingBranches] = useState(false);

  useEffect(() => {
    if (store?.id) {
      setLoadingBranches(true);
      LoyaltyService.getStoreBranches(store.id)
        .then((brs) => {
          if (Array.isArray(brs) && brs.length > 0) {
            setBranches(brs);
            const rawSavedBranch =
              localStorage.getItem(`radar_pos_active_branch_${store.id}`) ||
              (store.slug ? localStorage.getItem(`radar_pos_active_branch_${store.slug}`) : null);
            const savedBranch = cleanBranchUUID(rawSavedBranch) || rawSavedBranch;
            if (savedBranch && brs.some((b) => b.id === savedBranch)) {
              setSelectedBranchId(savedBranch);
            } else {
              const main = brs.find((b) => b.is_main) || brs[0];
              setSelectedBranchId(cleanBranchUUID(main.id) || main.id);
            }
          }
        })
        .catch((err) => console.warn('Failed to load branches in StaffLoginGate', err))
        .finally(() => setLoadingBranches(false));
    }
  }, [store?.id, store?.slug]);

  // Form Inputs
  const [phone, setPhone] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [showPin, setShowPin] = useState(false);

  // Recovery Inputs
  const [recoveryPhone, setRecoveryPhone] = useState('');

  // UI States
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Helper to normalize Arabic digits
  const cleanDigits = (val: string) => {
    const arabicNumerals = '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹';
    return val
      .trim()
      .replace(/[٠-٩۰۱۲۳۴۵۶۷۸۹]/g, (d) => (arabicNumerals.indexOf(d) % 10).toString());
  };

  // 1️⃣ تسجيل الدخول المباشر برقم الجوال والرقم السري (Direct PIN Login)
  const handleDirectLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const normPhone = cleanDigits(phone);
    const normPin = cleanDigits(pinCode);

    if (!normPhone) {
      setErrorMessage('يرجى إدخال رقم الجوال المسجل');
      return;
    }
    if (!normPin) {
      setErrorMessage('يرجى إدخال الرقم السري (PIN Code)');
      return;
    }

    setLoading(true);
    setErrorMessage(null);

    // Warm-up and unlock audio on interaction
    try {
      ensureAudioUnlocked();
    } catch {}

    // Verify branch selection for cashier
    if (requiredRole === 'cashier' && branches.length > 0 && !selectedBranchId) {
      setErrorMessage('يرجى تحديد الفرع الذي ستبدأ العمل فيه اليوم');
      setLoading(false);
      return;
    }

    try {
      const authRes = await LoyaltyService.verifyStaffPin(
        normPhone,
        normPin,
        store.id,
        store.slug,
        requiredRole
      );

      if (!authRes.success || !authRes.staff) {
        setErrorMessage(
          authRes.message || '❌ رقم الجوال أو الرقم السري (PIN) غير صحيح! يرجى التأكد وإعادة المحاولة.'
        );
        return;
      }

      const staff = authRes.staff;

      // 🏢 التحقق الصارم من صلاحية الكاشير للفرع المحدد
      if (requiredRole === 'cashier' && branches.length > 0 && selectedBranchId) {
        if (staff.role !== 'admin') {
          const assigned = Array.isArray(staff.assigned_branch_ids) ? staff.assigned_branch_ids : [];
          const isAllowed = assigned.includes(selectedBranchId) || staff.branch_id === selectedBranchId;
          if (!isAllowed) {
            const targetBranch = branches.find((b) => b.id === selectedBranchId);
            setErrorMessage(
              `❌ عفواً، حسابك غير مسجل للعمل في فرع (${targetBranch?.name || 'المحدد'}). يرجى اختيار الفرع المخصص لك أو مراجعة إدارة المتجر.`
            );
            return;
          }
        }

        // تثبيت الفرع المعتمد لجلسة الكاشير الحالية
        const cleanSelected = cleanBranchUUID(selectedBranchId) || selectedBranchId;
        staff.branch_id = cleanSelected;
        try {
          if (cleanSelected) {
            localStorage.setItem(`radar_pos_active_branch_${store.id}`, cleanSelected);
            if (store.slug) {
              localStorage.setItem(`radar_pos_active_branch_${store.slug}`, cleanSelected);
            }
          }
        } catch {}
      }

      // 🛡️ تنظيف الجلسة السابقة لنفس البوابة فقط (عدم مسح جلسة المدير عند دخول الكاشير على نفس الجوال والعكس)
      const targetBucket: 'admin' | 'cashier' = staff.role === 'admin' ? 'admin' : 'cashier';
      LoyaltyService.clearStaffSession(store.id, targetBucket, store.slug);
      try {
        localStorage.removeItem('radar_unified_auth_user');
        localStorage.removeItem(`radar_stoken_${store.id}_${targetBucket}`);
        if (store.slug) {
          localStorage.removeItem(`radar_session_${store.slug}_${targetBucket}`);
          localStorage.removeItem(`radar_stoken_${store.slug}_${targetBucket}`);
        }
      } catch {}

      // تسجيل دخول ناجح للمتجر والفرع المعتمد حصراً
      LoyaltyService.saveStaffSession(store.id, staff, store.slug);
      LoyaltyService.saveStaffToken(store.id, staff.role, authRes.session_token, store.slug);
      authLogin(staff.role === 'admin' ? 'merchant' : 'cashier', {
        id: staff.id,
        storeId: store.id,
        storeSlug: store.slug,
        name: staff.name,
        phone: staff.phone,
      });

      confetti({
        particleCount: 80,
        spread: 70,
        origin: { y: 0.6 },
      });
      onAuthenticated(staff);
    } catch (err: any) {
      setErrorMessage(err.message || 'حدث خطأ أثناء تسجيل الدخول');
    } finally {
      setLoading(false);
    }
  };

  // 2️⃣ فتح تواصل واتساب موثق مع دعم الوكالة أو مدير المتجر لاستعادة الـ PIN بأمان
  const formatIntlPhone = (raw: string) => {
    const digits = cleanDigits(raw).replace(/\D/g, '');
    if (!digits) return '';
    const trimmed = digits.startsWith('0') ? digits.substring(1) : digits;
    return trimmed.startsWith('966') ? trimmed : `966${trimmed}`;
  };

  const handleOpenAgencySupportRecovery = (e: React.FormEvent) => {
    e.preventDefault();
    const normPhone = cleanDigits(recoveryPhone);
    if (!normPhone) {
      setErrorMessage('يرجى إدخال رقم الجوال المسجل لتأكيد طلب الاستعادة');
      return;
    }
    const supportNumber = formatIntlPhone(activeTenant.supportWhatsapp || activeTenant.supportPhone || '');
    if (!supportNumber) {
      setErrorMessage('يرجى التواصل مع إدارة المنصة لإعادة تعيين الرمز السري للمدير.');
      return;
    }
    const msg = `مرحباً فريق الدعم الفني في ${activeTenant.brandName}%0Aأطلب إعادة تعيين الرمز السري (PIN) لإدارة متجر: *${store.name}* (${store.slug || store.id})%0Aرقم الجوال المسجل: ${normPhone}`;
    window.open(`https://wa.me/${supportNumber}?text=${msg}`, '_blank');
    setSuccessMessage(`تم فتح محادثة الدعم الفني الموثق (${activeTenant.brandName}) لإعادة تعيين رمز المدير بأمان.`);
  };

  return (
    <div className="max-w-md mx-auto my-12 animate-fade-in">
      <div className="glass-card rounded-[2.5rem] p-8 border-2 border-slate-800 bg-slate-900/95 shadow-2xl relative overflow-hidden backdrop-blur-2xl">
        
        {/* Decorative Ambient Background */}
        <div className="absolute top-0 right-0 w-48 h-48 bg-amber-500/10 rounded-full blur-3xl pointer-events-none"></div>
        <div className="absolute bottom-0 left-0 w-48 h-48 bg-blue-500/10 rounded-full blur-3xl pointer-events-none"></div>

        {/* Header Branding */}
        <div className="text-center space-y-3 pb-6 border-b border-slate-800 relative">
          {store.logo_url ? (
            <div className="mx-auto w-20 h-20 rounded-full p-1 bg-slate-950 border-2 border-amber-500/40 shadow-xl shadow-amber-500/10 flex items-center justify-center overflow-hidden">
              <img
                src={store.logo_url}
                alt={store.name}
                className="w-full h-full object-cover rounded-full"
              />
            </div>
          ) : (
            <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-slate-800 to-slate-900 border-2 border-amber-500/40 flex items-center justify-center text-3xl mx-auto shadow-xl shadow-amber-500/10">
              {requiredRole === 'admin' ? '💼' : isScannerMode ? '📷' : '⚡'}
            </div>
          )}

          <div>
            <h2 className="text-xl font-black text-white">
              {requiredRole === 'admin'
                ? 'بوابة مدير المتجر'
                : isScannerMode
                ? 'بوابة ماسح الولاء والمكافآت'
                : 'شاشة كاشير نقطة البيع'}
            </h2>
            <p className="text-xs text-amber-400 font-bold mt-1">متجر: {store.name}</p>
          </div>

          <div className="inline-flex items-center space-x-1.5 rtl:space-x-reverse px-3 py-1 rounded-full bg-slate-950 border border-slate-800 text-[11px] text-slate-300 font-mono">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>تسجيل دخول فوري وآمن بالرقم السري (PIN)</span>
          </div>
        </div>

        {/* Error Alert */}
        {errorMessage && (
          <div className="mt-5 p-4 rounded-2xl bg-rose-950/80 border border-rose-500/50 text-rose-200 text-xs font-semibold animate-shake flex items-start space-x-2.5 rtl:space-x-reverse leading-relaxed shadow-lg">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Success Alert */}
        {successMessage && (
          <div className="mt-5 p-4 rounded-2xl bg-emerald-950/80 border border-emerald-500/50 text-emerald-200 text-xs font-semibold flex items-start space-x-2.5 rtl:space-x-reverse leading-relaxed shadow-lg">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>{successMessage}</span>
          </div>
        )}

        {/* ======================================================== */}
        {/* 🚀 MODE 1: DIRECT LOGIN (Phone + PIN)                    */}
        {/* ======================================================== */}
        {mode === 'LOGIN' && (
          <form onSubmit={handleDirectLogin} className="mt-6 space-y-4">

            {/* 🏢 Branch Selection for Cashier Login */}
            {requiredRole === 'cashier' && branches.length > 0 && (
              <div className="space-y-1.5 animate-fade-in">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-amber-400" />
                    {isScannerMode ? 'الفرع الحالي لموظف مسح الولاء:' : 'الفرع المراد بدء الوردية فيه:'}
                  </label>
                  <span className="text-[10px] text-amber-400 font-bold bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full">
                    إجباري للتحقق 🔒
                  </span>
                </div>
                <div className="relative">
                  <select
                    value={selectedBranchId}
                    onChange={(e) => {
                      setSelectedBranchId(e.target.value);
                      setErrorMessage(null);
                    }}
                    className="w-full bg-slate-950 border-2 border-slate-800 focus:border-amber-400 rounded-2xl px-4 py-3 text-sm font-bold text-amber-300 outline-none transition cursor-pointer appearance-none shadow-inner"
                    required
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id} className="bg-slate-900 text-white font-bold py-1">
                        📍 {b.name} {b.is_main ? '(الفرع الرئيسي)' : ''}
                      </option>
                    ))}
                  </select>
                  <div className="absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400 text-xs">
                    ▼
                  </div>
                </div>
                <p className="text-[10px] text-slate-400 leading-normal">
                  * سيتم التحقق من أن حسابك مصرح له بالعمل في هذا الفرع حصراً.
                </p>
              </div>
            )}
            
            {/* Phone Number */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-300 block">
                رقم الجوال المسجل:
              </label>
              <div className="relative">
                <input
                  type="tel"
                  placeholder="05xxxxxxxx"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    setErrorMessage(null);
                  }}
                  dir="ltr"
                  className="w-full bg-slate-950 border-2 border-slate-800 focus:border-amber-400 rounded-2xl px-5 py-3 text-sm font-bold text-white font-mono outline-none text-center tracking-wider transition placeholder-slate-600"
                  autoFocus
                  required
                />
                <Phone className="w-4 h-4 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            {/* PIN Code / Password */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-300">
                  الرقم السري (PIN Code):
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setMode('FORGOT_PIN');
                    setRecoveryPhone(phone);
                    setErrorMessage(null);
                    setSuccessMessage(null);
                  }}
                  className="text-[11px] text-amber-400 hover:text-amber-300 hover:underline transition"
                >
                  نسيت الرقم السري؟ 🔑
                </button>
              </div>
              <div className="relative">
                <input
                  type={showPin ? 'text' : 'password'}
                  maxLength={8}
                  placeholder="••••"
                  value={pinCode}
                  onChange={(e) => {
                    setPinCode(e.target.value);
                    setErrorMessage(null);
                  }}
                  className="w-full bg-slate-950 border-2 border-slate-800 focus:border-amber-400 rounded-2xl px-5 py-3 text-lg font-black text-amber-400 font-mono outline-none text-center tracking-widest transition placeholder-slate-600"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPin(!showPin)}
                  className="text-slate-400 hover:text-slate-200 absolute left-4 top-1/2 -translate-y-1/2 transition"
                  title={showPin ? 'إخفاء الرمز' : 'إظهار الرمز'}
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-3.5 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-slate-950 font-black text-sm shadow-xl shadow-amber-500/20 transition flex items-center justify-center space-x-2 rtl:space-x-reverse disabled:opacity-50"
            >
              <span>{loading ? 'جاري التحقق والدخول...' : 'تسجيل الدخول للنظام 🚀'}</span>
              <ArrowRight className="w-4 h-4 rtl:rotate-180" />
            </button>

            <div className="pt-2 text-center">
              <span className="text-[11px] text-slate-500 font-mono">
                * بدون رسائل SMS أو كود تحقق، دخول فوري مباشر بالـ PIN.
              </span>
            </div>
          </form>
        )}

        {/* ======================================================== */}
        {/* 🔑 MODE 2: FORGOT PIN (VERIFIED RECOVERY CHANNEL)        */}
        {/* ======================================================== */}
        {mode === 'FORGOT_PIN' && (
          <div className="mt-6 space-y-5 animate-fade-in">
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2 text-right">
              <div className="flex items-center space-x-2 rtl:space-x-reverse text-amber-400 font-bold text-xs">
                <HelpCircle className="w-4 h-4" />
                <span>استعادة وتغيير الرقم السري بأمان</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {requiredRole === 'admin'
                  ? `لحماية صلاحيات المتجر وأرصدة العملاء، يتم التحقق وإعادة تعيين رمز المدير (PIN) مباشرة عبر الدعم الفني الموثق في (${activeTenant.brandName}).`
                  : isScannerMode
                  ? 'بصفتك موظف مسح الولاء، اطلب من مدير المتجر تعيين رمز PIN جديد لك من شاشة طاقم العمل.'
                  : 'بصفتك كاشير، اطلب من مدير المتجر تعيين رمز PIN جديد لك من شاشة طاقم العمل.'}
              </p>
            </div>

            {requiredRole === 'admin' ? (
              <form onSubmit={handleOpenAgencySupportRecovery} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-300 block text-right">
                    رقم جوال المدير المسجل:
                  </label>
                  <input
                    type="tel"
                    placeholder="05xxxxxxxx"
                    value={recoveryPhone}
                    onChange={(e) => setRecoveryPhone(e.target.value)}
                    dir="ltr"
                    className="w-full bg-slate-950 border-2 border-slate-800 focus:border-amber-400 rounded-2xl px-5 py-3 text-sm font-bold text-white font-mono outline-none text-center tracking-wider transition"
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs transition flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20"
                >
                  <Send className="w-4 h-4" />
                  <span>طلب استعادة الرمز عبر واتساب {activeTenant.brandName} 💬</span>
                </button>
              </form>
            ) : (
              <div className="space-y-3">
                <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 leading-relaxed text-right">
                  💡 <strong>{isScannerMode ? 'ملاحظة للموظف:' : 'ملاحظة للكاشير:'}</strong> يستطيع مدير المتجر تعيين رمز PIN جديد لك في ثوانٍ من داخل لوحة تحكم المتجر (قسم طاقم العمل والـ PIN).
                </div>
                {store.manager_contact && (
                  <button
                    type="button"
                    onClick={() => {
                      const intlMgr = formatIntlPhone(store.manager_contact || '');
                      const msg = `مرحباً مدير متجر ${store.name}، نسيت رمز الـ PIN الخاص بحسابي (${isScannerMode ? 'موظف ماسح الولاء' : 'الكاشير'})، يرجى إعادة تعيينه لي من لوحة التحكم.`;
                      window.open(`https://wa.me/${intlMgr}?text=${encodeURIComponent(msg)}`, '_blank');
                    }}
                    className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition"
                  >
                    <Send className="w-4 h-4" />
                    <span>مراسلة مدير المتجر عبر واتساب 💬</span>
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setMode('LOGIN');
                setErrorMessage(null);
                setSuccessMessage(null);
              }}
              className="w-full py-2.5 text-xs text-slate-400 hover:text-white transition text-center"
            >
              ⬅️ العودة لشاشة تسجيل الدخول
            </button>
          </div>
        )}

      </div>
    </div>
  );
};

export default StaffLoginGate;
