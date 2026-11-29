import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle,
  Gift,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Wrench,
} from 'lucide-react';
import {
  CustomerReferralRecord,
  CustomerWarrantyRecord,
  Store,
  StoreWalletPassConfig,
  WarrantyPreset,
} from '../../types';
import { LoyaltyUnitCopy } from '../../lib/loyaltyCopy';
import {
  buildWarrantyWhatsAppLink,
  formatWarrantyDurationLabel,
  formatWarrantyRemaining,
  ReferralsAndWarrantyService,
} from '../../lib/referralsAndWarrantyService';
import { IssueWarrantyModal, WarrantyVerifyModal } from './IssueWarrantyModal';

interface ReferralsAdminSectionProps {
  store: Store;
  walletConfig: StoreWalletPassConfig;
  loyaltyCopy: LoyaltyUnitCopy;
  onUpdateWalletConfig: (patch: Partial<StoreWalletPassConfig>) => Promise<void> | void;
}

export const ReferralsAdminSection: React.FC<ReferralsAdminSectionProps> = ({
  store,
  walletConfig,
  loyaltyCopy,
  onUpdateWalletConfig,
}) => {
  const [enabled, setEnabled] = useState(Boolean(walletConfig.enable_customer_referrals));
  const [earnSource, setEarnSource] = useState<'visits' | 'referrals' | 'both'>(
    walletConfig.stamps_earn_source || 'both'
  );
  const [rewardAmount, setRewardAmount] = useState<number>(
    Math.max(1, Number(walletConfig.referral_referrer_reward_amount || (loyaltyCopy.isStamps ? 1 : 50)))
  );
  const [friendGiftEnabled, setFriendGiftEnabled] = useState(
    Boolean(walletConfig.referral_friend_gift_enabled)
  );
  const [friendGiftTitle, setFriendGiftTitle] = useState(
    walletConfig.referral_friend_gift_title || 'خصم 15% لأول زيارة من طرف صديقك 🎁'
  );
  const [shareMessage, setShareMessage] = useState(walletConfig.referral_share_message || '');

  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [loadingList, setLoadingList] = useState(false);
  const [stats, setStats] = useState({ total: 0, completed: 0, pending: 0, total_rewards: 0 });
  const [referrals, setReferrals] = useState<CustomerReferralRecord[]>([]);

  useEffect(() => {
    setEnabled(Boolean(walletConfig.enable_customer_referrals));
    setEarnSource(walletConfig.stamps_earn_source || 'both');
    setRewardAmount(
      Math.max(1, Number(walletConfig.referral_referrer_reward_amount || (loyaltyCopy.isStamps ? 1 : 50)))
    );
    setFriendGiftEnabled(Boolean(walletConfig.referral_friend_gift_enabled));
    setFriendGiftTitle(
      walletConfig.referral_friend_gift_title || 'خصم 15% لأول زيارة من طرف صديقك 🎁'
    );
    setShareMessage(walletConfig.referral_share_message || '');
  }, [
    walletConfig.enable_customer_referrals,
    walletConfig.stamps_earn_source,
    walletConfig.referral_referrer_reward_amount,
    walletConfig.referral_friend_gift_enabled,
    walletConfig.referral_friend_gift_title,
    walletConfig.referral_share_message,
    walletConfig.updated_at,
  ]);

  const loadReferrals = async () => {
    setLoadingList(true);
    try {
      const res = await ReferralsAndWarrantyService.getStoreReferrals(store.id);
      setStats(res.stats);
      setReferrals(res.referrals);
    } catch (e: any) {
      console.warn('Load referrals warning:', e?.message);
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    loadReferrals();
  }, [store.id]);

  const handleSaveSettings = async () => {
    setIsSaving(true);
    setSaveError(null);
    setSaveSuccess(null);
    try {
      await onUpdateWalletConfig({
        enable_customer_referrals: enabled,
        stamps_earn_source: earnSource,
        referral_referrer_reward_amount: Math.max(1, Number(rewardAmount || 1)),
        referral_friend_gift_enabled: friendGiftEnabled,
        referral_friend_gift_title: friendGiftTitle.trim() || undefined,
        referral_share_message: shareMessage.trim() || undefined,
      });
      setSaveSuccess('تم حفظ إعدادات نظام «عميل من طرفي» في السحابة بنجاح ✓');
      setTimeout(() => setSaveSuccess(null), 4000);
    } catch (e: any) {
      setSaveError(e?.message || 'تعذر حفظ الإعدادات');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/90 border border-slate-800 space-y-6 animate-fade-in shadow-xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-800">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
            <UserPlus className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-black text-white flex items-center gap-2 flex-wrap">
              <span>نظام «عميل من طرفي» وإحالات العملاء</span>
              <span
                className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold border ${
                  enabled
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-slate-800 text-slate-400 border-slate-700'
                }`}
              >
                {enabled ? 'مفعّل' : 'متوقف'}
              </span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              يشارك عميلك رابط أو باركود دعوته، وعند أول زيارة/شراء فعلي لصديقه يُمنح {loyaltyCopy.unitSingular} الإحالة تلقائياً دون أي تلاعب.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSaveSettings}
          disabled={isSaving}
          className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-black text-xs transition shadow-md shrink-0"
        >
          {isSaving ? 'جاري الحفظ...' : 'حفظ إعدادات الإحالات ✓'}
        </button>
      </div>

      {saveSuccess && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold flex items-center gap-2">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>{saveSuccess}</span>
        </div>
      )}
      {saveError && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{saveError}</span>
        </div>
      )}

      {/* Configuration Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4">
          <label className="flex items-center justify-between gap-3 cursor-pointer p-3 rounded-xl bg-slate-900 border border-slate-800">
            <div>
              <span className="text-sm font-black text-white block">تفعيل ميزة «عميل من طرفي» للعملاء</span>
              <span className="text-[11px] text-slate-400">
                يظهر قسم دعوة الأصدقاء ورابط المشاركة والباركود في تطبيق العميل
              </span>
            </div>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => {
                const nextVal = e.target.checked;
                setEnabled(nextVal);
                setSaveError(null);
                Promise.resolve(onUpdateWalletConfig({ enable_customer_referrals: nextVal }))
                  .then(() => {
                    setSaveSuccess(
                      nextVal
                        ? 'تم تفعيل ميزة «عميل من طرفي» وحفظها فوراً ✓'
                        : 'تم إيقاف ميزة «عميل من طرفي» وحفظها ✓'
                    );
                    setTimeout(() => setSaveSuccess(null), 3500);
                  })
                  .catch((err: any) => setSaveError(err?.message || 'تعذر حفظ التفعيل'));
              }}
              className="w-5 h-5 accent-amber-500 rounded cursor-pointer"
            />
          </label>

          {loyaltyCopy.isStamps && (
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-300 block">مصدر كسب الأختام في متجرك:</label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'both', label: 'زيارات + إحالات' },
                  { id: 'referrals', label: 'إحالات فقط' },
                  { id: 'visits', label: 'زيارات فقط' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setEarnSource(opt.id as any)}
                    className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition ${
                      earnSource === opt.id
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-slate-500">
                * للمغاسل المتخصصة بالتلميع والتظليل، يمكنك اختيار «إحالات فقط» أو «زيارات + إحالات».
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300 block">
              مكافأة الداعي عند حضور صديق جديد ({loyaltyCopy.unitPlural}):
            </label>
            <input
              type="number"
              min={1}
              value={rewardAmount}
              onChange={(e) => setRewardAmount(Math.max(1, Number(e.target.value) || 1))}
              className="w-full bg-slate-900 border border-slate-800 focus:border-amber-500 rounded-xl px-4 py-2.5 text-sm font-mono font-black text-amber-400 outline-none"
            />
          </div>
        </div>

        {/* Optional Friend Welcome Gift */}
        <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4">
          <label className="flex items-center justify-between gap-3 cursor-pointer p-3 rounded-xl bg-slate-900 border border-slate-800">
            <div className="flex items-center gap-2.5">
              <Gift className="w-5 h-5 text-emerald-400 shrink-0" />
              <div>
                <span className="text-sm font-black text-white block">هدية ترحيبية اختيارية للصديق المدعو</span>
                <span className="text-[11px] text-slate-400">
                  كوبون فوري ينزل في «حصرياتي» للصديق لتحفيزه على الزيارة الأولى
                </span>
              </div>
            </div>
            <input
              type="checkbox"
              checked={friendGiftEnabled}
              onChange={(e) => setFriendGiftEnabled(e.target.checked)}
              className="w-5 h-5 accent-emerald-500 rounded cursor-pointer"
            />
          </label>

          {friendGiftEnabled && (
            <div className="space-y-1.5 animate-fade-in">
              <label className="text-xs font-bold text-slate-300 block">عنوان هدية الصديق (تظهر في الكوبون والدعوة):</label>
              <input
                type="text"
                value={friendGiftTitle}
                onChange={(e) => setFriendGiftTitle(e.target.value)}
                placeholder="مثال: خصم 15% على التلميع أو تلميع كفرات مجاني"
                className="w-full bg-slate-900 border border-slate-800 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-xs text-white outline-none"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300 block">رسالة دعوة مخصصة بالواتساب (اختياري):</label>
            <textarea
              rows={2}
              value={shareMessage}
              onChange={(e) => setShareMessage(e.target.value)}
              placeholder={`مثال: جربت شغل ${store.name} وبصراحة ممتازين! سجّل من رابطي ولك هدية ترحيبية.`}
              className="w-full bg-slate-900 border border-slate-800 focus:border-amber-500 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-600 outline-none resize-none"
            />
          </div>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
          <span className="text-[11px] text-slate-400 block">إجمالي الإحالات</span>
          <span className="text-xl font-black text-white font-mono mt-1 block">{stats.total}</span>
        </div>
        <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
          <span className="text-[11px] text-slate-400 block">مكتملة (زار واشترى)</span>
          <span className="text-xl font-black text-emerald-400 font-mono mt-1 block">{stats.completed}</span>
        </div>
        <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
          <span className="text-[11px] text-slate-400 block">بانتظار أول زيارة</span>
          <span className="text-xl font-black text-amber-400 font-mono mt-1 block">{stats.pending}</span>
        </div>
        <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
          <span className="text-[11px] text-slate-400 block">المكافآت المصروفة</span>
          <span className="text-xl font-black text-sky-400 font-mono mt-1 block">
            {stats.total_rewards} {loyaltyCopy.unitPlural}
          </span>
        </div>
      </div>

      {/* Referrals Ledger Table */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/60 overflow-hidden">
        <div className="p-3.5 border-b border-slate-800 flex items-center justify-between">
          <span className="text-xs font-black text-white flex items-center gap-1.5">
            <Users className="w-4 h-4 text-amber-400" />
            <span>سجل العملاء المُحالين</span>
          </span>
          <button
            type="button"
            onClick={loadReferrals}
            disabled={loadingList}
            className="text-[11px] font-bold text-slate-300 hover:text-white flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800"
          >
            <RefreshCw className={`w-3 h-3 ${loadingList ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400 bg-slate-950">
                <th className="py-3 px-3">العميل الداعي</th>
                <th className="py-3 px-3">الصديق الجديد</th>
                <th className="py-3 px-3">كود الهدية</th>
                <th className="py-3 px-3">الحالة</th>
                <th className="py-3 px-3">المكافأة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {referrals.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    لا توجد إحالات مسجلة حتى الآن — فور مشاركة عملائك لروابطهم ستظهر هنا.
                  </td>
                </tr>
              ) : (
                referrals.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-900/50">
                    <td className="py-3 px-3">
                      <span className="font-bold text-white block">{r.referrer_name || 'عميل'}</span>
                      <span className="text-[10px] font-mono text-slate-400" dir="ltr">
                        {r.referrer_phone} • {r.referral_code}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <span className="font-bold text-slate-200 block">{r.referred_name || 'صديق مدعو'}</span>
                      <span className="text-[10px] font-mono text-slate-400" dir="ltr">
                        {r.referred_phone}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-amber-300">
                      {r.friend_coupon_code || '—'}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                          r.status === 'COMPLETED'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {r.status === 'COMPLETED' ? 'مكتملة ✓' : 'بانتظار أول زيارة'}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-mono font-bold text-white">
                      {r.status === 'COMPLETED' ? loyaltyCopy.formatDelta(r.reward_granted) : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

interface WarrantiesAdminSectionProps {
  store: Store;
  walletConfig: StoreWalletPassConfig;
  staffName?: string;
  onUpdateWalletConfig: (patch: Partial<StoreWalletPassConfig>) => Promise<void> | void;
}

const DEFAULT_WARRANTY_PRESETS: WarrantyPreset[] = [
  { id: 'wp-tint-5y', title: 'تظليل عازل حراري - 5 سنوات', duration_months: 60, maintenance_interval_months: null },
  { id: 'wp-nano-3y', title: 'نانو سيراميك خارجي - 3 سنوات', duration_months: 36, maintenance_interval_months: 6 },
  { id: 'wp-ppf-10y', title: 'حماية واجهة PPF - 10 سنوات', duration_months: 120, maintenance_interval_months: 6 },
];

export const WarrantiesAdminSection: React.FC<WarrantiesAdminSectionProps> = ({
  store,
  walletConfig,
  staffName,
  onUpdateWalletConfig,
}) => {
  const [enabled, setEnabled] = useState(Boolean(walletConfig.enable_warranty_cards));
  const [itemLabel, setItemLabel] = useState(walletConfig.warranty_item_label || 'السيارة ورقم اللوحة');
  const [defaultTerms, setDefaultTerms] = useState(
    walletConfig.warranty_default_terms ||
      'يشمل الضمان عيوب التركيب والتغير اللوني والتقشير، ولا يشمل الحوادث أو سوء الاستخدام.'
  );
  const [presets, setPresets] = useState<WarrantyPreset[]>(
    walletConfig.warranty_presets?.length ? walletConfig.warranty_presets : DEFAULT_WARRANTY_PRESETS
  );
  const [newPresetTitle, setNewPresetTitle] = useState('');
  const [newPresetMonths, setNewPresetMonths] = useState<number>(36);
  const [newPresetMaint, setNewPresetMaint] = useState<string>('');

  const [isSaving, setIsSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [warranties, setWarranties] = useState<CustomerWarrantyRecord[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [isIssueOpen, setIsIssueOpen] = useState(false);
  const [selectedVerifyWarranty, setSelectedVerifyWarranty] = useState<CustomerWarrantyRecord | null>(null);

  useEffect(() => {
    setEnabled(Boolean(walletConfig.enable_warranty_cards));
    setItemLabel(walletConfig.warranty_item_label || 'السيارة ورقم اللوحة');
    setDefaultTerms(
      walletConfig.warranty_default_terms ||
        'يشمل الضمان عيوب التركيب والتغير اللوني والتقشير، ولا يشمل الحوادث أو سوء الاستخدام.'
    );
    setPresets(
      walletConfig.warranty_presets?.length ? walletConfig.warranty_presets : DEFAULT_WARRANTY_PRESETS
    );
  }, [
    walletConfig.enable_warranty_cards,
    walletConfig.warranty_item_label,
    walletConfig.warranty_default_terms,
    walletConfig.warranty_presets,
    walletConfig.updated_at,
  ]);

  const loadWarranties = async (q?: string) => {
    setLoadingList(true);
    try {
      const list = await ReferralsAndWarrantyService.getStoreWarranties(store.id, q);
      setWarranties(list);
    } catch (e: any) {
      console.warn('Load warranties warning:', e?.message);
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    loadWarranties();
  }, [store.id]);

  const handleSaveSettings = async () => {
    setIsSaving(true);
    setSaveErr(null);
    setSaveMsg(null);
    try {
      await onUpdateWalletConfig({
        enable_warranty_cards: enabled,
        warranty_item_label: itemLabel.trim() || 'السيارة ورقم اللوحة',
        warranty_default_terms: defaultTerms.trim() || undefined,
        warranty_presets: presets,
      });
      setSaveMsg(
        enabled
          ? 'تم تفعيل وحفظ نظام بطاقات الضمان — وظهر زر الإصدار الآن في شاشة الكاشير ✓'
          : 'تم حفظ الإعدادات وإيقاف بطاقات الضمان عن الكاشير ✓'
      );
      setTimeout(() => setSaveMsg(null), 4500);
    } catch (e: any) {
      setSaveErr(e?.message || 'تعذر حفظ الإعدادات');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddPreset = () => {
    if (!newPresetTitle.trim()) return;
    setPresets((prev) => [
      ...prev,
      {
        id: 'wp-' + Date.now(),
        title: newPresetTitle.trim(),
        duration_months: Math.max(1, Number(newPresetMonths || 12)),
        maintenance_interval_months: newPresetMaint ? Number(newPresetMaint) : null,
      },
    ]);
    setNewPresetTitle('');
  };

  const handleVoidWarranty = async (w: CustomerWarrantyRecord) => {
    if (!confirm(`هل أنت متأكد من إلغاء بطاقة الضمان ${w.warranty_code} للعميل ${w.customer_name || w.customer_phone}؟`)) {
      return;
    }
    try {
      const updated = await ReferralsAndWarrantyService.voidWarranty(store.id, w.id);
      setWarranties((prev) => prev.map((item) => (item.id === w.id ? updated : item)));
    } catch (e: any) {
      alert(e?.message || 'تعذر إلغاء الضمان');
    }
  };

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://myradar.sarl';

  const effectiveConfigForModal: StoreWalletPassConfig = {
    ...walletConfig,
    enable_warranty_cards: enabled,
    warranty_item_label: itemLabel,
    warranty_default_terms: defaultTerms,
    warranty_presets: presets,
  };

  return (
    <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/90 border border-slate-800 space-y-6 animate-fade-in shadow-xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-800">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-black text-white flex items-center gap-2 flex-wrap">
              <span>بطاقات الضمان الرقمية (التظليل، النانو، الحماية)</span>
              <span
                className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold border ${
                  enabled
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-slate-800 text-slate-400 border-slate-700'
                }`}
              >
                {enabled ? 'مفعّل بالكاشير والعميل' : 'غير مفعل'}
              </span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              إصدار شهادات ضمان موثقة ترسل عبر واتساب بضغطة زر وتُحفظ في جوال العميل وتبقيه مربوطاً بإشعارات المتجر طوال سنوات الضمان.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {enabled && (
            <button
              type="button"
              onClick={() => setIsIssueOpen(true)}
              className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow-md transition"
            >
              <Shield className="w-4 h-4" />
              <span>+ إصدار بطاقة ضمان</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleSaveSettings}
            disabled={isSaving}
            className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-black text-xs transition shadow-md"
          >
            {isSaving ? 'جاري الحفظ...' : 'حفظ الإعدادات ✓'}
          </button>
        </div>
      </div>

      {saveMsg && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold flex items-center gap-2">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>{saveMsg}</span>
        </div>
      )}
      {saveErr && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{saveErr}</span>
        </div>
      )}

      {/* Settings & Presets */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4">
          <label className="flex items-center justify-between gap-3 cursor-pointer p-3 rounded-xl bg-slate-900 border border-slate-800">
            <div>
              <span className="text-sm font-black text-white block">تفعيل خدمة بطاقات الضمان في المتجر</span>
              <span className="text-[11px] text-slate-400">
                عند تفعيله يظهر زر «إصدار بطاقة ضمان» تلقائياً في شاشة الكاشير — ويختفي إذا أُغلق
              </span>
            </div>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => {
                const nextVal = e.target.checked;
                setEnabled(nextVal);
                setSaveErr(null);
                Promise.resolve(onUpdateWalletConfig({ enable_warranty_cards: nextVal }))
                  .then(() => {
                    setSaveMsg(
                      nextVal
                        ? 'تم تفعيل بطاقات الضمان وظهور زر الإصدار بالكاشير فوراً ✓'
                        : 'تم إيقاف بطاقات الضمان عن الكاشير ✓'
                    );
                    setTimeout(() => setSaveMsg(null), 4000);
                  })
                  .catch((err: any) => setSaveErr(err?.message || 'تعذر حفظ التفعيل'));
              }}
              className="w-5 h-5 accent-emerald-500 rounded cursor-pointer"
            />
          </label>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300 block">مسمى البيان الأساسي على الشهادة:</label>
            <input
              type="text"
              value={itemLabel}
              onChange={(e) => setItemLabel(e.target.value)}
              placeholder="مثال: السيارة ورقم اللوحة (أو رقم الجهاز التسلسلي)"
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300 block">الشروط الافتراضية على شهادة الضمان:</label>
            <textarea
              rows={2}
              value={defaultTerms}
              onChange={(e) => setDefaultTerms(e.target.value)}
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white outline-none resize-none"
            />
          </div>
        </div>

        {/* Presets Manager */}
        <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
          <span className="text-xs font-black text-white flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <span>باقات الضمان السريعة (تسهل على الكاشير التوثيق بضغطة زر)</span>
          </span>

          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {presets.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs"
              >
                <div>
                  <span className="font-bold text-white">{p.title}</span>
                  <span className="text-[10px] text-slate-400 mr-2">
                    ({formatWarrantyDurationLabel(p.duration_months)}
                    {p.maintenance_interval_months ? ` • صيانة كل ${p.maintenance_interval_months} شهر` : ''})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setPresets((prev) => prev.filter((item) => item.id !== p.id))}
                  className="p-1 text-slate-500 hover:text-rose-400 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-12 gap-2 pt-2 border-t border-slate-800">
            <input
              type="text"
              value={newPresetTitle}
              onChange={(e) => setNewPresetTitle(e.target.value)}
              placeholder="اسم الباقة..."
              className="col-span-5 bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-white outline-none"
            />
            <input
              type="number"
              min={1}
              value={newPresetMonths}
              onChange={(e) => setNewPresetMonths(Math.max(1, Number(e.target.value) || 12))}
              placeholder="أشهر"
              className="col-span-2 bg-slate-900 border border-slate-800 rounded-xl px-2 py-2 text-xs font-mono text-white text-center outline-none"
            />
            <select
              value={newPresetMaint}
              onChange={(e) => setNewPresetMaint(e.target.value)}
              className="col-span-3 bg-slate-900 border border-slate-800 rounded-xl px-1.5 py-2 text-[11px] text-white outline-none"
            >
              <option value="">بدون صيانة</option>
              <option value="3">كل 3 أش</option>
              <option value="6">كل 6 أش</option>
              <option value="12">سنوياً</option>
            </select>
            <button
              type="button"
              onClick={handleAddPreset}
              className="col-span-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-400 flex items-center justify-center border border-slate-700"
              title="إضافة باقة"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Issued Warranties Table */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/60 overflow-hidden">
        <div className="p-3.5 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <span className="text-xs font-black text-white">سجل بطاقات الضمان الصادرة ({warranties.length})</span>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') loadWarranties(searchQuery);
                }}
                placeholder="بحث بالجوال، اللوحة، الكود..."
                className="bg-slate-900 border border-slate-800 rounded-xl pr-8 pl-3 py-1.5 text-xs text-white outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => loadWarranties(searchQuery)}
              disabled={loadingList}
              className="p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400 bg-slate-950">
                <th className="py-3 px-3">الكود والخدمة</th>
                <th className="py-3 px-3">العميل</th>
                <th className="py-3 px-3">{itemLabel}</th>
                <th className="py-3 px-3">تاريخ الانتهاء</th>
                <th className="py-3 px-3">الحالة</th>
                <th className="py-3 px-3 text-center">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {warranties.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    لا توجد بطاقات ضمان صادرة حتى الآن.
                  </td>
                </tr>
              ) : (
                warranties.map((w) => {
                  const rem = formatWarrantyRemaining(w.end_date, w.status);
                  return (
                    <tr key={w.id} className="hover:bg-slate-900/50">
                      <td className="py-3 px-3">
                        <span className="font-mono text-[11px] font-black text-amber-400 block">{w.warranty_code}</span>
                        <span className="font-bold text-white">{w.service_title}</span>
                      </td>
                      <td className="py-3 px-3">
                        <span className="font-bold text-slate-200 block">{w.customer_name || 'عميل'}</span>
                        <span className="text-[10px] font-mono text-slate-400" dir="ltr">
                          {w.customer_phone}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-300">{w.item_details || '—'}</td>
                      <td className="py-3 px-3 font-mono text-slate-200">
                        <div>{w.end_date}</div>
                        <div className="text-[10px] text-slate-400">{rem.label}</div>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                            rem.isExpired
                              ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                              : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                          }`}
                        >
                          {w.status === 'VOIDED' ? 'ملغى' : rem.isExpired ? 'منتهي' : 'ساري ✓'}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center justify-center gap-1.5">
                          <a
                            href={buildWarrantyWhatsAppLink({
                              storeName: store.name,
                              storeSlug: store.slug,
                              origin,
                              warranty: w,
                            })}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25"
                            title="إرسال رابط الضمان بالواتساب"
                          >
                            <Send className="w-3.5 h-3.5" />
                          </a>
                          <button
                            type="button"
                            onClick={() => setSelectedVerifyWarranty(w)}
                            className="p-1.5 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30 hover:bg-sky-500/25"
                            title="تفاصيل الضمان وتوثيق الصيانة"
                          >
                            <Wrench className="w-3.5 h-3.5" />
                          </button>
                          {w.status === 'ACTIVE' && (
                            <button
                              type="button"
                              onClick={() => handleVoidWarranty(w)}
                              className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-rose-400 border border-slate-700"
                              title="إلغاء الضمان"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <IssueWarrantyModal
        isOpen={isIssueOpen}
        onClose={() => setIsIssueOpen(false)}
        store={store}
        walletConfig={effectiveConfigForModal}
        staffName={staffName}
        onIssued={(created) => {
          setWarranties((prev) => [created, ...prev]);
        }}
      />

      <WarrantyVerifyModal
        warranty={selectedVerifyWarranty}
        onClose={() => setSelectedVerifyWarranty(null)}
        store={store}
        staffName={staffName}
        onUpdated={(updated) => {
          setWarranties((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
        }}
      />
    </div>
  );
};
