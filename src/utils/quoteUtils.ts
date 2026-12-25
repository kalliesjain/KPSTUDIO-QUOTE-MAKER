import { Quotation, QuoteSection, QuoteItem, GroheProduct, TileQuoteItem } from '../types';
import { normalizePipelineStatus } from './pipelineUtils';
import { calculateTileItemTotals, createDefaultTileDetails, inferSqftPerBoxFromSize } from './tilePresets';

/**
 * Recursively removes all `undefined` values from an object or array before writing to Firestore.
 * Firestore strictly rejects documents containing `undefined`.
 */
export function sanitizeForFirestore<T>(data: T): T {
  if (data === null || data === undefined) {
    return null as any;
  }
  if (Array.isArray(data)) {
    return data
      .filter(item => item !== undefined)
      .map(item => sanitizeForFirestore(item)) as any;
  }
  if (typeof data === 'object' && data !== null) {
    // If it's a Date or complex object, preserve if needed
    if (data instanceof Date) return data;
    
    const sanitized: Record<string, any> = {};
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        sanitized[key] = sanitizeForFirestore(value);
      }
    }
    return sanitized as T;
  }
  return data;
}

/**
 * Ensures any quotation loaded from localStorage, Firestore, or defaults
 * has a valid `sections` array with at least one bathroom section.
 * Automatically migrates legacy quotes with flat `items`.
 */
export function normalizeQuote(raw: any): Quotation {
  if (!raw) {
    return createDefaultQuotation();
  }

  const isTiles = raw.quoteDivision === 'tiles';

  const quote: Quotation = {
    id: raw.id || `quote_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    quoteDivision: isTiles ? 'tiles' : 'bathware',
    quoteNumber: raw.quoteNumber || (isTiles ? 'KPS/T/DRAFT' : 'KPS/DRAFT'),
    version: raw.version || 1,
    revisionNote: raw.revisionNote || '',
    versionHistory: raw.versionHistory || [],
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString(),
    validityDays: raw.validityDays || 15,
    salesExecutive: typeof raw.salesExecutive === 'string' ? raw.salesExecutive : '',
    userId: raw.userId || '',
    userEmail: raw.userEmail || '',
    customer: {
      name: raw.customer?.name || '',
      phone: raw.customer?.phone || '',
      email: raw.customer?.email || '',
      projectAddress: raw.customer?.projectAddress || '',
      architectName: raw.customer?.architectName || '',
      city: raw.customer?.city || 'Surat'
    },
    sections: [],
    defaultDiscountPercent: raw.defaultDiscountPercent !== undefined ? raw.defaultDiscountPercent : 35,
    segmentDiscounts: raw.segmentDiscounts,
    extraLumpSumDiscount: raw.extraLumpSumDiscount || 0,
    taxRatePercent: raw.taxRatePercent !== undefined ? raw.taxRatePercent : 18,
    taxType: raw.taxType || 'inclusive',
    notes: raw.notes || 'Thank you for visiting KP Studio Surat. We look forward to serving your luxury bathroom requirements.',
    status: raw.status || 'draft',
    pipelineStatus: normalizePipelineStatus(raw.pipelineStatus),
    archived: raw.archived === true || raw.status === 'archived',
    followUps: Array.isArray(raw.followUps) ? raw.followUps : [],
    nextFollowUpDate: raw.nextFollowUpDate || '',
    lastFollowUpAt: raw.lastFollowUpAt || '',
    lastFollowUpNote: raw.lastFollowUpNote || '',
    lastFollowUpBy: raw.lastFollowUpBy || ''
  };

  if (raw.originalQuoteId) {
    quote.originalQuoteId = raw.originalQuoteId;
  }

  // Check if sections already exist and have items
  if (Array.isArray(raw.sections) && raw.sections.length > 0) {
    quote.sections = raw.sections.map((sec: any, idx: number) => ({
      id: sec.id || `sec_${Date.now()}_${idx}`,
      name: (sec.name || `Bathroom ${idx + 1}`).trim(),
      items: Array.isArray(sec.items) ? sec.items.map((it: any) => cleanQuoteItem(it)) : []
    }));
  } else if (Array.isArray(raw.items) && raw.items.length > 0) {
    // Migrate legacy flat items into sections grouped by roomZone
    const zoneMap: Record<string, QuoteItem[]> = {};

    raw.items.forEach((it: any) => {
      const cleaned = cleanQuoteItem(it);
      const zoneName = (cleaned.roomZone || 'Master Bathroom').trim();
      if (!zoneMap[zoneName]) {
        zoneMap[zoneName] = [];
      }
      zoneMap[zoneName].push(cleaned);
    });

    quote.sections = Object.entries(zoneMap).map(([name, items], idx) => ({
      id: `sec_${Date.now()}_${idx}`,
      name: name || `Bathroom ${idx + 1}`,
      items
    }));
  }

  // Normalize Tiles division data if present
  if (isTiles || Array.isArray(raw.tileItems)) {
    quote.tileItems = Array.isArray(raw.tileItems) ? raw.tileItems.map(cleanTileItem) : [];
    const defDetails = createDefaultTileDetails();
    quote.tileDetails = {
      ...defDetails,
      ...(raw.tileDetails || {}),
      extraCharges: Array.isArray(raw.tileDetails?.extraCharges)
        ? raw.tileDetails.extraCharges.map((c: any, idx: number) => ({
            id: c.id || `charge_${idx}`,
            label: String(c.label || 'EXTRA CHARGE'),
            amount: Number(c.amount) || 0
          }))
        : defDetails.extraCharges
    };
  }

  // Ensure there is at least one default section (used by Bathware division)
  if (!quote.sections || quote.sections.length === 0) {
    quote.sections = [
      {
        id: `sec_${Date.now()}_0`,
        name: 'Master Bathroom',
        items: []
      }
    ];
  }

  // Keep legacy items array populated as a flat projection
  quote.items = getAllQuoteItems(quote);

  return quote;
}

function cleanQuoteItem(it: any): QuoteItem {
  const item: QuoteItem = {
    id: it.id || `item_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    product: {
      skuCode: it.product?.skuCode || 'GROHE-ITEM',
      description: it.product?.description || 'GROHE Fitting Item',
      designGroup: it.product?.designGroup || 'Standard',
      priceSegment: it.product?.priceSegment || 'G3',
      mrp: Number(it.product?.mrp) || 0,
      dp: Number(it.product?.dp) || 0,
      status: it.product?.status || 'Active',
      countryOfOrigin: it.product?.countryOfOrigin || 'Germany',
      productType: it.product?.productType || 'Sanitaryware'
    },
    quantity: Math.max(1, parseInt(it.quantity, 10) || 1),
    roomZone: it.roomZone || '',
    notes: it.notes || ''
  };

  if (it.product?.imageUrl) item.product.imageUrl = it.product.imageUrl;
  if (it.product?.productTypeGroup) item.product.productTypeGroup = it.product.productTypeGroup;
  if (it.product?.finish) item.product.finish = it.product.finish;

  if (it.customDiscountPercent !== undefined && it.customDiscountPercent !== null) {
    item.customDiscountPercent = Number(it.customDiscountPercent);
  }
  if (it.unitPriceOverride !== undefined && it.unitPriceOverride !== null) {
    item.unitPriceOverride = Number(it.unitPriceOverride);
  }

  return item;
}

function cleanTileItem(it: any): TileQuoteItem {
  const unit = it.pricingUnit === 'piece' || it.pricingUnit === 'bag' ? it.pricingUnit : 'sqft';
  const size = String(it.size || '').trim();
  const sqftPerBox =
    it.sqftPerBox !== undefined && it.sqftPerBox !== null
      ? Number(it.sqftPerBox) || 0
      : unit === 'sqft'
      ? inferSqftPerBoxFromSize(size) || 32
      : 0;

  return {
    id: it.id || `tile_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    skuCode: it.skuCode ? String(it.skuCode).trim() : undefined,
    designName: it.designName ? String(it.designName).trim() : undefined,
    brand: it.brand ? String(it.brand).trim() : undefined,
    imageUrl: it.imageUrl || undefined,
    finish: String(it.finish || 'POLISH').trim(),
    size,
    areaOfApplication: String(it.areaOfApplication || '').trim(),
    pricingUnit: unit,
    sqftPerBox,
    customSqftLabel: it.customSqftLabel ? String(it.customSqftLabel).trim() : undefined,
    mrp: Number(it.mrp) || 0,
    offerPrice: Number(it.offerPrice) || 0,
    boxesOrQty: Math.max(0, Number(it.boxesOrQty) || 0),
    requiredAreaSqft: it.requiredAreaSqft !== undefined ? Number(it.requiredAreaSqft) || 0 : undefined,
    wastagePercent: it.wastagePercent !== undefined ? Number(it.wastagePercent) || 0 : undefined,
    notes: it.notes ? String(it.notes) : undefined
  };
}

export function createDefaultQuotation(): Quotation {
  return {
    id: `quote_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    quoteNumber: `KPS/${new Date().getFullYear()}/${String(new Date().getMonth() + 1).padStart(2, '0')}/101`,
    version: 1,
    versionHistory: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    validityDays: 15,
    salesExecutive: '',
    customer: {
      name: '',
      phone: '',
      email: '',
      projectAddress: '',
      architectName: '',
      city: 'Surat'
    },
    sections: [
      {
        id: `sec_${Date.now()}_0`,
        name: 'Master Bathroom',
        items: []
      }
    ],
    items: [],
    defaultDiscountPercent: 35,
    extraLumpSumDiscount: 0,
    taxRatePercent: 18,
    taxType: 'inclusive',
    notes: 'Thank you for visiting KP Studio Surat. We look forward to serving your luxury bathroom requirements.',
    status: 'draft',
    pipelineStatus: 'Draft',
    archived: false
  };
}

/**
 * Returns a flat array of all items across all sections in the quote.
 */
export function getAllQuoteItems(quote: Quotation): QuoteItem[] {
  if (!quote.sections || !Array.isArray(quote.sections)) return quote.items || [];
  return quote.sections.flatMap(sec => sec.items || []);
}

/**
 * Returns total quantity count of all items in the quote.
 */
export function getQuoteTotalItemCount(quote: Quotation): number {
  if (quote.quoteDivision === 'tiles') {
    return (quote.tileItems || []).length;
  }
  return getAllQuoteItems(quote).reduce((sum, item) => sum + (item.quantity || 1), 0);
}

/**
 * Calculate totals for a single section.
 */
export interface SectionTotals {
  totalMrp: number;
  totalOffer: number;
  savings: number;
  savingsPercent: string;
  itemCount: number;
  unitsCount: number;
}

export function getEffectiveItemDiscount(
  item: QuoteItem,
  defaultDiscount: number,
  segmentDiscounts?: Record<string, number>
): number {
  if (item.customDiscountPercent !== undefined && item.customDiscountPercent !== null) {
    return item.customDiscountPercent;
  }
  const seg = (item.product?.priceSegment || 'Other').trim().toUpperCase();
  if (segmentDiscounts && segmentDiscounts[seg] !== undefined) {
    return segmentDiscounts[seg];
  }
  return defaultDiscount;
}

export function calculateSectionTotals(
  section: QuoteSection,
  defaultDiscount: number,
  segmentDiscounts?: Record<string, number>
): SectionTotals {
  let totalMrp = 0;
  let totalOffer = 0;
  let unitsCount = 0;

  (section.items || []).forEach(item => {
    const qty = item.quantity || 1;
    const mrp = item.product.mrp || 0;
    const disc = getEffectiveItemDiscount(item, defaultDiscount, segmentDiscounts);
    const unitPrice = item.unitPriceOverride !== undefined ? item.unitPriceOverride : Math.round(mrp * (1 - disc / 100));

    totalMrp += mrp * qty;
    totalOffer += unitPrice * qty;
    unitsCount += qty;
  });

  const savings = totalMrp - totalOffer;
  const savingsPercent = totalMrp > 0 ? ((savings / totalMrp) * 100).toFixed(1) : '0';

  return {
    totalMrp,
    totalOffer,
    savings,
    savingsPercent,
    itemCount: section.items?.length || 0,
    unitsCount
  };
}

/**
 * Calculate grand totals for the entire quotation across all sections.
 */
export interface QuoteGrandTotals {
  totalMrp: number;
  totalGrossOffer: number;
  extraLumpSumDiscount: number;
  finalNetPayable: number;
  totalSavings: number;
  overallSavingsPercent: string;
  totalItemsCount: number;
  totalSectionsCount: number;
}

export function calculateQuoteTotals(quote: Quotation): QuoteGrandTotals {
  if (quote.quoteDivision === 'tiles') {
    const items = quote.tileItems || [];
    if (quote.tileDetails?.quoteMode === 'selection_only') {
      return {
        totalMrp: 0,
        totalGrossOffer: 0,
        extraLumpSumDiscount: 0,
        finalNetPayable: 0,
        totalSavings: 0,
        overallSavingsPercent: '0',
        totalItemsCount: items.length,
        totalSectionsCount: 1
      };
    }
    let totalMrp = 0;
    let totalGrossOffer = 0;
    items.forEach(item => {
      const calc = calculateTileItemTotals(item);
      totalMrp += calc.lineMrp;
      totalGrossOffer += calc.lineTotal;
    });
    const extraChargesSum = (quote.tileDetails?.extraCharges || []).reduce(
      (sum, c) => sum + (Number(c.amount) || 0),
      0
    );
    const extraDiscount = quote.extraLumpSumDiscount || 0;
    const finalNetPayable = Math.max(0, totalGrossOffer + extraChargesSum - extraDiscount);
    const totalSavings = Math.max(0, totalMrp - (totalGrossOffer - extraDiscount));
    const overallSavingsPercent = totalMrp > 0 ? ((totalSavings / totalMrp) * 100).toFixed(1) : '0';

    return {
      totalMrp,
      totalGrossOffer,
      extraLumpSumDiscount: extraDiscount,
      finalNetPayable,
      totalSavings,
      overallSavingsPercent,
      totalItemsCount: items.length,
      totalSectionsCount: 1
    };
  }

  let totalMrp = 0;
  let totalGrossOffer = 0;
  let totalItemsCount = 0;

  (quote.sections || []).forEach(sec => {
    const secTotals = calculateSectionTotals(sec, quote.defaultDiscountPercent, quote.segmentDiscounts);
    totalMrp += secTotals.totalMrp;
    totalGrossOffer += secTotals.totalOffer;
    totalItemsCount += secTotals.unitsCount;
  });

  const extraDiscount = quote.extraLumpSumDiscount || 0;
  const finalNetPayable = Math.max(0, totalGrossOffer - extraDiscount);
  const totalSavings = totalMrp - finalNetPayable;
  const overallSavingsPercent = totalMrp > 0 ? ((totalSavings / totalMrp) * 100).toFixed(1) : '0';

  return {
    totalMrp,
    totalGrossOffer,
    extraLumpSumDiscount: extraDiscount,
    finalNetPayable,
    totalSavings,
    overallSavingsPercent,
    totalItemsCount,
    totalSectionsCount: quote.sections?.length || 0
  };
}

/**
 * Helper to add a new bathroom section.
 */
export function addQuoteSection(quote: Quotation, sectionName?: string): Quotation {
  const existingNames = (quote.sections || []).map(s => s.name.toLowerCase());
  let newName = sectionName?.trim();

  if (!newName) {
    const count = (quote.sections?.length || 0) + 1;
    const presets = [
      'Master Bathroom',
      'Guest Bathroom',
      'Kids Bathroom',
      'Powder Room',
      'Parent Bathroom',
      'Common Bathroom',
      'Living Area Bathroom',
      'Kitchen & Utility'
    ];
    newName = presets.find(p => !existingNames.includes(p.toLowerCase())) || `Bathroom ${count}`;
  }

  const newSection: QuoteSection = {
    id: `sec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    name: newName,
    items: []
  };

  const updatedSections = [...(quote.sections || []), newSection];
  const updatedQuote: Quotation = {
    ...quote,
    sections: updatedSections,
    items: updatedSections.flatMap(s => s.items),
    updatedAt: new Date().toISOString()
  };

  return updatedQuote;
}

/**
 * Helper to delete a section.
 */
export function removeQuoteSection(quote: Quotation, sectionId: string): Quotation {
  if ((quote.sections || []).length <= 1) {
    // Keep at least one section with empty items
    const updatedSections: QuoteSection[] = [
      {
        id: `sec_${Date.now()}_0`,
        name: 'Master Bathroom',
        items: []
      }
    ];
    return {
      ...quote,
      sections: updatedSections,
      items: [],
      updatedAt: new Date().toISOString()
    };
  }

  const updatedSections = quote.sections.filter(s => s.id !== sectionId);
  return {
    ...quote,
    sections: updatedSections,
    items: updatedSections.flatMap(s => s.items),
    updatedAt: new Date().toISOString()
  };
}

/**
 * Helper to rename a section.
 */
export function renameQuoteSection(quote: Quotation, sectionId: string, newName: string): Quotation {
  const updatedSections = (quote.sections || []).map(sec => 
    sec.id === sectionId ? { ...sec, name: newName } : sec
  );
  return {
    ...quote,
    sections: updatedSections,
    items: updatedSections.flatMap(s => s.items),
    updatedAt: new Date().toISOString()
  };
}

/**
 * Helper to duplicate an existing section with all its fittings.
 */
export function duplicateQuoteSection(quote: Quotation, sectionId: string): Quotation {
  const target = quote.sections.find(s => s.id === sectionId);
  if (!target) return quote;

  const clonedSection: QuoteSection = {
    id: `sec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    name: `${target.name} (Copy)`,
    items: target.items.map(it => ({
      ...it,
      id: `item_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      product: { ...it.product }
    }))
  };

  const targetIndex = quote.sections.findIndex(s => s.id === sectionId);
  const updatedSections = [...quote.sections];
  updatedSections.splice(targetIndex + 1, 0, clonedSection);

  return {
    ...quote,
    sections: updatedSections,
    items: updatedSections.flatMap(s => s.items),
    updatedAt: new Date().toISOString()
  };
}

/**
 * Move section order up or down.
 */
export function reorderSection(quote: Quotation, fromIndex: number, toIndex: number): Quotation {
  if (toIndex < 0 || toIndex >= quote.sections.length || fromIndex === toIndex) return quote;
  const sections = [...quote.sections];
  const [moved] = sections.splice(fromIndex, 1);
  sections.splice(toIndex, 0, moved);

  return {
    ...quote,
    sections,
    items: sections.flatMap(s => s.items),
    updatedAt: new Date().toISOString()
  };
}

/**
 * Reorder line item inside a section (Move Up or Down).
 */
export function reorderItemInSection(quote: Quotation, sectionId: string, fromIndex: number, toIndex: number): Quotation {
  const updatedSections = (quote.sections || []).map(sec => {
    if (sec.id !== sectionId) return sec;
    if (toIndex < 0 || toIndex >= sec.items.length || fromIndex === toIndex) return sec;

    const items = [...sec.items];
    const [moved] = items.splice(fromIndex, 1);
    items.splice(toIndex, 0, moved);

    return {
      ...sec,
      items
    };
  });

  return {
    ...quote,
    sections: updatedSections,
    items: updatedSections.flatMap(s => s.items),
    updatedAt: new Date().toISOString()
  };
}

/**
 * Move a line item from one bathroom section to another.
 */
export function moveItemToSection(quote: Quotation, itemId: string, targetSectionId: string): Quotation {
  let itemToMove: QuoteItem | null = null;

  // Find and remove from source
  const sectionsWithoutItem = quote.sections.map(sec => {
    const item = sec.items.find(i => i.id === itemId);
    if (item) {
      itemToMove = { ...item };
      return {
        ...sec,
        items: sec.items.filter(i => i.id !== itemId)
      };
    }
    return sec;
  });

  if (!itemToMove) return quote;

  // Add to target
  const updatedSections = sectionsWithoutItem.map(sec => {
    if (sec.id === targetSectionId) {
      return {
        ...sec,
        items: [...sec.items, itemToMove!]
      };
    }
    return sec;
  });

  return {
    ...quote,
    sections: updatedSections,
    items: updatedSections.flatMap(s => s.items),
    updatedAt: new Date().toISOString()
  };
}
