import { useEffect, useState, useId, cloneElement, type ReactElement } from 'react';
import { facilityUtilityRequest as request, type MeterConsumption } from '../../../api/client';

export const utilityOptions = [
  ['electrical', 'Electrical energy'], ['water', 'Water systems'], ['steam', 'Boiler & steam'],
  ['solvent', 'Solvent tanks'], ['motors', 'Motors & pumps'], ['hvac', 'HVAC & cooling'],
  ['air', 'Compressed air'], ['thermal', 'Furnaces & kilns'], ['dg', 'Diesel generators'],
];
interface Meta { id: string; revision: number; updated_at?: string }
interface Setup extends Meta { industry: string; utilities: string[] }
interface Asset extends Meta { name: string; utility: string; location: string; equipment_type: string; manufacturer: string; model: string; archived: boolean }
interface Tag { metric: string; field: string; unit: string; scale: number; offset: number }
interface Definition { asset_id: string; role: string; source_mode: string; kind: string; field: string; unit: string; multiplier: number; comm_field: string; online_value: string; max_rate: number; max_gap_seconds: number; tags: Tag[]; assumptions: string[] }
interface Binding extends Meta { source_id: string; gateway_serial: string; meter_id: string; timeline: { at: string; revision_id: string; reason?: string }[] }
interface Revision extends Meta { binding_id: string; definition: Definition }
interface Mappings { bindings: Binding[]; revisions: Revision[] }
type Preview = (MeterConsumption | { monitoring_only: boolean; message: string }) & { interpreted_tags?: { metric: string; unit: string; status: string; value?: number }[]; sample_received_at?: string };
interface LegacySuggestion { meter_id: string; profile: { Description: string; Ignored: boolean; IgnoreReason?: string; Simulated: boolean; Kind: string; MaxRate: number; MaxGap: number; Assumptions?: string[]; Registers?: {Field:string;SourceUnit:string;Role:string}[] } }
interface Observed { gateway_serial: string; limit: number; window_hours: number; meters: { meter_id: string; received_at: string; fields: Record<string, unknown> }[] }
const blankAsset: Asset = { id: '', revision: 0, name: '', utility: '', location: '', equipment_type: '', manufacturer: '', model: '', archived: false };
const blankDefinition: Definition = { asset_id: '', role: 'submeter', source_mode: 'unknown', kind: 'electricity', field: '', unit: 'kWh', multiplier: 1, comm_field: 'COMM', online_value: '1', max_rate: 0, max_gap_seconds: 300, tags: [], assumptions: [] };
const inputClass = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm w-full min-w-0';
const buttonClass = 'rounded-lg border border-emerald-700 bg-emerald-700 text-white px-3 py-2 text-sm font-semibold disabled:opacity-50';
const localDate = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
function Field({ label, children }: { label: string; children: ReactElement<{ id?: string }> }) { const id = useId(); return <div className="text-sm font-medium text-slate-700 space-y-1"><label className="block" htmlFor={id}>{label}</label>{cloneElement(children, { id })}</div>; }

export function FacilityConfiguration({ facilityId, section, gateway }: { facilityId: string; section: string; gateway?: string }) {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [industry, setIndustry] = useState('');
  const [utilities, setUtilities] = useState<string[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [mappings, setMappings] = useState<Mappings>({ bindings: [], revisions: [] });
  const [asset, setAsset] = useState<Asset>({ ...blankAsset });
  const [definition, setDefinition] = useState<Definition>({ ...blankDefinition });
  const [meter, setMeter] = useState('');
  const [editing, setEditing] = useState<Binding | null>(null);
  const [observed, setObserved] = useState<Observed | null>(null);
  const [discoveryError, setDiscoveryError] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [from, setFrom] = useState(() => localDate(new Date(Date.now() - 3600000)));
  const [to, setTo] = useState(() => localDate(new Date()));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [legacy, setLegacy] = useState<LegacySuggestion[]>([]);
  const [effective, setEffective] = useState('');
  const [reason, setReason] = useState('');
  const role = (localStorage.getItem('saurient_user_role') || '').toLowerCase().replaceAll(' ', '');
  const canWrite = ['organisationowner', 'organisationadmin', 'facilitymanager'].includes(role);

  useEffect(() => {
    const controller = new AbortController(); setSetup(null); setError('');
    Promise.all([
      request<Setup>(facilityId, 'utility-configuration', 'GET', undefined, controller.signal),
      request<Asset[]>(facilityId, 'assets', 'GET', undefined, controller.signal),
      request<Mappings>(facilityId, 'meter-mappings', 'GET', undefined, controller.signal),
    ]).then(([s, a, m]) => { if (!controller.signal.aborted) { setSetup(s); setIndustry(s.industry || ''); setUtilities(s.utilities || []); setAssets(a); setMappings(m); } })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [facilityId, attempt]);
  const reload = () => { setEditing(null); setPreview(null); setAttempt(n => n + 1); };
  const perform = async (action: () => Promise<void>) => {
    setBusy(true); setError(''); setMessage('');
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save configuration'); }
    finally { setBusy(false); }
  };
  const updateDefinition = (patch: Partial<Definition>) => { setDefinition(d => ({ ...d, ...patch })); setPreview(null); };
  const discover = () => perform(async () => {
    setDiscoveryError('');
    try { setObserved(await request<Observed>(facilityId, 'meter-mappings/observed')); }
    catch (e) { setDiscoveryError(e instanceof Error ? e.message : 'Unable to load observed meters'); }
  });
  const saveAsset = () => perform(async () => {
    const { id, updated_at: _updated, ...body } = asset;
    // Send only editable fields: metadata returned by the API is not an input.
    const saved = await request<Asset>(facilityId, id ? `assets/${encodeURIComponent(id)}` : 'assets', id ? 'PATCH' : 'POST', {
      revision: body.revision, name: body.name, utility: body.utility, location: body.location,
      equipment_type: body.equipment_type, manufacturer: body.manufacturer, model: body.model, archived: body.archived,
    });
    setAssets(a => [...a.filter(x => x.id !== saved.id), saved]); setAsset({ ...blankAsset }); setMessage('Asset saved to facility configuration.');
  });
  const saveMapping = () => perform(async () => {
    if (!editing) {
      const saved = await request<{ binding: Binding; revision: Revision }>(facilityId, 'meter-mappings', 'POST', { meter_id: meter, definition: { ...definition, assumptions: definition.assumptions.filter(s => s.trim()) } });
      setMappings(m => ({ bindings: [...m.bindings, saved.binding], revisions: [...m.revisions, saved.revision] })); setEditing(saved.binding);
    } else {
      const saved = await request<Revision>(facilityId, `meter-mappings/${editing.id}/revisions`, 'POST', { revision: editing.revision, definition: { ...definition, assumptions: definition.assumptions.filter(s => s.trim()) } });
      setMappings(m => ({ ...m, revisions: [...m.revisions, saved] }));
    }
    setMessage('Draft revision saved. Activate it below when ready to use it for calculations.');
  });
  const activate = (binding: Binding, revisionId: string) => perform(async () => {
    const saved = await request<Binding>(facilityId, `meter-mappings/${binding.id}`, 'PATCH', {
      revision: binding.revision, revision_id: revisionId,
      effective_from: binding.timeline.length === 0 && effective ? new Date(effective).toISOString() : '',
      reason: revisionId ? '' : reason,
    });
    setMappings(m => ({ ...m, bindings: m.bindings.map(b => b.id === saved.id ? saved : b) }));
    if (editing?.id === saved.id) setEditing(saved);
    setMessage(revisionId ? 'Mapping activated. Calculations use this revision from its effective time.' : 'Mapping disabled. Its history is preserved.');
  });
  return <section aria-label="Facility configuration" className="space-y-5">
    {error && <div role="alert" className="text-rose-800 bg-rose-50 rounded p-3">{error}<button className="underline ml-3" onClick={reload}>Reload configuration</button></div>}
    {message && <p role="status" className="text-emerald-800 bg-emerald-50 p-3 rounded">{message}</p>}
    {!setup && !error && <p role="status">Loading saved configuration…</p>}
    {!canWrite && <p className="text-slate-600">Read-only access. An owner, administrator or assigned facility manager can save configuration.</p>}
    {setup && section === 'setup' && <form onSubmit={e => { e.preventDefault(); void perform(async () => {
      const saved = await request<Setup>(facilityId, 'utility-configuration', 'PUT', { revision: setup.revision, industry, utilities });
      setSetup(saved); setMessage('Industry and utilities saved.');
    }); }} className="bg-white border rounded-xl p-5 space-y-4">
      <h2 className="text-xl font-bold">Industry setup</h2>
      <p className="text-sm text-slate-600">Choose the industry and utilities used at this facility. Equipment and measurements are added separately.</p>
      <fieldset disabled={!canWrite || busy} className="space-y-4">
        <Field label="Industry"><input className={inputClass} value={industry} onChange={e => setIndustry(e.target.value)} required maxLength={120} list="facility-industries" placeholder="Select or enter your industry" /></Field>
        <datalist id="facility-industries">{['Manufacturing', 'Food & beverage', 'Pharmaceuticals', 'Textiles', 'Chemicals', 'Metals', 'Cement', 'Commercial buildings', 'Agriculture', 'Other'].map(i => <option key={i} value={i} />)}</datalist>
        <fieldset><legend className="font-semibold mb-2">Selected utilities</legend><div className="grid sm:grid-cols-3 gap-3">{utilityOptions.map(([id, name]) => <label key={id} className="flex gap-2 items-center text-sm"><input type="checkbox" checked={utilities.includes(id)} onChange={e => setUtilities(u => e.target.checked ? [...u, id] : u.filter(v => v !== id))} />{name}</label>)}</div></fieldset>
        <button className={buttonClass}>Save industry & utilities</button>
      </fieldset>
      <p className="text-xs text-slate-500">Saved revision {setup.revision}{setup.updated_at ? ` · ${new Date(setup.updated_at).toLocaleString()}` : ' · not configured yet'}</p>
    </form>}
    {setup && section === 'assets' && <>
      <h2 className="text-xl font-bold">Asset registry</h2>
      {!assets.length && <p>No equipment has been registered for this facility.</p>}
      <div className="grid md:grid-cols-2 gap-3">{assets.map(a => <article key={a.id} className="border bg-white rounded-xl p-4 space-y-2"><h3 className="font-bold">{a.name}</h3><p>{a.location} · {a.utility} · {a.archived ? 'Archived' : 'Active'}</p><p className="text-xs">{mappings.bindings.filter(b => { const id = b.timeline.at(-1)?.revision_id; return mappings.revisions.some(r => r.id === id && r.definition.asset_id === a.id); }).length} active meter bindings</p><button disabled={!canWrite || busy} className="text-emerald-800 underline" onClick={() => setAsset(a)}>Edit {a.name}</button></article>)}</div>
      <form onSubmit={e => { e.preventDefault(); void saveAsset(); }} className="border bg-white rounded-xl p-5 space-y-4">
        <h3 className="font-bold">{asset.id ? 'Edit asset' : 'Add asset'}</h3>
        <fieldset disabled={!canWrite || busy} className="grid sm:grid-cols-2 gap-3">
          <Field label="Asset name"><input className={inputClass} required maxLength={120} value={asset.name} onChange={e => setAsset(a => ({ ...a, name: e.target.value }))} /></Field>
          <Field label="Installation location"><input className={inputClass} required maxLength={240} value={asset.location} onChange={e => setAsset(a => ({ ...a, location: e.target.value }))} /></Field>
          <Field label="Utility"><select className={inputClass} required value={asset.utility} onChange={e => setAsset(a => ({ ...a, utility: e.target.value }))}><option value="">Choose a saved utility</option>{(setup.utilities || []).map(id => <option key={id} value={id}>{utilityOptions.find(u => u[0] === id)?.[1] || id}</option>)}</select></Field>
          {(['equipment_type', 'manufacturer', 'model'] as const).map(key => <Field key={key} label={key.replace('_', ' ')}><input className={inputClass} maxLength={120} value={asset[key]} onChange={e => setAsset(a => ({ ...a, [key]: e.target.value }))} /></Field>)}
          {asset.id && <label><input type="checkbox" checked={asset.archived} onChange={e => setAsset(a => ({ ...a, archived: e.target.checked }))} /> Archive asset (disable mappings first)</label>}
          <div className="flex gap-3"><button className={buttonClass}>Save asset</button><button type="button" onClick={() => setAsset({ ...blankAsset })}>Clear form</button></div>
        </fieldset>
      </form>
    </>}
    {setup && section === 'mappings' && <>
      <h2 className="text-xl font-bold">Device & tag mapping</h2>
      <p className="text-sm text-slate-600">Registered gateway: <strong>{gateway || 'Not configured'}</strong>. This setup uses the existing MQTT SNO/DEVID envelope. Tags are top-level payload fields.</p>
      <button disabled={busy || !gateway} className="text-emerald-800 underline" onClick={discover}>Discover observed meters & fields</button>
      <button disabled={!canWrite || busy || !gateway} className="text-emerald-800 underline ml-4" onClick={() => perform(async () => {
        const result = await request<{ suggestions: LegacySuggestion[] }>(facilityId, 'meter-mappings/legacy-suggestions'); setLegacy(result.suggestions);
        setMessage(result.suggestions.length ? 'Suggestions only: select an asset, review the fields and save explicitly.' : 'No legacy suggestions for observed meters. Configure fields manually.');
      })}>Review legacy mapping suggestions</button>
      {legacy.length > 0 && <div className="border rounded p-3 space-y-2">{legacy.map(s => <div key={s.meter_id} className="text-sm">DEVID {s.meter_id} · {s.profile.Description || 'Monitoring only'} <button className="text-emerald-800 underline" onClick={() => {
        const register = s.profile.Registers?.find(r => r.Role === 'import' || r.Role === 'volume');
        setEditing(null); setMeter(s.meter_id); setPreview(null); setDefinition({ ...blankDefinition, asset_id: definition.asset_id, kind: s.profile.Ignored ? 'monitoring' : s.profile.Kind, source_mode: s.profile.Simulated ? 'simulated' : 'unknown', field: register?.Field || '', unit: register?.SourceUnit || 'kWh', max_rate: s.profile.MaxRate, max_gap_seconds: s.profile.MaxGap / 1e9 || 300, assumptions: [...(s.profile.Assumptions || []), ...(s.profile.IgnoreReason ? [s.profile.IgnoreReason] : [])] });
      }}>Review suggestion</button></div>)}</div>}
      {discoveryError && <p role="alert">{discoveryError}</p>}
      {observed && <div className="border rounded p-3 bg-white text-sm"><p>Up to {observed.limit} meters observed in {observed.window_hours} hours; this is not a complete device inventory.</p>{!observed.meters.length && <p>No stored readings yet. You can enter the meter ID and field names manually.</p>}{observed.meters.map(m => <details key={m.meter_id} className="py-2"><summary>DEVID {m.meter_id} · {new Date(m.received_at).toLocaleString()}</summary><button className="text-emerald-800 underline" disabled={!!editing} onClick={() => setMeter(m.meter_id)}>Use meter {m.meter_id}</button><dl className="grid grid-cols-2 sm:grid-cols-4 gap-2">{Object.entries(m.fields).map(([key, value]) => <div key={key}><dt>{key}</dt><dd className="font-mono break-all">{JSON.stringify(value)}</dd></div>)}</dl></details>)}</div>}
      <form onSubmit={e => { e.preventDefault(); void saveMapping(); }} className="bg-white border rounded-xl p-5 space-y-4">
        <h3 className="font-bold">{editing ? `New revision for meter ${editing.meter_id}` : 'New meter mapping'}</h3>
        <fieldset disabled={!canWrite || busy || !gateway} className="space-y-4">
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Field label="Meter ID (DEVID)"><input className={inputClass} value={meter} required maxLength={64} disabled={!!editing} onChange={e => { setMeter(e.target.value); setPreview(null); }} /></Field>
            <Field label="Measured asset"><select className={inputClass} required value={definition.asset_id} onChange={e => updateDefinition({ asset_id: e.target.value })}><option value="">Select equipment</option>{assets.filter(a => !a.archived).map(a => <option key={a.id} value={a.id}>{a.name} · {a.location}</option>)}</select></Field>
            <Field label="Meter role"><select className={inputClass} value={definition.role} onChange={e => updateDefinition({ role: e.target.value })}><option value="main">Main incomer</option><option value="submeter">Submeter</option><option value="process">Process monitoring</option></select></Field>
            <Field label="Source mode"><select className={inputClass} value={definition.source_mode} onChange={e => updateDefinition({ source_mode: e.target.value })}><option value="unknown">Not yet confirmed</option><option value="measured">Measured</option><option value="simulated">Simulated</option></select></Field>
            <Field label="Calculation template"><select className={inputClass} value={definition.kind} onChange={e => updateDefinition({ kind: e.target.value, unit: e.target.value === 'water_flow' ? 'm3' : 'kWh' })}><option value="electricity">Cumulative electricity</option><option value="water_flow">Cumulative volume</option><option value="monitoring">Monitoring only</option></select></Field>
            <Field label="Communication field"><input className={inputClass} value={definition.comm_field} required onChange={e => updateDefinition({ comm_field: e.target.value })} /></Field>
            <Field label="Online value"><input className={inputClass} value={definition.online_value} required onChange={e => updateDefinition({ online_value: e.target.value })} /></Field>
            {definition.kind !== 'monitoring' && <>
              <Field label="Cumulative register field"><input className={inputClass} value={definition.field} required placeholder="e.g. WhRec, kWh, FT" onChange={e => updateDefinition({ field: e.target.value })} /></Field>
              <Field label="Register unit"><select className={inputClass} value={definition.unit} onChange={e => updateDefinition({ unit: e.target.value })}>{(definition.kind === 'electricity' ? ['Wh', 'kWh'] : ['L', 'm3']).map(u => <option key={u}>{u}</option>)}</select></Field>
              <Field label="Equipment multiplier (CT/PT)"><input type="number" min="0.000000001" step="any" className={inputClass} required value={definition.multiplier} onChange={e => updateDefinition({ multiplier: Number(e.target.value) })} /></Field>
              <Field label={`Maximum rate (${definition.kind === 'electricity' ? 'kW' : 'm³/hour'})`}><input type="number" min="0.000000001" step="any" className={inputClass} required value={definition.max_rate} onChange={e => updateDefinition({ max_rate: Number(e.target.value) })} /></Field>
              <Field label="Maximum gap (seconds)"><input type="number" min="1" max="86400" step="1" className={inputClass} required value={definition.max_gap_seconds} onChange={e => updateDefinition({ max_gap_seconds: Number(e.target.value) })} /></Field>
            </>}
          </div>
          <p className="text-xs text-slate-600">Unit conversion is automatic: Wh ÷ 1,000 → kWh; L ÷ 1,000 → m³. The equipment multiplier is applied separately. Source timestamps remain server receipt times.</p>
          <Field label="Mapping assumptions (one per line)"><textarea className={inputClass} value={definition.assumptions.join('\n')} onChange={e => updateDefinition({ assumptions: e.target.value.split('\n') })} /></Field>
          <h4 className="font-semibold">Additional monitoring tags</h4>
          {definition.tags.map((tag, i) => <div key={i} className="grid sm:grid-cols-3 lg:grid-cols-6 gap-2">{(['metric', 'field', 'unit', 'scale', 'offset'] as const).map(key => <Field key={key} label={`Tag ${i + 1} ${key}`}><input className={inputClass} required type={key === 'scale' || key === 'offset' ? 'number' : 'text'} step="any" value={tag[key]} onChange={e => updateDefinition({ tags: definition.tags.map((t, n) => n === i ? { ...t, [key]: key === 'scale' || key === 'offset' ? Number(e.target.value) : e.target.value } : t) })} /></Field>)}<button type="button" onClick={() => updateDefinition({ tags: definition.tags.filter((_, n) => n !== i) })}>Remove tag</button></div>)}
          <button type="button" className="text-emerald-800 underline" onClick={() => updateDefinition({ tags: [...definition.tags, { metric: '', field: '', unit: '', scale: 1, offset: 0 }] })}>Add monitoring tag</button>
          <div className="flex gap-3"><button className={buttonClass}>Save draft mapping</button><button type="button" onClick={() => { setEditing(null); setMeter(''); setDefinition({ ...blankDefinition }); setPreview(null); }}>New mapping</button></div>
        </fieldset>
      </form>
      <div className="border rounded-xl p-4 bg-white space-y-3"><h3 className="font-bold">Preview with stored readings</h3><p className="text-xs">Local timezone: {Intl.DateTimeFormat().resolvedOptions().timeZone}. Preview does not activate a mapping or save a calculation.</p><div className="flex flex-wrap gap-3"><Field label="Preview start"><input className={inputClass} type="datetime-local" value={from} onChange={e => { setFrom(e.target.value); setPreview(null); }} /></Field><Field label="Preview end"><input className={inputClass} type="datetime-local" value={to} onChange={e => { setTo(e.target.value); setPreview(null); }} /></Field><button disabled={!canWrite || busy || !gateway} className={buttonClass} onClick={() => perform(async () => {
        setPreview(null); if (!from || !to || new Date(from) >= new Date(to) || new Date(to).getTime() > Date.now()) throw new Error('Choose a start before the end, with neither in the future.');
        setPreview(await request(facilityId, 'meter-mappings/preview', 'POST', { meter_id: meter, definition: { ...definition, assumptions: definition.assumptions.filter(s => s.trim()) }, from: new Date(from).toISOString(), to: new Date(to).toISOString() }));
      })}>Preview mapping</button></div>
      {preview && ('monitoring_only' in preview ? <p>{preview.message}</p> : <div className="space-y-2"><p className="font-bold">{(preview.interval_counts?.ok || 0) > 0 ? `${preview.valid_quantity.toLocaleString()} ${preview.unit}` : 'No usable consumption intervals'}</p>{preview.emissions && <p>{preview.emissions.kg_co2.toLocaleString()} kg CO₂ · {preview.emissions.complete ? 'Complete' : 'Partial'} period</p>}<p>{preview.excluded_intervals?.length || 0} excluded intervals</p><ul className="list-disc pl-5">{preview.emissions?.warnings?.map((w, i) => <li key={i}>{w}</li>)}</ul></div>)}
      {preview?.interpreted_tags && <div><h4 className="font-semibold">Interpreted monitoring tags</h4><p className="text-xs">{preview.sample_received_at ? new Date(preview.sample_received_at).toLocaleString() : 'No samples in this period'}</p><dl className="grid sm:grid-cols-3 gap-2">{preview.interpreted_tags.map(t => <div key={t.metric}><dt>{t.metric}</dt><dd>{t.value === undefined ? t.status : `${t.value} ${t.unit}`}</dd></div>)}</dl></div>}
      </div>
      <div className="space-y-3"><h3 className="font-bold">Saved bindings and revision history</h3>{!mappings.bindings.length && <p>No meter mappings saved.</p>}
        <div className="flex flex-wrap gap-3"><Field label="First activation effective from (optional)"><input className={inputClass} type="datetime-local" value={effective} onChange={e => setEffective(e.target.value)} /></Field><Field label="Reason for disabling"><input className={inputClass} value={reason} maxLength={500} onChange={e => setReason(e.target.value)} /></Field></div>
        <p className="text-xs text-slate-500">First activation can apply to earlier stored readings. Subsequent changes take effect now and preserve past interpretation.</p>
        {mappings.bindings.map(b => <article key={b.id} className="border rounded-xl p-4 bg-white space-y-3"><h4 className="font-bold">Gateway {b.gateway_serial} · DEVID {b.meter_id}</h4><p className="text-sm">{b.timeline.at(-1)?.revision_id ? 'Active mapping · readings required for calculation' : b.timeline.length ? 'Disabled' : 'Draft · not active'}</p>
          {mappings.revisions.filter(r => r.binding_id === b.id).map(r => <div key={r.id} className="border-t pt-2 space-y-1 text-sm"><p>{assets.find(a => a.id === r.definition.asset_id)?.name || r.definition.asset_id} · {r.definition.kind} · {r.definition.field || 'monitoring tags'} · {r.definition.source_mode}</p><p className="font-mono text-xs break-all">{r.id}</p><div className="flex gap-4"><button disabled={!canWrite || busy} className="text-emerald-800 underline" onClick={() => { setEditing(b); setMeter(b.meter_id); setDefinition(r.definition); setPreview(null); }}>Edit as new revision</button><button disabled={!canWrite || busy || b.timeline.at(-1)?.revision_id === r.id} className="text-emerald-800 underline" onClick={() => activate(b, r.id)}>Activate revision</button></div></div>)}
          {b.timeline.at(-1)?.revision_id && <button disabled={!canWrite || busy} className="text-rose-800 underline" onClick={() => activate(b, '')}>Disable mapping</button>}
          <details><summary>Activation history</summary><ul>{b.timeline.map(a => <li key={a.at} className="text-xs break-all">{new Date(a.at).toLocaleString()} · {a.revision_id || `Disabled: ${a.reason}`}</li>)}</ul></details>
        </article>)}
      </div>
    </>}
  </section>;
}
