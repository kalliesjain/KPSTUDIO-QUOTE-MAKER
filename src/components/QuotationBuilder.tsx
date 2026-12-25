import React, { useMemo, useState } from 'react';
import { 
  FileSpreadsheet, 
  Download, 
  Save, 
  Share2, 
  Check, 
  PlusCircle, 
  Layers, 
  User, 
  Phone, 
  MapPin, 
  Briefcase, 
  Percent, 
  X, 
  FileCheck, 
  Bath, 
  Plus,
  History,
  MessageSquarePlus,
  BellRing
} from 'lucide-react';
import { Quotation, QuoteSection, QuoteItem, GroheProduct, ShowroomInfo, PdfExportOptions, QuoteVersionRecord, PipelineStatus, FollowUpChannel, FollowUpEntry } from '../types';

import { exportQuotationToPdf } from '../services/pdfExport';
import { exportQuotationToExcel } from '../services/excelExport';
import { BathroomSectionCard } from './BathroomSectionCard';
import { QuoteVersionHistoryModal } from './QuoteVersionHistoryModal';
import { PipelineStatusSelector } from './PipelineStatusSelector';
import { FollowUpModal } from './FollowUpModal';
import { useAuth } from '../context/AuthContext';
import { addFollowUpToQuotationInFirestore } from '../services/firestoreService';
import { addFollowUpToQuotationLocal } from '../services/storage';
import { getFollowUpDueInfo, createFollowUpEntry } from '../utils/followUpUtils';
import { 
  addQuoteSection, 
  removeQuoteSection, 
  renameQuoteSection, 
  duplicateQuoteSection, 
  reorderSection, 
  reorderItemInSection,
  moveItemToSection,
  calculateQuoteTotals,
  getAllQuoteItems,
  getEffectiveItemDiscount,
  normalizeQuote
} from '../utils/quoteUtils';

interface DiscountNumberInputProps {
  value: number | '';
  placeholder?: string;
  title?: string;
  className?: string;
  onChangeValue: (val: number | undefined) => void;
}

const DiscountNumberInput: React.FC<DiscountNumberInputProps> = ({
  value,
  placeholder,
  title,
  className,
  onChangeValue
}) => {
  const [draft, setDraft] = useState<string | null>(null);

  const displayed = draft !== null ? draft : (value === '' ? '' : String(value));

  return (
    <input
      type="text"
      inputMode="decimal"
      placeholder={placeholder}
      title={title}
      value={displayed}
      onFocus={(e) => {
        setDraft(value === '' ? '' : String(value));
        e.currentTarget.select();
      }}
      onChange={(e) => {
        const raw = e.target.value;
        if (raw !== '' && !/^\d*\.?\d*$/.test(raw)) return;
        setDraft(raw);
        if (raw === '' || raw === '.') return;
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) {
          onChangeValue(Math.min(100, Math.max(0, parsed)));
        }
      }}
      onBlur={() => {
        if (draft === '' || draft === '.') {
          onChangeValue(undefined);
        } else if (draft !== null) {
          const parsed = Number(draft);
          if (Number.isFinite(parsed)) {
            onChangeValue(Math.min(100, Math.max(0, parsed)));
          }
        }
        setDraft(null);
      }}
      className={className}
    />
  );
};

interface QuotationBuilderProps {
  quote: Quotation;
  setQuote: React.Dispatch<React.SetStateAction<Quotation>>;
  showroom: ShowroomInfo;
  onSaveQuote: (createNewVersion?: boolean, revisionNote?: string) => Promise<void> | void;
  onRestoreVersion?: (versionRecord: QuoteVersionRecord) => Promise<void> | void;
  onOpenCatalog: (targetSectionId?: string) => void;
}

export const QuotationBuilder: React.FC<QuotationBuilderProps> = ({
  quote: rawQuote,
  setQuote,
  showroom,
  onSaveQuote,
  onRestoreVersion,
  onOpenCatalog
}) => {
  const quote = normalizeQuote(rawQuote);
  const { currentUser, userProfile } = useAuth();
  const [copySuccess, setCopySuccess] = useState(false);
  const [newSectionName, setNewSectionName] = useState('');
  const [showAddSectionInput, setShowAddSectionInput] = useState(false);
  const [showVersionHistoryModal, setShowVersionHistoryModal] = useState(false);
  const [showRevisionModal, setShowRevisionModal] = useState(false);
  const [revisionNoteInput, setRevisionNoteInput] = useState('');
  const [isIssuingRevision, setIsIssuingRevision] = useState(false);
  const [showFollowUpModal, setShowFollowUpModal] = useState(false);

  // PDF & Excel Export States
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [excelError, setExcelError] = useState<string | null>(null);
  const [pdfOptions, setPdfOptions] = useState<PdfExportOptions>({
    showMrpColumn: true,
    showDiscountColumn: true,
    showTotalMrpColumn: false,
    showQuantityColumn: true,
    showUnitOfferColumn: true,
    showOfferPriceColumn: true,
    showPriceSegmentColumn: true,
    showSerialNumberColumn: true,
    showSkuCodeColumn: true,
    showImageColumn: true,
    showCountryOfOriginColumn: false,
    showDesignCollection: false,
    showStatusColumn: false,
    includeCompanyHeaderFooter: true,
    includeGrandTotalRow: true,
    orientation: 'portrait'
  });

  // Customer Input Handlers
  const handleCustomerChange = (field: string, value: string) => {
    setQuote(prev => ({
      ...prev,
      customer: {
        ...prev.customer,
        [field]: value
      }
    }));
  };

  // Section Handlers
  const handleAddNewBathroom = (name?: string) => {
    setQuote(prev => addQuoteSection(prev, name || newSectionName));
    setNewSectionName('');
    setShowAddSectionInput(false);
  };

  const handleUpdateSectionName = (sectionId: string, newName: string) => {
    setQuote(prev => renameQuoteSection(prev, sectionId, newName));
  };

  const handleDeleteSection = (sectionId: string) => {
    setQuote(prev => removeQuoteSection(prev, sectionId));
  };

  const handleDuplicateSection = (sectionId: string) => {
    setQuote(prev => duplicateQuoteSection(prev, sectionId));
  };

  const handleMoveSection = (fromIdx: number, toIdx: number) => {
    setQuote(prev => reorderSection(prev, fromIdx, toIdx));
  };

  // Item Handlers inside Section
  const handleAddItemToSection = (sectionId: string, item: QuoteItem) => {
    setQuote(prev => {
      const norm = normalizeQuote(prev);
      const updatedSections = norm.sections.map(sec => {
        if (sec.id === sectionId) {
          return {
            ...sec,
            items: [...sec.items, item]
          };
        }
        return sec;
      });

      return {
        ...norm,
        sections: updatedSections,
        items: getAllQuoteItems({ ...norm, sections: updatedSections }),
        updatedAt: new Date().toISOString()
      };
    });
  };

  const handleSegmentDiscountChange = (series: string, rawVal: number | undefined) => {
    setQuote(prev => {
      const norm = normalizeQuote(prev);
      const nextSegmentDiscounts = { ...(norm.segmentDiscounts || {}) };
      if (rawVal === undefined) {
        delete nextSegmentDiscounts[series];
      } else {
        const clamped = Math.min(100, Math.max(0, Number.isFinite(rawVal) ? rawVal : 0));
        nextSegmentDiscounts[series] = clamped;
      }
      return {
        ...norm,
        segmentDiscounts: Object.keys(nextSegmentDiscounts).length > 0 ? nextSegmentDiscounts : undefined,
        updatedAt: new Date().toISOString()
      };
    });
  };

  const handleUpdateItem = (sectionId: string, itemId: string, updater: (item: QuoteItem) => QuoteItem) => {
    setQuote(prev => {
      const norm = normalizeQuote(prev);
      const updatedSections = norm.sections.map(sec => {
        if (sec.id === sectionId) {
          return {
            ...sec,
            items: sec.items.map(it => it.id === itemId ? updater(it) : it)
          };
        }
        return sec;
      });

      return {
        ...norm,
        sections: updatedSections,
        items: getAllQuoteItems({ ...norm, sections: updatedSections }),
        updatedAt: new Date().toISOString()
      };
    });
  };

  const handleDeleteItem = (sectionId: string, itemId: string) => {
    setQuote(prev => {
      const norm = normalizeQuote(prev);
      const updatedSections = norm.sections.map(sec => {
        if (sec.id === sectionId) {
          return {
            ...sec,
            items: sec.items.filter(it => it.id !== itemId)
          };
        }
        return sec;
      });

      return {
        ...norm,
        sections: updatedSections,
        items: getAllQuoteItems({ ...norm, sections: updatedSections }),
        updatedAt: new Date().toISOString()
      };
    });
  };

  const handleReorderItem = (sectionId: string, fromIndex: number, toIndex: number) => {
    setQuote(prev => reorderItemInSection(prev, sectionId, fromIndex, toIndex));
  };

  const handleMoveItemToSection = (itemId: string, sourceSectionId: string, targetSectionId: string) => {
    setQuote(prev => moveItemToSection(prev, itemId, targetSectionId));
  };

  // Trigger PDF Generation with current options
  const handleGeneratePdf = async () => {
    setIsExportingPdf(true);
    setExcelError(null);
    try {
      await exportQuotationToPdf(quote, showroom, pdfOptions);
    } catch (err: any) {
      console.error('PDF export error', err);
      setExcelError(err?.message || 'Failed to export PDF file. Please try again.');
    } finally {
      setIsExportingPdf(false);
      setShowPdfModal(false);
    }
  };

  // Unique Price Series / Segments in current quotation (e.g. G2, G3, G4, G5, G7, AS, AST)
  const availableSeries = useMemo(() => {
    const counts = new Map<string, number>();
    for (const sec of quote.sections || []) {
      for (const item of sec.items || []) {
        const seg = (item.product?.priceSegment || 'Other').trim().toUpperCase();
        counts.set(seg, (counts.get(seg) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([series, count]) => ({ series, count }));
  }, [quote.sections]);

  const toggleSeriesFilter = (series: string) => {
    setPdfOptions(prev => {
      const current = prev.selectedPriceSegments || [];
      const next = current.includes(series)
        ? current.filter(s => s !== series)
        : [...current, series];
      return {
        ...prev,
        selectedPriceSegments: next.length > 0 ? next : undefined
      };
    });
  };

  // Grand Totals Calculation
  const grandTotals = calculateQuoteTotals(quote);
  const followUpDueInfo = getFollowUpDueInfo(
    quote.nextFollowUpDate,
    quote.pipelineStatus,
    quote.archived
  );

  const handleIssueRevision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isIssuingRevision) return;
    setIsIssuingRevision(true);
    try {
      await onSaveQuote(true, revisionNoteInput.trim());
      setRevisionNoteInput('');
      setShowRevisionModal(false);
    } finally {
      setIsIssuingRevision(false);
    }
  };

  const handleBuilderFollowUpSubmit = async (payload: {
    channel: FollowUpChannel;
    note: string;
    nextFollowUpDate: string;
    newStage?: PipelineStatus;
  }) => {
    const loggedBy =
      userProfile?.displayName?.trim() ||
      currentUser?.displayName?.trim() ||
      currentUser?.email?.split('@')[0] ||
      quote.salesExecutive ||
      'Team Member';

    const entry = createFollowUpEntry(payload, {
      displayName: loggedBy,
      email: currentUser?.email || '',
      uid: currentUser?.uid
    });

    const nextFollowUps = [entry, ...(quote.followUps || [])];
    setQuote(prev => ({
      ...prev,
      followUps: nextFollowUps,
      nextFollowUpDate: payload.nextFollowUpDate,
      lastFollowUpAt: entry.createdAt,
      lastFollowUpNote: entry.note,
      lastFollowUpBy: entry.loggedBy,
      ...(payload.newStage ? { pipelineStatus: payload.newStage } : {}),
      updatedAt: new Date().toISOString()
    }));

    if (currentUser) {
      await addFollowUpToQuotationInFirestore(quote.id, entry, payload.newStage);
    } else {
      addFollowUpToQuotationLocal(quote.id, entry, payload.newStage);
    }
  };

  const handleExportExcel = async () => {
    if (isExportingExcel || grandTotals.totalItemsCount === 0) return;
    setIsExportingExcel(true);
    setExcelError(null);
    try {
      await exportQuotationToExcel(quote, showroom);
    } catch (err: any) {
      console.error('Excel export error:', err);
      setExcelError(err?.message || 'Failed to export Excel file. Please try again.');
    } finally {
      setIsExportingExcel(false);
    }
  };

  // Share text summary
  const handleCopySummary = () => {
    const sectionSummaries = quote.sections.map((sec, idx) => {
      const itemsList = sec.items.map(it => `  • ${it.product.skuCode}: ${it.product.description.substring(0, 30)} (Qty ${it.quantity})`).join('\n');
      return `*${idx + 1}. ${sec.name.toUpperCase()}* (${sec.items.length} items)\n${itemsList || '  (No items)'}`;
    }).join('\n\n');

    const summaryText = `*KP STUDIO SURAT - GROHE QUOTATION*\nQuote No: ${quote.quoteNumber} (v${quote.version || 1})\nCustomer: ${quote.customer.name || 'Valued Client'}\nTotal Bathrooms: ${quote.sections.length}\nTotal Fittings: ${grandTotals.totalItemsCount}\n\n${sectionSummaries}\n\n*Grand Total Summary*\nTotal List Price (MRP): ₹${Math.round(grandTotals.totalMrp).toLocaleString('en-IN')}\n*Net Grand Offer: ₹${Math.round(grandTotals.finalNetPayable).toLocaleString('en-IN')}*\nTotal Savings: ₹${Math.round(grandTotals.totalSavings).toLocaleString('en-IN')} (${grandTotals.overallSavingsPercent}% Off)\n\nThank you for choosing KP Studio Surat.`;
    navigator.clipboard.writeText(summaryText);
    setCopySuccess(true);
    setTimeout(() => setCopySuccess(false), 2500);
  };

  return (
    <div className="bg-[#FAFAF9] min-h-screen p-2 sm:p-4 rounded-2xl space-y-5 font-sans text-[#1C1B1A] pb-6">
      
      {/* Top Ribbon / Action Header */}
      <div className="bg-white text-[#1C1B1A] rounded-xl p-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col md:flex-row md:items-center justify-between gap-3 border border-[#E7E5E2]">
        
        {/* Left Sheet Title & Status */}
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 bg-[#EBF1F7] text-[#1E3A5F] rounded-lg flex items-center justify-center font-bold shadow-xs">
            <Bath className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-bold text-sm tracking-wide text-[#1C1B1A]">
                #{quote.quoteNumber}
              </span>
              <span className="bg-[#FDF6E9] text-[#8C6225] border border-[#F2DCB3] font-mono font-bold text-[10px] px-2 py-0.5 rounded-md uppercase">
                Rev v{quote.version || 1}
              </span>
              <PipelineStatusSelector
                status={quote.pipelineStatus || 'Draft'}
                onChange={(newSt: PipelineStatus) => {
                  setQuote(prev => ({
                    ...prev,
                    pipelineStatus: newSt,
                    updatedAt: new Date().toISOString()
                  }));
                }}
                size="sm"
              />
              <span className="bg-[#FAFAF9] text-[#6B6864] text-[10px] font-medium px-2 py-0.5 rounded-md border border-[#E7E5E2]">
                {quote.sections.length} Bathroom Section{quote.sections.length === 1 ? '' : 's'}
              </span>
            </div>
            <p className="text-[11px] text-[#6B6864] mt-0.5">
              Room Zoning & Fitting Specifications • Live Calculation & Auto-Save
            </p>
          </div>
        </div>

        {/* Action Buttons Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          
          <button
            onClick={() => onSaveQuote(false)}
            className="bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-semibold px-3 py-1.5 rounded-lg text-xs flex items-center space-x-1.5 shadow-xs transition-colors cursor-pointer"
            title="Save changes to cloud database"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save</span>
          </button>

          <button
            onClick={() => {
              setRevisionNoteInput('');
              setShowRevisionModal(true);
            }}
            className="bg-white hover:bg-[#FAFAF9] text-[#8C6225] border border-[#F2DCB3] bg-[#FDF6E9]/40 font-semibold px-3 py-1.5 rounded-lg text-xs flex items-center space-x-1.5 shadow-xs transition-colors cursor-pointer"
            title="Issue a new client revision snapshot (e.g., v2, v3)"
          >
            <Layers className="w-3.5 h-3.5 text-[#B8863B]" />
            <span>New Rev v{(quote.version || 1) + 1}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowFollowUpModal(true)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center space-x-1.5 shadow-xs transition-colors cursor-pointer ${
              followUpDueInfo.state === 'overdue' || followUpDueInfo.state === 'today'
                ? 'bg-[#FEF3C7] hover:bg-[#FDE68A] text-[#92400E] border-[#FCD34D]'
                : 'bg-white hover:bg-[#FAFAF9] text-[#1C1B1A] border-[#E7E5E2]'
            }`}
            title="Log a client follow-up or schedule next reminder"
          >
            {followUpDueInfo.state === 'overdue' || followUpDueInfo.state === 'today' ? (
              <BellRing className="w-3.5 h-3.5 text-[#B45309]" />
            ) : (
              <MessageSquarePlus className="w-3.5 h-3.5 text-[#1E3A5F]" />
            )}
            <span>Follow-Up</span>
            {(quote.followUps?.length || 0) > 0 && (
              <span className="bg-[#EBF1F7] text-[#1E3A5F] text-[10px] font-mono font-bold px-1.5 rounded-full">
                {quote.followUps!.length}
              </span>
            )}
          </button>

          <button
            id="btn-quote-version-history"
            onClick={() => setShowVersionHistoryModal(true)}
            className="bg-white hover:bg-[#FAFAF9] text-[#1C1B1A] border border-[#E7E5E2] font-semibold px-3 py-1.5 rounded-lg text-xs flex items-center space-x-1.5 shadow-xs transition-colors cursor-pointer"
            title="View full Version History, compare revisions, and restore snapshots"
          >
            <History className="w-3.5 h-3.5 text-[#1E3A5F]" />
            <span>History</span>
            {(quote.versionHistory?.length || 0) > 0 && (
              <span className="bg-[#EBF1F7] text-[#1E3A5F] text-[10px] font-mono font-bold px-1.5 py-0.2 rounded-full">
                {(quote.versionHistory?.length || 0) + 1}
              </span>
            )}
          </button>

          <button
            onClick={handleExportExcel}
            disabled={grandTotals.totalItemsCount === 0 || isExportingExcel}
            className="bg-white hover:bg-[#FAFAF9] disabled:opacity-50 disabled:cursor-not-allowed text-[#2E5E42] border border-[#CBE2D4] bg-[#EAF3ED]/30 font-semibold px-3 py-1.5 rounded-lg text-xs flex items-center space-x-1.5 shadow-xs transition-colors cursor-pointer"
            title="Export full multi-bathroom quotation with embedded thumbnails to Excel (.xlsx)"
          >
            {isExportingExcel ? (
              <div className="w-3.5 h-3.5 border-2 border-[#3F7D58]/30 border-t-[#3F7D58] rounded-full animate-spin" />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#3F7D58]" />
            )}
            <span>{isExportingExcel ? 'Exporting...' : 'Excel'}</span>
          </button>

          <button
            onClick={() => setShowPdfModal(true)}
            disabled={grandTotals.totalItemsCount === 0}
            className="bg-white hover:bg-[#FAFAF9] disabled:opacity-40 text-[#1C1B1A] border border-[#E7E5E2] font-semibold px-3 py-1.5 rounded-lg text-xs flex items-center space-x-1.5 shadow-xs transition-colors cursor-pointer"
            title="Export customized client PDF grouped by bathrooms"
          >
            <Download className="w-3.5 h-3.5 text-[#1E3A5F]" />
            <span>Export PDF</span>
          </button>

          <button
            onClick={handleCopySummary}
            className="bg-white hover:bg-[#FAFAF9] text-[#6B6864] hover:text-[#1C1B1A] border border-[#E7E5E2] font-medium px-2.5 py-1.5 rounded-lg text-xs flex items-center space-x-1 transition-colors cursor-pointer shadow-xs"
          >
            {copySuccess ? <Check className="w-3.5 h-3.5 text-[#3F7D58]" /> : <Share2 className="w-3.5 h-3.5" />}
            <span>{copySuccess ? 'Copied' : 'Share'}</span>
          </button>

        </div>
      </div>

      {excelError && (
        <div className="bg-[#FDF0F0] border border-[#F8B4B4] text-[#9B1C1C] rounded-xl px-4 py-2.5 text-xs font-medium flex items-center justify-between">
          <span>{excelError}</span>
          <button
            type="button"
            onClick={() => setExcelError(null)}
            className="ml-3 font-bold opacity-70 hover:opacity-100 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Issue New Revision Modal */}
      {showRevisionModal && (
        <div className="fixed inset-0 z-50 bg-[#1C1B1A]/45 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full border border-[#E7E5E2] overflow-hidden">
            <div className="bg-[#0F213F] text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Layers className="w-4 h-4 text-[#FCD34D]" />
                <div>
                  <h3 className="font-serif font-bold text-sm">
                    Issue Revision v{(quote.version || 1) + 1}
                  </h3>
                  <p className="text-[11px] text-white/75 font-mono">
                    Snapshots v{quote.version || 1} safely in History before bumping to v{(quote.version || 1) + 1}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRevisionModal(false)}
                className="text-white/70 hover:text-white p-1 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleIssueRevision} className="p-5 space-y-4">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6B6864] mb-1.5">
                  Revision Reason / Note (Optional)
                </label>
                <input
                  type="text"
                  value={revisionNoteInput}
                  onChange={e => setRevisionNoteInput(e.target.value)}
                  placeholder="e.g., Switched Master Bath to Matte Black / Extra 3% discount"
                  className="w-full px-3 py-2 bg-[#FAFAF9] border border-[#E7E5E2] rounded-xl text-xs text-[#1C1B1A] placeholder-[#9A9792] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
                  autoFocus
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E7E5E2]">
                <button
                  type="button"
                  onClick={() => setShowRevisionModal(false)}
                  disabled={isIssuingRevision}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-[#6B6864] bg-[#FAFAF9] hover:bg-[#F0EFEA] border border-[#E7E5E2] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isIssuingRevision}
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#1E3A5F] hover:bg-[#162D4A] disabled:opacity-50 cursor-pointer"
                >
                  {isIssuingRevision ? 'Saving...' : `Create Rev v${(quote.version || 1) + 1}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Follow-Up Logging Modal */}
      <FollowUpModal
        isOpen={showFollowUpModal}
        onClose={() => setShowFollowUpModal(false)}
        quoteNumber={quote.quoteNumber}
        customerName={quote.customer.name || 'Valued Client'}
        currentStage={quote.pipelineStatus}
        currentNextFollowUpDate={quote.nextFollowUpDate}
        onSubmit={handleBuilderFollowUpSubmit}
      />

      {/* PDF Options Modal */}
      {showPdfModal && (
        <div className="fixed inset-0 z-50 bg-[#1C1B1A]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-lg w-full border border-[#E7E5E2] overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-[#0F213F] text-white p-4 flex items-center justify-between border-b border-[#1E3A5F]">
              <div className="flex items-center space-x-2.5">
                <FileCheck className="w-5 h-5 text-[#38BDF8]" />
                <div>
                  <h3 className="font-serif font-bold text-sm text-white">GROHE Selection Sheet PDF Export</h3>
                  <p className="text-[10px] text-blue-200">Matching Real Master Template with 6 Logos & Multiple Bathroom Sections</p>
                </div>
              </div>
              <button 
                onClick={() => setShowPdfModal(false)}
                className="text-white/70 hover:text-white transition-colors p-1 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Quick Presets */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#6B6864] mr-1">
                  Presets:
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setPdfOptions(p => ({
                      ...p,
                      showSerialNumberColumn: true,
                      showSkuCodeColumn: true,
                      showImageColumn: true,
                      showPriceSegmentColumn: true,
                      showMrpColumn: true,
                      showQuantityColumn: true,
                      showTotalMrpColumn: false,
                      showDiscountColumn: true,
                      showUnitOfferColumn: true,
                      showOfferPriceColumn: true,
                      includeGrandTotalRow: true
                    }))
                  }
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#EBF1F7] hover:bg-[#D5E4F3] text-[#1E3A5F] border border-[#CBDDF0] cursor-pointer"
                >
                  Full Quote
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPdfOptions(p => ({
                      ...p,
                      showSerialNumberColumn: true,
                      showSkuCodeColumn: true,
                      showImageColumn: true,
                      showPriceSegmentColumn: true,
                      showMrpColumn: true,
                      showQuantityColumn: true,
                      showTotalMrpColumn: false,
                      showDiscountColumn: false,
                      showUnitOfferColumn: true,
                      showOfferPriceColumn: true,
                      includeGrandTotalRow: true
                    }))
                  }
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#FDF6E9] hover:bg-[#FAECD2] text-[#8C6225] border border-[#F2DCB3] cursor-pointer"
                >
                  Hide Discounts
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPdfOptions(p => ({
                      ...p,
                      showSerialNumberColumn: true,
                      showSkuCodeColumn: false,
                      showImageColumn: true,
                      showPriceSegmentColumn: false,
                      showMrpColumn: true,
                      showQuantityColumn: true,
                      showTotalMrpColumn: false,
                      showDiscountColumn: false,
                      showUnitOfferColumn: true,
                      showOfferPriceColumn: true,
                      includeGrandTotalRow: true
                    }))
                  }
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#FAFAF9] hover:bg-[#F0EFEA] text-[#1C1B1A] border border-[#E7E5E2] cursor-pointer"
                >
                  Hide SKU &amp; Discounts
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPdfOptions(p => ({
                      ...p,
                      showSerialNumberColumn: true,
                      showSkuCodeColumn: true,
                      showImageColumn: true,
                      showPriceSegmentColumn: true,
                      showMrpColumn: false,
                      showQuantityColumn: true,
                      showTotalMrpColumn: false,
                      showDiscountColumn: false,
                      showUnitOfferColumn: false,
                      showOfferPriceColumn: false,
                      includeGrandTotalRow: false
                    }))
                  }
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#FAFAF9] hover:bg-[#F0EFEA] text-[#6B6864] border border-[#E7E5E2] cursor-pointer"
                >
                  Spec Sheet (No Prices)
                </button>
              </div>

              {/* Filter by Series (G3 / G4 / etc.) */}
              {availableSeries.length > 0 && (
                <div className="bg-[#FAFAF9] p-3.5 rounded-xl border border-[#E7E5E2] text-xs space-y-2">
                  <div className="text-[11px] font-semibold text-[#1E3A5F] uppercase tracking-wider">
                    Filter by Series (G3 / G4 / etc.)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPdfOptions(p => ({ ...p, selectedPriceSegments: undefined }))}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                        !pdfOptions.selectedPriceSegments || pdfOptions.selectedPriceSegments.length === 0
                          ? 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                          : 'bg-white text-[#6B6864] border-[#E7E5E2] hover:bg-[#F0EFEA]'
                      }`}
                    >
                      All Series
                    </button>
                    {availableSeries.map(({ series, count }) => {
                      const isSelected = (pdfOptions.selectedPriceSegments || []).includes(series);
                      return (
                        <button
                          key={series}
                          type="button"
                          onClick={() => toggleSeriesFilter(series)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                              : 'bg-white text-[#1C1B1A] border-[#E7E5E2] hover:bg-[#EBF1F7]'
                          }`}
                        >
                          {series} <span className="opacity-70">({count})</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Column Visibility Grid */}
              <div className="bg-[#FAFAF9] p-3.5 rounded-xl border border-[#E7E5E2] text-xs space-y-2.5">
                <div className="text-[11px] font-semibold text-[#1E3A5F] uppercase tracking-wider">
                  Columns to Display in PDF
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    { key: 'showSerialNumberColumn', label: 'Serial # (S/R)' },
                    { key: 'showSkuCodeColumn', label: 'Art / SKU Code' },
                    { key: 'showImageColumn', label: 'Reference Image' },
                    { key: 'showPriceSegmentColumn', label: 'Series (G3/G4)' },
                    { key: 'showQuantityColumn', label: 'Quantity (QTY)' },
                    { key: 'showMrpColumn', label: 'Unit MRP' },
                    { key: 'showTotalMrpColumn', label: 'Total MRP' },
                    { key: 'showDiscountColumn', label: 'Discount % (DISC)' },
                    { key: 'showUnitOfferColumn', label: 'Discounted Rate' },
                    { key: 'showOfferPriceColumn', label: 'Amount (Line Total)' }
                  ].map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center space-x-2 cursor-pointer font-medium text-[#1C1B1A]"
                    >
                      <input
                        type="checkbox"
                        checked={(pdfOptions as any)[item.key] !== false}
                        onChange={(e) =>
                          setPdfOptions(p => ({ ...p, [item.key]: e.target.checked }))
                        }
                        className="w-4 h-4 rounded text-[#1E3A5F] focus:ring-[#1E3A5F] border-[#E7E5E2]"
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Branding & Summary Options */}
              <div className="bg-[#FAFAF9] p-3.5 rounded-xl border border-[#E7E5E2] text-xs space-y-2">
                <div className="text-[11px] font-semibold text-[#1E3A5F] uppercase tracking-wider">
                  Layout &amp; Summary
                </div>
                <label className="flex items-center space-x-2.5 cursor-pointer font-medium text-[#1C1B1A]">
                  <input
                    type="checkbox"
                    checked={pdfOptions.includeCompanyHeaderFooter}
                    onChange={(e) =>
                      setPdfOptions(p => ({ ...p, includeCompanyHeaderFooter: e.target.checked }))
                    }
                    className="w-4 h-4 rounded text-[#1E3A5F] focus:ring-[#1E3A5F] border-[#E7E5E2]"
                  />
                  <span>Include Showroom Header &amp; Partner Footer Logos</span>
                </label>

                <label className="flex items-center space-x-2.5 cursor-pointer font-medium text-[#1C1B1A]">
                  <input
                    type="checkbox"
                    checked={pdfOptions.includeGrandTotalRow}
                    onChange={(e) =>
                      setPdfOptions(p => ({ ...p, includeGrandTotalRow: e.target.checked }))
                    }
                    className="w-4 h-4 rounded text-[#1E3A5F] focus:ring-[#1E3A5F] border-[#E7E5E2]"
                  />
                  <span>Include Overall Grand Total Summary</span>
                </label>
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-[#E7E5E2]">
                <button
                  type="button"
                  onClick={() => setShowPdfModal(false)}
                  className="px-3.5 py-1.5 bg-white border border-[#E7E5E2] hover:bg-[#FAFAF9] text-[#6B6864] font-semibold rounded-lg text-xs transition-colors cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={isExportingPdf}
                  onClick={handleGeneratePdf}
                  className="px-4 py-1.5 bg-[#1E3A5F] hover:bg-[#162D4A] disabled:opacity-50 text-white font-semibold rounded-lg text-xs shadow-xs flex items-center space-x-1.5 cursor-pointer transition-colors"
                >
                  <Download className={`w-3.5 h-3.5 ${isExportingPdf ? 'animate-bounce' : ''}`} />
                  <span>{isExportingPdf ? 'Generating PDF...' : 'Download PDF'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Customer & Quote Parameters Header Form */}
      <div className="bg-white rounded-xl border border-[#E7E5E2] shadow-[0_1px_3px_rgba(0,0,0,0.03)] p-4 text-xs space-y-3">
        
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          
          {/* Customer Name */}
          <div>
            <label className="block text-[11px] font-semibold text-[#6B6864] uppercase mb-1">
              Customer Name
            </label>
            <input
              type="text"
              placeholder="e.g. Mr. Rajesh Patel"
              value={quote.customer.name}
              onChange={(e) => handleCustomerChange('name', e.target.value)}
              className="w-full h-9 px-3 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-semibold text-[#1C1B1A] placeholder-[#9A9792] focus:bg-white focus:border-[#1E3A5F] focus:ring-1 focus:ring-[#1E3A5F] focus:outline-none transition-colors"
            />
          </div>

          {/* Contact Mobile */}
          <div>
            <label className="block text-[11px] font-semibold text-[#6B6864] uppercase mb-1">
              Phone / Mobile
            </label>
            <input
              type="text"
              placeholder="+91 98980 12345"
              value={quote.customer.phone}
              onChange={(e) => handleCustomerChange('phone', e.target.value)}
              className="w-full h-9 px-3 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-mono font-medium text-[#1C1B1A] placeholder-[#9A9792] focus:bg-white focus:border-[#1E3A5F] focus:ring-1 focus:ring-[#1E3A5F] focus:outline-none transition-colors"
            />
          </div>

          {/* Site Address */}
          <div>
            <label className="block text-[11px] font-semibold text-[#6B6864] uppercase mb-1">
              Site Address / Location
            </label>
            <input
              type="text"
              placeholder="e.g. Bungalow 14, VIP Road, Surat"
              value={quote.customer.projectAddress}
              onChange={(e) => handleCustomerChange('projectAddress', e.target.value)}
              className="w-full h-9 px-3 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-medium text-[#1C1B1A] placeholder-[#9A9792] focus:bg-white focus:border-[#1E3A5F] focus:ring-1 focus:ring-[#1E3A5F] focus:outline-none transition-colors"
            />
          </div>

          {/* Architect / Designer */}
          <div>
            <label className="block text-[11px] font-semibold text-[#6B6864] uppercase mb-1">
              Architect / Designer
            </label>
            <input
              type="text"
              placeholder="e.g. Studio Design Craft"
              value={quote.customer.architectName}
              onChange={(e) => handleCustomerChange('architectName', e.target.value)}
              className="w-full h-9 px-3 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-medium text-[#1C1B1A] placeholder-[#9A9792] focus:bg-white focus:border-[#1E3A5F] focus:ring-1 focus:ring-[#1E3A5F] focus:outline-none transition-colors"
            />
          </div>

        </div>

        {/* Global Trade Discount and Parameters Bar */}
        <div className="pt-2 border-t border-[#E7E5E2] flex flex-wrap items-center justify-between gap-3 text-xs bg-[#FAFAF9] p-3 rounded-lg border border-[#E7E5E2]">
          {availableSeries.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[#1C1B1A]">Segment Discounts:</span>
              {availableSeries.map(({ series, count }) => {
                // Show saved segment discount, or uniform discount if all items in this segment match
                let displayVal: number | '' = quote.segmentDiscounts?.[series] ?? '';
                if (displayVal === '') {
                  const vals = new Set<number>();
                  for (const sec of quote.sections || []) {
                    for (const it of sec.items || []) {
                      if ((it.product?.priceSegment || 'Other').trim().toUpperCase() === series) {
                        vals.add(getEffectiveItemDiscount(it, quote.defaultDiscountPercent, quote.segmentDiscounts));
                      }
                    }
                  }
                  if (vals.size === 1) displayVal = Array.from(vals)[0];
                }
                return (
                  <div
                    key={series}
                    className="inline-flex items-center gap-1 bg-white border border-[#E7E5E2] rounded-lg px-2 py-1 shadow-2xs"
                    title={`Default % off MRP for ${series} items (${count} rows). Individual rows can still be overridden.`}
                  >
                    <span className="font-mono font-bold text-[11px] text-[#1E3A5F]">
                      {series}
                    </span>
                    <span className="text-[10px] text-[#9A9792]">({count})</span>
                    <DiscountNumberInput
                      placeholder={String(quote.defaultDiscountPercent)}
                      value={displayVal}
                      onChangeValue={(val) => handleSegmentDiscountChange(series, val)}
                      className="w-12 h-6 px-1 bg-[#FAFAF9] border border-[#CBD5E1] rounded font-mono font-bold text-right text-[#1E3A5F] text-xs focus:border-[#1E3A5F] focus:bg-white focus:outline-none"
                    />
                    <span className="text-[11px] font-semibold text-[#6B6864]">%</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex items-center space-x-2">
              <span className="font-semibold text-[#1C1B1A]">Default Trade Discount:</span>
              <DiscountNumberInput
                value={quote.defaultDiscountPercent}
                onChangeValue={(val) => setQuote(prev => ({ ...prev, defaultDiscountPercent: val ?? 0 }))}
                className="w-16 h-8 px-2 bg-white border border-[#E7E5E2] rounded-md font-mono font-bold text-center text-[#1E3A5F] text-xs shadow-2xs focus:border-[#1E3A5F] focus:outline-none"
                title="Applied to all line items by default (except rows with manual discount edits)"
              />
              <span className="font-semibold text-[#1E3A5F]">% Off MRP</span>
            </div>
          )}

          <div className="flex items-center space-x-2">
            <span className="font-medium text-[#6B6864]">Lump-Sum Extra Off (₹):</span>
            <input
              type="number"
              min="0"
              placeholder="0"
              value={quote.extraLumpSumDiscount || ''}
              onChange={(e) => setQuote(prev => ({ ...prev, extraLumpSumDiscount: Math.max(0, Number(e.target.value)) }))}
              className="w-24 h-8 px-2 bg-white border border-[#E7E5E2] rounded-md font-mono font-semibold text-right text-[#1C1B1A] focus:border-[#1E3A5F] focus:outline-none"
            />
          </div>

          <div className="flex items-center space-x-2">
            <span className="font-medium text-[#6B6864]">GST Rule:</span>
            <select
              value={quote.taxType}
              onChange={(e) => setQuote(prev => ({ ...prev, taxType: e.target.value as any }))}
              className="h-8 px-2 bg-white border border-[#E7E5E2] rounded-md font-medium text-[#1C1B1A] focus:border-[#1E3A5F] focus:outline-none text-xs"
            >
              <option value="inclusive">Inclusive (18% GST)</option>
              <option value="exclusive">18% GST Extra</option>
              <option value="none">Exempt / Base Only</option>
            </select>
          </div>

          <div className="flex items-center space-x-2">
            <span className="font-medium text-[#6B6864]">Executive:</span>
            <input
              type="text"
              value={quote.salesExecutive}
              onChange={(e) => setQuote(prev => ({ ...prev, salesExecutive: e.target.value }))}
              placeholder="Executive name"
              className="w-36 h-8 px-2 bg-white border border-[#E7E5E2] rounded-md text-[#1C1B1A] font-medium focus:border-[#1E3A5F] focus:outline-none text-xs"
            />
          </div>

        </div>

      </div>

      {/* Bathroom Section Controls Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 px-4 rounded-xl border border-[#E7E5E2] shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
        <div className="flex items-center space-x-2">
          <Bath className="w-4 h-4 text-[#1E3A5F]" />
          <h2 className="font-serif font-bold text-sm sm:text-base text-[#1C1B1A]">
            Bathroom Sections ({quote.sections.length})
          </h2>
          <span className="text-xs text-[#6B6864] font-normal">
            • <span className="font-mono">{grandTotals.totalItemsCount}</span> total fittings specified
          </span>
        </div>

        {/* Add Bathroom Section Button & Inline Form */}
        <div className="flex items-center space-x-2">
          {showAddSectionInput ? (
            <div className="flex items-center space-x-1.5 animate-in fade-in duration-150">
              <input
                type="text"
                autoFocus
                placeholder="e.g. Master Bathroom, Powder Room..."
                value={newSectionName}
                onChange={(e) => setNewSectionName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddNewBathroom();
                  if (e.key === 'Escape') setShowAddSectionInput(false);
                }}
                className="h-8 px-3 bg-white border border-[#1E3A5F] rounded-lg text-xs font-semibold text-[#1C1B1A] focus:outline-none w-48 sm:w-56"
              />
              <button
                onClick={() => handleAddNewBathroom()}
                className="h-8 bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-semibold px-3 rounded-lg text-xs shadow-xs transition-colors cursor-pointer"
              >
                Add
              </button>
              <button
                onClick={() => setShowAddSectionInput(false)}
                className="h-8 text-[#6B6864] hover:text-[#1C1B1A] px-2 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              onClick={() => setShowAddSectionInput(true)}
              className="bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-semibold px-3.5 py-1.5 rounded-lg text-xs flex items-center space-x-1.5 shadow-xs transition-colors active:scale-95 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Bathroom Section</span>
            </button>
          )}
        </div>
      </div>

      {/* Render All Bathroom Section Cards */}
      <div className="space-y-6">
        {quote.sections.map((section, idx) => (
          <BathroomSectionCard
            key={section.id}
            section={section}
            sectionIndex={idx}
            totalSections={quote.sections.length}
            defaultDiscount={quote.defaultDiscountPercent}
            segmentDiscounts={quote.segmentDiscounts}
            allSections={quote.sections}
            onUpdateSectionName={handleUpdateSectionName}
            onDeleteSection={handleDeleteSection}
            onDuplicateSection={handleDuplicateSection}
            onMoveSection={handleMoveSection}
            onAddItem={handleAddItemToSection}
            onUpdateItem={handleUpdateItem}
            onDeleteItem={handleDeleteItem}
            onReorderItem={handleReorderItem}
            onMoveItemToSection={handleMoveItemToSection}
            onOpenCatalogForSection={(secId) => onOpenCatalog(secId)}
          />
        ))}
      </div>

      {/* Bottom "+ Add Bathroom" Banner */}
      <div className="text-center py-2">
        <button
          onClick={() => handleAddNewBathroom()}
          className="bg-white hover:bg-[#FAFAF9] border border-dashed border-[#E7E5E2] hover:border-[#1E3A5F] text-[#1E3A5F] font-semibold px-5 py-2.5 rounded-xl text-xs inline-flex items-center space-x-2 transition-all shadow-xs cursor-pointer"
        >
          <PlusCircle className="w-4 h-4 text-[#1E3A5F]" />
          <span>Add Another Bathroom Section</span>
        </button>
      </div>

      {/* Grand Total Summary Card */}
      <div className="flex justify-end pt-3">
        <div className="w-full sm:w-auto sm:min-w-[420px] bg-white rounded-xl border border-[#E7E5E2] shadow-[0_1px_3px_rgba(0,0,0,0.03)] p-5 space-y-3 text-xs">
          
          <div className="font-serif font-bold text-sm text-[#1C1B1A] border-b border-[#E7E5E2] pb-2.5 flex items-center justify-between">
            <span>Overall Grand Total Summary</span>
            <span className="text-[10px] font-mono font-medium text-[#6B6864] bg-[#FAFAF9] px-2 py-0.5 rounded border border-[#E7E5E2]">
              {quote.sections.length} Bathrooms • {grandTotals.totalItemsCount} Items
            </span>
          </div>

          <div className="flex justify-between items-center text-[#6B6864]">
            <span>Grand List Price Total (MRP):</span>
            <span className="font-mono font-semibold text-[#1C1B1A] text-sm">
              ₹{Math.round(grandTotals.totalMrp).toLocaleString('en-IN')}
            </span>
          </div>

          <div className="flex justify-between items-center text-[#2E5E42]">
            <span className="flex items-center gap-1.5">
              <span>Total Customer Savings:</span>
              <span className="bg-[#EAF3ED] text-[#2E5E42] border border-[#CBE2D4] font-mono font-bold text-[10px] px-1.5 py-0.2 rounded">
                {grandTotals.overallSavingsPercent}% OFF
              </span>
            </span>
            <span className="font-mono font-bold text-sm">
              - ₹{Math.round(grandTotals.totalSavings).toLocaleString('en-IN')}
            </span>
          </div>

          {grandTotals.extraLumpSumDiscount > 0 && (
            <div className="flex justify-between items-center text-[#8C6225]">
              <span>Extra Lump-Sum Discount:</span>
              <span className="font-mono font-semibold text-sm">
                - ₹{grandTotals.extraLumpSumDiscount.toLocaleString('en-IN')}
              </span>
            </div>
          )}

          <div className="pt-3 border-t border-[#E7E5E2] flex justify-between items-center text-[#1C1B1A]">
            <div>
              <span className="font-serif font-bold text-sm uppercase block tracking-tight text-[#1C1B1A]">
                Net Payable Grand Total
              </span>
              <span className="text-[10px] text-[#6B6864]">
                {quote.taxType === 'inclusive' ? 'All prices inclusive of 18% GST' : '18% GST extra applicable'}
              </span>
            </div>
            <span className="font-mono font-bold text-2xl sm:text-3xl text-[#9C7A3C]">
              ₹{Math.round(grandTotals.finalNetPayable).toLocaleString('en-IN')}
            </span>
          </div>

        </div>
      </div>

      {/* Version History Modal */}
      <QuoteVersionHistoryModal
        quote={quote}
        showroom={showroom}
        isOpen={showVersionHistoryModal}
        onClose={() => setShowVersionHistoryModal(false)}
        onRestoreVersion={async (ver) => {
          if (onRestoreVersion) {
            await onRestoreVersion(ver);
          }
          setShowVersionHistoryModal(false);
        }}
      />

    </div>
  );
};
