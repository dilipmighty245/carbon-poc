import React from 'react';
import type { FacilityStatus, StatusTone } from './facilityStatus';

const TONES: Record<StatusTone, string> = {
  ok: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  warn: 'bg-amber-50 text-amber-800 border-amber-200',
  bad: 'bg-rose-50 text-rose-700 border-rose-200',
  neutral: 'bg-slate-100 text-slate-600 border-slate-200',
};

export const FacilityStatusBadge: React.FC<{ status: FacilityStatus; compact?: boolean }> = ({ status, compact }) => (
  <span
    data-testid="facility-status"
    data-status={status.key}
    title={status.detail}
    className={`${compact ? 'text-[10px] px-2 py-0.5 rounded' : 'text-[10px] px-2.5 py-1 rounded-md'} font-bold border whitespace-nowrap ${TONES[status.tone]}`}
  >
    {status.label}
  </span>
);
