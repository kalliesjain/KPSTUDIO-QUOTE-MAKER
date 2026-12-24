import React, { useEffect, useMemo, useState } from 'react';
import {
  Truck,
  Search,
  Plus,
  Download,
  RefreshCw,
  CheckCircle2,
  X,
  Trash2,
  CheckSquare,
  Square
} from 'lucide-react';
import {
  ChallanStatus,
  DeliveryChallan,
  Quotation,
  SavedQuoteSummary,
  ShowroomInfo
} from '../types';
import {
  createDeliveryChallan,
  deleteDeliveryChallan,
  extractTrackableQuoteItems,
  fetchAllDeliveryChallans,
  fetchAllPaymentSummaries,
  TrackableQuoteItem,
  updateChallanStatus
} from '../services/clientLedgerService';
import {
  getCachedCloudQuotes,
  loadQuotationFromFirestore,
  subscribeToQuotations
} from '../services/firestoreService';
import { getSavedQuotes, loadFullQuotation } from '../services/storage';
import { useAuth } from '../context/AuthContext';

interface DeliveriesDashboardProps {
  showroom: ShowroomInfo;
}

function isConcealedItem(it: TrackableQuoteItem): boolean {
  return /smartbox|conceal|rough|diverter|cistern|flush|body|in-wall|frame|trap/i.test(
    `${it.itemName} ${it.sizeOrSpec} ${it.areaOrSection}`
  );
}

export const DeliveriesDashboard: React.FC<DeliveriesDashboardProps> = ({ showroom }) => {
  const { currentUser, userProfile } = useAuth();
  const [quotes, setQuotes] = useState<SavedQuoteSummary[]>(() => {
    const cached = getCachedCloudQuotes();
    return cached.length > 0 ? cached : getSavedQuotes();
  });
  const [challans, setChallans] = useState<DeliveryChallan[]>([]);
  const [paymentSummaries, setPaymentSummaries] = useState<
    Record<string, { clearedPaid: number; pendingCheque: number; count: number }>
  >({});
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<'orders' | 'challans'>('orders');
  const [statusFilter, setStatusFilter] = useState<'won' | 'all'>('won');
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(30);

  // Mark-Items Challan Builder Modal State
  const [modalQuoteSummary, setModalQuoteSummary] = useState<SavedQuoteSummary | null>(null);
  const [modalFullQuote, setModalFullQuote] = useState<Quotation | null>(null);
  const [loadingModal, setLoadingModal] = useState(false);
  const [physicalChallanNo, setPhysicalChallanNo] = useState('');
  const [dispatchDate, setDispatchDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [siteAddress, setSiteAddress] = useState('');
  const [vehicleNo, setVehicleNo] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [stageFilter, setStageFilter] = useState<'all' | 'pending' | 'concealed' | 'finish'>('all');
  const [areaFilter, setAreaFilter] = useState<string>('ALL');
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>({});
  const [qtyMap, setQtyMap] = useState<Record<string, string>>({});
  const [batchMap, setBatchMap] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAdmin =
    userProfile?.role === 'admin' ||
    currentUser?.email?.toLowerCase().trim() === 'kalliesjn007@gmail.com';
  const actorName =
    userProfile?.displayName?.trim() ||
    currentUser?.displayName?.trim() ||
    currentUser?.email?.split('@')[0] ||
    'Team Member';
  const actorEmail = currentUser?.email || '';

  const loadData = async () => {
    setLoading(true);
    try {
      const [cList, pMap] = await Promise.all([
        fetchAllDeliveryChallans(),
        fetchAllPaymentSummaries()
      ]);
      setChallans(cList);
      setPaymentSummaries(pMap);
    } catch (e) {
      console.warn('Failed to load deliveries:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!currentUser) {
      setLoading(false);
      return;
    }
    const unsub = subscribeToQuotations(setQuotes);
    loadData();
    return unsub;
  }, [currentUser]);

  const challansByQuote = useMemo(() => {
    const map = new Map<string, DeliveryChallan[]>();
    for (const c of challans) {
      if (!map.has(c.quotationId)) map.set(c.quotationId, []);
      map.get(c.quotationId)!.push(c);
    }
    return map;
  }, [challans]);

  const orderRows = useMemo(() => {
    const qLower = search.trim().toLowerCase();
    return quotes
      .filter(q => !q.archived)
      .filter(q => {
        const list = challansByQuote.get(q.id) || [];
        if (statusFilter === 'won') {
          return q.pipelineStatus === 'Won' || list.length > 0;
        }
        return true;
      })
      .map(q => {
        const list = challansByQuote.get(q.id) || [];
        const activeList = list.filter(c => c.status !== 'Cancelled');
        const deliveredCount = activeList.filter(c => c.status === 'Delivered').length;
        const pSum = paymentSummaries[q.id];
        const clearedPaid = pSum?.clearedPaid || 0;
        const due = Math.max(0, (q.totalAmount || 0) - clearedPaid);
        return { quote: q, challans: list, activeCount: activeList.length, deliveredCount, clearedPaid, due };
      })
      .filter(row => {
        if (!qLower) return true;
        return (
          row.quote.customerName.toLowerCase().includes(qLower) ||
          row.quote.customerPhone.toLowerCase().includes(qLower) ||
          row.quote.quoteNumber.toLowerCase().includes(qLower) ||
          row.challans.some(c => c.challanNumber.toLowerCase().includes(qLower))
        );
      });
  }, [quotes, challansByQuote, paymentSummaries, statusFilter, search]);

  const filteredChallans = useMemo(() => {
    const qLower = search.trim().toLowerCase();
    if (!qLower) return challans;
    return challans.filter(
      c =>
        c.challanNumber.toLowerCase().includes(qLower) ||
        c.customerName.toLowerCase().includes(qLower) ||
        c.customerPhone.toLowerCase().includes(qLower) ||
        c.vehicleNo.toLowerCase().includes(qLower)
    );
  }, [challans, search]);

  const openMarkItemsModal = async (q: SavedQuoteSummary) => {
    setModalQuoteSummary(q);
    setModalFullQuote(null);
    setLoadingModal(true);
    setError(null);
    setPhysicalChallanNo('');
    setDispatchDate(new Date().toISOString().slice(0, 10));
    setSiteAddress(q.projectAddress || '');
    setVehicleNo('');
    setDriverName('');
    setDriverPhone('');
    setNotes('');
    setStageFilter('all');
    setAreaFilter('ALL');
    setCheckedMap({});
    setQtyMap({});
    setBatchMap({});

    try {
      const loaded = currentUser
        ? await loadQuotationFromFirestore(q.id)
        : loadFullQuotation(q.id);
      setModalFullQuote(loaded);
      if (loaded?.customer?.projectAddress) {
        setSiteAddress(loaded.customer.projectAddress);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load selection sheet items.');
    } finally {
      setLoadingModal(false);
    }
  };

  const trackableItems = useMemo(
    () => (modalFullQuote ? extractTrackableQuoteItems(modalFullQuote) : []),
    [modalFullQuote]
  );

  const dispatchedByRef = useMemo(() => {
    if (!modalQuoteSummary) return {};
    const map: Record<string, number> = {};
    for (const c of challansByQuote.get(modalQuoteSummary.id) || []) {
      if (c.status === 'Cancelled') continue;
      for (const it of c.items) {
        const k = it.itemRefId || it.skuCode || it.itemName;
        map[k] = (map[k] || 0) + (Number(it.dispatchedQty) || 0);
      }
    }
    return map;
  }, [modalQuoteSummary, challansByQuote]);

  const availableAreas = useMemo(() => {
    const set = new Set<string>();
    trackableItems.forEach(it => {
      if (it.areaOrSection) set.add(it.areaOrSection);
    });
    return Array.from(set).sort();
  }, [trackableItems]);

  const visibleModalItems = useMemo(() => {
    return trackableItems.filter(it => {
      const sent = dispatchedByRef[it.itemRefId] || 0;
      const pending = Math.max(0, it.orderedQty - sent);
      if (stageFilter === 'pending' && pending <= 0) return false;
      if (stageFilter === 'concealed' && !isConcealedItem(it)) return false;
      if (stageFilter === 'finish' && isConcealedItem(it)) return false;
      if (areaFilter !== 'ALL' && it.areaOrSection !== areaFilter) return false;
      return true;
    });
  }, [trackableItems, dispatchedByRef, stageFilter, areaFilter]);

  const toggleItemCheck = (it: TrackableQuoteItem) => {
    const nextChecked = !checkedMap[it.itemRefId];
    setCheckedMap(prev => ({ ...prev, [it.itemRefId]: nextChecked }));
    if (nextChecked) {
      const sent = dispatchedByRef[it.itemRefId] || 0;
      const pending = Math.max(0, Number((it.orderedQty - sent).toFixed(2)));
      setQtyMap(prev => ({
        ...prev,
        [it.itemRefId]: prev[it.itemRefId] || String(pending > 0 ? pending : it.orderedQty || 1)
      }));
    }
  };

  const selectAllVisiblePending = () => {
    const nextChecked = { ...checkedMap };
    const nextQty = { ...qtyMap };
    for (const it of visibleModalItems) {
      const sent = dispatchedByRef[it.itemRefId] || 0;
      const pending = Math.max(0, Number((it.orderedQty - sent).toFixed(2)));
      if (pending > 0 || it.orderedQty > 0) {
        nextChecked[it.itemRefId] = true;
        if (!nextQty[it.itemRefId]) {
          nextQty[it.itemRefId] = String(pending > 0 ? pending : it.orderedQty);
        }
      }
    }
    setCheckedMap(nextChecked);
    setQtyMap(nextQty);
  };

  const handleSaveChallan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalQuoteSummary) return;
    if (!physicalChallanNo.trim()) {
      setError('Please enter your Physical Book Challan No.');
      return;
    }

    const selectedItems = trackableItems
      .filter(it => checkedMap[it.itemRefId])
      .map(it => ({
        ...it,
        dispatchedQty: parseFloat(qtyMap[it.itemRefId] || '0') || 0,
        batchShade: batchMap[it.itemRefId] || ''
      }))
      .filter(it => it.dispatchedQty > 0);

    if (selectedItems.length === 0) {
      setError('Mark at least 1 item (with quantity > 0) to include in this challan.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const created = await createDeliveryChallan({
        challanNumber: physicalChallanNo.trim(),
        quotationId: modalQuoteSummary.id,
        customerName: modalQuoteSummary.customerName,
        customerPhone: modalQuoteSummary.customerPhone,
        siteAddress,
        dispatchDate,
        vehicleNo,
        driverName,
        driverPhone,
        notes,
        createdBy: actorName,
        createdByEmail: actorEmail,
        items: selectedItems
      });
      setChallans(prev => [created, ...prev]);
      setModalQuoteSummary(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to save challan.');
    } finally {
      setSaving(false);
    }
  };

  const handleChallanStatus = async (challanId: string, status: ChallanStatus) => {
    try {
      await updateChallanStatus(challanId, status);
      setChallans(prev => prev.map(c => (c.id === challanId ? { ...c, status } : c)));
    } catch (e) {
      console.warn('Challan status update error:', e);
    }
  };

  const handleDeleteChallan = async (challanId: string) => {
    try {
      await deleteDeliveryChallan(challanId);
      setChallans(prev => prev.filter(c => c.id !== challanId));
    } catch (e) {
      console.warn('Challan delete error:', e);
    }
  };

  const quoteById = useMemo(() => new Map(quotes.map(q => [q.id, q])), [quotes]);

  return (
    <div className="bg-white rounded-xl border border-[#E7E5E2] shadow-[0_1px_3px_rgba(0,0,0,0.03)] p-5 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E7E5E2]">
        <div>
          <h2 className="text-lg font-serif font-bold text-[#1C1B1A] flex items-center gap-2">
            <Truck className="w-4 h-4 text-[#1E3A5F]" />
            <span>Deliveries &amp; Physical Book Challans</span>
          </h2>
          <p className="text-xs text-[#6B6864]">
            Pick a finalized (<strong>Won</strong>) selection sheet, mark the items dispatched, and enter your physical Challan Book number.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="self-start sm:self-auto px-3 py-1.5 rounded-lg bg-[#FAFAF9] hover:bg-[#EBF1F7] text-[#1E3A5F] border border-[#E7E5E2] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-[#FAFAF9] p-1 rounded-lg border border-[#E7E5E2]">
            <button
              type="button"
              onClick={() => setView('orders')}
              className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                view === 'orders' ? 'bg-white text-[#1E3A5F] shadow-xs border border-[#E7E5E2]' : 'text-[#6B6864]'
              }`}
            >
              Won Selection Sheets ({orderRows.length})
            </button>
            <button
              type="button"
              onClick={() => setView('challans')}
              className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                view === 'challans' ? 'bg-white text-[#1E3A5F] shadow-xs border border-[#E7E5E2]' : 'text-[#6B6864]'
              }`}
            >
              Challan Book Log ({filteredChallans.length})
            </button>
          </div>

          {view === 'orders' && (
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as 'won' | 'all')}
              className="px-2.5 py-1.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-semibold text-[#1C1B1A] cursor-pointer"
            >
              <option value="won">Won / Active Dispatches</option>
              <option value="all">All Active Quotes</option>
            </select>
          )}
        </div>

        <div className="relative w-full lg:w-64">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#9A9792]" />
          <input
            type="text"
            placeholder="Search Challan #, client, phone..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
          />
        </div>
      </div>

      {/* Main Content */}
      {view === 'orders' ? (
        <div className="border border-[#E7E5E2] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse min-w-[780px]">
              <thead>
                <tr className="bg-[#FAFAF9] border-b border-[#E7E5E2] text-[10px] font-bold uppercase text-[#6B6864]">
                  <th className="py-2.5 px-3">Selection Sheet #</th>
                  <th className="py-2.5 px-3">Client</th>
                  <th className="py-2.5 px-3">Payment Status</th>
                  <th className="py-2.5 px-3">Challans Issued</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5E2]">
                {orderRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#6B6864]">
                      No <strong>Won</strong> quotes yet. Mark a quote as <strong>Won</strong> in Quotations (or switch filter to <strong>All Active Quotes</strong>).
                    </td>
                  </tr>
                ) : (
                  orderRows.slice(0, visibleCount).map(({ quote: q, challans: qChallans, activeCount, clearedPaid, due }) => (
                    <tr key={q.id} className="hover:bg-[#FAFAF9]">
                      <td className="py-2.5 px-3">
                        <div className="font-mono font-bold text-[#1E3A5F]">#{q.quoteNumber}</div>
                        <div className="text-[10px] text-[#6B6864] uppercase">{q.quoteDivision === 'tiles' ? 'Tiles' : 'Bathware'} • {q.itemCount} items</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-serif font-bold text-sm text-[#1C1B1A]">{q.customerName}</div>
                        <div className="text-[11px] font-mono text-[#6B6864]">{q.customerPhone || '-'}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono">
                        <div className="text-[#2E5E42] font-semibold">Paid: ₹{clearedPaid.toLocaleString('en-IN')}</div>
                        <div className="text-[11px] text-[#8C6225]">Due: ₹{due.toLocaleString('en-IN')}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        {activeCount === 0 ? (
                          <span className="text-[11px] text-[#9A9792]">Pending Dispatch</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {qChallans.slice(0, 3).map(c => (
                              <span key={c.id} className="px-2 py-0.5 rounded bg-[#EBF1F7] text-[#1E3A5F] border border-[#CBDDF0] font-mono text-[10px] font-semibold">
                                #{c.challanNumber} ({c.status})
                              </span>
                            ))}
                            {qChallans.length > 3 && (
                              <span className="text-[10px] text-[#6B6864]">+{qChallans.length - 3} more</span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => openMarkItemsModal(q)}
                          className="px-3 py-1.5 rounded-lg bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Create Challan</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {orderRows.length > visibleCount && (
            <div className="bg-[#FAFAF9] border-t border-[#E7E5E2] px-4 py-2 flex items-center justify-between text-xs text-[#6B6864]">
              <span>Showing {visibleCount} of {orderRows.length}</span>
              <button
                type="button"
                onClick={() => setVisibleCount(v => v + 30)}
                className="px-3 py-1 bg-white rounded-lg border border-[#E7E5E2] text-[#1E3A5F] font-semibold cursor-pointer"
              >
                Show 30 More
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredChallans.length === 0 ? (
            <div className="py-10 text-center bg-[#FAFAF9] rounded-xl border border-dashed border-[#E7E5E2] text-xs text-[#6B6864]">
              No challans recorded yet. Open a <strong>Won Selection Sheet</strong> and click <strong>Create Challan</strong>.
            </div>
          ) : (
            filteredChallans.map(c => {
              const q = quoteById.get(c.quotationId);
              return (
                <div key={c.id} className="border border-[#E7E5E2] rounded-xl overflow-hidden bg-white">
                  <div className="bg-[#FAFAF9] px-4 py-2.5 border-b border-[#E7E5E2] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-[#1E3A5F] text-white font-mono font-bold">
                        Challan #{c.challanNumber}
                      </span>
                      <span className="font-serif font-bold text-sm text-[#1C1B1A]">{c.customerName}</span>
                      {q && <span className="font-mono text-[11px] text-[#6B6864]">(Quote #{q.quoteNumber})</span>}
                      <span className="font-mono text-[#6B6864]">{c.dispatchDate}</span>
                      {c.vehicleNo && (
                        <span className="px-2 py-0.5 rounded bg-white border border-[#E7E5E2] font-mono text-[11px]">
                          {c.vehicleNo}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={c.status}
                        onChange={e => handleChallanStatus(c.id, e.target.value as ChallanStatus)}
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border cursor-pointer ${
                          c.status === 'Delivered'
                            ? 'bg-[#EAF3ED] text-[#2E5E42] border-[#CBE2D4]'
                            : c.status === 'Dispatched'
                            ? 'bg-[#EBF1F7] text-[#1E3A5F] border-[#CBDDF0]'
                            : c.status === 'Cancelled'
                            ? 'bg-[#FDF0F0] text-[#9B1C1C] border-[#F8B4B4]'
                            : 'bg-[#FAFAF9] text-[#6B6864] border-[#E7E5E2]'
                        }`}
                      >
                        <option value="Draft">Draft</option>
                        <option value="Dispatched">Dispatched</option>
                        <option value="Delivered">Delivered</option>
                        <option value="Cancelled">Cancelled</option>
                      </select>
                      <button
                        type="button"
                        onClick={async () => {
                          const { exportDeliveryChallanPdf } = await import('../services/ledgerPdfExport');
                          exportDeliveryChallanPdf({ challan: c, showroom });
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#EBF1F7] text-[#1E3A5F] border border-[#E7E5E2] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        <span>PDF</span>
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => handleDeleteChallan(c.id)}
                          className="p-1 text-[#9A9792] hover:text-red-600 cursor-pointer"
                          title="Delete challan"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="p-3 text-xs space-y-1">
                    {c.items.map(it => (
                      <div key={it.id} className="flex items-center justify-between text-[11px]">
                        <span className="text-[#1C1B1A] font-medium">
                          {it.itemName} {it.batchShade ? <span className="text-[#6B6864]">• Batch: {it.batchShade}</span> : null}
                        </span>
                        <span className="font-mono font-bold text-[#1E3A5F]">
                          {it.dispatchedQty} {it.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Mark-Items Challan Modal */}
      {modalQuoteSummary && (
        <div className="fixed inset-0 z-50 bg-[#1C1B1A]/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white rounded-2xl shadow-2xl border border-[#E7E5E2] w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="bg-[#1E3A5F] text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h3 className="font-serif font-bold text-base">
                  Create Challan from Selection — {modalQuoteSummary.customerName}
                </h3>
                <p className="text-[11px] font-mono text-white/80">
                  Quote #{modalQuoteSummary.quoteNumber} • Tick items delivered in this dispatch
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalQuoteSummary(null)}
                className="text-white/75 hover:text-white p-1.5 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveChallan} className="flex-1 overflow-y-auto p-5 space-y-4">
              {error && (
                <div className="p-3 rounded-lg bg-[#FDF0F0] border border-[#F8B4B4] text-[#9B1C1C] text-xs font-medium">
                  {error}
                </div>
              )}

              {/* Physical Challan Book # + Dispatch Info */}
              <div className="bg-[#FFFDF5] border border-[#F2DCB3] rounded-xl p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-bold uppercase text-[#8C6225] mb-1">
                      Physical Book Challan No. *
                    </label>
                    <input
                      type="text"
                      required
                      autoFocus
                      placeholder="e.g. 1054 or Book 12 / 45"
                      value={physicalChallanNo}
                      onChange={e => setPhysicalChallanNo(e.target.value)}
                      className="w-full border-2 border-[#8C6225]/40 focus:border-[#1E3A5F] bg-white rounded-lg px-3 py-2 font-mono font-bold text-sm text-[#1E3A5F] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6B6864] mb-1">Dispatch Date</label>
                    <input
                      type="date"
                      required
                      value={dispatchDate}
                      onChange={e => setDispatchDate(e.target.value)}
                      className="w-full border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-2 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6B6864] mb-1">Vehicle No.</label>
                    <input
                      type="text"
                      placeholder="GJ05AB1234"
                      value={vehicleNo}
                      onChange={e => setVehicleNo(e.target.value)}
                      className="w-full border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-2 uppercase font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <input
                    type="text"
                    placeholder="Site Address"
                    value={siteAddress}
                    onChange={e => setSiteAddress(e.target.value)}
                    className="border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-1.5"
                  />
                  <input
                    type="text"
                    placeholder="Driver Name & Phone"
                    value={driverName}
                    onChange={e => setDriverName(e.target.value)}
                    className="border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-1.5"
                  />
                  <input
                    type="text"
                    placeholder="Notes (e.g. Concealed Lot 1)"
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    className="border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-1.5"
                  />
                </div>
              </div>

              {/* Filter & Mark Helpers */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {(['all', 'pending', 'concealed', 'finish'] as const).map(st => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStageFilter(st)}
                      className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer capitalize ${
                        stageFilter === st
                          ? 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                          : 'bg-[#FAFAF9] text-[#6B6864] border-[#E7E5E2]'
                      }`}
                    >
                      {st === 'all' ? 'All Items' : st === 'concealed' ? 'Concealed / Rough-In' : st === 'finish' ? 'Finish / Trim' : 'Pending Only'}
                    </button>
                  ))}
                  {availableAreas.length > 1 && (
                    <select
                      value={areaFilter}
                      onChange={e => setAreaFilter(e.target.value)}
                      className="px-2.5 py-1 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-semibold"
                    >
                      <option value="ALL">All Areas / Sections</option>
                      {availableAreas.map(a => (
                        <option key={a} value={a}>{a}</option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={selectAllVisiblePending}
                    className="px-2.5 py-1 rounded-lg bg-[#EBF1F7] text-[#1E3A5F] font-semibold cursor-pointer"
                  >
                    Mark All Visible
                  </button>
                  <button
                    type="button"
                    onClick={() => setCheckedMap({})}
                    className="px-2.5 py-1 rounded-lg bg-[#FAFAF9] text-[#6B6864] border border-[#E7E5E2] font-semibold cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>

              {/* Mark-Items Table */}
              {loadingModal ? (
                <div className="py-10 text-center text-xs font-mono text-[#6B6864]">Loading selection items...</div>
              ) : (
                <div className="border border-[#E7E5E2] rounded-xl overflow-hidden">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="bg-[#FAFAF9] border-b border-[#E7E5E2] text-[10px] font-bold uppercase text-[#6B6864]">
                        <th className="py-2 px-2.5 w-10 text-center">Mark</th>
                        <th className="py-2 px-2.5">Item / Model</th>
                        <th className="py-2 px-2.5">Area / Section</th>
                        <th className="py-2 px-2.5 text-right">Ordered</th>
                        <th className="py-2 px-2.5 text-right">Sent</th>
                        <th className="py-2 px-2.5 text-right">Pending</th>
                        <th className="py-2 px-2.5 text-right w-24">This Challan</th>
                        <th className="py-2 px-2.5 w-28">Batch / Shade</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0EFEA]">
                      {visibleModalItems.map(it => {
                        const sent = dispatchedByRef[it.itemRefId] || 0;
                        const pending = Math.max(0, Number((it.orderedQty - sent).toFixed(2)));
                        const isChecked = !!checkedMap[it.itemRefId];
                        return (
                          <tr
                            key={it.itemRefId}
                            className={isChecked ? 'bg-[#EBF1F7]/40' : 'hover:bg-[#FAFAF9]'}
                          >
                            <td className="py-2 px-2.5 text-center">
                              <button
                                type="button"
                                onClick={() => toggleItemCheck(it)}
                                className="text-[#1E3A5F] cursor-pointer"
                              >
                                {isChecked ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-[#9A9792]" />}
                              </button>
                            </td>
                            <td className="py-2 px-2.5 cursor-pointer" onClick={() => toggleItemCheck(it)}>
                              <div className="font-semibold text-[#1C1B1A]">{it.itemName}</div>
                              <div className="text-[10px] text-[#6B6864]">
                                {[it.skuCode, it.sizeOrSpec].filter(Boolean).join(' • ')}
                              </div>
                            </td>
                            <td className="py-2 px-2.5 text-[11px] text-[#6B6864]">{it.areaOrSection}</td>
                            <td className="py-2 px-2.5 text-right font-mono">{it.orderedQty} {it.unit}</td>
                            <td className="py-2 px-2.5 text-right font-mono text-[#2E5E42]">{sent}</td>
                            <td className="py-2 px-2.5 text-right font-mono font-bold text-[#8C6225]">{pending}</td>
                            <td className="py-2 px-2.5">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                disabled={!isChecked}
                                value={isChecked ? qtyMap[it.itemRefId] || '' : ''}
                                onChange={e => setQtyMap(prev => ({ ...prev, [it.itemRefId]: e.target.value }))}
                                className="w-full border border-[#CBD5E1] bg-white disabled:bg-[#FAFAF9] rounded px-1.5 py-1 text-right font-mono font-bold text-[#1E3A5F]"
                              />
                            </td>
                            <td className="py-2 px-2.5">
                              <input
                                type="text"
                                disabled={!isChecked}
                                placeholder="Batch"
                                value={batchMap[it.itemRefId] || ''}
                                onChange={e => setBatchMap(prev => ({ ...prev, [it.itemRefId]: e.target.value }))}
                                className="w-full border border-[#E7E5E2] bg-white disabled:bg-[#FAFAF9] rounded px-1.5 py-1 text-[11px]"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E7E5E2]">
                <button
                  type="button"
                  onClick={() => setModalQuoteSummary(null)}
                  className="px-4 py-2 rounded-lg bg-[#FAFAF9] border border-[#E7E5E2] text-xs font-semibold text-[#6B6864] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-[#2E5E42] hover:bg-[#244B34] text-white text-xs font-semibold cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{saving ? 'Saving Challan...' : 'Save Physical Challan'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
