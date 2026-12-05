import React, { useState, useEffect, useMemo } from 'react';
import { 
  History, 
  Search, 
  Trash2, 
  ExternalLink, 
  Download, 
  FileSpreadsheet, 
  Calendar, 
  User, 
  Phone, 
  FileText, 
  Cloud,
  HardDrive,
  Archive,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Flame,
  Clock,
  Snowflake,
  Trophy,
  XCircle,
  FileEdit,
  TrendingUp,
  CheckCircle,
  AlertCircle
} from 'lucide-react';
import { SavedQuoteSummary, Quotation, ShowroomInfo, PipelineStatus } from '../types';
import { 
  getSavedQuotes, 
  loadFullQuotation, 
  deleteQuotation, 
  archiveQuotation as archiveQuotationLocal,
  updateQuotationPipelineStatus as updateQuotationPipelineStatusLocal
} from '../services/storage';
import { 
  subscribeToQuotations, 
  loadQuotationFromFirestore, 
  deleteQuotationFromFirestore,
  archiveQuotationInFirestore,
  updateQuotationPipelineStatusInFirestore,
  getCachedCloudQuotes
} from '../services/firestoreService';
import { exportQuotationToPdf } from '../services/pdfExport';
import { exportQuotationToExcel } from '../services/excelExport';
import { useAuth } from '../context/AuthContext';
import { PipelineStatusSelector } from './PipelineStatusSelector';
import { PIPELINE_STATUSES, getPipelineStatusConfig, normalizePipelineStatus } from '../utils/pipelineUtils';

interface QuoteHistoryProps {
  onLoadQuote: (quote: Quotation) => void;
  showroom: ShowroomInfo;
}

export const QuoteHistory: React.FC<QuoteHistoryProps> = ({
  onLoadQuote,
  showroom
}) => {
  const { currentUser, userProfile, loading: authLoading } = useAuth();
  
  // Initialize immediately from cached cloud quotes to prevent any empty-screen flash
  const [quotes, setQuotes] = useState<SavedQuoteSummary[]>(() => {
    const cached = getCachedCloudQuotes();
    if (cached && cached.length > 0) return cached;
    return getSavedQuotes();
  });
  
  const [isLoadingQuotes, setIsLoadingQuotes] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<'active' | 'archived'>('active');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'mine'>('all');
  
  // Modals & Action States
  const [permanentDeleteId, setPermanentDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [actionNotice, setActionNotice] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(null);

  const isAdmin = userProfile?.role === 'admin' || (currentUser?.email?.toLowerCase().trim() === 'kalliesjn007@gmail.com');

  useEffect(() => {
    // If still authenticating, keep cached list and wait
    if (authLoading) return;

    let unsubscribe: (() => void) | undefined;

    if (currentUser) {
      setIsLoadingQuotes(true);
      unsubscribe = subscribeToQuotations((cloudQuotes) => {
        setQuotes(cloudQuotes);
        setIsLoadingQuotes(false);
      });
    } else {
      // Local fallback for offline / unauthenticated state
      const local = getSavedQuotes();
      const cached = getCachedCloudQuotes();
      setQuotes(cached.length > 0 ? cached : local);
      setIsLoadingQuotes(false);
    }

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [currentUser, authLoading]);

  const showTemporaryNotice = (message: string, type: 'success' | 'info' | 'error' = 'success') => {
    setActionNotice({ message, type });
    setTimeout(() => {
      setActionNotice(null);
    }, 3500);
  };

  const refreshLocalState = () => {
    if (!currentUser) {
      setQuotes(getSavedQuotes());
    }
  };

  // Separate Active vs Archived
  const activeQuotes = useMemo(() => quotes.filter(q => !q.archived), [quotes]);
  const archivedQuotes = useMemo(() => quotes.filter(q => q.archived === true), [quotes]);

  // Tab count metrics
  const displayedQuotesPool = activeTab === 'active' ? activeQuotes : archivedQuotes;

  // Pipeline Status Metrics for Active Quotes
  const pipelineMetrics = useMemo(() => {
    const counts: Record<PipelineStatus, { count: number; totalAmount: number }> = {
      'Draft': { count: 0, totalAmount: 0 },
      'Hot Lead': { count: 0, totalAmount: 0 },
      'Warm Lead': { count: 0, totalAmount: 0 },
      'Cold Lead': { count: 0, totalAmount: 0 },
      'Won': { count: 0, totalAmount: 0 },
      'Lost': { count: 0, totalAmount: 0 }
    };

    activeQuotes.forEach(q => {
      const st = normalizePipelineStatus(q.pipelineStatus);
      counts[st].count += 1;
      counts[st].totalAmount += q.totalAmount || 0;
    });

    const totalActiveValuation = activeQuotes.reduce((sum, q) => sum + (q.totalAmount || 0), 0);

    return {
      counts,
      totalActiveValuation,
      totalActiveCount: activeQuotes.length
    };
  }, [activeQuotes]);

  // Filtered List
  const filteredQuotes = useMemo(() => {
    return displayedQuotesPool.filter(q => {
      // 1. Author Filter
      if (filterMode === 'mine' && currentUser) {
        if (q.userId && q.userId !== currentUser.uid && q.userEmail !== currentUser.email) {
          return false;
        }
      }

      // 2. Status Filter
      if (selectedStatusFilter !== 'all') {
        const normalizedStatus = normalizePipelineStatus(q.pipelineStatus);
        if (normalizedStatus.toLowerCase() !== selectedStatusFilter.toLowerCase()) {
          return false;
        }
      }

      // 3. Search Query
      if (!searchTerm.trim()) return true;
      const term = searchTerm.toLowerCase();
      return (
        q.quoteNumber.toLowerCase().includes(term) ||
        q.customerName.toLowerCase().includes(term) ||
        q.customerPhone.toLowerCase().includes(term) ||
        (q.salesExecutive && q.salesExecutive.toLowerCase().includes(term)) ||
        (q.userEmail && q.userEmail.toLowerCase().includes(term)) ||
        (q.pipelineStatus && q.pipelineStatus.toLowerCase().includes(term))
      );
    });
  }, [displayedQuotesPool, filterMode, selectedStatusFilter, searchTerm, currentUser]);

  const handleStatusChange = async (quoteId: string, newStatus: PipelineStatus) => {
    // Optimistically update local UI state immediately
    setQuotes(prev => prev.map(q => q.id === quoteId ? { ...q, pipelineStatus: newStatus, updatedAt: new Date().toISOString() } : q));
    
    try {
      if (currentUser) {
        await updateQuotationPipelineStatusInFirestore(quoteId, newStatus);
      } else {
        updateQuotationPipelineStatusLocal(quoteId, newStatus);
        refreshLocalState();
      }
      showTemporaryNotice(`Status updated to "${newStatus}"`, 'success');
    } catch (err) {
      console.error('Failed to update status', err);
      showTemporaryNotice('Failed to update pipeline stage. Please retry.', 'error');
    }
  };

  const handleArchive = async (quoteId: string, quoteNumber: string) => {
    // Optimistically mark as archived in local state
    setQuotes(prev => prev.map(q => q.id === quoteId ? { ...q, archived: true, status: 'archived', updatedAt: new Date().toISOString() } : q));

    try {
      if (currentUser) {
        await archiveQuotationInFirestore(quoteId, true);
      } else {
        archiveQuotationLocal(quoteId, true);
        refreshLocalState();
      }
      showTemporaryNotice(`Quote #${quoteNumber} archived safely. Browse it under the "Archived" tab.`, 'info');
    } catch (err) {
      console.error('Failed to archive quotation:', err);
      showTemporaryNotice('Failed to archive quote. Please retry.', 'error');
    }
  };

  const handleRestore = async (quoteId: string, quoteNumber: string) => {
    // Optimistically mark as active in local state
    setQuotes(prev => prev.map(q => q.id === quoteId ? { ...q, archived: false, status: 'draft', updatedAt: new Date().toISOString() } : q));

    try {
      if (currentUser) {
        await archiveQuotationInFirestore(quoteId, false);
      } else {
        archiveQuotationLocal(quoteId, false);
        refreshLocalState();
      }
      showTemporaryNotice(`Quote #${quoteNumber} restored to Active Proposals.`, 'success');
    } catch (err) {
      console.error('Failed to restore quotation:', err);
      showTemporaryNotice('Failed to restore quote. Please retry.', 'error');
    }
  };

  const handlePermanentDelete = async (quoteId: string) => {
    if (!isAdmin) {
      showTemporaryNotice('Permanent deletion is restricted to Showroom Administrators.', 'error');
      return;
    }

    setIsDeleting(true);
    try {
      if (currentUser) {
        await deleteQuotationFromFirestore(quoteId);
      }
      deleteQuotation(quoteId);
      setQuotes(prev => prev.filter(q => q.id !== quoteId));
      setPermanentDeleteId(null);
      refreshLocalState();
      showTemporaryNotice('Quotation record permanently deleted.', 'info');
    } catch (err) {
      console.error('Error permanently deleting quote:', err);
      showTemporaryNotice('Failed to permanently delete quote. Please retry.', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleLoad = async (id: string) => {
    if (currentUser) {
      const cloudQuote = await loadQuotationFromFirestore(id);
      if (cloudQuote) {
        onLoadQuote(cloudQuote);
        return;
      }
    }
    const local = loadFullQuotation(id);
    if (local) {
      onLoadQuote(local);
    }
  };

  const handleExportPdf = async (id: string) => {
    let target: Quotation | null = null;
    if (currentUser) {
      target = await loadQuotationFromFirestore(id);
    }
    if (!target) {
      target = loadFullQuotation(id);
    }
    if (target) exportQuotationToPdf(target, showroom);
  };

  const handleExportExcel = async (id: string) => {
    let target: Quotation | null = null;
    if (currentUser) {
      target = await loadQuotationFromFirestore(id);
    }
    if (!target) {
      target = loadFullQuotation(id);
    }
    if (target) exportQuotationToExcel(target, showroom);
  };

  return (
    <div className="bg-white rounded-xl border border-[#E7E5E2] shadow-[0_1px_3px_rgba(0,0,0,0.03)] p-5 sm:p-6 space-y-6">
      
      {/* Action Notification Toast */}
      {actionNotice && (
        <div className={`p-3 rounded-lg border flex items-center justify-between text-xs font-medium animate-in fade-in slide-in-from-top-2 duration-150 ${
          actionNotice.type === 'success' 
            ? 'bg-[#EBF7EE] text-[#1E6B38] border-[#BDE7C7]' 
            : actionNotice.type === 'error'
            ? 'bg-[#FDF0F0] text-[#9B1C1C] border-[#F8B4B4]'
            : 'bg-[#EBF1F7] text-[#1E3A5F] border-[#CBDDF0]'
        }`}>
          <div className="flex items-center space-x-2">
            {actionNotice.type === 'success' ? (
              <CheckCircle className="w-4 h-4 text-[#16A34A] shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-[#1E3A5F] shrink-0" />
            )}
            <span>{actionNotice.message}</span>
          </div>
          <button 
            onClick={() => setActionNotice(null)} 
            className="text-current opacity-70 hover:opacity-100 font-bold px-1"
          >
            ✕
          </button>
        </div>
      )}

      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#E7E5E2]">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-serif font-bold text-[#1C1B1A] flex items-center gap-2">
              <History className="w-4 h-4 text-[#1E3A5F]" />
              <span>Saved Quotations & Pipeline</span>
            </h2>
            {currentUser ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium bg-[#EAF3ED] text-[#2E5E42] border border-[#CBE2D4]">
                <Cloud className="w-3 h-3 text-[#3F7D58]" /> Cloud Sync Active
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium bg-[#FAFAF9] text-[#6B6864] border border-[#E7E5E2]">
                <HardDrive className="w-3 h-3 text-[#9A9792]" /> Local Storage
              </span>
            )}
          </div>
          <p className="text-xs text-[#6B6864] mt-0.5">
            {currentUser 
              ? 'Real-time showroom database with live deal tracking, status progression, and safe archiving.' 
              : 'Local quotations on this device. Sign in to synchronize pipeline with your showroom team.'}
          </p>
        </div>

        {/* View Tabs: Active vs Archived */}
        <div className="flex items-center bg-[#FAFAF9] p-1 rounded-xl border border-[#E7E5E2] self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setActiveTab('active')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'active' 
                ? 'bg-white text-[#1E3A5F] shadow-xs border border-[#E7E5E2]' 
                : 'text-[#6B6864] hover:text-[#1C1B1A]'
            }`}
          >
            <span>Active Proposals</span>
            <span className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full font-bold ${
              activeTab === 'active' ? 'bg-[#EBF1F7] text-[#1E3A5F]' : 'bg-[#E7E5E2] text-[#6B6864]'
            }`}>
              {activeQuotes.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('archived')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'archived' 
                ? 'bg-white text-[#1E3A5F] shadow-xs border border-[#E7E5E2]' 
                : 'text-[#6B6864] hover:text-[#1C1B1A]'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Archived</span>
            <span className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full font-bold ${
              activeTab === 'archived' ? 'bg-[#EBF1F7] text-[#1E3A5F]' : 'bg-[#E7E5E2] text-[#6B6864]'
            }`}>
              {archivedQuotes.length}
            </span>
          </button>
        </div>
      </div>

      {/* Active Pipeline Metrics Summary Bar (Visible on Active tab) */}
      {activeTab === 'active' && (
        <div className="bg-[#FAFAF9] rounded-xl p-4 border border-[#E7E5E2]">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-3 pb-2.5 border-b border-[#E7E5E2]/80">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#1E3A5F]" />
              <span className="text-xs font-serif font-bold text-[#1C1B1A]">Active Pipeline Stage Breakdown</span>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="text-[#6B6864]">Total Active: <strong className="font-mono text-[#1C1B1A]">{pipelineMetrics.totalActiveCount} Quotes</strong></span>
              <span className="text-[#6B6864]">Total Valuation: <strong className="font-mono text-[#1E3A5F]">₹{pipelineMetrics.totalActiveValuation.toLocaleString('en-IN')}</strong></span>
            </div>
          </div>

          {/* Status Breakdown Pills */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {PIPELINE_STATUSES.map((cfg) => {
              const data = pipelineMetrics.counts[cfg.value];
              const isSelected = selectedStatusFilter.toLowerCase() === cfg.value.toLowerCase();
              return (
                <button
                  key={cfg.value}
                  type="button"
                  onClick={() => setSelectedStatusFilter(isSelected ? 'all' : cfg.value)}
                  className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                    isSelected 
                      ? `${cfg.pillBg} ${cfg.pillBorder} ring-2 ring-[#1E3A5F] shadow-xs` 
                      : 'bg-white border-[#E7E5E2] hover:border-[#1E3A5F]/40'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-[#1C1B1A] flex items-center gap-1.5">
                      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dotColor}`}></span>
                      {cfg.label}
                    </span>
                    <span className="text-xs font-mono font-bold text-[#1C1B1A]">
                      {data.count}
                    </span>
                  </div>
                  <p className="text-[10px] font-mono text-[#6B6864] mt-1 font-medium truncate">
                    ₹{data.totalAmount.toLocaleString('en-IN')}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Archived Notice Banner (Visible on Archived tab) */}
      {activeTab === 'archived' && (
        <div className="bg-[#FFFDF5] rounded-xl p-4 border border-[#F2DCB3] flex items-start gap-3">
          <Archive className="w-5 h-5 text-[#8C6225] shrink-0 mt-0.5" />
          <div className="text-xs">
            <h4 className="font-serif font-bold text-[#1C1B1A]">Safely Archived Proposals</h4>
            <p className="text-[#6B6864] mt-0.5 leading-relaxed">
              Archived quotes are safely preserved and removed from the active sales pipeline. You can restore any quote back to active proposals at any time. Permanent deletion from the database is restricted strictly to Showroom Administrators.
            </p>
          </div>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
        
        {/* Left: Status Filter Buttons */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-[#6B6864] flex items-center gap-1 mr-1">
            <SlidersHorizontal className="w-3 h-3 text-[#9A9792]" /> Stage:
          </span>
          
          <button
            type="button"
            onClick={() => setSelectedStatusFilter('all')}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
              selectedStatusFilter === 'all'
                ? 'bg-[#1E3A5F] text-white shadow-xs'
                : 'bg-[#FAFAF9] text-[#6B6864] hover:text-[#1C1B1A] border border-[#E7E5E2]'
            }`}
          >
            All Stages ({displayedQuotesPool.length})
          </button>

          {PIPELINE_STATUSES.map((st) => {
            const isSelected = selectedStatusFilter.toLowerCase() === st.value.toLowerCase();
            const countInPool = displayedQuotesPool.filter(q => normalizePipelineStatus(q.pipelineStatus).toLowerCase() === st.value.toLowerCase()).length;
            return (
              <button
                key={st.value}
                type="button"
                onClick={() => setSelectedStatusFilter(isSelected ? 'all' : st.value)}
                className={`px-2 py-1 rounded-md text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                  isSelected
                    ? `${st.pillBg} ${st.pillText} font-bold border ${st.pillBorder} ring-1 ring-current shadow-xs`
                    : 'bg-[#FAFAF9] text-[#6B6864] hover:text-[#1C1B1A] border border-[#E7E5E2]'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${st.dotColor}`}></span>
                <span>{st.label}</span>
                <span className="text-[10px] font-mono opacity-80">({countInPool})</span>
              </button>
            );
          })}
        </div>

        {/* Right: Team vs Mine & Search Query */}
        <div className="flex flex-col sm:flex-row items-center gap-2 w-full lg:w-auto">
          {currentUser && (
            <div className="flex items-center bg-[#FAFAF9] p-0.5 rounded-lg border border-[#E7E5E2] w-full sm:w-auto justify-center shrink-0">
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all cursor-pointer ${
                  filterMode === 'all' ? 'bg-white text-[#1E3A5F] shadow-xs font-semibold' : 'text-[#6B6864] hover:text-[#1C1B1A]'
                }`}
              >
                All Team
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('mine')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all cursor-pointer ${
                  filterMode === 'mine' ? 'bg-white text-[#1E3A5F] shadow-xs font-semibold' : 'text-[#6B6864] hover:text-[#1C1B1A]'
                }`}
              >
                My Quotes
              </button>
            </div>
          )}

          <div className="relative w-full sm:w-60">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#9A9792]" />
            <input
              type="text"
              placeholder="Search Client, Quote #, Phone..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-8.5 pr-3 py-1.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-medium text-[#1C1B1A] placeholder-[#9A9792] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
            />
          </div>
        </div>
      </div>

      {/* Quotes Cards Grid */}
      {(authLoading || isLoadingQuotes) && quotes.length === 0 ? (
        <div className="py-16 text-center space-y-3">
          <div className="inline-block w-6 h-6 border-2 border-[#1E3A5F] border-t-transparent rounded-full animate-spin"></div>
          <p className="text-xs font-mono text-[#6B6864]">Synchronizing team quotations from cloud database...</p>
        </div>
      ) : filteredQuotes.length === 0 ? (
        <div className="text-center py-16 bg-[#FAFAF9] rounded-xl border border-dashed border-[#E7E5E2]">
          <FileText className="w-8 h-8 text-[#9A9792] mx-auto mb-2 opacity-50" />
          <p className="text-sm font-serif font-bold text-[#1C1B1A]">
            {searchTerm 
              ? `No quotations match "${searchTerm}"` 
              : selectedStatusFilter !== 'all'
              ? `No quotes found under stage "${selectedStatusFilter}"`
              : activeTab === 'archived'
              ? 'No Archived Quotations'
              : 'No Active Quotations Found'}
          </p>
          <p className="text-xs text-[#6B6864] mt-1 max-w-md mx-auto">
            {searchTerm || selectedStatusFilter !== 'all' 
              ? 'Try resetting the search query or stage filters.' 
              : activeTab === 'archived'
              ? 'When quotes are archived from the active workbench, they will appear here safely.'
              : 'Build a quote in the Quote Builder tab and click "Save Quote" to keep records in the cloud database.'}
          </p>
          {(searchTerm || selectedStatusFilter !== 'all') && (
            <button
              onClick={() => {
                setSearchTerm('');
                setSelectedStatusFilter('all');
              }}
              className="mt-3 px-3 py-1.5 bg-white border border-[#E7E5E2] text-xs font-semibold text-[#1E3A5F] rounded-lg shadow-xs hover:bg-[#FAFAF9] cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredQuotes.map((q) => {
            const dateFormatted = new Date(q.createdAt).toLocaleDateString('en-IN', {
              day: '2-digit', month: 'short', year: 'numeric'
            });

            return (
              <div 
                key={q.id}
                className={`bg-white border rounded-xl p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between ${
                  q.archived 
                    ? 'border-[#E7E5E2] bg-[#FAFAF9]/60' 
                    : 'border-[#E7E5E2] hover:border-[#1E3A5F]'
                }`}
              >
                <div>
                  
                  {/* Top Bar: Quote #, Version, and Pipeline Stage Selector */}
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-bold bg-[#EBF1F7] text-[#1E3A5F] px-2 py-0.5 rounded">
                        #{q.quoteNumber}
                      </span>
                      <span className="bg-[#FDF6E9] text-[#8C6225] font-mono font-bold text-[10px] px-1.5 py-0.5 rounded border border-[#F2DCB3]">
                        v{q.version}
                      </span>
                      {(q.totalVersions > 1 || q.version > 1) && (
                        <span className="bg-[#FAFAF9] text-[#6B6864] font-mono text-[10px] px-1.5 py-0.5 rounded border border-[#E7E5E2]">
                          {q.totalVersions || q.version} revs
                        </span>
                      )}
                    </div>

                    {/* Inline Pipeline Status Selector Dropdown */}
                    <PipelineStatusSelector 
                      status={q.pipelineStatus} 
                      onChange={(newSt) => handleStatusChange(q.id, newSt)}
                      size="sm"
                    />
                  </div>

                  {/* Customer Information */}
                  <h3 className="font-serif font-bold text-[#1C1B1A] text-base flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-[#1E3A5F] shrink-0" />
                    <span className="truncate">{q.customerName || 'Valued Client'}</span>
                  </h3>

                  <div className="space-y-0.5 mt-1.5 text-xs text-[#6B6864]">
                    {q.customerPhone && (
                      <p className="flex items-center gap-1 font-mono">
                        <Phone className="w-3 h-3 text-[#9A9792] shrink-0" /> {q.customerPhone}
                      </p>
                    )}
                    <p className="flex items-center gap-1 text-[11px] text-[#6B6864]">
                      <User className="w-3 h-3 text-[#9A9792] shrink-0" /> By <span className="font-medium text-[#1C1B1A]">{q.salesExecutive || q.userEmail || 'Team Member'}</span>
                    </p>
                    <p className="flex items-center gap-1 text-[10px] text-[#9A9792] font-mono">
                      <Calendar className="w-3 h-3 text-[#9A9792] shrink-0" /> {dateFormatted}
                    </p>
                  </div>

                  {/* Financial & Items Summary */}
                  <div className="mt-4 pt-3 border-t border-[#E7E5E2] grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-[#6B6864] block text-[10px] uppercase font-semibold">Total Items</span>
                      <strong className="text-[#1C1B1A] font-mono">{q.itemCount} Units</strong>
                    </div>
                    <div className="text-right">
                      <span className="text-[#6B6864] block text-[10px] uppercase font-semibold">Net Quote</span>
                      <strong className="text-[#1E3A5F] text-sm font-mono font-bold">₹{q.totalAmount.toLocaleString('en-IN')}</strong>
                    </div>
                  </div>
                </div>

                {/* Actions Footer */}
                <div className="mt-5 pt-3 border-t border-[#E7E5E2] flex items-center justify-between gap-2">
                  
                  {/* Left: Load Quote */}
                  <button
                    type="button"
                    onClick={() => handleLoad(q.id)}
                    className="bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-semibold px-3 py-1.5 rounded-lg text-xs flex items-center space-x-1 shadow-xs transition-all cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Load</span>
                  </button>

                  {/* Right: Export and Archive/Restore Actions */}
                  <div className="flex items-center space-x-1">
                    <button
                      type="button"
                      onClick={() => handleExportPdf(q.id)}
                      className="p-1.5 text-[#6B6864] hover:text-[#1E3A5F] hover:bg-[#FAFAF9] rounded-lg transition-colors cursor-pointer"
                      title="Download PDF proposal"
                    >
                      <Download className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleExportExcel(q.id)}
                      className="p-1.5 text-[#6B6864] hover:text-[#2E5E42] hover:bg-[#FAFAF9] rounded-lg transition-colors cursor-pointer"
                      title="Download Excel sheet (.xlsx)"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                    </button>

                    {/* Archive or Restore Button */}
                    {!q.archived ? (
                      <button
                        type="button"
                        onClick={() => handleArchive(q.id, q.quoteNumber)}
                        className="p-1.5 text-[#6B6864] hover:text-[#8C6225] hover:bg-[#FDF6E9] rounded-lg transition-colors cursor-pointer"
                        title="Archive quote (Safely removes from active list)"
                      >
                        <Archive className="w-4 h-4" />
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleRestore(q.id, q.quoteNumber)}
                          className="px-2 py-1 bg-[#EBF1F7] hover:bg-[#D5E4F3] text-[#1E3A5F] font-semibold text-xs rounded-md transition-colors flex items-center gap-1 cursor-pointer"
                          title="Restore to Active Proposals"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Restore</span>
                        </button>

                        {/* Admin-Only Permanent Delete */}
                        <button
                          type="button"
                          disabled={!isAdmin}
                          onClick={() => setPermanentDeleteId(q.id)}
                          className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                            isAdmin 
                              ? 'text-[#9A9792] hover:text-[#A8443A] hover:bg-[#FDF3F2]' 
                              : 'text-[#DCDAD5] cursor-not-allowed opacity-50'
                          }`}
                          title={isAdmin ? "Permanently delete quotation record (Admin only)" : "Permanent deletion restricted to Showroom Admins"}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

              </div>
            );
          })}
        </div>
      )}

      {/* Admin Permanent Delete Confirmation Modal */}
      {permanentDeleteId && (
        <div className="fixed inset-0 z-50 bg-[#1C1B1A]/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-sm w-full p-5 space-y-4 border border-[#E7E5E2]">
            <div className="flex items-center space-x-3 text-[#A8443A]">
              <div className="w-9 h-9 rounded-lg bg-[#FDF3F2] flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5 text-[#A8443A]" />
              </div>
              <div>
                <h3 className="font-serif font-bold text-sm text-[#1C1B1A]">Permanent Deletion</h3>
                <span className="text-[10px] font-mono text-[#8C6225] font-semibold uppercase">Administrator Action</span>
              </div>
            </div>
            <p className="text-xs text-[#6B6864] leading-relaxed">
              Are you sure you want to <strong>permanently delete</strong> this quotation? This action is irreversible and will remove all snapshot revisions from {currentUser ? 'the Cloud Firestore database' : 'local history'}.
            </p>
            <div className="flex items-center justify-end space-x-2 pt-2">
              <button
                type="button"
                onClick={() => setPermanentDeleteId(null)}
                disabled={isDeleting}
                className="px-3 py-1.5 bg-[#FAFAF9] hover:bg-[#F0EFEA] text-[#1C1B1A] font-medium rounded-lg text-xs border border-[#E7E5E2] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handlePermanentDelete(permanentDeleteId)}
                disabled={isDeleting}
                className="px-3 py-1.5 bg-[#A8443A] hover:bg-[#8F3A31] disabled:opacity-50 text-white font-medium rounded-lg text-xs shadow-xs cursor-pointer flex items-center gap-1.5"
              >
                {isDeleting ? (
                  <>
                    <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Permanently</span>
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
