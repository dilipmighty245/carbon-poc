import React from 'react';

export type DataState = 'live' | 'receipt-time' | 'unavailable';

const STATES: Record<DataState, { label: string; hint: string; cls: string }> = {
  live: {
    label: 'Live',
    hint: 'Received from a connected source',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  'receipt-time': {
    label: 'Raw · receipt time',
    hint: 'Raw device values stored with server receipt time. Observed time and quality flags are not yet available.',
    cls: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  unavailable: {
    label: 'Not available',
    hint: 'No data source is connected for this value',
    cls: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

export const DataStateBadge: React.FC<{ state: DataState }> = ({ state }) => {
  const s = STATES[state];
  return (
    <span title={s.hint} className={`text-[9px] font-bold px-2 py-0.5 rounded border ${s.cls}`}>
      {s.label}
    </span>
  );
};

/** Unknown must not be displayed as zero: the backend defaults these to "0 tCO₂e" / 0. */
export function isEmissionsUnknown(value?: string): boolean {
  if (!value) return true;
  const n = parseFloat(value.replace(/,/g, ''));
  return Number.isNaN(n) || n === 0;
}
