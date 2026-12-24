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
  TrendingUp,
  CheckCircle,
  AlertCircle,
  LayoutList,
  Users,
  BellRing,
  MessageSquarePlus,
  Layers,
  Briefcase,
  ArrowUpDown,
  ChevronRight,
  Copy,
  MessageCircle,
  ChevronDown,
  IndianRupee
} from 'lucide-react';
import {
  SavedQuoteSummary,
  Quotation,
  ShowroomInfo,
  PipelineStatus,
  FollowUpChannel,
  FollowUpEntry
} from '../types';
import {
  getSavedQuotes,
  loadFullQuotation,
  deleteQuotation,
  archiveQuotation as archiveQuotationLocal,
  updateQuotationPipelineStatus as updateQuotationPipelineStatusLocal,
  addFollowUpToQuotationLocal,
  createNewQuotation
} from '../services/storage';
import {
  subscribeToQuotations,
  loadQuotationFromFirestore,
  deleteQuotationFromFirestore,
  archiveQuotationInFirestore,
  updateQuotationPipelineStatusInFirestore,
  addFollowUpToQuotationInFirestore,
  getCachedCloudQuotes
} from '../services/firestoreService';
import { useAuth } from '../context/AuthContext';
import { PipelineStatusSelector } from './PipelineStatusSelector';
import { PIPELINE_STATUSES, normalizePipelineStatus } from '../utils/pipelineUtils';
import { getFollowUpDueInfo, createFollowUpEntry } from '../utils/followUpUtils';
import { FollowUpModal } from './FollowUpModal';
import { QuoteDetailDrawer } from './QuoteDetailDrawer';
import { ClientLedgerModal } from './ClientLedgerModal';
import { fetchAllPaymentSummaries } from '../services/clientLedgerService';

interface QuoteHistoryProps {
  onLoadQuote: (quote: Quotation) => void;
  showroom: ShowroomInfo;
}

type LibraryViewMode = 'table' | 'clients' | 'followups';
type SortMode = 'updated' | 'amount' | 'followup' | 'quoteNumber';

export const QuoteHistory: React.FC<QuoteHistoryProps> = ({
  onLoadQuote,
  showroom
}) => {
  const { currentUser, userProfile, loading: authLoading } = useAuth();

  const [quotes, setQuotes] = useState<SavedQuoteSummary[]>(() => {
    const cached = getCachedCloudQuotes();
    if (cached && cached.length > 0) return cached;
    return getSavedQuotes();
  });

  const [isLoadingQuotes, setIsLoadingQuotes] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<'active' | 'archived'>('active');
  const [viewMode, setViewMode] = useState<LibraryViewMode>('table');
  const [sortBy, setSortBy] = useState<SortMode>('updated');
  const [onlyDueFollowUps, setOnlyDueFollowUps] = useState(false);
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>('all');
  const [divisionFilter, setDivisionFilter] = useState<'all' | 'bathware' | 'tiles'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'mine'>('all');
  const [executiveFilter, setExecutiveFilter] = useState<string>('all');
  const [visibleCount, setVisibleCount] = useState<number>(30);
  const [showUnscheduledFollowUps, setShowUnscheduledFollowUps] = useState<boolean>(false);

  // Modals, Drawer & Action States
  const [permanentDeleteId, setPermanentDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [exportingExcelId, setExportingExcelId] = useState<string | null>(null);
  const [exportingPdfId, setExportingPdfId] = useState<string | null>(null);
  const [drawerQuoteId, setDrawerQuoteId] = useState<string | null>(null);
  const [drawerInitialTab, setDrawerInitialTab] = useState<'revisions' | 'followups'>('revisions');
  const [followUpTargetId, setFollowUpTargetId] = useState<string | null>(null);
  const [ledgerTargetId, setLedgerTargetId] = useState<string | null>(null);
  const [paymentSummaries, setPaymentSummaries] = useState<Record<string, { clearedPaid: number; pendingCheque: number; count: number }>>({});
  const [actionNotice, setActionNotice] = useState<{
    message: string;
    type: 'success' | 'info' | 'error';
  } | null>(null);

  const isAdmin =
    userProfile?.role === 'admin' ||
    currentUser?.email?.toLowerCase().trim() === 'kalliesjn007@gmail.com';

  const authorName =
    userProfile?.displayName?.trim() ||
    currentUser?.displayName?.trim() ||
    currentUser?.email?.split('@')[0] ||
    'Team Member';
  const authorEmail = currentUser?.email || '';

  useEffect(() => {
    if (authLoading) return;

    let unsubscribe: (() => void) | undefined;

    if (currentUser) {
      setIsLoadingQuotes(true);
      unsubscribe = subscribeToQuotations((cloudQuotes) => {
        setQuotes(cloudQuotes);
        setIsLoadingQuotes(false);
      });
    } else {
      const local = getSavedQuotes();
      const cached = getCachedCloudQuotes();
      setQuotes(cached.length > 0 ? cached : local);
      setIsLoadingQuotes(false);
    }

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [currentUser, authLoading]);

  const refreshLedgerSummaries = async () => {
    if (!currentUser) return;
    const pMap = await fetchAllPaymentSummaries();
    setPaymentSummaries(pMap);
  };

  useEffect(() => {
    if (currentUser && !authLoading) {
      refreshLedgerSummaries();
    }
  }, [currentUser, authLoading]);

  const showTemporaryNotice = (
    message: string,
    type: 'success' | 'info' | 'error' = 'success'
  ) => {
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

  const activeQuotes = useMemo(() => quotes.filter(q => !q.archived), [quotes]);
  const archivedQuotes = useMemo(() => quotes.filter(q => q.archived === true), [quotes]);
  const displayedQuotesPool = activeTab === 'active' ? activeQuotes : archivedQuotes;

  const dueFollowUpCount = useMemo(() => {
    return activeQuotes.filter(q => {
      const info = getFollowUpDueInfo(q.nextFollowUpDate, q.pipelineStatus, q.archived);
      return info.state === 'overdue' || info.state === 'today';
    }).length;
  }, [activeQuotes]);

  const pipelineMetrics = useMemo(() => {
    const counts: Record<PipelineStatus, { count: number; totalAmount: number }> = {
      Draft: { count: 0, totalAmount: 0 },
      'Hot Lead': { count: 0, totalAmount: 0 },
      'Warm Lead': { count: 0, totalAmount: 0 },
      'Cold Lead': { count: 0, totalAmount: 0 },
      Won: { count: 0, totalAmount: 0 },
      Lost: { count: 0, totalAmount: 0 }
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

  const executiveOptions = useMemo(() => {
    const names = new Set<string>();
    displayedQuotesPool.forEach(q => {
      const n = (q.salesExecutive || '').trim();
      if (n) names.add(n);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [displayedQuotesPool]);

  const filteredQuotes = useMemo(() => {
    const list = displayedQuotesPool.filter(q => {
      if (divisionFilter !== 'all') {
        const qDiv = q.quoteDivision === 'tiles' ? 'tiles' : 'bathware';
        if (qDiv !== divisionFilter) return false;
      }

      if (filterMode === 'mine' && currentUser) {
        if (q.userId && q.userId !== currentUser.uid && q.userEmail !== currentUser.email) {
          return false;
        }
      }

      if (executiveFilter !== 'all') {
        if ((q.salesExecutive || '').trim().toLowerCase() !== executiveFilter.toLowerCase()) {
          return false;
        }
      }

      if (selectedStatusFilter !== 'all') {
        const normalizedStatus = normalizePipelineStatus(q.pipelineStatus);
        if (normalizedStatus.toLowerCase() !== selectedStatusFilter.toLowerCase()) {
          return false;
        }
      }

      if (onlyDueFollowUps) {
        const info = getFollowUpDueInfo(q.nextFollowUpDate, q.pipelineStatus, q.archived);
        if (info.state !== 'overdue' && info.state !== 'today') {
          return false;
        }
      }

      if (!searchTerm.trim()) return true;
      const term = searchTerm.toLowerCase();
      return (
        q.quoteNumber.toLowerCase().includes(term) ||
        q.customerName.toLowerCase().includes(term) ||
        q.customerPhone.toLowerCase().includes(term) ||
        (q.architectName && q.architectName.toLowerCase().includes(term)) ||
        (q.salesExecutive && q.salesExecutive.toLowerCase().includes(term)) ||
        (q.userEmail && q.userEmail.toLowerCase().includes(term)) ||
        (q.pipelineStatus && q.pipelineStatus.toLowerCase().includes(term)) ||
        (q.lastFollowUpNote && q.lastFollowUpNote.toLowerCase().includes(term))
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'amount') {
        return (b.totalAmount || 0) - (a.totalAmount || 0);
      }
      if (sortBy === 'quoteNumber') {
        return b.quoteNumber.localeCompare(a.quoteNumber);
      }
      if (sortBy === 'followup') {
        const da = getFollowUpDueInfo(a.nextFollowUpDate, a.pipelineStatus, a.archived).daysDiff;
        const db = getFollowUpDueInfo(b.nextFollowUpDate, b.pipelineStatus, b.archived).daysDiff;
        if (da !== db) return da - db;
      }
      return (
        new Date(b.updatedAt || b.createdAt).getTime() -
        new Date(a.updatedAt || a.createdAt).getTime()
      );
    });
  }, [
    displayedQuotesPool,
    divisionFilter,
    filterMode,
    executiveFilter,
    selectedStatusFilter,
    onlyDueFollowUps,
    searchTerm,
    currentUser,
    sortBy
  ]);

  useEffect(() => {
    setVisibleCount(30);
  }, [activeTab, divisionFilter, filterMode, executiveFilter, selectedStatusFilter, onlyDueFollowUps, searchTerm, sortBy]);

  // Group filtered quotes by client phone/name for "By Client" view
  const clientGroups = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        customerName: string;
        customerPhone: string;
        architectName: string;
        totalValue: number;
        latestUpdated: string;
        quotes: SavedQuoteSummary[];
      }
    >();

    filteredQuotes.forEach(q => {
      const digits = (q.customerPhone || '').replace(/\D/g, '');
      const cleanName = (q.customerName || 'Unnamed Customer').trim();
      const key =
        digits.length >= 7
          ? `phone:${digits.slice(-10)}`
          : `name:${cleanName.toLowerCase()}`;

      const existing = groups.get(key);
      if (!existing) {
        groups.set(key, {
          key,
          customerName: cleanName,
          customerPhone: q.customerPhone && q.customerPhone !== '-' ? q.customerPhone : '',
          architectName: q.architectName || '',
          totalValue: q.totalAmount || 0,
          latestUpdated: q.updatedAt || q.createdAt,
          quotes: [q]
        });
      } else {
        existing.quotes.push(q);
        existing.totalValue += q.totalAmount || 0;
        if (!existing.architectName && q.architectName) {
          existing.architectName = q.architectName;
        }
        if (
          new Date(q.updatedAt || q.createdAt).getTime() >
          new Date(existing.latestUpdated).getTime()
        ) {
          existing.latestUpdated = q.updatedAt || q.createdAt;
        }
      }
    });

    return Array.from(groups.values()).sort(
      (a, b) =>
        new Date(b.latestUpdated).getTime() - new Date(a.latestUpdated).getTime()
    );
  }, [filteredQuotes]);

  // Bucket quotes by follow-up schedule for "Follow-Ups" view
  const followUpBuckets = useMemo(() => {
    const overdue: SavedQuoteSummary[] = [];
    const today: SavedQuoteSummary[] = [];
    const upcoming: SavedQuoteSummary[] = [];
    const unscheduled: SavedQuoteSummary[] = [];

    filteredQuotes.forEach(q => {
      const info = getFollowUpDueInfo(q.nextFollowUpDate, q.pipelineStatus, q.archived);
      if (info.state === 'closed') return;
      if (info.state === 'overdue') overdue.push(q);
      else if (info.state === 'today') today.push(q);
      else if (info.state === 'upcoming') upcoming.push(q);
      else unscheduled.push(q);
    });

    upcoming.sort(
      (a, b) =>
        getFollowUpDueInfo(a.nextFollowUpDate, a.pipelineStatus, a.archived).daysDiff -
        getFollowUpDueInfo(b.nextFollowUpDate, b.pipelineStatus, b.archived).daysDiff
    );
    overdue.sort(
      (a, b) =>
        getFollowUpDueInfo(a.nextFollowUpDate, a.pipelineStatus, a.archived).daysDiff -
        getFollowUpDueInfo(b.nextFollowUpDate, b.pipelineStatus, b.archived).daysDiff
    );

    return { overdue, today, upcoming, unscheduled };
  }, [filteredQuotes]);

  const handleStatusChange = async (quoteId: string, newStatus: PipelineStatus) => {
    setQuotes(prev =>
      prev.map(q =>
        q.id === quoteId
          ? { ...q, pipelineStatus: newStatus, updatedAt: new Date().toISOString() }
          : q
      )
    );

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

  const handleSaveFollowUp = async (
    quoteId: string,
    payload: {
      channel: FollowUpChannel;
      note: string;
      nextFollowUpDate: string;
      newStage?: PipelineStatus;
    }
  ) => {
    const entry = createFollowUpEntry(payload, {
      displayName: authorName,
      email: authorEmail,
      uid: currentUser?.uid
    });

    // Optimistic UI update
    setQuotes(prev =>
      prev.map(q => {
        if (q.id !== quoteId) return q;
        const existing = Array.isArray(q.followUps) ? q.followUps : [];
        return {
          ...q,
          followUps: [entry, ...existing],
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
      refreshLocalState();
    }

    showTemporaryNotice('Follow-up logged & synced with team.', 'success');
  };

  const handleArchive = async (quoteId: string, quoteNumber: string) => {
    setQuotes(prev =>
      prev.map(q =>
        q.id === quoteId
          ? { ...q, archived: true, status: 'archived', updatedAt: new Date().toISOString() }
          : q
      )
    );

    try {
      if (currentUser) {
        await archiveQuotationInFirestore(quoteId, true);
      } else {
        archiveQuotationLocal(quoteId, true);
        refreshLocalState();
      }
      showTemporaryNotice(
        `Quote #${quoteNumber} archived safely. Browse it under the "Archived" tab.`,
        'info'
      );
    } catch (err) {
      console.error('Failed to archive quotation:', err);
      showTemporaryNotice('Failed to archive quote. Please retry.', 'error');
    }
  };

  const handleRestore = async (quoteId: string, quoteNumber: string) => {
    setQuotes(prev =>
      prev.map(q =>
        q.id === quoteId
          ? { ...q, archived: false, status: 'draft', updatedAt: new Date().toISOString() }
          : q
      )
    );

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
      if (drawerQuoteId === quoteId) setDrawerQuoteId(null);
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

  const handleClone = async (id: string) => {
    let source: Quotation | null = null;
    if (currentUser) {
      source = await loadQuotationFromFirestore(id);
    }
    if (!source) {
      source = loadFullQuotation(id);
    }
    if (!source) {
      showTemporaryNotice('Could not load quotation to clone.', 'error');
      return;
    }
    const now = new Date().toISOString();
    const cloned: Quotation = {
      ...source,
      id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      quoteNumber: createNewQuotation().quoteNumber,
      version: 1,
      revisionNote: `Cloned from #${source.quoteNumber}`,
      originalQuoteId: undefined,
      versionHistory: [],
      createdAt: now,
      updatedAt: now,
      status: 'draft',
      pipelineStatus: 'Draft',
      archived: false,
      followUps: [],
      nextFollowUpDate: '',
      lastFollowUpAt: '',
      lastFollowUpNote: '',
      lastFollowUpBy: '',
      salesExecutive: authorName || source.salesExecutive,
      userId: currentUser?.uid || source.userId,
      userEmail: authorEmail || source.userEmail
    };
    onLoadQuote(cloned);
    showTemporaryNotice(`Cloned #${source.quoteNumber} into a fresh draft (#${cloned.quoteNumber}).`, 'success');
  };

  const getCleanPhoneDigits = (phone?: string) => {
    const digits = (phone || '').replace(/\D/g, '');
    if (digits.length < 7) return '';
    return digits.length === 10 ? `91${digits}` : digits;
  };

  const getWhatsAppUrl = (q: SavedQuoteSummary) => {
    const phoneDigits = getCleanPhoneDigits(q.customerPhone);
    const msg = encodeURIComponent(
      `Hello ${q.customerName || 'Sir/Madam'}, sharing a quick update regarding your KP Studio quotation #${q.quoteNumber} (₹${q.totalAmount.toLocaleString('en-IN')}). Please let us know a convenient time to discuss.`
    );
    return phoneDigits ? `https://wa.me/${phoneDigits}?text=${msg}` : `https://wa.me/?text=${msg}`;
  };

  const handleExportPdf = async (id: string) => {
    if (exportingPdfId) return;
    setExportingPdfId(id);
    try {
      let target: Quotation | null = null;
      if (currentUser) {
        target = await loadQuotationFromFirestore(id);
      }
      if (!target) {
        target = loadFullQuotation(id);
      }
      if (!target) {
        showTemporaryNotice('Could not load quotation data for PDF export.', 'error');
        return;
      }
      if (target.quoteDivision === 'tiles') {
        const { exportTilesQuotationToPdf } = await import('../services/tilesPdfExport');
        await exportTilesQuotationToPdf(target, showroom);
      } else {
        const { exportQuotationToPdf } = await import('../services/pdfExport');
        await exportQuotationToPdf(target, showroom);
      }
    } catch (err: any) {
      console.error('PDF export error:', err);
      showTemporaryNotice(err?.message || 'Failed to generate PDF.', 'error');
    } finally {
      setExportingPdfId(null);
    }
  };

  const handleExportExcel = async (id: string) => {
    if (exportingExcelId) return;
    setExportingExcelId(id);
    try {
      let target: Quotation | null = null;
      if (currentUser) {
        target = await loadQuotationFromFirestore(id);
      }
      if (!target) {
        target = loadFullQuotation(id);
      }
      if (!target) {
        showTemporaryNotice('Could not load quotation data for Excel export.', 'error');
        return;
      }
      if (target.quoteDivision === 'tiles') {
        const { exportTilesQuotationToExcel } = await import('../services/tilesExcelExport');
        await exportTilesQuotationToExcel(target, showroom);
      } else {
        const { exportQuotationToExcel } = await import('../services/excelExport');
        await exportQuotationToExcel(target, showroom);
      }
    } catch (err: any) {
      console.error('Excel export error:', err);
      showTemporaryNotice(
        err?.message || 'Failed to generate Excel sheet. Please try again.',
        'error'
      );
    } finally {
      setExportingExcelId(null);
    }
  };

  const openDrawer = (quoteId: string, tab: 'revisions' | 'followups' = 'revisions') => {
    setDrawerInitialTab(tab);
    setDrawerQuoteId(quoteId);
  };

  const drawerSummary = quotes.find(q => q.id === drawerQuoteId) || null;
  const followUpTargetSummary = quotes.find(q => q.id === followUpTargetId) || null;

  const formatShortUpdated = (iso?: string) => {
    if (!iso) return '-';
    try {
      return new Date(iso).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });
    } catch {
      return '-';
    }
  };

  const renderFollowUpPill = (q: SavedQuoteSummary) => {
    const info = getFollowUpDueInfo(q.nextFollowUpDate, q.pipelineStatus, q.archived);
    if (info.state === 'none') {
      return (
        <button
          type="button"
          onClick={() => setFollowUpTargetId(q.id)}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border border-dashed border-[#CBDDF0] text-[#1E3A5F] bg-[#F8FAFC] hover:bg-[#EBF1F7] cursor-pointer"
        >
          <MessageSquarePlus className="w-3 h-3" />
          <span>Schedule</span>
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={() => openDrawer(q.id, 'followups')}
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border cursor-pointer hover:opacity-90 ${info.badgeClass}`}
        title={q.lastFollowUpNote ? `Last: ${q.lastFollowUpNote}` : 'View follow-up log'}
      >
        <BellRing className="w-3 h-3 shrink-0" />
        <span>{info.label}</span>
      </button>
    );
  };

  const renderQuickActionButtons = (q: SavedQuoteSummary) => (
    <div className="flex items-center justify-end gap-1">
      <button
        type="button"
        onClick={() => handleLoad(q.id)}
        className="bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-semibold px-2.5 py-1 rounded-lg text-[11px] flex items-center gap-1 shadow-xs transition-all cursor-pointer"
        title="Open quotation in editor"
      >
        <ExternalLink className="w-3 h-3" />
        <span>Open</span>
      </button>

      <button
        type="button"
        onClick={() => setFollowUpTargetId(q.id)}
        className="p-1.5 text-[#8C6225] hover:bg-[#FDF6E9] rounded-lg transition-colors cursor-pointer"
        title="Log Follow-Up"
      >
        <MessageSquarePlus className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={() => setLedgerTargetId(q.id)}
        className="p-1.5 text-[#2E5E42] hover:bg-[#EAF3ED] rounded-lg transition-colors cursor-pointer"
        title="Payments & Balance Ledger"
      >
        <IndianRupee className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={() => handleClone(q.id)}
        className="p-1.5 text-[#6B6864] hover:text-[#1E3A5F] hover:bg-[#EBF1F7] rounded-lg transition-colors cursor-pointer"
        title="Clone into a new draft quote"
      >
        <Copy className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={() => handleExportPdf(q.id)}
        disabled={exportingPdfId !== null}
        className="p-1.5 text-[#6B6864] hover:text-[#1E3A5F] hover:bg-[#FAFAF9] disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
        title="Download PDF proposal"
      >
        {exportingPdfId === q.id ? (
          <div className="w-3.5 h-3.5 border-2 border-[#1E3A5F]/30 border-t-[#1E3A5F] rounded-full animate-spin" />
        ) : (
          <Download className="w-3.5 h-3.5" />
        )}
      </button>

      <button
        type="button"
        onClick={() => handleExportExcel(q.id)}
        disabled={exportingExcelId !== null}
        className="p-1.5 text-[#6B6864] hover:text-[#2E5E42] hover:bg-[#FAFAF9] disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
        title={exportingExcelId === q.id ? 'Exporting Excel...' : 'Download Excel sheet (.xlsx)'}
      >
        {exportingExcelId === q.id ? (
          <div className="w-3.5 h-3.5 border-2 border-[#2E5E42]/30 border-t-[#2E5E42] rounded-full animate-spin" />
        ) : (
          <FileSpreadsheet className="w-3.5 h-3.5" />
        )}
      </button>

      {!q.archived ? (
        <button
          type="button"
          onClick={() => handleArchive(q.id, q.quoteNumber)}
          className="p-1.5 text-[#6B6864] hover:text-[#8C6225] hover:bg-[#FDF6E9] rounded-lg transition-colors cursor-pointer"
          title="Archive quote"
        >
          <Archive className="w-3.5 h-3.5" />
        </button>
      ) : (
        <>
          <button
            type="button"
            onClick={() => handleRestore(q.id, q.quoteNumber)}
            className="px-2 py-1 bg-[#EBF1F7] hover:bg-[#D5E4F3] text-[#1E3A5F] font-semibold text-[11px] rounded-md transition-colors flex items-center gap-1 cursor-pointer"
            title="Restore to Active Proposals"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Restore</span>
          </button>

          <button
            type="button"
            disabled={!isAdmin}
            onClick={() => setPermanentDeleteId(q.id)}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              isAdmin
                ? 'text-[#9A9792] hover:text-[#A8443A] hover:bg-[#FDF3F2]'
                : 'text-[#DCDAD5] cursor-not-allowed opacity-50'
            }`}
            title={
              isAdmin
                ? 'Permanently delete quotation record (Admin only)'
                : 'Permanent deletion restricted to Showroom Admins'
            }
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </>
      )}
    </div>
  );

  return (
    <div className="bg-white rounded-xl border border-[#E7E5E2] shadow-[0_1px_3px_rgba(0,0,0,0.03)] p-5 sm:p-6 space-y-5">
      {/* Action Notification Toast */}
      {actionNotice && (
        <div
          className={`p-3 rounded-lg border flex items-center justify-between text-xs font-medium animate-in fade-in slide-in-from-top-2 duration-150 ${
            actionNotice.type === 'success'
              ? 'bg-[#EBF7EE] text-[#1E6B38] border-[#BDE7C7]'
              : actionNotice.type === 'error'
                ? 'bg-[#FDF0F0] text-[#9B1C1C] border-[#F8B4B4]'
                : 'bg-[#EBF1F7] text-[#1E3A5F] border-[#CBDDF0]'
          }`}
        >
          <div className="flex items-center space-x-2">
            {actionNotice.type === 'success' ? (
              <CheckCircle className="w-4 h-4 text-[#16A34A] shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-[#1E3A5F] shrink-0" />
            )}
            <span>{actionNotice.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="text-current opacity-70 hover:opacity-100 font-bold px-1 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Bar 1: Header + Compact Pipeline Stage Strip */}
      <div className="space-y-3 pb-4 border-b border-[#E7E5E2]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-serif font-bold text-[#1C1B1A] flex items-center gap-2">
              <History className="w-4 h-4 text-[#1E3A5F]" />
              <span>Saved Quotations &amp; Pipeline</span>
            </h2>
            {currentUser ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-medium bg-[#EAF3ED] text-[#2E5E42] border border-[#CBE2D4]">
                <Cloud className="w-3 h-3 text-[#3F7D58]" /> Synced
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-medium bg-[#FAFAF9] text-[#6B6864] border border-[#E7E5E2]">
                <HardDrive className="w-3 h-3 text-[#9A9792]" /> Local
              </span>
            )}
            {activeTab === 'active' && (
              <span className="text-xs text-[#6B6864] font-mono">
                • ₹{pipelineMetrics.totalActiveValuation.toLocaleString('en-IN')} active
              </span>
            )}
          </div>

          <div className="flex items-center bg-[#FAFAF9] p-1 rounded-xl border border-[#E7E5E2] self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setActiveTab('active')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'active'
                  ? 'bg-white text-[#1E3A5F] shadow-xs border border-[#E7E5E2]'
                  : 'text-[#6B6864] hover:text-[#1C1B1A]'
              }`}
            >
              <span>Active</span>
              <span className={`text-[10px] font-mono px-1.5 rounded-full font-bold ${activeTab === 'active' ? 'bg-[#EBF1F7] text-[#1E3A5F]' : 'bg-[#E7E5E2] text-[#6B6864]'}`}>
                {activeQuotes.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('archived')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'archived'
                  ? 'bg-white text-[#1E3A5F] shadow-xs border border-[#E7E5E2]'
                  : 'text-[#6B6864] hover:text-[#1C1B1A]'
              }`}
            >
              <Archive className="w-3.5 h-3.5" />
              <span>Archived</span>
              <span className={`text-[10px] font-mono px-1.5 rounded-full font-bold ${activeTab === 'archived' ? 'bg-[#EBF1F7] text-[#1E3A5F]' : 'bg-[#E7E5E2] text-[#6B6864]'}`}>
                {archivedQuotes.length}
              </span>
            </button>
          </div>
        </div>

        {activeTab === 'active' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedStatusFilter('all')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                selectedStatusFilter === 'all'
                  ? 'bg-[#1E3A5F] text-white border-[#1E3A5F] shadow-xs'
                  : 'bg-[#FAFAF9] text-[#6B6864] border-[#E7E5E2] hover:text-[#1C1B1A]'
              }`}
            >
              All ({activeQuotes.length})
            </button>
            {PIPELINE_STATUSES.map(cfg => {
              const data = pipelineMetrics.counts[cfg.value];
              const isSelected = selectedStatusFilter.toLowerCase() === cfg.value.toLowerCase();
              return (
                <button
                  key={cfg.value}
                  type="button"
                  onClick={() => setSelectedStatusFilter(isSelected ? 'all' : cfg.value)}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs transition-all flex items-center gap-1.5 cursor-pointer ${
                    isSelected
                      ? `${cfg.pillBg} ${cfg.pillText} ${cfg.pillBorder} ring-1 ring-[#1E3A5F] font-bold shadow-xs`
                      : 'bg-white border-[#E7E5E2] text-[#1C1B1A] hover:border-[#1E3A5F]/40'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${cfg.dotColor}`} />
                  <span className="font-semibold">{cfg.label}</span>
                  <span className="font-mono text-[11px] font-bold">{data.count}</span>
                  <span className="hidden md:inline font-mono text-[10px] text-[#6B6864]">
                    • ₹{data.totalAmount.toLocaleString('en-IN')}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="bg-[#FFFDF5] rounded-xl p-3 border border-[#F2DCB3] flex items-center gap-2.5 text-xs text-[#6B6864]">
            <Archive className="w-4 h-4 text-[#8C6225] shrink-0" />
            <span>Archived quotes are kept out of the active pipeline. Restore anytime; permanent deletion is Admin-only.</span>
          </div>
        )}
      </div>

      {/* Bar 2: Single Action Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center bg-[#FAFAF9] p-1 rounded-lg border border-[#E7E5E2]">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
                viewMode === 'table'
                  ? 'bg-white text-[#1E3A5F] shadow-xs border border-[#E7E5E2]'
                  : 'text-[#6B6864] hover:text-[#1C1B1A]'
              }`}
            >
              <LayoutList className="w-3.5 h-3.5" />
              <span>Table</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('clients')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
                viewMode === 'clients'
                  ? 'bg-white text-[#1E3A5F] shadow-xs border border-[#E7E5E2]'
                  : 'text-[#6B6864] hover:text-[#1C1B1A]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>By Client ({clientGroups.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('followups')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
                viewMode === 'followups'
                  ? 'bg-white text-[#1E3A5F] shadow-xs border border-[#E7E5E2]'
                  : 'text-[#6B6864] hover:text-[#1C1B1A]'
              }`}
            >
              <BellRing className="w-3.5 h-3.5" />
              <span>Follow-Ups</span>
              {dueFollowUpCount > 0 && (
                <span className="bg-[#FDF0F0] text-[#9B1C1C] border border-[#F8B4B4] text-[10px] font-mono font-bold px-1.5 rounded-full">
                  {dueFollowUpCount}
                </span>
              )}
            </button>
          </div>

          {activeTab === 'active' && viewMode !== 'followups' && (
            <button
              type="button"
              onClick={() => setOnlyDueFollowUps(!onlyDueFollowUps)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 cursor-pointer transition-all ${
                onlyDueFollowUps
                  ? 'bg-[#FEF3C7] text-[#92400E] border-[#FCD34D] ring-1 ring-[#F59E0B]'
                  : 'bg-white text-[#6B6864] border-[#E7E5E2] hover:text-[#1C1B1A]'
              }`}
            >
              <BellRing className="w-3.5 h-3.5" />
              <span>Due ({dueFollowUpCount})</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-[#FAFAF9] p-0.5 rounded-lg border border-[#E7E5E2]">
            {(['all', 'bathware', 'tiles'] as const).map(div => (
              <button
                key={div}
                type="button"
                onClick={() => setDivisionFilter(div)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer capitalize ${
                  divisionFilter === div
                    ? div === 'tiles'
                      ? 'bg-[#2E5E42] text-white shadow-xs font-semibold'
                      : 'bg-white text-[#1E3A5F] shadow-xs font-semibold'
                    : 'text-[#6B6864] hover:text-[#1C1B1A]'
                }`}
              >
                {div === 'all' ? 'All Divisions' : div}
              </button>
            ))}
          </div>

          <select
            value={executiveFilter}
            onChange={e => setExecutiveFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-medium text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] cursor-pointer"
          >
            <option value="all">All Executives</option>
            {executiveOptions.map(name => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>

          {currentUser && (
            <button
              type="button"
              onClick={() => setFilterMode(filterMode === 'mine' ? 'all' : 'mine')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                filterMode === 'mine'
                  ? 'bg-[#EBF1F7] text-[#1E3A5F] border-[#1E3A5F]'
                  : 'bg-[#FAFAF9] text-[#6B6864] border-[#E7E5E2] hover:text-[#1C1B1A]'
              }`}
            >
              My Quotes
            </button>
          )}

          <div className="relative flex items-center">
            <ArrowUpDown className="w-3.5 h-3.5 absolute left-2.5 text-[#9A9792] pointer-events-none" />
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as SortMode)}
              className="pl-8 pr-6 py-1.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-medium text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] cursor-pointer"
            >
              <option value="updated">Sort: Recent</option>
              <option value="followup">Sort: Follow-Up Due</option>
              <option value="amount">Sort: Highest ₹</option>
              <option value="quoteNumber">Sort: Quote #</option>
            </select>
          </div>

          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#9A9792] pointer-events-none" />
            <input
              type="text"
              placeholder="Search Client, Quote #, Phone..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-medium text-[#1C1B1A] placeholder-[#9A9792] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
            />
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      {(authLoading || isLoadingQuotes) && quotes.length === 0 ? (
        <div className="py-16 text-center space-y-3">
          <div className="inline-block w-6 h-6 border-2 border-[#1E3A5F] border-t-transparent rounded-full animate-spin"></div>
          <p className="text-xs font-mono text-[#6B6864]">
            Synchronizing team quotations from cloud database...
          </p>
        </div>
      ) : filteredQuotes.length === 0 ? (
        <div className="text-center py-16 bg-[#FAFAF9] rounded-xl border border-dashed border-[#E7E5E2]">
          <FileText className="w-8 h-8 text-[#9A9792] mx-auto mb-2 opacity-50" />
          <p className="text-sm font-serif font-bold text-[#1C1B1A]">
            {searchTerm
              ? `No quotations match "${searchTerm}"`
              : onlyDueFollowUps
                ? 'No follow-ups due today or overdue'
                : selectedStatusFilter !== 'all'
                  ? `No quotes found under stage "${selectedStatusFilter}"`
                  : activeTab === 'archived'
                    ? 'No Archived Quotations'
                    : 'No Active Quotations Found'}
          </p>
          <p className="text-xs text-[#6B6864] mt-1 max-w-md mx-auto">
            {searchTerm || selectedStatusFilter !== 'all' || onlyDueFollowUps
              ? 'Try clearing your search or filter selections.'
              : 'Build a quote in the Quotation Editor and click "Save" to keep records here.'}
          </p>
        </div>
      ) : viewMode === 'table' ? (
        /* ==================== VIEW 1: CLEAN CRM TABLE ==================== */
        <div className="border border-[#E7E5E2] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[920px]">
              <thead>
                <tr className="bg-[#FAFAF9] border-b border-[#E7E5E2] text-[11px] font-bold uppercase tracking-wider text-[#6B6864]">
                  <th className="py-2.5 px-3">Quote # &amp; Rev</th>
                  <th className="py-2.5 px-3">Client / Architect</th>
                  <th className="py-2.5 px-3">Stage</th>
                  <th className="py-2.5 px-3">Follow-Up</th>
                  <th className="py-2.5 px-3">Sales Exec</th>
                  <th className="py-2.5 px-3 text-right">Amount &amp; Units</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5E2] text-xs">
                {filteredQuotes.slice(0, visibleCount).map(q => {
                  const totalRevs = Math.max(q.totalVersions || 1, q.version || 1);
                  const followUpCount = q.followUps?.length || 0;
                  const telDigits = getCleanPhoneDigits(q.customerPhone);

                  return (
                    <tr
                      key={q.id}
                      className="hover:bg-[#FAFAF9]/80 transition-colors group"
                    >
                      {/* Quote # & Version */}
                      <td className="py-3 px-3 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openDrawer(q.id, 'revisions')}
                            className="font-mono font-bold text-xs text-[#1E3A5F] hover:underline cursor-pointer"
                            title="Inspect quote revisions & details"
                          >
                            #{q.quoteNumber}
                          </button>
                          <span
                            className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded border ${
                              q.quoteDivision === 'tiles'
                                ? 'bg-[#EAF3ED] text-[#2E5E42] border-[#CBE2D4]'
                                : 'bg-[#EBF1F7] text-[#1E3A5F] border-[#D7E3EF]'
                            }`}
                          >
                            {q.quoteDivision === 'tiles' ? 'Tiles' : 'Bath'}
                          </span>
                          <button
                            type="button"
                            onClick={() => openDrawer(q.id, 'revisions')}
                            className="bg-[#FDF6E9] hover:bg-[#FAECD2] text-[#8C6225] font-mono font-bold text-[10px] px-1.5 py-0.5 rounded border border-[#F2DCB3] inline-flex items-center gap-1 cursor-pointer"
                            title="View all revisions (v1, v2...)"
                          >
                            <span>v{q.version}</span>
                            {totalRevs > 1 && (
                              <span className="text-[9px] text-[#6B6864]">
                                ({totalRevs})
                              </span>
                            )}
                          </button>
                        </div>
                        <div className="text-[10px] font-mono text-[#9A9792] mt-1 flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          <span>{formatShortUpdated(q.updatedAt || q.createdAt)}</span>
                        </div>
                      </td>

                      {/* Client & Architect */}
                      <td className="py-3 px-3 align-top max-w-[230px]">
                        <button
                          type="button"
                          onClick={() => openDrawer(q.id, 'revisions')}
                          className="font-serif font-bold text-sm text-[#1C1B1A] hover:text-[#1E3A5F] text-left truncate block w-full cursor-pointer"
                        >
                          {q.customerName || 'Valued Client'}
                        </button>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[11px] text-[#6B6864]">
                          {q.customerPhone && q.customerPhone !== '-' && (
                            <span className="font-mono inline-flex items-center gap-1">
                              <a
                                href={telDigits ? `tel:+${telDigits}` : undefined}
                                className="inline-flex items-center gap-1 hover:text-[#1E3A5F]"
                                title="Call client"
                              >
                                <Phone className="w-3 h-3 text-[#9A9792]" />
                                {q.customerPhone}
                              </a>
                              <a
                                href={getWhatsAppUrl(q)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[#2E5E42] hover:text-[#1E462F] p-0.5 rounded hover:bg-[#EAF3ED]"
                                title="WhatsApp client"
                              >
                                <MessageCircle className="w-3 h-3" />
                              </a>
                            </span>
                          )}
                          {q.architectName && (
                            <span className="flex items-center gap-1 truncate max-w-[160px]">
                              <Briefcase className="w-3 h-3 text-[#9A9792]" />
                              {q.architectName}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Pipeline Stage */}
                      <td className="py-3 px-3 align-top">
                        <PipelineStatusSelector
                          status={q.pipelineStatus}
                          onChange={newSt => handleStatusChange(q.id, newSt)}
                          size="sm"
                        />
                      </td>

                      {/* Follow-Up */}
                      <td className="py-3 px-3 align-top max-w-[200px]">
                        <div className="flex items-center gap-1.5">
                          {renderFollowUpPill(q)}
                          {followUpCount > 0 && (
                            <button
                              type="button"
                              onClick={() => openDrawer(q.id, 'followups')}
                              className="text-[10px] font-mono text-[#6B6864] hover:text-[#1E3A5F] cursor-pointer"
                            >
                              ({followUpCount})
                            </button>
                          )}
                        </div>
                        {q.lastFollowUpNote && (
                          <p
                            className="text-[11px] text-[#6B6864] mt-1 truncate"
                            title={q.lastFollowUpNote}
                          >
                            {q.lastFollowUpNote}
                          </p>
                        )}
                      </td>

                      {/* Sales Exec */}
                      <td className="py-3 px-3 align-top">
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#1C1B1A]">
                          <User className="w-3 h-3 text-[#9A9792]" />
                          <span className="truncate max-w-[120px]">
                            {q.salesExecutive || q.userEmail || 'Team Member'}
                          </span>
                        </span>
                      </td>

                      {/* Amount & Units */}
                      <td className="py-3 px-3 align-top text-right">
                        <div className="font-mono font-bold text-sm text-[#1E3A5F]">
                          ₹{q.totalAmount.toLocaleString('en-IN')}
                        </div>
                        <div className="text-[11px] font-mono text-[#6B6864]">
                          {q.itemCount} units
                        </div>
                        {(() => {
                          const pSum = paymentSummaries[q.id];
                          if (!pSum || pSum.count === 0) return null;
                          const due = Math.max(0, (q.totalAmount || 0) - (pSum.clearedPaid || 0));
                          return (
                            <div className="mt-1 flex flex-wrap justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => setLedgerTargetId(q.id)}
                                className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-[#EAF3ED] text-[#2E5E42] border border-[#CBE2D4] cursor-pointer"
                                title={`Cleared Paid: ₹${pSum.clearedPaid.toLocaleString('en-IN')} • Due: ₹${due.toLocaleString('en-IN')}`}
                              >
                                Paid ₹{pSum.clearedPaid.toLocaleString('en-IN')}
                              </button>
                            </div>
                          );
                        })()}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-3 align-top text-right">
                        {renderQuickActionButtons(q)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filteredQuotes.length > visibleCount && (
            <div className="bg-[#FAFAF9] border-t border-[#E7E5E2] px-4 py-2.5 flex items-center justify-between text-xs text-[#6B6864]">
              <span>
                Showing <strong>{visibleCount}</strong> of <strong>{filteredQuotes.length}</strong> quotes
              </span>
              <button
                type="button"
                onClick={() => setVisibleCount(v => v + 30)}
                className="px-3 py-1 bg-white hover:bg-[#EBF1F7] text-[#1E3A5F] font-semibold rounded-lg border border-[#E7E5E2] cursor-pointer"
              >
                Show 30 More
              </button>
            </div>
          )}
        </div>
      ) : viewMode === 'clients' ? (
        /* ==================== VIEW 2: GROUPED BY CLIENT ==================== */
        <div className="space-y-3">
          {clientGroups.map(group => (
            <div
              key={group.key}
              className="border border-[#E7E5E2] rounded-xl overflow-hidden bg-white"
            >
              <div className="bg-[#FAFAF9] px-4 py-3 border-b border-[#E7E5E2] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-serif font-bold text-sm text-[#1C1B1A]">
                      {group.customerName}
                    </h3>
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#EBF1F7] text-[#1E3A5F]">
                      {group.quotes.length} Quote{group.quotes.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#6B6864] mt-0.5">
                    {group.customerPhone && (
                      <span className="font-mono flex items-center gap-1">
                        <Phone className="w-3 h-3" /> {group.customerPhone}
                      </span>
                    )}
                    {group.architectName && (
                      <span className="flex items-center gap-1">
                        <Briefcase className="w-3 h-3" /> {group.architectName}
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-right">
                  <span className="block text-[10px] uppercase font-semibold text-[#6B6864]">
                    Combined Value
                  </span>
                  <span className="font-mono font-bold text-sm text-[#1E3A5F]">
                    ₹{group.totalValue.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              <div className="divide-y divide-[#E7E5E2]">
                {group.quotes.map(q => (
                  <div
                    key={q.id}
                    className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[#FAFAF9]/60"
                  >
                    <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => openDrawer(q.id, 'revisions')}
                        className="font-mono text-xs font-bold text-[#1E3A5F] hover:underline cursor-pointer"
                      >
                        #{q.quoteNumber}
                      </button>
                      <button
                        type="button"
                        onClick={() => openDrawer(q.id, 'revisions')}
                        className="bg-[#FDF6E9] text-[#8C6225] font-mono font-bold text-[10px] px-1.5 py-0.5 rounded border border-[#F2DCB3] cursor-pointer"
                      >
                        v{q.version}
                      </button>
                      <PipelineStatusSelector
                        status={q.pipelineStatus}
                        onChange={newSt => handleStatusChange(q.id, newSt)}
                        size="sm"
                      />
                      {renderFollowUpPill(q)}
                      <span className="text-[11px] text-[#6B6864]">
                        By {q.salesExecutive || 'Team'} • {formatShortUpdated(q.updatedAt || q.createdAt)}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 ml-auto">
                      <div className="text-right">
                        <span className="font-mono font-bold text-xs text-[#1C1B1A]">
                          ₹{q.totalAmount.toLocaleString('en-IN')}
                        </span>
                        <span className="text-[11px] font-mono text-[#6B6864] ml-1.5">
                          ({q.itemCount}u)
                        </span>
                      </div>
                      {renderQuickActionButtons(q)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* ==================== VIEW 3: FOLLOW-UPS QUEUE ==================== */
        <div className="space-y-4">
          {[
            {
              key: 'overdue',
              title: 'Overdue Follow-Ups',
              items: followUpBuckets.overdue,
              headerClass: 'bg-[#FDF0F0] text-[#9B1C1C] border-[#F8B4B4]'
            },
            {
              key: 'today',
              title: 'Due Today',
              items: followUpBuckets.today,
              headerClass: 'bg-[#FEF3C7] text-[#92400E] border-[#FCD34D]'
            },
            {
              key: 'upcoming',
              title: 'Upcoming Scheduled',
              items: followUpBuckets.upcoming,
              headerClass: 'bg-[#EBF1F7] text-[#1E3A5F] border-[#CBDDF0]'
            },
            {
              key: 'unscheduled',
              title: 'No Follow-Up Scheduled',
              items: followUpBuckets.unscheduled,
              headerClass: 'bg-[#FAFAF9] text-[#6B6864] border-[#E7E5E2]'
            }
          ].map(bucket => (
            <div
              key={bucket.key}
              className="border border-[#E7E5E2] rounded-xl overflow-hidden bg-white"
            >
              <div
                className={`px-4 py-2.5 border-b flex items-center justify-between text-xs font-bold ${bucket.headerClass}`}
              >
                <span className="flex items-center gap-2">
                  <BellRing className="w-3.5 h-3.5" />
                  <span>{bucket.title}</span>
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono">{bucket.items.length}</span>
                  {bucket.key === 'unscheduled' && bucket.items.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowUnscheduledFollowUps(v => !v)}
                      className="px-2 py-0.5 rounded bg-white border border-[#E7E5E2] text-[11px] font-semibold text-[#1E3A5F] cursor-pointer flex items-center gap-1"
                    >
                      <span>{showUnscheduledFollowUps ? 'Hide' : 'Show'}</span>
                      <ChevronDown className={`w-3 h-3 transition-transform ${showUnscheduledFollowUps ? 'rotate-180' : ''}`} />
                    </button>
                  )}
                </div>
              </div>

              {bucket.key === 'unscheduled' && !showUnscheduledFollowUps ? (
                <div className="px-4 py-2.5 text-xs text-[#6B6864]">
                  {bucket.items.length} unscheduled quotes collapsed to keep Overdue &amp; Due Today clear.
                </div>
              ) : bucket.items.length === 0 ? (
                <div className="px-4 py-4 text-xs text-[#9A9792]">
                  Nothing in {bucket.title.toLowerCase()}.
                </div>
              ) : (
                <div className="divide-y divide-[#E7E5E2]">
                  {bucket.items.map(q => (
                    <div
                      key={q.id}
                      className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[#FAFAF9]/60"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openDrawer(q.id, 'followups')}
                            className="font-mono font-bold text-xs text-[#1E3A5F] hover:underline cursor-pointer"
                          >
                            #{q.quoteNumber} (v{q.version})
                          </button>
                          <span className="font-serif font-bold text-sm text-[#1C1B1A]">
                            {q.customerName}
                          </span>
                          {q.customerPhone && q.customerPhone !== '-' && (
                            <span className="text-[11px] font-mono text-[#6B6864]">
                              {q.customerPhone}
                            </span>
                          )}
                          {renderFollowUpPill(q)}
                        </div>
                        {q.lastFollowUpNote ? (
                          <p className="text-xs text-[#6B6864] truncate">
                            <strong className="text-[#1C1B1A]">
                              {q.lastFollowUpBy || q.salesExecutive}:
                            </strong>{' '}
                            {q.lastFollowUpNote}
                          </p>
                        ) : (
                          <p className="text-[11px] text-[#9A9792]">
                            Assigned to {q.salesExecutive || 'Team'} • ₹{q.totalAmount.toLocaleString('en-IN')}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setFollowUpTargetId(q.id)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#FEF3C7] hover:bg-[#FDE68A] text-[#92400E] border border-[#FCD34D] flex items-center gap-1 cursor-pointer"
                        >
                          <MessageSquarePlus className="w-3.5 h-3.5" />
                          <span>Log Follow-Up</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openDrawer(q.id, 'followups')}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-[#FAFAF9] text-[#1E3A5F] border border-[#E7E5E2] flex items-center gap-1 cursor-pointer"
                        >
                          <Layers className="w-3.5 h-3.5" />
                          <span>History</span>
                          <ChevronRight className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleLoad(q.id)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#1E3A5F] hover:bg-[#162D4A] text-white flex items-center gap-1 cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Slide-Over Quote Detail Drawer (Revisions + Follow-Ups) */}
      <QuoteDetailDrawer
        summary={drawerSummary}
        initialTab={drawerInitialTab}
        showroom={showroom}
        isCloudUser={!!currentUser}
        authorName={authorName}
        authorEmail={authorEmail}
        onClose={() => setDrawerQuoteId(null)}
        onLoadQuote={onLoadQuote}
        onOpenFollowUpModal={s => setFollowUpTargetId(s.id)}
        onStatusChange={handleStatusChange}
        onVersionRestored={restored => {
          setQuotes(prev =>
            prev.map(q =>
              q.id === restored.id
                ? {
                    ...q,
                    version: restored.version,
                    revisionNote: restored.revisionNote || '',
                    totalVersions: (restored.versionHistory?.length || 0) + 1,
                    versionHistory: restored.versionHistory,
                    updatedAt: restored.updatedAt
                  }
                : q
            )
          );
        }}
        onNotice={showTemporaryNotice}
      />

      {/* Follow-Up Logging Modal */}
      <FollowUpModal
        isOpen={!!followUpTargetSummary}
        onClose={() => setFollowUpTargetId(null)}
        quoteNumber={followUpTargetSummary?.quoteNumber || ''}
        customerName={followUpTargetSummary?.customerName || ''}
        currentStage={followUpTargetSummary?.pipelineStatus}
        currentNextFollowUpDate={followUpTargetSummary?.nextFollowUpDate}
        onSubmit={payload =>
          followUpTargetSummary
            ? handleSaveFollowUp(followUpTargetSummary.id, payload)
            : Promise.resolve()
        }
      />

      {/* Client Payments Modal */}
      <ClientLedgerModal
        isOpen={!!ledgerTargetId}
        onClose={() => setLedgerTargetId(null)}
        quoteSummary={quotes.find(q => q.id === ledgerTargetId) || null}
        showroom={showroom}
        onChanged={refreshLedgerSummaries}
      />

      {/* Admin Permanent Delete Confirmation Modal */}
      {permanentDeleteId && (
        <div className="fixed inset-0 z-50 bg-[#1C1B1A]/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-sm w-full p-5 space-y-4 border border-[#E7E5E2]">
            <div className="flex items-center space-x-3 text-[#A8443A]">
              <div className="w-9 h-9 rounded-lg bg-[#FDF3F2] flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5 text-[#A8443A]" />
              </div>
              <div>
                <h3 className="font-serif font-bold text-sm text-[#1C1B1A]">
                  Permanent Deletion
                </h3>
                <span className="text-[10px] font-mono text-[#8C6225] font-semibold uppercase">
                  Administrator Action
                </span>
              </div>
            </div>
            <p className="text-xs text-[#6B6864] leading-relaxed">
              Are you sure you want to <strong>permanently delete</strong> this quotation? This action is irreversible and will remove all snapshot revisions from{' '}
              {currentUser ? 'the Cloud Firestore database' : 'local history'}.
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
