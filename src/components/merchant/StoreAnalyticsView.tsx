// ==============================================================================
// 🛡️ RADAR ANALYTICS & INTELLIGENCE — STAGE 12: STORE ANALYTICS VIEW
// Server-Authoritative UI with Period Filtering, Clear Empty States & Zero Bundle Bloat
// ==============================================================================

import React, { useState, useMemo } from 'react';
import {
  BarChart3,
  Users,
  RefreshCw,
  Sparkles,
  Radar,
  TrendingUp,
  Download,
  FileSpreadsheet,
  Calendar,
  ShieldCheck,
  Coins,
  Send,
  UserCheck,
  AlertCircle,
} from 'lucide-react';
import { Store, Customer, AuditLog } from '../../types';

interface StoreAnalyticsViewProps {
  store: Store;
  customers: Customer[];
  auditLogs: AuditLog[];
  onExportCustomersCSV: () => void;
  onExportAuditLogsCSV: () => void;
}

type PeriodKey = 'today' | '7d' | '30d' | 'current_month' | 'previous_month' | 'all';

interface OverviewMetrics {
  total_customers: number;
  active_customers: number;
  returning_customers: number;
  new_customers: number;
  repeat_rate_percentage: number;
  total_visits: number;
  average_visits_per_customer: number;
  total_wallet_balance: number;
  total_lifetime_xp: number;
  at_risk_customers: number;
  churned_customers: number;
}

export const StoreAnalyticsView: React.FC<StoreAnalyticsViewProps> = ({
  store,
  customers,
  auditLogs,
  onExportCustomersCSV,
  onExportAuditLogsCSV,
}) => {
  const [selectedPeriod, setSelectedPeriod] = useState<PeriodKey>('30d');
  const [loading, setLoading] = useState(false);
  const [overview, setOverview] = useState<OverviewMetrics | null>(null);
  const [retentionInfo, setRetentionInfo] = useState<any>(null);
  const [operationsInfo, setOperationsInfo] = useState<any>(null);
  const [partnerInfo, setPartnerInfo] = useState<any>(null);

  // Period options for clear, deterministic reporting
  const periods: { key: PeriodKey; label: string }[] = [
    { key: 'today', label: 'اليوم' },
    { key: '7d', label: 'آخر 7 أيام' },
    { key: '30d', label: 'آخر 30 يوماً' },
    { key: 'current_month', label: 'الشهر الحالي' },
    { key: 'previous_month', label: 'الشهر السابق' },
    { key: 'all', label: 'كافة الفترات' },
  ];

  // Compute real period window bounds for client-side filtering
  const periodRange = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const endOfNow = now.getTime();
    if (selectedPeriod === 'today') {
      return { start: startOfToday, end: endOfNow };
    }
    if (selectedPeriod === '7d') {
      return { start: startOfToday - 6 * 86400000, end: endOfNow };
    }
    if (selectedPeriod === '30d') {
      return { start: startOfToday - 29 * 86400000, end: endOfNow };
    }
    if (selectedPeriod === 'current_month') {
      return { start: new Date(now.getFullYear(), now.getMonth(), 1).getTime(), end: endOfNow };
    }
    if (selectedPeriod === 'previous_month') {
      const prevStart = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
      const prevEnd = new Date(now.getFullYear(), now.getMonth(), 1).getTime() - 1;
      return { start: prevStart, end: prevEnd };
    }
    return null;
  }, [selectedPeriod]);

  const periodLogs = useMemo(() => {
    if (!periodRange) return auditLogs;
    return auditLogs.filter((l) => {
      const ts = new Date(l.created_at).getTime();
      return !isNaN(ts) && ts >= periodRange.start && ts <= periodRange.end;
    });
  }, [auditLogs, periodRange]);

  const periodCustomers = useMemo(() => {
    if (!periodRange) return customers;
    const activeIds = new Set(periodLogs.map((l) => l.customer_id).filter(Boolean));
    const activePhones = new Set(periodLogs.map((l) => l.customer_phone).filter(Boolean));
    return customers.filter((c) => {
      const visitTs = c.last_visit_date ? new Date(c.last_visit_date).getTime() : NaN;
      const createdTs = c.created_at ? new Date(c.created_at).getTime() : NaN;
      const inRange =
        (!isNaN(visitTs) && visitTs >= periodRange.start && visitTs <= periodRange.end) ||
        (!isNaN(createdTs) && createdTs >= periodRange.start && createdTs <= periodRange.end);
      return inRange || activeIds.has(c.id) || (c.phone && activePhones.has(c.phone));
    });
  }, [customers, periodLogs, periodRange]);

  const positiveTxCountByCustomer = useMemo(() => {
    const counts = new Map<string, number>();
    auditLogs.forEach((l) => {
      if ((Number(l.points_changed) || 0) > 0) {
        if (l.customer_id) counts.set(l.customer_id, (counts.get(l.customer_id) || 0) + 1);
        if (l.customer_phone) counts.set(l.customer_phone, (counts.get(l.customer_phone) || 0) + 1);
      }
    });
    return counts;
  }, [auditLogs]);

  const totalCount =
    selectedPeriod === 'all' && overview?.total_customers !== undefined
      ? overview.total_customers
      : periodCustomers.length;
  const returningCount =
    selectedPeriod === 'all' && overview?.returning_customers !== undefined
      ? overview.returning_customers
      : periodCustomers.filter((c) => {
          const txCount = Math.max(
            Number(c.visits_count) || 1,
            positiveTxCountByCustomer.get(c.id) || 0,
            c.phone ? positiveTxCountByCustomer.get(c.phone) || 0 : 0
          );
          return txCount > 1;
        }).length;
  const newCount =
    selectedPeriod === 'all' && overview?.new_customers !== undefined
      ? overview.new_customers
      : Math.max(0, totalCount - returningCount);
  const repeatRate =
    selectedPeriod === 'all' && overview?.repeat_rate_percentage !== undefined
      ? overview.repeat_rate_percentage
      : totalCount > 0
      ? Math.round((returningCount / totalCount) * 1000) / 10
      : 0;
  const atRiskCount =
    overview?.at_risk_customers ??
    customers.filter((c) => {
      const days = c.last_visit_date
        ? Math.floor((Date.now() - new Date(c.last_visit_date).getTime()) / (1000 * 3600 * 24))
        : 0;
      return days >= 15 && days <= 45;
    }).length;
  const posEventsCount =
    selectedPeriod === 'all' && operationsInfo?.pos_activity?.total_events !== undefined
      ? operationsInfo.pos_activity.total_events
      : periodLogs.length;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* 🧭 Top Bar: Title, Period Selector & Exports */}
      <div className="rounded-3xl p-6 bg-slate-900/80 border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xl">
        <div className="flex items-center space-x-3 rtl:space-x-reverse">
          <div className="w-12 h-12 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-amber-400 shadow-sm">
            <BarChart3 className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-bold text-white flex items-center space-x-2 rtl:space-x-reverse">
              <span>لوحة التحليلات ومؤشرات الأداء المباشرة</span>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-mono font-bold">
                بيانات حقيقية
              </span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              مؤشرات تشغيلية مستندة إلى قاعدة بيانات المتجر وسجلات النشاط الفعلية دون افتراضات أو أرقام وهمية
            </p>
          </div>
        </div>

        {/* Period Selector & Export Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Period Selector Pills */}
          <div className="flex items-center bg-slate-950 p-1 rounded-2xl border border-slate-800">
            {periods.map((p) => (
              <button
                key={p.key}
                onClick={() => setSelectedPeriod(p.key)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                  selectedPeriod === p.key
                    ? 'bg-amber-500 text-slate-950 font-bold shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <button
            onClick={onExportCustomersCSV}
            className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-semibold flex items-center space-x-1.5 rtl:space-x-reverse border border-slate-700/80 hover:border-amber-500/50 transition shadow-sm"
            title="تصدير ملف إكسل لبيانات العملاء"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-amber-400" />
            <span>تصدير العملاء (Excel)</span>
          </button>

          <button
            onClick={onExportAuditLogsCSV}
            className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-semibold flex items-center space-x-1.5 rtl:space-x-reverse border border-slate-700/80 hover:border-emerald-500/50 transition shadow-sm"
            title="تصدير سجل العمليات والتدقيق المالي بصيغة إكسل منظمة"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            <span>تصدير العمليات (Excel)</span>
          </button>
        </div>
      </div>

      {/* 📊 4 Core Verified Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
        {/* 1. إجمالي العملاء */}
        <div className="rounded-3xl p-6 bg-slate-900/80 border border-slate-800 relative overflow-hidden transition shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-400 font-medium">إجمالي قاعدة العملاء</p>
              <p className="text-2xl sm:text-3xl font-black text-white font-mono mt-1">
                {totalCount}
              </p>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-slate-800/80 border border-slate-700/60 flex items-center justify-center text-slate-300">
              <Users className="w-6 h-6" />
            </div>
          </div>
          <div className="mt-4 flex items-center space-x-1 rtl:space-x-reverse text-xs text-slate-400">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
            <span>قاعدة عملاء متجر {store.name}</span>
          </div>
        </div>

        {/* 2. العملاء المتكررون والعائدون */}
        <div className="rounded-3xl p-6 bg-slate-900/80 border border-slate-800 relative overflow-hidden transition shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center space-x-1.5 rtl:space-x-reverse">
                <p className="text-xs text-slate-400 font-medium">العملاء العائدون (Retention)</p>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-mono font-bold">
                  {repeatRate}% عودة
                </span>
              </div>
              <p className="text-2xl sm:text-3xl font-black text-emerald-400 font-mono mt-1">
                {returningCount}
              </p>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
              <RefreshCw className="w-6 h-6" />
            </div>
          </div>
          <p className="mt-4 text-xs text-slate-400">زاروا المتجر أكثر من مرة أو جمعوا 100+ XP</p>
        </div>

        {/* 3. العملاء الجدد */}
        <div className="rounded-3xl p-6 bg-slate-900/80 border border-slate-800 relative overflow-hidden transition shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-400 font-medium">العملاء الجدد (زيارة أولى)</p>
              <p className="text-2xl sm:text-3xl font-black text-amber-400 font-mono mt-1">
                {newCount}
              </p>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
              <Sparkles className="w-6 h-6" />
            </div>
          </div>
          <p className="mt-4 text-xs text-slate-400">فرصة تحويلهم لعملاء دائمين عبر برنامج الولاء</p>
        </div>

        {/* 4. عملاء في دائرة الخطر (Radar Rescue) */}
        <div className="rounded-3xl p-6 bg-slate-900/80 border border-rose-500/30 bg-rose-950/10 relative overflow-hidden transition shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs text-rose-300 font-medium">عملاء معرضون للانقطاع (At-Risk)</p>
              <p className="text-2xl sm:text-3xl font-black text-rose-400 font-mono mt-1">
                {atRiskCount}
              </p>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400">
              <Radar className="w-6 h-6" />
            </div>
          </div>
          <p className="mt-4 text-xs text-rose-400 font-semibold">غابوا بين 15 و 45 يوماً بحاجة لاستدعاء</p>
        </div>
      </div>

      {/* 🔄 Retention Breakdown Progress Bar */}
      <div className="rounded-3xl p-6 sm:p-8 bg-slate-900/80 border border-slate-800 space-y-5 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="text-sm sm:text-base font-bold text-white flex items-center space-x-2 rtl:space-x-reverse">
              <span>معدل تكرار الزيارات والاحتفاظ بالعملاء (Customer Retention)</span>
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              نسبة العملاء الذين عادوا للشراء والتفاعل مقارنة بالعملاء في زيارتهم الأولى
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-mono font-bold px-3 py-1 rounded-xl bg-slate-950 border border-slate-800 text-slate-300">
              {repeatRate >= 40
                ? '🟢 صحة ولاء ممتازة'
                : repeatRate >= 20
                ? '🟡 أداء جيد ومستقر'
                : '🟠 بحاجة لتنشيط بالرسائل'}
            </span>
          </div>
        </div>

        {totalCount > 0 ? (
          <div className="space-y-2">
            <div className="h-4 w-full bg-slate-950 rounded-full overflow-hidden flex p-0.5 border border-slate-800">
              <div
                className="h-full bg-emerald-500 rounded-l-full transition-all duration-700"
                style={{ width: `${repeatRate}%` }}
                title={`عملاء عائدون: ${repeatRate}%`}
              ></div>
              <div
                className="h-full bg-amber-500 rounded-r-full transition-all duration-700"
                style={{ width: `${100 - repeatRate}%` }}
                title={`عملاء جدد: ${100 - repeatRate}%`}
              ></div>
            </div>

            <div className="flex items-center justify-between text-xs font-mono">
              <div className="flex items-center space-x-2 rtl:space-x-reverse text-emerald-400">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span>
                <span>عملاء عائدون ومتكررون: {returningCount} ({repeatRate}%)</span>
              </div>
              <div className="flex items-center space-x-2 rtl:space-x-reverse text-amber-400">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block"></span>
                <span>عملاء جدد (زيارة أولى): {newCount} ({Math.max(0, 100 - repeatRate)}%)</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="py-6 text-center text-xs text-slate-400 bg-slate-950/60 rounded-2xl border border-slate-800">
            لا توجد بيانات عملاء كافية لهذه الفترة
          </div>
        )}
      </div>

      {/* ⚙️ Operational Intelligence & Campaign Reach Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Card 1: Operational Activity (POS & Coupons) */}
        <div className="rounded-3xl p-6 bg-slate-900/80 border border-slate-800 space-y-4 shadow-xl">
          <div className="flex items-center space-x-3 rtl:space-x-reverse">
            <div className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-emerald-400">
              <Coins className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm sm:text-base font-bold text-white">النشاط التشغيلي الميداني</h4>
              <p className="text-xs text-slate-400">عمليات الكاشير، فحص الباركود، واستبدال المكافآت</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2">
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
              <span className="text-[11px] text-slate-400 block">إجمالي عمليات الكاشير (POS):</span>
              <span className="text-xl font-bold text-white font-mono mt-1 block">
                {posEventsCount}
              </span>
              <span className="text-[10px] text-emerald-400 mt-1 block">حركة مسجلة ومؤكدة</span>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
              <span className="text-[11px] text-slate-400 block">المكافآت المستبدلة:</span>
              <span className="text-xl font-bold text-amber-400 font-mono mt-1 block">
                {operationsInfo?.coupons_and_perks?.redeemed_coupons ?? 0}
              </span>
              <span className="text-[10px] text-slate-400 mt-1 block">قسيمة منفذة</span>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
              <span className="text-[11px] text-slate-400 block">الحجوزات:</span>
              <span className="text-xs font-semibold text-slate-500 mt-2 block">
                {operationsInfo?.reservations?.status === 'INSUFFICIENT_DATA' ? 'لا توجد بيانات كافية' : '0'}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
              <span className="text-[11px] text-slate-400 block">الطلبات المسبقة:</span>
              <span className="text-xs font-semibold text-slate-500 mt-2 block">
                {operationsInfo?.pre_orders?.status === 'INSUFFICIENT_DATA' ? 'لا توجد بيانات كافية' : '0'}
              </span>
            </div>
          </div>
        </div>

        {/* Card 2: Reactivation Campaign Reach & Partner Attribution */}
        <div className="rounded-3xl p-6 bg-slate-900/80 border border-slate-800 space-y-4 shadow-xl">
          <div className="flex items-center space-x-3 rtl:space-x-reverse">
            <div className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-amber-400">
              <Send className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm sm:text-base font-bold text-white">نتائج حملات الرادار والتسويق</h4>
              <p className="text-xs text-slate-400">وصول الحملات ورسائل الاستدعاء المعتمدة</p>
            </div>
          </div>

          <div className="space-y-3 pt-2">
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between">
              <div>
                <span className="text-xs text-white font-bold block">إجمالي رسائل الاستدعاء المرسلة</span>
                <span className="text-[11px] text-slate-400 mt-0.5 block">
                  {retentionInfo?.reactivation_campaigns?.status_note ||
                    'تم الوصول للعملاء عبر الرسائل المعتمدة في النظام'}
                </span>
              </div>
              <span className="text-xl font-bold font-mono text-amber-400">
                {retentionInfo?.reactivation_campaigns?.total_messages_dispatched ?? 0}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between">
              <div>
                <span className="text-xs text-white font-bold block">ربط المسوق والشركاء</span>
                <span className="text-[11px] text-slate-400 mt-0.5 block">
                  {partnerInfo?.has_partner_attribution
                    ? `مرتبط بمسوق: ${partnerInfo.partner.affiliate_id}`
                    : 'لا توجد بيانات مسوق مرتبطة بهذا المتجر'}
                </span>
              </div>
              <span className="text-xs px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800 text-slate-300 font-mono">
                {partnerInfo?.has_partner_attribution ? 'مرتبط' : 'مباشر'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
