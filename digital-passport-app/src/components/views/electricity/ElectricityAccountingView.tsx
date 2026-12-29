import { useEffect, useId, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiRequestError, electricityRequest, getOrgFacilities, getFacilityConsumption, type FacilityConsumption } from '../../../api/client';

interface Allocation { mode: string; numerator: number; denominator: number; basis: string; justification: string; approved_by: string; evidence_ref: string }
interface Input { batch_id: string; product: string; meter_id: string; from: string; to: string; time_zone: string; output_quantity: number; output_unit: string; production_evidence: string; allocation: Allocation }
interface Batch { id: string; facility_id: string; revision: number; input: Input; state: string; previous_id?: string; evidence_id?: string; updated_at: string }
interface Result { source_mode?: string; boundary: string; meter_kwh: number; allocation_share: number; allocated_kwh: number; kg_co2: number; intensity: number; intensity_unit: string; gas_coverage: string; complete_intervals: boolean; simulated: boolean; warnings: string[] }
interface Diagnostics { candidate_count: number; accepted_intervals: number; skipped_offline: number; skipped_missing: number; exclusions: Record<string, number>; timestamp_basis: string; time_zone: string }
interface Preview { result: Result; diagnostics: Diagnostics; intervals: unknown[]; mappings: unknown[]; factors: unknown[] }
interface Evidence { id: string; content_hash: string; reproduced: boolean; reproduced_result: Result; manifest: { batch: Batch; frozen_at: string; readings: { id: string; received_at: string; payload: Record<string, unknown> }[]; mappings: unknown[]; factors: unknown[]; intervals: unknown[] } }
interface Facility { id: string; name: string; telemetry?: { gateway_serial?: string } }
const local = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const number = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 6 });
const field = 'w-full rounded-lg border border-slate-300 px-3 py-2 bg-white min-w-0';
const button = 'rounded-lg px-4 py-2 bg-emerald-700 text-white font-semibold disabled:opacity-50';
const blank = (): Input => ({ batch_id: '', product: '', meter_id: '', from: '', to: '', time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone, output_quantity: 0, output_unit: '', production_evidence: '', allocation: { mode: '', numerator: 0, denominator: 0, basis: '', justification: '', approved_by: '', evidence_ref: '' } });
function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) { const id = useId(); return <div className="space-y-1 min-w-0"><label className="block text-sm font-medium" htmlFor={id}>{label}</label>{children(id)}</div>; }
function ResultCard({ result }: { result: Result }) { return <section className="rounded-xl border bg-white p-4 space-y-2" aria-label="Electricity contribution result"><h3 className="font-bold">Electricity contribution only</h3><p>{result.boundary}</p><p className="font-semibold">{number(result.meter_kwh)} kWh at meter × {number(result.allocation_share * 100)}% = {number(result.allocated_kwh)} allocated kWh</p><p>{number(result.kg_co2)} kg {result.gas_coverage} · {number(result.intensity)} {result.intensity_unit}</p><p>{result.complete_intervals ? 'Usable coverage for selected interval' : 'Partial interval coverage'} · {result.simulated ? 'Simulated source · demonstration result' : `Source mode: ${result.source_mode || 'not confirmed'}`}</p><ul className="list-disc pl-5 text-sm text-amber-900">{result.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul><p className="text-sm font-semibold">Materials, fuel and other life-cycle inputs remain outside this result.</p></section>; }
function DiagnosticCard({ data }: { data: Diagnostics }) { return <section className="rounded-lg bg-amber-50 p-3 text-sm" aria-label="Meter eligibility diagnostics"><p>{data.candidate_count} candidate readings · {data.accepted_intervals} accepted intervals · {data.skipped_offline} skipped offline · {data.skipped_missing} skipped missing</p><p>Timestamp basis: {data.timestamp_basis || 'server_received_at'} · Production time zone: {data.time_zone || 'not available'}</p>{Object.entries(data.exclusions || {}).map(([key, count]) => <p key={key}>{key}: {count}</p>)}</section>; }

function RequestFailure({ error, title }: { error: Error; title?: string }) {
  return <div role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-900 space-y-2">
    {title && <p className="font-semibold">{title}</p>}<p>{error.message}</p>
    {error instanceof ApiRequestError && <details className="text-xs"><summary className="cursor-pointer">Technical details for support</summary><p className="font-mono break-all">{error.method} {error.path} · {error.status ? `HTTP ${error.status}` : 'No response'} · {error.code}</p></details>}
  </div>;
}

export function ElectricityAccountingView({ initialTab = 'facility' }: { initialTab?: string }) {
  const [query, setQuery] = useSearchParams();
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [loadError, setLoadError] = useState('');
  useEffect(() => { let active = true; getOrgFacilities().then((data: Facility[]) => { if (active) setFacilities(data); }).catch((e: Error) => { if (active) setLoadError(e.message); }); return () => { active = false; }; }, []);
  const facilityId = query.get('facility') || '';
  return <main className="space-y-5 min-w-0"><header className="space-y-2"><h1 className="text-2xl font-bold">Electricity accounting</h1><p>Facility-period electricity and documented batch contributions from stored telemetry.</p><p className="text-sm text-amber-900">Electricity-only coverage. Scope 1, materials, other Scope 3 inputs and a complete PCF are not included.</p></header>
    {loadError && <p role="alert">Unable to load facilities: {loadError}</p>}
    <Field label="Operating facility">{id => <select id={id} className={field} value={facilityId} onChange={e => setQuery({ facility: e.target.value })}><option value="">Select your facility</option>{facilities.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select>}</Field>
    {!facilityId ? <p>Select a facility to inspect actual stored readings. No sample totals are displayed.</p> : <Workspace key={facilityId} facility={facilities.find(f => f.id === facilityId)} facilityId={facilityId} initialTab={initialTab} />}
  </main>;
}
function Workspace({ facilityId, facility, initialTab }: { facilityId: string; facility?: Facility; initialTab: string }) {
  const [tab, setTab] = useState(initialTab);
  const [from, setFrom] = useState(() => local(new Date(Date.now() - 24 * 3600000)));
  const [to, setTo] = useState(() => local(new Date()));
  const [data, setData] = useState<FacilityConsumption | null>(null);
  const [records, setRecords] = useState<Batch[]>([]);
  const [recordsLoading, setRecordsLoading] = useState(true);
  const [recordsError, setRecordsError] = useState<Error | null>(null);
  const [recordsAttempt, setRecordsAttempt] = useState(0);
  const [input, setInput] = useState<Input>(blank);
  const [editing, setEditing] = useState<Batch | null>(null);
  const [previous, setPrevious] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [diagnostics, setDiagnostics] = useState<Diagnostics | null>(null);
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [message, setMessage] = useState('');
  const [acknowledge, setAcknowledge] = useState(false);
  const role = (localStorage.getItem('saurient_user_role') || '').toLowerCase().replaceAll(' ', '');
  const canWrite = ['organisationowner', 'organisationadmin', 'facilitymanager'].includes(role) && !recordsLoading && !recordsError;
  const perform = async (action: () => Promise<void>) => { setBusy(true); setError(null); setMessage(''); try { await action(); } catch (e) { const err = e as Error & { diagnostics?: Diagnostics }; setError(err); if (err.diagnostics) setDiagnostics(err.diagnostics); } finally { setBusy(false); } };
  const loadRecords = async () => {
    setRecordsLoading(true); setRecordsError(null);
    try { setRecords(await electricityRequest<Batch[]>(facilityId, 'batches')); }
    catch (e) { setRecordsError(e instanceof Error ? e : new Error('Unable to load saved batch contributions. Try again.')); }
    finally { setRecordsLoading(false); }
  };
  useEffect(() => {
    const c = new AbortController(); setRecordsLoading(true); setRecordsError(null);
    electricityRequest<Batch[]>(facilityId, 'batches', 'GET', undefined, c.signal)
      .then(data => { if (!c.signal.aborted) setRecords(data); })
      .catch(e => { if (!c.signal.aborted) setRecordsError(e instanceof Error ? e : new Error('Unable to load saved batch contributions. Try again.')); })
      .finally(() => { if (!c.signal.aborted) setRecordsLoading(false); });
    return () => c.abort();
  }, [facilityId, recordsAttempt]);
  const update = (patch: Partial<Input>) => { setInput(i => ({ ...i, ...patch })); setPreview(null); setDiagnostics(null); setAcknowledge(false); };
  const allocation = (patch: Partial<Allocation>) => update({ allocation: { ...input.allocation, ...patch } });
  const edit = (batch: Batch, successor = false) => { setInput(structuredClone(batch.input)); setEditing(successor ? null : batch); setPrevious(successor ? batch.id : batch.previous_id || ''); setPreview(null); setEvidence(null); setDiagnostics(null); setAcknowledge(false); setTab('batch'); };
  const loadPeriod = () => perform(async () => {
    const a = new Date(from), b = new Date(to);
    if (!from || !to || !Number.isFinite(a.getTime()) || !Number.isFinite(b.getTime()) || a >= b || b.getTime() > Date.now() || b.getTime() - a.getTime() > 31 * 86400000) throw new Error('Choose a valid start before end, at most 31 days, ending no later than now.');
    setData(null); setData(await getFacilityConsumption(facilityId, { from: a.toISOString(), to: b.toISOString() }));
  });
  const act = (name: 'preview' | 'freeze') => perform(async () => {
    if (!editing) throw new Error('Save the draft first.');
    if (JSON.stringify(input) !== JSON.stringify(editing.input)) throw new Error('Save your edited production and allocation inputs before calculating.');
    if (name === 'preview') { setPreview(null); setDiagnostics(null); const result = await electricityRequest<Preview>(facilityId, `batches/${editing.id}/preview`, 'POST', { revision: editing.revision }); setPreview(result); setDiagnostics(result.diagnostics); }
    else { const frozen = await electricityRequest<Batch>(facilityId, `batches/${editing.id}/freeze`, 'POST', { revision: editing.revision, acknowledge_limitations: acknowledge }); setEditing(frozen); await loadRecords(); setEvidence(await electricityRequest<Evidence>(facilityId, `evidence/${frozen.evidence_id}`)); setMessage('Electricity evidence frozen. This is not an independently verified PCF.'); }
  });
  return <div className="space-y-5 min-w-0">
    <nav className="flex gap-2" aria-label="Electricity sections"><button className={button} aria-pressed={tab === 'facility'} onClick={() => setTab('facility')}>Facility electricity</button><button className={button} aria-pressed={tab === 'batch'} onClick={() => setTab('batch')}>Batch contributions & evidence</button></nav>
    <p className="text-sm">Gateway: {facility?.telemetry?.gateway_serial || 'not configured'} · Receipts are stored in UTC. Display time zone: {Intl.DateTimeFormat().resolvedOptions().timeZone}.</p>
    {error && <RequestFailure error={error} />}{message && <p role="status">{message}</p>}
    {tab === 'facility' && <section className="space-y-4"><h2 className="text-xl font-bold">Facility-period electricity</h2><div className="grid sm:grid-cols-3 gap-3"><Field label="Reporting start">{id => <input id={id} className={field} type="datetime-local" value={from} onChange={e => { setFrom(e.target.value); setData(null); }} />}</Field><Field label="Reporting end">{id => <input id={id} className={field} type="datetime-local" value={to} onChange={e => { setTo(e.target.value); setData(null); }} />}</Field><button className={button} disabled={busy} onClick={loadPeriod}>Load electricity</button></div>
      <p className="text-sm">Per-meter results are not added together. Main and submeter coverage may overlap. Invoices are not added as another copy of metered consumption.</p>
      {!data && <p>Load a period to calculate from received readings.</p>}{data && !data.meters.length && <p>No readings in this reporting period. Consumption is unavailable.</p>}
      <div className="grid lg:grid-cols-2 gap-3">{data?.meters.map(m => <article key={m.meter_id} className="rounded-xl border p-4 bg-white space-y-2"><h3 className="font-bold">Meter {m.meter_id} · {m.description || m.kind || 'Mapping required'}</h3>{m.error || m.ignored ? <><p>{m.error || m.ignore_reason}</p><Link className="text-emerald-800 underline" to={`/organisation/facilities/${facilityId}/utility-intelligence/mappings`}>Review meter mapping</Link></> : m.kind !== 'electricity' ? <p>Non-electricity meter: outside this accounting view.</p> : <><p>Source: {m.source_mode || 'not confirmed'} · {m.meter_role}</p>{(m.interval_counts?.ok || 0) > 0 ? <><p className="text-xl font-bold">{number(m.valid_quantity)} {m.unit}</p><p>{m.emissions ? `${number(m.emissions.kg_co2)} kg ${m.emissions.gas_coverage} · ${m.emissions.complete ? 'covered intervals' : 'partial coverage'}` : 'Emissions factor unavailable'}</p><p>{m.covered_from && new Date(m.covered_from).toLocaleString()} → {m.covered_to && new Date(m.covered_to).toLocaleString()} · receipt time</p></> : <p>No usable intervals; no consumption result.</p>}<details><summary>Factors, quality and exclusions</summary><pre className="whitespace-pre-wrap break-all text-xs">{JSON.stringify({ factors: m.emissions?.factors_used, warnings: m.emissions?.warnings, interval_counts: m.interval_counts, exclusions: m.excluded_intervals, assumptions: m.assumptions, mappings: m.mapping_snapshots }, null, 2)}</pre></details><button className={button} disabled={!canWrite || busy} onClick={() => { setEditing(null); setPrevious(''); setInput({ ...blank(), meter_id: m.meter_id, from: data.from, to: data.to }); setPreview(null); setEvidence(null); setDiagnostics(null); setTab('batch'); }}>Prepare batch contribution</button></>}</article>)}</div>
      <p className="rounded-lg bg-amber-50 p-3">Scope 1 and other life-cycle categories: missing from this electricity-only view. A facility total or complete PCF is not calculated here.</p>
    </section>}
    {tab === 'batch' && <section className="space-y-4"><h2 className="text-xl font-bold">Document the actual batch and allocation</h2>{recordsError && <p className="text-amber-900">Batch actions are unavailable until saved records can be loaded. Use Retry loading records below.</p>}<p>Use production-sheet quantities and times. Enter the registered meter ID or prepare a contribution from the facility-period result.</p>
      <form className="rounded-xl border p-4 bg-white space-y-4" onSubmit={e => { e.preventDefault(); void perform(async () => { if (!input.from || !input.to) throw new Error('Actual production start and end are required.'); const saved = await electricityRequest<Batch>(facilityId, editing ? `batches/${editing.id}` : 'batches', editing ? 'PUT' : 'POST', { revision: editing?.revision || 0, input, previous_id: previous }); setEditing(saved); setInput(saved.input); setPreview(null); setDiagnostics(null); setAcknowledge(false); await loadRecords(); setMessage('Electricity contribution draft saved.'); }); }}>
      <fieldset disabled={!canWrite || busy || editing?.state === 'frozen'} className="grid sm:grid-cols-2 gap-3 min-w-0">
        <Field label="Batch identifier (production sheet)">{id => <input id={id} className={field} required maxLength={120} value={input.batch_id} onChange={e => update({ batch_id: e.target.value })} />}</Field>
        <Field label="Product name">{id => <input id={id} className={field} required maxLength={120} value={input.product} onChange={e => update({ product: e.target.value })} />}</Field>
        <Field label="Meter ID (DEVID)">{id => <input id={id} className={field} required maxLength={64} value={input.meter_id} onChange={e => update({ meter_id: e.target.value })} />}</Field>
        <Field label="Production time zone">{id => <input id={id} className={field} required value={input.time_zone} onChange={e => update({ time_zone: e.target.value })} />}</Field>
        <Field label="Actual production start">{id => <input id={id} className={field} required type="datetime-local" value={input.from ? local(new Date(input.from)) : ''} onChange={e => update({ from: e.target.value ? new Date(e.target.value).toISOString() : '' })} />}</Field>
        <Field label="Actual production end">{id => <input id={id} className={field} required type="datetime-local" value={input.to ? local(new Date(input.to)) : ''} onChange={e => update({ to: e.target.value ? new Date(e.target.value).toISOString() : '' })} />}</Field>
        <Field label="Good output quantity">{id => <input id={id} className={field} required type="number" min="0.000000001" step="any" value={input.output_quantity || ''} onChange={e => update({ output_quantity: Number(e.target.value) })} />}</Field>
        <Field label="Declared output unit">{id => <input id={id} className={field} required maxLength={32} placeholder="kg, tonne, item…" value={input.output_unit} onChange={e => update({ output_unit: e.target.value })} />}</Field>
        <Field label="Production evidence reference">{id => <input id={id} className={field} required maxLength={500} value={input.production_evidence} onChange={e => update({ production_evidence: e.target.value })} />}</Field>
        <Field label="Meter coverage / allocation">{id => <select id={id} className={field} required value={input.allocation.mode} onChange={e => allocation({ mode: e.target.value, numerator: e.target.value === 'direct' ? 1 : 0, denominator: e.target.value === 'direct' ? 1 : 0 })}><option value="">Confirm coverage</option><option value="direct">Exclusive coverage of this batch (1/1)</option><option value="shared">Shared meter — documented allocation</option></select>}</Field>
        <Field label="Allocation numerator">{id => <input id={id} className={field} required disabled={input.allocation.mode === 'direct'} type="number" min="0.000000001" step="any" value={input.allocation.numerator || ''} onChange={e => allocation({ numerator: Number(e.target.value) })} />}</Field>
        <Field label="Allocation denominator">{id => <input id={id} className={field} required disabled={input.allocation.mode === 'direct'} type="number" min="0.000000001" step="any" value={input.allocation.denominator || ''} onChange={e => allocation({ denominator: Number(e.target.value) })} />}</Field>
        <Field label="Allocation basis">{id => <input id={id} className={field} required maxLength={120} placeholder="Production mass, machine hours, exclusive meter…" value={input.allocation.basis} onChange={e => allocation({ basis: e.target.value })} />}</Field>
        <Field label="Allocation approved by (declaration)">{id => <input id={id} className={field} required maxLength={120} value={input.allocation.approved_by} onChange={e => allocation({ approved_by: e.target.value })} />}</Field>
        <Field label="Allocation evidence reference">{id => <input id={id} className={field} required maxLength={500} value={input.allocation.evidence_ref} onChange={e => allocation({ evidence_ref: e.target.value })} />}</Field>
        <Field label="Allocation justification / exclusive load coverage">{id => <textarea id={id} className={field} required maxLength={2000} value={input.allocation.justification} onChange={e => allocation({ justification: e.target.value })} />}</Field>
      </fieldset><p className="text-xs">Start/end inputs above use your browser time zone ({Intl.DateTimeFormat().resolvedOptions().timeZone}); UTC instants and the declared production time zone are saved together. Evidence references identify external production/approval records; file upload is not included.</p>
      {previous && <p>Successor of {previous}. The predecessor stays unchanged.</p>}
      <div className="flex flex-wrap gap-3"><button className={button} disabled={!canWrite || busy || editing?.state === 'frozen'}>Save contribution draft</button><button className="underline" type="button" onClick={() => { setInput(blank()); setEditing(null); setPrevious(''); setPreview(null); setDiagnostics(null); setEvidence(null); }}>New contribution</button></div>
      </form>
      <div className="flex flex-wrap gap-3"><button className={button} disabled={!canWrite || busy || !editing || editing.state !== 'draft'} onClick={() => act('preview')}>Calculate batch electricity</button><label className="text-sm"><input type="checkbox" checked={acknowledge} onChange={e => setAcknowledge(e.target.checked)} /> I acknowledge electricity-only scope, receipt-time data, factor limitations and any excluded intervals.</label><button className={button} disabled={!canWrite || busy || !editing || editing.state !== 'draft' || !acknowledge} onClick={() => act('freeze')}>Freeze electricity evidence</button></div>
      {diagnostics && <DiagnosticCard data={diagnostics} />}{preview && <><ResultCard result={preview.result} /><details><summary>Calculation trace: factors, mappings and intervals</summary><pre className="text-xs whitespace-pre-wrap break-all">{JSON.stringify({ factors: preview.factors, mappings: preview.mappings, intervals: preview.intervals }, null, 2)}</pre></details></>}
    </section>}
    <section className="rounded-xl border bg-white p-4 space-y-3"><div className="flex justify-between gap-3"><h2 className="font-bold">Saved batch contributions</h2><button disabled={busy || recordsLoading} className="underline" onClick={() => setRecordsAttempt(n => n + 1)}>{recordsError ? 'Retry loading records' : 'Refresh records'}</button></div>{recordsLoading && <p role="status">Loading saved batch contributions…</p>}{recordsError && <RequestFailure title="Saved batch contributions could not be loaded" error={recordsError} />}{!recordsLoading && !recordsError && !records.length && <p>No batch contributions recorded for this facility.</p>}{!recordsLoading && !recordsError && records.map(b => <article key={b.id} className="border-t pt-3 space-y-1 break-words"><p className="font-semibold">{b.input.batch_id} · {b.input.product} · {b.state} · revision {b.revision}</p><p className="text-sm">Meter {b.input.meter_id} · {b.input.output_quantity} {b.input.output_unit} output · {new Date(b.input.from).toLocaleString()} → {new Date(b.input.to).toLocaleString()}</p><div className="flex flex-wrap gap-4"><button disabled={busy} className="underline" onClick={() => edit(b)}>{b.state === 'frozen' ? 'View frozen inputs' : 'Edit draft'}</button>{b.state === 'frozen' && <><button className="underline" disabled={!canWrite || busy} onClick={() => edit(b, true)}>Create successor</button><button className="underline" disabled={busy} onClick={() => perform(async () => { setEvidence(null); setEvidence(await electricityRequest<Evidence>(facilityId, `evidence/${b.evidence_id}`)); })}>Open and reproduce evidence</button></>}</div></article>)}</section>
    {evidence && <section className="rounded-xl border border-emerald-700 p-4 space-y-3" aria-label="Frozen electricity evidence"><h2 className="text-xl font-bold">Frozen electricity evidence</h2><p>Reproduced from saved readings, mappings, allocation and factors: {evidence.reproduced ? 'Passed' : 'Unavailable'}</p><p className="font-mono text-xs break-all">Evidence {evidence.id} · SHA-256 {evidence.content_hash}</p><p>Frozen {new Date(evidence.manifest.frozen_at).toLocaleString()} · {evidence.manifest.readings.length} raw readings</p><ResultCard result={evidence.reproduced_result} /><button className={button} onClick={() => { const blob = new Blob([JSON.stringify(evidence, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `${evidence.id}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }}>Download private evidence JSON</button><details><summary>Raw readings and frozen trace</summary><pre className="text-xs whitespace-pre-wrap break-all">{JSON.stringify(evidence.manifest, null, 2)}</pre></details><p className="text-sm">Private to authorised facility users. Freezing is an internal record, not verification, issuance or CBAM acceptance.</p></section>}
  </div>;
}
