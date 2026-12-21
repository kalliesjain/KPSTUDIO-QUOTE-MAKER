import React, { useState, useEffect, useMemo } from 'react';
import { 
  FilePlus, 
  History, 
  Edit3, 
  Search, 
  Building2, 
  ArrowRight, 
  Clock, 
  ChevronRight,
  TrendingUp,
  Archive,
  BellRing,
  MessageSquarePlus,
  Phone,
  RefreshCw,
  MessageCircle,
  Layers
} from 'lucide-react';

import { SavedQuoteSummary, ShowroomInfo, PipelineStatus, FollowUpChannel, FollowUpEntry } from '../types';
import {
  getSavedQuotes,
  updateQuotationPipelineStatus as updateQuotationPipelineStatusLocal,
  archiveQuotation as archiveQuotationLocal,
  addFollowUpToQuotationLocal
} from '../services/storage';
import {
  subscribeToQuotations,
  updateQuotationPipelineStatusInFirestore,
  archiveQuotationInFirestore,
  addFollowUpToQuotationInFirestore,
  getCachedCloudQuotes,
  syncProductsDeltaFromFirestore
} from '../services/firestoreService';
import {
  getAllGroheProducts,
  subscribeToProductsUpdate,
  subscribeToCatalogSyncState,
  setCatalogSyncState,
  setFirestoreProductsCache,
  CatalogSyncState
} from '../services/productStorage';
import { useAuth } from '../context/AuthContext';
import { PipelineStatusSelector } from './PipelineStatusSelector';
import { PIPELINE_STATUSES, normalizePipelineStatus } from '../utils/pipelineUtils';
import { getFollowUpDueInfo, createFollowUpEntry } from '../utils/followUpUtils';
import { FollowUpModal } from './FollowUpModal';
import { getCachedTileProducts, subscribeToTileProducts } from '../services/tileProductsService';

interface WelcomePageProps {
  showroom: ShowroomInfo;
  onCreateNewQuote: () => void;
  onCreateNewTilesQuote?: () => void;
  onViewHistory: () => void;
  onEditQuote: (quoteId: string) => void;
  onOpenCatalog: () => void;
  onOpenSettings: () => void;
}

export const WelcomePage: React.FC<WelcomePageProps> = ({
  showroom,
  onCreateNewQuote,
  onCreateNewTilesQuote,
  onViewHistory,
  onEditQuote,
  onOpenCatalog,
  onOpenSettings
}) => {
  const { currentUser, userProfile } = useAuth();
  const [selectedQuoteIdToEdit, setSelectedQuoteIdToEdit] = useState<string>('');
  const [savedQuotes, setSavedQuotes] = useState<SavedQuoteSummary[]>(() =>
    currentUser ? getCachedCloudQuotes() : getSavedQuotes()
  );
  const [isLoadingQuotes, setIsLoadingQuotes] = useState<boolean>(
    () => !!currentUser && getCachedCloudQuotes().length === 0
  );
  const [allProducts, setAllProducts] = useState(getAllGroheProducts);
  const [catalogSyncState, setLocalCatalogSyncState] = useState<CatalogSyncState>('idle');
  const [followUpQuoteId, setFollowUpQuoteId] = useState<string | null>(null);

  // Subscribe to real-time catalog & sync state changes
  useEffect(() => {
    const unsub = subscribeToProductsUpdate((updated) => {
      setAllProducts(updated);
    });
    const unsubSync = subscribeToCatalogSyncState((state) => {
      setLocalCatalogSyncState(state);
    });
    return () => {
      unsub();
      unsubSync();
    };
  }, []);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    if (currentUser) {
      if (getCachedCloudQuotes().length === 0) {
        setIsLoadingQuotes(true);
      }
      unsubscribe = subscribeToQuotations((cloudQuotes) => {
        setSavedQuotes(cloudQuotes);
        setIsLoadingQuotes(false);
      });
    } else {
      setSavedQuotes(getSavedQuotes());
      setIsLoadingQuotes(false);
    }

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [currentUser]);

  const [tileCount, setTileCount] = useState<number>(() => getCachedTileProducts().length);
  useEffect(() => {
    const unsub = subscribeToTileProducts((list) => setTileCount(list.length));
    return unsub;
  }, []);

  const totalCatalogSkus = allProducts.length + tileCount;

  const handleRetryCatalogSync = async () => {
    setCatalogSyncState('syncing');
    try {
      const res = await syncProductsDeltaFromFirestore((cloudProducts) => {
        setFirestoreProductsCache(cloudProducts);
        if (cloudProducts.length > 0) setCatalogSyncState('ready');
      }, true);
      setCatalogSyncState(res.mode === 'quota' ? 'quota_exceeded' : 'ready');
    } catch {
      setCatalogSyncState('error');
    }
  };

  // Separate active proposals vs archived
  const activeQuotes = useMemo(() => savedQuotes.filter(q => !q.archived), [savedQuotes]);

  // Statistics
  const totalQuoteCount = activeQuotes.length;
  const totalValueSum = activeQuotes.reduce((sum, q) => sum + (q.totalAmount || 0), 0);
  const recentQuotes = activeQuotes.slice(0, 6);

  // Pipeline Status Breakdown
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

    return counts;
  }, [activeQuotes]);

  const dueFollowUps = useMemo(() => {
    return activeQuotes
      .map(q => ({
        quote: q,
        due: getFollowUpDueInfo(q.nextFollowUpDate, q.pipelineStatus, q.archived)
      }))
      .filter(item => item.due.state === 'overdue' || item.due.state === 'today')
      .sort((a, b) => a.due.daysDiff - b.due.daysDiff);
  }, [activeQuotes]);

  const handleSaveHomeFollowUp = async (
    quoteId: string,
    payload: {
      channel: FollowUpChannel;
      note: string;
      nextFollowUpDate: string;
      newStage?: PipelineStatus;
    }
  ) => {
    const loggedBy =
      userProfile?.displayName?.trim() ||
      currentUser?.displayName?.trim() ||
      currentUser?.email?.split('@')[0] ||
      'Team Member';

    const entry = createFollowUpEntry(payload, {
      displayName: loggedBy,
      email: currentUser?.email || '',
      uid: currentUser?.uid
    });

    setSavedQuotes(prev =>
      prev.map(q => {
        if (q.id !== quoteId) return q;
        return {
          ...q,
          followUps: [entry, ...(q.followUps || [])],
          nextFollowUpDate: payload.nextFollowUpDate,
          lastFollowUpAt: entry.createdAt,
          lastFollowUpNote: entry.note,
          lastFollowUpBy: entry.loggedBy,
          ...(payload.newStage ? { pipelineStatus: payload.newStage } : {}),
          updatedAt: new Date().toISOString()
        };
      })
    );

    if (currentUser) {
      await addFollowUpToQuotationInFirestore(quoteId, entry, payload.newStage);
    } else {
      addFollowUpToQuotationLocal(quoteId, entry, payload.newStage);
    }
  };

  const handleStatusChange = async (quoteId: string, newStatus: PipelineStatus) => {
    setSavedQuotes(prev => prev.map(q => q.id === quoteId ? { ...q, pipelineStatus: newStatus, updatedAt: new Date().toISOString() } : q));
    if (currentUser) {
      await updateQuotationPipelineStatusInFirestore(quoteId, newStatus);
    } else {
      updateQuotationPipelineStatusLocal(quoteId, newStatus);
    }
  };

  const handleQuickArchive = async (quoteId: string) => {
    setSavedQuotes(prev => prev.map(q => q.id === quoteId ? { ...q, archived: true, status: 'archived', updatedAt: new Date().toISOString() } : q));
    if (currentUser) {
      await archiveQuotationInFirestore(quoteId, true);
    } else {
      archiveQuotationLocal(quoteId, true);
    }
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedQuoteIdToEdit) {
      onEditQuote(selectedQuoteIdToEdit);
    }
  };

  return (
    <>
    <div className="space-y-6 pb-10">
      
      {/* Compact Action-First Hero Banner */}
      <div className="relative overflow-hidden bg-white text-[#1C1B1A] rounded-2xl p-6 sm:p-8 border border-[#E7E5E2] shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="max-w-2xl">
            <div className="inline-flex items-center space-x-2 bg-[#FAFAF9] border border-[#E7E5E2] px-3 py-1 rounded-full mb-3">
              <span className="w-2 h-2 rounded-full bg-[#3F7D58]"></span>
              <span className="text-[11px] font-semibold text-[#6B6864] tracking-wide uppercase">
                {showroom.name} • Bathware, Tiles &amp; Kitchen Studio
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[#1C1B1A] leading-tight font-serif">
              Welcome to {showroom.name}
            </h1>

            <p className="mt-2 text-xs sm:text-sm text-[#6B6864] leading-relaxed">
              {showroom.tagline}. Create Bathware, Tiles &amp; Carysil quotations, manage client revisions, and track showroom follow-ups in one place.
            </p>
          </div>

          {/* Primary Instant Actions */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onCreateNewQuote}
              className="flex-1 sm:flex-none bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-semibold px-4 py-2.5 rounded-xl text-xs sm:text-sm flex items-center justify-center gap-2 shadow-xs transition-all cursor-pointer"
            >
              <FilePlus className="w-4 h-4" />
              <span>+ Bathware Quote</span>
            </button>
            {onCreateNewTilesQuote && (
              <button
                type="button"
                onClick={onCreateNewTilesQuote}
                className="flex-1 sm:flex-none bg-[#2E5E42] hover:bg-[#244B34] text-white font-semibold px-4 py-2.5 rounded-xl text-xs sm:text-sm flex items-center justify-center gap-2 shadow-xs transition-all cursor-pointer"
              >
                <Layers className="w-4 h-4" />
                <span>+ Tiles Quote</span>
              </button>
            )}
          </div>
        </div>

        {/* 4-Card KPI Strip */}
        <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-3 pt-5 border-t border-[#E7E5E2]">
          <div
            onClick={onViewHistory}
            className="bg-[#FAFAF9] hover:bg-[#F4F3EE] p-3.5 rounded-xl border border-[#E7E5E2] cursor-pointer transition-all"
          >
            <p className="text-[11px] text-[#6B6864] font-medium uppercase tracking-wider">Active Proposals</p>
            <p className="text-xl sm:text-2xl font-bold font-mono text-[#1C1B1A] mt-1">
              {isLoadingQuotes && savedQuotes.length === 0 ? (
                <span className="text-xs font-medium text-[#6B6864]">Syncing...</span>
              ) : (
                <>
                  {totalQuoteCount} <span className="text-xs font-normal text-[#6B6864]">Quotes</span>
                </>
              )}
            </p>
          </div>

          <div
            onClick={onViewHistory}
            className="bg-[#FAFAF9] hover:bg-[#F4F3EE] p-3.5 rounded-xl border border-[#E7E5E2] cursor-pointer transition-all"
          >
            <p className="text-[11px] text-[#6B6864] font-medium uppercase tracking-wider">Active Pipeline</p>
            <p className="text-xl sm:text-2xl font-bold font-mono text-[#1E3A5F] mt-1 truncate">
              {isLoadingQuotes && savedQuotes.length === 0 ? (
                <span className="text-xs font-medium text-[#6B6864]">Syncing...</span>
              ) : (
                <>₹{totalValueSum.toLocaleString('en-IN')}</>
              )}
            </p>
          </div>

          <div
            onClick={onOpenCatalog}
            className="bg-[#FAFAF9] hover:bg-[#F4F3EE] p-3.5 rounded-xl border border-[#E7E5E2] cursor-pointer transition-all group"
            title="Click to view and manage product catalogs"
          >
            <div className="flex items-center justify-between">
              <p className="text-[11px] text-[#6B6864] font-medium uppercase tracking-wider">Catalog SKUs</p>
              <ChevronRight className="w-3.5 h-3.5 text-[#9A9792] group-hover:text-[#1E3A5F] transition-colors" />
            </div>
            <p className="text-xl sm:text-2xl font-bold font-mono text-[#1E3A5F] mt-1">
              {totalCatalogSkus > 0 ? (
                <>
                  {totalCatalogSkus.toLocaleString('en-IN')}+ <span className="text-xs font-normal text-[#6B6864]">SKUs</span>
                </>
              ) : catalogSyncState === 'syncing' || (currentUser && catalogSyncState === 'idle') ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E3A5F]">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Syncing...</span>
                </span>
              ) : catalogSyncState === 'quota_exceeded' ? (
                <span className="text-xs font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md border border-amber-200">
                  Quota Paused
                </span>
              ) : (
                <span className="text-xs font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md border border-amber-200">
                  Import Catalog
                </span>
              )}
            </p>
          </div>

          <div
            onClick={onViewHistory}
            className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
              dueFollowUps.length > 0
                ? 'bg-[#FFFDF5] border-[#FCD34D] hover:bg-[#FEF3C7]/40'
                : 'bg-[#FAFAF9] border-[#E7E5E2] hover:bg-[#F4F3EE]'
            }`}
          >
            <p className="text-[11px] text-[#6B6864] font-medium uppercase tracking-wider">Follow-Ups Due</p>
            <p className={`text-xl sm:text-2xl font-bold font-mono mt-1 ${dueFollowUps.length > 0 ? 'text-[#92400E]' : 'text-[#2E5E42]'}`}>
              {dueFollowUps.length}{' '}
              <span className="text-xs font-normal text-[#6B6864]">
                {dueFollowUps.length === 1 ? 'Call Due' : 'Calls Due'}
              </span>
            </p>
          </div>
        </div>

        {/* Quick Notice when Catalog has 0 items after sync completes */}
        {allProducts.length === 0 && catalogSyncState === 'quota_exceeded' && (
          <div className="mt-4 p-3.5 bg-amber-50/80 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center space-x-2.5">
              <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
              <p className="text-amber-900 leading-relaxed">
                <strong>Cloud Catalog Sync Paused:</strong> Cloud database connection is temporarily busy. Your catalog is safe in Cloud DB—click Retry Sync to refresh.
              </p>
            </div>
            <button
              type="button"
              onClick={handleRetryCatalogSync}
              className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-xs shrink-0 cursor-pointer shadow-2xs transition-colors self-start sm:self-auto flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Sync</span>
            </button>
          </div>
        )}

        {allProducts.length === 0 && catalogSyncState !== 'syncing' && catalogSyncState !== 'quota_exceeded' && !(currentUser && catalogSyncState === 'idle') && (
          <div className="mt-4 p-3.5 bg-amber-50/80 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center space-x-2.5">
              <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
              <p className="text-amber-900 leading-relaxed">
                <strong>Product Catalog is empty:</strong> Import your GROHE, LIXIL, Astral, or Tiles price list spreadsheet (.xlsx or .csv) to enable instant SKU lookups.
              </p>
            </div>
            <button
              onClick={onOpenCatalog}
              className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-xs shrink-0 cursor-pointer shadow-2xs transition-colors self-start sm:self-auto"
            >
              Import Excel / CSV
            </button>
          </div>
        )}
      </div>

      {/* Today's & Overdue Follow-Ups Panel */}
      {dueFollowUps.length > 0 && (
        <div className="bg-white rounded-2xl border border-[#FCD34D] shadow-[0_1px_3px_rgba(0,0,0,0.03)] p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3 pb-2.5 border-b border-[#E7E5E2]">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#FEF3C7] text-[#92400E] flex items-center justify-center">
                <BellRing className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-serif font-bold text-[#1C1B1A]">
                  Follow-Ups Due Today &amp; Overdue ({dueFollowUps.length})
                </h3>
                <p className="text-[11px] text-[#6B6864]">
                  Quick action list for scheduled customer calls &amp; showroom visits
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onViewHistory}
              className="text-xs font-semibold text-[#1E3A5F] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>Open Follow-Up Queue</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {dueFollowUps.slice(0, 6).map(({ quote: q, due }) => (
              <div
                key={q.id}
                className="p-3.5 rounded-xl bg-[#FAFAF9] border border-[#E7E5E2] flex flex-col justify-between gap-2.5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-[#1E3A5F]">
                      #{q.quoteNumber} (v{q.version})
                    </span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${due.badgeClass}`}>
                      {due.label}
                    </span>
                  </div>
                  <p className="font-serif font-bold text-sm text-[#1C1B1A] mt-1 truncate">
                    {q.customerName}
                  </p>
                  {q.customerPhone && q.customerPhone !== '-' && (() => {
                    const digits = q.customerPhone.replace(/\D/g, '');
                    const waDigits = digits.length === 10 ? `91${digits}` : digits;
                    return (
                      <div className="text-[11px] font-mono text-[#6B6864] flex items-center gap-2 mt-0.5">
                        <a
                          href={waDigits ? `tel:+${waDigits}` : undefined}
                          className="inline-flex items-center gap-1 hover:text-[#1E3A5F]"
                          title="Call client"
                        >
                          <Phone className="w-3 h-3" /> {q.customerPhone}
                        </a>
                        {waDigits.length >= 7 && (
                          <a
                            href={`https://wa.me/${waDigits}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#2E5E42] hover:text-[#1E462F] inline-flex items-center"
                            title="WhatsApp client"
                          >
                            <MessageCircle className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    );
                  })()}
                  {q.lastFollowUpNote && (
                    <p className="text-[11px] text-[#6B6864] mt-1.5 line-clamp-2">
                      {q.lastFollowUpNote}
                    </p>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E7E5E2]">
                  <span className="font-mono font-bold text-xs text-[#1E3A5F]">
                    ₹{q.totalAmount.toLocaleString('en-IN')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setFollowUpQuoteId(q.id)}
                      className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-[#FEF3C7] hover:bg-[#FDE68A] text-[#92400E] border border-[#FCD34D] flex items-center gap-1 cursor-pointer"
                    >
                      <MessageSquarePlus className="w-3 h-3" />
                      <span>Log</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditQuote(q.id)}
                      className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-white hover:bg-[#F0EFEA] text-[#1C1B1A] border border-[#E7E5E2] cursor-pointer"
                    >
                      Open
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Showroom Pipeline Breakdown Panel */}
      <div className="bg-white rounded-2xl border border-[#E7E5E2] shadow-[0_1px_3px_rgba(0,0,0,0.03)] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 pb-3 border-b border-[#E7E5E2]">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-[#1E3A5F]" />
            <div>
              <h3 className="text-base font-serif font-bold text-[#1C1B1A]">Deal Pipeline Summary</h3>
              <p className="text-xs text-[#6B6864]">Live tracking of showroom sales conversations by stage</p>
            </div>
          </div>
          <button
            onClick={onViewHistory}
            className="text-xs font-semibold text-[#1E3A5F] hover:underline flex items-center gap-1 self-start sm:self-auto cursor-pointer"
          >
            <span>Open Full Pipeline</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {PIPELINE_STATUSES.map((cfg) => {
            const data = pipelineMetrics[cfg.value];
            return (
              <div
                key={cfg.value}
                onClick={onViewHistory}
                className={`p-3 rounded-xl border text-left transition-all hover:shadow-xs cursor-pointer ${cfg.pillBg} ${cfg.pillBorder}`}
              >
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-bold ${cfg.pillText} flex items-center gap-1.5`}>
                    <span className={`w-2 h-2 rounded-full ${cfg.dotColor}`}></span>
                    {cfg.label}
                  </span>
                  <span className="text-sm font-mono font-bold text-[#1C1B1A]">
                    {data.count}
                  </span>
                </div>
                <p className="text-[11px] font-mono text-[#6B6864] mt-1.5 font-medium truncate">
                  ₹{data.totalAmount.toLocaleString('en-IN')}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Core Actions Grid */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-serif font-bold text-[#1C1B1A]">Showroom Management</h2>
          <span className="text-xs text-[#6B6864]">Select an action to proceed</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          
          {/* Card 1: Create New Quote (Bathware & Tiles) */}
          <div className="bg-white p-5 rounded-xl border border-[#E7E5E2] hover:border-[#1E3A5F] shadow-xs transition-all flex flex-col justify-between">
            <div>
              <div className="w-10 h-10 rounded-lg bg-[#EBF1F7] text-[#1E3A5F] flex items-center justify-center mb-4">
                <FilePlus className="w-5 h-5" />
              </div>
              <h3 className="font-serif font-bold text-base text-[#1C1B1A]">
                Create Quotation
              </h3>
              <p className="text-xs text-[#6B6864] mt-1 leading-relaxed">
                Start a Bathware quote (GROHE / Astral) or a separate Tiles Selection Sheet (Sq.Ft / Box).
              </p>
            </div>
            <div className="mt-4 pt-3 border-t border-[#E7E5E2] flex flex-wrap items-center gap-2 text-xs font-semibold">
              <button
                type="button"
                onClick={onCreateNewQuote}
                className="flex-1 bg-[#1E3A5F] hover:bg-[#162D4A] text-white px-2.5 py-1.5 rounded-lg cursor-pointer text-center"
              >
                Bathware
              </button>
              {onCreateNewTilesQuote && (
                <button
                  type="button"
                  onClick={onCreateNewTilesQuote}
                  className="flex-1 bg-[#2E5E42] hover:bg-[#244B34] text-white px-2.5 py-1.5 rounded-lg cursor-pointer text-center"
                >
                  Tiles Sheet
                </button>
              )}
            </div>
          </div>

          {/* Card 2: View Quotation History */}
          <div 
            onClick={onViewHistory}
            className="group bg-white p-5 rounded-xl border border-[#E7E5E2] hover:border-[#1E3A5F] shadow-xs hover:shadow-md transition-all cursor-pointer flex flex-col justify-between"
          >
            <div>
              <div className="w-10 h-10 rounded-lg bg-[#FDF6E9] text-[#8C6225] flex items-center justify-center mb-4 group-hover:scale-105 transition-transform">
                <History className="w-5 h-5" />
              </div>
              <h3 className="font-serif font-bold text-base text-[#1C1B1A] group-hover:text-[#1E3A5F] transition-colors">
                Saved Quotations
              </h3>
              <p className="text-xs text-[#6B6864] mt-1 leading-relaxed">
                Browse client quotations, track pipeline stages, download PDFs, and manage revision history.
              </p>
            </div>
            <div className="mt-4 pt-3 border-t border-[#E7E5E2] flex items-center text-xs font-semibold text-[#1E3A5F]">
              <span>View History ({totalQuoteCount})</span>
              <ArrowRight className="w-3.5 h-3.5 ml-1 group-hover:translate-x-1 transition-transform" />
            </div>
          </div>

          {/* Card 3: Product Catalog */}
          <div 
            onClick={onOpenCatalog}
            className="group bg-white p-5 rounded-xl border border-[#E7E5E2] hover:border-[#1E3A5F] shadow-xs hover:shadow-md transition-all cursor-pointer flex flex-col justify-between"
          >
            <div>
              <div className="w-10 h-10 rounded-lg bg-[#EAF3ED] text-[#2E5E42] flex items-center justify-center mb-4 group-hover:scale-105 transition-transform">
                <Search className="w-5 h-5" />
              </div>
              <h3 className="font-serif font-bold text-base text-[#1C1B1A] group-hover:text-[#1E3A5F] transition-colors">
                Showroom Catalog
              </h3>
              <p className="text-xs text-[#6B6864] mt-1 leading-relaxed">
                Browse {totalCatalogSkus.toLocaleString('en-IN')}+ Bathware, Tiles &amp; Carysil SKUs, check prices, and upload swatch photos.
              </p>
            </div>
            <div className="mt-4 pt-3 border-t border-[#E7E5E2] flex items-center text-xs font-semibold text-[#1E3A5F]">
              <span>Search Catalog</span>
              <ArrowRight className="w-3.5 h-3.5 ml-1 group-hover:translate-x-1 transition-transform" />
            </div>
          </div>

          {/* Card 4: Showroom Profile */}
          <div 
            onClick={onOpenSettings}
            className="group bg-white p-5 rounded-xl border border-[#E7E5E2] hover:border-[#1E3A5F] shadow-xs hover:shadow-md transition-all cursor-pointer flex flex-col justify-between"
          >
            <div>
              <div className="w-10 h-10 rounded-lg bg-[#FAFAF9] text-[#6B6864] border border-[#E7E5E2] flex items-center justify-center mb-4 group-hover:scale-105 transition-transform">
                <Building2 className="w-5 h-5" />
              </div>
              <h3 className="font-serif font-bold text-base text-[#1C1B1A] group-hover:text-[#1E3A5F] transition-colors">
                Showroom Profile
              </h3>
              <p className="text-xs text-[#6B6864] mt-1 leading-relaxed">
                Configure GSTIN, bank details, terms of sale, and team authorization access.
              </p>
            </div>
            <div className="mt-4 pt-3 border-t border-[#E7E5E2] flex items-center text-xs font-semibold text-[#1E3A5F]">
              <span>Manage Settings</span>
              <ArrowRight className="w-3.5 h-3.5 ml-1 group-hover:translate-x-1 transition-transform" />
            </div>
          </div>

        </div>
      </div>

      {/* Quick Edit Existing Quote Dropdown Section */}
      {activeQuotes.length > 0 && (
        <div className="bg-[#FAFAF9] rounded-xl border border-[#E7E5E2] p-5">
          <form onSubmit={handleEditSubmit} className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center space-x-3">
              <div className="w-8 h-8 rounded-lg bg-white border border-[#E7E5E2] text-[#1E3A5F] flex items-center justify-center shrink-0">
                <Edit3 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-serif font-bold text-[#1C1B1A]">Revise Existing Proposal</h3>
                <p className="text-[11px] text-[#6B6864]">Select a quote to create a new revision snapshot</p>
              </div>
            </div>

            <div className="flex items-center space-x-2 w-full sm:w-auto">
              <select
                value={selectedQuoteIdToEdit}
                onChange={(e) => setSelectedQuoteIdToEdit(e.target.value)}
                className="bg-white border border-[#E7E5E2] rounded-lg px-3 py-1.5 text-xs text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] w-full sm:w-72"
              >
                <option value="">-- Choose a quotation to edit --</option>
                {activeQuotes.map((q) => (
                  <option key={q.id} value={q.id}>
                    #{q.quoteNumber} (v{q.version}) - {q.customerName || 'Unnamed'} ({q.pipelineStatus || 'Draft'})
                  </option>
                ))}
              </select>

              <button
                type="submit"
                disabled={!selectedQuoteIdToEdit}
                className="bg-[#1E3A5F] hover:bg-[#162D4A] disabled:opacity-40 text-white font-semibold px-4 py-1.5 rounded-lg text-xs transition-colors shrink-0 cursor-pointer shadow-xs"
              >
                Open & Revise
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Recent Quotations Quick Dashboard Section */}
      <div className="bg-white rounded-xl border border-[#E7E5E2] shadow-[0_1px_3px_rgba(0,0,0,0.03)] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 pb-4 border-b border-[#E7E5E2]">
          <div>
            <h3 className="text-base font-serif font-bold text-[#1C1B1A] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#1E3A5F]" />
              <span>Recent Showroom Quotations</span>
            </h3>
            <p className="text-xs text-[#6B6864] mt-0.5">
              Quick access to recently updated client proposals with live pipeline stage progression
            </p>
          </div>

          <button
            onClick={onViewHistory}
            className="text-xs font-semibold text-[#1E3A5F] hover:underline flex items-center gap-1 self-start cursor-pointer"
          >
            <span>View All ({totalQuoteCount})</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {recentQuotes.length === 0 ? (
          <div className="text-center py-10 bg-[#FAFAF9] rounded-xl border border-dashed border-[#E7E5E2]">
            <FilePlus className="w-8 h-8 text-[#9A9792] mx-auto mb-2" />
            <p className="text-xs font-semibold text-[#1C1B1A]">No active quotations found</p>
            <p className="text-xs text-[#6B6864] mt-1 max-w-sm mx-auto">
              Click "Create Quotation" above to start building your first client proposal.
            </p>
            <button
              onClick={onCreateNewQuote}
              className="mt-4 bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-semibold px-4 py-2 rounded-lg text-xs shadow-xs transition-colors cursor-pointer"
            >
              Start New Quotation
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-[#FAFAF9] text-[#6B6864] border-y border-[#E7E5E2]">
                  <th className="py-2.5 px-4 font-semibold">Quote # & Version</th>
                  <th className="py-2.5 px-4 font-semibold">Pipeline Stage</th>
                  <th className="py-2.5 px-4 font-semibold">Customer Name</th>
                  <th className="py-2.5 px-4 font-semibold">Items</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Total Net Amount</th>
                  <th className="py-2.5 px-4 font-semibold">Date Updated</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5E2]">
                {recentQuotes.map((q) => (
                  <tr key={q.id} className="hover:bg-[#FAFAF9] transition-colors">
                    
                    {/* Quote Number & Version Badge */}
                    <td className="py-3 px-4">
                      <div className="flex items-center space-x-2">
                        <span className="font-mono font-bold text-[#1C1B1A]">#{q.quoteNumber}</span>
                        <span className="bg-[#FDF6E9] text-[#8C6225] font-mono font-bold text-[10px] px-2 py-0.5 rounded-md border border-[#F2DCB3]">
                          v{q.version}
                        </span>
                        {q.totalVersions > 1 && (
                          <span className="text-[10px] text-[#6B6864]">({q.totalVersions} revs)</span>
                        )}
                      </div>
                    </td>

                    {/* Pipeline Stage Dropdown Pill */}
                    <td className="py-3 px-4">
                      <PipelineStatusSelector
                        status={q.pipelineStatus}
                        onChange={(newSt) => handleStatusChange(q.id, newSt)}
                        size="sm"
                      />
                    </td>

                    {/* Customer Info */}
                    <td className="py-3 px-4">
                      <p className="font-medium text-[#1C1B1A]">{q.customerName}</p>
                      <p className="text-[11px] text-[#6B6864] font-mono">{q.customerPhone}</p>
                    </td>

                    {/* Items Count */}
                    <td className="py-3 px-4 font-medium text-[#6B6864]">
                      {q.itemCount} items
                    </td>

                    {/* Amount */}
                    <td className="py-3 px-4 text-right">
                      <span className="font-bold font-mono text-[#1C1B1A] text-sm">
                        ₹{q.totalAmount.toLocaleString('en-IN')}
                      </span>
                    </td>

                    {/* Saved Date */}
                    <td className="py-3 px-4 text-[#6B6864]">
                      {new Date(q.updatedAt || q.createdAt).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric'
                      })}
                    </td>

                    {/* Actions */}
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end space-x-2">
                        <button
                          onClick={() => onEditQuote(q.id)}
                          className="bg-white hover:bg-[#FAFAF9] text-[#1C1B1A] border border-[#E7E5E2] font-semibold px-2.5 py-1 rounded-lg text-xs transition-colors flex items-center space-x-1 cursor-pointer shadow-xs"
                          title="Edit quote as new version"
                        >
                          <Edit3 className="w-3 h-3 text-[#1E3A5F]" />
                          <span>Edit</span>
                        </button>

                        <button
                          onClick={() => handleQuickArchive(q.id)}
                          className="p-1 text-[#9A9792] hover:text-[#8C6225] hover:bg-[#FDF6E9] rounded-md transition-colors cursor-pointer"
                          title="Archive quote safely"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>

                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

    </div>
      {(() => {
        const target = savedQuotes.find(q => q.id === followUpQuoteId);
        return (
          <FollowUpModal
            isOpen={!!target}
            onClose={() => setFollowUpQuoteId(null)}
            quoteNumber={target?.quoteNumber || ''}
            customerName={target?.customerName || ''}
            currentStage={target?.pipelineStatus}
            currentNextFollowUpDate={target?.nextFollowUpDate}
            onSubmit={payload =>
              target ? handleSaveHomeFollowUp(target.id, payload) : Promise.resolve()
            }
          />
        );
      })()}
    </>
  );
};
