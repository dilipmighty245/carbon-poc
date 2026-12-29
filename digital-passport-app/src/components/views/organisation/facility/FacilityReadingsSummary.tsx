import type { MeterConsumption } from '../../../../api/client';
import { useFacilityConsumption } from './useFacilityConsumption';
import { FacilityRawReadings } from './FacilityRawReadings';

const format = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 3 });

/** Facility cards and rows use stored device readings, never saved profile totals. */
export function FacilityReadingsSummary({ facilityId, hasSource }: { facilityId: string; hasSource: boolean }) {
  const { data, error, loading, refresh } = useFacilityConsumption(facilityId, 24, hasSource, 60_000);
  if (!hasSource) return <p className="text-xs text-slate-500">No telemetry source configured.</p>;
  return <section aria-label="Metered consumption" className="space-y-2 text-xs" onClick={event => event.stopPropagation()}>
    <FacilityRawReadings facilityId={facilityId} enabled={hasSource} />
    <div className="flex items-center justify-between gap-2">
      <h4 className="font-bold text-slate-700">Metered consumption · last 24 hours</h4>
      <button type="button" onClick={refresh} disabled={loading} aria-label="Refresh metered consumption"
        className="font-semibold text-emerald-800 hover:underline disabled:opacity-50">Refresh</button>
    </div>
    {loading && <p role="status" className="text-slate-500">Loading device readings…</p>}
    {error && <p role="alert" className="text-amber-800">Readings unavailable: {error}</p>}
    {data && <>
      <p className="text-[10px] text-slate-500">{new Date(data.from).toLocaleString()} → {new Date(data.to).toLocaleString()} · receipt time</p>
      {data.meters.length === 0 ? <p className="text-slate-500">No stored meter readings in this period.</p>
        : <div className="divide-y divide-slate-100">{data.meters.map(meter => <MeterSummary key={meter.meter_id} meter={meter} />)}</div>}
      {data.meters.length > 0 && <p className="text-[10px] text-slate-500">Per-meter results; overlapping meters are not summed. Updates every minute.</p>}
    </>}
  </section>;
}

function MeterSummary({ meter }: { meter: MeterConsumption }) {
  const available = !meter.ignored && !meter.error && (meter.interval_counts?.ok ?? 0) > 0
    && Number.isFinite(meter.valid_quantity) && !!meter.unit;
  const e = meter.emissions;
  const assumptions = meter.assumptions ?? [];
  const warnings = e?.warnings ?? [];
  const excluded = meter.excluded_intervals ?? [];
  return <div className="py-2 space-y-1" data-testid={`facility-meter-${meter.meter_id}`}>
    <div className="flex flex-wrap justify-between gap-2">
      <span className="font-mono font-bold text-slate-700">DEVID {meter.meter_id}</span>
      <strong className={available ? 'text-emerald-800' : 'text-slate-500'}>
        {available ? `${format(meter.valid_quantity)} ${meter.unit}` : meter.ignored ? 'Excluded from consumption' : 'Unavailable for consumption'}
      </strong>
    </div>
    {meter.description && <p className="text-slate-600">{meter.description}</p>}
    {meter.simulated && <p className="font-semibold text-amber-800">Simulated source · demonstration calculation</p>}
    {!available && <p className="text-slate-500">{meter.ignore_reason || meter.error || 'No usable consumption intervals.'}</p>}
    {available && e && <p className="text-slate-600">{format(e.kg_co2)} kg CO₂ · {e.gas_coverage} only · {e.complete ? 'Complete period' : 'Partial period'}</p>}
    {available && !e && <p className="text-slate-500">No emissions method for this meter type.</p>}
    {(assumptions.length > 0 || warnings.length > 0 || excluded.length > 0) && <details className="text-amber-800">
      <summary className="cursor-pointer">Quality & mapping notes{excluded.length ? ` · ${excluded.length} excluded interval(s)` : ''}</summary>
      <ul className="mt-1 list-disc pl-4 space-y-1">
        {assumptions.map(note => <li key={note}>{note}</li>)}
        {warnings.filter(note => !assumptions.some(assumption => note === `assumption: ${assumption}`)).map(note => <li key={note}>{note}</li>)}
        {excluded.map((interval, index) => <li key={index}>{interval.status}: {interval.reason}</li>)}
      </ul>
    </details>}
  </div>;
}
