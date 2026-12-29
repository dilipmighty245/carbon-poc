import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Factory, X, Trash2, Activity } from 'lucide-react';
import type { Facility } from '../OrgFacilitiesTab';
import { DataStateBadge } from './DataStateBadge';
import { FacilityStatusBadge } from './FacilityStatusBadge';
import { FacilityEnergyPanel } from './FacilityEnergyPanel';
import type { FacilityStatus } from './facilityStatus';

type Tab = 'Overview' | 'Hierarchy' | 'Energy' | 'Source';
const TABS: Tab[] = ['Overview', 'Hierarchy', 'Energy', 'Source'];
const TAB_LABELS: Record<Tab, string> = { Overview: 'Overview', Hierarchy: 'Hierarchy', Energy: 'Energy & Emissions', Source: 'Source' };

interface Props {
  facility: Facility;
  status: FacilityStatus;
  onClose: () => void;
  onDelete: (id: string) => void;
  onOpenTelemetry: (facility: Facility) => void;
}

export const FacilityDetailDrawer: React.FC<Props> = ({ facility, status, onClose, onDelete, onOpenTelemetry }) => {
  const [tab, setTab] = useState<Tab>('Overview');

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex justify-end" role="dialog" aria-modal="true" aria-label="Facility details">
      <div className="bg-white w-full max-w-xl h-full shadow-2xl border-l border-slate-200 flex flex-col justify-between overflow-hidden animate-in slide-in-from-right">
        <div className="p-6 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-emerald-50 text-emerald-800 rounded-xl"><Factory className="w-6 h-6" /></div>
            <div>
              <span className="text-[10px] font-mono text-slate-400 font-bold uppercase">{facility.id}</span>
              <h3 className="font-bold text-slate-900 text-lg">{facility.name}</h3>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close facility details" className="p-1 text-slate-400 hover:text-slate-600 rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div role="tablist" aria-label="Facility sections" className="px-6 pt-3 border-b border-slate-200 flex gap-4 text-xs font-bold">
          {TABS.map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`pb-2 border-b-2 transition-colors ${tab === t ? 'border-emerald-700 text-emerald-800' : 'border-transparent text-slate-500 hover:text-slate-900'}`}
            >
              {TAB_LABELS[t]}
            </button>
          ))}
        </div>

        <div role="tabpanel" className="p-6 space-y-6 overflow-y-auto flex-1 text-xs">
          <Link to={`/organisation/facilities/${encodeURIComponent(facility.id)}/utility-intelligence`}
            className="flex items-center justify-center gap-2 px-4 py-3 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl">
            <Activity className="w-4 h-4" />Open Utility Intelligence
          </Link>
          {tab === 'Overview' && <OverviewPanel f={facility} />}
          {tab === 'Hierarchy' && <HierarchyPanel f={facility} onOpenTelemetry={onOpenTelemetry} />}
          {tab === 'Energy' && <FacilityEnergyPanel facilityId={facility.id} hasSource={!!facility.telemetry} />}
          {tab === 'Source' && <SourcePanel f={facility} status={status} onOpenTelemetry={onOpenTelemetry} />}
        </div>

        <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
          <button
            onClick={() => onDelete(facility.id)}
            className="px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs rounded-xl border border-rose-200 flex items-center gap-1.5 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-600" />
            <span>Delete Facility</span>
          </button>
          <button onClick={onClose} className="px-4 py-2 bg-slate-900 text-white font-bold text-xs rounded-xl hover:bg-slate-800">
            Close View
          </button>
        </div>
      </div>
    </div>
  );
};

const OverviewPanel: React.FC<{ f: Facility }> = ({ f }) => (
  <>
    <div className="grid grid-cols-2 gap-3 p-4 bg-slate-50 rounded-xl border border-slate-200/80">
      <div>
        <span className="text-[10px] font-mono text-slate-400 uppercase block">Facility Type</span>
        <span className="font-bold text-slate-900">{f.type}</span>
      </div>
      <div>
        <span className="text-[10px] font-mono text-slate-400 uppercase block">Capacity</span>
        <span className="font-bold text-slate-900">{f.productionCapacity}</span>
      </div>
      <div className="col-span-2 pt-2 border-t border-slate-200/60">
        <span className="text-[10px] font-mono text-slate-400 uppercase block">Physical Address</span>
        <span className="font-bold text-slate-900">{f.address}</span>
      </div>
    </div>

    <div className="p-4 bg-emerald-50/50 rounded-xl border border-emerald-100 space-y-2">
      <span className="text-[10px] font-mono font-bold text-emerald-800 uppercase block">Operations Manager</span>
      <div className="flex items-center justify-between">
        <div>
          <h4 className="font-bold text-slate-900 text-sm">{f.manager?.name || 'Unassigned'}</h4>
          <p className="text-slate-500 font-medium text-[11px]">{f.manager?.title || ''}</p>
        </div>
        <span className="font-mono text-[11px] text-slate-600 font-medium">{f.manager?.email || ''}</span>
      </div>
    </div>

    <div className="space-y-3">
      <h4 className="font-bold text-slate-900 text-sm">Energy Mix & Utility Connectivity</h4>
      <div className="flex flex-wrap gap-2">
        {(f.energySources || []).map((e, idx) => (
          <span key={`e${idx}`} className="bg-slate-100 text-slate-800 font-medium px-3 py-1 rounded-lg text-xs border border-slate-200">⚡ {e}</span>
        ))}
        {(f.utilities || []).map((u, idx) => (
          <span key={`u${idx}`} className="bg-slate-100 text-slate-800 font-medium px-3 py-1 rounded-lg text-xs border border-slate-200">💧 {u}</span>
        ))}
      </div>
    </div>
  </>
);

const HierarchyPanel: React.FC<{ f: Facility; onOpenTelemetry: (f: Facility) => void }> = ({ f, onOpenTelemetry }) => (
  <div className="space-y-3">
    <div className="flex items-center justify-between">
      <h4 className="font-bold text-slate-900 text-sm">Telemetry Data Hierarchy</h4>
      <span className="text-[10px] font-mono text-slate-400">Organisation → Facility → Process → Line → Meter</span>
    </div>
    <div className="p-4 bg-slate-50/80 rounded-2xl border border-slate-200 space-y-2 text-xs font-mono">
      <div className="flex items-center gap-2 p-2.5 bg-emerald-50 text-emerald-900 rounded-xl border border-emerald-200 font-bold">
        <span>🏢 {f.name} ({f.id})</span>
      </div>
      {(f.processTree || []).map((proc) => (
        <div key={proc.id} className="pl-4 border-l-2 border-slate-300 space-y-2 my-1">
          <div className="flex items-center gap-2 p-2 bg-sky-50 text-sky-900 rounded-xl border border-sky-200 font-semibold">
            <span>⚙️ Process: {proc.name} ({proc.id})</span>
          </div>
          {(proc.lines || []).map((line) => (
            <div key={line.id} className="pl-4 border-l-2 border-slate-300 space-y-2 my-1">
              <div className="flex items-center gap-2 p-2 bg-slate-100 text-slate-800 rounded-xl border border-slate-200 font-medium">
                <span>🏭 Line: {line.name} ({line.id})</span>
              </div>
              {(line.meters || []).map((meter, mIdx) => (
                <div key={mIdx} className="pl-4 border-l-2 border-emerald-400 my-1">
                  <div className="flex items-center justify-between p-2.5 bg-white text-emerald-800 rounded-xl border border-emerald-100 font-mono text-[11px] gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span>📡</span>
                      <span className="font-bold truncate">{meter.name}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[9px] bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded border border-emerald-200 font-bold">{meter.type}</span>
                      <button
                        onClick={() => onOpenTelemetry(f)}
                        className="flex items-center gap-1 px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white font-sans font-bold text-[10px] rounded-lg transition-colors shadow-xs"
                      >
                        <Activity className="w-3 h-3 animate-pulse" />
                        <span>Live Feed</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      ))}
      {(f.processTree || []).length === 0 && (
        <p className="text-slate-500 font-sans">No processes, lines or meters are mapped for this facility yet.</p>
      )}
    </div>
  </div>
);

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex justify-between gap-4 py-2 border-b border-slate-100 last:border-0">
    <dt className="text-[10px] font-mono uppercase text-slate-400">{label}</dt>
    <dd className="font-bold text-slate-900 text-right break-all">{children}</dd>
  </div>
);

const SourcePanel: React.FC<{ f: Facility; status: FacilityStatus; onOpenTelemetry: (f: Facility) => void }> = ({ f, status, onOpenTelemetry }) => {
  const t = f.telemetry;
  if (!t) {
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-2"><h4 className="font-bold text-slate-900 text-sm">Telemetry source</h4><DataStateBadge state="unavailable" /></div>
        <p className="text-slate-500 leading-relaxed">No gateway is configured for this facility. Readings, data completeness and emissions cannot be calculated until a telemetry source is connected.</p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2"><h4 className="font-bold text-slate-900 text-sm">Telemetry source</h4><DataStateBadge state="receipt-time" /></div>
      <dl className="p-4 bg-slate-50 rounded-xl border border-slate-200/80">
        <Row label="Status"><FacilityStatusBadge status={status} /></Row>
        <Row label="Status detail"><span className="font-medium text-slate-600">{status.detail}</span></Row>
        <Row label="Device">{t.device}</Row>
        <Row label="Gateway serial">{t.gateway_serial}</Row>
        <Row label="Broker">{t.host}:{t.port}</Row>
        <Row label="Transport">{t.tls ? 'TLS' : 'Plain TCP (no TLS)'}</Row>
        <Row label="Username">{t.username || '—'}</Row>
        <Row label="Password">{t.password_configured ? 'Configured (not shown)' : 'Not configured'}</Row>
        <Row label="Topic">{t.topic}</Row>
        <Row label="QoS">{t.qos}</Row>
      </dl>
      <p className="text-slate-500 leading-relaxed">
        Values are raw MQTT readings with the server receipt time. Meters on this gateway are identified by DEVID. Consumption and emissions derived from them, with quality flags and the meter profile version, are on the Energy &amp; Emissions tab. The payload carries no measurement time.
      </p>
      <button
        onClick={() => onOpenTelemetry(f)}
        className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold rounded-xl border border-emerald-200 flex items-center gap-1.5"
      >
        <Activity className="w-3.5 h-3.5" /><span>Open telemetry feed</span>
      </button>
    </div>
  );
};
