import { FollowUpChannel, FollowUpEntry, PipelineStatus, Quotation, QuoteVersionRecord } from '../types';
import { getAllQuoteItems, normalizeQuote } from './quoteUtils';

export const FOLLOW_UP_CHANNELS: {
  value: FollowUpChannel;
  label: string;
  badgeClass: string;
}[] = [
  { value: 'Call', label: 'Call', badgeClass: 'bg-sky-50 text-sky-800 border-sky-200' },
  { value: 'WhatsApp', label: 'WhatsApp', badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  { value: 'Showroom Visit', label: 'Showroom Visit', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  { value: 'Site Visit', label: 'Site Visit', badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  { value: 'Architect Meeting', label: 'Architect', badgeClass: 'bg-purple-50 text-purple-800 border-purple-200' },
  { value: 'Email', label: 'Email', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' }
];

export function getChannelBadgeClass(channel: FollowUpChannel): string {
  return FOLLOW_UP_CHANNELS.find(c => c.value === channel)?.badgeClass || 'bg-slate-100 text-slate-700 border-slate-200';
}

/**
 * Returns local calendar date formatted as YYYY-MM-DD.
 */
export function getLocalDateIso(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToLocalIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return getLocalDateIso(d);
}

export function formatShortDate(dateIso?: string): string {
  if (!dateIso) return '-';
  try {
    // Parse YYYY-MM-DD safely in local timezone
    const parts = dateIso.split('-');
    const d = parts.length === 3
      ? new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
      : new Date(dateIso);
    if (isNaN(d.getTime())) return dateIso;
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  } catch {
    return dateIso;
  }
}

export type FollowUpDueState = 'overdue' | 'today' | 'upcoming' | 'none' | 'closed';

export interface FollowUpDueInfo {
  state: FollowUpDueState;
  label: string;
  badgeClass: string;
  daysDiff: number; // negative = overdue, 0 = today, positive = upcoming
}

/**
 * Computes consistent follow-up status pill for quotes across Library, Dashboard, and Editor.
 */
export function getFollowUpDueInfo(
  nextFollowUpDate?: string,
  pipelineStatus?: PipelineStatus,
  archived?: boolean
): FollowUpDueInfo {
  if (archived || pipelineStatus === 'Won' || pipelineStatus === 'Lost') {
    return {
      state: 'closed',
      label: pipelineStatus === 'Won' ? 'Won' : pipelineStatus === 'Lost' ? 'Closed' : 'Archived',
      badgeClass: 'bg-slate-100 text-slate-500 border-slate-200',
      daysDiff: 9999
    };
  }

  if (!nextFollowUpDate || !nextFollowUpDate.trim()) {
    return {
      state: 'none',
      label: 'No date set',
      badgeClass: 'bg-[#FAFAF9] text-[#9A9792] border-[#E7E5E2]',
      daysDiff: 9998
    };
  }

  const todayIso = getLocalDateIso();
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const parts = nextFollowUpDate.trim().split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) {
    return {
      state: 'upcoming',
      label: nextFollowUpDate,
      badgeClass: 'bg-[#EBF1F7] text-[#1E3A5F] border-[#CBDDF0]',
      daysDiff: 1
    };
  }

  const todayMs = Date.UTC(ty, tm - 1, td);
  const targetMs = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  const daysDiff = Math.round((targetMs - todayMs) / (1000 * 60 * 60 * 24));

  if (daysDiff < 0) {
    const overdueDays = Math.abs(daysDiff);
    return {
      state: 'overdue',
      label: overdueDays === 1 ? 'Overdue 1d' : `Overdue ${overdueDays}d`,
      badgeClass: 'bg-[#FDF0F0] text-[#9B1C1C] border-[#F8B4B4]',
      daysDiff
    };
  }

  if (daysDiff === 0) {
    return {
      state: 'today',
      label: 'Due Today',
      badgeClass: 'bg-[#FEF3C7] text-[#92400E] border-[#FCD34D]',
      daysDiff: 0
    };
  }

  if (daysDiff === 1) {
    return {
      state: 'upcoming',
      label: 'Tomorrow',
      badgeClass: 'bg-[#EBF1F7] text-[#1E3A5F] border-[#CBDDF0]',
      daysDiff: 1
    };
  }

  return {
    state: 'upcoming',
    label: formatShortDate(nextFollowUpDate),
    badgeClass: 'bg-[#EBF1F7] text-[#1E3A5F] border-[#CBDDF0]',
    daysDiff
  };
}

/**
 * Creates a normalized FollowUpEntry record from modal payload and author metadata.
 */
export function createFollowUpEntry(
  payload: {
    channel: FollowUpChannel;
    note: string;
    nextFollowUpDate: string;
    newStage?: PipelineStatus;
  },
  author: {
    displayName: string;
    email?: string;
    uid?: string;
  }
): FollowUpEntry {
  return {
    id: `fu_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    createdAt: new Date().toISOString(),
    channel: payload.channel,
    note: payload.note.trim(),
    nextFollowUpDate: payload.nextFollowUpDate,
    loggedBy: author.displayName || 'Team Member',
    loggedByEmail: author.email || '',
    loggedByUid: author.uid || '',
    ...(payload.newStage ? { statusAfter: payload.newStage } : {})
  };
}

/**
 * Normalizes a list of follow-ups sorted newest first.
 */
export function sortFollowUpsNewestFirst(followUps?: FollowUpEntry[]): FollowUpEntry[] {
  if (!Array.isArray(followUps)) return [];
  return [...followUps].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

/**
 * Reconstructs a full Quotation object for any archived QuoteVersionRecord
 * so PDF or Excel exports can be generated for past versions directly.
 */
export function buildQuotationFromVersionRecord(
  baseQuote: Quotation,
  record: QuoteVersionRecord
): Quotation {
  if (record.version === baseQuote.version) {
    return normalizeQuote(baseQuote);
  }

  const sections = record.sectionsSnapshot
    ? JSON.parse(JSON.stringify(record.sectionsSnapshot))
    : record.quoteSnapshot?.sections
      ? JSON.parse(JSON.stringify(record.quoteSnapshot.sections))
      : baseQuote.sections;

  const customer = record.customerSnapshot
    ? JSON.parse(JSON.stringify(record.customerSnapshot))
    : record.quoteSnapshot?.customer
      ? JSON.parse(JSON.stringify(record.quoteSnapshot.customer))
      : baseQuote.customer;

  const reconstructed: Quotation = {
    ...baseQuote,
    version: record.version,
    revisionNote: record.revisionNote || record.notes,
    customer,
    sections,
    items: getAllQuoteItems({ ...baseQuote, sections }),
    defaultDiscountPercent:
      record.defaultDiscountPercent ?? record.quoteSnapshot?.defaultDiscountPercent ?? baseQuote.defaultDiscountPercent,
    extraLumpSumDiscount:
      record.extraLumpSumDiscount ?? record.quoteSnapshot?.extraLumpSumDiscount ?? baseQuote.extraLumpSumDiscount,
    taxRatePercent:
      record.taxRatePercent ?? record.quoteSnapshot?.taxRatePercent ?? baseQuote.taxRatePercent,
    taxType: record.taxType ?? record.quoteSnapshot?.taxType ?? baseQuote.taxType,
    notes: record.notes || record.quoteSnapshot?.notes || baseQuote.notes,
    updatedAt: record.savedAt || baseQuote.updatedAt
  };

  return normalizeQuote(reconstructed);
}
