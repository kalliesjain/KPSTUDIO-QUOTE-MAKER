import { 
  collection, 
  doc, 
  setDoc, 
  getDoc, 
  getDocs, 
  deleteDoc, 
  updateDoc,
  writeBatch,
  onSnapshot,
  query,
  where
} from 'firebase/firestore';
import { db, auth } from './firebase';
import { Quotation, SavedQuoteSummary, GroheProduct, ShowroomInfo, TeamUserProfile, PipelineStatus, FollowUpEntry } from '../types';
import { 
  DEFAULT_SHOWROOM_INFO, 
  createQuoteRevision,
  archiveQuotation as archiveQuotationInLocalStorage,
  updateQuotationPipelineStatus as updateQuotationPipelineStatusInLocalStorage,
  addFollowUpToQuotationLocal
} from './storage';
import { normalizeQuote, calculateQuoteTotals, sanitizeForFirestore } from '../utils/quoteUtils';
import { normalizePipelineStatus } from '../utils/pipelineUtils';
import { sanitizeProductRecord } from '../utils/productSanitizer';
import { loadCatalogFromIndexedDb, saveCatalogToIndexedDb } from './catalogIndexedDb';


const PRODUCTS_COLLECTION = 'products';
const QUOTATIONS_COLLECTION = 'quotations';
const SHOWROOM_DOC = 'config';

// -------------------------------------------------------------
// CLOUD QUOTA RESILIENCE & THROTTLING
// -------------------------------------------------------------
let firestoreQuotaExceededUntil = 0;
try {
  const stored = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('kp_firestore_quota_until') : null;
  if (stored) {
    const val = parseInt(stored, 10);
    if (!isNaN(val) && val > Date.now()) {
      firestoreQuotaExceededUntil = val;
    }
  }
} catch (_) {}

/**
 * Returns true if Firestore daily read/write quota was recently reported as exceeded.
 */
export function isCloudQuotaExceeded(): boolean {
  return Date.now() < firestoreQuotaExceededUntil;
}

/**
 * Marks Firestore daily quota as exceeded to pause intensive cloud requests for 15 minutes.
 */
export function markCloudQuotaExceeded(): void {
  firestoreQuotaExceededUntil = Date.now() + 15 * 60 * 1000;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem('kp_firestore_quota_until', String(firestoreQuotaExceededUntil));
    }
  } catch (_) {}
}

/**
 * Accurately detects Firebase resource-exhausted or quota exceeded error conditions.
 */
export function isFirestoreQuotaExceededError(err: any): boolean {
  if (!err) return false;
  const msg = (err.message || String(err)).toLowerCase();
  const code = (err.code || '').toLowerCase();
  return (
    code === 'resource-exhausted' ||
    msg.includes('quota exceeded') ||
    msg.includes('resource-exhausted') ||
    msg.includes('exceeded its quota') ||
    err.name === 'QuotaExceededError'
  );
}

// -------------------------------------------------------------
// PRODUCT CATALOG FIRESTORE INTEGRATION
// -------------------------------------------------------------

let cachedFirestoreProducts: GroheProduct[] | null = null;
const CATALOG_LAST_SYNC_KEY = 'kp_catalog_last_sync_iso_v1';

export function getCatalogLastSyncIso(): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(CATALOG_LAST_SYNC_KEY) : null;
  } catch {
    return null;
  }
}

export function setCatalogLastSyncIso(iso: string): void {
  try {
    if (typeof localStorage !== 'undefined' && iso) {
      localStorage.setItem(CATALOG_LAST_SYNC_KEY, iso);
    }
  } catch {}
}

export function clearCatalogLastSyncIso(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(CATALOG_LAST_SYNC_KEY);
    }
  } catch {}
}

/**
 * Loads the product catalog instantaneously from IndexedDB and performs an incremental
 * Firestore delta sync (`updatedAt > lastSyncIso`) instead of re-reading all 7,000+ SKUs
 * on every session. Falls back to a single full fetch only when local cache is empty.
 */
export async function syncProductsDeltaFromFirestore(
  onCatalogReady: (products: GroheProduct[]) => void,
  forceFull: boolean = false
): Promise<{ syncedCount: number; mode: 'delta' | 'full' | 'cache' | 'quota' }> {
  const localCached = await loadCatalogFromIndexedDb();
  if (localCached.length > 0) {
    cachedFirestoreProducts = localCached;
    onCatalogReady(localCached);
  }

  if (isCloudQuotaExceeded()) {
    return { syncedCount: localCached.length, mode: localCached.length > 0 ? 'cache' : 'quota' };
  }

  const lastSyncIso = forceFull ? null : getCatalogLastSyncIso();

  try {
    if (localCached.length > 0 && lastSyncIso && !forceFull) {
      // Incremental delta query: only documents updated after lastSyncIso
      const deltaQuery = query(
        collection(db, PRODUCTS_COLLECTION),
        where('updatedAt', '>', lastSyncIso)
      );
      const snap = await getDocs(deltaQuery);
      if (snap.empty) {
        setCatalogLastSyncIso(new Date().toISOString());
        return { syncedCount: 0, mode: 'delta' };
      }

      const mergedMap = new Map<string, GroheProduct>();
      for (const p of localCached) {
        const key = (p.skuCode || '').trim().toUpperCase();
        if (key) mergedMap.set(key, p);
      }

      const changedClean: GroheProduct[] = [];
      let maxUpdatedAt = lastSyncIso;

      snap.forEach((docSnap) => {
        const { clean } = sanitizeProductRecord(docSnap.data() as GroheProduct);
        if (clean) {
          const key = clean.skuCode.trim().toUpperCase();
          mergedMap.set(key, clean);
          changedClean.push(clean);
          if (clean.updatedAt && clean.updatedAt > maxUpdatedAt) {
            maxUpdatedAt = clean.updatedAt;
          }
        }
      });

      const mergedList = Array.from(mergedMap.values());
      cachedFirestoreProducts = mergedList;
      if (changedClean.length > 0) {
        await saveCatalogToIndexedDb(changedClean);
      }
      setCatalogLastSyncIso(maxUpdatedAt || new Date().toISOString());
      onCatalogReady(mergedList);
      return { syncedCount: changedClean.length, mode: 'delta' };
    }

    // First-time full hydration when IndexedDB is empty or full resync requested
    const fullSnap = await getDocs(collection(db, PRODUCTS_COLLECTION));
    if (!fullSnap.empty) {
      const fullList: GroheProduct[] = [];
      let maxUpdatedAt = '';
      fullSnap.forEach((docSnap) => {
        const { clean } = sanitizeProductRecord(docSnap.data() as GroheProduct);
        if (clean) {
          fullList.push(clean);
          if (clean.updatedAt && clean.updatedAt > maxUpdatedAt) {
            maxUpdatedAt = clean.updatedAt;
          }
        }
      });
      cachedFirestoreProducts = fullList;
      await saveCatalogToIndexedDb(fullList);
      setCatalogLastSyncIso(maxUpdatedAt || new Date().toISOString());
      onCatalogReady(fullList);
      return { syncedCount: fullList.length, mode: 'full' };
    }
  } catch (err: any) {
    if (isFirestoreQuotaExceededError(err)) {
      markCloudQuotaExceeded();
      console.warn('[Cloud Quota Notice] Catalog delta sync deferred: Firestore daily quota reached.');
      return { syncedCount: localCached.length, mode: localCached.length > 0 ? 'cache' : 'quota' };
    } else {
      console.warn('Catalog delta sync warning:', err);
    }
  }

  return { syncedCount: localCached.length, mode: 'cache' };
}

/**
 * Subscribes to updates for products collection in Firestore with incremental delta processing.
 * Avoids rebuilding/re-allocating the entire catalog on single document updates.
 */
export function subscribeToProducts(callback: (products: GroheProduct[]) => void): () => void {
  // If we already have cached products in memory, deliver them immediately
  if (cachedFirestoreProducts && cachedFirestoreProducts.length > 0) {
    callback(cachedFirestoreProducts);
  } else {
    // Attempt fast delivery from local IndexedDB cache
    loadCatalogFromIndexedDb().then(dbProds => {
      if (dbProds && dbProds.length > 0 && (!cachedFirestoreProducts || cachedFirestoreProducts.length === 0)) {
        cachedFirestoreProducts = dbProds;
        callback(dbProds);
      }
    }).catch(() => {});
  }

  // If cloud quota was already exceeded, operate strictly with local persistent catalog
  if (isCloudQuotaExceeded()) {
    return () => {};
  }

  const q = collection(db, PRODUCTS_COLLECTION);
  let isFirstLoad = true;

  return onSnapshot(q, (snapshot) => {
    if (snapshot.empty) {
      // Do not wipe out local cache if snapshot is unexpectedly empty while cloud is glitching
      if (!cachedFirestoreProducts || cachedFirestoreProducts.length === 0) {
        cachedFirestoreProducts = [];
        callback([]);
      }
      return;
    }

    if (isFirstLoad || !cachedFirestoreProducts) {
      isFirstLoad = false;
      const prods: GroheProduct[] = [];
      snapshot.forEach(docSnap => {
        const { clean } = sanitizeProductRecord(docSnap.data() as GroheProduct);
        if (clean) prods.push(clean);
      });
      cachedFirestoreProducts = prods;
      saveCatalogToIndexedDb(prods).catch(() => {});
      callback(prods);
    } else {
      // Incremental delta update: only update modified/added items
      const currentMap = new Map<string, GroheProduct>();
      cachedFirestoreProducts.forEach(p => {
        const key = (p.skuCode || '').trim().toUpperCase();
        if (key) currentMap.set(key, p);
      });

      let hasChanges = false;
      snapshot.docChanges().forEach((change) => {
        const rawData = change.doc.data() as GroheProduct;
        const { clean } = sanitizeProductRecord(rawData);

        const key = (clean?.skuCode || rawData.skuCode || change.doc.id).trim().toUpperCase();
        if (!key) return;

        if (change.type === 'added' || change.type === 'modified') {
          if (clean) {
            currentMap.set(key, clean);
            hasChanges = true;
          } else {
            currentMap.delete(key);
            hasChanges = true;
          }
        } else if (change.type === 'removed') {
          currentMap.delete(key);
          hasChanges = true;
        }
      });

      if (hasChanges) {
        cachedFirestoreProducts = Array.from(currentMap.values());
        saveCatalogToIndexedDb(cachedFirestoreProducts).catch(() => {});
        callback(cachedFirestoreProducts);
      }
    }
  }, async (err) => {
    if (isFirestoreQuotaExceededError(err)) {
      markCloudQuotaExceeded();
      console.warn("[Cloud Quota Notice] Product catalog listener: Firestore daily quota reached. Operating with cached catalog.");
      if (cachedFirestoreProducts && cachedFirestoreProducts.length > 0) {
        callback(cachedFirestoreProducts);
      } else {
        const dbProds = await loadCatalogFromIndexedDb();
        if (dbProds.length > 0) {
          cachedFirestoreProducts = dbProds;
          callback(dbProds);
        }
      }
    } else {
      console.warn("Firestore product snapshot warning:", err);
    }
  });
}

/**
 * Fetches all products from Firestore with automatic IndexedDB local fallback.
 */
export async function getFirestoreProducts(): Promise<GroheProduct[]> {
  if (cachedFirestoreProducts && cachedFirestoreProducts.length > 0) {
    if (isCloudQuotaExceeded()) {
      return cachedFirestoreProducts;
    }
  }

  if (isCloudQuotaExceeded()) {
    const localDb = await loadCatalogFromIndexedDb();
    if (localDb.length > 0) {
      cachedFirestoreProducts = localDb;
      return localDb;
    }
    return cachedFirestoreProducts || [];
  }

  try {
    const colRef = collection(db, PRODUCTS_COLLECTION);
    const snap = await getDocs(colRef);
    if (!snap.empty) {
      const list: GroheProduct[] = [];
      snap.forEach(docSnap => {
        const { clean } = sanitizeProductRecord(docSnap.data() as GroheProduct);
        if (clean) list.push(clean);
      });
      cachedFirestoreProducts = list;
      saveCatalogToIndexedDb(list).catch(() => {});
      return list;
    }
  } catch (e: any) {
    if (isFirestoreQuotaExceededError(e)) {
      markCloudQuotaExceeded();
      console.warn("[Cloud Quota Notice] Products fetch: Firestore daily quota reached. Using local cache.");
      const localDb = await loadCatalogFromIndexedDb();
      if (localDb.length > 0) {
        cachedFirestoreProducts = localDb;
        return localDb;
      }
      return cachedFirestoreProducts || [];
    }
    console.warn("Could not fetch products from Firestore", e);
  }

  const localDb = await loadCatalogFromIndexedDb();
  if (localDb.length > 0) {
    cachedFirestoreProducts = localDb;
    return localDb;
  }

  return cachedFirestoreProducts || [];
}

/**
 * Saves a list of imported Grohe products into Firestore in chunks.
 * Uses batch write with progress reporting.
 */
export async function saveProductsToFirestore(
  products: GroheProduct[],
  onProgress?: (saved: number, total: number) => void
): Promise<{ count: number; error?: string }> {
  if (isCloudQuotaExceeded()) {
    return { count: 0, error: 'Cloud daily quota reached (resets daily). Products remain available in your browser session.' };
  }

  try {
    const user = auth.currentUser;
    const uploadedBy = user?.email || 'sales_executive';
    const timestamp = new Date().toISOString();

    // Sanitize products first (guaranteeing zero corrupted CSV blobs or missing SKUs)
    const cleanList: GroheProduct[] = [];
    for (const p of products) {
      const { clean } = sanitizeProductRecord(p);
      if (clean) cleanList.push(clean);
    }

    if (cleanList.length === 0) {
      return { count: 0, error: 'No valid products to save after sanitization.' };
    }

    // Firestore batch limit is 500 operations per batch; using 400 for safety margin
    const batchSize = 400;
    let totalCommitted = 0;

    for (let i = 0; i < cleanList.length; i += batchSize) {
      const chunk = cleanList.slice(i, i + batchSize);
      const batch = writeBatch(db);

      for (const prod of chunk) {
        const cleanSku = prod.skuCode.trim();
        // Safe doc id (replace slashes or forbidden characters)
        const docId = cleanSku.replace(/[\/\.#$\[\]\s]/g, '_');
        const docRef = doc(db, PRODUCTS_COLLECTION, docId);

        batch.set(docRef, sanitizeForFirestore({
          ...prod,
          uploadedBy,
          updatedAt: timestamp
        }), { merge: true });
      }

      await batch.commit();
      totalCommitted += chunk.length;
      if (onProgress) {
        onProgress(totalCommitted, cleanList.length);
      }
    }

    return { count: cleanList.length };
  } catch (error: any) {
    if (isFirestoreQuotaExceededError(error)) {
      markCloudQuotaExceeded();
      console.warn("[Cloud Quota Notice] Products save: Firestore daily quota reached. Products remain in browser session.");
      return { count: 0, error: 'Cloud database daily quota reached. Products remain saved in this browser session.' };
    }
    console.warn("Notice writing products to Firestore:", error);
    return { count: 0, error: error.message || 'Failed to sync products to Firestore' };
  }
}

export interface CatalogAuditResult {
  totalAudited: number;
  corruptedFound: number;
  repairedCount: number;
  deletedCount: number;
  details: string[];
}

/**
 * Deep audits and cleans the Firestore products catalog.
 * Detects unparsed CSV text blobs, stub placeholder items (e.g. ITEM-1), and malformed doc IDs.
 * Repaired products are saved under clean IDs, while corrupted/junk document IDs are deleted.
 */
export async function auditAndCleanFirestoreProducts(): Promise<CatalogAuditResult> {
  const result: CatalogAuditResult = {
    totalAudited: 0,
    corruptedFound: 0,
    repairedCount: 0,
    deletedCount: 0,
    details: []
  };

  if (isCloudQuotaExceeded()) {
    result.details.push("Cloud database daily free quota reached. Operating safely with verified local catalog.");
    return result;
  }

  try {
    const colRef = collection(db, PRODUCTS_COLLECTION);
    const snap = await getDocs(colRef);
    result.totalAudited = snap.size;

    const toDeleteRefs: any[] = [];
    const toUpdateProducts: GroheProduct[] = [];

    snap.forEach(docSnap => {
      const data = docSnap.data() as GroheProduct;
      const docId = docSnap.id;
      
      const { clean, wasCorrupted, reason } = sanitizeProductRecord(data);

      const docIdIsCorrupted = 
        docId.startsWith('_') || 
        docId.includes(',') || 
        docId.startsWith('ITEM-') || 
        docId.includes('Selection') ||
        docId.length > 30;

      if (wasCorrupted || docIdIsCorrupted) {
        result.corruptedFound++;
        
        if (clean) {
          result.repairedCount++;
          result.details.push(`Repaired product "${data.skuCode || docId}" -> clean SKU "${clean.skuCode}" (${clean.description})`);
          
          if (docIdIsCorrupted) {
            toDeleteRefs.push(docSnap.ref);
          }
          toUpdateProducts.push(clean);
        } else {
          result.deletedCount++;
          result.details.push(`Removed junk/placeholder record "${data.skuCode || docId}" (${reason || 'unrecoverable'})`);
          toDeleteRefs.push(docSnap.ref);
        }
      }
    });

    // Execute deletions in batches
    for (let i = 0; i < toDeleteRefs.length; i += 400) {
      const chunk = toDeleteRefs.slice(i, i + 400);
      const batch = writeBatch(db);
      chunk.forEach(ref => batch.delete(ref));
      await batch.commit();
    }

    // Save repaired products with clean IDs
    if (toUpdateProducts.length > 0) {
      await saveProductsToFirestore(toUpdateProducts);
    }

    // Refresh memory cache
    const freshDocs = await getFirestoreProducts();
    cachedFirestoreProducts = freshDocs;

  } catch (err: any) {
    if (isFirestoreQuotaExceededError(err)) {
      markCloudQuotaExceeded();
      console.warn("[Cloud Quota Notice] Catalog audit & cleanup: Firestore daily quota reached.");
      result.details.push("Cloud database daily quota reached. Operating safely with verified local catalog.");
    } else {
      console.warn("Catalog audit & cleanup notice:", err);
      result.details.push(`Audit note: ${err.message || 'Completed with local catalog'}`);
    }
  }

  return result;
}

/**
 * Completely purges all product documents from Cloud Firestore products collection.
 * Uses 400-doc write batches for high performance and reliability.
 */
export async function clearAllFirestoreProducts(): Promise<{ deletedCount: number; error?: string }> {
  if (isCloudQuotaExceeded()) {
    return { deletedCount: 0, error: 'Cloud database daily quota reached. Please try again after quota resets.' };
  }

  try {
    const colRef = collection(db, PRODUCTS_COLLECTION);
    const snap = await getDocs(colRef);
    const total = snap.size;
    if (total === 0) {
      cachedFirestoreProducts = [];
      return { deletedCount: 0 };
    }

    const docs = snap.docs;
    for (let i = 0; i < docs.length; i += 400) {
      const chunk = docs.slice(i, i + 400);
      const batch = writeBatch(db);
      chunk.forEach(d => batch.delete(d.ref));
      await batch.commit();
    }

    cachedFirestoreProducts = [];
    return { deletedCount: total };
  } catch (err: any) {
    if (isFirestoreQuotaExceededError(err)) {
      markCloudQuotaExceeded();
      console.warn("[Cloud Quota Notice] Clear Firestore products: Firestore daily quota reached.");
      return { deletedCount: 0, error: 'Cloud daily quota reached. Please try again after quota resets.' };
    }
    console.warn("Notice clearing Firestore products collection:", err);
    return { deletedCount: 0, error: err.message };
  }
}

// -------------------------------------------------------------
// QUOTATIONS FIRESTORE INTEGRATION
// -------------------------------------------------------------

/**
 * Cache of known team member names by UID and Email to accurately resolve attribution
 */
let userNamesByUidCache = new Map<string, string>();
let userNamesByEmailCache = new Map<string, string>();

export async function fetchTeamUsersMap(): Promise<{ byUid: Map<string, string>; byEmail: Map<string, string> }> {
  if (isCloudQuotaExceeded()) {
    return { byUid: userNamesByUidCache, byEmail: userNamesByEmailCache };
  }

  try {
    const snap = await getDocs(collection(db, 'users'));
    const byUid = new Map<string, string>();
    const byEmail = new Map<string, string>();
    snap.forEach((d) => {
      const u = d.data() as TeamUserProfile;
      if (u.displayName && u.displayName.trim()) {
        const cleanName = u.displayName.trim();
        if (u.uid) byUid.set(u.uid, cleanName);
        if (u.email) byEmail.set(u.email.toLowerCase().trim(), cleanName);
      }
    });
    userNamesByUidCache = byUid;
    userNamesByEmailCache = byEmail;
    return { byUid, byEmail };
  } catch (err: any) {
    if (isFirestoreQuotaExceededError(err)) {
      markCloudQuotaExceeded();
      console.warn("[Cloud Quota Notice] Team users fetch: Firestore daily quota reached.");
    } else {
      console.warn("Could not fetch team users map:", err);
    }
    return { byUid: userNamesByUidCache, byEmail: userNamesByEmailCache };
  }
}

const ATTRIBUTION_REPAIR_THROTTLE_KEY = 'kp_last_quote_attribution_repair_time_v1';

/**
 * Retroactively audits and fixes any quotation documents where salesExecutive or version history
 * savedBy was saved as 'Showroom Manager' or generic placeholder instead of the real author name.
 */
export async function repairAndSyncQuoteAttributions(): Promise<{ repairedCount: number; repairedQuotes: string[] }> {
  // If cloud quota was exceeded, skip immediately to prevent failing queries
  if (isCloudQuotaExceeded()) {
    return { repairedCount: 0, repairedQuotes: [] };
  }

  // Throttle: avoid running on every login or re-render; run at most once every 12 hours
  try {
    const lastRun = typeof localStorage !== 'undefined' ? localStorage.getItem(ATTRIBUTION_REPAIR_THROTTLE_KEY) : null;
    if (lastRun) {
      const lastTime = parseInt(lastRun, 10);
      if (!isNaN(lastTime) && Date.now() - lastTime < 12 * 60 * 60 * 1000) {
        return { repairedCount: 0, repairedQuotes: [] };
      }
    }
  } catch (_) {}

  try {
    const { byUid, byEmail } = await fetchTeamUsersMap();
    const snap = await getDocs(collection(db, QUOTATIONS_COLLECTION));
    let repairedCount = 0;
    const repairedQuotes: string[] = [];

    for (const docSnap of snap.docs) {
      const q = docSnap.data() as Quotation;
      let needsUpdate = false;
      let targetName = '';

      // Find target name from UID or Email
      if (q.userId && byUid.has(q.userId)) {
        targetName = byUid.get(q.userId)!;
      } else if (q.userEmail && byEmail.has(q.userEmail.toLowerCase().trim())) {
        targetName = byEmail.get(q.userEmail.toLowerCase().trim())!;
      }

      // Check for generic/corrupted creator labels
      const currentExec = (q.salesExecutive || '').trim();
      const isGeneric = !currentExec || 
        currentExec === 'Showroom Manager' || 
        currentExec === 'Showroom Executive' || 
        currentExec === 'Sales Executive' || 
        currentExec === 'Team Member';

      let newExec = currentExec;
      if (isGeneric && targetName) {
        newExec = targetName;
        needsUpdate = true;
      }

      // Check version history for Showroom Manager / generic tags
      let updatedHistory = q.versionHistory;
      if (Array.isArray(q.versionHistory) && targetName) {
        let historyChanged = false;
        const newHist = q.versionHistory.map(vh => {
          const vhSavedBy = (vh.savedBy || '').trim();
          if (!vhSavedBy || vhSavedBy === 'Showroom Manager' || vhSavedBy === 'Showroom Executive' || vhSavedBy === 'Sales Executive') {
            historyChanged = true;
            return { ...vh, savedBy: targetName };
          }
          return vh;
        });
        if (historyChanged) {
          updatedHistory = newHist;
          needsUpdate = true;
        }
      }

      if (needsUpdate) {
        const updatePayload: Record<string, any> = {
          salesExecutive: newExec
        };
        if (updatedHistory) {
          updatePayload.versionHistory = updatedHistory;
        }
        await updateDoc(doc(db, QUOTATIONS_COLLECTION, docSnap.id), updatePayload);
        repairedCount++;
        repairedQuotes.push(`${q.quoteNumber || docSnap.id} -> ${newExec}`);
      }
    }

    if (typeof localStorage !== 'undefined') {
      try { localStorage.setItem(ATTRIBUTION_REPAIR_THROTTLE_KEY, String(Date.now())); } catch (_) {}
    }

    if (repairedCount > 0) {
      console.log(`[Quote Attribution Audit] Successfully retroactively corrected ${repairedCount} quotes:`, repairedQuotes);
    }
    return { repairedCount, repairedQuotes };
  } catch (err: any) {
    if (isFirestoreQuotaExceededError(err)) {
      markCloudQuotaExceeded();
      console.warn("[Cloud Quota Notice] Quote attribution audit deferred: Firestore daily quota reached.");
    } else {
      console.warn("Notice checking quote attributions:", err);
    }
    return { repairedCount: 0, repairedQuotes: [] };
  }
}

const CLOUD_QUOTES_CACHE_KEY = 'kp_studio_cached_cloud_quotes_v1';

/**
 * Gets instantly cached cloud quotations from local storage for zero-delay initial rendering.
 */
export function getCachedCloudQuotes(): SavedQuoteSummary[] {
  try {
    const raw = localStorage.getItem(CLOUD_QUOTES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

/**
 * Real-time listener for team quotes from Firestore.
 */
export function subscribeToQuotations(callback: (quotes: SavedQuoteSummary[]) => void): () => void {
  // Prime users map in background
  fetchTeamUsersMap().catch(() => {});

  if (isCloudQuotaExceeded()) {
    const cached = getCachedCloudQuotes();
    if (cached.length > 0) callback(cached);
    return () => {};
  }

  const colRef = collection(db, QUOTATIONS_COLLECTION);
  return onSnapshot(colRef, (snapshot) => {
    const quoteList: SavedQuoteSummary[] = [];
    snapshot.forEach(docSnap => {
      const rawData = docSnap.data();
      const q = normalizeQuote({ ...rawData, id: docSnap.id });
      const totals = calculateQuoteTotals(q);
      const historyCount = (q.versionHistory?.length || 0) + 1;

      // Resolve author name accurately
      let resolvedSalesExec = (q.salesExecutive || '').trim();
      if (!resolvedSalesExec || resolvedSalesExec === 'Showroom Manager' || resolvedSalesExec === 'Showroom Executive' || resolvedSalesExec === 'Team Member' || resolvedSalesExec === 'Sales Executive') {
        if (q.userId && userNamesByUidCache.has(q.userId)) {
          resolvedSalesExec = userNamesByUidCache.get(q.userId)!;
        } else if (q.userEmail && userNamesByEmailCache.has(q.userEmail.toLowerCase().trim())) {
          resolvedSalesExec = userNamesByEmailCache.get(q.userEmail.toLowerCase().trim())!;
        }
      }

      quoteList.push({
        id: q.id,
        quoteNumber: q.quoteNumber || 'KPS/DRAFT',
        version: q.version || 1,
        revisionNote: q.revisionNote || '',
        totalVersions: historyCount,
        customerName: q.customer?.name || 'Unnamed Customer',
        customerPhone: q.customer?.phone || '-',
        architectName: q.customer?.architectName || '',
        projectAddress: q.customer?.projectAddress || '',
        totalAmount: Math.round(totals.finalNetPayable),
        totalMrp: Math.round(totals.totalMrp),
        itemCount: totals.totalItemsCount,
        createdAt: q.createdAt || new Date().toISOString(),
        updatedAt: q.updatedAt || q.createdAt || new Date().toISOString(),
        salesExecutive: resolvedSalesExec || q.salesExecutive || q.userEmail || 'Team Member',
        userId: q.userId || '',
        userEmail: q.userEmail || '',
        status: q.status || 'draft',
        pipelineStatus: q.pipelineStatus || 'Draft',
        archived: q.archived === true || q.status === 'archived',
        versionHistory: q.versionHistory || [],
        followUps: q.followUps || [],
        nextFollowUpDate: q.nextFollowUpDate || '',
        lastFollowUpAt: q.lastFollowUpAt || '',
        lastFollowUpNote: q.lastFollowUpNote || '',
        lastFollowUpBy: q.lastFollowUpBy || ''
      });
    });

    quoteList.sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
    
    // Save to local cache mirror for instant startup rendering
    try {
      localStorage.setItem(CLOUD_QUOTES_CACHE_KEY, JSON.stringify(quoteList));
    } catch (e) {}

    callback(quoteList);
  }, (err) => {
    if (isFirestoreQuotaExceededError(err)) {
      markCloudQuotaExceeded();
      console.warn("[Cloud Quota Notice] Quotations listener: Firestore daily quota reached. Using cached quotes.");
      const localQuotes = getCachedCloudQuotes();
      if (localQuotes.length > 0) {
        callback(localQuotes);
      }
    } else {
      console.warn("Firestore quotations listener warning:", err);
    }
  });
}

/**
 * Logs a team follow-up entry on a quotation in Firestore and updates local caches optimistically.
 */
export async function addFollowUpToQuotationInFirestore(
  id: string,
  entry: FollowUpEntry,
  pipelineStatus?: PipelineStatus
): Promise<FollowUpEntry[]> {
  const nowIso = new Date().toISOString();
  const normStatus = pipelineStatus ? normalizePipelineStatus(pipelineStatus) : undefined;
  let updatedFollowUps: FollowUpEntry[] = [entry];

  // Optimistically update local cache mirror
  try {
    const raw = localStorage.getItem(CLOUD_QUOTES_CACHE_KEY);
    if (raw) {
      const list: SavedQuoteSummary[] = JSON.parse(raw);
      const idx = list.findIndex(q => q.id === id);
      if (idx >= 0) {
        const existing = Array.isArray(list[idx].followUps) ? list[idx].followUps! : [];
        updatedFollowUps = [entry, ...existing];
        list[idx].followUps = updatedFollowUps;
        if (entry.nextFollowUpDate !== undefined) {
          list[idx].nextFollowUpDate = entry.nextFollowUpDate;
        }
        list[idx].lastFollowUpAt = entry.createdAt;
        list[idx].lastFollowUpNote = entry.note;
        list[idx].lastFollowUpBy = entry.loggedBy;
        if (normStatus) list[idx].pipelineStatus = normStatus;
        list[idx].updatedAt = nowIso;
        localStorage.setItem(CLOUD_QUOTES_CACHE_KEY, JSON.stringify(list));
      }
    }
  } catch (e) {}

  addFollowUpToQuotationLocal(id, entry, normStatus);

  if (isCloudQuotaExceeded()) {
    return updatedFollowUps;
  }

  try {
    const docRef = doc(db, QUOTATIONS_COLLECTION, id);
    const snap = await getDoc(docRef);
    const existingCloud: FollowUpEntry[] = snap.exists() && Array.isArray(snap.data()?.followUps)
      ? snap.data()!.followUps
      : [];
    updatedFollowUps = [entry, ...existingCloud];

    const payload: Record<string, any> = {
      followUps: sanitizeForFirestore(updatedFollowUps),
      lastFollowUpAt: entry.createdAt,
      lastFollowUpNote: entry.note,
      lastFollowUpBy: entry.loggedBy,
      updatedAt: nowIso
    };
    if (entry.nextFollowUpDate !== undefined) {
      payload.nextFollowUpDate = entry.nextFollowUpDate;
    }
    if (normStatus) {
      payload.pipelineStatus = normStatus;
    }

    await setDoc(docRef, sanitizeForFirestore(payload), { merge: true });
    return updatedFollowUps;
  } catch (err) {
    if (isFirestoreQuotaExceededError(err)) {
      markCloudQuotaExceeded();
      console.warn("[Cloud Quota Notice] Follow-up save: Firestore daily quota reached. Saved in local cache.");
      return updatedFollowUps;
    }
    console.warn("Notice saving follow-up to Firestore:", err);
    throw err;
  }
}

/**
 * Updates pipeline status of a quote in Firestore and local mirror.
 */
export async function updateQuotationPipelineStatusInFirestore(
  id: string, 
  pipelineStatus: PipelineStatus
): Promise<void> {
  const normStatus = normalizePipelineStatus(pipelineStatus);
  const nowIso = new Date().toISOString();

  // Optimistically update local cache mirror
  try {
    const raw = localStorage.getItem(CLOUD_QUOTES_CACHE_KEY);
    if (raw) {
      const list: SavedQuoteSummary[] = JSON.parse(raw);
      const idx = list.findIndex(q => q.id === id);
      if (idx >= 0) {
        list[idx].pipelineStatus = normStatus;
        list[idx].updatedAt = nowIso;
        localStorage.setItem(CLOUD_QUOTES_CACHE_KEY, JSON.stringify(list));
      }
    }
  } catch (e) {}

  updateQuotationPipelineStatusInLocalStorage(id, normStatus);

  if (isCloudQuotaExceeded()) {
    return;
  }

  try {
    const docRef = doc(db, QUOTATIONS_COLLECTION, id);
    await updateDoc(docRef, {
      pipelineStatus: normStatus,
      updatedAt: nowIso
    });
  } catch (err) {
    if (isFirestoreQuotaExceededError(err)) {
      markCloudQuotaExceeded();
      console.warn("[Cloud Quota Notice] Pipeline status update: Firestore daily quota reached. Saved in local cache.");
      return;
    }
    console.warn("Notice updating quote pipeline status in Firestore:", err);
    throw err;
  }
}

/**
 * Archives or restores a quotation in Firestore and local mirror.
 */
export async function archiveQuotationInFirestore(
  id: string, 
  isArchived: boolean = true
): Promise<void> {
  const nowIso = new Date().toISOString();

  // Optimistically update local cache mirror
  try {
    const raw = localStorage.getItem(CLOUD_QUOTES_CACHE_KEY);
    if (raw) {
      const list: SavedQuoteSummary[] = JSON.parse(raw);
      const idx = list.findIndex(q => q.id === id);
      if (idx >= 0) {
        list[idx].archived = isArchived;
        if (isArchived) {
          list[idx].status = 'archived';
        } else if (list[idx].status === 'archived') {
          list[idx].status = 'draft';
        }
        list[idx].updatedAt = nowIso;
        localStorage.setItem(CLOUD_QUOTES_CACHE_KEY, JSON.stringify(list));
      }
    }
  } catch (e) {}

  archiveQuotationInLocalStorage(id, isArchived);

  if (isCloudQuotaExceeded()) {
    return;
  }

  try {
    const docRef = doc(db, QUOTATIONS_COLLECTION, id);
    await updateDoc(docRef, {
      archived: isArchived,
      status: isArchived ? 'archived' : 'draft',
      updatedAt: nowIso
    });
  } catch (err) {
    if (isFirestoreQuotaExceededError(err)) {
      markCloudQuotaExceeded();
      console.warn("[Cloud Quota Notice] Archive status update: Firestore daily quota reached. Saved in local cache.");
      return;
    }
    console.warn("Notice updating archive status in Firestore:", err);
    throw err;
  }
}

/**
 * Saves quotation to Firestore with user information.
 */
export async function saveQuotationToFirestore(
  quote: Quotation, 
  createNewVersion: boolean = false,
  authorName?: string,
  authorEmail?: string,
  revisionNote?: string
): Promise<Quotation> {
  const user = auth.currentUser;
  const resolvedAuthorName = authorName?.trim() || user?.displayName?.trim() || user?.email?.split('@')[0] || quote.salesExecutive || '';
  const resolvedAuthorEmail = authorEmail?.trim() || user?.email || quote.userEmail || '';
  
  let finalQuote: Quotation = normalizeQuote(quote);

  if (createNewVersion) {
    finalQuote = createQuoteRevision(finalQuote, resolvedAuthorName, resolvedAuthorEmail, revisionNote);
  } else {
    finalQuote.updatedAt = new Date().toISOString();
    if (!finalQuote.version) finalQuote.version = 1;
  }

  // Tag author info
  if (user) {
    finalQuote.userId = user.uid;
    finalQuote.userEmail = user.email || '';
  }
  if (resolvedAuthorName && (!finalQuote.salesExecutive || finalQuote.salesExecutive === 'Showroom Manager' || finalQuote.salesExecutive === 'Showroom Executive' || finalQuote.salesExecutive === 'Sales Executive')) {
    finalQuote.salesExecutive = resolvedAuthorName;
  }

  if (isCloudQuotaExceeded()) {
    return finalQuote;
  }

  try {
    const docRef = doc(db, QUOTATIONS_COLLECTION, finalQuote.id);
    const sanitizedPayload = sanitizeForFirestore(finalQuote);
    await setDoc(docRef, sanitizedPayload, { merge: true });
  } catch (err) {
    if (isFirestoreQuotaExceededError(err)) {
      markCloudQuotaExceeded();
      console.warn("[Cloud Quota Notice] Save quote: Firestore daily quota reached. Quote saved safely in local storage.");
      return finalQuote;
    }
    console.warn("Notice saving quote to Firestore:", err);
    throw err;
  }

  return finalQuote;
}

/**
 * Loads a full quotation document from Firestore.
 */
export async function loadQuotationFromFirestore(id: string): Promise<Quotation | null> {
  if (isCloudQuotaExceeded()) {
    return null;
  }

  try {
    const docRef = doc(db, QUOTATIONS_COLLECTION, id);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return normalizeQuote({ ...snap.data(), id: snap.id });
    }
  } catch (err) {
    if (isFirestoreQuotaExceededError(err)) {
      markCloudQuotaExceeded();
      console.warn("[Cloud Quota Notice] Load quote: Firestore daily quota reached.");
    } else {
      console.warn("Notice loading quotation from Firestore:", err);
    }
  }
  return null;
}

/**
 * Deletes quotation from Firestore.
 */
export async function deleteQuotationFromFirestore(id: string): Promise<void> {
  if (isCloudQuotaExceeded()) {
    return;
  }

  try {
    const docRef = doc(db, QUOTATIONS_COLLECTION, id);
    await deleteDoc(docRef);
  } catch (err) {
    if (isFirestoreQuotaExceededError(err)) {
      markCloudQuotaExceeded();
      console.warn("[Cloud Quota Notice] Delete quote: Firestore daily quota reached.");
      return;
    }
    console.warn("Notice deleting quotation from Firestore:", err);
    throw err;
  }
}

// -------------------------------------------------------------
// SHOWROOM CONFIGURATION FIRESTORE INTEGRATION
// -------------------------------------------------------------

export async function getShowroomInfoFromFirestore(): Promise<ShowroomInfo> {
  if (isCloudQuotaExceeded()) {
    return DEFAULT_SHOWROOM_INFO;
  }

  try {
    const docRef = doc(db, 'showroom', SHOWROOM_DOC);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return snap.data() as ShowroomInfo;
    }
  } catch (e: any) {
    if (isFirestoreQuotaExceededError(e)) {
      markCloudQuotaExceeded();
      console.warn("[Cloud Quota Notice] Get showroom info: Firestore daily quota reached.");
    } else {
      console.warn("Using default showroom info", e);
    }
  }
  return DEFAULT_SHOWROOM_INFO;
}

export async function saveShowroomInfoToFirestore(info: ShowroomInfo): Promise<void> {
  if (isCloudQuotaExceeded()) {
    return;
  }

  try {
    const docRef = doc(db, 'showroom', SHOWROOM_DOC);
    await setDoc(docRef, sanitizeForFirestore(info), { merge: true });
  } catch (e: any) {
    if (isFirestoreQuotaExceededError(e)) {
      markCloudQuotaExceeded();
      console.warn("[Cloud Quota Notice] Save showroom info: Firestore daily quota reached. Saved in local storage.");
      return;
    }
    console.warn("Notice saving showroom info to Firestore", e);
    throw e;
  }
}
