import { GroheProduct } from '../types';
import { normalizeCode } from './productSearch';

export interface ProductSanitizeResult {
  clean: GroheProduct | null;
  wasCorrupted: boolean;
  reason?: string;
}

/**
 * Validates and sanitizes a Grohe product record.
 * Detects unparsed CSV text blobs, placeholder stub rows, and malformed fields.
 * 
 * Strict Data Integrity Rule:
 * - We NEVER invent, guess, or fabricate SKU codes or product descriptions.
 * - If a corrupted CSV fragment is missing its SKU code or product description,
 *   it is marked unrecoverable (clean: null) so it can be safely removed/deleted.
 */
export function sanitizeProductRecord(item: GroheProduct): ProductSanitizeResult {
  if (!item || typeof item !== 'object') {
    return { clean: null, wasCorrupted: true, reason: 'Null or invalid product object' };
  }

  const rawSku = String(item.skuCode || '').trim();
  const rawDesc = String(item.description || '').trim();
  const rawGroup = String(item.designGroup || '').trim();
  const rawType = String(item.productType || '').trim();

  // 1. Detect dummy placeholder items from old "+ Add Fitting" stub button (e.g. ITEM-1, ITEM-2)
  if (
    (/^ITEM-\d+$/i.test(rawSku) && /Fitting \/ Accessory/i.test(rawDesc)) ||
    (rawSku.toUpperCase().startsWith('ITEM-')) ||
    (rawDesc.toLowerCase().includes('fitting / accessory item'))
  ) {
    return { clean: null, wasCorrupted: true, reason: 'Placeholder dummy item from legacy "+ Add Fitting" button' };
  }

  // 2. Detect corrupted CSV blobs (e.g. ",Selection,G5,Direct Dealer,32010,14100.9,Active,-,Accessories,Accessories")
  const hasRawCsvTokens = 
    rawDesc.includes(',Selection,') || 
    rawDesc.includes(',G5,') ||
    rawDesc.includes(',G4,') ||
    rawDesc.includes(',G3,') ||
    rawDesc.includes(',G2,') ||
    rawDesc.includes(',G7,') ||
    rawDesc.includes(',Direct Dealer,') ||
    rawDesc.startsWith('GROHE Item ,') ||
    rawDesc.includes(',Active,') ||
    rawDesc.includes(',Accessories,') ||
    rawSku.includes(',') ||
    rawSku.startsWith('_Selection') ||
    rawSku.startsWith(',Selection') ||
    rawSku === '32010000' || // Remove any previously fabricated artifact
    rawSku === '32010' ||    // 32010 was an MRP value, not a SKU
    rawGroup.split(',').length >= 3 ||
    rawGroup.includes(',Direct Dealer,') ||
    rawGroup.includes(',Active,') ||
    rawType.split(',').length >= 3 ||
    (rawDesc.split(',').length >= 4 && (rawDesc.includes('Active') || rawDesc.includes('Dealer') || rawDesc.includes('Selection')));

  if (hasRawCsvTokens) {
    // If the SKU is missing, starts with comma/underscore, or was an MRP value (like 32010),
    // and there is no legitimate SKU code, this record is an orphaned fragment and MUST be deleted.
    const cleanSkuCandidate = rawSku.replace(/^[,_\s]+/, '').replace(/[,_\s]+$/, '').trim();
    
    // Check if there is a real, valid SKU (at least 6 alphanumeric characters without commas or CSV keywords)
    const isValidSku = cleanSkuCandidate && 
      /^[a-zA-Z0-9]{6,12}$/.test(cleanSkuCandidate) && 
      !cleanSkuCandidate.includes('Selection') && 
      cleanSkuCandidate !== '32010000' && 
      cleanSkuCandidate !== '32010';

    // If no valid SKU exists, or if description is just a raw CSV blob with no actual product name,
    // do NOT fabricate data — discard/delete it.
    if (!isValidSku) {
      return { 
        clean: null, 
        wasCorrupted: true, 
        reason: 'Corrupted CSV fragment with missing/unrecoverable SKU code and description' 
      };
    }

    // If a genuine SKU code was present but description has leading "GROHE Item ," prefix, strip only the prefix
    let fixedDesc = rawDesc.replace(/^GROHE Item\s*,?\s*/i, '').trim();
    if (fixedDesc.includes(',')) {
      // If the description itself is still raw CSV tokens, it has no real product name
      return { 
        clean: null, 
        wasCorrupted: true, 
        reason: 'Corrupted CSV fragment with unparseable description blob' 
      };
    }
  }

  // 3. Clean up standard formatting
  const cleanSku = rawSku.replace(/^[,_\s]+/, '').replace(/[,_\s]+$/, '').trim();
  let cleanDesc = rawDesc.replace(/^GROHE Item\s*,?\s*/i, '').trim();
  cleanDesc = cleanDesc.replace(/^[,\s]+/, '').replace(/[,\s]+$/, '').trim();

  // Validate minimum requirements for a legitimate catalog item
  if (!cleanSku || cleanSku.length < 3 || cleanSku.includes(',')) {
    return { clean: null, wasCorrupted: true, reason: 'Invalid or missing SKU code' };
  }

  if (!cleanDesc || cleanDesc.length < 3 || cleanDesc.includes(',Direct Dealer,')) {
    return { clean: null, wasCorrupted: true, reason: 'Invalid or missing product description' };
  }

  // Detect or preserve Brand
  let cleanBrand = item.brand ? String(item.brand).trim() : '';
  const rawSegStr = item.priceSegment ? String(item.priceSegment).trim() : '';
  const descUpper = cleanDesc.toUpperCase();
  const skuUpper = cleanSku.toUpperCase();

  if (!cleanBrand) {
    if (
      rawSegStr.toUpperCase() === 'AST' ||
      rawSegStr.toUpperCase().includes('ASTRAL') ||
      skuUpper.startsWith('AF') ||
      skuUpper.startsWith('AST-') ||
      descUpper.includes('ASTRAL')
    ) {
      cleanBrand = 'Astral';
    } else if (
      rawSegStr.toUpperCase() === 'AS' || 
      descUpper.includes('AMERICAN STANDARD') || 
      skuUpper.startsWith('CLCN') || 
      skuUpper.startsWith('FFAS')
    ) {
      cleanBrand = 'American Standard';
    } else {
      cleanBrand = 'GROHE';
    }
  }

  const rawGroupClean = rawGroup.replace(/^[,\s]+/, '').replace(/[,\s]+$/, '').trim();
  const cleanGroup = rawGroupClean || (
    cleanBrand === 'Astral' ? 'Astral Bathware' :
    cleanBrand === 'American Standard' ? 'American Standard' :
    'GROHE Collection'
  );
  const cleanType = rawType.replace(/^[,\s]+/, '').replace(/[,\s]+$/, '').trim() || 'Sanitaryware';

  // Parse raw MRP and DP safely
  const cleanMrp = typeof item.mrp === 'number' && !isNaN(item.mrp) ? item.mrp : parseFloat(String(item.mrp || '').replace(/[^0-9.]/g, '')) || 0;
  const cleanDp = typeof item.dp === 'number' && !isNaN(item.dp) ? item.dp : parseFloat(String(item.dp || '').replace(/[^0-9.]/g, '')) || 0;

  // Strict Rule: Never guess or formula-reconstruct MRP or DP.
  // If MRP is <= 15 (e.g. 1, 2, 3, 4, 5, 7), it was a Price Segment tier, not an authentic MRP.
  const isSegmentTreatedAsMrp = cleanMrp > 0 && cleanMrp <= 15;
  const finalMrp = isSegmentTreatedAsMrp ? 0 : cleanMrp;

  // Price segment: preserve exact value from source, never default to G3 for other brands
  let cleanSegment = rawSegStr;
  if (cleanBrand === 'American Standard' && (!cleanSegment || cleanSegment === 'G3')) {
    cleanSegment = 'AS';
  } else if (cleanBrand === 'Astral' && (!cleanSegment || cleanSegment === 'G3')) {
    cleanSegment = 'AST';
  }

  // Country of origin: do not default to Germany if missing
  const cleanOrigin = item.countryOfOrigin ? String(item.countryOfOrigin).trim() : '';

  const cleanProduct: GroheProduct = {
    ...item,
    skuCode: cleanSku,
    brand: cleanBrand,
    description: cleanDesc,
    designGroup: cleanGroup,
    productType: cleanType,
    mrp: finalMrp,
    dp: cleanDp,
    priceSegment: cleanSegment,
    countryOfOrigin: cleanOrigin || undefined,
    status: item.status ? String(item.status).trim() : 'Active'
  };

  return {
    clean: cleanProduct,
    wasCorrupted: isSegmentTreatedAsMrp
  };
}

/**
 * Format Indian Rupee currency with commas and currency symbol.
 * Handles numbers, strings, and zero gracefully.
 */
export function formatInrPrice(val: number | string | undefined | null): string {
  if (val === null || val === undefined) return '0';
  const num = typeof val === 'number' ? val : parseFloat(String(val).replace(/[^0-9.]/g, ''));
  if (isNaN(num)) return '0';
  return Math.round(num).toLocaleString('en-IN');
}
