import React, { useState } from 'react';
import { Save, Receipt } from 'lucide-react';
import { LoyaltyService } from '../../lib/supabase';
import type { Store } from '../../types';

interface StoreVatModeSectionProps {
  store: Store;
  onSaved: (updated: Store) => void;
  /** عرض فقط للتاجر: الوضع الضريبي يُحدَّد من لوحة تحكم الوكيل */
  readOnly?: boolean;
}

const TAX_NUMBER_RE = /^3\d{13}3$/;

export const StoreVatModeSection: React.FC<StoreVatModeSectionProps> = ({ store, onSaved, readOnly = false }) => {
  const [vatEnabled, setVatEnabled] = useState<boolean>(store.vat_enabled === true);
  const [taxNumber, setTaxNumber] = useState<string>(store.tax_number || '');
  const [crNumber, setCrNumber] = useState<string>(
    store.cr_number || (store.fulfillment_settings as any)?.cr_number || ''
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSave = async () => {
    setError(null);
    setSuccess(null);
    const cleanTax = taxNumber.replace(/\s/g, '');
    if (vatEnabled && !TAX_NUMBER_RE.test(cleanTax)) {
      setError('الرقم الضريبي مطلوب ويجب أن يتكون من 15 رقماً، يبدأ وينتهي بالرقم 3.');
      return;
    }
    setSaving(true);
    try {
      const updated = await LoyaltyService.updateStoreSettings(store.id, {
        vat_enabled: vatEnabled,
        tax_number: vatEnabled ? cleanTax : (cleanTax || null),
        fulfillment_settings: { cr_number: crNumber.trim() || '' } as any,
      } as any);
      onSaved(updated);
      setSuccess('تم حفظ الوضع الضريبي للمنشأة بنجاح ✅');
      setTimeout(() => setSuccess(null), 3500);
    } catch (err: any) {
      setError(err?.message || 'تعذر حفظ الوضع الضريبي، يرجى المحاولة مرة أخرى.');
    } finally {
      setSaving(false);
    }
  };

  const optionClass = (active: boolean) =>
    `w-full text-right p-3 rounded-xl border text-xs font-bold transition ${
      active
        ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
        : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
    }`;

  if (readOnly) {
    return (
      <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2" dir="rtl">
        <h4 className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
          <Receipt className="w-4 h-4 text-amber-400" />
          <span>الوضع الضريبي للمنشأة</span>
        </h4>
        <p className="text-xs font-bold text-slate-200">
          {store.vat_enabled === true
            ? `مسجل بضريبة القيمة المضافة 15% (فاتورة ضريبية)${store.tax_number ? ' — الرقم الضريبي: ' + store.tax_number : ''}`
            : 'غير مسجل بضريبة القيمة المضافة (فاتورة مبيعات بدون ضريبة)'}
          {crNumber ? ` — السجل التجاري: ${crNumber}` : ''}
        </p>
        <p className="text-[11px] text-slate-500">يتم تحديد الوضع الضريبي من قبل إدارة الوكالة. للتعديل تواصل معهم.</p>
      </div>
    );
  }

  return (
    <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3" dir="rtl">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
          <Receipt className="w-5 h-5" />
        </div>
        <div>
          <h4 className="text-xs sm:text-sm font-bold text-white">الوضع الضريبي للمنشأة</h4>
          <p className="text-[11px] text-slate-400 mt-0.5">يحدد نوع الفاتورة الصادرة من الكاشير (ضريبية أو مبيعات)</p>
        </div>
      </div>

      <div className="space-y-2">
        <button type="button" onClick={() => setVatEnabled(false)} className={optionClass(!vatEnabled)}>
          غير مسجل بضريبة القيمة المضافة (فاتورة مبيعات بدون ضريبة)
        </button>
        <button type="button" onClick={() => setVatEnabled(true)} className={optionClass(vatEnabled)}>
          مسجل بضريبة القيمة المضافة 15% (فاتورة ضريبية)
        </button>
      </div>

      {vatEnabled && (
        <div className="space-y-2">
          <label className="text-[11px] font-bold text-slate-300 block">الرقم الضريبي (15 رقماً) *</label>
          <input
            type="text"
            inputMode="numeric"
            dir="ltr"
            maxLength={15}
            value={taxNumber}
            onChange={(e) => setTaxNumber(e.target.value.replace(/\D/g, ''))}
            placeholder="3XXXXXXXXXXXXX3"
            className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-sm font-mono text-amber-400 outline-none focus:border-amber-500"
          />
        </div>
      )}

      <div className="space-y-2">
        <label className="text-[11px] font-bold text-slate-300 block">رقم السجل التجاري (اختياري)</label>
        <input
          type="text"
          inputMode="numeric"
          dir="ltr"
          maxLength={10}
          value={crNumber}
          onChange={(e) => setCrNumber(e.target.value.replace(/\D/g, ''))}
          className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-sm font-mono text-slate-200 outline-none focus:border-amber-500"
        />
      </div>

      {error && <p className="text-[11px] font-bold text-rose-400">{error}</p>}
      {success && <p className="text-[11px] font-bold text-emerald-400">{success}</p>}

      <button
        type="button"
        onClick={handleSave}
        disabled={saving}
        className="px-5 py-2.5 rounded-xl text-xs font-black bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 transition active:scale-95 disabled:opacity-50"
      >
        <Save className="w-3.5 h-3.5" />
        <span>{saving ? 'جاري الحفظ...' : 'حفظ الوضع الضريبي 💾'}</span>
      </button>
    </div>
  );
};
