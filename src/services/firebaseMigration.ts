import { supabase } from './supabase';
import { GroheProduct, Quotation, TeamUserProfile } from '../types';
import { calculateQuoteTotals, normalizeQuote } from '../utils/quoteUtils';
import { normalizePipelineStatus } from '../utils/pipelineUtils';
import { sanitizeProductRecord } from '../utils/productSanitizer';
import { loadCatalogFromIndexedDb, saveCatalogToIndexedDb } from './catalogIndexedDb';
import { getSavedQuotes, loadFullQuotation } from './storage';
import { clearCatalogLastSyncIso, setCatalogLastSyncIso } from './firestoreService';

export interface MigrationReport {
  usersMigrated: number;
  showroomMigrated: boolean;
  quotationsMigrated: number;
  productsMigrated: number;
  photosMigrated: number;
  warnings: string[];
}

function safeIsoDate(val: any, fallback?: string): string {
  const fb = fallback || new Date().toISOString();
  if (!val || typeof val !== 'string') return fb;
  const trimmed = val.trim();
  if (!trimmed) return fb;
  const d = new Date(trimmed);
  return isNaN(d.getTime()) ? fb : d.toISOString();
}

function buildQuotationRow(qRaw: any, idFallback: string) {
  const q: Quotation = normalizeQuote({ ...qRaw, id: qRaw?.id || idFallback });
  const totals = calculateQuoteTotals(q);
  const normPipeline = normalizePipelineStatus(q.pipelineStatus || 'Draft');
  const createdAt = safeIsoDate(q.createdAt);
  const updatedAt = safeIsoDate(q.updatedAt, createdAt);

  return {
    id: String(q.id || idFallback),
    quote_number: String(q.quoteNumber || 'KPS/DRAFT'),
    version: Math.max(1, Math.round(Number(q.version) || 1)),
    revision_note: String(q.revisionNote || ''),
    customer_name: String(q.customer?.name || 'Unnamed Customer'),
    customer_phone: String(q.customer?.phone || '-'),
    architect_name: String(q.customer?.architectName || ''),
    project_address: String(q.customer?.projectAddress || ''),
    total_amount: Math.round(Number(totals.finalNetPayable) || 0),
    total_mrp: Math.round(Number(totals.totalMrp) || 0),
    item_count: Math.round(Number(totals.totalItemsCount) || 0),
    sales_executive: String(q.salesExecutive || q.userEmail || 'Team Member'),
    user_id: String(q.userId || ''),
    user_email: String(q.userEmail || ''),
    status: String(q.status || 'draft'),
    pipeline_status: String(normPipeline),
    archived: q.archived === true || q.status === 'archived',
    next_follow_up_date: String(q.nextFollowUpDate || ''),
    last_follow_up_at: String(q.lastFollowUpAt || ''),
    last_follow_up_note: String(q.lastFollowUpNote || ''),
    last_follow_up_by: String(q.lastFollowUpBy || ''),
    payload: q,
    created_at: createdAt,
    updated_at: updatedAt
  };
}

function buildProductRow(prod: GroheProduct, docIdOverride?: string) {
  const cleanSku = prod.skuCode.trim();
  const docId = (docIdOverride || cleanSku.replace(/[\/\.#$\[\]\s]/g, '_')).trim();
  return {
    doc_id: docId,
    sku_code: cleanSku,
    description: String(prod.description || ''),
    design_group: String(prod.designGroup || ''),
    brand: prod.brand ? String(prod.brand) : null,
    price_segment: prod.priceSegment ? String(prod.priceSegment) : null,
    mrp: Number(prod.mrp) || 0,
    dp: Number(prod.dp) || 0,
    status: String(prod.status || 'Active'),
    country_of_origin: prod.countryOfOrigin ? String(prod.countryOfOrigin) : null,
    product_type: prod.productType ? String(prod.productType) : null,
    product_type_group: prod.productTypeGroup ? String(prod.productTypeGroup) : null,
    finish: prod.finish ? String(prod.finish) : null,
    image_url: prod.imageUrl ? String(prod.imageUrl) : null,
    has_photo: Boolean(prod.hasPhoto),
    features: Array.isArray(prod.features) ? prod.features : [],
    uploaded_by: prod.uploadedBy ? String(prod.uploadedBy) : null,
    updated_at: safeIsoDate(prod.updatedAt)
  };
}

/**
 * Pushes any locally cached catalog SKUs (IndexedDB) and quotations (localStorage)
 * from the current browser into Supabase. Does not touch Firebase.
 */
export async function syncLocalBrowserCacheToSupabase(
  onProgress?: (msg: string) => void
): Promise<MigrationReport> {
  const report: MigrationReport = {
    usersMigrated: 0,
    showroomMigrated: false,
    quotationsMigrated: 0,
    productsMigrated: 0,
    photosMigrated: 0,
    warnings: []
  };

  onProgress?.('Checking browser IndexedDB catalog...');
  const localProducts = await loadCatalogFromIndexedDb();
  if (localProducts.length > 0) {
    const productMap = new Map<string, any>();
    for (const p of localProducts) {
      const row = buildProductRow(p);
      if (row.doc_id) productMap.set(row.doc_id, row);
    }
    const dedupProducts = Array.from(productMap.values());

    for (let i = 0; i < dedupProducts.length; i += 400) {
      const chunk = dedupProducts.slice(i, i + 400);
      onProgress?.(
        `Uploading cached SKUs (${Math.min(i + chunk.length, dedupProducts.length)}/${dedupProducts.length})...`
      );
      const { error } = await supabase.from('products').upsert(chunk, { onConflict: 'doc_id' });
      if (error) {
        report.warnings.push(`Products batch ${i}: ${error.message}`);
      } else {
        report.productsMigrated += chunk.length;
      }
    }
    setCatalogLastSyncIso(new Date().toISOString());
  }

  onProgress?.('Checking browser localStorage quotations...');
  const summaries = getSavedQuotes();
  const fullQuotes: Quotation[] = [];
  for (const s of summaries) {
    const full = loadFullQuotation(s.id);
    if (full) fullQuotes.push(full);
  }
  if (fullQuotes.length > 0) {
    const rows = fullQuotes.map((q) => buildQuotationRow(q, q.id));
    const { error } = await supabase.from('quotations').upsert(rows, { onConflict: 'id' });
    if (error) {
      report.warnings.push(`Quotes upload: ${error.message}`);
    } else {
      report.quotationsMigrated = fullQuotes.length;
    }
  }

  onProgress?.('Done syncing browser cache to Supabase.');
  return report;
}

/**
 * Signs in via Firebase Auth Google popup (using Admin's authorized Firebase identity)
 * and transfers all collections (users, showroom, quotations, products, productPhotos)
 * directly from Firestore into Supabase PostgreSQL.
 */
export async function migrateAllFirebaseDataToSupabase(
  onProgress?: (msg: string) => void
): Promise<MigrationReport> {
  const report: MigrationReport = {
    usersMigrated: 0,
    showroomMigrated: false,
    quotationsMigrated: 0,
    productsMigrated: 0,
    photosMigrated: 0,
    warnings: []
  };

  onProgress?.('Connecting to Firebase Auth (complete Google popup if prompted)...');
  const [{ auth, googleProvider, db }, { signInWithPopup }, { collection, getDocs, doc, getDoc }] =
    await Promise.all([
      import('./firebase'),
      import('firebase/auth'),
      import('firebase/firestore')
    ]);

  if (!auth.currentUser) {
    await signInWithPopup(auth, googleProvider);
  }

  onProgress?.(`Connected as ${auth.currentUser?.email}. Checking existing Supabase team profiles...`);

  // Fetch existing Supabase users so we don't overwrite real Supabase Auth UUIDs on email conflicts
  const existingUidByEmail = new Map<string, string>();
  const { data: existingSupaUsers } = await supabase.from('team_users').select('uid, email');
  for (const row of existingSupaUsers || []) {
    if (row.email && row.uid) {
      existingUidByEmail.set(String(row.email).toLowerCase().trim(), String(row.uid));
    }
  }

  // 1. Users
  onProgress?.('Reading team users from Firebase...');
  const usersSnap = await getDocs(collection(db, 'users'));
  for (const docSnap of usersSnap.docs) {
    const u = docSnap.data() as TeamUserProfile;
    const email = (u.email || '').toLowerCase().trim();
    if (!email) continue;
    const isRoot = email === 'kalliesjn007@gmail.com';
    const uid = existingUidByEmail.get(email) || u.uid || docSnap.id;

    const { error } = await supabase.from('team_users').upsert(
      {
        uid,
        email,
        display_name: u.displayName || email.split('@')[0],
        role: isRoot ? 'admin' : u.role || 'sales_executive',
        status: isRoot ? 'active' : u.status || 'pending',
        created_at: safeIsoDate(u.createdAt),
        approved_at: u.approvedAt ? safeIsoDate(u.approvedAt) : isRoot ? new Date().toISOString() : null,
        approved_by: u.approvedBy || (isRoot ? 'System Bootstrap' : null)
      },
      { onConflict: 'email' }
    );
    if (error) {
      report.warnings.push(`User ${email}: ${error.message}`);
    } else {
      report.usersMigrated++;
    }
  }

  // 2. Showroom settings
  onProgress?.('Reading showroom branding & terms...');
  const showroomSnap = await getDoc(doc(db, 'showroom', 'config'));
  if (showroomSnap.exists()) {
    const { error } = await supabase.from('showroom_settings').upsert(
      {
        id: 'config',
        data: showroomSnap.data(),
        updated_at: new Date().toISOString()
      },
      { onConflict: 'id' }
    );
    if (error) {
      report.warnings.push(`Showroom settings: ${error.message}`);
    } else {
      report.showroomMigrated = true;
    }
  }

  // 3. Quotations
  onProgress?.('Reading quotations & follow-ups from Firebase...');
  const quotesSnap = await getDocs(collection(db, 'quotations'));
  const quoteMap = new Map<string, any>();
  for (const d of quotesSnap.docs) {
    const row = buildQuotationRow(d.data(), d.id);
    quoteMap.set(row.id, row);
  }
  const quoteRows = Array.from(quoteMap.values());
  for (let i = 0; i < quoteRows.length; i += 25) {
    const chunk = quoteRows.slice(i, i + 25);
    const { error } = await supabase.from('quotations').upsert(chunk, { onConflict: 'id' });
    if (error) {
      report.warnings.push(`Quotations batch ${i}: ${error.message}`);
    } else {
      report.quotationsMigrated += chunk.length;
    }
  }

  // 4. Products
  onProgress?.('Reading product catalog from Firebase...');
  const productsSnap = await getDocs(collection(db, 'products'));
  const validProductsMap = new Map<string, GroheProduct>();
  const productRowMap = new Map<string, any>();

  for (const docSnap of productsSnap.docs) {
    const raw = docSnap.data() as GroheProduct;
    const { clean } = sanitizeProductRecord(raw);
    if (clean) {
      const row = buildProductRow(clean, docSnap.id);
      if (row.doc_id) {
        productRowMap.set(row.doc_id, row);
        validProductsMap.set(clean.skuCode.trim().toUpperCase(), clean);
      }
    }
  }

  const productRows = Array.from(productRowMap.values());
  for (let i = 0; i < productRows.length; i += 400) {
    const chunk = productRows.slice(i, i + 400);
    onProgress?.(
      `Transferring SKUs to Supabase (${Math.min(i + chunk.length, productRows.length)}/${productRows.length})...`
    );
    const { error } = await supabase.from('products').upsert(chunk, { onConflict: 'doc_id' });
    if (error) {
      report.warnings.push(`Products batch ${i}: ${error.message}`);
    } else {
      report.productsMigrated += chunk.length;
    }
  }

  const validProducts = Array.from(validProductsMap.values());
  if (validProducts.length > 0) {
    await saveCatalogToIndexedDb(validProducts).catch(() => {});
    clearCatalogLastSyncIso();
    setCatalogLastSyncIso(new Date().toISOString());
  }

  // 5. Product Photos
  onProgress?.('Reading uploaded SKU photos from Firebase...');
  const photosSnap = await getDocs(collection(db, 'productPhotos'));
  const photoRowMap = new Map<string, any>();
  for (const d of photosSnap.docs) {
    const data = d.data() || {};
    photoRowMap.set(d.id, {
      sku_key: d.id,
      sku_code: String(data.skuCode || d.id),
      photo_data: data.photoData || null,
      image_url: data.imageUrl || null,
      uploaded_by: data.uploadedBy || null,
      size_bytes: typeof data.sizeBytes === 'number' ? data.sizeBytes : null,
      updated_at: safeIsoDate(data.updatedAt)
    });
  }
  const photoRows = Array.from(photoRowMap.values());

  for (let i = 0; i < photoRows.length; i += 40) {
    const chunk = photoRows.slice(i, i + 40);
    onProgress?.(
      `Transferring SKU photos to Supabase (${Math.min(i + chunk.length, photoRows.length)}/${photoRows.length})...`
    );
    const { error } = await supabase.from('product_photos').upsert(chunk, { onConflict: 'sku_key' });
    if (error) {
      report.warnings.push(`Photos batch ${i}: ${error.message}`);
    } else {
      report.photosMigrated += chunk.length;
    }
  }

  onProgress?.('Full Firebase -> Supabase transfer complete!');
  return report;
}
