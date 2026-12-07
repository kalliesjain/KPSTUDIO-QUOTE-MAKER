import React, { useEffect, useState } from 'react';
import {
  X,
  ExternalLink,
  Download,
  FileSpreadsheet,
  Layers,
  MessageSquarePlus,
  RotateCcw,
  Clock,
  User,
  Phone,
  MapPin,
  Briefcase,
  ArrowUpRight,
  ArrowDownRight,
  Calendar
} from 'lucide-react';
import {
  FollowUpChannel,
  FollowUpEntry,
  PipelineStatus,
  Quotation,
  QuoteVersionRecord,
  SavedQuoteSummary,
  ShowroomInfo
} from '../types';
import { calculateQuoteTotals, normalizeQuote } from '../utils/quoteUtils';
import {
  buildQuotationFromVersionRecord,
  getChannelBadgeClass,
  getFollowUpDueInfo,
  sortFollowUpsNewestFirst,
  formatShortDate
} from '../utils/followUpUtils';
import { loadFullQuotation, saveQuotation } from '../services/storage';
import { loadQuotationFromFirestore, saveQuotationToFirestore } from '../services/firestoreService';
import { restoreQuoteVersion } from '../services/storage';
import { exportQuotationToPdf } from '../services/pdfExport';
import { exportQuotationToExcel } from '../services/excelExport';
import { PipelineStatusSelector } from './PipelineStatusSelector';

interface QuoteDetailDrawerProps {
  summary: SavedQuoteSummary | null;
  initialTab?: 'revisions' | 'followups';
  showroom: ShowroomInfo;
  isCloudUser: boolean;
  authorName: string;
  authorEmail: string;
  onClose: () => void;
  onLoadQuote: (quote: Quotation) => void;
  onOpenFollowUpModal: (summary: SavedQuoteSummary) => void;
  onStatusChange: (quoteId: string, newStatus: PipelineStatus) => Promise<void>;
  onVersionRestored: (restored: Quotation) => void;
  onNotice: (message: string, type?: 'success' | 'info' | 'error') => void;
}

export const QuoteDetailDrawer: React.FC<QuoteDetailDrawerProps> = ({
  summary,
  initialTab = 'revisions',
  showroom,
  isCloudUser,
  authorName,
  authorEmail,
  onClose,
  onLoadQuote,
  onOpenFollowUpModal,
  onStatusChange,
  onVersionRestored,
  onNotice
}) => {
  const [activeTab, setActiveTab] = useState<'revisions' | 'followups'>(initialTab);
  const [fullQuote, setFullQuote] = useState<Quotation | null>(null);
  const [isLoadingFull, setIsLoadingFull] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, summary?.id]);

  useEffect(() => {
    if (!summary) {
      setFullQuote(null);
      return;
    }

    let cancelled = false;
    setIsLoadingFull(true);

    (async () => {
      try {
        let loaded: Quotation | null = null;
        if (isCloudUser) {
          loaded = await loadQuotationFromFirestore(summary.id);
        }
        if (!loaded) {
          loaded = loadFullQuotation(summary.id);
        }
        if (!cancelled) {
          setFullQuote(loaded ? normalizeQuote(loaded) : null);
        }
      } catch (err) {
        console.warn('Drawer load quote warning:', err);
      } finally {
        if (!cancelled) setIsLoadingFull(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [summary?.id, summary?.version, summary?.updatedAt, isCloudUser]);

  if (!summary) return null;

  const dueInfo = getFollowUpDueInfo(
    summary.nextFollowUpDate,
    summary.pipelineStatus,
    summary.archived
  );

  // Build unified version list (newest first) from fullQuote (or fallback to summary.versionHistory)
  const versionsList: QuoteVersionRecord[] = (() => {
    const base = fullQuote;
    const rawHistory = base?.versionHistory || summary.versionHistory || [];
    const currentVersionNum = base?.version || summary.version || 1;
    const currentTotals = base ? calculateQuoteTotals(base) : null;

    const currentRecord: QuoteVersionRecord = {
      version: currentVersionNum,
      savedAt: base?.updatedAt || summary.updatedAt || summary.createdAt,
      savedBy: base?.salesExecutive || summary.salesExecutive || 'Team Member',
      savedByEmail: base?.userEmail || summary.userEmail || '',
      totalAmount: currentTotals ? Math.round(currentTotals.finalNetPayable) : summary.totalAmount,
      totalMrp: currentTotals ? Math.round(currentTotals.totalMrp) : summary.totalMrp,
      itemCount: currentTotals ? currentTotals.totalItemsCount : summary.itemCount,
      revisionNote: base?.revisionNote || summary.revisionNote || '',
      notes: base?.notes,
      sectionsSnapshot: base?.sections || [],
      customerSnapshot: base?.customer
    };

    const list: QuoteVersionRecord[] = rawHistory.filter(h => h.version !== currentVersionNum);
    list.push(currentRecord);
    return list.sort((a, b) => b.version - a.version);
  })();

  const followUpsList: FollowUpEntry[] = sortFollowUpsNewestFirst(
    fullQuote?.followUps?.length ? fullQuote.followUps : summary.followUps
  );

  const handleExportVersionPdf = async (record: QuoteVersionRecord) => {
    if (!fullQuote || busyAction) return;
    setBusyAction(`pdf-${record.version}`);
    try {
      const targetQuote = buildQuotationFromVersionRecord(fullQuote, record);
      await exportQuotationToPdf(targetQuote, showroom);
    } catch (err: any) {
      onNotice(err?.message || `Failed to export v${record.version} PDF`, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportVersionExcel = async (record: QuoteVersionRecord) => {
    if (!fullQuote || busyAction) return;
    setBusyAction(`excel-${record.version}`);
    try {
      const targetQuote = buildQuotationFromVersionRecord(fullQuote, record);
      await exportQuotationToExcel(targetQuote, showroom);
    } catch (err: any) {
      onNotice(err?.message || `Failed to export v${record.version} Excel`, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreVersion = async (record: QuoteVersionRecord) => {
    if (!fullQuote || busyAction) return;
    setBusyAction(`restore-${record.version}`);
    try {
      const restored = restoreQuoteVersion(fullQuote, record, authorName, authorEmail);
      if (isCloudUser) {
        await saveQuotationToFirestore(restored, false, authorName, authorEmail);
      }
      saveQuotation(restored, false, authorName, authorEmail);
      setFullQuote(restored);
      onVersionRestored(restored);
      onNotice(`Restored v${record.version} as new active Rev v${restored.version}`, 'success');
    } catch (err: any) {
      onNotice(err?.message || 'Could not restore revision.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const formatDateTime = (iso?: string) => {
    if (!iso) return '-';
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return iso;
      return d.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#1C1B1A]/40 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="w-full max-w-2xl bg-white h-full shadow-2xl border-l border-[#E7E5E2] flex flex-col overflow-hidden">
        {/* Drawer Header */}
        <div className="bg-[#0F213F] text-white px-5 py-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold bg-white/15 px-2 py-0.5 rounded">
                #{summary.quoteNumber}
              </span>
              <span className="bg-[#FDF6E9] text-[#8C6225] font-mono text-[10px] font-bold px-2 py-0.5 rounded">
                Active v{summary.version}
              </span>
              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${dueInfo.badgeClass}`}>
                {dueInfo.label}
              </span>
            </div>
            <h3 className="font-serif font-bold text-lg text-white mt-1.5 truncate">
              {summary.customerName || 'Valued Client'}
            </h3>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-white/75 mt-1">
              {summary.customerPhone && summary.customerPhone !== '-' && (
                <span className="flex items-center gap-1 font-mono">
                  <Phone className="w-3 h-3" /> {summary.customerPhone}
                </span>
              )}
              {(fullQuote?.customer?.architectName || summary.architectName) && (
                <span className="flex items-center gap-1">
                  <Briefcase className="w-3 h-3" /> {fullQuote?.customer?.architectName || summary.architectName}
                </span>
              )}
              {(fullQuote?.customer?.projectAddress || summary.projectAddress) && (
                <span className="flex items-center gap-1 truncate max-w-[240px]">
                  <MapPin className="w-3 h-3 shrink-0" /> {fullQuote?.customer?.projectAddress || summary.projectAddress}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="text-white/70 hover:text-white p-1 rounded-lg hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary Action Strip */}
        <div className="px-5 py-3 bg-[#FAFAF9] border-b border-[#E7E5E2] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div>
              <span className="block text-[10px] font-semibold uppercase text-[#6B6864]">Active Total</span>
              <span className="font-mono font-bold text-sm text-[#1E3A5F]">
                ₹{summary.totalAmount.toLocaleString('en-IN')}
              </span>
              <span className="text-[11px] text-[#6B6864] ml-1.5">({summary.itemCount} units)</span>
            </div>
            <PipelineStatusSelector
              status={summary.pipelineStatus}
              onChange={(st) => onStatusChange(summary.id, st)}
              size="sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenFollowUpModal(summary)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#FEF3C7] hover:bg-[#FDE68A] text-[#92400E] border border-[#FCD34D] flex items-center gap-1 cursor-pointer"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>+ Follow-Up</span>
            </button>
            <button
              type="button"
              disabled={!fullQuote}
              onClick={() => fullQuote && onLoadQuote(fullQuote)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#1E3A5F] hover:bg-[#162D4A] disabled:opacity-50 text-white flex items-center gap-1 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open in Editor</span>
            </button>
          </div>
        </div>

        {/* Drawer Tabs */}
        <div className="px-5 pt-3 border-b border-[#E7E5E2] flex items-center gap-4 bg-white">
          <button
            type="button"
            onClick={() => setActiveTab('revisions')}
            className={`pb-2.5 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'revisions'
                ? 'border-[#1E3A5F] text-[#1E3A5F]'
                : 'border-transparent text-[#6B6864] hover:text-[#1C1B1A]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Revisions ({versionsList.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('followups')}
            className={`pb-2.5 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'followups'
                ? 'border-[#1E3A5F] text-[#1E3A5F]'
                : 'border-transparent text-[#6B6864] hover:text-[#1C1B1A]'
            }`}
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>Follow-Up Log ({followUpsList.length})</span>
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-[#FAFAF9]/60">
          {isLoadingFull && (
            <div className="text-xs font-mono text-[#6B6864] bg-white border border-[#E7E5E2] rounded-lg px-3 py-2 flex items-center gap-2">
              <span className="w-3.5 h-3.5 border-2 border-[#1E3A5F]/30 border-t-[#1E3A5F] rounded-full animate-spin" />
              <span>Loading full quote versions &amp; items...</span>
            </div>
          )}

          {activeTab === 'revisions' ? (
            <div className="space-y-3">
              {versionsList.map((ver, idx) => {
                const isCurrent = ver.version === (fullQuote?.version || summary.version);
                const prevVer = versionsList[idx + 1];
                const diff = prevVer ? ver.totalAmount - prevVer.totalAmount : 0;

                return (
                  <div
                    key={ver.version}
                    className={`bg-white rounded-xl p-4 border transition-all ${
                      isCurrent
                        ? 'border-[#1E3A5F] ring-1 ring-[#1E3A5F]/15 shadow-xs'
                        : 'border-[#E7E5E2]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#EBF1F7] text-[#1E3A5F]">
                            v{ver.version}
                          </span>
                          {isCurrent && (
                            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#EAF3ED] text-[#2E5E42] border border-[#CBE2D4]">
                              Current Active
                            </span>
                          )}
                          {prevVer && diff !== 0 && (
                            <span
                              className={`inline-flex items-center gap-0.5 text-[11px] font-mono font-semibold ${
                                diff > 0 ? 'text-amber-700' : 'text-emerald-700'
                              }`}
                            >
                              {diff > 0 ? (
                                <ArrowUpRight className="w-3 h-3" />
                              ) : (
                                <ArrowDownRight className="w-3 h-3" />
                              )}
                              {diff > 0 ? '+' : '-'}₹{Math.abs(diff).toLocaleString('en-IN')} vs v{prevVer.version}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#6B6864] mt-1.5 flex flex-wrap items-center gap-2">
                          <span className="flex items-center gap-1">
                            <Clock className="w-3 h-3" /> {formatDateTime(ver.savedAt)}
                          </span>
                          <span>•</span>
                          <span className="flex items-center gap-1">
                            <User className="w-3 h-3" /> {ver.savedBy || summary.salesExecutive || 'Team'}
                          </span>
                        </p>
                      </div>

                      <div className="text-right">
                        <div className="font-mono font-bold text-sm text-[#1C1B1A]">
                          ₹{(ver.totalAmount || 0).toLocaleString('en-IN')}
                        </div>
                        <div className="text-[11px] font-mono text-[#6B6864]">
                          {ver.itemCount || 0} units
                        </div>
                      </div>
                    </div>

                    {(ver.revisionNote || ver.notes) && (
                      <p className="mt-2.5 text-xs text-[#334155] bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg px-3 py-2">
                        <strong className="text-[#1E3A5F]">Note:</strong> {ver.revisionNote || ver.notes}
                      </p>
                    )}

                    <div className="mt-3 pt-2.5 border-t border-[#E7E5E2] flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={!fullQuote || busyAction !== null}
                        onClick={() => handleExportVersionPdf(ver)}
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white hover:bg-[#FAFAF9] text-[#1E3A5F] border border-[#E7E5E2] disabled:opacity-40 flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{busyAction === `pdf-${ver.version}` ? 'Exporting...' : `v${ver.version} PDF`}</span>
                      </button>

                      <button
                        type="button"
                        disabled={!fullQuote || busyAction !== null}
                        onClick={() => handleExportVersionExcel(ver)}
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#EAF3ED]/50 hover:bg-[#EAF3ED] text-[#2E5E42] border border-[#CBE2D4] disabled:opacity-40 flex items-center gap-1 cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>{busyAction === `excel-${ver.version}` ? 'Exporting...' : `v${ver.version} Excel`}</span>
                      </button>

                      {!isCurrent && (
                        <button
                          type="button"
                          disabled={!fullQuote || busyAction !== null}
                          onClick={() => handleRestoreVersion(ver)}
                          className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#FDF6E9] hover:bg-[#FAECD2] text-[#8C6225] border border-[#F2DCB3] disabled:opacity-40 flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{busyAction === `restore-${ver.version}` ? 'Restoring...' : 'Restore'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3">
              {/* Next Follow-up Banner */}
              <div className="bg-white rounded-xl p-4 border border-[#E7E5E2] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#6B6864] block">
                    Next Scheduled Follow-Up
                  </span>
                  <div className="flex items-center gap-2 mt-1">
                    <Calendar className="w-4 h-4 text-[#1E3A5F]" />
                    <span className="font-mono text-sm font-bold text-[#1C1B1A]">
                      {summary.nextFollowUpDate ? formatShortDate(summary.nextFollowUpDate) : 'Not scheduled'}
                    </span>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${dueInfo.badgeClass}`}>
                      {dueInfo.label}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenFollowUpModal(summary)}
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#1E3A5F] hover:bg-[#162D4A] text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5" />
                  <span>Add Follow-Up</span>
                </button>
              </div>

              {followUpsList.length === 0 ? (
                <div className="bg-white rounded-xl p-8 border border-dashed border-[#E7E5E2] text-center">
                  <MessageSquarePlus className="w-7 h-7 text-[#9A9792] mx-auto mb-2 opacity-60" />
                  <p className="text-xs font-semibold text-[#1C1B1A]">No follow-ups logged yet</p>
                  <p className="text-[11px] text-[#6B6864] mt-1">
                    Log a call, WhatsApp update, or showroom visit so the whole team stays in sync.
                  </p>
                </div>
              ) : (
                followUpsList.map((entry) => (
                  <div key={entry.id} className="bg-white rounded-xl p-4 border border-[#E7E5E2] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${getChannelBadgeClass(entry.channel)}`}>
                          {entry.channel}
                        </span>
                        <span className="text-xs font-semibold text-[#1C1B1A]">{entry.loggedBy}</span>
                        {entry.statusAfter && (
                          <span className="text-[10px] font-mono bg-[#FAFAF9] border border-[#E7E5E2] px-2 py-0.5 rounded text-[#6B6864]">
                            Stage → {entry.statusAfter}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-mono text-[#6B6864]">
                        {formatDateTime(entry.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-[#1C1B1A] leading-relaxed">{entry.note}</p>
                    {entry.nextFollowUpDate && (
                      <p className="text-[11px] font-mono text-[#1E3A5F] flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        <span>Next reminder set for {formatShortDate(entry.nextFollowUpDate)}</span>
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
