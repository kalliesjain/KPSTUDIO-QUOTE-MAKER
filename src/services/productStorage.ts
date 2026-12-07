import { GroheProduct } from '../types';
import { normalizeCode } from '../utils/productSearch';
import { sanitizeProductRecord } from '../utils/productSanitizer';
import { getCachedSkuPhoto } from './productPhotoService';
import { saveProductsToFirestore, clearAllFirestoreProducts, setCatalogLastSyncIso, clearCatalogLastSyncIso } from './firestoreService';
import { 
  loadCatalogFromIndexedDb, 
  saveCatalogToIndexedDb, 
  clearCatalogInIndexedDb 
} from './catalogIndexedDb';

const IMPORTED_PRODUCTS_STORAGE_KEY = 'kp_studio_custom_imported_products_v1';

let firestoreProductsCache: GroheProduct[] = [];

// Auto-load IndexedDB catalog on startup to guarantee instant product availability
export async function initCatalogStorage(): Promise<GroheProduct[]> {
  try {
    const localDbProducts = await loadCatalogFromIndexedDb();
    if (localDbProducts.length > 0) {
      const mergedMap = new Map<string, GroheProduct>();
      for (const p of localDbProducts) {
        const key = normalizeCode(p.skuCode);
        if (key) mergedMap.set(key, p);
      }
      for (const p of firestoreProductsCache) {
        const key = normalizeCode(p.skuCode);
        if (key) mergedMap.set(key, p);
      }
      firestoreProductsCache = Array.from(mergedMap.values());
      notifyProductsUpdate();
      return firestoreProductsCache;
    }
  } catch (e) {
    console.warn('[Catalog Storage] IndexedDB load notice:', e);
  }
  return firestoreProductsCache;
}

if (typeof window !== 'undefined') {
  initCatalogStorage().catch(() => {});
}

type ProductsListener = (products: GroheProduct[]) => void;
const productsListeners = new Set<ProductsListener>();

export type CatalogSyncState = 'idle' | 'syncing' | 'ready' | 'quota_exceeded' | 'error';
let catalogSyncState: CatalogSyncState = 'idle';
const syncStateListeners = new Set<(state: CatalogSyncState) => void>();

export function getCatalogSyncState(): CatalogSyncState {
  return catalogSyncState;
}

export function setCatalogSyncState(state: CatalogSyncState): void {
  catalogSyncState = state;
  syncStateListeners.forEach((listener) => {
    try {
      listener(state);
    } catch (_) {}
  });
}

export function subscribeToCatalogSyncState(listener: (state: CatalogSyncState) => void): () => void {
  syncStateListeners.add(listener);
  listener(catalogSyncState);
  return () => {
    syncStateListeners.delete(listener);
  };
}

/**
 * Subscribes to catalog updates across Firestore syncs, local imports, and audits.
 */
export function subscribeToProductsUpdate(listener: ProductsListener): () => void {
  productsListeners.add(listener);
  // Immediately notify listener with current cached list
  listener(getAllGroheProducts());
  return () => {
    productsListeners.delete(listener);
  };
}

/**
 * Dispatches catalog updates to all subscribed components.
 */
export function notifyProductsUpdate(): void {
  const currentCatalog = getAllGroheProducts();
  productsListeners.forEach(listener => {
    try {
      listener(currentCatalog);
    } catch (e) {
      console.error("Products listener error:", e);
    }
  });
}

/**
 * Updates the in-memory cache of Firestore products.
 * Persists products to local IndexedDB to survive restarts & cloud quota exhaustion.
 */
export function setFirestoreProductsCache(products: GroheProduct[]): void {
  const cleanList: GroheProduct[] = [];
  for (const p of products) {
    const { clean } = sanitizeProductRecord(p);
    if (clean) cleanList.push(clean);
  }
  if (cleanList.length > 0) {
    firestoreProductsCache = cleanList;
    saveCatalogToIndexedDb(cleanList).catch(() => {});
  } else if (products.length === 0 && firestoreProductsCache.length === 0) {
    firestoreProductsCache = [];
  }
  notifyProductsUpdate();
}

/**
 * Gets the current in-memory cache of Firestore products.
 */
export function getFirestoreProductsCache(): GroheProduct[] {
  return firestoreProductsCache;
}

/**
 * Safely cleans up oversized legacy application caches from localStorage (e.g. legacy photo cache)
 * without touching Firestore SDK internal multi-tab keys.
 */
export function cleanupStorageQuota(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      const legacyPhotos = localStorage.getItem('kp_studio_sku_photos_cache_v2');
      // If legacy photo cache exceeds 500KB, remove it since photos are now stored in Firestore / Firebase Storage
      if (legacyPhotos && legacyPhotos.length > 500000) {
        localStorage.removeItem('kp_studio_sku_photos_cache_v2');
      }
    }
  } catch (e) {
    console.warn('[Storage Guard] Cleanup warning:', e);
  }
}

/**
 * Retrieves custom imported CSV products from local storage (automatically deduplicated by SKU).
 * Filters out and repairs corrupted records or placeholder stubs.
 */
export function getImportedProducts(): GroheProduct[] {
  try {
    const data = localStorage.getItem(IMPORTED_PRODUCTS_STORAGE_KEY);
    if (data) {
      const parsed: GroheProduct[] = JSON.parse(data);
      if (Array.isArray(parsed)) {
        const uniqueMap = new Map<string, GroheProduct>();
        let hadRepairs = false;

        for (const item of parsed) {
          const { clean, wasCorrupted } = sanitizeProductRecord(item);
          if (clean) {
            const key = normalizeCode(clean.skuCode);
            if (key && !uniqueMap.has(key)) {
              if (wasCorrupted) hadRepairs = true;
              uniqueMap.set(key, clean);
            }
          } else {
            hadRepairs = true;
          }
        }

        const cleanedList = Array.from(uniqueMap.values());
        if (hadRepairs) {
          saveImportedProducts(cleanedList);
        }
        return cleanedList;
      }
    }
  } catch (e) {
    console.error('Failed to load imported products from storage', e);
  }
  return [];
}

/**
 * Saves imported products to local storage (strictly sanitized and deduplicated by SKU).
 * Caps storage to avoid exceeding browser 5MB localStorage limit; full catalog lives in Firestore.
 */
export function saveImportedProducts(products: GroheProduct[]): void {
  try {
    const uniqueMap = new Map<string, GroheProduct>();
    for (const item of products) {
      const { clean } = sanitizeProductRecord(item);
      if (clean) {
        const key = normalizeCode(clean.skuCode);
        if (key) {
          uniqueMap.set(key, clean);
        }
      }
    }
    const deduped = Array.from(uniqueMap.values());
    
    // Save to IndexedDB (safe for 10,000+ SKUs, no 5MB quota restrictions)
    if (deduped.length > 0) {
      saveCatalogToIndexedDb(deduped).catch(() => {});
      
      // Update in-memory firestoreProductsCache immediately so UI updates in real time
      const currentMap = new Map(firestoreProductsCache.map(p => [normalizeCode(p.skuCode), p]));
      deduped.forEach(p => {
        const key = normalizeCode(p.skuCode);
        if (key) currentMap.set(key, p);
      });
      firestoreProductsCache = Array.from(currentMap.values());
    }

    // Keep up to 100 items in localStorage for synchronous fallback
    try {
      if (deduped.length <= 100) {
        localStorage.setItem(IMPORTED_PRODUCTS_STORAGE_KEY, JSON.stringify(deduped));
      }
    } catch (_) {}

    notifyProductsUpdate();
  } catch (e) {
    console.warn('Could not save products to storage:', e);
  }
}

/**
 * Saves products directly to Firestore database in chunks and keeps in-memory catalog updated.
 */
export async function syncProductsToFirestore(
  products: GroheProduct[], 
  onProgress?: (saved: number, total: number) => void
): Promise<{ count: number; error?: string }> {
  // Sanitize all products first
  const cleanProducts: GroheProduct[] = [];
  for (const p of products) {
    const { clean } = sanitizeProductRecord(p);
    if (clean) cleanProducts.push(clean);
  }

  // Update in-memory catalog and IndexedDB FIRST so products are IMMEDIATELY available
  const currentCatalog = getAllGroheProducts();
  const existingMap = new Map(currentCatalog.map(p => [normalizeCode(p.skuCode), p]));
  cleanProducts.forEach(p => {
    const key = normalizeCode(p.skuCode);
    if (key) existingMap.set(key, p);
  });
  const merged = Array.from(existingMap.values());
  firestoreProductsCache = merged;
  await saveCatalogToIndexedDb(cleanProducts);
  notifyProductsUpdate();

  // Sync to Firestore in batches
  const result = await saveProductsToFirestore(cleanProducts, onProgress);
  if (result.count > 0) {
    // Advance sync cursor without re-reading the entire 7,000+ SKU collection
    setCatalogLastSyncIso(new Date().toISOString());
  }
  return result;
}

/**
 * Additive product import: NEVER purges the catalog or other brands.
 * Inserts or updates products matching by SKU code, leaving all other brands completely untouched.
 */
export async function clearAndReimportFirestoreCatalog(
  products: GroheProduct[],
  onProgress?: (saved: number, total: number) => void
): Promise<{ count: number; error?: string }> {
  return syncProductsToFirestore(products, onProgress);
}

export const importProductsAdditive = clearAndReimportFirestoreCatalog;

/**
 * Gets the merged full product list exclusively from:
 * 1. Custom locally imported products (from localStorage)
 * 2. Firestore cloud database products
 * 
 * Guaranteed zero hardcoded mock products or fabricated placeholder data.
 */
export function getAllGroheProducts(): GroheProduct[] {
  const customList = getImportedProducts();
  const skuSet = new Set<string>();
  const combined: GroheProduct[] = [];

  // 1. Custom imported products (highest priority local cache)
  for (const prod of customList) {
    const { clean } = sanitizeProductRecord(prod);
    if (clean) {
      const normKey = normalizeCode(clean.skuCode);
      if (normKey && !skuSet.has(normKey)) {
        skuSet.add(normKey);
        const photoUrl = clean.imageUrl || getCachedSkuPhoto(clean.skuCode);
        combined.push(photoUrl ? { ...clean, imageUrl: photoUrl } : clean);
      }
    }
  }

  // 2. Products from Firestore cloud database & IndexedDB
  for (const prod of firestoreProductsCache) {
    const { clean } = sanitizeProductRecord(prod);
    if (clean) {
      const normKey = normalizeCode(clean.skuCode);
      if (normKey && !skuSet.has(normKey)) {
        skuSet.add(normKey);
        const photoUrl = clean.imageUrl || getCachedSkuPhoto(clean.skuCode);
        combined.push(photoUrl ? { ...clean, imageUrl: photoUrl } : clean);
      }
    }
  }

  return combined;
}

/**
 * Clears custom imported CSV products from local storage and IndexedDB.
 */
export function clearImportedProducts(): void {
  try {
    localStorage.removeItem(IMPORTED_PRODUCTS_STORAGE_KEY);
  } catch (_) {}
  clearCatalogLastSyncIso();
  clearCatalogInIndexedDb().catch(() => {});
  firestoreProductsCache = [];
  notifyProductsUpdate();
}

/**
 * Normalizes price segment string directly from the input; NEVER defaults to G3 or mutates custom segments like AST.
 */
export function formatPriceSegment(rawSeg: any): string {
  if (rawSeg === null || rawSeg === undefined) return '';
  const s = String(rawSeg).trim();
  if (!s) return '';
  const upper = s.toUpperCase();

  // Exact American Standard segment matches
  if (upper === 'AS' || upper === 'AMERICAN STANDARD' || upper === 'AMERICAN_STANDARD' || upper === 'AMSTD') {
    return 'AS';
  }
  // Exact Astral segment matches
  if (upper === 'AST' || upper === 'ASTRAL' || upper === 'ASTR') {
    return 'AST';
  }
  // Grohe numeric tier (1-7 -> G1-G7)
  if (/^[1-7]$/.test(upper)) {
    return `G${upper}`;
  }
  if (/^G[1-7]$/.test(upper)) {
    return upper;
  }
  // Word boundary match for G1-G7
  const gMatch = upper.match(/\bG[1-7]\b/);
  if (gMatch) {
    return gMatch[0];
  }

  // Preserve authentic raw segment code (e.g. "AST", "PREMIUM", "LUXURY", etc.)
  return s;
}

/**
 * Accurately determines brand directly from row data (or filename hint), never from UI state.
 */
export function detectBrandFromRow(
  rawBrandVal: any,
  priceSegment: string,
  sku: string,
  desc: string,
  fileName?: string
): string {
  // 1. Explicit Brand column takes absolute top priority
  const rawB = String(rawBrandVal || '').trim();
  if (rawB && rawB.toLowerCase() !== 'undefined' && rawB.toLowerCase() !== 'null' && rawB !== '-') {
    const bUpper = rawB.toUpperCase();
    if (bUpper === 'GROHE') return 'GROHE';
    if (bUpper === 'AMERICAN STANDARD' || bUpper === 'AMERICANSTANDARD' || bUpper === 'AMSTD' || bUpper === 'AS') return 'American Standard';
    if (bUpper === 'ASTRAL' || bUpper === 'AST') return 'Astral';
    return rawB; // Supports any new brand dynamically
  }

  const segUpper = String(priceSegment || '').trim().toUpperCase();
  const descUpper = String(desc || '').toUpperCase();
  const skuUpper = String(sku || '').toUpperCase();
  const fileUpper = String(fileName || '').toUpperCase();

  // 2. Astral detection
  if (
    segUpper === 'AST' ||
    segUpper.includes('ASTRAL') ||
    skuUpper.startsWith('AF') ||
    skuUpper.startsWith('AST-') ||
    skuUpper.startsWith('ASTRAL') ||
    descUpper.includes('ASTRAL') ||
    fileUpper.includes('ASTRAL')
  ) {
    return 'Astral';
  }

  // 3. American Standard detection
  if (
    segUpper === 'AS' ||
    descUpper.includes('AMERICAN STANDARD') ||
    descUpper.includes('AMERICANSTANDARD') ||
    skuUpper.startsWith('CLCN') ||
    skuUpper.startsWith('FFAS') ||
    skuUpper.startsWith('CF-') ||
    skuUpper.startsWith('WP-') ||
    fileUpper.includes('AMERICAN') ||
    fileUpper.includes('AMSTD')
  ) {
    return 'American Standard';
  }

  // 4. GROHE detection
  if (
    /^G[1-7]$/.test(segUpper) ||
    descUpper.includes('GROHE') ||
    fileUpper.includes('GROHE')
  ) {
    return 'GROHE';
  }

  return 'GROHE';
}

/**
 * CSV Parser function to parse CSV/TSV/DSV text files into GroheProduct array.
 * Automatically identifies columns for SKU Code, Description, MRP, DP, Design Group, Product Type, Origin, Status.
 * Robust against Excel decimal formats (e.g. 26662000.0), UTF-8 BOMs, and varied column header names.
 */
export function parseCsvProductList(csvText: string, fileName?: string): { products: GroheProduct[]; count: number; errors: string[] } {
  const errors: string[] = [];
  if (!csvText || !csvText.trim()) {
    return { products: [], count: 0, errors: ['CSV file is empty.'] };
  }

  // Strip leading UTF-8 BOM if present
  let cleanText = csvText.replace(/^\uFEFF/, '').trim();
  const lines = cleanText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  if (lines.length === 0) {
    return { products: [], count: 0, errors: ['CSV file is empty.'] };
  }

  // Determine delimiter (, or \t or ;)
  const firstLine = lines[0];
  let delimiter = ',';
  if (firstLine.includes('\t')) delimiter = '\t';
  else if (firstLine.includes(';') && !firstLine.includes(',')) delimiter = ';';

  // Helper to split row handling quotes safely (handles embedded quotes like 1/2" or 24")
  const parseRow = (line: string): string[] => {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      const nextChar = i + 1 < line.length ? line[i + 1] : '';

      if (char === '"') {
        if (inQuotes && nextChar === '"') {
          current += '"';
          i++; // skip next quote
        } else if (!inQuotes && (current.length === 0 || line[i - 1] === delimiter)) {
          inQuotes = true;
        } else if (inQuotes && (nextChar === delimiter || i === line.length - 1)) {
          inQuotes = false;
        } else {
          current += '"';
        }
      } else if (char === delimiter && !inQuotes) {
        result.push(current.trim().replace(/^"|"$/g, ''));
        current = '';
      } else {
        current += char;
      }
    }
    result.push(current.trim().replace(/^"|"$/g, ''));
    return result;
  };

  const rows = lines.map(parseRow);
  if (rows.length === 0) {
    return { products: [], count: 0, errors: ['No valid rows found in CSV.'] };
  }

  // Analyze headers with strict priority
  const rawHeaders = rows[0];
  const headerRow = rawHeaders.map(h => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  
  let skuIdx = -1;
  let descIdx = -1;
  let brandIdx = -1;
  let mrpIdx = -1;
  let dpIdx = -1;
  let groupIdx = -1;
  let segmentIdx = -1;
  let typeIdx = -1;
  let originIdx = -1;
  let statusIdx = -1;

  // Pass 1: Identify specialized fields first to prevent 'price' in 'pricesegment' from hijacking MRP
  headerRow.forEach((col, idx) => {
    // 0. Brand (e.g. "Brand", "Brand_Name", "Make", "Manufacturer")
    if (/^(brand|brandname|make|manufacturer|company)$/.test(col) || col.includes('brand')) {
      if (brandIdx === -1) brandIdx = idx;
    }
    // 1. Price Segment (e.g. "Price Segment", "Segment", "Price Tier", "Pricing Group", "Price_Segment")
    else if (/^(pricesegment|segment|priceseg|seg|pricingtier|tier|pricecat|pricecategory|segmentgroup|gradesegment)$/.test(col) ||
        (col.includes('segment') && !col.includes('mrp'))) {
      if (segmentIdx === -1) segmentIdx = idx;
    }
    // 2. Collection / Design Group (e.g. "Design Group", "Design_Group", "Collection", "Family", "Series")
    else if (/^(designgroup|group|collection|family|series|range|prodgroup|productgroup|brandseries)$/.test(col) ||
             (col.includes('collection') || col.includes('family') || col.includes('series') || (col.includes('group') && !col.includes('price')))) {
      if (groupIdx === -1) groupIdx = idx;
    }
    // 3. Dealer Price (DP / Cost / Net / "DP", "Dealer_Price")
    else if (/^(dp|dealerprice|dealer_price|dealer|netprice|net_price|costprice|cost_price|cost|tradeprice|netrate|shwroomprice)$/.test(col) ||
             (col.includes('dealer') || col.includes('netprice') || col.includes('costprice'))) {
      if (dpIdx === -1) dpIdx = idx;
    }
    // 4. Description / Name ("Description", "Item_Description", "Product_Name")
    else if (/^(desc|description|productdescription|itemdescription|itemname|productname|title|details|itemdesc|prodname)$/.test(col) ||
             col.includes('description') || col.includes('productname')) {
      if (descIdx === -1) descIdx = idx;
    }
    // 5. Product Category / Type ("Product_Type", "Category", "Product_Type_Group")
    else if (/^(producttype|producttypegroup|type|category|itemcategory|productcategory|subcat|subcategory)$/.test(col) ||
             col.includes('category') || col.includes('producttype')) {
      if (typeIdx === -1) typeIdx = idx;
    }
    // 6. Country of Origin ("Country_of_Origin", "Origin")
    else if (/^(countryoforigin|origin|country|coo|madein)$/.test(col) ||
             col.includes('origin') || col.includes('country')) {
      if (originIdx === -1) originIdx = idx;
    }
    // 7. Status ("Status", "State", "Lifecycle")
    else if (/^(status|state|lifecycle|itemstatus|productstatus)$/.test(col) ||
             col.includes('status') || col.includes('lifecycle')) {
      if (statusIdx === -1) statusIdx = idx;
    }
    // 8. SKU / Article Code ("SKU_Code", "SKU", "Article_No", "Material")
    else if (/^(sku|skucode|partno|partnumber|articleno|articlenumber|itemcode|itemno|matno|material|materialno|sapcode|sapno|modelno|model|productcode|code|refno|catno|catalognumber)$/.test(col) ||
             col.includes('sku') || col.includes('article') || col.includes('itemcode') || col.includes('partno')) {
      if (skuIdx === -1) skuIdx = idx;
    }
  });

  // Pass 2: Identify MRP column (explicit MRP terms, avoiding segment columns)
  headerRow.forEach((col, idx) => {
    if (idx === segmentIdx || idx === groupIdx || idx === dpIdx || idx === descIdx || idx === skuIdx || idx === brandIdx) return;

    if (/^(mrp|listprice|grossprice|retailprice|unitprice|mrp_inr|mrpinr|mrprupees|mrpamount|priceinr|pricers|salesprice|rate|grossrate|mrpnet)$/.test(col) ||
        col.startsWith('mrp') || col.includes('mrp') || col.includes('listprice') || col.includes('grossprice') || col.includes('retailprice')) {
      if (mrpIdx === -1) mrpIdx = idx;
    } else if (mrpIdx === -1 && (col === 'price' || col === 'unitrate' || col === 'amount' || col === 'rate') && idx !== segmentIdx) {
      mrpIdx = idx;
    }
  });

  const hasHeaders = skuIdx !== -1 || descIdx !== -1 || mrpIdx !== -1;
  const startRowIdx = hasHeaders ? 1 : 0;
  const sampleRows = rows.slice(startRowIdx, Math.min(startRowIdx + 20, rows.length));

  // Helper to cleanly extract price numbers from strings
  const cleanPrice = (val: any): number => {
    if (val === null || val === undefined) return 0;
    if (typeof val === 'number') return isNaN(val) ? 0 : val;
    let str = String(val).trim();
    if (!str) return 0;

    // Remove currency text and symbols
    str = str.replace(/INR|Rs\.?|₹|\$|€|£/gi, '').trim();
    // Remove thousand commas (e.g. 5,89,700 -> 589700)
    str = str.replace(/,/g, '').trim();

    const num = parseFloat(str);
    return isNaN(num) ? 0 : num;
  };

  // Fallback: If skuIdx was not found via header names, inspect data rows
  if (skuIdx === -1) {
    let bestColIdx = -1;
    let maxMatchCount = -1;
    const numCols = rows[0]?.length || 0;

    for (let c = 0; c < numCols; c++) {
      if (c === descIdx || c === mrpIdx || c === segmentIdx) continue;
      let matchCount = 0;
      for (const row of sampleRows) {
        const val = row[c] ? String(row[c]).trim().replace(/\.0+$/, '') : '';
        const norm = normalizeCode(val);
        if (norm.length >= 4 && norm.length <= 15 && /\d/.test(norm)) {
          matchCount++;
        }
      }
      if (matchCount > maxMatchCount) {
        maxMatchCount = matchCount;
        bestColIdx = c;
      }
    }

    if (bestColIdx !== -1 && maxMatchCount > 0) {
      skuIdx = bestColIdx;
    } else {
      skuIdx = 0;
    }
  }

  // Fallback for Description
  if (descIdx === -1) {
    for (let c = 0; c < (rows[0]?.length || 0); c++) {
      if (c !== skuIdx && c !== mrpIdx && c !== segmentIdx) {
        descIdx = c;
        break;
      }
    }
  }

  const parsedProducts: GroheProduct[] = [];

  for (let i = startRowIdx; i < rows.length; i++) {
    const row = rows[i];
    if (row.length === 0) continue;

    let rawSku = skuIdx >= 0 ? row[skuIdx] || '' : '';
    const rawDesc = descIdx >= 0 ? row[descIdx] || '' : '';
    const rawBrand = brandIdx >= 0 ? row[brandIdx] || '' : '';
    const rawMrp = mrpIdx >= 0 ? row[mrpIdx] || '' : '';
    const rawDp = dpIdx >= 0 ? row[dpIdx] || '' : '';
    const rawGroup = groupIdx >= 0 ? row[groupIdx] || '' : '';
    const rawSegment = segmentIdx >= 0 ? row[segmentIdx] || '' : '';
    const rawType = typeIdx >= 0 ? row[typeIdx] || '' : '';
    const rawOrigin = originIdx >= 0 ? row[originIdx] || '' : '';
    const rawStatus = statusIdx >= 0 ? row[statusIdx] || '' : '';

    // Clean SKU code: strip trailing Excel decimals like 26662000.0 or 13252000.00
    rawSku = rawSku.toString().trim().replace(/\.0+$/, '').replace(/\.0+\s*$/, '');

    // Strict validation: Require valid SKU code and Description
    if (!rawSku || rawSku.length < 3 || !rawDesc || rawDesc.length < 2) continue;
    if (rawSku.includes('Selection') || rawSku.startsWith('_') || rawSku.startsWith(',')) continue;

    const mrp = cleanPrice(rawMrp);
    const dp = cleanPrice(rawDp);

    // Skip rows with zero or invalid price
    if (mrp <= 0) continue;

    const formattedSegment = formatPriceSegment(rawSegment);
    const brand = detectBrandFromRow(rawBrand, formattedSegment, rawSku, rawDesc, fileName);
    const fallbackGroup = brand === 'Astral' ? 'Astral Bathware' : brand === 'American Standard' ? 'American Standard' : 'GROHE Collection';

    const rawProduct: GroheProduct = {
      skuCode: rawSku,
      brand: brand,
      description: rawDesc,
      designGroup: rawGroup ? String(rawGroup).trim() : fallbackGroup,
      priceSegment: formattedSegment,
      mrp: mrp,
      dp: dp,
      status: rawStatus.toLowerCase().includes('prun') ? 'Pruned' : 'Active',
      countryOfOrigin: (originIdx >= 0 && rawOrigin && String(rawOrigin).trim()) ? String(rawOrigin).trim() : undefined,
      productType: rawType || 'Sanitaryware',
      productTypeGroup: rawType || 'Sanitaryware'
    };

    const { clean } = sanitizeProductRecord(rawProduct);
    if (clean) {
      parsedProducts.push(clean);
    }
  }

  return {
    products: parsedProducts,
    count: parsedProducts.length,
    errors
  };
}

/**
 * Direct Excel (.xlsx / .xls) parser using SheetJS.
 * Reads spreadsheet cells directly into typed objects without string delimiter splitting or quote escaping.
 * Completely immune to quote characters, inch marks (1/2", 24"), embedded commas, or UTF delimiter collisions.
 */
export async function parseExcelProductList(buffer: ArrayBuffer | Uint8Array, fileName?: string): Promise<{ products: GroheProduct[]; count: number; errors: string[] }> {
  const errors: string[] = [];
  try {
    const XLSX = await import('xlsx');
    const workbook = XLSX.read(buffer, { type: 'array' });
    const sheetName = workbook.SheetNames[0];
    if (!sheetName) {
      return { products: [], count: 0, errors: ['No sheet found in Excel workbook.'] };
    }
    const worksheet = workbook.Sheets[sheetName];
    // sheet_to_json with header: 1 returns 2D array of rows
    const rawRows = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1, defval: '' });
    if (!rawRows || rawRows.length < 2) {
      return { products: [], count: 0, errors: ['Excel worksheet has no data rows.'] };
    }

    // Find header row (usually row 0)
    let headerRowIdx = 0;
    for (let r = 0; r < Math.min(5, rawRows.length); r++) {
      const row = rawRows[r];
      if (Array.isArray(row)) {
        const text = row.map(c => String(c || '').toLowerCase()).join(' ');
        if (text.includes('sku') || text.includes('desc') || text.includes('mrp') || text.includes('code')) {
          headerRowIdx = r;
          break;
        }
      }
    }

    const headers = (rawRows[headerRowIdx] || []).map(h => String(h || '').trim());
    
    // Column indices
    let colSku = -1;
    let colDesc = -1;
    let colBrand = -1;
    let colGroup = -1;
    let colSegment = -1;
    let colChannel = -1;
    let colMrp = -1;
    let colDp = -1;
    let colStatus = -1;
    let colOrigin = -1;
    let colType = -1;
    let colTypeGroup = -1;

    // Normalizer for header keys
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

    // Pass 1: Exact / Specialized column names
    headers.forEach((h, idx) => {
      const n = norm(h);
      if (n === 'brand' || n === 'brandname' || n === 'make' || n === 'manufacturer' || n === 'company') {
        colBrand = idx;
      } else if (n === 'skucode' || n === 'sku' || n === 'itemcode' || n === 'productcode' || n === 'matnr' || n === 'code') {
        colSku = idx;
      } else if (n === 'description' || n === 'itemdescription' || n === 'productname' || n === 'materialtext' || n === 'desc') {
        colDesc = idx;
      } else if (n === 'pricesegment' || n === 'segment' || n === 'priceseg' || n === 'tier') {
        colSegment = idx;
      } else if (n === 'designgroup' || n === 'group' || n === 'collection' || n === 'family') {
        colGroup = idx;
      } else if (n === 'producttype' || n === 'category' || n === 'prodtype') {
        colType = idx;
      } else if (n === 'producttypegroup' || n === 'categorygroup' || n === 'typegroup' || n === 'prodtypegroup') {
        colTypeGroup = idx;
      } else if (n === 'mrp' || n === 'mrpinr' || n === 'listprice' || n === 'grossprice' || n === 'retailprice') {
        colMrp = idx;
      } else if (n === 'dp' || n === 'dpinr' || n === 'dealerprice' || n === 'netprice' || n === 'distributorprice') {
        colDp = idx;
      } else if (n === 'countryoforigin' || n === 'origin' || n === 'coo' || n === 'madein') {
        colOrigin = idx;
      } else if (n === 'status' || n === 'productstatus' || n === 'activestatus' || n === 'lifecycle') {
        colStatus = idx;
      } else if (n === 'dddistchannel' || n === 'distchannel' || n === 'channel') {
        colChannel = idx;
      }
    });

    // Pass 2: Fallback heuristic matches
    headers.forEach((h, idx) => {
      const n = norm(h);
      if (colBrand === -1 && n.includes('brand')) {
        colBrand = idx;
      }
      if (colSku === -1 && (n.includes('sku') || (n.includes('code') && !n.includes('color') && !n.includes('post')))) {
        colSku = idx;
      }
      if (colDesc === -1 && (n.includes('desc') || n.includes('name') || n.includes('title'))) {
        colDesc = idx;
      }
      if (colMrp === -1 && (n.includes('mrp') || n.includes('gross') || n.includes('list'))) {
        colMrp = idx;
      }
      if (colDp === -1 && (n.includes('dealer') || n === 'dp' || n.includes('trade'))) {
        colDp = idx;
      }
      if (colSegment === -1 && (n.includes('segment') || n.includes('tier'))) {
        colSegment = idx;
      }
    });

    // Only fallback SKU and Description to default positions if completely undetectable from headers
    if (colSku === -1) colSku = 0;
    if (colDesc === -1) colDesc = 1;

    const cleanPrice = (val: any): number => {
      if (typeof val === 'number') return isNaN(val) ? 0 : Math.round(val);
      if (!val) return 0;
      const str = String(val).replace(/[^0-9.]/g, '');
      const num = parseFloat(str);
      return isNaN(num) ? 0 : Math.round(num);
    };

    const parsedProducts: GroheProduct[] = [];

    for (let r = headerRowIdx + 1; r < rawRows.length; r++) {
      const row = rawRows[r];
      if (!Array.isArray(row) || row.length === 0) continue;

      const rawSkuVal = colSku >= 0 ? row[colSku] : '';
      const rawDescVal = colDesc >= 0 ? row[colDesc] : '';
      const rawBrandVal = colBrand >= 0 ? row[colBrand] : '';
      const rawMrpVal = colMrp >= 0 ? row[colMrp] : 0;
      const rawDpVal = colDp >= 0 ? row[colDp] : 0;
      const rawGroupVal = colGroup >= 0 ? row[colGroup] : '';
      const rawSegmentVal = colSegment >= 0 ? row[colSegment] : '';
      const rawTypeVal = colType >= 0 ? row[colType] : '';
      const rawOriginVal = colOrigin >= 0 ? row[colOrigin] : '';
      const rawStatusVal = colStatus >= 0 ? row[colStatus] : '';

      // Normalize SKU (handle numbers like 38732000 or floats like 38732000.0)
      let sku = '';
      if (typeof rawSkuVal === 'number') {
        sku = String(Math.trunc(rawSkuVal));
      } else {
        sku = String(rawSkuVal || '').trim().replace(/\.0+$/, '').replace(/\.0+\s*$/, '');
      }

      const desc = String(rawDescVal || '').trim();
      if (!sku || sku.length < 3 || !desc || desc.length < 2) continue;
      if (sku.includes('Selection') || sku.startsWith('_') || sku.startsWith(',')) continue;

      const mrp = cleanPrice(rawMrpVal);
      const dp = cleanPrice(rawDpVal);

      // Skip rows with zero price
      if (mrp <= 0) continue;

      const formattedSegment = formatPriceSegment(rawSegmentVal);
      const brand = detectBrandFromRow(rawBrandVal, formattedSegment, sku, desc, fileName);
      const fallbackGroup = brand === 'Astral' ? 'Astral Bathware' : brand === 'American Standard' ? 'American Standard' : 'GROHE Collection';

      const rawOrigin = (colOrigin >= 0 && rawOriginVal && String(rawOriginVal).trim()) ? String(rawOriginVal).trim() : undefined;

      const rawProduct: GroheProduct = {
        skuCode: sku,
        brand: brand,
        description: desc,
        designGroup: (colGroup >= 0 && String(rawGroupVal || '').trim()) ? String(rawGroupVal).trim() : fallbackGroup,
        priceSegment: formattedSegment,
        mrp: mrp,
        dp: dp,
        status: String(rawStatusVal || '').toLowerCase().includes('prun') ? 'Pruned' : 'Active',
        countryOfOrigin: rawOrigin,
        productType: String(rawTypeVal || '').trim() || 'Sanitaryware',
        productTypeGroup: String(rawTypeVal || '').trim() || 'Sanitaryware'
      };

      const { clean } = sanitizeProductRecord(rawProduct);
      if (clean) {
        parsedProducts.push(clean);
      }
    }

    return {
      products: parsedProducts,
      count: parsedProducts.length,
      errors
    };
  } catch (err: any) {
    console.error("Excel parse error:", err);
    return {
      products: [],
      count: 0,
      errors: [`Excel parsing failed: ${err.message || 'Corrupted or invalid spreadsheet file'}`]
    };
  }
}

/**
 * Universal file parser that automatically handles Excel (.xlsx, .xls) and CSV/TSV files.
 */
export async function parseProductFile(file: File): Promise<{ products: GroheProduct[]; count: number; errors: string[] }> {
  const fileName = file.name.toLowerCase();
  if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls') || file.type.includes('spreadsheet') || file.type.includes('excel')) {
    const buffer = await file.arrayBuffer();
    return await parseExcelProductList(buffer, file.name);
  }
  
  // Default to text-based CSV parser
  const text = await file.text();
  return parseCsvProductList(text, file.name);
}
