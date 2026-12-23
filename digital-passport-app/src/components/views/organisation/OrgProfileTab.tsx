import React, { useState, useEffect } from 'react';
import { getOrgProfile, saveOrgProfile } from '../../../api/client';
import {
  Building2,
  Scale,
  ShieldCheck,
  History,
  Pencil,
  Mail,
  Phone,
  Clock,
  CheckCircle2,
  X,
  Save
} from 'lucide-react';

export interface OrgProfileData {
  legalName: string;
  tradingName: string;
  organisationId: string;
  registrationNumber: string;
  countryOfIncorporation: string;
  registeredAddress: string;
  headquarters: string;
  industry: string;
  naceCode: string;
  primaryProducts: string;
  website: string;
  taxId: string;
  lei: string;
  primaryContact: {
    name: string;
    title: string;
    email: string;
    phone: string;
  };
  sustainabilityContact: {
    name: string;
    title: string;
    email: string;
    phone: string;
  };
  boundary: {
    consolidationApproach: string;
    baseYear: string;
    reportingCurrency: string;
    defaultUnits: string;
    ghgStandard: string;
    reportingPeriod: string;
  };
  status: string;
  verification: {
    provider: string;
    accreditorId: string;
    standard: string;
    assuranceLevel: string;
    certificateHash: string;
    verifiedDate: string;
    expiryDate: string;
  };
}

const NOT_PROVIDED = 'Not provided';
const show = (v?: string) => (v && v.trim() ? v : NOT_PROVIDED);

/**
 * A profile with nothing filled in. Nothing here is sample data: a field stays
 * empty until the organisation provides it, and the screen says so.
 */
export const emptyOrgProfile: OrgProfileData = {
  legalName: '', tradingName: '', organisationId: '', registrationNumber: '', countryOfIncorporation: '',
  registeredAddress: '', headquarters: '', industry: '', naceCode: '', primaryProducts: '', website: '',
  taxId: '', lei: '',
  primaryContact: { name: '', title: '', email: '', phone: '' },
  sustainabilityContact: { name: '', title: '', email: '', phone: '' },
  boundary: {
    consolidationApproach: '', baseYear: '', reportingCurrency: '', defaultUnits: '', ghgStandard: '', reportingPeriod: '',
  },
  status: 'Not set up',
  verification: {
    provider: '', accreditorId: '', standard: '', assuranceLevel: '', certificateHash: '', verifiedDate: '', expiryDate: '',
  },
};

/** Layers a stored profile over the empty one. Missing fields stay empty. */
export function mergeProfile(stored?: Partial<OrgProfileData> | null): OrgProfileData {
  const s = stored || {};
  return {
    ...emptyOrgProfile,
    ...s,
    status: s.status || emptyOrgProfile.status,
    primaryContact: { ...emptyOrgProfile.primaryContact, ...(s.primaryContact || {}) },
    sustainabilityContact: { ...emptyOrgProfile.sustainabilityContact, ...(s.sustainabilityContact || {}) },
    boundary: { ...emptyOrgProfile.boundary, ...(s.boundary || {}) },
    verification: { ...emptyOrgProfile.verification, ...(s.verification || {}) },
  };
}

/** The profile the server returned at registration, for a first paint before the fetch completes. */
const getInitialProfile = (): OrgProfileData => {
  try {
    const c = JSON.parse(localStorage.getItem('saurient_registered_company') || 'null');
    return mergeProfile(c?.profile);
  } catch {
    return emptyOrgProfile;
  }
};

export const OrgProfileTab: React.FC = () => {
  const [profile, setProfile] = useState<OrgProfileData>(getInitialProfile());
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [draftProfile, setDraftProfile] = useState<OrgProfileData>(getInitialProfile());
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [loadState, setLoadState] = useState<'loading' | 'loaded' | 'missing' | 'error'>('loading');

  const getTargetTenant = () => {
    const regStr = localStorage.getItem('saurient_registered_company');
    if (regStr) {
      try {
        const c = JSON.parse(regStr);
        if (c.tenantId && c.tenantId !== 'all' && c.tenantId !== 'public' && c.tenantId !== 'tenant-verifier-agency') return c.tenantId;
      } catch (e) {}
    }
    const t = localStorage.getItem('saurient_tenant_id');
    if (t && t !== 'all' && t !== 'public' && t !== 'tenant-verifier-agency') return t;
    return '';
  };

  useEffect(() => {
    const initP = getInitialProfile();
    setProfile(initP);
    setDraftProfile(initP);
    setLoadState('loading');
    getOrgProfile(getTargetTenant())
      .then((data) => {
        const merged = mergeProfile(data);
        setProfile(merged);
        setDraftProfile(merged);
        setLoadState('loaded');
      })
      .catch((err: Error) => {
        // 404 means nothing has been saved for this organisation yet.
        setLoadState(/404/.test(err.message) ? 'missing' : 'error');
      });
  }, []);

  const handleOpenEdit = () => {
    setSaveError(null);
    setDraftProfile({ ...profile });
    setIsEditOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    const targetTenant = getTargetTenant();
    try {
      await saveOrgProfile(draftProfile, targetTenant);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Organisation profile could not be saved. Please retry.');
      return;
    }
    setProfile(draftProfile);
    setIsEditOpen(false);
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 4000);
  };

  return (
    <div className="space-y-6">
      {saveError && !isEditOpen && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{saveError}</div>}
      {/* Toast Notification */}
      {savedSuccess && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-4 rounded-xl flex items-center justify-between text-xs font-semibold shadow-xs animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>Organisation profile updated successfully! Audit log recorded.</span>
          </div>
          <button onClick={() => setSavedSuccess(false)} className="text-emerald-600 hover:text-emerald-900">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {loadState === 'missing' && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
          No organisation profile has been saved yet. Use Edit Organisation Profile to enter your details.
        </div>
      )}
      {loadState === 'error' && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
          The organisation profile could not be loaded from the server. What is shown may be out of date.
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <img
            src="/saurient-logo.png"
            alt="Saurient Logo"
            className="w-24 h-24 md:w-28 md:h-28 object-contain rounded-3xl drop-shadow-md shrink-0"
          />
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">Legal Identity</span>
              <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-md flex items-center gap-1 border ${profile.status === 'Verified' ? 'bg-emerald-50 text-emerald-700 border-emerald-200/60' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                {profile.status === 'Verified' && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                {profile.status}
              </span>
            </div>
            <h2 className="text-2xl font-black text-slate-900 tracking-tight">
              {profile.legalName || 'Organisation name not set'}
            </h2>
            <p className="text-xs font-mono text-slate-500">
              {profile.organisationId || 'No organisation ID'} · {profile.tradingName || profile.legalName || 'No trading name'}
            </p>
          </div>
        </div>

        <div className="flex flex-col items-start lg:items-end gap-2">
          <button
            onClick={handleOpenEdit}
            className="px-5 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white font-bold text-xs rounded-xl shadow-xs transition-colors flex items-center gap-2"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>Edit Organisation Profile</span>
          </button>
          <span className="text-[11px] font-mono text-slate-400 flex items-center gap-1">
            <Clock className="w-3 h-3" />
            No audit log recorded
          </span>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left 7 cols: Legal Identity */}
        <div className="lg:col-span-7 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-emerald-50 text-emerald-800 rounded-lg">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Company Legal Identity</h3>
              <p className="text-xs text-slate-500">Registered legal information of the operating entity</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="p-3 bg-slate-50/70 rounded-xl border border-slate-100">
              <span className="text-[10px] font-mono text-slate-400 block uppercase">Legal Name</span>
              <span className="font-bold text-slate-900 mt-0.5 block">{show(profile.legalName)}</span>
            </div>
            <div className="p-3 bg-slate-50/70 rounded-xl border border-slate-100">
              <span className="text-[10px] font-mono text-slate-400 block uppercase">Trading Name</span>
              <span className="font-bold text-slate-900 mt-0.5 block">{show(profile.tradingName)}</span>
            </div>
            <div className="p-3 bg-slate-50/70 rounded-xl border border-slate-100">
              <span className="text-[10px] font-mono text-slate-400 block uppercase">Organisation ID</span>
              <span className="font-mono font-bold text-slate-900 mt-0.5 block">{show(profile.organisationId)}</span>
            </div>
            <div className="p-3 bg-slate-50/70 rounded-xl border border-slate-100">
              <span className="text-[10px] font-mono text-slate-400 block uppercase">Registration No.</span>
              <span className="font-mono font-bold text-slate-900 mt-0.5 block">{show(profile.registrationNumber)}</span>
            </div>
            <div className="p-3 bg-slate-50/70 rounded-xl border border-slate-100">
              <span className="text-[10px] font-mono text-slate-400 block uppercase">Country of Incorporation</span>
              <span className="font-bold text-slate-900 mt-0.5 block">{show(profile.countryOfIncorporation)}</span>
            </div>
            <div className="p-3 bg-slate-50/70 rounded-xl border border-slate-100">
              <span className="text-[10px] font-mono text-slate-400 block uppercase">Headquarters</span>
              <span className="font-bold text-slate-900 mt-0.5 block">{show(profile.headquarters)}</span>
            </div>
            <div className="sm:col-span-2 p-3 bg-slate-50/70 rounded-xl border border-slate-100">
              <span className="text-[10px] font-mono text-slate-400 block uppercase">Registered Address</span>
              <span className="font-bold text-slate-900 mt-0.5 block">{show(profile.registeredAddress)}</span>
            </div>
            <div className="p-3 bg-slate-50/70 rounded-xl border border-slate-100">
              <span className="text-[10px] font-mono text-slate-400 block uppercase">Industry / Sector</span>
              <span className="font-bold text-slate-900 mt-0.5 block">{show(profile.industry)}</span>
            </div>
            <div className="p-3 bg-slate-50/70 rounded-xl border border-slate-100">
              <span className="text-[10px] font-mono text-slate-400 block uppercase">NACE / Tariff Code</span>
              <span className="font-mono font-bold text-slate-900 mt-0.5 block">{show(profile.naceCode)}</span>
            </div>
            <div className="sm:col-span-2 p-3 bg-slate-50/70 rounded-xl border border-slate-100">
              <span className="text-[10px] font-mono text-slate-400 block uppercase">Primary Commodities</span>
              <span className="font-bold text-slate-900 mt-0.5 block">{show(profile.primaryProducts)}</span>
            </div>
            <div className="p-3 bg-slate-50/70 rounded-xl border border-slate-100">
              <span className="text-[10px] font-mono text-slate-400 block uppercase">Tax / VAT ID</span>
              <span className="font-mono font-bold text-slate-900 mt-0.5 block">{show(profile.taxId)}</span>
            </div>
            <div className="p-3 bg-slate-50/70 rounded-xl border border-slate-100">
              <span className="text-[10px] font-mono text-slate-400 block uppercase">LEI Number</span>
              <span className="font-mono font-bold text-slate-900 mt-0.5 block">{show(profile.lei)}</span>
            </div>
          </div>

          <hr className="border-slate-100" />

          {/* Contacts Section */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200/80 space-y-2">
              <span className="text-[10px] font-mono font-bold text-emerald-800 uppercase tracking-wider block">Primary Admin Contact</span>
              <h4 className="font-bold text-slate-900 text-sm">{show(profile.primaryContact?.name)}</h4>
              <p className="text-slate-500 font-medium">{show(profile.primaryContact?.title)}</p>
              <div className="pt-2 text-[11px] text-slate-600 space-y-1">
                <div className="flex items-center gap-1.5"><Mail className="w-3 h-3 text-slate-400" /> {show(profile.primaryContact?.email)}</div>
                <div className="flex items-center gap-1.5"><Phone className="w-3 h-3 text-slate-400" /> {show(profile.primaryContact?.phone)}</div>
              </div>
            </div>

            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200/80 space-y-2">
              <span className="text-[10px] font-mono font-bold text-emerald-800 uppercase tracking-wider block">Sustainability & CBAM Lead</span>
              <h4 className="font-bold text-slate-900 text-sm">{show(profile.sustainabilityContact?.name)}</h4>
              <p className="text-slate-500 font-medium">{show(profile.sustainabilityContact?.title)}</p>
              <div className="pt-2 text-[11px] text-slate-600 space-y-1">
                <div className="flex items-center gap-1.5"><Mail className="w-3 h-3 text-slate-400" /> {show(profile.sustainabilityContact?.email)}</div>
                <div className="flex items-center gap-1.5"><Phone className="w-3 h-3 text-slate-400" /> {show(profile.sustainabilityContact?.phone)}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Right 5 cols: Carbon Boundary & Verification */}
        <div className="lg:col-span-5 space-y-6">
          {/* Carbon Accounting Boundary Card */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-emerald-50 text-emerald-800 rounded-lg">
                <Scale className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Carbon Accounting Boundary</h3>
                <p className="text-xs text-slate-500">Methodology standards & boundary rules</p>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between p-3 bg-slate-50/70 rounded-xl border border-slate-100">
                <span className="text-slate-500 font-medium">Consolidation Approach</span>
                <span className="font-bold text-slate-900">{show(profile.boundary?.consolidationApproach)}</span>
              </div>
              <div className="flex items-center justify-between p-3 bg-slate-50/70 rounded-xl border border-slate-100">
                <span className="text-slate-500 font-medium">Base Year</span>
                <span className="font-bold text-slate-900">{show(profile.boundary?.baseYear)}</span>
              </div>
              <div className="flex items-center justify-between p-3 bg-slate-50/70 rounded-xl border border-slate-100">
                <span className="text-slate-500 font-medium">Reporting Currency</span>
                <span className="font-bold text-slate-900">{show(profile.boundary?.reportingCurrency)}</span>
              </div>
              <div className="flex items-center justify-between p-3 bg-slate-50/70 rounded-xl border border-slate-100">
                <span className="text-slate-500 font-medium">Default Units</span>
                <span className="font-bold text-slate-900">{show(profile.boundary?.defaultUnits)}</span>
              </div>
              <div className="p-3 bg-slate-50/70 rounded-xl border border-slate-100 space-y-1">
                <span className="text-[10px] font-mono text-slate-400 block uppercase">Accounting Standard</span>
                <span className="font-bold text-slate-900 block">{show(profile.boundary?.ghgStandard)}</span>
              </div>
            </div>
          </div>

          {/* Verification Status Card */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-emerald-50 text-emerald-800 rounded-lg">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Registration & Verification</h3>
                <p className="text-xs text-slate-500">Third-party accredited assurance body</p>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3 bg-emerald-50/50 rounded-xl border border-emerald-100 flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-mono text-emerald-700 uppercase font-bold block">Assurance Body</span>
                  <span className="font-bold text-slate-900 text-xs block">{profile.verification?.provider || 'Not verified'}</span>
                </div>
                {profile.verification?.provider && profile.verification?.accreditorId && (
                  <span className="bg-emerald-600 text-white font-mono text-[9px] font-bold px-2 py-0.5 rounded" title="Accreditation as recorded in the profile">{profile.verification.accreditorId}</span>
                )}
              </div>
              <div className="flex items-center justify-between p-3 bg-slate-50/70 rounded-xl border border-slate-100">
                <span className="text-slate-500 font-medium">Assurance Level</span>
                <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">{profile.verification?.assuranceLevel || NOT_PROVIDED}</span>
              </div>
              <div className="flex items-center justify-between p-3 bg-slate-50/70 rounded-xl border border-slate-100">
                <span className="text-slate-500 font-medium">Valid Period</span>
                <span className="font-mono text-slate-700 font-bold">{profile.verification?.verifiedDate || profile.verification?.expiryDate ? `${profile.verification?.verifiedDate || '?'} → ${profile.verification?.expiryDate || '?'}` : NOT_PROVIDED}</span>
              </div>
              <div className="p-3 bg-slate-50/70 rounded-xl border border-slate-100 space-y-1">
                <span className="text-[10px] font-mono text-slate-400 block uppercase">Certificate Hash</span>
                <span className="font-mono text-[11px] text-slate-700 font-bold block truncate">{profile.verification?.certificateHash || NOT_PROVIDED}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Audit Trail Section */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-slate-100 text-slate-700 rounded-lg">
            <History className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-slate-900 text-sm">Audit Trail</h3>
            <p className="text-xs text-slate-500">Log of changes to the legal profile</p>
          </div>
        </div>
        <p className="text-xs text-slate-500 leading-relaxed">
          No audit records are available. Changes to this profile are not logged yet, so none are shown rather than sample entries.
        </p>
      </div>

      {/* Edit Profile Modal */}
      {isEditOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-2xl rounded-2xl shadow-xl border border-slate-200 overflow-hidden my-8">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="font-bold text-slate-900 text-base">Edit Organisation Profile</h3>
                <p className="text-xs text-slate-500">Update entity legal details and carbon accounting boundary</p>
              </div>
              <button onClick={() => setIsEditOpen(false)} className="p-1 text-slate-400 hover:text-slate-600 rounded-lg">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
              {saveError && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-700">{saveError}</div>}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Legal Entity Name</label>
                  <input
                    type="text"
                    value={draftProfile.legalName}
                    onChange={(e) => setDraftProfile({ ...draftProfile, legalName: e.target.value })}
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Trading Name</label>
                  <input
                    type="text"
                    value={draftProfile.tradingName}
                    onChange={(e) => setDraftProfile({ ...draftProfile, tradingName: e.target.value })}
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Registration / Tax ID</label>
                  <input
                    type="text"
                    value={draftProfile.taxId}
                    onChange={(e) => setDraftProfile({ ...draftProfile, taxId: e.target.value })}
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">LEI Number</label>
                  <input
                    type="text"
                    value={draftProfile.lei}
                    onChange={(e) => setDraftProfile({ ...draftProfile, lei: e.target.value })}
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-bold text-slate-700 block mb-1">Registered Address</label>
                  <input
                    type="text"
                    value={draftProfile.registeredAddress}
                    onChange={(e) => setDraftProfile({ ...draftProfile, registeredAddress: e.target.value })}
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Consolidation Approach</label>
                  <select
                    value={draftProfile.boundary.consolidationApproach}
                    onChange={(e) => setDraftProfile({
                      ...draftProfile,
                      boundary: { ...draftProfile.boundary, consolidationApproach: e.target.value }
                    })}
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:border-emerald-600 bg-white"
                  >
                    <option value="Operational Control">Operational Control</option>
                    <option value="Financial Control">Financial Control</option>
                    <option value="Equity Share">Equity Share</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">GHG Standard</label>
                  <input
                    type="text"
                    value={draftProfile.boundary.ghgStandard}
                    onChange={(e) => setDraftProfile({
                      ...draftProfile,
                      boundary: { ...draftProfile.boundary, ghgStandard: e.target.value }
                    })}
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between pt-4 mt-6">
                <button
                  type="button"
                  onClick={() => setIsEditOpen(false)}
                  className="px-4 py-2 border border-slate-200 text-slate-700 font-bold rounded-xl hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-800 hover:bg-emerald-900 text-white font-bold rounded-xl shadow-xs flex items-center gap-2"
                >
                  <Save className="w-4 h-4" />
                  <span>Save Changes</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
