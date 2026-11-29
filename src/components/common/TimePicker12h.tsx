import React from 'react';
import { X } from 'lucide-react';

export const TIME_PICKER_MINUTES = ['00', '15', '25', '30', '45'] as const;

interface Parsed12hTime {
  hour12: string;
  minute: string;
  period: 'AM' | 'PM';
}

function parse24hTime(hhmm?: string | null): Parsed12hTime | null {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const match = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h24 = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h24) || !Number.isFinite(m) || h24 < 0 || h24 > 23 || m < 0 || m > 59) {
    return null;
  }
  const period: 'AM' | 'PM' = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return {
    hour12: String(h12),
    minute: String(m).padStart(2, '0'),
    period,
  };
}

function build24hTime(hour12: string, minute: string, period: 'AM' | 'PM'): string {
  const hNum = Math.min(12, Math.max(1, Number(hour12) || 12));
  let h24 = hNum % 12;
  if (period === 'PM') h24 += 12;
  return `${String(h24).padStart(2, '0')}:${minute.padStart(2, '0')}`;
}

export function formatTime12hAr(hhmm?: string | null): string {
  const parsed = parse24hTime(hhmm);
  if (!parsed) return '';
  return `${parsed.hour12}:${parsed.minute} ${parsed.period === 'AM' ? 'ص' : 'م'}`;
}

export function formatTimeRange12hAr(
  start?: string | null,
  end?: string | null,
  fallback = '24/7'
): string {
  const s = formatTime12hAr(start);
  const e = formatTime12hAr(end);
  if (s && e) return `${s} - ${e}`;
  if (s) return `من ${s}`;
  if (e) return `حتى ${e}`;
  return fallback;
}

interface TimePicker12hProps {
  value: string;
  onChange: (val: string) => void;
  label?: string;
  allowClear?: boolean;
  defaultPeriod?: 'AM' | 'PM';
}

export const TimePicker12h: React.FC<TimePicker12hProps> = ({
  value,
  onChange,
  label,
  allowClear = true,
  defaultPeriod = 'PM',
}) => {
  const parsed = parse24hTime(value);
  const selectedHour = parsed?.hour12 || '';
  const selectedMinute = parsed?.minute || '00';
  const selectedPeriod: 'AM' | 'PM' = parsed?.period || defaultPeriod;

  const minuteOptions: string[] = TIME_PICKER_MINUTES.includes(selectedMinute as any)
    ? [...TIME_PICKER_MINUTES]
    : [selectedMinute, ...TIME_PICKER_MINUTES];

  const handleHourChange = (nextHour: string) => {
    if (!nextHour) {
      onChange('');
      return;
    }
    onChange(build24hTime(nextHour, selectedMinute, selectedPeriod));
  };

  const handleMinuteChange = (nextMinute: string) => {
    const hourToUse = selectedHour || '12';
    onChange(build24hTime(hourToUse, nextMinute, selectedPeriod));
  };

  const handlePeriodChange = (nextPeriod: 'AM' | 'PM') => {
    const hourToUse = selectedHour || '12';
    onChange(build24hTime(hourToUse, selectedMinute, nextPeriod));
  };

  return (
    <div className="space-y-1.5">
      {label && (
        <div className="flex items-center justify-between gap-1">
          <label className="text-[11px] text-slate-400 block">{label}</label>
          {allowClear && value && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="text-[10px] text-slate-400 hover:text-rose-400 inline-flex items-center gap-0.5 transition"
              title="مسح الوقت (24/7)"
            >
              <X className="w-3 h-3" />
              <span>مسح</span>
            </button>
          )}
        </div>
      )}

      <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-xl p-1.5">
        <select
          value={selectedHour}
          onChange={(e) => handleHourChange(e.target.value)}
          className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs font-mono font-bold text-white outline-none text-center"
          aria-label="الساعة"
        >
          <option value="">ساعة</option>
          {Array.from({ length: 12 }, (_, idx) => String(idx + 1)).map((h) => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
        </select>

        <span className="text-slate-500 font-mono font-bold text-xs">:</span>

        <select
          value={selectedHour ? selectedMinute : '00'}
          onChange={(e) => handleMinuteChange(e.target.value)}
          className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs font-mono font-bold text-white outline-none text-center"
          aria-label="الدقيقة"
        >
          {minuteOptions.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>

        <div className="flex items-center bg-slate-950 border border-slate-800 rounded-lg p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => handlePeriodChange('AM')}
            className={`px-2 py-1 rounded-md text-[11px] font-bold transition ${
              selectedPeriod === 'AM' && selectedHour
                ? 'bg-amber-500 text-black'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            ص
          </button>
          <button
            type="button"
            onClick={() => handlePeriodChange('PM')}
            className={`px-2 py-1 rounded-md text-[11px] font-bold transition ${
              selectedPeriod === 'PM' && selectedHour
                ? 'bg-amber-500 text-black'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            م
          </button>
        </div>
      </div>
    </div>
  );
};
