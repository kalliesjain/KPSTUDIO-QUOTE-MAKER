import { TileQuoteItem, TileQuoteDetails, GroheProduct, TilePricingUnit } from '../types';

export interface TileSizePreset {
  size: string;
  sqftPerBox: number;
  defaultUnit: TilePricingUnit;
  label: string;
}

export const TILE_SIZE_PRESETS: TileSizePreset[] = [
  { size: '1200*2400', sqftPerBox: 32, defaultUnit: 'sqft', label: '1200*2400 (32 sq.ft/box • 1 pc)' },
  { size: '1200*1800', sqftPerBox: 48, defaultUnit: 'sqft', label: '1200*1800 (48 sq.ft/box • 2 pcs)' },
  { size: '800*2400', sqftPerBox: 21, defaultUnit: 'sqft', label: '800*2400 (21 sq.ft/box • 1 pc)' },
  { size: '800*1600', sqftPerBox: 28, defaultUnit: 'sqft', label: '800*1600 (28 sq.ft/box • 2 pcs)' },
  { size: '600*1200', sqftPerBox: 24, defaultUnit: 'sqft', label: '600*1200 (24 sq.ft/box • 3 pcs)' },
  { size: '600*1200 (2 pc)', sqftPerBox: 16, defaultUnit: 'sqft', label: '600*1200 (16 sq.ft/box • 2 pcs)' },
  { size: '600*600', sqftPerBox: 16, defaultUnit: 'sqft', label: '600*600 (16 sq.ft/box • 4 pcs)' },
  { size: '500*500', sqftPerBox: 8.5, defaultUnit: 'sqft', label: '500*500 15mm (8.5 sq.ft/box • 3 pcs)' },
  { size: '200*1200', sqftPerBox: 13, defaultUnit: 'sqft', label: '200*1200 Plank (13 sq.ft/box • 5 pcs)' },
  { size: '800*800', sqftPerBox: 21, defaultUnit: 'sqft', label: '800*800 (21 sq.ft/box)' },
  { size: '300*600', sqftPerBox: 10, defaultUnit: 'sqft', label: '300*600 (10 sq.ft/box)' },
  { size: '300*450', sqftPerBox: 9, defaultUnit: 'sqft', label: '300*450 (9 sq.ft/box)' },
  { size: '12*18', sqftPerBox: 9, defaultUnit: 'sqft', label: '12*18 Wall (9 sq.ft/box)' },
  { size: '24X18X8', sqftPerBox: 0, defaultUnit: 'piece', label: '24X18X8 Kitchen Sink (Per Piece)' }
];

export const TILE_FINISH_OPTIONS = [
  'POLISH',
  'POLISHED',
  'MATT',
  'DOVE',
  'DOVE PRO',
  'OSLO',
  'CHIFFON',
  'IRIS',
  'SILK',
  'DAZZLE',
  'NOVA',
  'HIGH GLOSS',
  'SATIN',
  'LAPPATO',
  'RUSTIC',
  'ROBUST',
  'CAVA',
  'REGAL',
  'URBANO',
  'CARVING',
  'BOOKMATCH',
  'SUGAR',
  'ROCK',
  'TYPE 2',
  'TYPE 3',
  'TYPE 4',
  'EPOXY'
];

export const TILE_AREA_SUGGESTIONS = [
  'DADI & HALL BATHROOM',
  'MASTER BATHROOM',
  'GUEST BATHROOM',
  'PARENTS BATHROOM',
  'POWDER BATHROOM',
  'HALL FLOORING',
  'LIVING ROOM',
  'BEDROOM FLOOR',
  'KITCHEN WALL',
  'KITCHEN FLOOR',
  'PLATFORM',
  'WALL',
  'WALL-FLOORING',
  'KITCHEN',
  'BALCONY',
  'PARKING',
  'STAIRCASE'
];

export const DEFAULT_TILE_BRANDS = [
  'QUTONE',
  'SIMPOLO',
  'KAJARIA',
  'SOMANY',
  'NITCO',
  'NEXO',
  'CARYSIL',
  'MYK LATICRETE'
];

export const DEFAULT_TILE_TECHNICAL_SPECS: string[] = [
  'As mentioned in our product catalogue, Tile should be Fix with min. gap of 3mm spacers in etch joints of tiles. (For Gvt & Ceramic Material)',
  'In Book Matched products, It May come some variation between Veins.'
];

export const DEFAULT_TILE_TERMS: string[] = [
  '100% ADVANCE PAYMENT',
  'PLEASE CHECK THE MATERIAL AT THE TIME OF DELIVERY',
  'NO RETURN AFTER DELIVERY',
  'NO COMPLAINED WILL BE ENTERTAINED AFTER LAYING OF TILES',
  'EXPECTED DELIVERY TIME 7 DAYS',
  'INTEREST OF 24% WILL BE CHARGED FOR ANY DELAY ON PAYMENTS BEYOND 30 DAYS FROM THE DATE OF DELIVERY',
  'TRANSPORTATION WILL BE CHARGED EXTRA'
];

export function createDefaultTileDetails(): TileQuoteDetails {
  return {
    quoteMode: 'with_qty',
    hideDesignNameInExport: false,
    hideBrandInExport: false,
    brandHeader: 'QUTONE | Luxuria SURAT',
    showTopBanner: true,
    reference: '',
    architectPhone: '',
    extraCharges: [
      { id: 'freight', label: 'FREIGHT WITH UNLOADING', amount: 0 }
    ]
  };
}

/**
 * Extracts clean display Tile / Design Name from a catalog product description
 * (e.g. "PATAGONIA BINACO (1200*2400)" -> "PATAGONIA BINACO").
 */
export function extractCleanTileDesignName(prod: GroheProduct): string {
  const desc = String(prod.description || '').trim();
  if (!desc) return prod.skuCode || '';
  return desc.replace(/\s*\(\d+\s*[xX×*]\s*\d+[^)]*\)\s*$/, '').trim() || desc;
}

/**
 * Infers standard Sq.Ft per box coverage from common tile dimensions (in mm).
 */
export function inferSqftPerBoxFromSize(rawSize: string): number {
  const norm = String(rawSize || '')
    .toUpperCase()
    .replace(/[×X\s]+/g, '*')
    .trim();

  const exactPreset = TILE_SIZE_PRESETS.find(
    p => p.size.toUpperCase().replace(/[×X\s]+/g, '*') === norm
  );
  if (exactPreset) return exactPreset.sqftPerBox;

  if (norm.includes('1200*2400')) return 32;
  if (norm.includes('1200*1800')) return 48;
  if (norm.includes('800*2400')) return 21;
  if (norm.includes('800*1600')) return 28;
  if (norm.includes('600*1200')) return 24;
  if (norm.includes('600*600')) return 16;
  if (norm.includes('500*500')) return 8.5;
  if (norm.includes('200*1200')) return 13;
  if (norm.includes('800*800')) return 21;
  if (norm.includes('300*600')) return 10;
  if (norm.includes('300*450')) return 9;
  if (norm.includes('12*18')) return 9;
  return 0;
}

export function isKitchenOrCarysilItem(
  item: Pick<TileQuoteItem, 'brand' | 'pricingUnit' | 'sectionName'>
): boolean {
  const sec = (item.sectionName || '').trim().toLowerCase();
  if (sec && sec !== 'tiles' && sec !== 'tiles & surfaces') return true;
  if ((item.brand || '').toUpperCase().includes('CARYSIL')) return true;
  return item.pricingUnit === 'piece';
}

export interface TileLineCalculation {
  totalSqft: number;
  totalSqftDisplay: string;
  lineMrp: number;
  lineTotal: number;
}

/**
 * Calculates exact Sq.Ft, line MRP, and line offer amount for a single Tiles / Sink / Adhesive row.
 */
export function calculateTileItemTotals(item: TileQuoteItem): TileLineCalculation {
  const qty = Math.max(0, Number(item.boxesOrQty) || 0);
  const mrp = Math.max(0, Number(item.mrp) || 0);
  const offer = Math.max(0, Number(item.offerPrice) || 0);
  const sqftPerBox = Math.max(0, Number(item.sqftPerBox) || 0);

  if (item.pricingUnit === 'sqft') {
    const totalSqft = qty * sqftPerBox;
    const effectiveSqft = sqftPerBox > 0 ? totalSqft : qty;
    return {
      totalSqft: effectiveSqft,
      totalSqftDisplay: sqftPerBox > 0 ? effectiveSqft.toFixed(2) : '',
      lineMrp: mrp * effectiveSqft,
      lineTotal: offer * effectiveSqft
    };
  }

  // Per piece (kitchen sink) or per bag (tile adhesive)
  return {
    totalSqft: 0,
    totalSqftDisplay:
      item.pricingUnit === 'piece'
        ? item.customSqftLabel?.trim() || (item.size ? item.size.toLowerCase() : '')
        : '',
    lineMrp: mrp * qty,
    lineTotal: offer * qty
  };
}

/**
 * Encodes & decodes Tiles catalog metadata stored cleanly inside existing GroheProduct schema
 * without requiring Postgres table alterations.
 */
export function extractTileMetaFromProduct(prod: GroheProduct): {
  size: string;
  finish: string;
  sqftPerBox: number;
  pricingUnit: TilePricingUnit;
} {
  let size = prod.designGroup || '1200*2400';
  let finish = prod.finish || 'POLISH';
  let sqftPerBox = 0;
  let pricingUnit: TilePricingUnit = 'sqft';

  const features = Array.isArray(prod.features) ? prod.features : [];
  for (const f of features) {
    const s = String(f || '');
    if (s.startsWith('TILE_SIZE:')) size = s.slice(10).trim() || size;
    else if (s.startsWith('TILE_SQFT_BOX:')) sqftPerBox = parseFloat(s.slice(14)) || 0;
    else if (s.startsWith('TILE_UNIT:')) {
      const u = s.slice(10).trim().toLowerCase();
      if (u === 'piece' || u === 'bag' || u === 'sqft') pricingUnit = u;
    } else if (s.startsWith('TILE_FINISH:')) {
      finish = s.slice(12).trim() || finish;
    }
  }

  if (prod.productType?.toLowerCase().includes('adhesive')) pricingUnit = 'bag';
  else if (prod.productType?.toLowerCase().includes('sink')) pricingUnit = 'piece';

  if (pricingUnit === 'sqft' && sqftPerBox <= 0) {
    sqftPerBox = inferSqftPerBoxFromSize(size) || 32;
  }

  return { size, finish, sqftPerBox, pricingUnit };
}

export function buildTileCatalogProduct(input: {
  skuCode: string;
  description: string;
  brand: string;
  finish: string;
  size: string;
  sqftPerBox: number;
  pricingUnit: TilePricingUnit;
  mrp: number;
  dp?: number;
  imageUrl?: string;
}): GroheProduct {
  const cleanSku = (input.skuCode || '').trim() || `TILE_${Date.now()}`;
  const productType =
    input.pricingUnit === 'bag'
      ? 'Tile Adhesive'
      : input.pricingUnit === 'piece'
      ? 'Kitchen Sink / Unit'
      : 'Wall & Floor Tiles';

  return {
    skuCode: cleanSku,
    description: (input.description || `${input.brand} ${input.finish} ${input.size}`).trim(),
    designGroup: input.size || '1200*2400',
    brand: (input.brand || 'QUTONE').trim().toUpperCase(),
    priceSegment: input.pricingUnit === 'sqft' ? 'SQFT' : input.pricingUnit.toUpperCase(),
    mrp: Number(input.mrp) || 0,
    dp: Number(input.dp) || 0,
    status: 'Active',
    productType,
    productTypeGroup: 'TILES',
    finish: (input.finish || 'POLISH').trim().toUpperCase(),
    imageUrl: input.imageUrl,
    hasPhoto: Boolean(input.imageUrl),
    features: [
      `TILE_SIZE:${input.size || ''}`,
      `TILE_FINISH:${(input.finish || 'POLISH').toUpperCase()}`,
      `TILE_SQFT_BOX:${Number(input.sqftPerBox) || 0}`,
      `TILE_UNIT:${input.pricingUnit}`
    ],
    updatedAt: new Date().toISOString()
  };
}
