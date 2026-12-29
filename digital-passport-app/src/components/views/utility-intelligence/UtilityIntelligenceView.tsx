import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, NavLink, useParams, useSearchParams } from 'react-router-dom';
import { Activity, ArrowLeft, ArrowRight, Droplets, Factory, Flame, Gauge, Layers, RefreshCw, Zap } from 'lucide-react';
import { getOrgFacilities, facilityUtilityRequest, type MeterConsumption } from '../../../api/client';
import type { Facility } from '../organisation/OrgFacilitiesTab';
import { FacilityEnergyPanel } from '../organisation/facility/FacilityEnergyPanel';
import { FacilityStatusBadge } from '../organisation/facility/FacilityStatusBadge';
import { deriveFacilityStatus } from '../organisation/facility/facilityStatus';
import { useFacilityStatuses } from '../organisation/facility/useFacilityStatuses';
import { useFacilityConsumption } from '../organisation/facility/useFacilityConsumption';
import { FacilityConfiguration } from './FacilityConfiguration';
import { FacilityTelemetryPanel } from '../../telemetry/LiveTelemetryModal';

const sections = [
  { id: '', label: 'Overview' },
  { id: 'utilities', label: 'Utility explorer' },
  { id: 'setup', label: 'Industry setup' },
  { id: 'assets', label: 'Assets' },
  { id: 'mappings', label: 'Meter mappings' },
  { id: 'telemetry', label: 'Telemetry' },
  { id: 'energy', label: 'Energy & Emissions' },
];

// Presentation catalog only. Availability comes from server meter profiles,
// never from selecting a template or assuming that equipment is installed.
const utilities = [
  { id: 'electrical', kind: 'electricity', title: 'Electrical energy', icon: Zap, detail: 'Imported energy and location-based Scope 2 from profiled meters.' },
  { id: 'water', kind: 'water_flow', title: 'Water systems', icon: Droplets, detail: 'Consumption from mapped cumulative flow registers.' },
  { id: 'steam', kind: 'boiler_process', title: 'Boiler & steam', icon: Flame, detail: 'Process signals can be inspected. Fuel and steam quantities are needed for efficiency and savings.' },
  { id: 'solvent', kind: '', title: 'Solvent tanks', icon: Layers, detail: 'Requires tank mappings, calibrated levels and material-balance inputs.' },
  { id: 'motors', kind: '', title: 'Motors & pumps', icon: Gauge, detail: 'Requires equipment mapping, energy, run state and operating context.' },
  { id: 'hvac', kind: '', title: 'HVAC & cooling', icon: Activity, detail: 'Requires cooling-system mappings, temperatures and energy inputs.' },
  { id: 'air', kind: '', title: 'Compressed air', icon: Gauge, detail: 'Requires compressor mapping, flow, pressure and energy inputs.' },
  { id: 'thermal', kind: '', title: 'Furnaces & kilns', icon: Flame, detail: 'Requires fuel and production measurements with a defined boundary.' },
  { id: 'dg', kind: '', title: 'Diesel generators', icon: Zap, detail: 'Requires fuel, electrical output and runtime mappings.' },
];

const basePath = (id: string) => `/organisation/facilities/${encodeURIComponent(id)}/utility-intelligence`;
const hasQuantity = (meter: MeterConsumption) => !meter.ignored && !meter.error
  && (meter.interval_counts?.ok ?? 0) > 0 && Number.isFinite(meter.valid_quantity) && !!meter.unit;
const format = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 3 });
const when = (value?: string) => value ? new Date(value).toLocaleString() : 'Not available';

function Card({ title, children }: { title: string; children: ReactNode }) {
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 min-w-0">
    <h3 className="font-bold text-slate-900">{title}</h3>{children}
  </section>;
}

export function UtilityIntelligenceView() {
  const { facilityId = '' } = useParams();
  // Reset all facility-local requests and selection when navigating between sites.
  return <FacilityWorkspace key={facilityId} facilityId={facilityId} />;
}

function FacilityWorkspace({ facilityId }: { facilityId: string }) {
  const { section = '' } = useParams();
  const [search] = useSearchParams();
  const [facility, setFacility] = useState<Facility | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    getOrgFacilities()
      .then((facilities: Facility[]) => {
        if (!cancelled) setFacility(facilities.find(item => item.id === facilityId) ?? null);
      })
      .catch((err: Error) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [facilityId, attempt]);

  const statuses = useFacilityStatuses(facility?.telemetry ? [facilityId] : []);
  const entry = statuses[facilityId];
  const status = deriveFacilityStatus({ hasSource: !!facility?.telemetry, ...entry });
  const base = basePath(facilityId);
  const back = <Link to="/organisation?tab=facilities" className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800 hover:underline">
    <ArrowLeft className="w-4 h-4" />Back to Facilities
  </Link>;

  if (loading) return <div className="space-y-5">{back}<p role="status">Loading facility…</p></div>;
  if (error) return <div className="space-y-5">{back}<p role="alert">Unable to load facility: {error}</p>
    <button className="px-4 py-2 rounded-lg border bg-white" onClick={() => setAttempt(value => value + 1)}>Retry facility</button>
  </div>;
  if (!facility) return <div className="space-y-5">{back}<h1 className="text-xl font-bold">Facility unavailable</h1>
    <p>This facility was not returned for your organisation. It may have been removed or you may not have access.</p>
  </div>;
  if (!sections.some(item => item.id === section)) return <Navigate to={base} replace />;

  return <div className="space-y-6" data-testid="utility-workspace">
    {back}
    <header className="rounded-2xl bg-slate-900 p-6 text-white space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <p className="text-xs uppercase tracking-widest font-bold text-emerald-300">Utility Intelligence</p>
          <h1 className="text-2xl font-bold break-words">{facility.name}</h1>
          <p className="text-sm text-slate-300 break-words">{[facility.type, facility.country, facility.id].filter(Boolean).join(' · ')}</p>
        </div>
        <FacilityStatusBadge status={status} />
      </div>
      <p className="text-sm text-slate-300">{status.detail}</p>
    </header>

    <nav aria-label="Utility Intelligence sections" className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
      {sections.map(item => <NavLink key={item.id} end to={`${base}${item.id ? `/${item.id}` : ''}`}
        className={({ isActive }) => `rounded-lg px-4 py-2 text-sm font-bold ${isActive ? 'bg-emerald-700 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-emerald-50'}`}>
        {item.label}
      </NavLink>)}
    </nav>

    {['setup','assets','mappings'].includes(section) && <FacilityConfiguration key={facility.id} facilityId={facility.id} section={section} gateway={facility.telemetry?.gateway_serial} />}
    {(section === '' || section === 'utilities') && <UtilityPortfolio facility={facility} overview={section === ''} />}
    {section === 'telemetry' && <div className="space-y-3">
      <h2 className="text-xl font-bold text-slate-900">Telemetry monitor</h2>
      {facility.telemetry
        ? <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <FacilityTelemetryPanel key={`${facility.id}:${search.get('meter') || ''}`} facilityId={facility.id} initialMeterId={search.get('meter') || ''} />
        </div>
        : <NoSource />}
    </div>}
    {section === 'energy' && <div className="space-y-4">
      <h2 className="text-xl font-bold text-slate-900">Energy & Emissions</h2>
      <Card title="Metered consumption and calculation records">
        <FacilityEnergyPanel key={facility.id} facilityId={facility.id} hasSource={!!facility.telemetry} />
      </Card>
      <Card title="From facility readings to a product passport">
        <p className="text-sm text-slate-600">Product batches use their production window to select meter readings. The passport records the meter, calculation period, factors and assumptions. A saved facility calculation is not an issued passport or verified savings.</p>
        <Link to="/products/new" className="inline-flex items-center gap-2 text-sm font-bold text-emerald-800 hover:underline">Open batch setup<ArrowRight className="w-4 h-4" /></Link>
      </Card>
    </div>}
  </div>;
}

function NoSource() {
  return <Card title="Telemetry source needed"><p className="text-sm text-slate-600">No gateway is configured for this facility. Utility readings and calculations will appear after a source and usable meter mappings are available.</p></Card>;
}

function UtilityPortfolio({ facility, overview }: { facility: Facility; overview: boolean }) {
  const [hours, setHours] = useState(24);
  const { data, error, loading, refresh } = useFacilityConsumption(facility.id, hours, !!facility.telemetry);
  const meters = data?.meters ?? [];
  const usable = meters.filter(hasQuantity);
  const needsReview = meters.filter(meter => !hasQuantity(meter) || (meter.excluded_intervals?.length ?? 0) > 0
    || meter.emissions?.complete === false || (meter.assumptions?.length ?? 0) > 0);
  const unmatched = meters.filter(meter => !utilities.some(utility => utility.kind && utility.kind === meter.kind));
  const shown = overview ? utilities.filter(utility => utility.kind && meters.some(meter => meter.kind === utility.kind)) : utilities;
  const base = basePath(facility.id);

  return <div className="space-y-5">
    <div className="flex flex-wrap justify-between items-center gap-3">
      <h2 className="text-xl font-bold text-slate-900">{overview ? 'Facility overview' : 'Utility explorer'}</h2>
      {facility.telemetry && <div className="flex items-center gap-2">
        <label className="text-sm text-slate-600">Consumption period
          <select value={hours} onChange={event => setHours(Number(event.target.value))} className="ml-2 border border-slate-200 rounded-lg bg-white px-3 py-2">
            <option value={1}>Last hour</option><option value={24}>Last 24 hours</option><option value={168}>Last 7 days</option>
          </select>
        </label>
        <button onClick={refresh} disabled={loading} aria-label="Refresh utility readings" className="rounded-lg border border-slate-200 p-2 bg-white disabled:opacity-50">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>}
    </div>
    <ConfigurationSummary facilityId={facility.id} />
    {!facility.telemetry ? <NoSource /> : error ? <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-rose-800">
      Utility readings unavailable: {error}. Use refresh to retry.
    </div> : loading ? <p role="status" className="p-4 text-slate-500">Loading utility readings…</p> : data && <>
      <p className="text-sm text-slate-500">{when(data.from)} → {when(data.to)} · Server receipt time. Figures cover only usable intervals; meters are not added together.</p>
      {overview && <>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[['Meters observed', meters.length], ['Meters with usable intervals', usable.length], ['Meters needing review', needsReview.length]].map(([label, value]) =>
            <Card key={label} title={String(label)}><p className="text-3xl font-bold text-slate-900">{value}</p><p className="text-xs text-slate-500">In the selected period</p></Card>)}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card title="Source & data readiness">
            <p className="text-sm text-slate-600">Gateway <strong>{data.gateway_serial || facility.telemetry?.gateway_serial || 'Unknown'}</strong> · {facility.telemetry?.device}</p>
            <p className="text-sm text-slate-600">Data freshness is shown above. Consumption uses stored receipts; review gaps, mapping assumptions and meter boundaries before using the results.</p>
            <Link to={`${base}/telemetry`} className="text-sm font-bold text-emerald-800 hover:underline">Inspect telemetry →</Link>
          </Card>
          <Card title="Carbon accounting">
            <p className="text-sm text-slate-600">Profiled electricity meters can contribute location-based Scope 2. Water consumption has no emissions method here. Boiler fuel savings need measured fuel and operating context.</p>
            <Link to={`${base}/energy`} className="text-sm font-bold text-emerald-800 hover:underline">Review energy & emissions →</Link>
          </Card>
        </div>
      </>}
      {meters.length === 0 && <Card title="No readings in this period"><p className="text-sm text-slate-600">No stored meter readings were returned. Try a longer period or inspect the source status. Consumption is unavailable.</p></Card>}
    </>}

    {/* Do not turn API failure into a misleading inventory of absent utilities. */}
    {!loading && !error && facility.telemetry && data && <>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {shown.map(utility => <Card key={utility.id} title={utility.title}>
          <div className="flex items-start gap-3 text-slate-500"><utility.icon className="w-5 h-5 shrink-0 text-emerald-700" /><p className="text-sm">{utility.detail}</p></div>
          {meters.filter(meter => utility.kind && meter.kind === utility.kind).length === 0
            ? <p className="text-sm text-slate-500 border-t border-slate-100 pt-3">No mapped readings in this period. Equipment availability has not been established.</p>
            : meters.filter(meter => utility.kind && meter.kind === utility.kind).map(meter => <UtilityMeter key={meter.meter_id} meter={meter} base={base} />)}
        </Card>)}
      </div>
      {unmatched.length > 0 && <Card title="Unclassified meters">
        <p className="text-sm text-slate-600">Meters without a consumption utility classification. Configure or review their mappings.</p>
        {unmatched.map(meter => <UtilityMeter key={meter.meter_id} meter={meter} base={base} />)}
      </Card>}
      {overview && <Link to={`${base}/utilities`} className="inline-flex items-center gap-2 text-sm font-bold text-emerald-800 hover:underline"><Factory className="w-4 h-4" />Explore all utility types<ArrowRight className="w-4 h-4" /></Link>}
    </>}
  </div>;
}

function ConfigurationSummary({ facilityId }: { facilityId: string }) {
  const [data, setData] = useState<{ industry: string; utilities: string[]; assets: { utility: string; archived: boolean }[] } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      facilityUtilityRequest<{ industry: string; utilities: string[] }>(facilityId, 'utility-configuration', 'GET', undefined, controller.signal),
      facilityUtilityRequest<{ utility: string; archived: boolean }[]>(facilityId, 'assets', 'GET', undefined, controller.signal),
    ]).then(([setup, assets]) => { if (!controller.signal.aborted) setData({ ...setup, assets }); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [facilityId]);
  return <Card title="Facility configuration">
    {error ? <p>Configuration unavailable: {error}</p> : !data ? <p>Loading configuration…</p> : <>
      <p>{data.industry || 'Industry not configured'} · {data.assets.filter(a => !a.archived).length} registered active assets</p>
      <ul className="text-sm space-y-1">{(data.utilities || []).map(id => <li key={id}>{utilities.find(u => u.id === id)?.title || id}: {data.assets.filter(a => !a.archived && a.utility === id).length} assets</li>)}</ul>
      {!data.utilities?.length && <p>No utilities selected yet.</p>}
    </>}
    <Link className="text-emerald-800 underline" to={`${basePath(facilityId)}/setup`}>Configure industry and utilities</Link>
  </Card>;
}

function UtilityMeter({ meter, base }: { meter: MeterConsumption; base: string }) {
  const available = hasQuantity(meter);
  const assumptions = meter.assumptions ?? [];
  const excluded = meter.excluded_intervals ?? [];
  return <article aria-label={`Meter ${meter.meter_id}`} className="border-t border-slate-100 pt-3 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="font-mono font-bold text-sm text-slate-800">DEVID {meter.meter_id}</h4>
      <span className={`text-xs rounded-full px-2 py-1 ${available ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>
        {meter.ignored ? 'Excluded' : available ? 'Usable intervals' : 'Unavailable'}
      </span>
    </div>
    {meter.source_mode && <p className="text-xs text-slate-500">Source: {meter.source_mode} · Role: {meter.meter_role}</p>}
    {meter.simulated && <p className="font-semibold text-xs text-amber-800">Simulated source · demonstration calculation</p>}
    {meter.description && <p className="text-xs text-slate-500">{meter.description}</p>}
    {available ? <>
      <p className="text-2xl font-bold text-slate-900">{format(meter.valid_quantity)} <span className="text-base">{meter.unit}</span></p>
      <p className="text-xs text-slate-500">Covered receipts: {when(meter.covered_from)} → {when(meter.covered_to)}</p>
      {meter.emissions && <p className="text-sm text-slate-600">{format(meter.emissions.kg_co2)} kg CO₂ · {meter.emissions.gas_coverage} only · {meter.emissions.complete ? 'Complete period' : 'Partial period'}</p>}
    </> : <p className="text-sm text-slate-600">{meter.ignore_reason || meter.error || 'No usable consumption intervals in this period.'}</p>}
    {meter.error?.includes('mapping required') && <Link className="text-sm text-emerald-800 underline" to={`${base}/mappings`}>Configure meter mapping</Link>}
    {meter.profile_version && <p className="text-xs text-slate-500">Mapping version: {meter.profile_version}</p>}
    {excluded.length > 0 && <details className="text-sm text-amber-800">
      <summary className="cursor-pointer">{excluded.length} excluded interval(s)</summary>
      <ul className="mt-2 space-y-1">{excluded.map((interval, index) => <li key={index}>{when(interval.start)} → {when(interval.end)}: {interval.reason}</li>)}</ul>
    </details>}
    {assumptions.length > 0 && <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
      <p className="font-bold mb-1">Mapping assumptions — confirmation needed</p>
      <ul className="list-disc pl-4 space-y-1">{assumptions.map(assumption => <li key={assumption}>{assumption}</li>)}</ul>
    </div>}
    <Link to={`${base}/telemetry?${new URLSearchParams({ meter: meter.meter_id })}`} className="text-sm font-bold text-emerald-800 hover:underline">Inspect meter telemetry →</Link>
  </article>;
}
