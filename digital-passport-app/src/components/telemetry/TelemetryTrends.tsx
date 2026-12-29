import React from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { TelemetryMessage } from '../../api/client';

type Group = { title: string; fields: string[]; optional?: boolean };
const groups: Group[] = [
  { title: 'Power', fields: ['TWt', 'RWt', 'YWt', 'BWt'] },
  { title: 'Voltage', fields: ['RV', 'YV', 'BV'] },
  { title: 'Current', fields: ['RA', 'YA', 'BA'] },
  { title: 'Power factor', fields: ['PF', 'RPF', 'YPF', 'BPF'] },
  { title: 'Frequency', fields: ['Freq'] },
  { title: 'Energy register', fields: ['kWh'] },
  // SIAS gateways (e.g. 00101 LG6400N) use other field names; shown only when the meter sends them.
  { title: 'Line voltage', fields: ['VLL', 'VLN'], optional: true },
  { title: 'Average current', fields: ['TA'], optional: true },
  { title: 'Active energy received (WhRec)', fields: ['WhRec'], optional: true },
  { title: 'Apparent energy received (VAhRec)', fields: ['VAhRec'], optional: true },
  { title: 'Flow totalizer (FT)', fields: ['FT'], optional: true },
  { title: 'Flow rate (FR)', fields: ['FR'], optional: true },
];
const fallbackColors = ['#047857', '#2563eb', '#ca8a04', '#e11d48'];
// SIAS payloads carry numbers as zero-padded strings such as "000000417.29".
const toNumber = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim())) return Number(value);
  return null;
};
const phaseColors: Record<string, string> = { R: '#e11d48', Y: '#ca8a04', B: '#2563eb' };
const clockLabel = (value: number) => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export const TelemetryTrends: React.FC<{ readings: TelemetryMessage[]; meterId: string; windowMinutes: number }> = ({ readings, meterId, windowMinutes }) => {
  const rangeEnd = Date.now();
  const rangeStart = rangeEnd - windowMinutes * 60_000;
  const knownFields = new Set(groups.flatMap(group => group.fields));
  const identityFields = new Set(['LOC', 'SNO', 'DEVID', 'COMM', 'INST']);
  const extraFields = [...new Set(readings.filter(row => row.meter_id === meterId && !row.parse_error)
    .flatMap(row => Object.entries(row.fields ?? {}).filter(([field, value]) => !knownFields.has(field) && !identityFields.has(field) && toNumber(value) !== null).map(([field]) => field)))].sort();
  const meterGroups = [...groups, ...extraFields.map(field => ({ title: `Raw ${field}`, fields: [field] }))];
  const points = readings
    .filter(reading => reading.meter_id === meterId && !reading.parse_error && Date.parse(reading.received_at) >= rangeStart && Date.parse(reading.received_at) <= rangeEnd)
    .map(reading => {
      const values: Record<string, number | null> = { received_at: Date.parse(reading.received_at) };
      for (const group of meterGroups) for (const field of group.fields) {
        values[field] = toNumber(reading.fields?.[field]);
      }
      return values;
    })
    .sort((a, b) => Number(a.received_at) - Number(b.received_at));

  return (
    <section aria-label="Meter trend charts" className="space-y-3">
      <div className="flex justify-between gap-3 flex-wrap items-end">
        <div><h4 className="font-bold text-slate-900">Meter trends{meterId ? ` · ${meterId}` : ''}</h4><p className="text-xs text-slate-500 mt-1">Raw vendor values · units and scaling unconfirmed</p></div>
        <span className="text-xs text-slate-500" data-testid="telemetry-point-count">{points.length} deliveries · server receipt time</span>
      </div>
      {points.length > 0 && <p className="text-xs text-slate-500">Available receipts: {new Date(Number(points[0].received_at)).toLocaleString()} – {new Date(Number(points.at(-1)!.received_at)).toLocaleString()}. Empty parts of the selected window have no received data.</p>}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {meterGroups.map(group => {
          const hasValues = points.some(point => group.fields.some(field => point[field] !== null));
          if (!hasValues) return null;
          const latest = points.at(-1)?.[group.fields[0]];
          return (
            <figure key={group.title} aria-label={`${group.title} trend for meter ${meterId || 'pending'}`} className="min-w-0 border border-slate-200 rounded-xl p-4 bg-white">
              <figcaption className="flex justify-between items-start gap-3 mb-3">
                <div><h5 className="font-bold text-slate-800">{group.title}</h5><p className="text-[10px] text-slate-500 mt-0.5">{group.fields.join(' · ')}</p></div>
                {latest != null && <div className="text-right"><strong className="font-mono text-lg text-emerald-800">{latest}</strong><p className="text-[10px] text-slate-500">Latest {group.fields[0]} · raw</p></div>}
              </figcaption>
              <div className="h-48" data-testid={`telemetry-chart-${group.fields[0]}`}>
                {hasValues ? <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={points} accessibilityLayer margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="received_at" type="number" scale="time" domain={[rangeStart, rangeEnd]} allowDataOverflow tickFormatter={clockLabel} minTickGap={40} tick={{ fontSize: 10 }} stroke="#94a3b8" />
                    <YAxis width={56} domain={['auto', 'auto']} tick={{ fontSize: 10 }} stroke="#94a3b8" />
                    <Tooltip labelFormatter={value => new Date(Number(value)).toLocaleString()} contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                    <Legend iconType="plainline" wrapperStyle={{ fontSize: 10 }} />
                    {group.fields.map((field, index) => <Line key={field} type="linear" dataKey={field} stroke={group.fields.length > 1 && !phaseColors[field[0]] ? fallbackColors[index % 4] : (phaseColors[field[0]] || '#047857')} strokeWidth={2} dot={points.length < 30 ? { r: 2.5 } : false} activeDot={{ r: 4 }} connectNulls={false} isAnimationActive={false} />)}
                  </LineChart>
                </ResponsiveContainer> : <div className="h-full flex items-center justify-center text-slate-400 text-xs text-center">Waiting for numeric {group.title.toLowerCase()} samples from this meter</div>}
              </div>
            </figure>
          );
        })}
      </div>
      {!points.some(point => meterGroups.some(group => group.fields.some(field => point[field] != null))) && <p className="text-slate-500">No numeric measurements in this meter’s selected window. Check raw fields and recent deliveries below.</p>}
      <p className="text-xs text-slate-500">Each chart uses one meter. Points mark delivery receipt times, including retained and duplicate deliveries. The energy register is plotted unchanged; consumption is not calculated.</p>
    </section>
  );
};
