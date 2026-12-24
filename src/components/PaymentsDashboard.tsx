import React, { useEffect, useMemo, useState } from 'react';
import {
  IndianRupee,
  Search,
  Download,
  Plus,
  RefreshCw,
  CheckCircle2,
  Clock
} from 'lucide-react';
import { ClientPayment, SavedQuoteSummary, ShowroomInfo } from '../types';
import { fetchAllClientPayments } from '../services/clientLedgerService';
import { getCachedCloudQuotes, subscribeToQuotations } from '../services/firestoreService';
import { getSavedQuotes } from '../services/storage';
import { useAuth } from '../context/AuthContext';
import { ClientLedgerModal } from './ClientLedgerModal';

interface PaymentsDashboardProps {
  showroom: ShowroomInfo;
}

export const PaymentsDashboard: React.FC<PaymentsDashboardProps> = ({ showroom }) => {
  const { currentUser } = useAuth();
  const [quotes, setQuotes] = useState<SavedQuoteSummary[]>(() => {
    const cached = getCachedCloudQuotes();
    return cached.length > 0 ? cached : getSavedQuotes();
  });
  const [payments, setPayments] = useState<ClientPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<'balances' | 'log'>('balances');
  const [statusFilter, setStatusFilter] = useState<'all' | 'has_payments' | 'due' | 'paid' | 'pending_cheque'>('has_payments');
  const [search, setSearch] = useState('');
  const [ledgerTargetId, setLedgerTargetId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(30);

  const loadPayments = async () => {
    setLoading(true);
    try {
      const list = await fetchAllClientPayments();
      setPayments(list);
    } catch (e) {
      console.warn('Failed to load payments:', e);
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
    loadPayments();
    return unsub;
  }, [currentUser]);

  const paymentsByQuote = useMemo(() => {
    const map = new Map<string, ClientPayment[]>();
    for (const p of payments) {
      if (!map.has(p.quotationId)) map.set(p.quotationId, []);
      map.get(p.quotationId)!.push(p);
    }
    return map;
  }, [payments]);

  const summary = useMemo(() => {
    let totalCleared = 0;
    let totalPendingCheque = 0;
    for (const p of payments) {
      if (p.chequeStatus === 'Cleared') totalCleared += p.amount;
      else if (p.chequeStatus === 'Pending') totalPendingCheque += p.amount;
    }

    const activeQuotes = quotes.filter(q => !q.archived);
    let activeOrdersWithPaymentsValue = 0;
    let totalDueOnActiveOrders = 0;
    for (const q of activeQuotes) {
      const qPays = paymentsByQuote.get(q.id) || [];
      const paid = qPays.filter(p => p.chequeStatus === 'Cleared').reduce((s, p) => s + p.amount, 0);
      if (qPays.length > 0 || q.pipelineStatus === 'Won') {
        activeOrdersWithPaymentsValue += q.totalAmount || 0;
        totalDueOnActiveOrders += Math.max(0, (q.totalAmount || 0) - paid);
      }
    }

    return {
      totalCleared,
      totalPendingCheque,
      activeOrdersWithPaymentsValue,
      totalDueOnActiveOrders
    };
  }, [payments, quotes, paymentsByQuote]);

  const filteredQuoteRows = useMemo(() => {
    const qLower = search.trim().toLowerCase();
    return quotes
      .filter(q => !q.archived)
      .map(q => {
        const list = paymentsByQuote.get(q.id) || [];
        const clearedPaid = list.filter(p => p.chequeStatus === 'Cleared').reduce((s, p) => s + p.amount, 0);
        const pendingCheque = list.filter(p => p.chequeStatus === 'Pending').reduce((s, p) => s + p.amount, 0);
        const balanceDue = Math.max(0, (q.totalAmount || 0) - clearedPaid);
        return { quote: q, payments: list, clearedPaid, pendingCheque, balanceDue };
      })
      .filter(row => {
        if (statusFilter === 'has_payments' && row.payments.length === 0 && row.quote.pipelineStatus !== 'Won') {
          return false;
        }
        if (statusFilter === 'due' && row.balanceDue <= 0) return false;
        if (statusFilter === 'paid' && (row.payments.length === 0 || row.balanceDue > 0)) return false;
        if (statusFilter === 'pending_cheque' && row.pendingCheque <= 0) return false;

        if (!qLower) return true;
        return (
          row.quote.customerName.toLowerCase().includes(qLower) ||
          row.quote.customerPhone.toLowerCase().includes(qLower) ||
          row.quote.quoteNumber.toLowerCase().includes(qLower) ||
          row.payments.some(p => p.referenceNo.toLowerCase().includes(qLower))
        );
      });
  }, [quotes, paymentsByQuote, statusFilter, search]);

  const filteredLog = useMemo(() => {
    const qLower = search.trim().toLowerCase();
    if (!qLower) return payments;
    return payments.filter(
      p =>
        p.customerName.toLowerCase().includes(qLower) ||
        p.customerPhone.toLowerCase().includes(qLower) ||
        p.referenceNo.toLowerCase().includes(qLower) ||
        p.mode.toLowerCase().includes(qLower) ||
        p.recordedBy.toLowerCase().includes(qLower)
    );
  }, [payments, search]);

  const quoteById = useMemo(() => new Map(quotes.map(q => [q.id, q])), [quotes]);

  return (
    <div className="bg-white rounded-xl border border-[#E7E5E2] shadow-[0_1px_3px_rgba(0,0,0,0.03)] p-5 sm:p-6 space-y-5">
      {/* Header & KPI Strip */}
      <div className="space-y-4 pb-4 border-b border-[#E7E5E2]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-serif font-bold text-[#1C1B1A] flex items-center gap-2">
              <IndianRupee className="w-4 h-4 text-[#2E5E42]" />
              <span>Client Payments &amp; Receivables</span>
            </h2>
            <p className="text-xs text-[#6B6864]">
              Track installment payments, pending cheques, and client balance due across Bathware &amp; Tiles.
            </p>
          </div>
          <button
            type="button"
            onClick={loadPayments}
            className="self-start sm:self-auto px-3 py-1.5 rounded-lg bg-[#FAFAF9] hover:bg-[#EBF1F7] text-[#1E3A5F] border border-[#E7E5E2] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-[#EAF3ED]/60 border border-[#CBE2D4] rounded-xl p-3.5">
            <span className="text-[11px] uppercase font-semibold text-[#2E5E42]">Total Collected (Cleared)</span>
            <div className="text-xl font-mono font-bold text-[#2E5E42] mt-1">
              ₹{summary.totalCleared.toLocaleString('en-IN')}
            </div>
          </div>
          <div className="bg-[#FFFDF5] border border-[#F2DCB3] rounded-xl p-3.5">
            <span className="text-[11px] uppercase font-semibold text-[#8C6225]">Balance Due (Won / Active)</span>
            <div className="text-xl font-mono font-bold text-[#8C6225] mt-1">
              ₹{summary.totalDueOnActiveOrders.toLocaleString('en-IN')}
            </div>
          </div>
          <div className="bg-[#FEF3C7]/40 border border-[#FCD34D] rounded-xl p-3.5">
            <span className="text-[11px] uppercase font-semibold text-[#92400E]">Pending Cheques</span>
            <div className="text-xl font-mono font-bold text-[#92400E] mt-1">
              ₹{summary.totalPendingCheque.toLocaleString('en-IN')}
            </div>
          </div>
          <div className="bg-[#FAFAF9] border border-[#E7E5E2] rounded-xl p-3.5">
            <span className="text-[11px] uppercase font-semibold text-[#6B6864]">Active Order Value</span>
            <div className="text-xl font-mono font-bold text-[#1E3A5F] mt-1">
              ₹{summary.activeOrdersWithPaymentsValue.toLocaleString('en-IN')}
            </div>
          </div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-[#FAFAF9] p-1 rounded-lg border border-[#E7E5E2]">
            <button
              type="button"
              onClick={() => setView('balances')}
              className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                view === 'balances' ? 'bg-white text-[#1E3A5F] shadow-xs border border-[#E7E5E2]' : 'text-[#6B6864]'
              }`}
            >
              Orders &amp; Balances ({filteredQuoteRows.length})
            </button>
            <button
              type="button"
              onClick={() => setView('log')}
              className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                view === 'log' ? 'bg-white text-[#1E3A5F] shadow-xs border border-[#E7E5E2]' : 'text-[#6B6864]'
              }`}
            >
              All Installments ({filteredLog.length})
            </button>
          </div>

          {view === 'balances' && (
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as any)}
              className="px-2.5 py-1.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-semibold text-[#1C1B1A] cursor-pointer"
            >
              <option value="has_payments">Won / Active Ledger</option>
              <option value="all">All Active Quotes</option>
              <option value="due">Balance Due Only</option>
              <option value="paid">Fully Paid</option>
              <option value="pending_cheque">Pending Cheques</option>
            </select>
          )}
        </div>

        <div className="relative w-full lg:w-64">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#9A9792]" />
          <input
            type="text"
            placeholder="Search client, phone, quote #, ref..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
          />
        </div>
      </div>

      {/* Table */}
      {view === 'balances' ? (
        <div className="border border-[#E7E5E2] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse min-w-[780px]">
              <thead>
                <tr className="bg-[#FAFAF9] border-b border-[#E7E5E2] text-[10px] font-bold uppercase text-[#6B6864]">
                  <th className="py-2.5 px-3">Quote #</th>
                  <th className="py-2.5 px-3">Client</th>
                  <th className="py-2.5 px-3 text-right">Order Value</th>
                  <th className="py-2.5 px-3 text-right">Paid (Cleared)</th>
                  <th className="py-2.5 px-3 text-right">Balance Due</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5E2]">
                {filteredQuoteRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-[#6B6864]">
                      No matching quotes found. Switch filter to <strong>All Active Quotes</strong> to record a payment on any quote.
                    </td>
                  </tr>
                ) : (
                  filteredQuoteRows.slice(0, visibleCount).map(({ quote: q, payments: qPays, clearedPaid, pendingCheque, balanceDue }) => (
                    <tr key={q.id} className="hover:bg-[#FAFAF9]">
                      <td className="py-2.5 px-3 font-mono font-bold text-[#1E3A5F]">
                        #{q.quoteNumber}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-serif font-bold text-sm text-[#1C1B1A]">{q.customerName}</div>
                        <div className="text-[11px] font-mono text-[#6B6864]">{q.customerPhone || '-'}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold">
                        ₹{q.totalAmount.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-[#2E5E42]">
                        <div>₹{clearedPaid.toLocaleString('en-IN')}</div>
                        {pendingCheque > 0 && (
                          <div className="text-[10px] text-[#92400E]">+₹{pendingCheque.toLocaleString('en-IN')} chq</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold">
                        {balanceDue === 0 && qPays.length > 0 ? (
                          <span className="inline-flex items-center gap-1 text-[#2E5E42]">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Settled
                          </span>
                        ) : (
                          <span className="text-[#8C6225]">₹{balanceDue.toLocaleString('en-IN')}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setLedgerTargetId(q.id)}
                            className="px-2.5 py-1 rounded-lg bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Record / View</span>
                          </button>
                          {qPays.length > 0 && (
                            <button
                              type="button"
                              onClick={async () => {
                                const { exportPaymentStatementPdf } = await import('../services/ledgerPdfExport');
                                exportPaymentStatementPdf({
                                  customerName: q.customerName,
                                  customerPhone: q.customerPhone,
                                  quoteNumber: q.quoteNumber,
                                  totalOrderAmount: q.totalAmount,
                                  payments: qPays,
                                  showroom
                                });
                              }}
                              className="p-1.5 rounded-lg bg-white hover:bg-[#EBF1F7] text-[#1E3A5F] border border-[#E7E5E2] cursor-pointer"
                              title="Download Statement PDF"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {filteredQuoteRows.length > visibleCount && (
            <div className="bg-[#FAFAF9] border-t border-[#E7E5E2] px-4 py-2 flex items-center justify-between text-xs text-[#6B6864]">
              <span>Showing {visibleCount} of {filteredQuoteRows.length}</span>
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
        <div className="border border-[#E7E5E2] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="bg-[#FAFAF9] border-b border-[#E7E5E2] text-[10px] font-bold uppercase text-[#6B6864]">
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Client &amp; Quote #</th>
                  <th className="py-2.5 px-3">Mode &amp; Ref</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Recorded By</th>
                  <th className="py-2.5 px-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5E2]">
                {filteredLog.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-[#6B6864]">
                      No payments recorded yet.
                    </td>
                  </tr>
                ) : (
                  filteredLog.map(p => {
                    const q = quoteById.get(p.quotationId);
                    return (
                      <tr key={p.id} className="hover:bg-[#FAFAF9]">
                        <td className="py-2.5 px-3 font-mono">{p.paymentDate}</td>
                        <td className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => setLedgerTargetId(p.quotationId)}
                            className="font-serif font-bold text-[#1C1B1A] hover:text-[#1E3A5F] hover:underline text-left cursor-pointer"
                          >
                            {p.customerName}
                          </button>
                          <div className="text-[11px] font-mono text-[#6B6864]">
                            {q ? `#${q.quoteNumber}` : ''} {p.customerPhone ? `• ${p.customerPhone}` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold">{p.mode}</div>
                          {(p.referenceNo || p.notes) && (
                            <div className="text-[11px] text-[#6B6864]">
                              {[p.referenceNo, p.notes].filter(Boolean).join(' • ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                            p.chequeStatus === 'Cleared'
                              ? 'bg-[#EAF3ED] text-[#2E5E42] border-[#CBE2D4]'
                              : p.chequeStatus === 'Pending'
                              ? 'bg-[#FEF3C7] text-[#92400E] border-[#FCD34D]'
                              : 'bg-[#FDF0F0] text-[#9B1C1C] border-[#F8B4B4]'
                          }`}>
                            {p.chequeStatus === 'Pending' && <Clock className="w-3 h-3" />}
                            {p.chequeStatus}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-[#6B6864]">{p.recordedBy || '-'}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-[#2E5E42]">
                          ₹{p.amount.toLocaleString('en-IN')}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ClientLedgerModal
        isOpen={!!ledgerTargetId}
        onClose={() => setLedgerTargetId(null)}
        quoteSummary={quotes.find(q => q.id === ledgerTargetId) || null}
        showroom={showroom}
        onChanged={loadPayments}
      />
    </div>
  );
};
