import { supabase } from './supabase';
import {
  Quotation,
  SavedQuoteSummary,
  GroheProduct,
  ShowroomInfo,
  TeamUserProfile,
  PipelineStatus,
  FollowUpEntry
} from '../types';
import {
  DEFAULT_SHOWROOM_INFO,
  createQuoteRevision,
  archiveQuotation as archiveQuotationInLocalStorage,
  updateQuotationPipelineStatus as updateQuotationPipelineStatusInLocalStorage,
  addFollowUpToQuotationLocal
} from './storage';
import { normalizeQuote, calculateQuoteTotals } from '../utils/quoteUtils';
import { normalizePipelineStatus } from '../utils/pipelineUtils';
import { sanitizeProductRecord } from '../utils/productSanitizer';
import { loadCatalogFromIndexedDb, saveCatalogToIndexedDb, clearCatalogInIndexedDb } from './catalogIndexedDb';

const SHOWROOM_DOC = 'config';

// Clear any legacy Firestore quota session lockouts automatically
try {
  if (typeof sessionStorage !== 'undefined') {
    sessionStorage.removeItem('kp_firestore_quota_until');
  }
} catch (_) {}

// -------------------------------------------------------------
// COMPATIBILITY HELPERS (Supabase Free has unlimited row reads)
// -------------------------------------------------------------
export function isCloudQuotaExceeded(): boolean {
  return false;
}

export function markCloudQuotaExceeded(): void {
  // No-op on Supabase Postgres
}

export function isFirestoreQuotaExceededError(_err: any): boolean {
  return false;
}

// -------------------------------------------------------------
// PRODUCT CATALOG SUPABASE INTEGRATION
// -------------------------------------------------------------

let cachedFirestoreProducts: GroheProduct[] | null = null;
const CATALOG_LAST_SYNC_KEY = 'kp_catalog_last_sync_iso_supabase_v1';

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

function mapRowToGroheProduct(row: any): GroheProduct {
  return {
    skuCode: row.sku_code || row.doc_id || '',
    description: row.description || '',
    designGroup: row.design_group || '',
    brand: row.brand || undefined,
    priceSegment: row.price_segment || undefined,
    mrp: Number(row.mrp) || 0,
    dp: Number(row.dp) || 0,
    status: row.status || undefined,
    countryOfOrigin: row.country_of_origin || undefined,
    productType: row.product_type || undefined,
    productTypeGroup: row.product_type_group || undefined,
    finish: row.finish || undefined,
    imageUrl: row.image_url || undefined,
    hasPhoto: Boolean(row.has_photo),
    features: Array.isArray(row.features) ? row.features : undefined,
    divisions: Array.isArray(row.divisions) ? row.divisions : undefined,
    uploadedBy: row.uploaded_by || undefined,
    updatedAt: row.updated_at || undefined
  };
}

function mapGroheProductToRow(prod: GroheProduct, uploadedBy: string, timestamp: string) {
  const cleanSku = prod.skuCode.trim();
  const docId = cleanSku.replace(/[\/\.#$\[\]\s]/g, '_');
  return {
    doc_id: docId,
    sku_code: cleanSku,
    description: prod.description || '',
    design_group: prod.designGroup || '',
    brand: prod.brand || null,
    price_segment: prod.priceSegment || null,
    mrp: Number(prod.mrp) || 0,
    dp: Number(prod.dp) || 0,
    status: prod.status || 'Active',
    country_of_origin: prod.countryOfOrigin || null,
    product_type: prod.productType || null,
    product_type_group: prod.productTypeGroup || null,
    finish: prod.finish || null,
    image_url: prod.imageUrl || null,
    has_photo: Boolean(prod.hasPhoto),
    features: Array.isArray(prod.features) ? prod.features : [],
    ...(Array.isArray(prod.divisions) && prod.divisions.length > 0 ? { divisions: prod.divisions } : {}),
    uploaded_by: prod.uploadedBy || uploadedBy,
    updated_at: prod.updatedAt || timestamp
  };
}

async function fetchPaginatedProducts(sinceIso?: string | null): Promise<any[]> {
  const pageSize = 1000;
  let offset = 0;
  const allRows: any[] = [];

  while (true) {
    let q = supabase
      .from('products')
      .select('*')
      .order('doc_id', { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (sinceIso) {
      q = q.gt('updated_at', sinceIso);
    }

    const { data, error } = await q;
    if (error) throw error;

    const batch = data || [];
    allRows.push(...batch);
    if (batch.length < pageSize) break;
    offset += pageSize;
  }

  return allRows;
}

/**
 * Loads the product catalog instantaneously from IndexedDB and performs an incremental
 * Supabase delta sync (`updated_at > lastSyncIso`) instead of re-reading all 7,000+ SKUs
 * on every session. Falls back to paginated full fetch when local cache is empty.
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

  const lastSyncIso = forceFull ? null : getCatalogLastSyncIso();

  try {
    if (localCached.length > 0 && lastSyncIso && !forceFull) {
      const deltaRows = await fetchPaginatedProducts(lastSyncIso);
      if (deltaRows.length === 0) {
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

      for (const row of deltaRows) {
        const { clean } = sanitizeProductRecord(mapRowToGroheProduct(row));
        if (clean) {
          const key = clean.skuCode.trim().toUpperCase();
          mergedMap.set(key, clean);
          changedClean.push(clean);
          if (clean.updatedAt && clean.updatedAt > maxUpdatedAt) {
            maxUpdatedAt = clean.updatedAt;
          }
        }
      }

      const mergedList = Array.from(mergedMap.values());
      cachedFirestoreProducts = mergedList;
      if (changedClean.length > 0) {
        await saveCatalogToIndexedDb(changedClean);
      }
      setCatalogLastSyncIso(maxUpdatedAt || new Date().toISOString());
      onCatalogReady(mergedList);
      return { syncedCount: changedClean.length, mode: 'delta' };
    }

    // Full paginated hydration when IndexedDB is empty or full resync requested
    const fullRows = await fetchPaginatedProducts(null);
    if (fullRows.length > 0) {
      const fullList: GroheProduct[] = [];
      let maxUpdatedAt = '';
      for (const row of fullRows) {
        const { clean } = sanitizeProductRecord(mapRowToGroheProduct(row));
        if (clean) {
          fullList.push(clean);
          if (clean.updatedAt && clean.updatedAt > maxUpdatedAt) {
            maxUpdatedAt = clean.updatedAt;
          }
        }
      }
      cachedFirestoreProducts = fullList;
      await saveCatalogToIndexedDb(fullList);
      setCatalogLastSyncIso(maxUpdatedAt || new Date().toISOString());
      onCatalogReady(fullList);
      return { syncedCount: fullList.length, mode: 'full' };
    }
  } catch (err: any) {
    console.warn('Catalog delta sync warning:', err);
  }

  return { syncedCount: localCached.length, mode: 'cache' };
}

/**
 * Subscribes to product catalog updates via initial delta sync + Realtime changes.
 */
export function subscribeToProducts(callback: (products: GroheProduct[]) => void): () => void {
  syncProductsDeltaFromFirestore(callback).catch(() => {});

  const channel = supabase
    .channel('products_catalog_sync')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'products' },
      async (payload) => {
        if (!cachedFirestoreProducts) {
          cachedFirestoreProducts = await loadCatalogFromIndexedDb();
        }
        const currentMap = new Map<string, GroheProduct>();
        (cachedFirestoreProducts || []).forEach((p) => {
          const key = (p.skuCode || '').trim().toUpperCase();
          if (key) currentMap.set(key, p);
        });

        if (payload.eventType === 'DELETE') {
          const oldRow: any = payload.old || {};
          const key = (oldRow.sku_code || oldRow.doc_id || '').trim().toUpperCase();
          if (key) currentMap.delete(key);
        } else {
          const newRow: any = payload.new;
          if (newRow) {
            const { clean } = sanitizeProductRecord(mapRowToGroheProduct(newRow));
            if (clean) {
              const key = clean.skuCode.trim().toUpperCase();
              currentMap.set(key, clean);
              await saveCatalogToIndexedDb([clean]).catch(() => {});
            }
          }
        }

        cachedFirestoreProducts = Array.from(currentMap.values());
        callback(cachedFirestoreProducts);
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel).catch(() => {});
  };
}

/**
 * Fetches all products from Supabase with automatic IndexedDB local fallback.
 */
export async function getFirestoreProducts(): Promise<GroheProduct[]> {
  try {
    const rows = await fetchPaginatedProducts(null);
    if (rows.length > 0) {
      const list: GroheProduct[] = [];
      for (const row of rows) {
        const { clean } = sanitizeProductRecord(mapRowToGroheProduct(row));
        if (clean) list.push(clean);
      }
      cachedFirestoreProducts = list;
      saveCatalogToIndexedDb(list).catch(() => {});
      return list;
    }
  } catch (e: any) {
    console.warn('Could not fetch products from Supabase:', e);
  }

  const localDb = await loadCatalogFromIndexedDb();
  if (localDb.length > 0) {
    cachedFirestoreProducts = localDb;
    return localDb;
  }

  return cachedFirestoreProducts || [];
}

/**
 * Saves a list of imported products into Supabase in chunks.
 */
export async function saveProductsToFirestore(
  products: GroheProduct[],
  onProgress?: (saved: number, total: number) => void
): Promise<{ count: number; error?: string }> {
  try {
    const { data: userData } = await supabase.auth.getUser();
    const uploadedBy = userData?.user?.email || 'sales_executive';
    const timestamp = new Date().toISOString();

    const cleanList: GroheProduct[] = [];
    for (const p of products) {
      const { clean } = sanitizeProductRecord(p);
      if (clean) cleanList.push(clean);
    }

    if (cleanList.length === 0) {
      return { count: 0, error: 'No valid products to save after sanitization.' };
    }

    const batchSize = 400;
    let totalCommitted = 0;

    for (let i = 0; i < cleanList.length; i += batchSize) {
      const chunk = cleanList.slice(i, i + batchSize);
      const rows = chunk.map((prod) => mapGroheProductToRow(prod, uploadedBy, timestamp));

      const { error } = await supabase
        .from('products')
        .upsert(rows, { onConflict: 'doc_id' });

      if (error) throw error;

      totalCommitted += chunk.length;
      if (onProgress) {
        onProgress(totalCommitted, cleanList.length);
      }
    }

    return { count: cleanList.length };
  } catch (error: any) {
    console.warn('Notice writing products to Supabase:', error);
    return { count: 0, error: error.message || 'Failed to sync products to Supabase' };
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
 * Deep audits and cleans the Supabase products catalog.
 */
export async function auditAndCleanFirestoreProducts(): Promise<CatalogAuditResult> {
  const result: CatalogAuditResult = {
    totalAudited: 0,
    corruptedFound: 0,
    repairedCount: 0,
    deletedCount: 0,
    details: []
  };

  try {
    const rows = await fetchPaginatedProducts(null);
    result.totalAudited = rows.length;

    const toDeleteIds: string[] = [];
    const toUpdateProducts: GroheProduct[] = [];

    for (const row of rows) {
      const data = mapRowToGroheProduct(row);
      const docId: string = row.doc_id || '';

      const { clean, wasCorrupted, reason } = sanitizeProductRecord(data);

      const isTileRow = String(row.product_type_group || '').toUpperCase() === 'TILES';
      const docIdIsCorrupted =
        docId.startsWith('_') ||
        docId.includes(',') ||
        docId.startsWith('ITEM-') ||
        docId.includes('Selection') ||
        (!isTileRow && docId.length > 30);

      if (wasCorrupted || docIdIsCorrupted) {
        result.corruptedFound++;

        if (clean) {
          result.repairedCount++;
          result.details.push(
            `Repaired product "${data.skuCode || docId}" -> clean SKU "${clean.skuCode}" (${clean.description})`
          );

          if (docIdIsCorrupted) {
            toDeleteIds.push(docId);
          }
          toUpdateProducts.push(clean);
        } else {
          result.deletedCount++;
          result.details.push(
            `Removed junk/placeholder record "${data.skuCode || docId}" (${reason || 'unrecoverable'})`
          );
          toDeleteIds.push(docId);
        }
      }
    }

    for (let i = 0; i < toDeleteIds.length; i += 200) {
      const chunk = toDeleteIds.slice(i, i + 200);
      await supabase.from('products').delete().in('doc_id', chunk);
    }

    if (toUpdateProducts.length > 0) {
      await saveProductsToFirestore(toUpdateProducts);
    }

    const freshDocs = await getFirestoreProducts();
    cachedFirestoreProducts = freshDocs;
  } catch (err: any) {
    console.warn('Catalog audit & cleanup notice:', err);
    result.details.push(`Audit note: ${err.message || 'Completed with local catalog'}`);
  }

  return result;
}

/**
 * Completely purges all product rows from Supabase products table.
 */
export async function clearAllFirestoreProducts(): Promise<{ deletedCount: number; error?: string }> {
  try {
    const rows = await fetchPaginatedProducts(null);
    const total = rows.length;
    if (total === 0) {
      cachedFirestoreProducts = [];
      await clearCatalogInIndexedDb().catch(() => {});
      clearCatalogLastSyncIso();
      return { deletedCount: 0 };
    }

    const ids = rows.map((r) => r.doc_id);
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const { error } = await supabase.from('products').delete().in('doc_id', chunk);
      if (error) throw error;
    }

    cachedFirestoreProducts = [];
    await clearCatalogInIndexedDb().catch(() => {});
    clearCatalogLastSyncIso();
    return { deletedCount: total };
  } catch (err: any) {
    console.warn('Notice clearing Supabase products table:', err);
    return { deletedCount: 0, error: err.message };
  }
}

// -------------------------------------------------------------
// QUOTATIONS SUPABASE INTEGRATION
// -------------------------------------------------------------

let userNamesByUidCache = new Map<string, string>();
let userNamesByEmailCache = new Map<string, string>();

export async function fetchTeamUsersMap(): Promise<{ byUid: Map<string, string>; byEmail: Map<string, string> }> {
  try {
    const { data, error } = await supabase
      .from('team_users')
      .select('uid, email, display_name');

    if (error) throw error;

    const byUid = new Map<string, string>();
    const byEmail = new Map<string, string>();
    (data || []).forEach((u: any) => {
      const cleanName = (u.display_name || '').trim();
      if (cleanName) {
        if (u.uid) byUid.set(u.uid, cleanName);
        if (u.email) byEmail.set(String(u.email).toLowerCase().trim(), cleanName);
      }
    });
    userNamesByUidCache = byUid;
    userNamesByEmailCache = byEmail;
    return { byUid, byEmail };
  } catch (err: any) {
    console.warn('Could not fetch team users map:', err);
    return { byUid: userNamesByUidCache, byEmail: userNamesByEmailCache };
  }
}

const ATTRIBUTION_REPAIR_THROTTLE_KEY = 'kp_last_quote_attribution_repair_time_v1';

/**
 * Retroactively audits and fixes quotation records where salesExecutive or version history
 * savedBy was stored as a generic placeholder instead of the real author name.
 */
export async function repairAndSyncQuoteAttributions(): Promise<{ repairedCount: number; repairedQuotes: string[] }> {
  try {
    const lastRun =
      typeof localStorage !== 'undefined' ? localStorage.getItem(ATTRIBUTION_REPAIR_THROTTLE_KEY) : null;
    if (lastRun) {
      const lastTime = parseInt(lastRun, 10);
      if (!isNaN(lastTime) && Date.now() - lastTime < 12 * 60 * 60 * 1000) {
        return { repairedCount: 0, repairedQuotes: [] };
      }
    }
  } catch (_) {}

  try {
    const { byUid, byEmail } = await fetchTeamUsersMap();
    const { data, error } = await supabase.from('quotations').select('id, quote_number, sales_executive, user_id, user_email, payload');
    if (error) throw error;

    let repairedCount = 0;
    const repairedQuotes: string[] = [];

    for (const row of data || []) {
      const q = (row.payload || {}) as Quotation;
      let needsUpdate = false;
      let targetName = '';

      const uid = row.user_id || q.userId;
      const email = (row.user_email || q.userEmail || '').toLowerCase().trim();

      if (uid && byUid.has(uid)) {
        targetName = byUid.get(uid)!;
      } else if (email && byEmail.has(email)) {
        targetName = byEmail.get(email)!;
      }

      const currentExec = (row.sales_executive || q.salesExecutive || '').trim();
      const isGeneric =
        !currentExec ||
        currentExec === 'Showroom Manager' ||
        currentExec === 'Showroom Executive' ||
        currentExec === 'Sales Executive' ||
        currentExec === 'Team Member';

      let newExec = currentExec;
      if (isGeneric && targetName) {
        newExec = targetName;
        needsUpdate = true;
      }

      let updatedHistory = q.versionHistory;
      if (Array.isArray(q.versionHistory) && targetName) {
        let historyChanged = false;
        const newHist = q.versionHistory.map((vh) => {
          const vhSavedBy = (vh.savedBy || '').trim();
          if (
            !vhSavedBy ||
            vhSavedBy === 'Showroom Manager' ||
            vhSavedBy === 'Showroom Executive' ||
            vhSavedBy === 'Sales Executive'
          ) {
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
        const nextPayload = {
          ...q,
          salesExecutive: newExec,
          ...(updatedHistory ? { versionHistory: updatedHistory } : {})
        };
        await supabase
          .from('quotations')
          .update({
            sales_executive: newExec,
            payload: nextPayload
          })
          .eq('id', row.id);
        repairedCount++;
        repairedQuotes.push(`${row.quote_number || row.id} -> ${newExec}`);
      }
    }

    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(ATTRIBUTION_REPAIR_THROTTLE_KEY, String(Date.now()));
      } catch (_) {}
    }

    return { repairedCount, repairedQuotes };
  } catch (err: any) {
    console.warn('Notice checking quote attributions:', err);
    return { repairedCount: 0, repairedQuotes: [] };
  }
}

const CLOUD_QUOTES_CACHE_KEY = 'kp_studio_cached_cloud_quotes_supabase_v1';

export function getCachedCloudQuotes(): SavedQuoteSummary[] {
  try {
    const raw = localStorage.getItem(CLOUD_QUOTES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function mapQuotationRowToSummary(row: any): SavedQuoteSummary {
  const payload = row.payload || {};
  const q = normalizeQuote({ ...payload, id: row.id });
  const versionHistory = Array.isArray(row.versionHistory)
    ? row.versionHistory
    : Array.isArray(q.versionHistory)
    ? q.versionHistory
    : [];
  const followUps = Array.isArray(row.followUps)
    ? row.followUps
    : Array.isArray(q.followUps)
    ? q.followUps
    : [];

  let resolvedSalesExec = (row.sales_executive || q.salesExecutive || '').trim();
  const uid = row.user_id || q.userId || '';
  const email = (row.user_email || q.userEmail || '').toLowerCase().trim();
  if (
    !resolvedSalesExec ||
    resolvedSalesExec === 'Showroom Manager' ||
    resolvedSalesExec === 'Showroom Executive' ||
    resolvedSalesExec === 'Team Member' ||
    resolvedSalesExec === 'Sales Executive'
  ) {
    if (uid && userNamesByUidCache.has(uid)) {
      resolvedSalesExec = userNamesByUidCache.get(uid)!;
    } else if (email && userNamesByEmailCache.has(email)) {
      resolvedSalesExec = userNamesByEmailCache.get(email)!;
    }
  }

  return {
    id: row.id,
    quoteDivision: row.division === 'tiles' || row.quoteDivision === 'tiles' || q.quoteDivision === 'tiles' ? 'tiles' : 'bathware',
    quoteNumber: row.quote_number || q.quoteNumber || 'KPS/DRAFT',
    version: row.version || q.version || 1,
    revisionNote: row.revision_note ?? q.revisionNote ?? '',
    totalVersions: versionHistory.length + 1,
    customerName: row.customer_name || q.customer?.name || 'Unnamed Customer',
    customerPhone: row.customer_phone || q.customer?.phone || '-',
    architectName: row.architect_name ?? q.customer?.architectName ?? '',
    projectAddress: row.project_address ?? q.customer?.projectAddress ?? '',
    totalAmount: Number(row.total_amount ?? Math.round(calculateQuoteTotals(q).finalNetPayable)),
    totalMrp: Number(row.total_mrp ?? Math.round(calculateQuoteTotals(q).totalMrp)),
    itemCount: Number(row.item_count ?? calculateQuoteTotals(q).totalItemsCount),
    createdAt: row.created_at || q.createdAt || new Date().toISOString(),
    updatedAt: row.updated_at || q.updatedAt || row.created_at || new Date().toISOString(),
    salesExecutive: resolvedSalesExec || row.user_email || 'Team Member',
    userId: uid,
    userEmail: row.user_email || q.userEmail || '',
    status: (row.status || q.status || 'draft') as SavedQuoteSummary['status'],
    pipelineStatus: normalizePipelineStatus(row.pipeline_status || q.pipelineStatus || 'Draft'),
    archived: Boolean(row.archived ?? q.archived ?? row.status === 'archived'),
    versionHistory,
    followUps,
    nextFollowUpDate: row.next_follow_up_date ?? q.nextFollowUpDate ?? '',
    lastFollowUpAt: row.last_follow_up_at ?? q.lastFollowUpAt ?? '',
    lastFollowUpNote: row.last_follow_up_note ?? q.lastFollowUpNote ?? '',
    lastFollowUpBy: row.last_follow_up_by ?? q.lastFollowUpBy ?? ''
  };
}

/**
 * Real-time listener for team quotes from Supabase.
 */
export function subscribeToQuotations(callback: (quotes: SavedQuoteSummary[]) => void): () => void {
  let active = true;

  const fetchQuotes = async () => {
    try {
      await fetchTeamUsersMap().catch(() => {});
      const { data, error } = await supabase
        .from('quotations')
        .select(
          'id, division, quote_number, version, revision_note, customer_name, customer_phone, architect_name, project_address, total_amount, total_mrp, item_count, sales_executive, user_id, user_email, status, pipeline_status, archived, next_follow_up_date, last_follow_up_at, last_follow_up_note, last_follow_up_by, created_at, updated_at, quoteDivision:payload->>quoteDivision, versionHistory:payload->versionHistory, followUps:payload->followUps'
        )
        .order('updated_at', { ascending: false });

      if (error) throw error;

      const quoteList = (data || []).map(mapQuotationRowToSummary);
      quoteList.sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt).getTime() -
          new Date(a.updatedAt || a.createdAt).getTime()
      );

      try {
        localStorage.setItem(CLOUD_QUOTES_CACHE_KEY, JSON.stringify(quoteList));
      } catch {}

      if (active) callback(quoteList);
    } catch (err) {
      console.warn('Supabase quotations fetch warning:', err);
      const localQuotes = getCachedCloudQuotes();
      if (active && localQuotes.length > 0) {
        callback(localQuotes);
      } else if (active) {
        callback([]);
      }
    }
  };

  fetchQuotes();

  const channel = supabase
    .channel('quotations_live_feed')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'quotations' },
      () => {
        fetchQuotes();
      }
    )
    .subscribe();

  return () => {
    active = false;
    supabase.removeChannel(channel).catch(() => {});
  };
}

/**
 * Logs a team follow-up entry on a quotation in Supabase and updates local caches optimistically.
 */
export async function addFollowUpToQuotationInFirestore(
  id: string,
  entry: FollowUpEntry,
  pipelineStatus?: PipelineStatus
): Promise<FollowUpEntry[]> {
  const nowIso = new Date().toISOString();
  const normStatus = pipelineStatus ? normalizePipelineStatus(pipelineStatus) : undefined;
  let updatedFollowUps: FollowUpEntry[] = [entry];

  try {
    const raw = localStorage.getItem(CLOUD_QUOTES_CACHE_KEY);
    if (raw) {
      const list: SavedQuoteSummary[] = JSON.parse(raw);
      const idx = list.findIndex((q) => q.id === id);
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
  } catch {}

  addFollowUpToQuotationLocal(id, entry, normStatus);

  try {
    const { data: existingRow, error: fetchErr } = await supabase
      .from('quotations')
      .select('payload')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr) throw fetchErr;

    const existingPayload = (existingRow?.payload || {}) as Quotation;
    const existingCloud: FollowUpEntry[] = Array.isArray(existingPayload.followUps)
      ? existingPayload.followUps
      : [];
    updatedFollowUps = [entry, ...existingCloud];

    const nextPayload: Record<string, any> = {
      ...existingPayload,
      followUps: updatedFollowUps,
      lastFollowUpAt: entry.createdAt,
      lastFollowUpNote: entry.note,
      lastFollowUpBy: entry.loggedBy,
      updatedAt: nowIso
    };
    if (entry.nextFollowUpDate !== undefined) {
      nextPayload.nextFollowUpDate = entry.nextFollowUpDate;
    }
    if (normStatus) {
      nextPayload.pipelineStatus = normStatus;
    }

    const updateCols: Record<string, any> = {
      last_follow_up_at: entry.createdAt,
      last_follow_up_note: entry.note,
      last_follow_up_by: entry.loggedBy,
      updated_at: nowIso,
      payload: nextPayload
    };
    if (entry.nextFollowUpDate !== undefined) {
      updateCols.next_follow_up_date = entry.nextFollowUpDate;
    }
    if (normStatus) {
      updateCols.pipeline_status = normStatus;
    }

    const { error: updErr } = await supabase
      .from('quotations')
      .update(updateCols)
      .eq('id', id);

    if (updErr) throw updErr;
    return updatedFollowUps;
  } catch (err) {
    console.warn('Notice saving follow-up to Supabase:', err);
    throw err;
  }
}

/**
 * Updates pipeline status of a quote in Supabase and local mirror.
 */
export async function updateQuotationPipelineStatusInFirestore(
  id: string,
  pipelineStatus: PipelineStatus
): Promise<void> {
  const normStatus = normalizePipelineStatus(pipelineStatus);
  const nowIso = new Date().toISOString();

  try {
    const raw = localStorage.getItem(CLOUD_QUOTES_CACHE_KEY);
    if (raw) {
      const list: SavedQuoteSummary[] = JSON.parse(raw);
      const idx = list.findIndex((q) => q.id === id);
      if (idx >= 0) {
        list[idx].pipelineStatus = normStatus;
        list[idx].updatedAt = nowIso;
        localStorage.setItem(CLOUD_QUOTES_CACHE_KEY, JSON.stringify(list));
      }
    }
  } catch {}

  updateQuotationPipelineStatusInLocalStorage(id, normStatus);

  try {
    const { data: existingRow } = await supabase
      .from('quotations')
      .select('payload')
      .eq('id', id)
      .maybeSingle();

    const nextPayload = existingRow?.payload
      ? { ...existingRow.payload, pipelineStatus: normStatus, updatedAt: nowIso }
      : undefined;

    const updateCols: Record<string, any> = {
      pipeline_status: normStatus,
      updated_at: nowIso
    };
    if (nextPayload) updateCols.payload = nextPayload;

    const { error } = await supabase.from('quotations').update(updateCols).eq('id', id);
    if (error) throw error;
  } catch (err) {
    console.warn('Notice updating quote pipeline status in Supabase:', err);
    throw err;
  }
}

/**
 * Archives or restores a quotation in Supabase and local mirror.
 */
export async function archiveQuotationInFirestore(
  id: string,
  isArchived: boolean = true
): Promise<void> {
  const nowIso = new Date().toISOString();

  try {
    const raw = localStorage.getItem(CLOUD_QUOTES_CACHE_KEY);
    if (raw) {
      const list: SavedQuoteSummary[] = JSON.parse(raw);
      const idx = list.findIndex((q) => q.id === id);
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
  } catch {}

  archiveQuotationInLocalStorage(id, isArchived);

  try {
    const nextStatus = isArchived ? 'archived' : 'draft';
    const { data: existingRow } = await supabase
      .from('quotations')
      .select('payload')
      .eq('id', id)
      .maybeSingle();

    const nextPayload = existingRow?.payload
      ? { ...existingRow.payload, archived: isArchived, status: nextStatus, updatedAt: nowIso }
      : undefined;

    const updateCols: Record<string, any> = {
      archived: isArchived,
      status: nextStatus,
      updated_at: nowIso
    };
    if (nextPayload) updateCols.payload = nextPayload;

    const { error } = await supabase.from('quotations').update(updateCols).eq('id', id);
    if (error) throw error;
  } catch (err) {
    console.warn('Notice updating archive status in Supabase:', err);
    throw err;
  }
}

/**
 * Saves quotation to Supabase with author attribution and summary columns.
 */
export async function saveQuotationToFirestore(
  quote: Quotation,
  createNewVersion: boolean = false,
  authorName?: string,
  authorEmail?: string,
  revisionNote?: string
): Promise<Quotation> {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData?.user;
  const metaName =
    (typeof user?.user_metadata?.displayName === 'string' && user.user_metadata.displayName.trim()) ||
    (typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()) ||
    user?.email?.split('@')[0];

  const resolvedAuthorName = authorName?.trim() || metaName || quote.salesExecutive || '';
  const resolvedAuthorEmail = authorEmail?.trim() || user?.email || quote.userEmail || '';

  let finalQuote: Quotation = normalizeQuote(quote);

  if (createNewVersion) {
    finalQuote = createQuoteRevision(finalQuote, resolvedAuthorName, resolvedAuthorEmail, revisionNote);
  } else {
    finalQuote.updatedAt = new Date().toISOString();
    if (!finalQuote.version) finalQuote.version = 1;
  }

  if (user) {
    finalQuote.userId = user.id;
    finalQuote.userEmail = user.email || '';
  }
  if (
    resolvedAuthorName &&
    (!finalQuote.salesExecutive ||
      finalQuote.salesExecutive === 'Showroom Manager' ||
      finalQuote.salesExecutive === 'Showroom Executive' ||
      finalQuote.salesExecutive === 'Sales Executive')
  ) {
    finalQuote.salesExecutive = resolvedAuthorName;
  }

  const totals = calculateQuoteTotals(finalQuote);
  const normPipeline = normalizePipelineStatus(finalQuote.pipelineStatus || 'Draft');

  const row = {
    id: finalQuote.id,
    division: finalQuote.quoteDivision === 'tiles' ? 'tiles' : 'bathware',
    quote_number: finalQuote.quoteNumber || 'KPS/DRAFT',
    version: finalQuote.version || 1,
    revision_note: finalQuote.revisionNote || '',
    customer_name: finalQuote.customer?.name || 'Unnamed Customer',
    customer_phone: finalQuote.customer?.phone || '-',
    architect_name: finalQuote.customer?.architectName || '',
    project_address: finalQuote.customer?.projectAddress || '',
    total_amount: Math.round(totals.finalNetPayable),
    total_mrp: Math.round(totals.totalMrp),
    item_count: totals.totalItemsCount,
    sales_executive: finalQuote.salesExecutive || resolvedAuthorEmail || 'Team Member',
    user_id: finalQuote.userId || '',
    user_email: finalQuote.userEmail || resolvedAuthorEmail || '',
    status: finalQuote.status || 'draft',
    pipeline_status: normPipeline,
    archived: finalQuote.archived === true || finalQuote.status === 'archived',
    next_follow_up_date: finalQuote.nextFollowUpDate || '',
    last_follow_up_at: finalQuote.lastFollowUpAt || '',
    last_follow_up_note: finalQuote.lastFollowUpNote || '',
    last_follow_up_by: finalQuote.lastFollowUpBy || '',
    payload: finalQuote,
    created_at: finalQuote.createdAt || new Date().toISOString(),
    updated_at: finalQuote.updatedAt || new Date().toISOString()
  };

  try {
    const { error } = await supabase
      .from('quotations')
      .upsert(row, { onConflict: 'id' });
    if (error) throw error;
  } catch (err) {
    console.warn('Notice saving quote to Supabase:', err);
    throw err;
  }

  return finalQuote;
}

/**
 * Loads a full quotation record from Supabase.
 */
export async function loadQuotationFromFirestore(id: string): Promise<Quotation | null> {
  try {
    const { data, error } = await supabase
      .from('quotations')
      .select('id, payload')
      .eq('id', id)
      .maybeSingle();

    if (error) throw error;
    if (data && data.payload) {
      return normalizeQuote({ ...data.payload, id: data.id });
    }
  } catch (err) {
    console.warn('Notice loading quotation from Supabase:', err);
  }
  return null;
}

/**
 * Deletes quotation from Supabase.
 */
export async function deleteQuotationFromFirestore(id: string): Promise<void> {
  try {
    const { error } = await supabase.from('quotations').delete().eq('id', id);
    if (error) throw error;
  } catch (err) {
    console.warn('Notice deleting quotation from Supabase:', err);
    throw err;
  }
}

// -------------------------------------------------------------
// SHOWROOM CONFIGURATION SUPABASE INTEGRATION
// -------------------------------------------------------------

export async function getShowroomInfoFromFirestore(): Promise<ShowroomInfo> {
  try {
    const { data, error } = await supabase
      .from('showroom_settings')
      .select('data')
      .eq('id', SHOWROOM_DOC)
      .maybeSingle();

    if (error) throw error;
    if (data && data.data) {
      return data.data as ShowroomInfo;
    }
  } catch (e) {
    console.warn('Using default showroom info', e);
  }
  return DEFAULT_SHOWROOM_INFO;
}

export async function saveShowroomInfoToFirestore(info: ShowroomInfo): Promise<void> {
  try {
    const { error } = await supabase
      .from('showroom_settings')
      .upsert(
        {
          id: SHOWROOM_DOC,
          data: info,
          updated_at: new Date().toISOString()
        },
        { onConflict: 'id' }
      );
    if (error) throw error;
  } catch (e) {
    console.warn('Notice saving showroom info to Supabase', e);
    throw e;
  }
}
