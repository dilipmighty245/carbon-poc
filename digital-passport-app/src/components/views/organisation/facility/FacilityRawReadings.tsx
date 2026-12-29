import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getFacilityTelemetry, type TelemetryResponse, type TelemetryMessage } from '../../../../api/client';

/** Raw registers remain visible even when a consumption profile is unavailable. */
export function FacilityRawReadings({ facilityId, enabled }: { facilityId: string; enabled: boolean }) {
  const [result, setResult] = useState<{ facilityId: string; data: TelemetryResponse | null; error: string } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const data = await getFacilityTelemetry(facilityId, controller.signal, { windowMinutes: 1440 });
        if (!controller.signal.aborted) setResult({ facilityId, data, error: '' });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ facilityId, data: null, error: error instanceof Error ? error.message : 'Unable to load readings' });
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 60_000);
      }
    };
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [facilityId, enabled]);
  if (!enabled) return null;
  const current = result?.facilityId === facilityId ? result : null;
  const latest = new Map<string, TelemetryMessage>();
  const rows = current?.data?.readings ?? [];
  for (const row of rows) {
    if (!row.meter_id || row.parse_error || !row.fields) continue;
    const previous = latest.get(row.meter_id);
    if (!previous || Date.parse(row.received_at) > Date.parse(previous.received_at)) latest.set(row.meter_id, row);
  }
  const invalid = rows.filter(row => row.parse_error || !row.meter_id).length;
  return <section aria-label="Latest device readings" className="space-y-2 border-b border-slate-200 pb-3">
    <h4 className="font-bold text-slate-700">Latest device readings</h4>
    <p className="text-[10px] text-slate-500">Raw registers, not period consumption. Latest per meter from up to 1,000 deliveries in 24 hours. Updates every minute.</p>
    {!current && <p role="status">Loading raw readings…</p>}
    {current?.error && <p role="alert" className="text-amber-800">Raw readings unavailable: {current.error}</p>}
    {current?.data && !latest.size && <p>No parsed meter readings in this sample.</p>}
    {invalid > 0 && <p className="text-amber-800">{invalid} diagnostic or invalid deliveries in this sample; parsed meter readings appear below.</p>}
    {invalid > 0 && <details className="text-amber-800"><summary className="cursor-pointer">Message diagnostics</summary>
      <ul className="list-disc pl-4">{[...new Set(rows.filter(row => row.parse_error || !row.meter_id).map(row => row.parse_error || 'Missing meter identifier'))].map(reason => <li key={reason}>{reason}</li>)}</ul>
    </details>}
    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 pr-1">
      {[...latest.values()].sort((a, b) => a.meter_id.localeCompare(b.meter_id)).map(row => {
        const fields = Object.entries(row.fields ?? {}).filter(([key]) => !['LOC', 'SNO', 'DEVID', 'INST', 'COMM'].includes(key));
        const stale = Date.now() - Date.parse(row.received_at) > (current?.data?.stale_after_seconds || 120) * 1000;
        return <div key={row.meter_id} data-testid={`facility-raw-${row.meter_id}`} className="py-2 space-y-1">
          <Link className="font-mono font-bold text-emerald-800 underline" to={`/organisation/facilities/${facilityId}/utility-intelligence/telemetry?meter=${encodeURIComponent(row.meter_id)}`}>DEVID {row.meter_id}</Link>
          <p className="text-[10px] text-slate-500">{new Date(row.received_at).toLocaleString()} · server receipt{stale ? ' · stale' : ''}{row.retained ? ' · retained' : ''}</p>
          {row.fields?.COMM !== undefined && <p className="text-slate-600">COMM: {String(row.fields.COMM)} · vendor communication code</p>}
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1">{fields.slice(0, 6).map(([key, value]) => <div key={key} className="min-w-0"><dt className="text-slate-500">{key}</dt><dd className="font-mono break-all">{typeof value === 'string' ? value : JSON.stringify(value)}</dd></div>)}</dl>
          {fields.length > 6 && <details><summary className="cursor-pointer text-slate-600">All {fields.length} raw fields</summary><dl className="grid grid-cols-2 gap-2 mt-2">{fields.map(([key, value]) => <div key={key} className="min-w-0"><dt>{key}</dt><dd className="font-mono break-all">{typeof value === 'string' ? value : JSON.stringify(value)}</dd></div>)}</dl></details>}
        </div>;
      })}
    </div>
  </section>;
}
