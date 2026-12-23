import React, { useState, useEffect } from 'react';
import { getOrgLocalisation, saveOrgLocalisation, getOrgFacilities } from '../../../api/client';
import { Globe, Scale, FileCheck, CheckCircle2, X, MapPin } from 'lucide-react';

export interface LocalisationConfig {
  country: string;
  currency: string;
  timezone: string;
  language: string;
  units: { energy: string; fuel: string; mass: string; emissions: string };
  regulatory: { gridRegion: string; efDataset: string; cbamDestination: string };
}

const NOT_PROVIDED = 'Not provided';
const show = (v?: string) => (v && v.trim() ? v : NOT_PROVIDED);

/** An empty form. Nothing is pre-selected for the organisation. */
export const emptyLocalisation: LocalisationConfig = {
  country: '', currency: '', timezone: '', language: '',
  units: { energy: '', fuel: '', mass: '', emissions: '' },
  regulatory: { gridRegion: '', efDataset: '', cbamDestination: '' },
};

/** Layers a stored configuration over the empty one. Missing fields stay empty. */
export function mergeLocalisation(stored?: Partial<LocalisationConfig> | null): LocalisationConfig {
  const s = stored || {};
  return {
    ...emptyLocalisation,
    country: s.country || '', currency: s.currency || '', timezone: s.timezone || '', language: s.language || '',
    units: { ...emptyLocalisation.units, ...(s.units || {}) },
    regulatory: { ...emptyLocalisation.regulatory, ...(s.regulatory || {}) },
  };
}

/**
 * Templates only fill the form. The organisation reviews and saves; nothing is
 * applied or stored until then.
 */
const TEMPLATES: Record<string, { label: string; values: LocalisationConfig }> = {
  Ghana: {
    label: 'Ghana',
    values: {
      country: 'Ghana (GH)', currency: 'GHS (₵)', timezone: 'GMT (UTC+0)', language: 'English (UK)',
      units: { energy: 'kWh', fuel: 'Litres (L)', mass: 'Metric Tonnes (t)', emissions: 'tCO₂e' },
      regulatory: { gridRegion: 'Ghana national grid', efDataset: '', cbamDestination: '' },
    },
  },
  India: {
    label: 'India',
    values: {
      country: 'India (IN)', currency: 'INR (₹)', timezone: 'IST (UTC+5:30)', language: 'English (IN)',
      units: { energy: 'kWh', fuel: 'Litres (L)', mass: 'Metric Tonnes (t)', emissions: 'tCO₂e' },
      regulatory: { gridRegion: 'India national grid', efDataset: '', cbamDestination: '' },
    },
  },
  EU: {
    label: 'European Union',
    values: {
      country: 'Germany / EU', currency: 'EUR (€)', timezone: 'CET (UTC+1)', language: 'English (EU)',
      units: { energy: 'MWh', fuel: 'Cubic Meters (m³)', mass: 'Metric Tonnes (t)', emissions: 'tCO₂e' },
      regulatory: { gridRegion: '', efDataset: '', cbamDestination: 'European Union' },
    },
  },
};

type LoadState = 'loading' | 'loaded' | 'missing' | 'error';

const Field: React.FC<{ label: string; value?: string; mono?: boolean; inline?: boolean }> = ({ label, value, mono, inline }) => (
  <div className={`p-3 bg-slate-50 rounded-xl border border-slate-100 ${inline ? 'flex items-center justify-between' : ''}`}>
    <span className={`${inline ? 'text-slate-500 font-medium' : 'text-[10px] font-mono text-slate-400 block uppercase'}`}>{label}</span>
    <span className={`font-bold text-slate-900 ${mono ? 'font-mono' : ''} ${inline ? '' : 'block mt-0.5'}`}>{show(value)}</span>
  </div>
);

const Input: React.FC<{ label: string; value: string; onChange: (v: string) => void }> = ({ label, value, onChange }) => (
  <div>
    <label className="font-bold text-slate-700 block mb-1">{label}
      <input
        type="text" value={value} onChange={(e) => onChange(e.target.value)}
        className="w-full border border-slate-200 rounded-xl px-3 py-2 text-slate-900 font-normal focus:outline-none focus:border-emerald-600"
      />
    </label>
  </div>
);

export const OrgLocalisationTab: React.FC = () => {
  const [config, setConfig] = useState<LocalisationConfig | null>(null);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [draft, setDraft] = useState<LocalisationConfig>(emptyLocalisation);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [savedToast, setSavedToast] = useState(false);
  const [jurisdictions, setJurisdictions] = useState<{ country: string; count: number }[] | null>(null);

  useEffect(() => {
    getOrgLocalisation()
      .then((data) => {
        setConfig(mergeLocalisation(data));
        setLoadState('loaded');
      })
      .catch((err: Error) => setLoadState(/404/.test(err.message) ? 'missing' : 'error'));
    getOrgFacilities()
      .then((facilities: { country?: string }[]) => {
        const counts = new Map<string, number>();
        for (const f of facilities) if (f.country) counts.set(f.country, (counts.get(f.country) || 0) + 1);
        setJurisdictions([...counts].map(([country, count]) => ({ country, count })));
      })
      .catch(() => setJurisdictions(null));
  }, []);

  const openConfigure = () => {
    setSaveError('');
    setDraft(config ? { ...config } : emptyLocalisation);
    setIsConfigOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.country.trim()) {
      setSaveError('Primary operating country is required.');
      return;
    }
    setSaving(true);
    setSaveError('');
    try {
      const saved = await saveOrgLocalisation(draft);
      setConfig(mergeLocalisation(saved));
      setLoadState('loaded');
      setIsConfigOpen(false);
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 4000);
    } catch (err) {
      // The change is not applied: showing it as saved would be wrong.
      setSaveError(err instanceof Error ? `Settings could not be saved (${err.message}). Nothing was changed.` : 'Settings could not be saved. Nothing was changed.');
    } finally {
      setSaving(false);
    }
  };

  const setUnits = (k: keyof LocalisationConfig['units'], v: string) => setDraft({ ...draft, units: { ...draft.units, [k]: v } });
  const setReg = (k: keyof LocalisationConfig['regulatory'], v: string) => setDraft({ ...draft, regulatory: { ...draft.regulatory, [k]: v } });

  return (
    <div className="space-y-6">
      {savedToast && (
        <div role="status" className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-4 rounded-xl flex items-center justify-between text-xs font-semibold shadow-xs">
          <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600" /><span>Localisation settings saved.</span></div>
          <button onClick={() => setSavedToast(false)} aria-label="Dismiss" className="text-emerald-600"><X className="w-4 h-4" /></button>
        </div>
      )}
      {loadState === 'error' && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
          Localisation settings could not be loaded from the server, so nothing is shown rather than guessed values.
        </div>
      )}

      {/* Where the organisation actually operates, from its facilities. */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <span className="text-[10px] font-mono font-bold uppercase text-emerald-800 tracking-wider">Operating jurisdictions</span>
            <h3 className="text-base font-bold text-slate-900">Countries with registered facilities</h3>
          </div>
          {loadState !== 'error' && loadState !== 'loading' && (
            <button onClick={openConfigure} className="px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white font-bold text-xs rounded-xl shadow-xs transition-colors">
              {config ? 'Edit Localisation' : 'Configure Localisation'}
            </button>
          )}
        </div>
        {jurisdictions === null ? (
          <p className="text-xs text-slate-500">Facilities could not be loaded.</p>
        ) : jurisdictions.length === 0 ? (
          <p className="text-xs text-slate-500">No facilities are registered yet, so there are no operating jurisdictions to show.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            {jurisdictions.map((j) => (
              <div key={j.country} className="p-4 rounded-xl border bg-emerald-50/50 border-emerald-200 flex items-center gap-2">
                <MapPin className="w-4 h-4 text-emerald-700" />
                <span className="font-bold text-slate-900 text-xs">{j.country}</span>
                <span className="text-[11px] text-slate-500 font-medium">{j.count} {j.count === 1 ? 'facility' : 'facilities'}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {loadState === 'loading' && <p className="text-xs text-slate-500">Loading localisation settings…</p>}

      {loadState === 'missing' && (
        <div role="status" className="bg-white p-6 rounded-2xl border border-dashed border-slate-300 text-center space-y-2">
          <h3 className="text-sm font-black text-slate-900">Localisation has not been configured</h3>
          <p className="text-xs text-slate-500 leading-relaxed max-w-xl mx-auto">
            Country, currency, units and the grid emission factor region are not set for this organisation. Use Configure Localisation to enter them.
          </p>
        </div>
      )}

      {config && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-emerald-50 text-emerald-800 rounded-xl"><Globe className="w-5 h-5" /></div>
              <div><h3 className="font-bold text-slate-900 text-sm">Regional Profile</h3><p className="text-xs text-slate-500">Legal jurisdiction & currency defaults</p></div>
            </div>
            <div className="space-y-3 text-xs">
              <Field label="Primary Operating Country" value={config.country} />
              <Field label="Reporting Currency" value={config.currency} />
              <Field label="System Timezone" value={config.timezone} mono />
              <Field label="Default Language" value={config.language} />
            </div>
          </div>

          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-emerald-50 text-emerald-800 rounded-xl"><Scale className="w-5 h-5" /></div>
              <div><h3 className="font-bold text-slate-900 text-sm">Unit Conversions</h3><p className="text-xs text-slate-500">Standardized physical units</p></div>
            </div>
            <div className="space-y-3 text-xs">
              <Field inline label="Electricity & Energy" value={config.units.energy} mono />
              <Field inline label="Fuel & Liquids" value={config.units.fuel} mono />
              <Field inline label="Mass & Production" value={config.units.mass} mono />
              <Field inline label="GHG Emissions" value={config.units.emissions} mono />
            </div>
          </div>

          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-emerald-50 text-emerald-800 rounded-xl"><FileCheck className="w-5 h-5" /></div>
              <div><h3 className="font-bold text-slate-900 text-sm">Regulatory Datasets</h3><p className="text-xs text-slate-500">Grid factors & default factors</p></div>
            </div>
            <div className="space-y-3 text-xs">
              <Field label="Grid Emission Factor Region" value={config.regulatory.gridRegion} />
              <Field label="Emission Factor Database" value={config.regulatory.efDataset} />
              <Field label="CBAM Destination Framework" value={config.regulatory.cbamDestination} />
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              These are labels. Metered emissions use the grid factor for each facility's own country.
            </p>
          </div>
        </div>
      )}

      {isConfigOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div role="dialog" aria-label="Configure localisation" className="bg-white w-full max-w-lg rounded-2xl shadow-xl border border-slate-200 overflow-hidden my-8">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="font-bold text-slate-900 text-sm">Configure Localisation</h3>
              <button onClick={() => setIsConfigOpen(false)} aria-label="Close" className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
              {saveError && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-700">{saveError}</div>}
              <div>
                <span className="font-bold text-slate-700 block mb-1">Start from a template</span>
                <p className="text-slate-500 mb-2">Fills the fields below. Review them before saving; nothing is stored until you save.</p>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(TEMPLATES).map(([key, t]) => (
                    <button key={key} type="button" onClick={() => setDraft(t.values)}
                      className="px-3 py-1.5 bg-slate-100 hover:bg-emerald-50 text-slate-800 font-bold rounded-lg border border-slate-200">
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              <Input label="Primary Operating Country" value={draft.country} onChange={(v) => setDraft({ ...draft, country: v })} />
              <Input label="Reporting Currency" value={draft.currency} onChange={(v) => setDraft({ ...draft, currency: v })} />
              <Input label="System Timezone" value={draft.timezone} onChange={(v) => setDraft({ ...draft, timezone: v })} />
              <Input label="Default Language" value={draft.language} onChange={(v) => setDraft({ ...draft, language: v })} />
              <div className="grid grid-cols-2 gap-3">
                <Input label="Energy unit" value={draft.units.energy} onChange={(v) => setUnits('energy', v)} />
                <Input label="Fuel unit" value={draft.units.fuel} onChange={(v) => setUnits('fuel', v)} />
                <Input label="Mass unit" value={draft.units.mass} onChange={(v) => setUnits('mass', v)} />
                <Input label="Emissions unit" value={draft.units.emissions} onChange={(v) => setUnits('emissions', v)} />
              </div>
              <Input label="Grid Emission Factor Region" value={draft.regulatory.gridRegion} onChange={(v) => setReg('gridRegion', v)} />
              <Input label="Emission Factor Database" value={draft.regulatory.efDataset} onChange={(v) => setReg('efDataset', v)} />
              <Input label="CBAM Destination Framework" value={draft.regulatory.cbamDestination} onChange={(v) => setReg('cbamDestination', v)} />
              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button type="button" onClick={() => setIsConfigOpen(false)} className="px-4 py-2 border border-slate-200 text-slate-700 font-bold rounded-xl">Cancel</button>
                <button type="submit" disabled={saving} className="px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white font-bold rounded-xl shadow-xs disabled:opacity-60">
                  {saving ? 'Saving…' : 'Save Settings'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
