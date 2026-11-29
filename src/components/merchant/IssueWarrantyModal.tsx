import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Send,
  Shield,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { CustomerWarrantyRecord, Store, StoreWalletPassConfig } from '../../types';
import {
  buildWarrantyShareUrl,
  buildWarrantyWhatsAppLink,
  formatWarrantyDurationLabel,
  formatWarrantyRemaining,
  ReferralsAndWarrantyService,
} from '../../lib/referralsAndWarrantyService';

interface IssueWarrantyModalProps {
  isOpen: boolean;
  onClose: () => void;
  store: Store;
  walletConfig: StoreWalletPassConfig;
  staffName?: string;
  prefillPhone?: string;
  prefillName?: string;
  onIssued?: (warranty: CustomerWarrantyRecord) => void;
}

const DURATION_OPTIONS = [
  { label: '6 أشهر', months: 6 },
  { label: 'سنة', months: 12 },
  { label: 'سنتان', months: 24 },
  { label: '3 سنوات', months: 36 },
  { label: '5 سنوات', months: 60 },
  { label: '10 سنوات', months: 120 },
];

export const IssueWarrantyModal: React.FC<IssueWarrantyModalProps> = ({
  isOpen,
  onClose,
  store,
  walletConfig,
  staffName,
  prefillPhone,
  prefillName,
  onIssued,
}) => {
  const presets = walletConfig.warranty_presets || [];
  const defaultItemLabel = (walletConfig.warranty_item_label || '').trim() || 'السيارة ورقم اللوحة';
  const defaultTerms =
    (walletConfig.warranty_default_terms || '').trim() ||
    'يشمل الضمان عيوب التركيب والتغير اللوني والتقشير، ولا يشمل الحوادث أو سوء الاستخدام أو الغسيل بمواد كيميائية حارقة.';

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [serviceTitle, setServiceTitle] = useState('');
  const [durationMonths, setDurationMonths] = useState<number>(12);
  const [itemDetails, setItemDetails] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [maintenanceInterval, setMaintenanceInterval] = useState<string>('');
  const [termsText, setTermsText] = useState(defaultTerms);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [issuedWarranty, setIssuedWarranty] = useState<CustomerWarrantyRecord | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setCustomerName(prefillName || '');
    setCustomerPhone(prefillPhone || '');
    setServiceTitle(presets[0]?.title || '');
    setDurationMonths(presets[0]?.duration_months || 12);
    setItemDetails('');
    setInvoiceNumber('');
    setMaintenanceInterval(
      presets[0]?.maintenance_interval_months ? String(presets[0].maintenance_interval_months) : ''
    );
    setTermsText(defaultTerms);
    setErrorMsg(null);
    setIssuedWarranty(null);
    setCopiedLink(false);
  }, [isOpen, prefillPhone, prefillName]);

  if (!isOpen) return null;

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://myradar.sarl';

  const shareUrl = issuedWarranty
    ? buildWarrantyShareUrl(origin, store.slug, issuedWarranty.warranty_code)
    : '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerPhone.trim() || !serviceTitle.trim()) {
      setErrorMsg('يرجى إدخال رقم جوال العميل واسم الخدمة المشمولة بالضمان');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const created = await ReferralsAndWarrantyService.issueWarranty(
        store.id,
        {
          customer_phone: customerPhone.trim(),
          customer_name: customerName.trim() || undefined,
          service_title: serviceTitle.trim(),
          item_label: defaultItemLabel,
          item_details: itemDetails.trim() || undefined,
          invoice_number: invoiceNumber.trim() || undefined,
          duration_months: Math.max(1, Number(durationMonths || 12)),
          maintenance_interval_months: maintenanceInterval ? Number(maintenanceInterval) : null,
          terms_text: termsText.trim() || undefined,
        },
        staffName
      );
      setIssuedWarranty(created);
      onIssued?.(created);
    } catch (err: any) {
      setErrorMsg(err?.message || 'تعذر إصدار بطاقة الضمان الرقمية');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyShareLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {}
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in overflow-y-auto text-right"
      dir="rtl"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-w-lg w-full rounded-3xl p-6 sm:p-7 bg-slate-900 border border-slate-800 relative shadow-2xl my-auto max-h-[92vh] overflow-y-auto"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-5 left-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
        >
          <X className="w-5 h-5" />
        </button>

        {issuedWarranty ? (
          <div className="space-y-5 text-center pt-2">
            <div className="w-16 h-16 mx-auto rounded-3xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <ShieldCheck className="w-9 h-9" />
            </div>

            <div className="space-y-1">
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[11px] font-black">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>تم توثيق بطاقة الضمان الرقمية</span>
              </span>
              <h3 className="text-xl font-black text-white pt-1">{issuedWarranty.service_title}</h3>
              <p className="text-xs text-slate-400">
                العميل: <strong className="text-white">{issuedWarranty.customer_name || issuedWarranty.customer_phone}</strong>
                {issuedWarranty.item_details ? ` • ${issuedWarranty.item_details}` : ''}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row items-center gap-4 text-right">
              <div className="p-2.5 bg-white rounded-2xl shrink-0">
                <QRCodeSVG value={issuedWarranty.warranty_code} size={96} level="M" />
              </div>
              <div className="flex-1 space-y-1.5 text-xs w-full">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">رقم الشهادة:</span>
                  <span className="font-mono font-black text-amber-400">{issuedWarranty.warranty_code}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">المدة المعتمدة:</span>
                  <span className="font-bold text-white">{formatWarrantyDurationLabel(issuedWarranty.duration_months)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">تاريخ الانتهاء:</span>
                  <span className="font-mono font-bold text-emerald-400">{issuedWarranty.end_date}</span>
                </div>
                {issuedWarranty.next_maintenance_date && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">الصيانة القادمة:</span>
                    <span className="font-mono font-bold text-sky-400">{issuedWarranty.next_maintenance_date}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-2.5">
              <a
                href={buildWarrantyWhatsAppLink({
                  storeName: store.name,
                  storeSlug: store.slug,
                  origin,
                  warranty: issuedWarranty,
                })}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-3.5 px-4 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition"
              >
                <Send className="w-4 h-4" />
                <span>إرسال رابط بطاقة الضمان للعميل عبر واتساب 📲</span>
              </a>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleCopyShareLink}
                  className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold border border-slate-700 flex items-center justify-center gap-1.5 transition"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'تم نسخ الرابط ✓' : 'نسخ رابط البطاقة'}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="py-2.5 px-3 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-300 text-xs font-bold border border-slate-800 transition"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center space-x-3 rtl:space-x-reverse mb-5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                <Shield className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-black text-white">إصدار بطاقة ضمان رقمية 🛡️</h3>
                <p className="text-xs text-slate-400">
                  توثق البطاقة للعميل وترتبط تلقائياً بالإشعارات ومحفظة جواله
                </p>
              </div>
            </div>

            {presets.length > 0 && (
              <div className="mb-4 space-y-1.5">
                <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-amber-400" />
                  <span>باقات الضمان الجاهزة:</span>
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {presets.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setServiceTitle(p.title);
                        setDurationMonths(p.duration_months);
                        setMaintenanceInterval(
                          p.maintenance_interval_months ? String(p.maintenance_interval_months) : ''
                        );
                      }}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                        serviceTitle === p.title && durationMonths === p.duration_months
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                          : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      {p.title} ({formatWarrantyDurationLabel(p.duration_months)})
                    </button>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300 block">اسم العميل</label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="مثال: أبو جاسم"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-600 outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300 block">رقم جوال العميل *</label>
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="05XXXXXXXX"
                    dir="ltr"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-xl px-3.5 py-2.5 text-xs font-mono text-white placeholder-slate-600 outline-none text-right"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300 block">الخدمة / الباقة المشمولة بالضمان *</label>
                <input
                  type="text"
                  value={serviceTitle}
                  onChange={(e) => setServiceTitle(e.target.value)}
                  placeholder="مثال: تظليل عازل حراري نانو سيراميك / حماية واجهة PPF"
                  className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-600 outline-none"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">مدة الضمان *</label>
                <div className="flex flex-wrap gap-1.5">
                  {DURATION_OPTIONS.map((opt) => (
                    <button
                      key={opt.months}
                      type="button"
                      onClick={() => setDurationMonths(opt.months)}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                        durationMonths === opt.months
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                  <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1">
                    <input
                      type="number"
                      min={1}
                      max={240}
                      value={durationMonths}
                      onChange={(e) => setDurationMonths(Math.max(1, Number(e.target.value) || 1))}
                      className="w-12 bg-transparent text-xs font-mono font-bold text-white outline-none text-center"
                    />
                    <span className="text-[10px] text-slate-400">شهر</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300 flex items-center gap-1">
                    <Car className="w-3.5 h-3.5 text-slate-400" />
                    <span>{defaultItemLabel}</span>
                  </label>
                  <input
                    type="text"
                    value={itemDetails}
                    onChange={(e) => setItemDetails(e.target.value)}
                    placeholder="مثال: كامري 2025 - أ ب د 1234"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-600 outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300 flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5 text-slate-400" />
                    <span>رقم الفاتورة (اختياري)</span>
                  </label>
                  <input
                    type="text"
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    placeholder="INV-1042"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-xl px-3.5 py-2.5 text-xs font-mono text-white placeholder-slate-600 outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300 flex items-center gap-1">
                  <Wrench className="w-3.5 h-3.5 text-slate-400" />
                  <span>فحص الصيانة الدورية للحفاظ على الضمان</span>
                </label>
                <select
                  value={maintenanceInterval}
                  onChange={(e) => setMaintenanceInterval(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white outline-none"
                >
                  <option value="">بدون صيانة دورية مجدولة</option>
                  <option value="3">كل 3 أشهر</option>
                  <option value="6">كل 6 أشهر (الأكثر شيوعاً للنانو سيراميك)</option>
                  <option value="12">سنوياً (كل 12 شهراً)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300 block">شروط الضمان المختصرة</label>
                <textarea
                  rows={2}
                  value={termsText}
                  onChange={(e) => setTermsText(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-xl px-3.5 py-2 text-[11px] text-slate-200 outline-none resize-none"
                />
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-semibold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="pt-2 flex items-center gap-3 border-t border-slate-800">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-black text-sm transition shadow-lg"
                >
                  {isSubmitting ? 'جاري التوثيق والإصدار...' : 'إصدار بطاقة الضمان الآن 🛡️'}
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={onClose}
                  className="px-4 py-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 text-xs font-semibold"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
};

interface WarrantyVerifyModalProps {
  warranty: CustomerWarrantyRecord | null;
  onClose: () => void;
  store: Store;
  staffName?: string;
  onUpdated?: (updated: CustomerWarrantyRecord) => void;
}

export const WarrantyVerifyModal: React.FC<WarrantyVerifyModalProps> = ({
  warranty,
  onClose,
  store,
  staffName,
  onUpdated,
}) => {
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [localWarranty, setLocalWarranty] = useState<CustomerWarrantyRecord | null>(warranty);

  useEffect(() => {
    setLocalWarranty(warranty);
    setNotes('');
    setErr(null);
    setSuccessMsg(null);
  }, [warranty]);

  if (!localWarranty) return null;

  const remaining = formatWarrantyRemaining(localWarranty.end_date, localWarranty.status);
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://myradar.sarl';

  const handleRecordMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setErr(null);
    try {
      const updated = await ReferralsAndWarrantyService.recordMaintenance(
        store.id,
        localWarranty.id,
        notes || 'فحص وصيانة دورية للضمان',
        staffName
      );
      setLocalWarranty(updated);
      setNotes('');
      setSuccessMsg('تم توثيق الصيانة الدورية وإشعار العميل بنجاح ✓');
      onUpdated?.(updated);
    } catch (e: any) {
      setErr(e?.message || 'تعذر توثيق الصيانة');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in overflow-y-auto text-right"
      dir="rtl"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-w-md w-full rounded-3xl p-6 bg-slate-900 border border-slate-800 relative shadow-2xl space-y-4 my-auto"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-5 left-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3">
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center border shrink-0 ${
              remaining.isExpired
                ? 'bg-rose-500/15 border-rose-500/30 text-rose-400'
                : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
            }`}
          >
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-black text-amber-400">{localWarranty.warranty_code}</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                  remaining.isExpired
                    ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                    : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                }`}
              >
                {remaining.isExpired ? remaining.label : `ساري • ${remaining.label}`}
              </span>
            </div>
            <h3 className="text-base font-black text-white mt-0.5">{localWarranty.service_title}</h3>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
          <div className="flex justify-between">
            <span className="text-slate-400">العميل:</span>
            <span className="font-bold text-white">
              {localWarranty.customer_name || 'عميل'} ({localWarranty.customer_phone})
            </span>
          </div>
          {localWarranty.item_details && (
            <div className="flex justify-between">
              <span className="text-slate-400">{localWarranty.item_label}:</span>
              <span className="font-bold text-white">{localWarranty.item_details}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-slate-400">الفترة:</span>
            <span className="font-mono text-slate-200">
              {localWarranty.start_date} ← {localWarranty.end_date}
            </span>
          </div>
          {localWarranty.next_maintenance_date && (
            <div className="flex justify-between">
              <span className="text-slate-400">الصيانة القادمة:</span>
              <span className="font-mono font-bold text-sky-400 flex items-center gap-1">
                <Calendar className="w-3 h-3" />
                {localWarranty.next_maintenance_date}
              </span>
            </div>
          )}
        </div>

        {Array.isArray(localWarranty.maintenance_logs) && localWarranty.maintenance_logs.length > 0 && (
          <div className="p-3 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1.5 max-h-32 overflow-y-auto">
            <span className="text-[11px] font-bold text-slate-400 block">سجل الصيانات السابقة:</span>
            {localWarranty.maintenance_logs.map((m, idx) => (
              <div key={idx} className="text-[11px] text-slate-300 flex items-center justify-between gap-2">
                <span>• {m.notes}</span>
                <span className="font-mono text-[10px] text-slate-500 shrink-0">{m.date}</span>
              </div>
            ))}
          </div>
        )}

        {!remaining.isExpired && (
          <form onSubmit={handleRecordMaintenance} className="space-y-2.5 pt-1 border-t border-slate-800">
            <label className="text-xs font-bold text-slate-300 block">توثيق زيارة صيانة / فحص دوري:</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="مثال: فحص طبقة النانو وتنشيط اللمعة"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white outline-none"
            />
            {err && <p className="text-xs text-rose-400 font-semibold">{err}</p>}
            {successMsg && <p className="text-xs text-emerald-400 font-semibold">{successMsg}</p>}
            <button
              type="submit"
              disabled={isSaving}
              className="w-full py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-black text-xs transition"
            >
              {isSaving ? 'جاري التوثيق...' : 'توثيق الصيانة وإشعار العميل ✓'}
            </button>
          </form>
        )}

        <a
          href={buildWarrantyWhatsAppLink({
            storeName: store.name,
            storeSlug: store.slug,
            origin,
            warranty: localWarranty,
          })}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 font-bold text-xs flex items-center justify-center gap-1.5 transition"
        >
          <Send className="w-3.5 h-3.5" />
          <span>إعادة إرسال رابط الضمان عبر واتساب 📲</span>
        </a>
      </div>
    </div>
  );
};
