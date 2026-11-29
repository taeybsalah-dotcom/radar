import React, { useState } from 'react';
import { Store, Customer } from '../types';
import { LoyaltyService } from '../lib/supabase';
import {
  Phone,
  User,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';
import confetti from 'canvas-confetti';

interface CustomerLoginGateProps {
  store: Store;
  onAuthenticated: (customer: Customer) => void;
  onClose?: () => void;
  initialPhone?: string;
  initialName?: string;
  requireName?: boolean;
  contextHint?: string;
  submitLabel?: string;
}

function normalizeArabicDigits(str: string): string {
  const arabicNumerals = '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹';
  return str.replace(/[٠-٩۰۱۲۳۴۵۶۷۸۹]/g, (d) => (arabicNumerals.indexOf(d) % 10).toString());
}

export const CustomerLoginGate: React.FC<CustomerLoginGateProps> = ({
  store,
  onAuthenticated,
  onClose,
  initialPhone = '',
  initialName = '',
  requireName = true,
  contextHint,
  submitLabel,
}) => {
  const [phone, setPhone] = useState(initialPhone);
  const [name, setName] = useState(initialName);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Derive welcome gift configuration aligned with store loyalty mode
  const walletCfg = store.fulfillment_settings?.wallet_pass_config;
  const isStampsMode = walletCfg?.loyalty_mode === 'stamps';
  const stampsRewardTitle = walletCfg?.stamps_reward_title?.trim() || 'هدية بطاقة الأختام المجانية';
  const giftType = store.welcome_gift_type || 'POINTS';
  const welcomePoints = store.welcome_points ?? 50;
  const welcomeOfferTitle = store.welcome_offer_title?.trim() || 'عرض وتجربة ترحيبية مجانية';

  // تسجيل/دخول فوري بالاسم ورقم الجوال بدون رمز تحقق (OTP)
  const handleDirectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const cleanPhone = normalizeArabicDigits(phone).replace(/[^\d+]/g, '');

    if (requireName && !trimmedName) {
      setErrorMessage('يرجى إدخال اسمك الكريم للمتابعة');
      return;
    }

    if (!cleanPhone || cleanPhone.replace(/\D/g, '').length < 9) {
      setErrorMessage('يرجى إدخال رقم جوال صحيح (مثال: 05XXXXXXXX)');
      return;
    }

    setLoading(true);
    setErrorMessage(null);

    try {
      const finalCustomer = await LoyaltyService.registerCustomer(
        store.id,
        cleanPhone,
        trimmedName
      );

      LoyaltyService.saveCustomerProfile(
        store.id,
        { name: finalCustomer.name || trimmedName, phone: finalCustomer.phone },
        store.slug
      );

      confetti({
        particleCount: 75,
        spread: 60,
        origin: { y: 0.6 },
        colors: [store.secondary_color || '#d4af37', '#10B981', '#FFFFFF'],
      });

      onAuthenticated(finalCustomer);
    } catch (err: any) {
      setErrorMessage(err.message || 'تعذر تفعيل الحساب والبطاقة حالياً، حاول مرة أخرى');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto animate-fade-in relative">
      <div
        className="glass-card rounded-[2.5rem] p-6 sm:p-8 border bg-slate-900/95 shadow-2xl relative overflow-hidden backdrop-blur-2xl"
        style={{
          borderColor: `${store.secondary_color || '#d4af37'}30`,
        }}
      >
        {/* Glow Effects */}
        <div
          className="absolute top-0 right-0 w-48 h-48 rounded-full blur-3xl pointer-events-none opacity-20"
          style={{ backgroundColor: store.secondary_color || '#d4af37' }}
        />
        <div
          className="absolute bottom-0 left-0 w-48 h-48 rounded-full blur-3xl pointer-events-none opacity-15"
          style={{ backgroundColor: store.primary_color || '#0F172A' }}
        />

        {/* Close Button if onClose provided */}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 left-4 p-2 rounded-xl bg-slate-800/80 text-slate-400 hover:text-white transition z-10"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        {/* Brand Header */}
        <div className="text-center space-y-3 pb-5 border-b border-slate-800/80 relative">
          {store.logo_url ? (
            <img
              src={store.logo_url}
              alt={store.name}
              className="w-14 h-14 rounded-full object-cover border-2 shadow-xl bg-slate-950 mx-auto"
              style={{ borderColor: `${store.secondary_color || '#d4af37'}50` }}
            />
          ) : (
            <div
              className="w-14 h-14 rounded-full border-2 flex items-center justify-center text-2xl mx-auto shadow-lg font-black"
              style={{
                backgroundColor: `${store.secondary_color || '#d4af37'}15`,
                borderColor: `${store.secondary_color || '#d4af37'}40`,
                color: store.secondary_color || '#d4af37',
              }}
            >
              👑
            </div>
          )}

          <div>
            <h2 className="text-xl font-black text-white tracking-tight">
              {store.name}
            </h2>
            <p className="text-xs text-slate-400 font-medium mt-0.5 leading-relaxed">
              {contextHint || 'تسجيل فوري وربط بطاقة الولاء'}
            </p>
          </div>

          <div className="inline-flex items-center space-x-1.5 rtl:space-x-reverse px-3.5 py-1 rounded-full bg-slate-950 border border-slate-800 text-[11px] text-slate-300">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>دخول فوري بدون رمز تحقق ⚡</span>
          </div>
        </div>

        {/* Error Alert */}
        {errorMessage && (
          <div className="mt-4 p-3 rounded-2xl bg-rose-950/80 border border-rose-500/50 text-rose-200 text-xs font-semibold animate-shake flex items-start space-x-2.5 rtl:space-x-reverse leading-relaxed">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Direct Instant Entry Form */}
        <form onSubmit={handleDirectSubmit} className="mt-5 space-y-4">
          {/* Welcome Perk Banner */}
          <div
            className="p-3.5 rounded-2xl border flex items-center space-x-3 rtl:space-x-reverse"
            style={{
              backgroundColor: `${store.secondary_color || '#d4af37'}10`,
              borderColor: `${store.secondary_color || '#d4af37'}25`,
            }}
          >
            <div
              className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 text-lg shadow-sm"
              style={{
                backgroundColor: `${store.secondary_color || '#d4af37'}20`,
                borderColor: `${store.secondary_color || '#d4af37'}40`,
              }}
            >
              🎁
            </div>
            <div className="text-xs">
              {giftType === 'OFFER' ? (
                <p className="text-slate-300">
                  احصل فوراً على: <strong className="font-bold" style={{ color: store.secondary_color || '#d4af37' }}>"{welcomeOfferTitle}"</strong>!
                </p>
              ) : isStampsMode ? (
                <p className="text-slate-300">
                  اجمع أختام زياراتك لدى <strong className="font-bold text-white">{store.name}</strong> واحصل على <strong className="font-bold" style={{ color: store.secondary_color || '#d4af37' }}>{stampsRewardTitle}</strong>!
                </p>
              ) : giftType === 'POINTS' ? (
                <p className="text-slate-300">
                  احصل فوراً على <strong className="font-mono font-bold" style={{ color: store.secondary_color || '#d4af37' }}>+{welcomePoints} نقطة ولاء</strong> كهدية ترحيبية مجانية!
                </p>
              ) : (
                <p className="text-slate-300">
                  فعّل بطاقة عضويتك الرقمية واحفظ أختامك وطلباتك بضغطة واحدة!
                </p>
              )}
            </div>
          </div>

          {/* Phone Input (Primary for instant card & wallet pass binding) */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-200 block text-right">
              رقم الجوال:
            </label>
            <div className="relative">
              <input
                type="tel"
                autoComplete="tel"
                inputMode="numeric"
                placeholder="05xxxxxxxx"
                value={phone}
                onChange={(e) => {
                  const normalized = normalizeArabicDigits(e.target.value);
                  setPhone(normalized);
                }}
                dir="ltr"
                className="w-full bg-slate-950 border-2 border-slate-800 focus:border-amber-400 rounded-2xl px-4 py-3 text-base font-bold text-white font-mono outline-none text-center tracking-wider transition"
                autoFocus={!requireName}
                required
              />
              <Phone className="w-4 h-4 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
            </div>
          </div>

          {/* Name Input */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-200 block text-right">
              {requireName ? 'الاسم الكريم:' : 'الاسم الكريم (اختياري):'}
            </label>
            <div className="relative">
              <input
                type="text"
                placeholder="مثال: عبد العزيز، سارة..."
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-slate-950 border-2 border-slate-800 focus:border-amber-400 rounded-2xl px-4 py-3 text-sm font-bold text-white outline-none transition"
                autoFocus={requireName}
                required={requireName}
              />
              <User className="w-4 h-4 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            style={{
              backgroundColor: store.secondary_color || '#d4af37',
              color: '#000000',
            }}
            className="w-full py-3.5 rounded-2xl font-black text-sm flex items-center justify-center space-x-2 rtl:space-x-reverse shadow-lg transition hover:brightness-110 disabled:opacity-50 mt-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{loading ? 'جاري تفعيل البطاقة...' : (submitLabel || 'دخول وتفعيل بطاقتي ⚡')}</span>
            <ArrowRight className="w-4 h-4 rtl:rotate-180" />
          </button>
        </form>
      </div>
    </div>
  );
};
