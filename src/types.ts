export type QuoteDivision = 'bathware' | 'tiles';

export type TilePricingUnit = 'sqft' | 'piece' | 'bag';

export type TileQuoteMode = 'with_qty' | 'selection_only';

export interface TileProduct {
  skuCode: string;
  brand: string;
  collection: string;
  designName: string;
  size: string;
  finish: string;
  pricingUnit: TilePricingUnit;
  sqftPerBox: number;
  piecesPerBox?: number | null;
  msp: number;
  lendingCost: number;
  imageUrl?: string;
  status?: string;
  uploadedBy?: string;
  updatedAt?: string;
}

export interface TileQuoteItem {
  id: string;
  skuCode?: string;
  designName?: string; // e.g. 'PATAGONIA BINACO' — always shown in editor, toggleable in client exports
  brand?: string;
  imageUrl?: string;
  finish: string;
  size: string;
  areaOfApplication: string;
  pricingUnit: TilePricingUnit;
  sqftPerBox: number;
  customSqftLabel?: string; // e.g. '24x18x8' shown in TOTAL SQFT cell for sinks/pieces
  mrp: number;
  discountPercent?: number;
  offerPrice: number;
  boxesOrQty: number;
  sectionName?: string; // Optional section grouping (e.g. 'Kitchen / Carysil')
  requiredAreaSqft?: number;
  wastagePercent?: number;
  notes?: string;
}

export interface TilesPdfExportOptions {
  showSerialNumberColumn: boolean;
  showImageColumn: boolean;
  showTileNameColumn: boolean;
  showBrandColumn: boolean;
  showFinishColumn: boolean;
  showSizeColumn: boolean;
  showAreaColumn: boolean;
  showMrpColumn: boolean;
  showOfferRateColumn: boolean;
  showQtyAndSqftColumns: boolean;
  showTotalColumn: boolean;
  selectedSizes?: string[];
  includeHeaderFooterLogos: boolean;
  includeGrandTotalRow: boolean;
  showTopBanner: boolean;
  brandHeader?: string;
}

export interface TileExtraCharge {
  id: string;
  label: string;
  amount: number;
}

export interface TileQuoteDetails {
  quoteMode?: TileQuoteMode; // 'with_qty' = BOQ w/ Boxes & Totals | 'selection_only' = Shortlist Rate Sheet (No Qty)
  hideDesignNameInExport?: boolean; // Anti-bargain privacy: hides Tile Design Name from client PDF/Excel
  hideBrandInExport?: boolean;      // Anti-bargain privacy: hides Brand name/logo from client PDF/Excel
  brandHeader?: string; // e.g. 'QUTONE | Luxuria SURAT'
  showTopBanner?: boolean;
  reference?: string;
  architectPhone?: string;
  extraCharges: TileExtraCharge[];
  technicalSpecs?: string[];
  termsAndConditions?: string[];
}

export type PipelineStatus = 'Draft' | 'Hot Lead' | 'Warm Lead' | 'Cold Lead' | 'Won' | 'Lost';

export type FollowUpChannel =
  | 'Call'
  | 'WhatsApp'
  | 'Showroom Visit'
  | 'Site Visit'
  | 'Architect Meeting'
  | 'Email';

export interface FollowUpEntry {
  id: string;
  createdAt: string;
  channel: FollowUpChannel;
  note: string;
  nextFollowUpDate?: string; // YYYY-MM-DD
  loggedBy: string;
  loggedByEmail?: string;
  loggedByUid?: string;
  statusAfter?: PipelineStatus;
}

export interface GroheProduct {
  skuCode: string;
  description: string;
  designGroup: string;
  brand?: string; // e.g. 'GROHE' | 'American Standard'
  priceSegment?: string; // e.g. G2, G3, G4, G5, G7, AS
  mrp: number;
  dp: number;
  status?: string; // 'Active' | 'Pruned' | 'Pruning'
  countryOfOrigin?: string;
  productType?: string;
  productTypeGroup?: string;
  finish?: string;
  imageUrl?: string;
  hasPhoto?: boolean;
  features?: string[];
  divisions?: QuoteDivision[]; // e.g. ['bathware'] or ['bathware', 'tiles'] for shared brands like CARYSIL
  uploadedBy?: string;
  updatedAt?: string;
}

export interface PdfExportOptions {
  showMrpColumn: boolean;
  showDiscountColumn: boolean;
  showTotalMrpColumn?: boolean;
  showQuantityColumn?: boolean;
  showUnitOfferColumn?: boolean;
  showOfferPriceColumn?: boolean;
  showPriceSegmentColumn: boolean;
  selectedPriceSegments?: string[];
  showSerialNumberColumn: boolean;
  showSkuCodeColumn?: boolean;
  showImageColumn?: boolean;
  showCountryOfOriginColumn?: boolean;
  showDesignCollection?: boolean;
  showStatusColumn?: boolean;
  includeCompanyHeaderFooter: boolean;
  includeGrandTotalRow: boolean;
  templateLayout?: 'master_template' | 'standard';
  orientation?: 'landscape' | 'portrait';
}

export interface QuoteItem {
  id: string;
  product: GroheProduct;
  quantity: number;
  customDiscountPercent?: number; // Override default quote discount
  unitPriceOverride?: number; // Custom unit price if applied
  roomZone?: string; // e.g., "Master Bath", "Guest Bathroom", "Powder Room", "Kitchen"
  notes?: string;
}

export interface QuoteSection {
  id: string;
  name: string; // e.g. "Master Bathroom", "Guest Bathroom", "Powder Room", "Kids Bathroom"
  items: QuoteItem[];
}

export interface CustomerDetails {
  name: string;
  phone: string;
  email?: string;
  projectAddress?: string;
  architectName?: string;
  city?: string;
}

export interface ShowroomLogos {
  headerCompany?: string; // Top-Right: KP Studio (or custom showroom logo)
  headerGrohe?: string;   // Top-Right: GROHE brand logo
  footerLixil?: string;   // Footer Left: LIXIL / American Standard / GROHE / INAX
  footerQutone?: string;  // Footer Center-Left: QUTONE
  footerCarysil?: string; // Footer Center-Right: CARYSIL
  footerAddress?: string; // Footer Right: KP Studio Address Block
  tilesBanner?: string;   // Optional custom architectural banner for Tiles Selection Sheet
}

export interface ShowroomInfo {
  name: string;
  tagline: string;
  address: string;
  city: string;
  phone: string;
  email: string;
  gstin?: string;
  termsAndConditions: string[];
  tileTechnicalSpecs?: string[];
  tileTermsAndConditions?: string[];
  customLogos?: ShowroomLogos;
}

export interface QuoteVersionRecord {
  version: number; // e.g. 1, 2, 3
  savedAt: string;
  savedBy?: string;
  savedByEmail?: string;
  totalAmount: number;
  totalMrp?: number;
  totalSavings?: number;
  overallSavingsPercent?: string | number;
  itemCount: number;
  notes?: string;
  revisionNote?: string;
  customerSnapshot?: CustomerDetails;
  sectionsSnapshot: QuoteSection[];
  itemsSnapshot?: QuoteItem[]; // for backward compatibility
  tileItemsSnapshot?: TileQuoteItem[];
  tileDetailsSnapshot?: TileQuoteDetails;
  defaultDiscountPercent?: number;
  extraLumpSumDiscount?: number;
  taxRatePercent?: number;
  taxType?: 'inclusive' | 'exclusive' | 'none';
  quoteSnapshot?: Quotation; // full object snapshot
}

export interface Quotation {
  id: string;
  quoteDivision?: QuoteDivision; // 'bathware' (default) | 'tiles'
  quoteNumber: string;
  version: number; // Current version, defaults to 1
  revisionNote?: string; // Optional reason/label for current revision
  originalQuoteId?: string; // Link to root quote if revised
  versionHistory?: QuoteVersionRecord[]; // Array of archived versions (v1, v2, v3...)
  createdAt: string;
  updatedAt: string;
  validityDays: number;
  salesExecutive: string;
  userId?: string;
  userEmail?: string;
  customer: CustomerDetails;
  sections: QuoteSection[]; // Organized by bathroom sections
  items?: QuoteItem[]; // Legacy flat items support
  tileItems?: TileQuoteItem[];
  tileDetails?: TileQuoteDetails;
  defaultDiscountPercent: number; // e.g. 35% or custom
  segmentDiscounts?: Record<string, number>; // e.g. { G3: 50, G4: 52, G5: 55 }
  extraLumpSumDiscount: number;
  taxRatePercent: number; // 18% GST typical for sanitaryware in India
  taxType: 'inclusive' | 'exclusive' | 'none';
  notes?: string;
  status: 'draft' | 'shared' | 'confirmed' | 'archived';
  pipelineStatus?: PipelineStatus; // 'Draft' | 'Hot Lead' | 'Warm Lead' | 'Cold Lead' | 'Won' | 'Lost'
  archived?: boolean; // When true, moved to safe archive view
  followUps?: FollowUpEntry[];
  nextFollowUpDate?: string; // YYYY-MM-DD
  lastFollowUpAt?: string;
  lastFollowUpNote?: string;
  lastFollowUpBy?: string;
}

export interface SavedQuoteSummary {
  id: string;
  quoteDivision?: QuoteDivision;
  quoteNumber: string;
  version: number;
  revisionNote?: string;
  totalVersions: number;
  customerName: string;
  customerPhone: string;
  architectName?: string;
  projectAddress?: string;
  totalAmount: number;
  totalMrp: number;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
  salesExecutive: string;
  userId?: string;
  userEmail?: string;
  status: 'draft' | 'shared' | 'confirmed' | 'archived';
  pipelineStatus?: PipelineStatus;
  archived?: boolean;
  versionHistory?: QuoteVersionRecord[];
  followUps?: FollowUpEntry[];
  nextFollowUpDate?: string;
  lastFollowUpAt?: string;
  lastFollowUpNote?: string;
  lastFollowUpBy?: string;
}

export interface TeamUserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: 'admin' | 'sales_executive' | 'manager';
  status: 'active' | 'pending' | 'disabled';
  createdAt: string;
  approvedAt?: string;
  approvedBy?: string;
}

export type PaymentMode = 'Cash' | 'UPI' | 'RTGS / NEFT' | 'Cheque' | 'Card' | 'Other';
export type ChequeStatus = 'Cleared' | 'Pending' | 'Bounced';

export interface ClientPayment {
  id: string;
  quotationId: string;
  clientKey: string;
  customerName: string;
  customerPhone: string;
  amount: number;
  paymentDate: string; // YYYY-MM-DD
  mode: PaymentMode;
  chequeStatus: ChequeStatus;
  referenceNo: string;
  notes: string;
  recordedBy: string;
  recordedByEmail: string;
  createdAt: string;
  updatedAt: string;
}

export type ChallanStatus = 'Draft' | 'Dispatched' | 'Delivered' | 'Cancelled';

export interface DeliveryChallanItem {
  id: string;
  challanId: string;
  itemRefId: string;
  skuCode: string;
  itemName: string;
  brand: string;
  sizeOrSpec: string;
  areaOrSection: string;
  unit: string;
  orderedQty: number;
  dispatchedQty: number;
  batchShade: string;
}

export interface DeliveryChallan {
  id: string;
  challanNumber: string;
  quotationId: string;
  clientKey: string;
  customerName: string;
  customerPhone: string;
  siteAddress: string;
  dispatchDate: string; // YYYY-MM-DD
  vehicleNo: string;
  driverName: string;
  driverPhone: string;
  status: ChallanStatus;
  notes: string;
  createdBy: string;
  createdByEmail: string;
  createdAt: string;
  updatedAt: string;
  items: DeliveryChallanItem[];
}

