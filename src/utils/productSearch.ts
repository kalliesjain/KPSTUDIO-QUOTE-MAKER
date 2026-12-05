import { GroheProduct } from '../types';

/**
 * Normalizes SKU / Part number codes by stripping punctuation,
 * spaces, hyphens, dots, slashes, and Excel decimal extensions.
 * e.g.:
 * "32 824 000" -> "32824000"
 * "26662000.0" -> "26662000"
 * "13252000.00" -> "13252000"
 * "32824-000" -> "32824000"
 * "32109 DC1" -> "32109DC1"
 */
export function normalizeCode(raw: any): string {
  if (raw === null || raw === undefined) return '';
  let str = String(raw).trim();
  // Strip trailing Excel decimal like .0, .00, .000 from float conversions
  str = str.replace(/\.0+$/, '').replace(/\.0+\s*$/, '');
  // Remove non-alphanumeric characters
  return str.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

/**
 * Extracts numeric core of SKU code (e.g. "32109DC1" -> "32109", "26662000" -> "26662000")
 */
export function getNumericCore(raw: any): string {
  const norm = normalizeCode(raw);
  const match = norm.match(/\d+/);
  return match ? match[0] : norm;
}

/**
 * Smart Search Matching function for GROHE products.
 * Handles:
 * - Single or multiple SKU queries (comma / space / newline / tab separated)
 * - Raw code format matching (e.g. "26 662 000" or "13 252 000" or "26662000.0")
 * - Partial code matching (e.g. "26662" or "13252" matching "26662000" or "13252000")
 * - Multi-word text search matching in description, collection, design group, category, finish, origin
 */
export function searchMatchProduct(product: GroheProduct, query: string): boolean {
  if (!query || !query.trim()) return true;

  const rawQuery = query.trim();

  const normProductSku = normalizeCode(product.skuCode);
  const productNumCore = getNumericCore(product.skuCode);

  // 1. Direct normalized SKU substring match
  const normQuery = normalizeCode(rawQuery);
  if (normQuery.length >= 2 && normProductSku.includes(normQuery)) {
    return true;
  }
  if (normProductSku.length >= 3 && normQuery.includes(normProductSku)) {
    return true;
  }

  // 2. Numeric core match (e.g. searching "26662000" or "13252000" or "26662")
  const queryNumCore = getNumericCore(rawQuery);
  if (queryNumCore.length >= 4 && (productNumCore.includes(queryNumCore) || queryNumCore.includes(productNumCore))) {
    return true;
  }

  // 3. Multi-code list queries separated by newlines, commas, semicolons, tabs, or spaces between digits
  const multiTokens = rawQuery.split(/[\n,;\t\s]+/).filter(Boolean);
  if (multiTokens.length > 1) {
    const containsCodes = multiTokens.some(t => {
      const n = normalizeCode(t);
      return n.length >= 4 && /\d/.test(n);
    });

    if (containsCodes) {
      const matched = multiTokens.some(tok => {
        const normTok = normalizeCode(tok);
        if (!normTok) return false;
        if (normProductSku.includes(normTok) || normTok.includes(normProductSku)) return true;
        const tokNumCore = getNumericCore(tok);
        if (tokNumCore.length >= 4 && productNumCore.includes(tokNumCore)) return true;
        return false;
      });
      if (matched) return true;
    }
  }

  // 4. Multi-word text search across SKU, description, design group, category, price segment, finish, origin, status
  const segText = product.priceSegment ? `${product.priceSegment} segment-${product.priceSegment} group-${product.priceSegment}` : '';
  const searchableText = [
    product.skuCode,
    normProductSku,
    product.description,
    product.designGroup,
    product.priceSegment || '',
    segText,
    product.productType || '',
    product.productTypeGroup || '',
    product.finish || '',
    product.countryOfOrigin || '',
    product.status || ''
  ].join(' ').toLowerCase();

  const textTokens = rawQuery.toLowerCase().split(/\s+/).filter(Boolean);

  return textTokens.every(token => {
    // Check if token matches price segment directly (e.g. "g4", "g5", "g7", "g3", "g2")
    if (product.priceSegment && token === product.priceSegment.toLowerCase()) {
      return true;
    }
    const normTok = normalizeCode(token);
    if (normTok.length >= 3 && normProductSku.includes(normTok)) return true;
    return searchableText.includes(token);
  });
}
