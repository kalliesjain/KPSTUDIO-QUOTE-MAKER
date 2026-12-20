import { Quotation, SavedQuoteSummary, ShowroomInfo, QuoteVersionRecord, FollowUpEntry, PipelineStatus, QuoteDivision } from '../types';
import { normalizeQuote, calculateQuoteTotals, getAllQuoteItems } from '../utils/quoteUtils';
import { loadCustomLogosFromStorage, CUSTOM_LOGOS_STORAGE_KEY } from './templateLogos';
import { DEFAULT_TILE_TECHNICAL_SPECS, DEFAULT_TILE_TERMS, createDefaultTileDetails } from '../utils/tilePresets';


const QUOTES_STORAGE_KEY = 'kp_studio_saved_quotes_v1';
const DRAFT_QUOTE_KEY = 'kp_studio_draft_quote_v1';
const DRAFT_TILES_QUOTE_KEY = 'kp_studio_draft_tiles_quote_v1';
const SHOWROOM_INFO_KEY = 'kp_studio_showroom_info_v1';
const QUOTE_COUNTER_KEY = 'kp_studio_quote_counter_v1';
const TILES_QUOTE_COUNTER_KEY = 'kp_studio_tiles_quote_counter_v1';

/**
 * Safely writes to localStorage, automatically catching QuotaExceededError
 * and purging non-essential temporary caches if space is low.
 */
export function safeLocalStorageSet(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e: any) {
    if (e?.name === 'QuotaExceededError' || e?.code === 22 || e?.code === 1014) {
      console.warn(`[Storage Quota] Quota exceeded when writing ${key}. Purging non-essential caches.`);
      try {
        localStorage.removeItem('kp_studio_sku_photos_cache_v2');
        localStorage.removeItem('kp_studio_cached_cloud_quotes_v1');
      } catch (_) {}

      try {
        localStorage.setItem(key, value);
        return true;
      } catch (retryErr) {
        console.error(`[Storage Quota] Failed to write ${key} after cache purge`, retryErr);
        return false;
      }
    }
    console.error(`Failed to write ${key} to localStorage:`, e);
    return false;
  }
}

export const DEFAULT_SHOWROOM_INFO: ShowroomInfo = {
  name: "KP Studio",
  tagline: "Exclusive GROHE & LIXIL Luxury Bathware Experience Center",
  address: "B1,2 Rotliwala Compound, Near Komal Circle, Bamroli Road",
  city: "Surat, Gujarat - 392410",
  phone: "+91 98251 12345 / 0261-2254321",
  email: "sales@kpstudio.in",
  gstin: "24AAAFK1234A1Z2",
  termsAndConditions: [
    "Prices quoted above are subject to revision if order is delayed beyond validity period.",
    "Delivery timeline: 2-5 working days for ready stock; 3-4 weeks for imported/special order items.",
    "Payment terms: 50% advance along with confirmed order, balance prior to dispatch.",
    "Goods once sold will not be taken back or exchanged unless damaged in transit.",
    "Warranty is strictly per GROHE India standard brand policy."
  ],
  tileTechnicalSpecs: [...DEFAULT_TILE_TECHNICAL_SPECS],
  tileTermsAndConditions: [...DEFAULT_TILE_TERMS]
};

export function getShowroomInfo(): ShowroomInfo {
  try {
    const data = localStorage.getItem(SHOWROOM_INFO_KEY);
    const parsed = data ? JSON.parse(data) : {};
    const customLogos = {
      ...loadCustomLogosFromStorage(),
      ...(parsed.customLogos || {})
    };
    return {
      ...DEFAULT_SHOWROOM_INFO,
      ...parsed,
      customLogos
    };
  } catch (e) {
    console.error("Failed to load showroom info", e);
  }
  return {
    ...DEFAULT_SHOWROOM_INFO,
    customLogos: loadCustomLogosFromStorage()
  };
}

export function saveShowroomInfo(info: ShowroomInfo): void {
  if (info.customLogos) {
    safeLocalStorageSet(CUSTOM_LOGOS_STORAGE_KEY, JSON.stringify(info.customLogos));
  }
  safeLocalStorageSet(SHOWROOM_INFO_KEY, JSON.stringify(info));
}

export function generateNextQuoteNumber(division: QuoteDivision = 'bathware'): string {
  const key = division === 'tiles' ? TILES_QUOTE_COUNTER_KEY : QUOTE_COUNTER_KEY;
  let counter = 101;
  try {
    const stored = localStorage.getItem(key);
    if (stored) counter = parseInt(stored, 10) + 1;
  } catch (e) {
    console.error("Counter read error", e);
  }
  safeLocalStorageSet(key, counter.toString());

  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return division === 'tiles' ? `KPS/T/${year}/${month}/${counter}` : `KPS/${year}/${month}/${counter}`;
}

export function createNewQuotation(salesExec: string = "", division: QuoteDivision = 'bathware'): Quotation {
  const isTiles = division === 'tiles';
  return {
    id: `quote_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    quoteDivision: division,
    quoteNumber: generateNextQuoteNumber(division),
    version: 1,
    versionHistory: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    validityDays: 15,
    salesExecutive: salesExec || "",
    customer: {
      name: "",
      phone: "",
      email: "",
      projectAddress: "",
      architectName: "",
      city: "Surat"
    },
    sections: [
      {
        id: `sec_${Date.now()}_0`,
        name: "Master Bathroom",
        items: []
      }
    ],
    items: [],
    ...(isTiles
      ? {
          tileItems: [],
          tileDetails: createDefaultTileDetails()
        }
      : {}),
    defaultDiscountPercent: isTiles ? 0 : 35,
    extraLumpSumDiscount: 0,
    taxRatePercent: 18,
    taxType: 'inclusive',
    notes: isTiles
      ? "Thank you for visiting KP Studio Surat. Tiles & Surfaces Selection Sheet."
      : "Thank you for visiting KP Studio Surat. We look forward to serving your luxury bathroom requirements.",
    status: 'draft',
    pipelineStatus: 'Draft',
    archived: false
  };
}

export function createQuoteRevision(
  parentQuote: Quotation,
  authorName?: string,
  authorEmail?: string,
  revisionNote?: string
): Quotation {
  const norm = normalizeQuote(parentQuote);
  const currentVersion = norm.version || 1;
  const newVersionNumber = currentVersion + 1;
  const totals = calculateQuoteTotals(norm);

  const resolvedSavedBy = authorName?.trim() || norm.salesExecutive?.trim() || '';

  // Store one clean sectionsSnapshot (omitting redundant itemsSnapshot & quoteSnapshot to keep docs slim)
  const snapshot: QuoteVersionRecord = {
    version: currentVersion,
    savedAt: new Date().toISOString(),
    savedBy: resolvedSavedBy,
    savedByEmail: authorEmail || norm.userEmail || '',
    totalAmount: Math.round(totals.finalNetPayable),
    totalMrp: Math.round(totals.totalMrp),
    totalSavings: Math.round(totals.totalSavings),
    overallSavingsPercent: totals.overallSavingsPercent,
    itemCount: totals.totalItemsCount,
    notes: norm.notes || `Version ${currentVersion} snapshot`,
    revisionNote: norm.revisionNote || '',
    customerSnapshot: JSON.parse(JSON.stringify(norm.customer)),
    sectionsSnapshot: JSON.parse(JSON.stringify(norm.sections || [])),
    ...(norm.quoteDivision === 'tiles'
      ? {
          tileItemsSnapshot: JSON.parse(JSON.stringify(norm.tileItems || [])),
          tileDetailsSnapshot: norm.tileDetails ? JSON.parse(JSON.stringify(norm.tileDetails)) : undefined
        }
      : {}),
    defaultDiscountPercent: norm.defaultDiscountPercent,
    extraLumpSumDiscount: norm.extraLumpSumDiscount,
    taxRatePercent: norm.taxRatePercent,
    taxType: norm.taxType
  };

  const history = norm.versionHistory ? [...norm.versionHistory] : [];
  const existingIdx = history.findIndex(h => h.version === currentVersion);
  if (existingIdx >= 0) {
    history[existingIdx] = snapshot;
  } else {
    history.push(snapshot);
  }

  return {
    ...JSON.parse(JSON.stringify(norm)),
    version: newVersionNumber,
    revisionNote: revisionNote?.trim() || '',
    versionHistory: history,
    salesExecutive: resolvedSavedBy || norm.salesExecutive || '',
    updatedAt: new Date().toISOString(),
    notes: norm.notes ? `${norm.notes}` : `Revised quote (v${newVersionNumber})`
  };
}

export function restoreQuoteVersion(
  currentQuote: Quotation, 
  targetVersionRecord: QuoteVersionRecord, 
  authorName?: string, 
  authorEmail?: string
): Quotation {
  const norm = normalizeQuote(currentQuote);
  const currentVersion = norm.version || 1;
  const totals = calculateQuoteTotals(norm);
  const resolvedSavedBy = authorName?.trim() || norm.salesExecutive?.trim() || '';

  // 1. First, snapshot current active state before restoring so NOTHING is lost
  const currentSnapshot: QuoteVersionRecord = {
    version: currentVersion,
    savedAt: new Date().toISOString(),
    savedBy: resolvedSavedBy,
    savedByEmail: authorEmail || norm.userEmail || '',
    totalAmount: Math.round(totals.finalNetPayable),
    totalMrp: Math.round(totals.totalMrp),
    totalSavings: Math.round(totals.totalSavings),
    overallSavingsPercent: totals.overallSavingsPercent,
    itemCount: totals.totalItemsCount,
    notes: norm.notes || `Version ${currentVersion} snapshot before restore`,
    revisionNote: norm.revisionNote || '',
    customerSnapshot: JSON.parse(JSON.stringify(norm.customer)),
    sectionsSnapshot: JSON.parse(JSON.stringify(norm.sections || [])),
    ...(norm.quoteDivision === 'tiles'
      ? {
          tileItemsSnapshot: JSON.parse(JSON.stringify(norm.tileItems || [])),
          tileDetailsSnapshot: norm.tileDetails ? JSON.parse(JSON.stringify(norm.tileDetails)) : undefined
        }
      : {}),
    defaultDiscountPercent: norm.defaultDiscountPercent,
    extraLumpSumDiscount: norm.extraLumpSumDiscount,
    taxRatePercent: norm.taxRatePercent,
    taxType: norm.taxType
  };

  const history = norm.versionHistory ? [...norm.versionHistory] : [];
  const existingIdx = history.findIndex(h => h.version === currentVersion);
  if (existingIdx >= 0) {
    history[existingIdx] = currentSnapshot;
  } else {
    history.push(currentSnapshot);
  }

  // Ensure target version is also in history
  if (!history.some(h => h.version === targetVersionRecord.version)) {
    history.push(targetVersionRecord);
  }

  // Calculate next revision number
  const maxVersion = history.reduce((max, h) => Math.max(max, h.version), currentVersion);
  const newRestoredVersion = maxVersion + 1;

  // Restore snapshot data
  const restoredSections = targetVersionRecord.sectionsSnapshot 
    ? JSON.parse(JSON.stringify(targetVersionRecord.sectionsSnapshot))
    : (targetVersionRecord.quoteSnapshot?.sections 
        ? JSON.parse(JSON.stringify(targetVersionRecord.quoteSnapshot.sections))
        : norm.sections);

  const restoredCustomer = targetVersionRecord.customerSnapshot
    ? JSON.parse(JSON.stringify(targetVersionRecord.customerSnapshot))
    : (targetVersionRecord.quoteSnapshot?.customer
        ? JSON.parse(JSON.stringify(targetVersionRecord.quoteSnapshot.customer))
        : norm.customer);

  const restoredDefaultDiscount = targetVersionRecord.defaultDiscountPercent ?? targetVersionRecord.quoteSnapshot?.defaultDiscountPercent ?? norm.defaultDiscountPercent;
  const restoredExtraLumpSum = targetVersionRecord.extraLumpSumDiscount ?? targetVersionRecord.quoteSnapshot?.extraLumpSumDiscount ?? norm.extraLumpSumDiscount;
  const restoredTaxRate = targetVersionRecord.taxRatePercent ?? targetVersionRecord.quoteSnapshot?.taxRatePercent ?? norm.taxRatePercent;
  const restoredTaxType = targetVersionRecord.taxType ?? targetVersionRecord.quoteSnapshot?.taxType ?? norm.taxType;
  const restoredNotes = targetVersionRecord.notes || targetVersionRecord.quoteSnapshot?.notes || `Restored from v${targetVersionRecord.version}`;

  const restoredQuote: Quotation = {
    ...norm,
    version: newRestoredVersion,
    versionHistory: history,
    customer: restoredCustomer,
    sections: restoredSections,
    ...(targetVersionRecord.tileItemsSnapshot
      ? { tileItems: JSON.parse(JSON.stringify(targetVersionRecord.tileItemsSnapshot)) }
      : {}),
    ...(targetVersionRecord.tileDetailsSnapshot
      ? { tileDetails: JSON.parse(JSON.stringify(targetVersionRecord.tileDetailsSnapshot)) }
      : {}),
    items: getAllQuoteItems({ ...norm, sections: restoredSections }),
    defaultDiscountPercent: restoredDefaultDiscount,
    extraLumpSumDiscount: restoredExtraLumpSum,
    taxRatePercent: restoredTaxRate,
    taxType: restoredTaxType,
    notes: restoredNotes,
    updatedAt: new Date().toISOString()
  };

  return normalizeQuote(restoredQuote);
}

export const SAMPLE_MULTI_BATHROOM_QUOTE: Quotation = {
  id: "quote_sample_master_grohe",
  quoteNumber: "KPS/2026/09/101",
  version: 1,
  versionHistory: [],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  validityDays: 15,
  salesExecutive: "Kallie Shah",
  customer: {
    name: "Mr. Rajesh Patel",
    phone: "+91 98250 88990",
    email: "rajesh.patel@example.com",
    projectAddress: "Plot 42, Green Valley Bungalows, City Light",
    architectName: "Studio Design Associates",
    city: "Surat"
  },
  sections: [
    {
      id: "sec_sample_1",
      name: "Master Bathroom",
      items: [
        {
          id: "it_1",
          product: {
            skuCode: "23322001",
            description: "GROHE Eurosmart Basin Mixer 1/2 inch M-Size with Pop-up Waste, Chrome finish",
            designGroup: "Eurosmart",
            priceSegment: "G2",
            mrp: 8450,
            dp: 5493,
            finish: "Chrome",
            status: "Active",
            countryOfOrigin: "Thailand"
          },
          quantity: 2,
          roomZone: "Master Bathroom"
        },
        {
          id: "it_2",
          product: {
            skuCode: "26075000",
            description: "Euphoria SmartControl 260 Shower System with Thermostatic Mixer, 3 Spray Zones",
            designGroup: "Euphoria SmartControl",
            priceSegment: "G4",
            mrp: 64900,
            dp: 42185,
            finish: "Chrome",
            status: "Active",
            countryOfOrigin: "Germany"
          },
          quantity: 1,
          roomZone: "Master Bathroom"
        },
        {
          id: "it_3",
          product: {
            skuCode: "19380000",
            description: "Essence Single-Lever Concealed Bath/Shower Mixer Final Installation Set",
            designGroup: "Essence",
            priceSegment: "G3",
            mrp: 14200,
            dp: 9230,
            finish: "Chrome",
            status: "Active",
            countryOfOrigin: "Germany"
          },
          quantity: 1,
          roomZone: "Master Bathroom"
        },
        {
          id: "it_4",
          product: {
            skuCode: "39423000",
            description: "Bau Ceramic Wall-Hung WC Rimless with Soft-Close Slim Seat & Cover",
            designGroup: "Bau Ceramic",
            priceSegment: "G2",
            mrp: 18900,
            dp: 12285,
            finish: "Alpine White",
            status: "Active",
            countryOfOrigin: "Vietnam"
          },
          quantity: 1,
          roomZone: "Master Bathroom"
        }
      ]
    },
    {
      id: "sec_sample_2",
      name: "Guest Bathroom",
      items: [
        {
          id: "it_5",
          product: {
            skuCode: "23132000",
            description: "Eurocube Single-Lever Basin Mixer S-Size with Smooth Body, Starlight Chrome",
            designGroup: "Eurocube",
            priceSegment: "G3",
            mrp: 11200,
            dp: 7280,
            finish: "Chrome",
            status: "Active",
            countryOfOrigin: "Thailand"
          },
          quantity: 1,
          roomZone: "Guest Bathroom"
        },
        {
          id: "it_6",
          product: {
            skuCode: "27389000",
            description: "New Tempesta 100 Hand Shower Set 2 Sprays with Wall Holder and Hose 1250mm",
            designGroup: "Tempesta",
            priceSegment: "G2",
            mrp: 3850,
            dp: 2503,
            finish: "Chrome",
            status: "Active",
            countryOfOrigin: "Germany"
          },
          quantity: 1,
          roomZone: "Guest Bathroom"
        },
        {
          id: "it_7",
          product: {
            skuCode: "38732000",
            description: "Arena Cosmopolitan Flush Plate Dual Flush, Horizontal/Vertical Mount, Chrome",
            designGroup: "Arena Cosmopolitan",
            priceSegment: "G2",
            mrp: 2950,
            dp: 1918,
            finish: "Chrome",
            status: "Active",
            countryOfOrigin: "Germany"
          },
          quantity: 1,
          roomZone: "Guest Bathroom"
        }
      ]
    }
  ],
  items: [],
  defaultDiscountPercent: 35,
  extraLumpSumDiscount: 0,
  taxRatePercent: 18,
  taxType: "inclusive",
  notes: "Master Bathroom & Guest Bathroom luxury GROHE selection sheet quotation matching KP Studio 3-year master template.",
  status: "confirmed",
  pipelineStatus: "Won",
  archived: false
};

export function getSavedQuotes(): SavedQuoteSummary[] {
  try {
    const data = typeof window !== 'undefined' ? localStorage.getItem(QUOTES_STORAGE_KEY) : null;
    let fullQuotes: any[] = data ? JSON.parse(data) : [];

    // If storage is empty, seed with the 2-bathroom sample quote
    if (fullQuotes.length === 0) {
      fullQuotes = [SAMPLE_MULTI_BATHROOM_QUOTE];
      if (typeof window !== 'undefined') {
        safeLocalStorageSet(QUOTES_STORAGE_KEY, JSON.stringify(fullQuotes));
      }
    }

    return fullQuotes.map(raw => {
      const q = normalizeQuote(raw);
      const totals = calculateQuoteTotals(q);
      const historyCount = (q.versionHistory?.length || 0) + 1;

      return {
        id: q.id,
        quoteDivision: q.quoteDivision || 'bathware',
        quoteNumber: q.quoteNumber,
        version: q.version || 1,
        revisionNote: q.revisionNote || '',
        totalVersions: historyCount,
        customerName: q.customer.name || 'Unnamed Customer',
        customerPhone: q.customer.phone || '-',
        architectName: q.customer.architectName || '',
        projectAddress: q.customer.projectAddress || '',
        totalAmount: Math.round(totals.finalNetPayable),
        totalMrp: Math.round(totals.totalMrp),
        itemCount: totals.totalItemsCount,
        createdAt: q.createdAt,
        updatedAt: q.updatedAt || q.createdAt,
        salesExecutive: q.salesExecutive,
        status: q.status,
        pipelineStatus: q.pipelineStatus || 'Draft',
        archived: q.archived === true || q.status === 'archived',
        versionHistory: q.versionHistory || [],
        followUps: q.followUps || [],
        nextFollowUpDate: q.nextFollowUpDate || '',
        lastFollowUpAt: q.lastFollowUpAt || '',
        lastFollowUpNote: q.lastFollowUpNote || '',
        lastFollowUpBy: q.lastFollowUpBy || ''
      };
    }).sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
  } catch (e) {
    console.error("Error loading saved quotes", e);
    return [];
  }
}

export function archiveQuotation(id: string, isArchived: boolean = true): void {
  try {
    const data = localStorage.getItem(QUOTES_STORAGE_KEY);
    if (!data) return;
    let quotes: any[] = JSON.parse(data);
    const index = quotes.findIndex(q => q.id === id);
    if (index >= 0) {
      quotes[index] = {
        ...quotes[index],
        archived: isArchived,
        status: isArchived ? 'archived' : (quotes[index].status === 'archived' ? 'draft' : quotes[index].status),
        updatedAt: new Date().toISOString()
      };
      safeLocalStorageSet(QUOTES_STORAGE_KEY, JSON.stringify(quotes));
    }
  } catch (e) {
    console.error("Error archiving quotation", e);
  }
}

export function updateQuotationPipelineStatus(id: string, pipelineStatus: import('../types').PipelineStatus): void {
  try {
    const data = localStorage.getItem(QUOTES_STORAGE_KEY);
    if (!data) return;
    let quotes: any[] = JSON.parse(data);
    const index = quotes.findIndex(q => q.id === id);
    if (index >= 0) {
      quotes[index] = {
        ...quotes[index],
        pipelineStatus,
        updatedAt: new Date().toISOString()
      };
      safeLocalStorageSet(QUOTES_STORAGE_KEY, JSON.stringify(quotes));
    }
  } catch (e) {
    console.error("Error updating quotation pipeline status", e);
  }
}

export function addFollowUpToQuotationLocal(
  id: string,
  entry: FollowUpEntry,
  pipelineStatus?: PipelineStatus
): void {
  try {
    const data = localStorage.getItem(QUOTES_STORAGE_KEY);
    if (!data) return;
    const quotes: any[] = JSON.parse(data);
    const index = quotes.findIndex(q => q.id === id);
    if (index >= 0) {
      const existingFollowUps: FollowUpEntry[] = Array.isArray(quotes[index].followUps)
        ? quotes[index].followUps
        : [];
      const updatedFollowUps = [entry, ...existingFollowUps];
      quotes[index] = {
        ...quotes[index],
        followUps: updatedFollowUps,
        nextFollowUpDate:
          entry.nextFollowUpDate !== undefined
            ? entry.nextFollowUpDate
            : (quotes[index].nextFollowUpDate || ''),
        lastFollowUpAt: entry.createdAt,
        lastFollowUpNote: entry.note,
        lastFollowUpBy: entry.loggedBy,
        ...(pipelineStatus ? { pipelineStatus } : {}),
        updatedAt: new Date().toISOString()
      };
      safeLocalStorageSet(QUOTES_STORAGE_KEY, JSON.stringify(quotes));
    }
  } catch (e) {
    console.error("Error saving follow-up locally", e);
  }
}

export function saveQuotation(
  quote: Quotation, 
  createNewVersion: boolean = false,
  authorName?: string,
  authorEmail?: string,
  revisionNote?: string
): Quotation {
  try {
    const data = localStorage.getItem(QUOTES_STORAGE_KEY);
    let quotes: any[] = data ? JSON.parse(data) : [];
    const index = quotes.findIndex(q => q.id === quote.id);

    let finalQuote = normalizeQuote(quote);
    const resolvedAuthorName = authorName?.trim() || finalQuote.salesExecutive?.trim() || '';

    if (createNewVersion && index >= 0) {
      finalQuote = createQuoteRevision(finalQuote, resolvedAuthorName, authorEmail, revisionNote);
    } else {
      finalQuote.updatedAt = new Date().toISOString();
      if (!finalQuote.version) finalQuote.version = 1;
    }

    if (resolvedAuthorName && (!finalQuote.salesExecutive || finalQuote.salesExecutive === 'Showroom Manager' || finalQuote.salesExecutive === 'Showroom Executive')) {
      finalQuote.salesExecutive = resolvedAuthorName;
    }

    if (index >= 0) {
      quotes[index] = finalQuote;
    } else {
      quotes.unshift(finalQuote);
    }

    safeLocalStorageSet(QUOTES_STORAGE_KEY, JSON.stringify(quotes));
    return finalQuote;
  } catch (e) {
    console.error("Error saving quotation", e);
    return quote;
  }
}

export function loadFullQuotation(id: string): Quotation | null {
  try {
    if (id === SAMPLE_MULTI_BATHROOM_QUOTE.id) {
      return normalizeQuote(SAMPLE_MULTI_BATHROOM_QUOTE);
    }
    const data = typeof window !== 'undefined' ? localStorage.getItem(QUOTES_STORAGE_KEY) : null;
    if (!data) return id === SAMPLE_MULTI_BATHROOM_QUOTE.id ? normalizeQuote(SAMPLE_MULTI_BATHROOM_QUOTE) : null;
    const quotes: any[] = JSON.parse(data);
    const found = quotes.find(q => q.id === id);
    if (found) return normalizeQuote(found);
    if (id === SAMPLE_MULTI_BATHROOM_QUOTE.id) return normalizeQuote(SAMPLE_MULTI_BATHROOM_QUOTE);
    return null;
  } catch (e) {
    console.error("Error loading full quote", e);
    return null;
  }
}

export function deleteQuotation(id: string): void {
  try {
    const data = localStorage.getItem(QUOTES_STORAGE_KEY);
    if (!data) return;
    let quotes: any[] = JSON.parse(data);
    quotes = quotes.filter(q => q.id !== id);
    safeLocalStorageSet(QUOTES_STORAGE_KEY, JSON.stringify(quotes));
  } catch (e) {
    console.error("Error deleting quotation", e);
  }
}

export function getDraftQuote(): Quotation {
  try {
    const data = typeof window !== 'undefined' ? localStorage.getItem(DRAFT_QUOTE_KEY) : null;
    if (data) {
      return normalizeQuote(JSON.parse(data));
    }
  } catch (e) {
    console.error("Error loading draft", e);
  }
  return normalizeQuote(SAMPLE_MULTI_BATHROOM_QUOTE);
}

export function saveDraftQuote(quote: Quotation): void {
  try {
    safeLocalStorageSet(DRAFT_QUOTE_KEY, JSON.stringify(normalizeQuote(quote)));
  } catch (e) {
    console.error("Error saving draft", e);
  }
}

export function getDraftTilesQuote(): Quotation {
  try {
    const data = typeof window !== 'undefined' ? localStorage.getItem(DRAFT_TILES_QUOTE_KEY) : null;
    if (data) {
      return normalizeQuote({ ...JSON.parse(data), quoteDivision: 'tiles' });
    }
  } catch (e) {
    console.error("Error loading tiles draft", e);
  }
  return createNewQuotation("", 'tiles');
}

export function saveDraftTilesQuote(quote: Quotation): void {
  try {
    safeLocalStorageSet(
      DRAFT_TILES_QUOTE_KEY,
      JSON.stringify(normalizeQuote({ ...quote, quoteDivision: 'tiles' }))
    );
  } catch (e) {
    console.error("Error saving tiles draft", e);
  }
}
