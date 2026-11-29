import React, { useEffect, useState } from 'react';
import {
  Bell,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  Copy,
  Gift,
  QrCode,
  Send,
  Shield,
  ShieldCheck,
  Smartphone,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Customer, CustomerWarrantyRecord, Store, StoreWalletPassConfig } from '../../types';
import {
  buildReferralShareUrl,
  buildReferralWhatsAppLink,
  CustomerReferralProfileResult,
  formatWarrantyDurationLabel,
  formatWarrantyRemaining,
  ReferralsAndWarrantyService,
} from '../../lib/referralsAndWarrantyService';
import { resolveLoyaltyUnit } from '../../lib/loyaltyCopy';

interface WarrantyDirectViewModalProps {
  warranty: CustomerWarrantyRecord | null;
  onClose: () => void;
  store: Store;
  walletConfig: StoreWalletPassConfig;
  safeAccentFill: string;
  safeAccentText: string;
  onSaveAppleWallet?: () => void;
  onSaveGoogleWallet?: () => void;
  onOpenReferrals?: () => void;
  onEnableNotifications?: () => void;
  notificationsEnabled?: boolean;
}

export const WarrantyDirectViewModal: React.FC<WarrantyDirectViewModalProps> = ({
  warranty,
  onClose,
  store,
  walletConfig,
  safeAccentFill,
  safeAccentText,
  onSaveAppleWallet,
  onSaveGoogleWallet,
  onOpenReferrals,
  onEnableNotifications,
  notificationsEnabled,
}) => {
  if (!warranty) return null;

  const remaining = formatWarrantyRemaining(warranty.end_date, warranty.status);
  const referralEnabled = Boolean(walletConfig.enable_customer_referrals);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in overflow-y-auto text-right"
      dir="rtl"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-w-md w-full rounded-3xl overflow-hidden bg-slate-900 border border-slate-700 shadow-2xl my-auto max-h-[92vh] overflow-y-auto relative"
      >
        <div className="h-2.5 w-full" style={{ backgroundColor: safeAccentFill }} />
        <button
          type="button"
          onClick={onClose}
          className="absolute top-5 left-5 p-2 rounded-xl bg-slate-800/80 text-slate-300 hover:text-white transition"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="p-6 space-y-5">
          {/* Header */}
          <div className="flex items-center gap-3">
            {store.logo_url ? (
              <img
                src={store.logo_url}
                alt={store.name}
                className="w-12 h-12 rounded-2xl object-cover border border-slate-700 bg-white shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                <ShieldCheck className="w-6 h-6" />
              </div>
            )}
            <div>
              <span className="text-[11px] font-bold text-slate-400 block">{store.name}</span>
              <h3 className="text-base font-black text-white">شهادة الضمان الرقمية المعتمدة 🛡️</h3>
            </div>
          </div>

          {/* Status Hero */}
          <div
            className={`p-4 rounded-2xl border flex items-center justify-between gap-3 ${
              remaining.isExpired
                ? 'bg-rose-500/10 border-rose-500/30'
                : 'bg-emerald-500/10 border-emerald-500/30'
            }`}
          >
            <div>
              <span
                className={`text-xs font-black block ${
                  remaining.isExpired ? 'text-rose-300' : 'text-emerald-300'
                }`}
              >
                {warranty.status === 'VOIDED'
                  ? 'الضمان ملغى ❌'
                  : remaining.isExpired
                  ? 'انتهت مدة الضمان ⏳'
                  : 'الضمان ساري ومعتمد ✓'}
              </span>
              <span className="text-[11px] text-slate-300 font-bold mt-0.5 block">
                {remaining.label}
              </span>
            </div>
            <span className="font-mono text-xs font-black px-3 py-1.5 rounded-xl bg-slate-950 text-amber-400 border border-slate-800">
              {warranty.warranty_code}
            </span>
          </div>

          {/* Certificate Details */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5 text-xs">
            <div className="pb-2 border-b border-slate-800">
              <span className="text-[10px] text-slate-400 block">الخدمة / الباقة:</span>
              <strong className="text-sm font-black text-white">{warranty.service_title}</strong>
            </div>

            {warranty.customer_name && (
              <div className="flex justify-between">
                <span className="text-slate-400">باسم العميل:</span>
                <span className="font-bold text-white">{warranty.customer_name}</span>
              </div>
            )}

            {warranty.item_details && (
              <div className="flex justify-between items-center gap-2">
                <span className="text-slate-400 flex items-center gap-1">
                  <Car className="w-3.5 h-3.5" />
                  <span>{warranty.item_label}:</span>
                </span>
                <span className="font-bold text-white">{warranty.item_details}</span>
              </div>
            )}

            <div className="flex justify-between">
              <span className="text-slate-400">مدة الضمان:</span>
              <span className="font-bold text-white">
                {formatWarrantyDurationLabel(warranty.duration_months)}
              </span>
            </div>

            <div className="flex justify-between">
              <span className="text-slate-400">تاريخ البداية:</span>
              <span className="font-mono text-slate-200">{warranty.start_date}</span>
            </div>

            <div className="flex justify-between">
              <span className="text-slate-400">تاريخ الانتهاء:</span>
              <span className="font-mono font-black text-emerald-400">{warranty.end_date}</span>
            </div>

            {warranty.invoice_number && (
              <div className="flex justify-between">
                <span className="text-slate-400">رقم الفاتورة:</span>
                <span className="font-mono text-slate-200">{warranty.invoice_number}</span>
              </div>
            )}

            {warranty.next_maintenance_date && (
              <div className="flex justify-between pt-1.5 border-t border-slate-800">
                <span className="text-sky-300 flex items-center gap-1 font-bold">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>الصيانة الدورية القادمة:</span>
                </span>
                <span className="font-mono font-black text-sky-400">{warranty.next_maintenance_date}</span>
              </div>
            )}
          </div>

          {/* QR Verification */}
          <div className="p-4 rounded-2xl bg-white flex items-center gap-4 text-slate-900">
            <QRCodeSVG value={warranty.warranty_code} size={84} level="M" className="shrink-0" />
            <div className="text-xs space-y-1">
              <strong className="font-black block">باركود التحقق والصيانة</strong>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                أبرز هذا الباركود عند زيارتك للفرع للتحقق من سريان الضمان وتوثيق الصيانة الدورية.
              </p>
            </div>
          </div>

          {/* Maintenance Logs */}
          {Array.isArray(warranty.maintenance_logs) && warranty.maintenance_logs.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1.5">
              <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1">
                <Wrench className="w-3.5 h-3.5" />
                <span>سجل الصيانات الموثقة ({warranty.maintenance_logs.length})</span>
              </span>
              {warranty.maintenance_logs.map((m, idx) => (
                <div key={idx} className="text-[11px] text-slate-200 flex items-center justify-between gap-2">
                  <span>✓ {m.notes}</span>
                  <span className="font-mono text-[10px] text-slate-500">{m.date}</span>
                </div>
              ))}
            </div>
          )}

          {warranty.terms_text && (
            <p className="text-[10px] text-slate-400 leading-relaxed bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
              <strong>شروط الضمان:</strong> {warranty.terms_text}
            </p>
          )}

          {/* Wallet & Notifications Retention Actions */}
          <div className="space-y-2 pt-1">
            {(onSaveAppleWallet || onSaveGoogleWallet) && (
              <div className="grid grid-cols-2 gap-2">
                {onSaveAppleWallet && (
                  <button
                    type="button"
                    onClick={onSaveAppleWallet}
                    className="py-2.5 px-3 rounded-xl bg-black hover:bg-neutral-900 text-white font-black text-[11px] border border-slate-700 flex items-center justify-center gap-1.5"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>حفظ بـ Apple Wallet</span>
                  </button>
                )}
                {onSaveGoogleWallet && (
                  <button
                    type="button"
                    onClick={onSaveGoogleWallet}
                    className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-black text-[11px] border border-slate-700 flex items-center justify-center gap-1.5"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>حفظ بـ Google Wallet</span>
                  </button>
                )}
              </div>
            )}

            {!notificationsEnabled && onEnableNotifications && (
              <button
                type="button"
                onClick={onEnableNotifications}
                className="w-full py-2.5 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 font-bold text-xs flex items-center justify-center gap-1.5 transition"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>تفعيل تنبيهات مواعيد الصيانة الدورية والضمان 🔔</span>
              </button>
            )}

            {referralEnabled && onOpenReferrals && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenReferrals();
                }}
                style={{ backgroundColor: `${safeAccentFill}20`, borderColor: `${safeAccentFill}45`, color: safeAccentText }}
                className="w-full py-2.5 px-3 rounded-xl border font-black text-xs flex items-center justify-center gap-1.5 transition"
              >
                <Gift className="w-3.5 h-3.5" />
                <span>راضي عن شغلنا؟ رشّح صديقك واحصل على مكافأة 🎁</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

interface CustomerWarrantiesListCardProps {
  warranties: CustomerWarrantyRecord[];
  isDarkTheme: boolean;
  onSelectWarranty: (w: CustomerWarrantyRecord) => void;
}

export const CustomerWarrantiesListCard: React.FC<CustomerWarrantiesListCardProps> = ({
  warranties,
  isDarkTheme,
  onSelectWarranty,
}) => {
  if (!warranties || warranties.length === 0) return null;

  return (
    <div
      className={`p-4 rounded-3xl border space-y-3 shadow-lg ${
        isDarkTheme
          ? 'bg-slate-900/90 border-emerald-500/30'
          : 'bg-white border-emerald-200 shadow-sm'
      }`}
    >
      <div className="flex items-center justify-between">
        <h4 className={`text-xs sm:text-sm font-black flex items-center gap-2 ${isDarkTheme ? 'text-white' : 'text-slate-900'}`}>
          <ShieldCheck className="w-4 h-4 text-emerald-500" />
          <span>بطاقات الضمان المعتمدة ({warranties.length})</span>
        </h4>
        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
          موثقة رقمياً 🛡️
        </span>
      </div>

      <div className="space-y-2">
        {warranties.map((w) => {
          const rem = formatWarrantyRemaining(w.end_date, w.status);
          return (
            <button
              key={w.id}
              type="button"
              onClick={() => onSelectWarranty(w)}
              className={`w-full text-right p-3 rounded-2xl border transition flex items-center justify-between gap-3 ${
                isDarkTheme
                  ? 'bg-slate-950/80 border-slate-800 hover:border-emerald-500/50'
                  : 'bg-slate-50 border-slate-200 hover:border-emerald-400'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-mono text-[10px] font-black text-amber-500">{w.warranty_code}</span>
                  <span
                    className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                      rem.isExpired ? 'bg-rose-500/15 text-rose-400' : 'bg-emerald-500/15 text-emerald-500'
                    }`}
                  >
                    {rem.label}
                  </span>
                </div>
                <strong className={`text-xs font-black block truncate mt-0.5 ${isDarkTheme ? 'text-white' : 'text-slate-900'}`}>
                  {w.service_title}
                </strong>
                {w.item_details && (
                  <span className="text-[10px] text-slate-400 block truncate">{w.item_details}</span>
                )}
              </div>
              <span className="text-[11px] font-black text-emerald-500 shrink-0">عرض الشهادة ←</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

interface CustomerReferralShareCardProps {
  store: Store;
  customer: Customer | null;
  walletConfig: StoreWalletPassConfig;
  isDarkTheme: boolean;
  safeAccentFill: string;
  safeAccentFillContrast: string;
  safeAccentText: string;
  onRequireLogin: () => void;
}

export const CustomerReferralShareCard: React.FC<CustomerReferralShareCardProps> = ({
  store,
  customer,
  walletConfig,
  isDarkTheme,
  safeAccentFill,
  safeAccentFillContrast,
  safeAccentText,
  onRequireLogin,
}) => {
  const [profile, setProfile] = useState<CustomerReferralProfileResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);

  const unitCopy = resolveLoyaltyUnit(walletConfig.loyalty_mode);
  const rewardAmount = Math.max(
    1,
    Number(walletConfig.referral_referrer_reward_amount || (unitCopy.isStamps ? 1 : 50))
  );
  const friendGift = walletConfig.referral_friend_gift_enabled
    ? (walletConfig.referral_friend_gift_title || '').trim()
    : '';

  useEffect(() => {
    if (!walletConfig.enable_customer_referrals || !customer?.phone || customer.id === 'guest') {
      setProfile(null);
      return;
    }
    let active = true;
    setLoading(true);
    ReferralsAndWarrantyService.getOrCreateCustomerReferralProfile(store.id, customer.phone)
      .then((res) => {
        if (active) setProfile(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [store.id, customer?.phone, customer?.id, walletConfig.enable_customer_referrals]);

  if (!walletConfig.enable_customer_referrals) return null;

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://myradar.sarl';
  const shareUrl = profile?.referral_code
    ? buildReferralShareUrl(origin, store.slug, profile.referral_code)
    : '';

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return (
    <div
      className={`p-4 rounded-3xl border space-y-3 shadow-lg ${
        isDarkTheme
          ? 'bg-gradient-to-br from-amber-500/10 via-slate-900/95 to-slate-950 border-amber-500/30'
          : 'bg-gradient-to-br from-amber-50/90 via-white to-white border-amber-200 shadow-sm'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-500 shrink-0">
            <UserPlus className="w-5 h-5" />
          </div>
          <div>
            <h4 className={`text-xs sm:text-sm font-black ${isDarkTheme ? 'text-white' : 'text-slate-900'}`}>
              عميل من طرفي • ادعُ صديقاً واربح {unitCopy.formatDelta(rewardAmount)} 🎁
            </h4>
            <p className={`text-[11px] leading-relaxed ${isDarkTheme ? 'text-slate-400' : 'text-slate-600'}`}>
              {friendGift
                ? `يحصل صديقك على (${friendGift}) وتكسب أنت فور أول زيارة له!`
                : 'شارك رابطك أو باركود دعوتك، وفور أول زيارة لصديقك تُضاف مكافأتك تلقائياً.'}
            </p>
          </div>
        </div>
      </div>

      {!customer || customer.id === 'guest' ? (
        <button
          type="button"
          onClick={onRequireLogin}
          style={{ backgroundColor: safeAccentFill, color: safeAccentFillContrast }}
          className={`w-full py-2.5 rounded-xl font-black text-xs transition ${
            safeAccentFillContrast === '#FFFFFF' ? 'keep-white' : ''
          }`}
        >
          سجّل برقم جوالك للحصول على رابط وباركود الدعوة 📲
        </button>
      ) : loading && !profile ? (
        <div className="py-3 text-center text-xs text-slate-400">جاري تجهيز كود دعوتك...</div>
      ) : profile ? (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className={`p-2 rounded-xl border ${isDarkTheme ? 'bg-slate-950/80 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
              <span className="text-[10px] text-slate-400 block">كودك</span>
              <strong className="font-mono font-black text-amber-500">{profile.referral_code}</strong>
            </div>
            <div className={`p-2 rounded-xl border ${isDarkTheme ? 'bg-slate-950/80 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
              <span className="text-[10px] text-slate-400 block">أصدقاء زاروا</span>
              <strong className="font-mono font-black text-emerald-500">{profile.stats.completed}</strong>
            </div>
            <div className={`p-2 rounded-xl border ${isDarkTheme ? 'bg-slate-950/80 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
              <span className="text-[10px] text-slate-400 block">بانتظار الزيارة</span>
              <strong className="font-mono font-black" style={{ color: safeAccentText }}>{profile.stats.pending}</strong>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <a
              href={buildReferralWhatsAppLink({
                storeName: store.name,
                storeSlug: store.slug,
                origin,
                referrerName: customer.name,
                referralCode: profile.referral_code,
                friendGiftTitle: friendGift || null,
                customMessage: walletConfig.referral_share_message,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="sm:col-span-1 py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 transition"
            >
              <Send className="w-3.5 h-3.5" />
              <span>مشاركة واتساب</span>
            </a>

            <button
              type="button"
              onClick={handleCopy}
              className={`py-2.5 px-3 rounded-xl border font-bold text-xs flex items-center justify-center gap-1.5 transition ${
                isDarkTheme
                  ? 'bg-slate-950 border-slate-800 text-slate-200 hover:border-slate-700'
                  : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
              }`}
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'تم النسخ ✓' : 'نسخ الرابط'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              className={`py-2.5 px-3 rounded-xl border font-bold text-xs flex items-center justify-center gap-1.5 transition ${
                isDarkTheme
                  ? 'bg-slate-950 border-slate-800 text-amber-300 hover:border-amber-500/40'
                  : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>باركود الدعوة</span>
            </button>
          </div>
        </div>
      ) : null}

      {/* Referral QR Modal */}
      {showQrModal && profile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in text-right"
          dir="rtl"
          onClick={() => setShowQrModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-sm w-full rounded-3xl p-6 bg-slate-900 border border-slate-700 text-center space-y-4 relative shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setShowQrModal(false)}
              className="absolute top-4 left-4 p-2 rounded-xl text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
            <h4 className="text-base font-black text-white">باركود دعوة صديق ({store.name})</h4>
            <p className="text-xs text-slate-400">
              خلّ صديقك يمسح هذا الباركود بكاميرا جواله ليسجّل من طرفك مباشرة:
            </p>
            <div className="p-4 bg-white rounded-3xl inline-block mx-auto shadow-lg">
              <QRCodeSVG value={shareUrl} size={200} level="H" />
            </div>
            <div className="font-mono text-sm font-black text-amber-400">{profile.referral_code}</div>
            {friendGift && (
              <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold">
                🎁 هدية صديقك: {friendGift}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
