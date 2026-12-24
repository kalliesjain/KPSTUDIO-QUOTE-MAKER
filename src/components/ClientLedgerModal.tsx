import React, { useEffect, useMemo, useState } from 'react';
import { X, IndianRupee, Download, Trash2 } from 'lucide-react';
import {
  ChequeStatus,
  ClientPayment,
  PaymentMode,
  SavedQuoteSummary,
  ShowroomInfo
} from '../types';
import {
  deleteClientPayment,
  fetchPaymentsByQuotation,
  recordClientPayment,
  updatePaymentChequeStatus
} from '../services/clientLedgerService';
import { useAuth } from '../context/AuthContext';

interface ClientLedgerModalProps {
  isOpen: boolean;
  onClose: () => void;
  quoteSummary: SavedQuoteSummary | null;
  showroom: ShowroomInfo;
  onChanged?: () => void;
}

const PAYMENT_MODES: PaymentMode[] = ['UPI', 'Cash', 'RTGS / NEFT', 'Cheque', 'Card', 'Other'];

export const ClientLedgerModal: React.FC<ClientLedgerModalProps> = ({
  isOpen,
  onClose,
  quoteSummary,
  showroom,
  onChanged
}) => {
  const { currentUser, userProfile } = useAuth();
  const [loading, setLoading] = useState(false);
  const [payments, setPayments] = useState<ClientPayment[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payMode, setPayMode] = useState<PaymentMode>('UPI');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [savingPay, setSavingPay] = useState(false);

  const isAdmin =
    userProfile?.role === 'admin' ||
    currentUser?.email?.toLowerCase().trim() === 'kalliesjn007@gmail.com';
  const actorName =
    userProfile?.displayName?.trim() ||
    currentUser?.displayName?.trim() ||
    currentUser?.email?.split('@')[0] ||
    'Team Member';
  const actorEmail = currentUser?.email || '';

  const loadPayments = async () => {
    if (!quoteSummary) return;
    setLoading(true);
    setError(null);
    try {
      const pList = await fetchPaymentsByQuotation(quoteSummary.id);
      setPayments(pList);
    } catch (err: any) {
      setError(err?.message || 'Failed to load payments.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && quoteSummary) {
      loadPayments();
    }
  }, [isOpen, quoteSummary?.id]);

  const clearedPaid = useMemo(
    () => payments.filter(p => p.chequeStatus === 'Cleared').reduce((s, p) => s + p.amount, 0),
    [payments]
  );
  const pendingCheques = useMemo(
    () => payments.filter(p => p.chequeStatus === 'Pending').reduce((s, p) => s + p.amount, 0),
    [payments]
  );
  const orderAmount = quoteSummary?.totalAmount || 0;
  const balanceDue = Math.max(0, orderAmount - clearedPaid);

  if (!isOpen || !quoteSummary) return null;

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(payAmount);
    if (!amt || amt <= 0) {
      setError('Enter a valid payment amount greater than 0.');
      return;
    }
    setSavingPay(true);
    setError(null);
    try {
      const created = await recordClientPayment({
        quotationId: quoteSummary.id,
        customerName: quoteSummary.customerName,
        customerPhone: quoteSummary.customerPhone,
        amount: amt,
        paymentDate: payDate,
        mode: payMode,
        referenceNo: payRef,
        notes: payNotes,
        recordedBy: actorName,
        recordedByEmail: actorEmail
      });
      setPayments(prev => [created, ...prev]);
      setPayAmount('');
      setPayRef('');
      setPayNotes('');
      onChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Failed to record payment.');
    } finally {
      setSavingPay(false);
    }
  };

  const handleChequeChange = async (paymentId: string, next: ChequeStatus) => {
    try {
      await updatePaymentChequeStatus(paymentId, next);
      setPayments(prev => prev.map(p => (p.id === paymentId ? { ...p, chequeStatus: next } : p)));
      onChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Failed to update status.');
    }
  };

  const handleDeletePayment = async (paymentId: string) => {
    try {
      await deleteClientPayment(paymentId);
      setPayments(prev => prev.filter(p => p.id !== paymentId));
      onChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete payment.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#1C1B1A]/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white rounded-2xl shadow-2xl border border-[#E7E5E2] w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-[#1E3A5F] text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center">
              <IndianRupee className="w-4 h-4 text-white" />
            </div>
            <div>
              <h3 className="font-serif font-bold text-base">
                Payments Ledger — {quoteSummary.customerName}
              </h3>
              <p className="text-[11px] font-mono text-white/80">
                #{quoteSummary.quoteNumber} • {quoteSummary.customerPhone || '-'} • Order: ₹{orderAmount.toLocaleString('en-IN')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const { exportPaymentStatementPdf } = await import('../services/ledgerPdfExport');
                exportPaymentStatementPdf({
                  customerName: quoteSummary.customerName,
                  customerPhone: quoteSummary.customerPhone,
                  quoteNumber: quoteSummary.quoteNumber,
                  totalOrderAmount: orderAmount,
                  payments,
                  showroom
                });
              }}
              className="px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Statement PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-white/75 hover:text-white p-1.5 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {error && (
            <div className="p-3 rounded-lg bg-[#FDF0F0] border border-[#F8B4B4] text-[#9B1C1C] text-xs font-medium">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center text-xs font-mono text-[#6B6864]">
              Loading payment ledger...
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-[#FAFAF9] border border-[#E7E5E2] rounded-xl p-3.5">
                  <span className="text-[11px] uppercase font-semibold text-[#6B6864]">Order Value</span>
                  <div className="text-lg font-mono font-bold text-[#1C1B1A] mt-0.5">
                    ₹{orderAmount.toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="bg-[#EAF3ED]/60 border border-[#CBE2D4] rounded-xl p-3.5">
                  <span className="text-[11px] uppercase font-semibold text-[#2E5E42]">Cleared Paid</span>
                  <div className="text-lg font-mono font-bold text-[#2E5E42] mt-0.5">
                    ₹{clearedPaid.toLocaleString('en-IN')}
                  </div>
                  {pendingCheques > 0 && (
                    <div className="text-[11px] font-mono text-[#8C6225]">
                      + ₹{pendingCheques.toLocaleString('en-IN')} pending cheque
                    </div>
                  )}
                </div>
                <div className={`rounded-xl p-3.5 border ${balanceDue > 0 ? 'bg-[#FFFDF5] border-[#F2DCB3]' : 'bg-[#EAF3ED]/60 border-[#CBE2D4]'}`}>
                  <span className="text-[11px] uppercase font-semibold text-[#6B6864]">Balance Due</span>
                  <div className={`text-lg font-mono font-bold mt-0.5 ${balanceDue > 0 ? 'text-[#8C6225]' : 'text-[#2E5E42]'}`}>
                    ₹{balanceDue.toLocaleString('en-IN')}
                  </div>
                </div>
              </div>

              <form onSubmit={handleRecordPayment} className="bg-[#FAFAF9] border border-[#E7E5E2] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#1C1B1A]">Record New Installment</span>
                  {balanceDue > 0 && (
                    <button
                      type="button"
                      onClick={() => setPayAmount(String(balanceDue))}
                      className="text-[11px] font-semibold text-[#1E3A5F] hover:underline cursor-pointer"
                    >
                      Fill Full Balance (₹{balanceDue.toLocaleString('en-IN')})
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs">
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    placeholder="Amount (₹)"
                    value={payAmount}
                    onChange={e => setPayAmount(e.target.value)}
                    className="border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-2 font-mono font-bold text-[#1E3A5F]"
                  />
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={e => setPayDate(e.target.value)}
                    className="border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-2 font-mono"
                  />
                  <select
                    value={payMode}
                    onChange={e => setPayMode(e.target.value as PaymentMode)}
                    className="border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-2 font-semibold"
                  >
                    {PAYMENT_MODES.map(m => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="UTR / Cheque # / Ref"
                    value={payRef}
                    onChange={e => setPayRef(e.target.value)}
                    className="border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-2"
                  />
                  <button
                    type="submit"
                    disabled={savingPay}
                    className="bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-semibold rounded-lg px-3 py-2 cursor-pointer disabled:opacity-50"
                  >
                    {savingPay ? 'Saving...' : '+ Add Payment'}
                  </button>
                </div>
                <input
                  type="text"
                  placeholder="Optional note (e.g., Advance 50%, Token for Tiles, etc.)"
                  value={payNotes}
                  onChange={e => setPayNotes(e.target.value)}
                  className="w-full border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-1.5 text-xs"
                />
              </form>

              <div className="border border-[#E7E5E2] rounded-xl overflow-hidden">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-[#FAFAF9] border-b border-[#E7E5E2] text-[10px] font-bold uppercase text-[#6B6864]">
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Mode &amp; Ref</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Recorded By</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      {isAdmin && <th className="py-2.5 px-3 text-center w-12">Del</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E7E5E2]">
                    {payments.length === 0 ? (
                      <tr>
                        <td colSpan={isAdmin ? 6 : 5} className="py-8 text-center text-[#6B6864]">
                          No payments recorded yet. Add the first installment above.
                        </td>
                      </tr>
                    ) : (
                      payments.map(p => (
                        <tr key={p.id} className="hover:bg-[#FAFAF9]">
                          <td className="py-2.5 px-3 font-mono">{p.paymentDate}</td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-[#1C1B1A]">{p.mode}</div>
                            {(p.referenceNo || p.notes) && (
                              <div className="text-[11px] text-[#6B6864]">
                                {[p.referenceNo, p.notes].filter(Boolean).join(' • ')}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <select
                              value={p.chequeStatus}
                              onChange={e => handleChequeChange(p.id, e.target.value as ChequeStatus)}
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border cursor-pointer ${
                                p.chequeStatus === 'Cleared'
                                  ? 'bg-[#EAF3ED] text-[#2E5E42] border-[#CBE2D4]'
                                  : p.chequeStatus === 'Pending'
                                  ? 'bg-[#FEF3C7] text-[#92400E] border-[#FCD34D]'
                                  : 'bg-[#FDF0F0] text-[#9B1C1C] border-[#F8B4B4]'
                              }`}
                            >
                              <option value="Cleared">Cleared</option>
                              <option value="Pending">Pending</option>
                              <option value="Bounced">Bounced</option>
                            </select>
                          </td>
                          <td className="py-2.5 px-3 text-[#6B6864]">{p.recordedBy || '-'}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-[#1E3A5F]">
                            ₹{p.amount.toLocaleString('en-IN')}
                          </td>
                          {isAdmin && (
                            <td className="py-2.5 px-3 text-center">
                              <button
                                type="button"
                                onClick={() => handleDeletePayment(p.id)}
                                className="p-1 text-[#9A9792] hover:text-red-600 cursor-pointer"
                                title="Delete payment"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
