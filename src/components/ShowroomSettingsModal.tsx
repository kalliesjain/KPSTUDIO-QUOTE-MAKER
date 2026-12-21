import React, { useState, useEffect } from 'react';
import { 
  Building2, 
  Save, 
  MapPin, 
  Phone, 
  Mail, 
  FileText, 
  Check, 
  Plus, 
  Trash2,
  Cloud,
  Image as ImageIcon,
  Upload,
  RotateCcw,
  Sparkles,
  Info,
  Database,
  AlertTriangle
} from 'lucide-react';
import { ShowroomInfo, ShowroomLogos } from '../types';
import { useAuth } from '../context/AuthContext';
import { 
  getShowroomInfoFromFirestore, 
  saveShowroomInfoToFirestore 
} from '../services/firestoreService';
import {
  migrateAllFirebaseDataToSupabase,
  syncLocalBrowserCacheToSupabase,
  MigrationReport
} from '../services/firebaseMigration';
import { 
  DEFAULT_TEMPLATE_LOGOS, 
  getActiveTemplateLogos, 
  saveCustomLogoToStorage, 
  removeCustomLogoFromStorage, 
  clearCustomLogosFromStorage,
  loadCustomLogosFromStorage
} from '../services/templateLogos';

interface ShowroomSettingsModalProps {
  showroom: ShowroomInfo;
  onSaveShowroom: (info: ShowroomInfo) => void;
}

interface LogoCardConfig {
  key: keyof ShowroomLogos;
  label: string;
  locationBadge: string;
  description: string;
  aspectRatioHint: string;
}

const LOGO_CONFIGS: LogoCardConfig[] = [
  {
    key: 'headerCompany',
    label: 'KP Studio Logo (Header)',
    locationBadge: 'Header • Top-Right',
    description: 'Exact KP Studio square emblem logo (logo_2_row1_col5.png), placed alongside the GROHE logo on every page header.',
    aspectRatioHint: 'Default: Exact 300×260px KP Studio registered brand emblem'
  },
  {
    key: 'headerGrohe',
    label: 'GROHE Brand Logo (Header)',
    locationBadge: 'Header • Top-Right',
    description: 'Official GROHE brand mark with blue wave graphic on the upper right corner.',
    aspectRatioHint: 'Recommended: High-res GROHE horizontal logo with transparent background'
  },
  {
    key: 'footerLixil',
    label: 'LIXIL Group Brands (Footer)',
    locationBadge: 'Footer • Column 1',
    description: 'LIXIL partner portfolio branding (American Standard, GROHE, INAX).',
    aspectRatioHint: 'Recommended: Horizontal 4-brand logo block'
  },
  {
    key: 'footerQutone',
    label: 'QUTONE Ceramics Logo (Footer)',
    locationBadge: 'Footer • Column 2',
    description: 'Qutone Ceramic & Tile Innovations partner logo.',
    aspectRatioHint: 'Recommended: Horizontal Qutone brand mark'
  },
  {
    key: 'footerCarysil',
    label: 'CARYSIL Luxury Sinks (Footer)',
    locationBadge: 'Footer • Column 3',
    description: 'Carysil German engineered quartz sinks & built-in appliances brand logo.',
    aspectRatioHint: 'Recommended: Horizontal Carysil brand mark'
  },
  {
    key: 'footerAddress',
    label: 'KP Studio Address Block (Footer)',
    locationBadge: 'Footer • Column 4',
    description: 'Exact KP Studio registered address block (logo_6_row16_col4.png) with Bamroli Road Surat location.',
    aspectRatioHint: 'Default: Exact 520×130px KP Studio address mark'
  },
  {
    key: 'tilesBanner',
    label: 'Tiles Selection Sheet Top Banner',
    locationBadge: 'Tiles PDF • Header Strip',
    description: 'Optional wide hero banner shown above the Tiles table ("Beyond Boundaries, Beneath your feet"). Leave default for crisp built-in vector banner.',
    aspectRatioHint: 'Recommended: Wide 10:1 banner image (e.g. 1200×140px)'
  }
];

export const ShowroomSettingsModal: React.FC<ShowroomSettingsModalProps> = ({
  showroom,
  onSaveShowroom
}) => {
  const { currentUser, userProfile } = useAuth();
  const isAdmin =
    userProfile?.role === 'admin' ||
    currentUser?.email?.toLowerCase().trim() === 'kalliesjn007@gmail.com';
  const [activeTab, setActiveTab] = useState<'details' | 'logos' | 'migration'>('details');
  const [isMigrating, setIsMigrating] = useState(false);
  const [migrationProgress, setMigrationProgress] = useState<string | null>(null);
  const [migrationReport, setMigrationReport] = useState<MigrationReport | null>(null);
  const [migrationError, setMigrationError] = useState<string | null>(null);
  const [form, setForm] = useState<ShowroomInfo>(() => ({
    ...showroom,
    customLogos: {
      ...loadCustomLogosFromStorage(),
      ...(showroom.customLogos || {})
    }
  }));
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [logoFeedback, setLogoFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (currentUser) {
      getShowroomInfoFromFirestore().then((cloudInfo) => {
        if (cloudInfo && cloudInfo.name) {
          const merged: ShowroomInfo = {
            ...cloudInfo,
            customLogos: {
              ...loadCustomLogosFromStorage(),
              ...(cloudInfo.customLogos || {})
            }
          };
          setForm(merged);
          onSaveShowroom(merged);
        }
      });
    }
  }, [currentUser]);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsSaving(true);
    try {
      if (currentUser) {
        await saveShowroomInfoToFirestore(form);
      }
      onSaveShowroom(form);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2500);
    } catch (err) {
      console.error('Failed to sync showroom info to Supabase:', err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleMigrateFromFirebase = async () => {
    setIsMigrating(true);
    setMigrationError(null);
    setMigrationReport(null);
    setMigrationProgress('Starting full Firebase -> Supabase transfer...');
    try {
      const report = await migrateAllFirebaseDataToSupabase((msg) => setMigrationProgress(msg));
      setMigrationReport(report);
    } catch (err: any) {
      const msg = err?.message || String(err);
      if (msg.toLowerCase().includes('resource-exhausted') || msg.toLowerCase().includes('quota')) {
        setMigrationError(
          'Firebase daily free read quota has not reset yet (resets daily at 1:30 PM IST). Please try again right after 1:30 PM IST.'
        );
      } else {
        setMigrationError(msg);
      }
    } finally {
      setIsMigrating(false);
    }
  };

  const handleSyncBrowserCacheToSupabase = async () => {
    setIsMigrating(true);
    setMigrationError(null);
    setMigrationReport(null);
    setMigrationProgress('Checking this browser cache...');
    try {
      const report = await syncLocalBrowserCacheToSupabase((msg) => setMigrationProgress(msg));
      setMigrationReport(report);
    } catch (err: any) {
      setMigrationError(err?.message || String(err));
    } finally {
      setIsMigrating(false);
    }
  };

  const handleTermChange = (index: number, val: string) => {
    const updated = [...form.termsAndConditions];
    updated[index] = val;
    setForm(prev => ({ ...prev, termsAndConditions: updated }));
  };

  const handleAddTerm = () => {
    setForm(prev => ({ ...prev, termsAndConditions: [...prev.termsAndConditions, ""] }));
  };

  const handleRemoveTerm = (index: number) => {
    setForm(prev => ({
      ...prev,
      termsAndConditions: prev.termsAndConditions.filter((_, i) => i !== index)
    }));
  };

  // Upload Custom Logo for a specific slot
  const handleLogoUpload = (key: keyof ShowroomLogos, file: File) => {
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      alert('Please select a valid image file (PNG, JPEG, WebP, SVG).');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result as string;
      if (!dataUrl) return;

      saveCustomLogoToStorage(key, dataUrl);

      setForm(prev => {
        const updatedLogos = {
          ...(prev.customLogos || {}),
          [key]: dataUrl
        };
        const updatedForm = { ...prev, customLogos: updatedLogos };
        onSaveShowroom(updatedForm);
        return updatedForm;
      });

      setLogoFeedback(`Updated ${key} logo successfully!`);
      setTimeout(() => setLogoFeedback(null), 3000);
    };
    reader.readAsDataURL(file);
  };

  // Revert single logo to default
  const handleRevertSingleLogo = (key: keyof ShowroomLogos) => {
    removeCustomLogoFromStorage(key);
    setForm(prev => {
      const current = { ...(prev.customLogos || {}) };
      delete current[key];
      const updatedForm = { ...prev, customLogos: current };
      onSaveShowroom(updatedForm);
      return updatedForm;
    });

    setLogoFeedback(`Restored ${key} to master template default.`);
    setTimeout(() => setLogoFeedback(null), 3000);
  };

  // Revert all logos to default template
  const handleResetAllLogos = () => {
    if (!window.confirm('Reset all 6 PDF template logos back to the master template defaults?')) {
      return;
    }
    clearCustomLogosFromStorage();
    setForm(prev => {
      const updatedForm = { ...prev, customLogos: {} };
      onSaveShowroom(updatedForm);
      return updatedForm;
    });

    setLogoFeedback('All 6 logos reset to master template defaults.');
    setTimeout(() => setLogoFeedback(null), 3000);
  };

  const activeLogos = getActiveTemplateLogos(form);

  return (
    <div className="bg-white rounded-xl border border-[#E7E5E2] shadow-[0_1px_3px_rgba(0,0,0,0.03)] p-5 sm:p-6 space-y-6">
      
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E7E5E2]">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-serif font-bold text-[#1C1B1A] flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#1E3A5F]" />
              <span>Showroom &amp; Master Branding Configuration</span>
            </h2>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium bg-[#EAF3ED] text-[#2E5E42] border border-[#CBE2D4]">
              <Cloud className="w-3 h-3 text-[#3F7D58]" /> Supabase Synced
            </span>
          </div>

          <p className="text-xs text-[#6B6864] mt-0.5">
            Configure showroom address details, GSTIN, standard terms, and dynamic PDF quotation master logos.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {savedSuccess && (
            <span className="bg-[#EAF3ED] text-[#2E5E42] border border-[#CBE2D4] text-xs font-medium px-3 py-1 rounded-lg flex items-center gap-1">
              <Check className="w-4 h-4 text-[#3F7D58]" /> Settings Saved
            </span>
          )}

          <button
            type="button"
            onClick={() => handleSubmit()}
            disabled={isSaving}
            className="bg-[#1E3A5F] hover:bg-[#162D4A] disabled:opacity-50 text-white font-medium px-4 py-2 rounded-lg text-xs shadow-xs transition-all flex items-center space-x-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? 'Saving...' : 'Save Changes'}</span>
          </button>
        </div>
      </div>

      {/* Tabs Navigation */}
      <div className="flex items-center space-x-1 bg-[#FAFAF9] p-1 rounded-lg border border-[#E7E5E2]">
        <button
          type="button"
          onClick={() => setActiveTab('details')}
          className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
            activeTab === 'details'
              ? 'bg-white text-[#1E3A5F] shadow-xs border border-[#E7E5E2]'
              : 'text-[#6B6864] hover:text-[#1C1B1A]'
          }`}
        >
          <Building2 className="w-3.5 h-3.5" />
          <span>Showroom Details &amp; Terms</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('logos')}
          className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
            activeTab === 'logos'
              ? 'bg-white text-[#1E3A5F] shadow-xs border border-[#E7E5E2]'
              : 'text-[#6B6864] hover:text-[#1C1B1A]'
          }`}
        >
          <ImageIcon className="w-3.5 h-3.5" />
          <span>PDF Master Template Logos (6 Logos)</span>
          {Object.keys(form.customLogos || {}).length > 0 && (
            <span className="bg-[#EAF3ED] text-[#2E5E42] border border-[#CBE2D4] font-mono text-[10px] px-1.5 py-0.2 rounded-full font-bold">
              {Object.keys(form.customLogos || {}).length} Custom
            </span>
          )}
        </button>

        {isAdmin && (
          <button
            type="button"
            onClick={() => setActiveTab('migration')}
            className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
              activeTab === 'migration'
                ? 'bg-white text-[#1E3A5F] shadow-xs border border-[#E7E5E2]'
                : 'text-[#6B6864] hover:text-[#1C1B1A]'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span>Firebase → Supabase Transfer</span>
          </button>
        )}
      </div>

      {/* Notification banner if logo changed */}
      {logoFeedback && (
        <div className="bg-[#EAF3ED] border border-[#CBE2D4] text-[#2E5E42] text-xs font-medium px-4 py-2.5 rounded-lg flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Check className="w-4 h-4 text-[#3F7D58]" />
            {logoFeedback}
          </span>
          <span className="text-[11px] text-[#2E5E42]/80">Changes apply to all exported PDFs immediately.</span>
        </div>
      )}

      {/* Tab 1: Showroom Details & Terms */}
      {activeTab === 'details' && (
        <form onSubmit={handleSubmit} className="space-y-6">
          
          {/* Main Details Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#1C1B1A] mb-1">Showroom / Store Name</label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-serif font-bold text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1C1B1A] mb-1">Tagline / Brand Title</label>
              <input
                type="text"
                value={form.tagline}
                onChange={(e) => setForm({ ...form, tagline: e.target.value })}
                className="w-full px-3 py-2 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-medium text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1C1B1A] mb-1">GSTIN Registration</label>
              <input
                type="text"
                value={form.gstin || ''}
                onChange={(e) => setForm({ ...form, gstin: e.target.value })}
                className="w-full px-3 py-2 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-mono font-semibold text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-[#1C1B1A] mb-1">Street Address</label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full px-3 py-2 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-medium text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1C1B1A] mb-1">City, State &amp; Pincode</label>
              <input
                type="text"
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="w-full px-3 py-2 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-medium text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1C1B1A] mb-1">Phone / Helpline</label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full px-3 py-2 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-mono font-medium text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1C1B1A] mb-1">Official Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3 py-2 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-medium text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
              />
            </div>
          </div>

          {/* Terms & Conditions Section */}
          <div className="pt-4 border-t border-[#E7E5E2]">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-serif font-bold text-[#1C1B1A] flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-[#1E3A5F]" />
                <span>PDF Terms &amp; Conditions Bullet Lines</span>
              </h3>
              <button
                type="button"
                onClick={handleAddTerm}
                className="text-xs text-[#1E3A5F] hover:text-[#162D4A] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Bullet Line
              </button>
            </div>

            <div className="space-y-2">
              {form.termsAndConditions.map((term, idx) => (
                <div key={idx} className="flex items-center space-x-2">
                  <span className="text-xs font-mono font-semibold text-[#9A9792] w-5">{idx + 1}.</span>
                  <input
                    type="text"
                    value={term}
                    onChange={(e) => handleTermChange(idx, e.target.value)}
                    className="flex-1 px-3 py-1.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-medium text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveTerm(idx)}
                    className="text-[#9A9792] hover:text-[#A8443A] p-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Separate Tiles Technical Specs & Terms */}
          <div className="pt-4 border-t border-[#E7E5E2] grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <h4 className="text-xs font-bold text-[#1E3A5F] mb-1.5">Tiles PDF • Technical Specifications (1 per line)</h4>
              <textarea
                rows={3}
                value={(form.tileTechnicalSpecs || []).join('\n')}
                onChange={(e) => setForm(prev => ({ ...prev, tileTechnicalSpecs: e.target.value.split('\n') }))}
                className="w-full px-3 py-2 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs text-[#1C1B1A]"
                placeholder="One specification per line..."
              />
            </div>
            <div>
              <h4 className="text-xs font-bold text-[#1E3A5F] mb-1.5">Tiles PDF • Terms &amp; Conditions (1 per line)</h4>
              <textarea
                rows={4}
                value={(form.tileTermsAndConditions || []).join('\n')}
                onChange={(e) => setForm(prev => ({ ...prev, tileTermsAndConditions: e.target.value.split('\n') }))}
                className="w-full px-3 py-2 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs text-[#1C1B1A]"
                placeholder="One term per line..."
              />
            </div>
          </div>
        </form>
      )}

      {/* Tab 2: Master Template Logos & Branding */}
      {activeTab === 'logos' && (
        <div className="space-y-5 animate-in fade-in duration-150">
          
          {/* Informational Header & Reset All */}
          <div className="bg-[#F0F7FF] border border-[#BFDBFE] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#1E3A5F]" />
                <h3 className="text-xs font-serif font-bold text-[#1E3A5F] uppercase tracking-wide">
                  GROHE Selection Sheet Master Template Logos
                </h3>
              </div>
              <p className="text-xs text-[#334155] leading-relaxed">
                You have full control over all 6 brand and showroom logos. Upload your original approved logos anytime.
                If any slot is empty, it automatically falls back to the master template design.
              </p>
            </div>

            <button
              type="button"
              onClick={handleResetAllLogos}
              className="px-3 py-1.5 bg-white border border-[#CBD5E1] hover:bg-[#F8FAFC] text-[#475569] font-medium text-xs rounded-lg shadow-2xs flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              title="Reset all custom logos to master template default"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset All to Defaults</span>
            </button>
          </div>

          {/* 6 Logos Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {LOGO_CONFIGS.map((cfg) => {
              const currentSrc = activeLogos[cfg.key];
              const isCustom = Boolean(form.customLogos?.[cfg.key]);

              return (
                <div 
                  key={cfg.key}
                  className={`bg-white rounded-xl border p-4 space-y-3 transition-all ${
                    isCustom 
                      ? 'border-[#2E5E42]/40 shadow-[0_2px_8px_rgba(46,94,66,0.06)]' 
                      : 'border-[#E7E5E2]'
                  }`}
                >
                  {/* Card Title & Status Badge */}
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="font-serif font-bold text-xs text-[#1C1B1A]">
                        {cfg.label}
                      </h4>
                      <span className="text-[10px] font-mono text-[#6B6864] block mt-0.5">
                        {cfg.locationBadge}
                      </span>
                    </div>

                    {isCustom ? (
                      <span className="bg-[#EAF3ED] text-[#2E5E42] border border-[#CBE2D4] text-[10px] font-mono font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#2E5E42]"></span>
                        Custom Logo Active
                      </span>
                    ) : (
                      <span className="bg-[#FAFAF9] text-[#6B6864] border border-[#E7E5E2] text-[10px] font-mono font-medium px-2 py-0.5 rounded-full">
                        Master Template Default
                      </span>
                    )}
                  </div>

                  {/* Logo Preview Stage */}
                  <div className="w-full h-24 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg flex items-center justify-center p-2.5 relative overflow-hidden group">
                    {currentSrc ? (
                      <img 
                        src={currentSrc} 
                        alt={cfg.label}
                        referrerPolicy="no-referrer"
                        className="max-h-full max-w-full object-contain filter drop-shadow-2xs transition-transform group-hover:scale-102"
                      />
                    ) : (
                      <div className="text-center text-[#94A3B8] text-xs flex flex-col items-center">
                        <ImageIcon className="w-6 h-6 mb-1 opacity-50" />
                        <span>No image available</span>
                      </div>
                    )}
                  </div>

                  <p className="text-[11px] text-[#6B6864] leading-normal">
                    {cfg.description}
                  </p>

                  <div className="text-[10px] font-mono text-[#94A3B8]">
                    {cfg.aspectRatioHint}
                  </div>

                  {/* Action Buttons */}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E7E5E2]">
                    <label className="flex-1">
                      <input 
                        type="file" 
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleLogoUpload(cfg.key, file);
                          e.target.value = '';
                        }}
                        className="hidden" 
                      />
                      <span className="w-full bg-[#FAFAF9] hover:bg-white text-[#1E3A5F] hover:text-[#162D4A] border border-[#CBD5E1] hover:border-[#1E3A5F] font-semibold text-xs py-1.5 px-3 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-2xs">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{isCustom ? 'Replace Custom Logo' : 'Upload Your Logo'}</span>
                      </span>
                    </label>

                    {isCustom && (
                      <button
                        type="button"
                        onClick={() => handleRevertSingleLogo(cfg.key)}
                        className="px-2.5 py-1.5 text-xs text-[#6B6864] hover:text-[#A8443A] hover:bg-[#FAFAF9] rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                        title="Revert back to master template default"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Revert</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

        </div>
      )}

      {/* ============================================================== */}
      {/* TAB 3: ADMIN ONE-CLICK FIREBASE -> SUPABASE TRANSFER */}
      {/* ============================================================== */}
      {activeTab === 'migration' && isAdmin && (
        <div className="space-y-5">
          <div className="bg-[#FAFAF9] border border-[#E7E5E2] rounded-xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#1E3A5F]/10 text-[#1E3A5F] flex items-center justify-center shrink-0">
                <Database className="w-4 h-4" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-[#1C1B1A]">
                  Transfer Existing Firebase Data into Supabase
                </h3>
                <p className="text-xs text-[#6B6864] leading-relaxed">
                  Safely copy all team accounts, showroom settings, saved quotations, product catalog SKUs, and uploaded SKU photos into your new Supabase database without read limits.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 pt-1">
              <button
                type="button"
                onClick={handleMigrateFromFirebase}
                disabled={isMigrating}
                className="bg-[#1E3A5F] hover:bg-[#162D4A] disabled:opacity-50 text-white font-semibold px-4 py-2 rounded-lg text-xs shadow-xs transition-all flex items-center gap-2 cursor-pointer"
              >
                <Cloud className="w-3.5 h-3.5" />
                <span>{isMigrating ? 'Transferring...' : '1. Sign in with Google & Migrate All Firebase Data'}</span>
              </button>

              <button
                type="button"
                onClick={handleSyncBrowserCacheToSupabase}
                disabled={isMigrating}
                className="bg-white hover:bg-[#F4F3EE] disabled:opacity-50 text-[#1C1B1A] border border-[#E7E5E2] font-semibold px-4 py-2 rounded-lg text-xs shadow-xs transition-all flex items-center gap-2 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>2. Push This Browser Cache to Supabase</span>
              </button>
            </div>

            {migrationProgress && (
              <div className="p-3 bg-white border border-[#E7E5E2] rounded-lg text-xs text-[#1C1B1A] font-medium">
                {migrationProgress}
              </div>
            )}

            {migrationError && (
              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>{migrationError}</span>
              </div>
            )}

            {migrationReport && (
              <div className="p-4 bg-[#EAF3ED] border border-[#CBE2D4] rounded-lg text-xs text-[#2E5E42] space-y-1.5">
                <p className="font-bold flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-[#3F7D58]" />
                  Transfer Completed Successfully
                </p>
                <ul className="list-disc pl-5 space-y-0.5 font-mono text-[11px]">
                  <li>Team Users: {migrationReport.usersMigrated}</li>
                  <li>Showroom Config: {migrationReport.showroomMigrated ? 'Transferred' : 'Unchanged'}</li>
                  <li>Quotations: {migrationReport.quotationsMigrated}</li>
                  <li>Catalog SKUs: {migrationReport.productsMigrated}</li>
                  <li>Uploaded SKU Photos: {migrationReport.photosMigrated}</li>
                </ul>
                {migrationReport.warnings.length > 0 && (
                  <p className="text-[11px] text-amber-800 pt-1">
                    Notes: {migrationReport.warnings.slice(0, 3).join(' | ')}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
};

