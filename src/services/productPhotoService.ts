import { supabase } from './supabase';
import { GroheProduct } from '../types';
import { normalizeCode } from '../utils/productSearch';
import { optimizeProductImage, ImageOptimizationResult } from '../utils/imageOptimizer';

const LOCAL_PHOTOS_KEY = 'kp_studio_sku_photos_cache_v2';
const MISSING_PHOTOS_SESSION_KEY = 'kp_missing_sku_photos_v1';
export const PRODUCT_PHOTOS_BUCKET = 'product-photos';

/**
 * Compresses any image File/Blob (e.g. tile swatch or pasted screenshot) and uploads it
 * to the Supabase Storage `product-photos` bucket, returning its public HTTPS CDN URL.
 */
export async function uploadTileImageToStorage(
  rawFile: File | Blob,
  hintKey?: string
): Promise<string> {
  const optimized = await optimizeProductImage(rawFile, {
    maxWidth: 900,
    maxHeight: 900,
    quality: 0.84,
    format: 'image/jpeg',
    backgroundColor: '#FFFFFF'
  });

  const safeHint = sanitizeSkuForPath(hintKey || `TILE_${Date.now()}`).slice(0, 60);
  const storagePath = `tiles/${safeHint}_${Date.now()}.jpg`;

  const { error } = await supabase.storage
    .from(PRODUCT_PHOTOS_BUCKET)
    .upload(storagePath, optimized.blob, {
      contentType: 'image/jpeg',
      cacheControl: '31536000',
      upsert: true
    });

  if (error) {
    throw error;
  }

  const { data } = supabase.storage.from(PRODUCT_PHOTOS_BUCKET).getPublicUrl(storagePath);
  return data.publicUrl;
}

// In-memory cache of SKU -> Photo URL / Data for instant 0ms lookup
let inMemoryPhotoMap: Record<string, string> = {};

// Negative cache of SKUs confirmed to have no photo in this session
let missingPhotoSkus = new Set<string>();
try {
  if (typeof sessionStorage !== 'undefined') {
    const rawMissing = sessionStorage.getItem(MISSING_PHOTOS_SESSION_KEY);
    if (rawMissing) {
      const parsed = JSON.parse(rawMissing);
      if (Array.isArray(parsed)) {
        missingPhotoSkus = new Set(parsed);
      }
    }
  }
} catch (_) {}

function persistMissingPhotoSkus(): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const arr = Array.from(missingPhotoSkus).slice(-2000);
      sessionStorage.setItem(MISSING_PHOTOS_SESSION_KEY, JSON.stringify(arr));
    }
  } catch (_) {}
}

// In-flight fetch promises to prevent duplicate simultaneous requests for the same SKU
const inFlightFetches: Record<string, Promise<string | undefined>> = {};

try {
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    const saved = localStorage.getItem(LOCAL_PHOTOS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object') {
        const lightweight: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string' && !v.startsWith('data:')) {
            lightweight[k] = v;
          }
        }
        inMemoryPhotoMap = lightweight;
      }
    }
  }
} catch (e) {
  console.warn('Could not load local photo cache', e);
}

export interface UploadProgressInfo {
  stage: 'compressing' | 'uploading' | 'syncing' | 'complete' | 'error';
  percent: number;
  message: string;
  bytesTransferred?: number;
  totalBytes?: number;
  stats?: {
    originalSize: string;
    optimizedSize: string;
    reductionPercentage: number;
  };
}

export interface UploadResult {
  success: boolean;
  imageUrl?: string;
  error?: string;
  stats?: {
    originalSize: string;
    optimizedSize: string;
    reductionPercentage: number;
  };
}

/**
 * Sanitize SKU code for key & database lookups
 */
export function sanitizeSkuForPath(skuCode: string): string {
  const normalized = normalizeCode(skuCode);
  return (normalized || skuCode.trim()).replace(/[\/\.#$\[\]\s]/g, '_').toUpperCase();
}

/**
 * Synchronously get cached photo URL for a SKU (from memory or localStorage)
 */
export function getCachedSkuPhoto(skuCode: string): string | undefined {
  if (!skuCode) return undefined;
  const cleanSku = sanitizeSkuForPath(skuCode);
  return inMemoryPhotoMap[cleanSku] || inMemoryPhotoMap[skuCode.trim().toUpperCase()];
}

/**
 * Asynchronously fetch photo for a SKU from Supabase (if not in local cache)
 */
export async function fetchSkuPhoto(skuCode: string): Promise<string | undefined> {
  if (!skuCode || !skuCode.trim()) return undefined;
  const cleanSku = sanitizeSkuForPath(skuCode);

  if (inMemoryPhotoMap[cleanSku]) {
    return inMemoryPhotoMap[cleanSku];
  }

  if (missingPhotoSkus.has(cleanSku)) {
    return undefined;
  }

  if (cleanSku in inFlightFetches) {
    return inFlightFetches[cleanSku];
  }

  inFlightFetches[cleanSku] = (async () => {
    try {
      const fetchPromise = async () => {
        const { data, error } = await supabase
          .from('product_photos')
          .select('photo_data, image_url')
          .eq('sku_key', cleanSku)
          .maybeSingle();

        if (error) throw error;

        if (data) {
          const photoUrl = data.image_url || data.photo_data;
          if (photoUrl) {
            missingPhotoSkus.delete(cleanSku);
            setCachedSkuPhoto(skuCode, photoUrl);
            return photoUrl;
          }
        }

        missingPhotoSkus.add(cleanSku);
        persistMissingPhotoSkus();
        return undefined;
      };

      const result = await Promise.race([
        fetchPromise(),
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 8000))
      ]);

      return result;
    } catch (err: any) {
      console.warn(`Error loading photo for SKU ${skuCode}:`, err);
    } finally {
      delete inFlightFetches[cleanSku];
    }
    return undefined;
  })();

  return inFlightFetches[cleanSku];
}

/**
 * Preload photos for a batch of SKUs
 */
export async function preloadSkuPhotos(skuCodes: string[]): Promise<void> {
  const missing = skuCodes.filter((sku) => !getCachedSkuPhoto(sku));
  if (missing.length === 0) return;

  // Batch query Supabase in chunks of 100 for super-fast multi-photo preload
  const cleanMap = new Map<string, string>();
  missing.forEach((sku) => cleanMap.set(sanitizeSkuForPath(sku), sku));
  const cleanKeys = Array.from(cleanMap.keys());

  try {
    for (let i = 0; i < cleanKeys.length; i += 100) {
      const chunk = cleanKeys.slice(i, i + 100);
      const { data } = await supabase
        .from('product_photos')
        .select('sku_key, photo_data, image_url')
        .in('sku_key', chunk);

      const foundKeys = new Set<string>();
      (data || []).forEach((row: any) => {
        const url = row.image_url || row.photo_data;
        if (url) {
          foundKeys.add(row.sku_key);
          missingPhotoSkus.delete(row.sku_key);
          const origSku = cleanMap.get(row.sku_key) || row.sku_key;
          setCachedSkuPhoto(origSku, url);
        }
      });

      chunk.forEach((k) => {
        if (!foundKeys.has(k)) {
          missingPhotoSkus.add(k);
        }
      });
    }
    persistMissingPhotoSkus();
  } catch (err) {
    console.warn('Batch photo preload notice:', err);
  }
}

/**
 * Save photo URL to local cache
 */
export function setCachedSkuPhoto(skuCode: string, url: string): void {
  const cleanSku = sanitizeSkuForPath(skuCode);
  inMemoryPhotoMap[cleanSku] = url;
  inMemoryPhotoMap[skuCode.trim().toUpperCase()] = url;
  try {
    const keys = Object.keys(inMemoryPhotoMap);
    const toPersist: Record<string, string> = {};
    let count = 0;
    for (const k of keys) {
      const val = inMemoryPhotoMap[k];
      if (val && !val.startsWith('data:') && count < 150) {
        toPersist[k] = val;
        count++;
      }
    }
    localStorage.setItem(LOCAL_PHOTOS_KEY, JSON.stringify(toPersist));
  } catch (e) {
    console.warn('Storage quota safeguard prevented photo cache persistence:', e);
  }
}

/**
 * Remove photo from local cache
 */
export function removeCachedSkuPhoto(skuCode: string): void {
  const cleanSku = sanitizeSkuForPath(skuCode);
  delete inMemoryPhotoMap[cleanSku];
  delete inMemoryPhotoMap[skuCode.trim().toUpperCase()];
  try {
    localStorage.setItem(LOCAL_PHOTOS_KEY, JSON.stringify(inMemoryPhotoMap));
  } catch (e) {
    console.warn('Failed to remove from local photo cache', e);
  }
}

/**
 * Convert base64 data URL to Blob
 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const arr = dataUrl.split(',');
  const mime = arr[0].match(/:(.*?);/)?.[1] || 'image/jpeg';
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new Blob([u8arr], { type: mime });
}

/**
 * Helper to convert Blob/File to base64 Data URL
 */
export function blobToDataUrl(blob: Blob | File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/**
 * Upload and link a product photo for a specific SKU into Supabase `product_photos`.
 */
export async function uploadSkuPhoto(
  skuCode: string,
  rawFile: File | Blob,
  productMeta?: Partial<GroheProduct>,
  onProgress?: (progress: UploadProgressInfo) => void
): Promise<UploadResult> {
  if (!skuCode || !skuCode.trim()) {
    return { success: false, error: 'SKU Code is required' };
  }

  const cleanSku = sanitizeSkuForPath(skuCode);
  const { data: userData } = await supabase.auth.getUser();
  const user = userData?.user;

  if (!user) {
    const err = 'You must be logged in to save and share product photos.';
    onProgress?.({
      stage: 'error',
      percent: 0,
      message: err
    });
    return { success: false, error: err };
  }

  const metaName =
    (typeof user.user_metadata?.displayName === 'string' && user.user_metadata.displayName.trim()) ||
    '';
  const userIdentifier = user.email || metaName || 'Team Member';

  try {
    onProgress?.({
      stage: 'compressing',
      percent: 25,
      message: 'Compressing screenshot...'
    });

    const optimizedResult: ImageOptimizationResult = await optimizeProductImage(rawFile, {
      maxWidth: 1000,
      maxHeight: 1000,
      quality: 0.82,
      format: 'image/jpeg',
      backgroundColor: '#FFFFFF'
    });

    const stats = {
      originalSize: optimizedResult.formattedOriginalSize,
      optimizedSize: optimizedResult.formattedOptimizedSize,
      reductionPercentage: optimizedResult.reductionPercentage
    };

    onProgress?.({
      stage: 'uploading',
      percent: 60,
      message: `Uploading to Supabase Storage (${stats.optimizedSize})...`,
      stats
    });

    const nowIso = new Date().toISOString();
    const upperSku = skuCode.trim().toUpperCase();
    const storagePath = `skus/${cleanSku}.jpg`;

    let uploadedUrl = '';
    const cloudWriteOperation = async () => {
      const { error: storageErr } = await supabase.storage
        .from(PRODUCT_PHOTOS_BUCKET)
        .upload(storagePath, optimizedResult.blob, {
          contentType: 'image/jpeg',
          cacheControl: '31536000',
          upsert: true
        });
      if (storageErr) throw storageErr;

      const { data: pubData } = supabase.storage
        .from(PRODUCT_PHOTOS_BUCKET)
        .getPublicUrl(storagePath);
      uploadedUrl = `${pubData.publicUrl}?v=${Date.now()}`;

      const { error: photoErr } = await supabase.from('product_photos').upsert(
        {
          sku_key: cleanSku,
          sku_code: upperSku,
          image_url: uploadedUrl,
          photo_data: null,
          uploaded_by: userIdentifier,
          size_bytes: optimizedResult.optimizedSize,
          updated_at: nowIso
        },
        { onConflict: 'sku_key' }
      );
      if (photoErr) throw photoErr;

      const productPayload: Record<string, any> = {
        doc_id: cleanSku,
        sku_code: upperSku,
        image_url: uploadedUrl,
        has_photo: true,
        updated_at: nowIso,
        photo_uploaded_by: userIdentifier,
        photo_updated_at: nowIso
      };

      if (productMeta?.description) productPayload.description = productMeta.description;
      if (productMeta?.designGroup) productPayload.design_group = productMeta.designGroup;
      if (productMeta?.priceSegment) productPayload.price_segment = productMeta.priceSegment;
      if (productMeta?.mrp) productPayload.mrp = productMeta.mrp;
      if (productMeta?.dp) productPayload.dp = productMeta.dp;
      if (productMeta?.countryOfOrigin) productPayload.country_of_origin = productMeta.countryOfOrigin;
      if (productMeta?.productType) productPayload.product_type = productMeta.productType;

      await supabase
        .from('products')
        .upsert(productPayload, { onConflict: 'doc_id' })
        .then(({ error }) => {
          if (error) console.warn('Catalog metadata sync note:', error);
        });
    };

    await Promise.race([
      cloudWriteOperation(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Cloud sync timed out after 15 seconds. Please check your connection.')), 15000)
      )
    ]);

    missingPhotoSkus.delete(cleanSku);
    persistMissingPhotoSkus();
    setCachedSkuPhoto(skuCode, uploadedUrl);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('sku-photo-updated', {
          detail: { skuCode: upperSku, cleanSku, imageUrl: uploadedUrl }
        })
      );
    }

    onProgress?.({
      stage: 'complete',
      percent: 100,
      message: 'Photo saved to Supabase Storage & shared to team!',
      stats
    });

    return {
      success: true,
      imageUrl: uploadedUrl,
      stats
    };
  } catch (err: any) {
    console.warn('Notice syncing SKU photo to Cloud:', err);

    let displayError = 'Failed to save photo — please try again.';
    if (err?.message?.includes('row-level security') || err?.message?.includes('permission')) {
      displayError = 'Permission denied: Please ensure you are logged in with an approved team account.';
    } else if (err?.message?.includes('timed out')) {
      displayError = 'Cloud sync timed out (12s limit). Please check network and try again.';
    } else if (err?.message) {
      displayError = `Failed to save photo: ${err.message}`;
    }

    onProgress?.({
      stage: 'error',
      percent: 0,
      message: displayError
    });

    return {
      success: false,
      error: displayError
    };
  }
}

/**
 * Remove/delete a SKU photo
 */
export async function deleteSkuPhoto(skuCode: string): Promise<boolean> {
  const cleanSku = sanitizeSkuForPath(skuCode);

  try {
    await supabase.storage
      .from(PRODUCT_PHOTOS_BUCKET)
      .remove([`skus/${cleanSku}.jpg`, `skus/${cleanSku}.png`, `skus/${cleanSku}.webp`])
      .catch(() => {});

    await supabase
      .from('product_photos')
      .delete()
      .eq('sku_key', cleanSku);

    const nowIso = new Date().toISOString();
    await supabase
      .from('products')
      .update({
        has_photo: false,
        image_url: null,
        photo_updated_at: nowIso,
        updated_at: nowIso
      })
      .eq('doc_id', cleanSku);

    missingPhotoSkus.add(cleanSku);
    persistMissingPhotoSkus();
    removeCachedSkuPhoto(skuCode);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('sku-photo-updated', {
          detail: { skuCode: skuCode.trim().toUpperCase(), cleanSku, imageUrl: undefined }
        })
      );
    }

    return true;
  } catch (err: any) {
    console.warn('Notice deleting photo:', err);
    removeCachedSkuPhoto(skuCode);
    return false;
  }
}

/**
 * Legacy migration stub retained for UI button compatibility.
 */
export async function migrateLegacyPhotosToStorage(): Promise<{
  migratedCount: number;
  migratedSkus: string[];
  localOnlyCount: number;
  localOnlySkus: string[];
  errors: string[];
}> {
  return {
    migratedCount: 0,
    migratedSkus: [],
    localOnlyCount: 0,
    localOnlySkus: [],
    errors: []
  };
}
