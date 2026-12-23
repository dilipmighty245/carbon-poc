import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Save } from 'lucide-react';
import {
  getFacilityConsumption, saveMeterCalculation,
  type FacilityConsumption, type MeterConsumption,
} from '../../../../api/client';

const WINDOWS = [{ label: '1 h', hours: 1 }, { label: '24 h', hours: 24 }, { label: '7 d', hours: 168 }];

const fmt = (n: number, digits = 2) => n.toLocaleString(undefined, { maximumFractionDigits: digits });

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : '—');

/**
 * Real metered consumption and Scope 2 emissions for one facility. Everything
 * shown is computed by the API from stored gateway readings; nothing here is
 * sample data. Per-meter figures are never summed because main and sub-meters
 * can overlap.
 */
export const FacilityEnergyPanel: React.FC<{ facilityId: string; hasSource: boolean }> = ({ facilityId, hasSource }) => {
  const [hours, setHours] = useState(24);
  const [data, setData] = useState<FacilityConsumption | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState('');

  const load = useCallback((signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    getFacilityConsumption(facilityId, hours, signal)
      .then(setData)
      .catch((e: Error) => { if (e.name !== 'AbortError') { setData(null); setError(e.message); } })
      .finally(() => setLoading(false));
  }, [facilityId, hours]);

  useEffect(() => {
    if (!hasSource) return;
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [hasSource, load]);

  if (!hasSource) {
    return <p className="text-slate-500 leading-relaxed">No gateway is configured for this facility, so there is no metered consumption or emissions to show.</p>;
  }

  const save = async (meterId: string) => {
    setSaveError('');
    try {
      const result = await saveMeterCalculation(facilityId, meterId, hours);
      setSaved((s) => ({ ...s, [meterId]: result.calculation_id || 'saved' }));
    } catch (e) {
      setSaveError((e as Error).message);
    }
  };

  const active = (data?.meters || []).filter((m) => !m.ignored);
  const ignored = (data?.meters || []).filter((m) => m.ignored);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h4 className="font-bold text-slate-900 text-sm">Energy &amp; Scope 2 emissions</h4>
        <div className="flex items-center gap-2">
          <div role="group" aria-label="Period" className="flex rounded-lg border border-slate-200 overflow-hidden">
            {WINDOWS.map((w) => (
              <button key={w.hours} onClick={() => setHours(w.hours)} aria-pressed={hours === w.hours}
                className={`px-2.5 py-1 font-bold ${hours === w.hours ? 'bg-emerald-700 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>
                {w.label}
              </button>
            ))}
          </div>
          <button onClick={() => load()} aria-label="Refresh" className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg border border-slate-200">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && <p role="alert" className="text-rose-700">{error}</p>}
      {!error && loading && !data && <p className="text-slate-500">Calculating from stored readings…</p>}
      {data && (
        <p className="text-slate-500 leading-relaxed">
          Computed from stored readings between {when(data.from)} and {when(data.to)}. Times are server receipt times.
          {data.country ? ` Grid factor country: ${data.country}.` : ' This facility has no country with an emission factor.'}
        </p>
      )}
      {data && active.length === 0 && !loading && (
        <p className="text-slate-500">No meter readings were stored in this period. Nothing is shown rather than a zero.</p>
      )}
      {saveError && <p role="alert" className="text-rose-700">{saveError}</p>}

      {active.map((m) => <MeterCard key={m.meter_id} m={m} savedId={saved[m.meter_id]} onSave={() => save(m.meter_id)} />)}

      {ignored.length > 0 && (
        <p className="text-slate-400 leading-relaxed">
          Not used: {ignored.map((m) => `${m.meter_id} (${m.ignore_reason})`).join('; ')}.
        </p>
      )}
      {data?.note && <p className="text-slate-400">{data.note}</p>}
    </div>
  );
};

const Stat: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <span className="text-[10px] font-mono text-slate-400 uppercase block">{label}</span>
    <span className="font-bold text-slate-900">{children}</span>
  </div>
);

const MeterCard: React.FC<{ m: MeterConsumption; savedId?: string; onSave: () => void }> = ({ m, savedId, onSave }) => {
  const e = m.emissions;
  const excluded = m.excluded_intervals || [];
  return (
    <div className="p-4 bg-slate-50 rounded-xl border border-slate-200/80 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <span className="font-mono font-bold text-slate-900">DEVID {m.meter_id}</span>
          <p className="text-slate-500">{m.description || m.kind || 'Unmapped device'}</p>
        </div>
        {e && (
          <span className={`text-[9px] font-bold px-2 py-0.5 rounded border ${e.complete ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}
            title={e.complete ? 'Every interval in the period is valid' : 'Some intervals were excluded or the readings do not cover the whole period'}>
            {e.complete ? 'Complete' : 'Partial'}
          </span>
        )}
      </div>

      {m.error ? (
        <p className="text-slate-600">{m.error}</p>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Stat label={m.kind === 'electricity' ? 'Energy imported' : 'Volume'}>{fmt(m.valid_quantity, 3)} {m.unit}</Stat>
          {e ? (
            <Stat label={`Emissions (${e.gas_coverage} only)`}>{fmt(e.kg_co2, 3)} kg CO₂</Stat>
          ) : (
            <Stat label="Emissions">No method for this device type</Stat>
          )}
          <Stat label="Readings covered">{when(m.covered_from)} → {when(m.covered_to)}</Stat>
          {e && (
            <Stat label="Factor">
              {e.factors_used.map((f) => (
                <span key={f.FactorID} className="block font-mono text-[11px]" title={f.Extrapolated ? 'Applied to a period the issuer has not yet published' : undefined}>
                  {f.KgPerKWh} kg/kWh · {f.FactorID} · {f.Status}{f.Extrapolated ? ' · latest available' : ''}
                </span>
              ))}
            </Stat>
          )}
        </div>
      )}

      {excluded.length > 0 && (
        <details className="text-slate-600">
          <summary className="cursor-pointer font-bold">{excluded.length} interval(s) excluded</summary>
          <ul className="mt-1 space-y-1 font-mono text-[11px]">
            {excluded.map((x) => <li key={x.start + x.end}>{new Date(x.start).toLocaleTimeString()}–{new Date(x.end).toLocaleTimeString()} · {x.status} · {x.reason}</li>)}
          </ul>
        </details>
      )}
      {e && e.warnings.length > 0 && (
        <details className="text-slate-600">
          <summary className="cursor-pointer font-bold">Notes and assumptions ({e.warnings.length})</summary>
          <ul className="mt-1 list-disc pl-4 space-y-1">{e.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </details>
      )}

      {e && (
        <button onClick={onSave} disabled={!!savedId}
          className="px-3 py-1.5 bg-white hover:bg-emerald-50 text-emerald-800 font-bold rounded-lg border border-emerald-200 flex items-center gap-1.5 disabled:opacity-60">
          <Save className="w-3.5 h-3.5" /><span>{savedId ? 'Calculation saved' : 'Save calculation record'}</span>
        </button>
      )}
    </div>
  );
};
