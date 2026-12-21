import { supabase } from './supabase';
import { TileProduct, TilePricingUnit, GroheProduct } from '../types';
import { inferSqftPerBoxFromSize } from '../utils/tilePresets';

/**
 * Projects a shared single-source-of-truth product (e.g. CARYSIL from public.products)
 * into the TileProduct display shape for Tiles Catalog & Quick Search without duplicating rows.
 */
export function sharedProductToTileProduct(prod: GroheProduct): TileProduct {
  const feats = Array.isArray(prod.features) ? prod.features : [];
  const sizeTag = feats.find(f => String(f).startsWith('SIZE:'));
  const size = sizeTag ? String(sizeTag).slice(5).trim() : prod.productTypeGroup || 'UNIT';
  const descClean = String(prod.description || prod.skuCode)
    .replace(/\s*\([^)]*[xX×][^)]*\)\s*$/, '')
    .trim();

  return {
    skuCode: prod.skuCode,
    brand: (prod.brand || 'CARYSIL').toUpperCase(),
    collection: prod.productTypeGroup || prod.designGroup || '',
    designName: descClean || prod.description || prod.skuCode,
    size,
    finish: (prod.finish || 'STANDARD').toUpperCase(),
    pricingUnit: 'piece',
    sqftPerBox: 0,
    piecesPerBox: null,
    msp: Number(prod.mrp) || 0,
    lendingCost: Number(prod.dp) || 0,
    imageUrl: prod.imageUrl,
    status: prod.status || 'Active',
    uploadedBy: prod.uploadedBy,
    updatedAt: prod.updatedAt
  };
}

type TileListener = (tiles: TileProduct[]) => void;

const TILE_CACHE_KEY = 'kp_tile_products_cache_v1';
const TILE_SYNC_KEY = 'kp_tile_products_sync_v1';

let tileCache: TileProduct[] = (() => {
  try {
    const raw = localStorage.getItem(TILE_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
})();
let lastSyncIso: string | null = (() => {
  try {
    return localStorage.getItem(TILE_SYNC_KEY);
  } catch {
    return null;
  }
})();
let hasFetchedOnce = tileCache.length > 0 && Boolean(lastSyncIso);
let inFlightFetch: Promise<TileProduct[]> | null = null;
let realtimeStarted = false;
const listeners = new Set<TileListener>();

function persistTileCache(tiles: TileProduct[], syncIso: string) {
  try {
    localStorage.setItem(TILE_CACHE_KEY, JSON.stringify(tiles));
    localStorage.setItem(TILE_SYNC_KEY, syncIso);
  } catch {}
}

function notifyListeners() {
  for (const fn of listeners) {
    try {
      fn(tileCache);
    } catch {}
  }
}

function mapRowToTileProduct(row: any): TileProduct {
  const unit = String(row.pricing_unit || 'sqft').toLowerCase();
  const pricingUnit: TilePricingUnit = unit === 'piece' || unit === 'bag' ? unit : 'sqft';
  return {
    skuCode: String(row.sku_code || '').trim(),
    brand: String(row.brand || 'QUTONE').toUpperCase(),
    collection: String(row.collection || '').trim(),
    designName: String(row.design_name || row.sku_code || '').trim(),
    size: String(row.size || '').trim(),
    finish: String(row.finish || 'POLISH').trim(),
    pricingUnit,
    sqftPerBox: Number(row.sqft_per_box) || 0,
    piecesPerBox: row.pieces_per_box !== null && row.pieces_per_box !== undefined ? Number(row.pieces_per_box) : null,
    msp: Number(row.msp) || 0,
    lendingCost: Number(row.lending_cost) || 0,
    imageUrl: row.image_url || undefined,
    status: row.status || 'Active',
    uploadedBy: row.uploaded_by || undefined,
    updatedAt: row.updated_at || undefined
  };
}

function mapTileProductToRow(tile: TileProduct, uploadedBy: string, nowIso: string) {
  return {
    sku_code: tile.skuCode.trim(),
    brand: (tile.brand || 'QUTONE').toUpperCase(),
    collection: tile.collection || '',
    design_name: tile.designName || tile.skuCode,
    size: tile.size || '',
    finish: (tile.finish || 'POLISH').toUpperCase(),
    pricing_unit: tile.pricingUnit || 'sqft',
    sqft_per_box: Number(tile.sqftPerBox) || 0,
    pieces_per_box: tile.piecesPerBox ?? null,
    msp: Number(tile.msp) || 0,
    lending_cost: Number(tile.lendingCost) || 0,
    image_url: tile.imageUrl || null,
    status: tile.status || 'Active',
    uploaded_by: tile.uploadedBy || uploadedBy,
    updated_at: tile.updatedAt || nowIso
  };
}

export function getCachedTileProducts(): TileProduct[] {
  return tileCache;
}

export async function fetchAllTileProducts(force = false): Promise<TileProduct[]> {
  if (inFlightFetch) return inFlightFetch;

  inFlightFetch = (async () => {
    try {
      const pageSize = 1000;
      const useDelta = !force && tileCache.length > 0 && Boolean(lastSyncIso);
      const fetched: TileProduct[] = [];

      for (let offset = 0; ; offset += pageSize) {
        let query = supabase
          .from('tile_products')
          .select('*')
          .order('brand', { ascending: true })
          .order('design_name', { ascending: true });
        if (useDelta && lastSyncIso) {
          query = query.gt('updated_at', lastSyncIso);
        }
        const { data, error } = await query.range(offset, offset + pageSize - 1);
        if (error) throw error;
        const batch = (data || []).map(mapRowToTileProduct);
        fetched.push(...batch);
        if (batch.length < pageSize) break;
      }

      if (useDelta) {
        if (fetched.length > 0) {
          const map = new Map(tileCache.map(t => [t.skuCode, t]));
          for (const t of fetched) map.set(t.skuCode, t);
          tileCache = Array.from(map.values()).sort((a, b) =>
            a.brand.localeCompare(b.brand) || a.designName.localeCompare(b.designName)
          );
        }
      } else {
        tileCache = fetched;
      }

      const maxUpdated = tileCache.reduce((acc, t) => (t.updatedAt && t.updatedAt > acc ? t.updatedAt : acc), lastSyncIso || '');
      lastSyncIso = maxUpdated || new Date().toISOString();
      hasFetchedOnce = true;
      persistTileCache(tileCache, lastSyncIso);
      notifyListeners();
      return tileCache;
    } finally {
      inFlightFetch = null;
    }
  })();

  return inFlightFetch;
}

function ensureRealtimeSubscription() {
  if (realtimeStarted || typeof window === 'undefined') return;
  realtimeStarted = true;
  supabase
    .channel('tile_products_sync')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'tile_products' },
      payload => {
        const map = new Map(tileCache.map(t => [t.skuCode, t]));
        if (payload.eventType === 'DELETE') {
          const oldSku = (payload.old as any)?.sku_code;
          if (oldSku) map.delete(oldSku);
        } else if (payload.new) {
          const t = mapRowToTileProduct(payload.new);
          if (t.skuCode) map.set(t.skuCode, t);
        }
        tileCache = Array.from(map.values());
        notifyListeners();
      }
    )
    .subscribe();
}

export function subscribeToTileProducts(listener: TileListener): () => void {
  listeners.add(listener);
  listener(tileCache);
  ensureRealtimeSubscription();
  fetchAllTileProducts().catch(err => console.warn('tile_products fetch notice:', err));
  return () => {
    listeners.delete(listener);
  };
}

export async function upsertTileProducts(
  tiles: TileProduct[]
): Promise<{ count: number; error?: string }> {
  if (tiles.length === 0) return { count: 0 };

  const { data: userData } = await supabase.auth.getUser();
  const uploadedBy = userData?.user?.email || 'KP Studio Team';
  const nowIso = new Date().toISOString();

  // Optimistic cache update
  const map = new Map(tileCache.map(t => [t.skuCode, t]));
  tiles.forEach(t => map.set(t.skuCode, { ...t, updatedAt: t.updatedAt || nowIso }));
  tileCache = Array.from(map.values());
  hasFetchedOnce = true;
  notifyListeners();

  try {
    const rows = tiles.map(t => mapTileProductToRow(t, uploadedBy, nowIso));
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200);
      const { error } = await supabase.from('tile_products').upsert(chunk, { onConflict: 'sku_code' });
      if (error) throw error;
    }
    return { count: rows.length };
  } catch (err: any) {
    console.warn('upsertTileProducts error:', err);
    return { count: 0, error: err?.message || 'Failed to sync tiles.' };
  }
}

export async function parseTileSpreadsheetFile(
  file: File,
  defaultBrand = 'QUTONE'
): Promise<{ tiles: TileProduct[]; errors: string[] }> {
  const errors: string[] = [];
  try {
    const XLSX = await import('xlsx');
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const norm = (s: string) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const parsed: TileProduct[] = [];

    for (const sheetName of workbook.SheetNames) {
      const ws = workbook.Sheets[sheetName];
      if (!ws) continue;
      const rows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
      if (!rows || rows.length < 2) continue;

      let headerRowIdx = 0;
      for (let r = 0; r < Math.min(15, rows.length); r++) {
        const line = (rows[r] || []).map(c => norm(c)).join('|');
        if (
          (line.includes('mrp') || line.includes('msp') || line.includes('rate') || line.includes('offer') || line.includes('price')) &&
          (line.includes('size') || line.includes('finish') || line.includes('sku') || line.includes('name') || line.includes('desc') || line.includes('design'))
        ) {
          headerRowIdx = r;
          break;
        }
      }

      const headers = (rows[headerRowIdx] || []).map(norm);
      const findCol = (preds: ((h: string) => boolean)[]) => {
        for (const p of preds) {
          const i = headers.findIndex(p);
          if (i >= 0) return i;
        }
        return -1;
      };

      const colBrand = findCol([h => h === 'brand' || h === 'company', h => h.includes('brand')]);
      const colCollection = findCol([h => h === 'collection' || h === 'series', h => h.includes('collection')]);
      const colSku = findCol([h => ['sku', 'skucode', 'code', 'designcode', 'itemcode', 'artno'].includes(h), h => h.includes('sku') || h.includes('code')]);
      const colDesc = findCol([h => ['designname', 'description', 'design', 'productname', 'itemname', 'name', 'title'].includes(h), h => h.includes('design') || h.includes('desc') || h.includes('name')]);
      const colFinish = findCol([h => ['finish', 'surface', 'type'].includes(h), h => h.includes('finish') || h.includes('surface')]);
      const colSize = findCol([h => ['size', 'dimension', 'dimensions', 'tilesize'].includes(h), h => h.includes('size')]);
      const colSqft = findCol([h => ['sqftbox', 'sqftperbox', 'areabox', 'areaperbox', 'coverage', 'sqft', 'boxsqft'].includes(h), h => h.includes('sqft') || h.includes('coverage')]);
      const colUnit = findCol([h => ['unit', 'pricingunit', 'uom'].includes(h)]);
      const colMsp = findCol([h => ['msp', 'mrp', 'listprice', 'mrpsqft'].includes(h), h => h.includes('msp') || h.includes('mrp')]);
      const colCost = findCol([h => ['lendingcost', 'cost', 'dp', 'dealerprice', 'offerprice', 'netrate', 'rate'].includes(h), h => h.includes('cost') || h.includes('offer') || h.includes('rate') || h.includes('dp')]);

      const cleanNum = (v: any) => {
        if (typeof v === 'number') return isNaN(v) ? 0 : v;
        const n = parseFloat(String(v || '').replace(/[^0-9.]/g, ''));
        return isNaN(n) ? 0 : n;
      };

      for (let r = headerRowIdx + 1; r < rows.length; r++) {
        const row = rows[r];
        if (!Array.isArray(row)) continue;
        const rawBrand = colBrand >= 0 ? String(row[colBrand] || '').trim() : '';
        const rawCollection = colCollection >= 0 ? String(row[colCollection] || '').trim() : '';
        const rawSku = colSku >= 0 ? String(row[colSku] || '').trim() : '';
        const rawDesc = colDesc >= 0 ? String(row[colDesc] || '').trim() : '';
        const rawFinish = colFinish >= 0 ? String(row[colFinish] || '').trim() : '';
        const rawSize = colSize >= 0 ? String(row[colSize] || '').trim() : '';
        const rawUnitStr = colUnit >= 0 ? String(row[colUnit] || '').toLowerCase().trim() : '';
        const msp = colMsp >= 0 ? cleanNum(row[colMsp]) : 0;
        const cost = colCost >= 0 ? cleanNum(row[colCost]) : 0;

        if (!rawSku && !rawDesc && !rawSize) continue;
        if (msp <= 0 && cost <= 0) continue;

        let pricingUnit: TilePricingUnit = 'sqft';
        if (rawUnitStr.includes('bag')) pricingUnit = 'bag';
        else if (rawUnitStr.includes('piece') || rawUnitStr.includes('pc') || rawUnitStr.includes('nos') || rawFinish.toUpperCase().includes('SINK')) pricingUnit = 'piece';
        else if (rawFinish.toUpperCase().includes('TYPE ') || rawDesc.toUpperCase().includes('ADHESIVE')) pricingUnit = 'bag';

        let sqftPerBox = colSqft >= 0 ? cleanNum(row[colSqft]) : 0;
        if (pricingUnit === 'sqft' && sqftPerBox <= 0) {
          sqftPerBox = inferSqftPerBoxFromSize(rawSize) || 32;
        }

        const brand = (rawBrand || defaultBrand || 'QUTONE').toUpperCase();
        const finish = (rawFinish || 'POLISH').toUpperCase();
        const size = rawSize || (pricingUnit === 'bag' ? '20 KG' : '1200*2400');
        const designName = rawDesc || `${brand} ${finish} ${size}`;
        const skuCode =
          rawSku ||
          `${brand.slice(0, 3)}-${size.replace(/[^0-9A-Z]/gi, '')}-${designName.replace(/[^0-9A-Z]+/gi, '_').slice(0, 24)}-${finish.replace(/[^0-9A-Z]+/gi, '').slice(0, 10)}`.toUpperCase();

        parsed.push({
          skuCode,
          brand,
          collection: rawCollection,
          designName,
          size,
          finish,
          pricingUnit,
          sqftPerBox,
          msp: msp || cost,
          lendingCost: cost || msp,
          status: 'Active'
        });
      }
    }

    if (parsed.length === 0) {
      errors.push('No valid tile rows found. Ensure columns include Design/Name, Size, Finish, and MSP/MRP/Rate.');
    }
    return { tiles: parsed, errors };
  } catch (err: any) {
    errors.push(err?.message || 'Failed to parse spreadsheet.');
    return { tiles: [], errors };
  }
}
