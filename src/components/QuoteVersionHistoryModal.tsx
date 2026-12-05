import React, { useState } from 'react';
import { 
  History, 
  Eye, 
  RotateCcw, 
  X, 
  Clock, 
  User, 
  Calendar, 
  Layers, 
  Check, 
  AlertCircle, 
  Bath, 
  ArrowUpRight, 
  ArrowDownRight, 
  Tag, 
  FileText,
  Sparkles
} from 'lucide-react';
import { Quotation, QuoteVersionRecord, ShowroomInfo } from '../types';
import { calculateQuoteTotals, normalizeQuote } from '../utils/quoteUtils';

interface QuoteVersionHistoryModalProps {
  quote: Quotation;
  showroom: ShowroomInfo;
  isOpen: boolean;
  onClose: () => void;
  onRestoreVersion: (versionRecord: QuoteVersionRecord) => Promise<void> | void;
}

export const QuoteVersionHistoryModal: React.FC<QuoteVersionHistoryModalProps> = ({
  quote,
  showroom,
  isOpen,
  onClose,
  onRestoreVersion,
}) => {
  const [selectedVersionForView, setSelectedVersionForView] = useState<QuoteVersionRecord | null>(null);
  const [versionToRestore, setVersionToRestore] = useState<QuoteVersionRecord | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);

  if (!isOpen) return null;

  const currentTotals = calculateQuoteTotals(quote);
  const currentVersionNum = quote.version || 1;

  // Build current version virtual snapshot for consistent list comparison
  const currentVersionRecord: QuoteVersionRecord = {
    version: currentVersionNum,
    savedAt: quote.updatedAt || quote.createdAt || new Date().toISOString(),
    savedBy: quote.salesExecutive || 'Showroom Executive',
    savedByEmail: quote.userEmail || '',
    totalAmount: Math.round(currentTotals.finalNetPayable),
    totalMrp: Math.round(currentTotals.totalMrp),
    totalSavings: Math.round(currentTotals.totalSavings),
    overallSavingsPercent: currentTotals.overallSavingsPercent,
    itemCount: currentTotals.totalItemsCount,
    notes: quote.notes,
    customerSnapshot: JSON.parse(JSON.stringify(quote.customer)),
    sectionsSnapshot: JSON.parse(JSON.stringify(quote.sections || [])),
    defaultDiscountPercent: quote.defaultDiscountPercent,
    extraLumpSumDiscount: quote.extraLumpSumDiscount,
    taxRatePercent: quote.taxRatePercent,
    taxType: quote.taxType,
    quoteSnapshot: JSON.parse(JSON.stringify(quote))
  };

  // Combine past version records with the current version record
  const historyList: QuoteVersionRecord[] = [];
  const rawHistory = quote.versionHistory || [];

  // Add historical versions
  rawHistory.forEach(h => {
    // If the version is not the current version number, include it
    if (h.version !== currentVersionNum) {
      historyList.push(h);
    }
  });

  // Always include current version at its corresponding position
  historyList.push(currentVersionRecord);

  // Sort descending by version number (highest / newest at top)
  historyList.sort((a, b) => b.version - a.version);

  // Format date helper
  const formatDateTime = (isoString?: string) => {
    if (!isoString) return 'Just now';
    try {
      const d = new Date(isoString);
      if (isNaN(d.getTime())) return isoString;
      return d.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
    } catch {
      return isoString;
    }
  };

  // Execute restore handler
  const handleConfirmRestore = async () => {
    if (!versionToRestore) return;
    setIsRestoring(true);
    try {
      await onRestoreVersion(versionToRestore);
      setVersionToRestore(null);
      setSelectedVersionForView(null);
      onClose();
    } catch (err) {
      console.error('Error during restore:', err);
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#1C1B1A]/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto animate-in fade-in duration-150">
      
      {/* ------------------------------------------------------------- */}
      {/* 1. READ-ONLY VERSION INSPECTOR MODAL */}
      {/* ------------------------------------------------------------- */}
      {selectedVersionForView ? (
        <div className="bg-white rounded-xl shadow-xl max-w-4xl w-full max-h-[90vh] flex flex-col border border-[#E7E5E2] overflow-hidden animate-in zoom-in-95 duration-150">
          
          {/* Read-Only Top Header */}
          <div className="bg-[#1E3A5F] text-white p-4 sm:p-5 flex items-center justify-between border-b border-[#162D4A]">
            <div className="flex items-center space-x-3">
              <div className="w-9 h-9 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center text-white font-bold">
                <Eye className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <h3 className="font-serif font-bold text-base text-white">
                    Version V{selectedVersionForView.version} (Read-Only Preview)
                  </h3>
                  {selectedVersionForView.version === currentVersionNum ? (
                    <span className="bg-[#3F7D58] text-white font-mono text-[10px] px-2 py-0.5 rounded font-medium">
                      Current Active
                    </span>
                  ) : (
                    <span className="bg-white/15 text-white/90 font-mono text-[10px] px-2 py-0.5 rounded font-medium">
                      Archived Revision
                    </span>
                  )}
                </div>
                <p className="text-xs text-white/70 flex items-center space-x-2 mt-0.5">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Saved on {formatDateTime(selectedVersionForView.savedAt)}</span>
                  <span>•</span>
                  <User className="w-3.5 h-3.5" />
                  <span>By {selectedVersionForView.savedBy || quote.salesExecutive || 'Team Member'}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-2">
              {selectedVersionForView.version !== currentVersionNum && (
                <button
                  onClick={() => setVersionToRestore(selectedVersionForView)}
                  className="bg-[#9C7A3C] hover:bg-[#866832] text-white font-medium px-3 py-1.5 rounded-lg text-xs flex items-center space-x-1.5 shadow-xs transition-all cursor-pointer"
                  title="Restore this version as the new active quotation"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restore This Version</span>
                </button>
              )}
              <button
                onClick={() => setSelectedVersionForView(null)}
                className="p-1.5 text-white/70 hover:text-white rounded-lg hover:bg-white/10 transition-all cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Read-Only Notice Ribbon */}
          <div className="bg-[#FDF6E9] border-b border-[#F2DCB3] px-5 py-2.5 flex items-center justify-between text-xs text-[#8C6225]">
            <div className="flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 text-[#B8863B] shrink-0" />
              <span>
                <strong>Read-Only Mode:</strong> Frozen snapshot of quote #{quote.quoteNumber} at Version {selectedVersionForView.version}.
              </span>
            </div>
            {selectedVersionForView.version !== currentVersionNum && (
              <button
                onClick={() => setVersionToRestore(selectedVersionForView)}
                className="text-[#8C6225] hover:text-[#5E3F11] font-semibold underline underline-offset-2 shrink-0 ml-3 cursor-pointer"
              >
                Restore as Current
              </button>
            )}
          </div>

          {/* Read-Only Content Body */}
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6 bg-[#FAFAF9] text-[#1C1B1A]">
            
            {/* Customer & Parameters Card */}
            <div className="bg-white rounded-xl p-4 border border-[#E7E5E2] shadow-xs grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <span className="font-mono text-[10px] font-semibold text-[#9A9792] uppercase block mb-1">
                  Customer Details at this Version
                </span>
                <p className="font-serif font-bold text-sm text-[#1C1B1A]">
                  {selectedVersionForView.customerSnapshot?.name || quote.customer.name || 'Unnamed Client'}
                </p>
                <p className="text-[#6B6864] font-mono text-[11px] mt-0.5">
                  Phone: {selectedVersionForView.customerSnapshot?.phone || quote.customer.phone || '—'}
                </p>
                {selectedVersionForView.customerSnapshot?.projectAddress && (
                  <p className="text-[#6B6864] mt-0.5">
                    Address: {selectedVersionForView.customerSnapshot.projectAddress}
                  </p>
                )}
                {selectedVersionForView.customerSnapshot?.architectName && (
                  <p className="text-[#6B6864] mt-0.5">
                    Architect: {selectedVersionForView.customerSnapshot.architectName}
                  </p>
                )}
              </div>

              <div className="bg-[#FAFAF9] p-3 rounded-lg border border-[#E7E5E2] space-y-1.5">
                <span className="font-mono text-[10px] font-semibold text-[#9A9792] uppercase block">
                  Quote Configuration
                </span>
                <div className="flex justify-between text-[#6B6864]">
                  <span>Default Trade Discount:</span>
                  <span className="font-mono font-bold text-[#1C1B1A]">
                    {selectedVersionForView.defaultDiscountPercent ?? quote.defaultDiscountPercent}%
                  </span>
                </div>
                <div className="flex justify-between text-[#6B6864]">
                  <span>Tax Setup:</span>
                  <span className="font-medium text-[#1C1B1A]">
                    18% GST ({(selectedVersionForView.taxType || quote.taxType || 'inclusive').toUpperCase()})
                  </span>
                </div>
                {selectedVersionForView.notes && (
                  <div className="pt-1.5 border-t border-[#E7E5E2] text-[#6B6864] italic text-[11px]">
                    "{selectedVersionForView.notes}"
                  </div>
                )}
              </div>
            </div>

            {/* Bathroom Sections & Line Items */}
            <div className="space-y-4">
              <h4 className="font-serif font-bold text-sm text-[#1C1B1A] flex items-center space-x-2">
                <Bath className="w-4 h-4 text-[#1E3A5F]" />
                <span>Bathroom Sections & Fitted Line Items ({selectedVersionForView.sectionsSnapshot?.length || 0} Sections)</span>
              </h4>

              {selectedVersionForView.sectionsSnapshot && selectedVersionForView.sectionsSnapshot.length > 0 ? (
                selectedVersionForView.sectionsSnapshot.map((section, sIdx) => {
                  const sectionMrp = section.items.reduce((sum, it) => sum + (it.product.mrp * it.quantity), 0);
                  const defaultDisc = selectedVersionForView.defaultDiscountPercent ?? quote.defaultDiscountPercent;
                  const sectionNet = section.items.reduce((sum, it) => {
                    const disc = it.customDiscountPercent !== undefined ? it.customDiscountPercent : defaultDisc;
                    const unitNet = it.unitPriceOverride !== undefined ? it.unitPriceOverride : Math.round(it.product.mrp * (1 - disc / 100));
                    return sum + (unitNet * it.quantity);
                  }, 0);

                  return (
                    <div key={section.id || sIdx} className="bg-white rounded-xl border border-[#E7E5E2] shadow-xs overflow-hidden">
                      <div className="bg-[#1E3A5F] text-white px-4 py-2.5 flex items-center justify-between">
                        <div className="flex items-center space-x-2">
                          <span className="w-5 h-5 rounded bg-white/10 text-white font-mono font-semibold text-xs flex items-center justify-center">
                            {sIdx + 1}
                          </span>
                          <span className="font-medium text-xs text-white">{section.name}</span>
                          <span className="text-[10px] text-white/70 bg-white/10 px-2 py-0.5 rounded">
                            {section.items.length} item{section.items.length === 1 ? '' : 's'}
                          </span>
                        </div>
                        <div className="text-right text-xs">
                          <span className="text-white/60 mr-2 line-through text-[11px] font-mono">MRP ₹{Math.round(sectionMrp).toLocaleString('en-IN')}</span>
                          <span className="font-medium text-white font-mono">Offer ₹{Math.round(sectionNet).toLocaleString('en-IN')}</span>
                        </div>
                      </div>

                      {section.items.length === 0 ? (
                        <div className="p-4 text-center text-xs text-[#9A9792] italic">
                          No items in this bathroom section for this version snapshot.
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs border-collapse">
                            <thead>
                              <tr className="bg-[#FAFAF9] border-b border-[#E7E5E2] text-[11px] font-semibold text-[#6B6864]">
                                <th className="p-2.5 pl-4 w-12 text-center">#</th>
                                <th className="p-2.5">SKU & Description</th>
                                <th className="p-2.5 text-right w-16">Qty</th>
                                <th className="p-2.5 text-right w-24">MRP</th>
                                <th className="p-2.5 text-center w-20">Trade Disc</th>
                                <th className="p-2.5 text-right w-24">Offer Price</th>
                                <th className="p-2.5 pr-4 text-right w-28">Total</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E7E5E2]">
                              {section.items.map((item, itIdx) => {
                                const disc = item.customDiscountPercent !== undefined ? item.customDiscountPercent : defaultDisc;
                                const unitNet = item.unitPriceOverride !== undefined ? item.unitPriceOverride : Math.round(item.product.mrp * (1 - disc / 100));
                                const totalNet = unitNet * item.quantity;

                                return (
                                  <tr key={item.id || itIdx} className="hover:bg-[#FAFAF9]">
                                    <td className="p-2.5 pl-4 text-center text-[#9A9792] font-mono text-[11px]">
                                      {itIdx + 1}
                                    </td>
                                    <td className="p-2.5">
                                      <div className="flex items-start space-x-2.5">
                                        {item.product.imageUrl && (
                                          <img 
                                            src={item.product.imageUrl} 
                                            alt={item.product.skuCode}
                                            className="w-8 h-8 object-contain rounded border border-[#E7E5E2] bg-white shrink-0"
                                            referrerPolicy="no-referrer"
                                            onError={(e) => {
                                              (e.target as HTMLElement).style.display = 'none';
                                            }}
                                          />
                                        )}
                                        <div>
                                          <div className="flex items-center space-x-1.5">
                                            <span className="font-mono font-semibold text-[#1C1B1A] text-[11px]">
                                              {item.product.skuCode}
                                            </span>
                                            {item.product.priceSegment && (
                                              <span className="text-[9px] font-mono font-medium bg-[#FAFAF9] text-[#6B6864] px-1.5 py-0.2 rounded border border-[#E7E5E2]">
                                                {item.product.priceSegment}
                                              </span>
                                            )}
                                          </div>
                                          <p className="text-[#6B6864] line-clamp-1 text-[11px]">
                                            {item.product.description}
                                          </p>
                                        </div>
                                      </div>
                                    </td>
                                    <td className="p-2.5 text-right font-mono text-[#1C1B1A]">
                                      {item.quantity}
                                    </td>
                                    <td className="p-2.5 text-right font-mono text-[#6B6864]">
                                      ₹{Math.round(item.product.mrp).toLocaleString('en-IN')}
                                    </td>
                                    <td className="p-2.5 text-center">
                                      <div className="flex flex-col items-center justify-center gap-0.5">
                                        <span className={`font-mono text-[10px] px-1.5 py-0.5 rounded font-medium ${
                                          item.customDiscountPercent !== undefined 
                                            ? 'bg-[#FDF6E9] text-[#8C6225] border border-[#F2DCB3]' 
                                            : 'bg-[#EAF3ED] text-[#2E5E42]'
                                        }`}>
                                          {disc}%
                                        </span>
                                        {item.customDiscountPercent !== undefined && (
                                          <span className="text-[8px] font-mono font-medium text-[#8C6225] bg-[#FDF6E9] px-1 rounded border border-[#F2DCB3]">
                                            Edited
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                    <td className="p-2.5 text-right font-mono text-[#1C1B1A]">
                                      ₹{Math.round(unitNet).toLocaleString('en-IN')}
                                    </td>
                                    <td className="p-2.5 pr-4 text-right font-mono font-semibold text-[#1C1B1A]">
                                      ₹{Math.round(totalNet).toLocaleString('en-IN')}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="p-6 bg-white rounded-xl border border-[#E7E5E2] text-center text-xs text-[#9A9792]">
                  No bathroom section snapshots recorded for this version.
                </div>
              )}
            </div>

            {/* Grand Total Summary Box at Version */}
            <div className="bg-white p-5 rounded-xl border border-[#E7E5E2] shadow-xs flex flex-col sm:flex-row items-center justify-between gap-4">
              <div>
                <span className="text-[10px] font-mono text-[#9A9792] uppercase block">
                  Snapshot Grand Total (Version V{selectedVersionForView.version})
                </span>
                <p className="text-xs text-[#6B6864] mt-0.5">
                  Saved on {formatDateTime(selectedVersionForView.savedAt)} by {selectedVersionForView.savedBy || quote.salesExecutive}
                </p>
              </div>

              <div className="text-right">
                {selectedVersionForView.totalMrp && selectedVersionForView.totalMrp > 0 && (
                  <span className="text-xs text-[#9A9792] font-mono line-through mr-2">
                    MRP ₹{Math.round(selectedVersionForView.totalMrp).toLocaleString('en-IN')}
                  </span>
                )}
                <span className="font-mono text-2xl font-bold text-[#1C1B1A]">
                  ₹{Math.round(selectedVersionForView.totalAmount).toLocaleString('en-IN')}
                </span>
                {selectedVersionForView.overallSavingsPercent !== undefined && Number(selectedVersionForView.overallSavingsPercent) > 0 && (
                  <span className="block text-[11px] text-[#3F7D58] font-medium mt-0.5">
                    Customer Savings: {selectedVersionForView.overallSavingsPercent}% Off
                  </span>
                )}
              </div>
            </div>

          </div>

          {/* Read-Only Modal Footer */}
          <div className="bg-[#FAFAF9] p-4 border-t border-[#E7E5E2] flex items-center justify-between">
            <button
              onClick={() => setSelectedVersionForView(null)}
              className="bg-white hover:bg-[#FAFAF9] text-[#1C1B1A] font-medium px-4 py-2 rounded-lg text-xs border border-[#E7E5E2] transition-all cursor-pointer"
            >
              Back to Versions List
            </button>

            {selectedVersionForView.version !== currentVersionNum && (
              <button
                onClick={() => setVersionToRestore(selectedVersionForView)}
                className="bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-medium px-4 py-2 rounded-lg text-xs flex items-center space-x-2 shadow-xs transition-all cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restore Version V{selectedVersionForView.version} as Current</span>
              </button>
            )}
          </div>

        </div>
      ) : (

        /* ------------------------------------------------------------- */
        /* 2. VERSION HISTORY MASTER LIST MODAL */
        /* ------------------------------------------------------------- */
        <div className="bg-white rounded-xl shadow-xl max-w-3xl w-full max-h-[85vh] flex flex-col border border-[#E7E5E2] overflow-hidden animate-in zoom-in-95 duration-150">
          
          {/* Header */}
          <div className="bg-[#1E3A5F] text-white p-4 sm:p-5 flex items-center justify-between border-b border-[#162D4A]">
            <div className="flex items-center space-x-3">
              <div className="w-9 h-9 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center text-white font-bold">
                <History className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <h3 className="font-mono font-bold text-base text-white">
                    #{quote.quoteNumber}
                  </h3>
                  <span className="bg-white/15 text-white font-mono text-[11px] px-2 py-0.5 rounded">
                    Version History ({historyList.length} Revisions)
                  </span>
                </div>
                <p className="text-xs text-white/70">
                  Client: {quote.customer.name || 'Valued Client'} • Track price adjustments & compare revisions
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              className="p-1.5 text-white/70 hover:text-white rounded-lg hover:bg-white/10 transition-all cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Explanatory Info Ribbon */}
          <div className="bg-[#FAFAF9] px-5 py-2.5 border-b border-[#E7E5E2] text-xs text-[#6B6864] flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <Sparkles className="w-3.5 h-3.5 text-[#9C7A3C] shrink-0" />
              <span>
                Every time you click <strong>"Save as Rev v[N]"</strong>, a complete snapshot is permanently stored. You can view or restore any revision at any time.
              </span>
            </div>
          </div>

          {/* List of Versions */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3.5 bg-[#FAFAF9]">
            {historyList.map((verRecord) => {
              const isCurrent = verRecord.version === currentVersionNum;
              
              // Calculate price difference vs current version
              const priceDiff = verRecord.totalAmount - currentTotals.finalNetPayable;

              return (
                <div
                  key={`version_${verRecord.version}`}
                  className={`rounded-xl p-4 sm:p-5 border transition-all ${
                    isCurrent 
                      ? 'bg-white border-[#1E3A5F] shadow-xs ring-1 ring-[#1E3A5F]/15' 
                      : 'bg-white border-[#E7E5E2] shadow-xs hover:border-[#D5D2CD]'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    
                    {/* Left Column: Version & Metadata */}
                    <div className="space-y-1.5">
                      <div className="flex items-center space-x-2.5">
                        <span className={`text-xs px-2.5 py-0.5 rounded-md font-mono font-semibold ${
                          isCurrent 
                            ? 'bg-[#1E3A5F] text-white' 
                            : 'bg-[#FAFAF9] text-[#1C1B1A] border border-[#E7E5E2]'
                        }`}>
                          Rev V{verRecord.version}
                        </span>

                        {isCurrent && (
                          <span className="bg-[#EAF3ED] text-[#2E5E42] text-[10px] font-medium px-2 py-0.5 rounded border border-[#CBE2D4]">
                            Current Active Version
                          </span>
                        )}

                        <span className="text-[11px] text-[#6B6864] bg-[#FAFAF9] px-2 py-0.5 rounded border border-[#E7E5E2]">
                          {verRecord.sectionsSnapshot?.length || quote.sections.length} Bathrooms • {verRecord.itemCount} Fittings
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6B6864]">
                        <span className="flex items-center space-x-1">
                          <Calendar className="w-3.5 h-3.5 text-[#9A9792]" />
                          <span>{formatDateTime(verRecord.savedAt)}</span>
                        </span>
                        <span>•</span>
                        <span className="flex items-center space-x-1">
                          <User className="w-3.5 h-3.5 text-[#9A9792]" />
                          <span className="text-[#1C1B1A]">
                            {verRecord.savedBy || quote.salesExecutive || 'Team Member'}
                          </span>
                        </span>
                      </div>

                      {verRecord.notes && (
                        <p className="text-[11px] text-[#6B6864] italic line-clamp-1">
                          "{verRecord.notes}"
                        </p>
                      )}
                    </div>

                    {/* Right Column: Pricing & Action Buttons */}
                    <div className="flex sm:flex-col items-end justify-between sm:justify-center gap-2 border-t sm:border-t-0 pt-2 sm:pt-0 border-[#E7E5E2]">
                      
                      <div className="text-left sm:text-right">
                        <div className="flex items-baseline space-x-2 sm:justify-end">
                          {verRecord.totalMrp && verRecord.totalMrp > 0 && (
                            <span className="text-xs text-[#9A9792] font-mono line-through">
                              MRP ₹{Math.round(verRecord.totalMrp).toLocaleString('en-IN')}
                            </span>
                          )}
                          <span className="font-mono text-base sm:text-lg font-bold text-[#1C1B1A]">
                            ₹{Math.round(verRecord.totalAmount).toLocaleString('en-IN')}
                          </span>
                        </div>

                        {!isCurrent && Math.abs(priceDiff) >= 1 && (
                          <div className="flex items-center space-x-1 text-[11px] font-mono justify-start sm:justify-end mt-0.5">
                            {priceDiff < 0 ? (
                              <span className="text-[#3F7D58] flex items-center">
                                <ArrowDownRight className="w-3.5 h-3.5" />
                                <span>₹{Math.abs(Math.round(priceDiff)).toLocaleString('en-IN')} lower</span>
                              </span>
                            ) : (
                              <span className="text-[#B8863B] flex items-center">
                                <ArrowUpRight className="w-3.5 h-3.5" />
                                <span>+₹{Math.round(priceDiff).toLocaleString('en-IN')} higher</span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Action Buttons */}
                      <div className="flex items-center space-x-2">
                        <button
                          onClick={() => setSelectedVersionForView(verRecord)}
                          className="bg-white hover:bg-[#FAFAF9] text-[#1C1B1A] font-medium px-3 py-1 rounded-lg text-xs flex items-center space-x-1 border border-[#E7E5E2] transition-all cursor-pointer"
                          title="View read-only snapshot details"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#6B6864]" />
                          <span>View</span>
                        </button>

                        {!isCurrent && (
                          <button
                            onClick={() => setVersionToRestore(verRecord)}
                            className="bg-[#9C7A3C] hover:bg-[#866832] text-white font-medium px-3 py-1 rounded-lg text-xs flex items-center space-x-1 shadow-xs transition-all cursor-pointer"
                            title="Restore this past version as current"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Restore</span>
                          </button>
                        )}
                      </div>

                    </div>

                  </div>
                </div>
              );
            })}
          </div>

          {/* Footer */}
          <div className="bg-[#FAFAF9] text-[#1C1B1A] p-4 border-t border-[#E7E5E2] flex items-center justify-between">
            <div className="text-xs text-[#6B6864]">
              Active Quote: <strong className="text-[#1C1B1A] font-mono">#{quote.quoteNumber} (v{currentVersionNum})</strong>
            </div>

            <button
              onClick={onClose}
              className="bg-white hover:bg-[#FAFAF9] text-[#1C1B1A] font-medium px-4 py-1.5 rounded-lg text-xs border border-[#E7E5E2] transition-all cursor-pointer"
            >
              Close
            </button>
          </div>

        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 3. RESTORE CONFIRMATION MODAL */}
      {/* ------------------------------------------------------------- */}
      {versionToRestore && (
        <div className="fixed inset-0 z-60 bg-[#1C1B1A]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full border border-[#E7E5E2] overflow-hidden animate-in zoom-in-95 duration-150">
            
            <div className="bg-[#1E3A5F] text-white p-5 flex items-center space-x-3">
              <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center font-bold">
                <RotateCcw className="w-4 h-4 text-white" />
              </div>
              <div>
                <h4 className="font-serif font-bold text-base text-white">
                  Restore Version V{versionToRestore.version}?
                </h4>
                <p className="text-xs text-white/70 font-mono">
                  Quote #{quote.quoteNumber}
                </p>
              </div>
            </div>

            <div className="p-5 space-y-4 text-xs text-[#1C1B1A]">
              <div className="bg-[#FDF6E9] border border-[#F2DCB3] p-3.5 rounded-lg space-y-1 text-[#8C6225]">
                <p className="font-semibold flex items-center space-x-1.5">
                  <AlertCircle className="w-4 h-4 text-[#B8863B] shrink-0" />
                  <span>Nothing will be lost</span>
                </p>
                <p className="text-[11px] leading-relaxed text-[#8C6225]">
                  Before restoring, current version (<strong>v{currentVersionNum}</strong>) is automatically saved in Version History.
                </p>
              </div>

              <div className="space-y-2 bg-[#FAFAF9] p-3.5 rounded-lg border border-[#E7E5E2]">
                <div className="flex justify-between">
                  <span className="text-[#6B6864]">Version to restore:</span>
                  <span className="font-bold text-[#1C1B1A] font-mono">Rev V{versionToRestore.version}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B6864]">Saved on:</span>
                  <span className="text-[#1C1B1A]">{formatDateTime(versionToRestore.savedAt)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B6864]">Total at that version:</span>
                  <span className="font-bold text-[#1C1B1A] font-mono text-sm">
                    ₹{Math.round(versionToRestore.totalAmount).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between border-t border-[#E7E5E2] pt-1.5">
                  <span className="text-[#6B6864]">New active version will become:</span>
                  <span className="font-bold text-[#1E3A5F] font-mono text-sm">
                    Rev V{(quote.versionHistory?.reduce((max, h) => Math.max(max, h.version), currentVersionNum) || currentVersionNum) + 1}
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-[#6B6864]">
                Are you sure you want to make Version V{versionToRestore.version}'s items, sections, and discounts the active quote?
              </p>
            </div>

            <div className="bg-[#FAFAF9] p-4 border-t border-[#E7E5E2] flex items-center justify-end space-x-2">
              <button
                disabled={isRestoring}
                onClick={() => setVersionToRestore(null)}
                className="bg-white hover:bg-[#FAFAF9] text-[#1C1B1A] font-medium px-4 py-2 rounded-lg text-xs border border-[#E7E5E2] transition-all cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                disabled={isRestoring}
                onClick={handleConfirmRestore}
                className="bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-medium px-4 py-2 rounded-lg text-xs flex items-center space-x-1.5 shadow-xs transition-all cursor-pointer disabled:opacity-50"
              >
                {isRestoring ? (
                  <span>Restoring...</span>
                ) : (
                  <>
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Confirm & Restore</span>
                  </>
                )}
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
};
