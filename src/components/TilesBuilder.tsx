import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Save,
  Plus,
  Trash2,
  Download,
  FileSpreadsheet,
  Calculator,
  Upload,
  BookmarkPlus,
  Search,
  Layers,
  Settings2,
  X,
  ArrowUp,
  ArrowDown,
  FileCheck,
  MessageSquarePlus,
  BellRing,
  History,
  Share2,
  Check,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import {
  Quotation,
  ShowroomInfo,
  TileQuoteItem,
  TilePricingUnit,
  TileProduct,
  TilesPdfExportOptions,
  PipelineStatus,
  FollowUpChannel,
  QuoteVersionRecord
} from '../types';
import {
  TILE_SIZE_PRESETS,
  TILE_FINISH_OPTIONS,
  TILE_AREA_SUGGESTIONS,
  DEFAULT_TILE_BRANDS,
  DEFAULT_TILE_TECHNICAL_SPECS,
  DEFAULT_TILE_TERMS,
  calculateTileItemTotals,
  createDefaultTileDetails,
  inferSqftPerBoxFromSize,
  isKitchenOrCarysilItem
} from '../utils/tilePresets';
import { calculateQuoteTotals, normalizeQuote } from '../utils/quoteUtils';
import { createFollowUpEntry, getFollowUpDueInfo } from '../utils/followUpUtils';
import {
  upsertTileProducts,
  subscribeToTileProducts,
  getCachedTileProducts,
  sharedProductToTileProduct
} from '../services/tileProductsService';
import { getSharedProductsForTiles, subscribeToProductsUpdate } from '../services/productStorage';
import { uploadTileImageToStorage } from '../services/productPhotoService';
import { addFollowUpToQuotationInFirestore } from '../services/firestoreService';
import { addFollowUpToQuotationLocal } from '../services/storage';
import { exportTilesQuotationToPdf } from '../services/tilesPdfExport';
import { exportTilesQuotationToExcel } from '../services/tilesExcelExport';
import { useAuth } from '../context/AuthContext';
import { TilesCatalogPanel } from './TilesCatalogPanel';
import { PipelineStatusSelector } from './PipelineStatusSelector';
import { FollowUpModal } from './FollowUpModal';
import { QuoteVersionHistoryModal } from './QuoteVersionHistoryModal';

interface TilesBuilderProps {
  quote: Quotation;
  showroom: ShowroomInfo;
  onChange: (updated: Quotation) => void;
  onSaveQuote: (createNewVersion?: boolean, revisionNote?: string) => Promise<void>;
  onUpdatePipelineStatus: (status: PipelineStatus) => Promise<void>;
  onShowToast?: (msg: string) => void;
}

const ADD_ITEM_PRESETS: Array<{
  label: string;
  finish: string;
  size: string;
  sqftPerBox: number;
  pricingUnit: TilePricingUnit;
  area: string;
  brand: string;
}> = [
  { label: '1200×2400 (32 sf/bx)', finish: 'POLISHED', size: '1200*2400', sqftPerBox: 32, pricingUnit: 'sqft', area: 'HALL FLOORING', brand: 'QUTONE' },
  { label: '1200×1800 (48 sf/bx)', finish: 'POLISHED', size: '1200*1800', sqftPerBox: 48, pricingUnit: 'sqft', area: 'MASTER BATHROOM', brand: 'QUTONE' },
  { label: '800×2400 (21 sf/bx)', finish: 'MATT / POLISH', size: '800*2400', sqftPerBox: 21, pricingUnit: 'sqft', area: 'PLATFORM', brand: 'QUTONE' },
  { label: '800×1600 (28 sf/bx)', finish: 'POLISHED', size: '800*1600', sqftPerBox: 28, pricingUnit: 'sqft', area: 'WALL-FLOORING', brand: 'QUTONE' },
  { label: '600×1200 • 3 pc (24 sf/bx)', finish: 'POLISHED', size: '600*1200', sqftPerBox: 24, pricingUnit: 'sqft', area: 'MASTER BATHROOM', brand: 'QUTONE' },
  { label: '600×1200 • 2 pc (16 sf/bx)', finish: 'MATT', size: '600*1200', sqftPerBox: 16, pricingUnit: 'sqft', area: 'BATHROOM FLOOR', brand: 'OTHER' },
  { label: '600×600 (16 sf/bx)', finish: 'MATT', size: '600*600', sqftPerBox: 16, pricingUnit: 'sqft', area: 'BALCONY', brand: 'QUTONE' },
  { label: '500×500 15mm (8.5 sf/bx)', finish: 'MATT', size: '500*500', sqftPerBox: 8.5, pricingUnit: 'sqft', area: 'PARKING', brand: 'QUTONE' },
  { label: '200×1200 Plank (13 sf/bx)', finish: 'MATT', size: '200*1200', sqftPerBox: 13, pricingUnit: 'sqft', area: 'BEDROOM FLOOR', brand: 'QUTONE' },
  { label: '12×18 Wall (9 sf/bx)', finish: 'POLISH', size: '12*18', sqftPerBox: 9, pricingUnit: 'sqft', area: 'WALL', brand: 'OTHER' },
  { label: 'Kitchen Sink (Per Piece)', finish: 'MATT', size: '24X18X8', sqftPerBox: 0, pricingUnit: 'piece', area: 'KITCHEN', brand: 'CARYSIL' },
  { label: 'Adhesive (Per Bag)', finish: 'TYPE 3', size: '20 KG BAG', sqftPerBox: 0, pricingUnit: 'bag', area: 'WALL-FLOORING', brand: 'MYK LATICRETE' }
];

export const TilesBuilder: React.FC<TilesBuilderProps> = ({
  quote,
  showroom,
  onChange,
  onSaveQuote,
  onUpdatePipelineStatus,
  onShowToast
}) => {
  const { currentUser, userProfile } = useAuth();
  const [isSaving, setIsSaving] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [showCatalogModal, setShowCatalogModal] = useState(false);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [showMoreDetails, setShowMoreDetails] = useState(false);
  const [showTermsEditor, setShowTermsEditor] = useState(false);
  const [showFollowUpModal, setShowFollowUpModal] = useState(false);
  const [showVersionHistoryModal, setShowVersionHistoryModal] = useState(false);
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);
  const [calcOpenRowId, setCalcOpenRowId] = useState<string | null>(null);
  const [editingSqft, setEditingSqft] = useState<{ id: string; value: string } | null>(null);

  // Inline Quick Search state (merges tile_products + shared cross-division brands like CARYSIL)
  const [tilesOnly, setTilesOnly] = useState<TileProduct[]>(getCachedTileProducts);
  const [sharedTiles, setSharedTiles] = useState<TileProduct[]>(() =>
    getSharedProductsForTiles().map(sharedProductToTileProduct)
  );
  const tileCatalog = useMemo(() => {
    const map = new Map<string, TileProduct>();
    tilesOnly.forEach(t => map.set(t.skuCode, t));
    sharedTiles.forEach(s => {
      if (!map.has(s.skuCode)) map.set(s.skuCode, s);
    });
    return Array.from(map.values());
  }, [tilesOnly, sharedTiles]);
  const [quickQuery, setQuickQuery] = useState('');
  const [isQuickOpen, setIsQuickOpen] = useState(false);
  const quickSearchRef = useRef<HTMLDivElement>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);

  const [pdfOptions, setPdfOptions] = useState<TilesPdfExportOptions>({
    showSerialNumberColumn: true,
    showImageColumn: true,
    showTileNameColumn: false,
    showBrandColumn: false,
    showFinishColumn: true,
    showSizeColumn: true,
    showAreaColumn: true,
    showMrpColumn: true,
    showOfferRateColumn: true,
    showQtyAndSqftColumns: false,
    showTotalColumn: false,
    selectedSizes: [],
    includeHeaderFooterLogos: true,
    includeGrandTotalRow: false,
    showTopBanner: true,
    brandHeader: 'QUTONE | Luxuria SURAT'
  });

  useEffect(() => {
    const unsubTiles = subscribeToTileProducts(setTilesOnly);
    const unsubShared = subscribeToProductsUpdate(() => {
      setSharedTiles(getSharedProductsForTiles().map(sharedProductToTileProduct));
    });
    return () => {
      unsubTiles();
      unsubShared();
    };
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (quickSearchRef.current && !quickSearchRef.current.contains(e.target as Node)) {
        setIsQuickOpen(false);
      }
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setShowAddMenu(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const tileItems = quote.tileItems || [];
  const details = quote.tileDetails || createDefaultTileDetails();
  const [emptyKitchenSections, setEmptyKitchenSections] = useState<string[]>([]);

  const tilesSectionItems = useMemo(
    () => tileItems.filter(it => !isKitchenOrCarysilItem(it)),
    [tileItems]
  );

  const kitchenSections = useMemo(() => {
    const groups = new Map<string, TileQuoteItem[]>();
    for (const name of emptyKitchenSections) {
      if (!groups.has(name)) groups.set(name, []);
    }
    for (const it of tileItems) {
      if (!isKitchenOrCarysilItem(it)) continue;
      const sec = (it.sectionName || '').trim() || 'Kitchen / Carysil';
      if (!groups.has(sec)) groups.set(sec, []);
      groups.get(sec)!.push(it);
    }
    return Array.from(groups.entries()).map(([name, items]) => ({ name, items }));
  }, [tileItems, emptyKitchenSections]);
  const hasEnteredBoxes = useMemo(
    () => tileItems.some(it => (Number(it.boxesOrQty) || 0) > 0),
    [tileItems]
  );
  const totals = useMemo(() => calculateQuoteTotals(quote), [quote]);
  const followUpDueInfo = getFollowUpDueInfo(quote.nextFollowUpDate, quote.pipelineStatus, quote.archived);

  // Sizes available inside the current quote (for Bathware-style PDF filter pills)
  const quoteSizeCounts = useMemo(() => {
    const map = new Map<string, number>();
    tileItems.forEach(it => {
      const sz = (it.size || '').toUpperCase().trim();
      if (!sz) return;
      map.set(sz, (map.get(sz) || 0) + 1);
    });
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [tileItems]);

  const quickMatches = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    if (!q) return [];
    return tileCatalog
      .filter(
        t =>
          t.designName.toLowerCase().includes(q) ||
          t.skuCode.toLowerCase().includes(q) ||
          t.brand.toLowerCase().includes(q) ||
          t.collection.toLowerCase().includes(q) ||
          t.size.toLowerCase().includes(q) ||
          t.finish.toLowerCase().includes(q)
      )
      .slice(0, 10);
  }, [tileCatalog, quickQuery]);

  const updateTileItems = (nextItems: TileQuoteItem[]) => {
    onChange({
      ...quote,
      quoteDivision: 'tiles',
      tileItems: nextItems,
      updatedAt: new Date().toISOString()
    });
  };

  const updateDetails = (patch: Partial<typeof details>) => {
    onChange({
      ...quote,
      quoteDivision: 'tiles',
      tileDetails: { ...details, ...patch },
      updatedAt: new Date().toISOString()
    });
  };

  const addPresetRow = (preset?: {
    finish?: string;
    size?: string;
    sqftPerBox?: number;
    pricingUnit?: TilePricingUnit;
    area?: string;
    brand?: string;
    sectionName?: string;
  }) => {
    const unit = preset?.pricingUnit || 'sqft';
    const size = preset?.size || '1200*2400';
    const isKitchen =
      Boolean(preset?.sectionName) ||
      (preset?.brand || '').toUpperCase().includes('CARYSIL') ||
      unit === 'piece';
    const defaultKitchenSec = kitchenSections[0]?.name || 'Kitchen / Carysil';
    const sqftPerBox =
      preset?.sqftPerBox !== undefined
        ? preset.sqftPerBox
        : unit === 'sqft'
        ? inferSqftPerBoxFromSize(size) || 32
        : 0;

    const newItem: TileQuoteItem = {
      id: `tile_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      designName: '',
      brand: preset?.brand || 'QUTONE',
      finish: preset?.finish || (isKitchen ? 'STANDARD' : 'POLISHED'),
      size,
      areaOfApplication: preset?.area || (isKitchen ? 'KITCHEN' : 'MASTER BATHROOM'),
      pricingUnit: unit,
      sqftPerBox,
      customSqftLabel: unit === 'piece' ? size.toLowerCase() : undefined,
      mrp: 0,
      discountPercent: 0,
      offerPrice: 0,
      boxesOrQty: isKitchen ? 1 : 0,
      ...(isKitchen ? { sectionName: preset?.sectionName || defaultKitchenSec } : {})
    };
    updateTileItems([...tileItems, newItem]);
    setShowAddMenu(false);
  };

  const handleAddCatalogProduct = (tile: TileProduct) => {
    const isKitchen =
      (tile.brand || '').toUpperCase().includes('CARYSIL') ||
      tile.pricingUnit === 'piece';
    const defaultKitchenSec = kitchenSections[0]?.name || 'Kitchen / Carysil';
    const mrpVal = tile.msp || tile.lendingCost || 0;
    const newItem: TileQuoteItem = {
      id: `tile_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      skuCode: tile.skuCode,
      designName: tile.designName,
      brand: tile.brand || 'QUTONE',
      imageUrl: tile.imageUrl,
      finish: tile.finish,
      size: tile.size,
      areaOfApplication: isKitchen ? 'KITCHEN' : tile.pricingUnit === 'bag' ? 'WALL-FLOORING' : 'HALL FLOORING',
      pricingUnit: tile.pricingUnit,
      sqftPerBox: tile.sqftPerBox,
      customSqftLabel: tile.pricingUnit === 'piece' ? tile.size.toLowerCase() : undefined,
      mrp: mrpVal,
      discountPercent: 0,
      offerPrice: mrpVal,
      boxesOrQty: isKitchen ? 1 : 0,
      ...(isKitchen ? { sectionName: defaultKitchenSec } : {})
    };
    updateTileItems([...tileItems, newItem]);
    onShowToast?.(
      isKitchen
        ? `Added ${tile.designName || tile.skuCode} to ${defaultKitchenSec} section.`
        : `Added ${tile.designName || tile.skuCode} at MSP ₹${mrpVal}.`
    );
  };

  const renameKitchenSection = (oldName: string, newName: string) => {
    const clean = newName;
    setEmptyKitchenSections(prev => prev.map(s => (s === oldName ? clean : s)));
    updateTileItems(
      tileItems.map(it =>
        isKitchenOrCarysilItem(it) && ((it.sectionName || 'Kitchen / Carysil') === oldName)
          ? { ...it, sectionName: clean }
          : it
      )
    );
  };

  const moveRowById = (id: string, dir: -1 | 1) => {
    const idx = tileItems.findIndex(it => it.id === id);
    if (idx !== -1) moveRow(idx, dir);
  };

  const updateRow = (id: string, patch: Partial<TileQuoteItem>) => {
    updateTileItems(tileItems.map(item => (item.id === id ? { ...item, ...patch } : item)));
  };

  const removeRow = (id: string) => {
    updateTileItems(tileItems.filter(i => i.id !== id));
  };

  const moveRow = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= tileItems.length) return;
    const copy = [...tileItems];
    const [picked] = copy.splice(index, 1);
    copy.splice(target, 0, picked);
    updateTileItems(copy);
  };

  const compressImageBlob = (blob: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 420;
          const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(String(reader.result || ''));
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.85));
        };
        img.onerror = reject;
        img.src = String(reader.result || '');
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  };

  const saveRowImage = async (blob: Blob, rowId: string, label: string) => {
    const row = tileItems.find(it => it.id === rowId);
    const hint = row?.skuCode || row?.designName || rowId;
    try {
      const publicUrl = await uploadTileImageToStorage(blob, hint);
      updateRow(rowId, { imageUrl: publicUrl });
      onShowToast?.(`${label} uploaded to Supabase Storage!`);
    } catch {
      const dataUrl = await compressImageBlob(blob);
      updateRow(rowId, { imageUrl: dataUrl });
      onShowToast?.(`${label} attached locally (check connection).`);
    }
  };

  const handlePasteRowImage = async (e: React.ClipboardEvent, rowId: string) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        e.preventDefault();
        const blob = items[i].getAsFile();
        if (blob) await saveRowImage(blob, rowId, 'Pasted tile image');
        return;
      }
    }
  };

  const handleSaveRowToCatalog = async (item: TileQuoteItem) => {
    const skuCode =
      item.skuCode?.trim() ||
      `${(item.brand || 'TILE').slice(0, 4)}-${item.finish.slice(0, 3)}-${item.size.replace(/[^0-9A-Z]/gi, '')}-${Date.now().toString().slice(-3)}`;
    const tile: TileProduct = {
      skuCode,
      brand: (item.brand || 'QUTONE').toUpperCase(),
      collection: '',
      designName: item.designName?.trim() || `${item.brand || 'QUTONE'} ${item.finish} ${item.size}`,
      finish: item.finish.toUpperCase(),
      size: item.size,
      sqftPerBox: item.sqftPerBox,
      pricingUnit: item.pricingUnit,
      msp: item.mrp || item.offerPrice,
      lendingCost: item.offerPrice || item.mrp,
      imageUrl: item.imageUrl,
      status: 'Active'
    };
    await upsertTileProducts([tile]);
    updateRow(item.id, { skuCode: tile.skuCode });
    onShowToast?.(`Saved ${tile.designName} to Tiles Catalog!`);
  };

  const handleSaveClick = async (newRev = false) => {
    setIsSaving(true);
    try {
      await onSaveQuote(newRev, newRev ? `Tiles Revision v${(quote.version || 1) + 1}` : undefined);
    } finally {
      setIsSaving(false);
    }
  };

  const handleFollowUpSubmit = async (payload: {
    channel: FollowUpChannel;
    note: string;
    nextFollowUpDate: string;
    newStage?: PipelineStatus;
  }) => {
    const loggedBy =
      userProfile?.displayName?.trim() ||
      currentUser?.displayName?.trim() ||
      currentUser?.email?.split('@')[0] ||
      quote.salesExecutive ||
      'Team Member';

    const entry = createFollowUpEntry(payload, {
      displayName: loggedBy,
      email: currentUser?.email || '',
      uid: currentUser?.uid
    });

    onChange({
      ...quote,
      followUps: [entry, ...(quote.followUps || [])],
      nextFollowUpDate: payload.nextFollowUpDate,
      lastFollowUpAt: entry.createdAt,
      lastFollowUpNote: entry.note,
      lastFollowUpBy: entry.loggedBy,
      ...(payload.newStage ? { pipelineStatus: payload.newStage } : {}),
      updatedAt: new Date().toISOString()
    });

    if (currentUser) {
      await addFollowUpToQuotationInFirestore(quote.id, entry, payload.newStage);
    } else {
      addFollowUpToQuotationLocal(quote.id, entry, payload.newStage);
    }
    onShowToast?.('Follow-up logged.');
  };

  const handleRestoreVersion = (record: QuoteVersionRecord) => {
    if (record.quoteSnapshot) {
      onChange(normalizeQuote({ ...record.quoteSnapshot, version: quote.version, versionHistory: quote.versionHistory }));
    } else {
      onChange({
        ...quote,
        ...(record.customerSnapshot ? { customer: record.customerSnapshot } : {}),
        ...(record.tileItemsSnapshot ? { tileItems: record.tileItemsSnapshot } : {}),
        ...(record.tileDetailsSnapshot ? { tileDetails: record.tileDetailsSnapshot } : {}),
        updatedAt: new Date().toISOString()
      });
    }
    onShowToast?.(`Restored data from v${record.version}. Click Save to keep.`);
  };

  const handleCopySummary = () => {
    const header = `*KP STUDIO — Tiles Selection Summary*\nQuote: #${quote.quoteNumber}\nClient: ${quote.customer.name || '-'}\nItems: ${tileItems.length}`;
    const body = tileItems
      .map((it, i) => {
        const calc = calculateTileItemTotals(it);
        const qtyPart = it.boxesOrQty > 0 ? ` • ${it.boxesOrQty} ${it.pricingUnit === 'sqft' ? 'box' : it.pricingUnit} • ₹${Math.round(calc.lineTotal).toLocaleString('en-IN')}` : '';
        return `${i + 1}. ${it.size} ${it.finish} (${it.areaOfApplication || '-'}) — ₹${it.offerPrice}/${it.pricingUnit === 'sqft' ? 'sq.ft' : it.pricingUnit}${qtyPart}`;
      })
      .join('\n');
    const footer = hasEnteredBoxes ? `\n\n*Total Payable:* ₹${Math.round(totals.finalNetPayable).toLocaleString('en-IN')}` : '\n\n_Selection rates only — final quantity pending site measurement._';
    navigator.clipboard?.writeText(`${header}\n\n${body}${footer}`).then(() => {
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
      onShowToast?.('Copied WhatsApp summary to clipboard!');
    });
  };

  const handleOpenPdfModal = () => {
    if (tileItems.length === 0) {
      onShowToast?.('Please add at least one item before exporting.');
      return;
    }
    setPdfOptions({
      showSerialNumberColumn: true,
      showImageColumn: true,
      showTileNameColumn: false,
      showBrandColumn: false,
      showFinishColumn: true,
      showSizeColumn: true,
      showAreaColumn: true,
      showMrpColumn: true,
      showOfferRateColumn: true,
      showQtyAndSqftColumns: hasEnteredBoxes,
      showTotalColumn: hasEnteredBoxes,
      selectedSizes: [],
      includeHeaderFooterLogos: true,
      includeGrandTotalRow: hasEnteredBoxes,
      showTopBanner: details.showTopBanner !== false,
      brandHeader: details.brandHeader || 'QUTONE | Luxuria SURAT'
    });
    setShowPdfModal(true);
  };

  const handleGeneratePdf = async () => {
    if (tileItems.length === 0) return;
    setIsExportingPdf(true);
    try {
      const updatedQuote: Quotation = {
        ...quote,
        tileDetails: {
          ...details,
          brandHeader: pdfOptions.brandHeader || details.brandHeader,
          showTopBanner: pdfOptions.showTopBanner
        }
      };
      await exportTilesQuotationToPdf(updatedQuote, showroom, pdfOptions);
      setShowPdfModal(false);
      onShowToast?.('Downloaded Tiles Selection Sheet PDF!');
    } catch (err: any) {
      onShowToast?.(`PDF export failed: ${err?.message || 'Error'}`);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleExportExcel = async () => {
    if (tileItems.length === 0) {
      onShowToast?.('Please add at least one item before exporting.');
      return;
    }
    setIsExportingExcel(true);
    try {
      const exportQuote: Quotation = {
        ...quote,
        tileDetails: {
          ...details,
          quoteMode: hasEnteredBoxes ? 'with_qty' : 'selection_only',
          hideDesignNameInExport: true,
          hideBrandInExport: true
        }
      };
      await exportTilesQuotationToExcel(exportQuote, showroom);
      onShowToast?.('Downloaded Tiles Selection Sheet Excel (.xlsx)!');
    } catch (err: any) {
      onShowToast?.(`Excel export failed: ${err?.message || 'Error'}`);
    } finally {
      setIsExportingExcel(false);
    }
  };

  const toggleSizeFilter = (sz: string) => {
    setPdfOptions(prev => {
      const cur = prev.selectedSizes || [];
      return {
        ...prev,
        selectedSizes: cur.includes(sz) ? cur.filter(x => x !== sz) : [...cur, sz]
      };
    });
  };

  const specs = details.technicalSpecs?.length
    ? details.technicalSpecs
    : showroom.tileTechnicalSpecs?.length
    ? showroom.tileTechnicalSpecs
    : DEFAULT_TILE_TECHNICAL_SPECS;

  const terms = details.termsAndConditions?.length
    ? details.termsAndConditions
    : showroom.tileTermsAndConditions?.length
    ? showroom.tileTermsAndConditions
    : DEFAULT_TILE_TERMS;

  return (
    <div className="space-y-4">
      {/* Top Action Bar — Matched to Bathware QuotationBuilder */}
      <div className="bg-white rounded-xl border border-[#E7E5E2] p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 bg-[#EBF1F7] text-[#1E3A5F] rounded-lg flex items-center justify-center shadow-xs shrink-0">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-bold text-sm tracking-wide text-[#1C1B1A]">
                #{quote.quoteNumber}
              </span>
              <span className="bg-[#FDF6E9] text-[#8C6225] border border-[#F2DCB3] font-mono font-bold text-[10px] px-2 py-0.5 rounded-md uppercase">
                Rev v{quote.version || 1}
              </span>
              <PipelineStatusSelector
                status={quote.pipelineStatus || 'Draft'}
                onChange={onUpdatePipelineStatus}
                size="sm"
              />
              <span className="bg-[#FAFAF9] text-[#6B6864] text-[10px] font-medium px-2 py-0.5 rounded-md border border-[#E7E5E2]">
                {tileItems.length} Item{tileItems.length === 1 ? '' : 's'}
              </span>
            </div>
            <p className="text-[11px] text-[#6B6864] mt-0.5">
              Tiles Selection Sheet • Live Calculation &amp; Auto-Save
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleSaveClick(false)}
            disabled={isSaving}
            className="bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-semibold px-3 py-1.5 rounded-lg text-xs flex items-center space-x-1.5 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? 'Saving...' : 'Save'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSaveClick(true)}
            disabled={isSaving}
            className="bg-[#FDF6E9]/40 hover:bg-[#FAFAF9] text-[#8C6225] border border-[#F2DCB3] font-semibold px-3 py-1.5 rounded-lg text-xs flex items-center space-x-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5 text-[#B8863B]" />
            <span>New Rev v{(quote.version || 1) + 1}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowFollowUpModal(true)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center space-x-1.5 shadow-xs transition-colors cursor-pointer ${
              followUpDueInfo.state === 'overdue' || followUpDueInfo.state === 'today'
                ? 'bg-[#FEF3C7] hover:bg-[#FDE68A] text-[#92400E] border-[#FCD34D]'
                : 'bg-white hover:bg-[#FAFAF9] text-[#1C1B1A] border-[#E7E5E2]'
            }`}
          >
            {followUpDueInfo.state === 'overdue' || followUpDueInfo.state === 'today' ? (
              <BellRing className="w-3.5 h-3.5 text-[#B45309]" />
            ) : (
              <MessageSquarePlus className="w-3.5 h-3.5 text-[#1E3A5F]" />
            )}
            <span>Follow-Up</span>
            {(quote.followUps?.length || 0) > 0 && (
              <span className="bg-[#EBF1F7] text-[#1E3A5F] text-[10px] font-mono font-bold px-1.5 rounded-full">
                {quote.followUps!.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowVersionHistoryModal(true)}
            className="bg-white hover:bg-[#FAFAF9] text-[#1C1B1A] border border-[#E7E5E2] font-semibold px-3 py-1.5 rounded-lg text-xs flex items-center space-x-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <History className="w-3.5 h-3.5 text-[#1E3A5F]" />
            <span>History</span>
            {(quote.versionHistory?.length || 0) > 0 && (
              <span className="bg-[#EBF1F7] text-[#1E3A5F] text-[10px] font-mono font-bold px-1.5 rounded-full">
                {(quote.versionHistory?.length || 0) + 1}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={isExportingExcel || tileItems.length === 0}
            className="bg-[#EAF3ED]/30 hover:bg-[#FAFAF9] disabled:opacity-50 text-[#2E5E42] border border-[#CBE2D4] font-semibold px-3 py-1.5 rounded-lg text-xs flex items-center space-x-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#3F7D58]" />
            <span>{isExportingExcel ? 'Exporting...' : 'Excel'}</span>
          </button>

          <button
            type="button"
            onClick={handleOpenPdfModal}
            disabled={isExportingPdf || tileItems.length === 0}
            className="bg-white hover:bg-[#FAFAF9] disabled:opacity-40 text-[#1C1B1A] border border-[#E7E5E2] font-semibold px-3 py-1.5 rounded-lg text-xs flex items-center space-x-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#1E3A5F]" />
            <span>Export PDF</span>
          </button>

          <button
            type="button"
            onClick={handleCopySummary}
            className="bg-white hover:bg-[#FAFAF9] text-[#6B6864] hover:text-[#1C1B1A] border border-[#E7E5E2] font-medium px-2.5 py-1.5 rounded-lg text-xs flex items-center space-x-1 transition-colors cursor-pointer shadow-xs"
          >
            {copySuccess ? <Check className="w-3.5 h-3.5 text-[#3F7D58]" /> : <Share2 className="w-3.5 h-3.5" />}
            <span>{copySuccess ? 'Copied' : 'Share'}</span>
          </button>
        </div>
      </div>

      {/* Customer Metadata — 4 Essential Fields (Matches Bathware) + More Details toggle */}
      <div className="bg-white rounded-xl border border-[#E7E5E2] p-4 shadow-2xs space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#6B6864] mb-1">Customer Name</label>
            <input
              value={quote.customer.name}
              onChange={e => onChange({ ...quote, customer: { ...quote.customer, name: e.target.value } })}
              placeholder="e.g. Mr. Ajay Bhai"
              className="w-full border border-[#E7E5E2] bg-[#FAFAF9] rounded-lg px-2.5 py-1.5 font-semibold focus:outline-none focus:border-[#1E3A5F]"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#6B6864] mb-1">Phone / Mobile</label>
            <input
              value={quote.customer.phone}
              onChange={e => onChange({ ...quote, customer: { ...quote.customer, phone: e.target.value } })}
              placeholder="e.g. 98250 12345"
              className="w-full border border-[#E7E5E2] bg-[#FAFAF9] rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#1E3A5F]"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#6B6864] mb-1">Site Address / Location</label>
            <input
              value={quote.customer.projectAddress || ''}
              onChange={e => onChange({ ...quote, customer: { ...quote.customer, projectAddress: e.target.value } })}
              placeholder="e.g. VIP Road, Surat"
              className="w-full border border-[#E7E5E2] bg-[#FAFAF9] rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#1E3A5F]"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#6B6864] mb-1">Architect / Designer</label>
            <input
              value={quote.customer.architectName || ''}
              onChange={e => onChange({ ...quote, customer: { ...quote.customer, architectName: e.target.value } })}
              placeholder="e.g. Studio Design Craft"
              className="w-full border border-[#E7E5E2] bg-[#FAFAF9] rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#1E3A5F]"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            onClick={() => setShowMoreDetails(v => !v)}
            className="text-[11px] font-semibold text-[#1E3A5F] hover:underline flex items-center gap-1 cursor-pointer"
          >
            {showMoreDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>{showMoreDetails ? 'Hide extra details' : 'More details (Email, Reference, Executive)'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowTermsEditor(v => !v)}
            className="text-[11px] font-medium text-[#6B6864] hover:text-[#1E3A5F] flex items-center gap-1 cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>{showTermsEditor ? 'Hide Specs & Terms' : 'Specs & Terms'}</span>
          </button>
        </div>

        {showMoreDetails && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs pt-2 border-t border-[#F5F4F0]">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#6B6864] mb-1">Email Id</label>
              <input
                value={quote.customer.email || ''}
                onChange={e => onChange({ ...quote, customer: { ...quote.customer, email: e.target.value } })}
                placeholder="client@email.com"
                className="w-full border border-[#E7E5E2] bg-[#FAFAF9] rounded-lg px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#6B6864] mb-1">Reference</label>
              <input
                value={details.reference || ''}
                onChange={e => updateDetails({ reference: e.target.value })}
                placeholder="Walk-in / Architect"
                className="w-full border border-[#E7E5E2] bg-[#FAFAF9] rounded-lg px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#6B6864] mb-1">Architect Contact</label>
              <input
                value={details.architectPhone || ''}
                onChange={e => updateDetails({ architectPhone: e.target.value })}
                placeholder="Architect phone"
                className="w-full border border-[#E7E5E2] bg-[#FAFAF9] rounded-lg px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#6B6864] mb-1">Sales Executive</label>
              <input
                value={quote.salesExecutive}
                onChange={e => onChange({ ...quote, salesExecutive: e.target.value })}
                placeholder="Executive name"
                className="w-full border border-[#E7E5E2] bg-[#FAFAF9] rounded-lg px-2.5 py-1.5 font-semibold"
              />
            </div>
          </div>
        )}

        {showTermsEditor && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[#E7E5E2] text-xs">
            <div>
              <label className="block font-bold text-[#1C1B1A] mb-1">Technical Specification (1 per line)</label>
              <textarea
                rows={3}
                value={specs.join('\n')}
                onChange={e => updateDetails({ technicalSpecs: e.target.value.split('\n').filter(Boolean) })}
                className="w-full border border-[#E7E5E2] rounded-lg p-2 text-[11px]"
              />
            </div>
            <div>
              <label className="block font-bold text-[#1C1B1A] mb-1">Terms &amp; Conditions (1 per line)</label>
              <textarea
                rows={4}
                value={terms.join('\n')}
                onChange={e => updateDetails({ termsAndConditions: e.target.value.split('\n').filter(Boolean) })}
                className="w-full border border-[#E7E5E2] rounded-lg p-2 text-[11px]"
              />
            </div>
          </div>
        )}
      </div>

      {/* Main Tiles Card (Toolbar + Inline Quick Search + Slim 9-Column Table) */}
      <div className="bg-white rounded-xl border border-[#E7E5E2] shadow-2xs overflow-visible">
        {/* Toolbar matching Bathware BathroomSectionCard */}
        <div className="p-3 border-b border-[#E7E5E2] flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCatalogModal(true)}
              className="flex items-center gap-1.5 bg-[#1E3A5F] hover:bg-[#162D4A] text-white text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer shadow-2xs"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Browse Tiles Catalog</span>
            </button>

            <div className="relative" ref={addMenuRef}>
              <button
                type="button"
                onClick={() => setShowAddMenu(v => !v)}
                className="flex items-center gap-1.5 bg-white hover:bg-[#FAFAF9] text-[#1C1B1A] border border-[#E7E5E2] text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#1E3A5F]" />
                <span>Add Item</span>
                <ChevronDown className="w-3 h-3 text-[#6B6864]" />
              </button>
              {showAddMenu && (
                <div className="absolute left-0 mt-1.5 w-60 bg-white border border-[#E7E5E2] rounded-xl shadow-lg py-1 z-30">
                  {ADD_ITEM_PRESETS.map(p => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => addPresetRow(p)}
                      className="w-full text-left px-3 py-1.5 text-xs hover:bg-[#F5F4F0] text-[#1C1B1A] flex items-center justify-between cursor-pointer"
                    >
                      <span className="font-medium">{p.label}</span>
                      <span className="text-[10px] text-[#6B6864] uppercase">{p.brand}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-1 min-w-[220px] max-w-md items-center gap-3 justify-end">
            <div className="relative flex-1" ref={quickSearchRef}>
              <Search className="w-3.5 h-3.5 text-[#6B6864] absolute left-2.5 top-2" />
              <input
                value={quickQuery}
                onFocus={() => setIsQuickOpen(true)}
                onChange={e => {
                  setQuickQuery(e.target.value);
                  setIsQuickOpen(true);
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter' && quickMatches.length > 0) {
                    e.preventDefault();
                    handleAddCatalogProduct(quickMatches[0]);
                    setQuickQuery('');
                    setIsQuickOpen(false);
                  }
                }}
                placeholder="Quick search & add tile (e.g. Patagonia, 600*1200)..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg focus:outline-none focus:border-[#1E3A5F]"
              />
              {isQuickOpen && quickQuery.trim() && (
                <div className="absolute right-0 mt-1 w-full min-w-[300px] bg-white border border-[#E7E5E2] rounded-xl shadow-xl z-40 max-h-72 overflow-y-auto">
                  {quickMatches.length === 0 ? (
                    <div className="p-3 text-xs text-[#6B6864]">No matching tiles found.</div>
                  ) : (
                    quickMatches.map(tile => (
                      <button
                        key={tile.skuCode}
                        type="button"
                        onClick={() => {
                          handleAddCatalogProduct(tile);
                          setQuickQuery('');
                          setIsQuickOpen(false);
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-[#EBF1F7]/60 border-b border-[#F5F4F0] last:border-b-0 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#1C1B1A] truncate">{tile.designName}</p>
                          <p className="text-[10px] text-[#6B6864] font-mono truncate">
                            {tile.brand} • {tile.finish} • {tile.size} •{' '}
                            {tile.pricingUnit === 'sqft' ? `${tile.sqftPerBox} sf/bx` : `Per ${tile.pricingUnit}`}
                          </p>
                        </div>
                        <span className="text-[11px] font-mono font-bold text-[#1E3A5F] shrink-0">
                          ₹{tile.msp}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <div className="text-xs font-bold text-[#1C1B1A] whitespace-nowrap flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  const name = kitchenSections.length === 0 ? 'Kitchen / Carysil' : `Kitchen ${kitchenSections.length + 1}`;
                  setEmptyKitchenSections(prev => (prev.includes(name) ? prev : [...prev, name]));
                }}
                className="px-2.5 py-1 rounded-lg bg-[#FDF6E9] hover:bg-[#FAECD2] text-[#8C6225] border border-[#F2DCB3] text-[11px] font-semibold cursor-pointer"
                title="Add a separate Kitchen / Carysil section (no Sq.Ft, includes Disc %)"
              >
                + Kitchen / Carysil Section
              </button>
              <span>
                Total:{' '}
                <span className="font-mono text-[#1E3A5F]">
                  ₹{Math.round(totals.finalNetPayable).toLocaleString('en-IN')}
                </span>
              </span>
            </div>
          </div>
        </div>

        {/* Tiles & Surfaces Table (Separate MRP and Offer columns) */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#FAFAF9] border-b border-[#E7E5E2] text-[#6B6864] text-[10px] font-bold uppercase tracking-wider">
                <th className="py-2.5 px-2 text-center w-8">#</th>
                <th className="py-2.5 px-2 text-center w-20">Photo</th>
                <th className="py-2.5 px-2 text-left min-w-[160px]">Tile Name / Design</th>
                <th className="py-2.5 px-2 text-left w-36">Finish &amp; Size</th>
                <th className="py-2.5 px-2 text-left w-32">Area</th>
                <th className="py-2.5 px-2 text-right w-20">MRP (₹)</th>
                <th className="py-2.5 px-2 text-right w-22">Offer (₹)</th>
                <th className="py-2.5 px-2 text-right w-22">Boxes / Qty</th>
                <th className="py-2.5 px-2 text-right w-22">Total Sq.Ft</th>
                <th className="py-2.5 px-2 text-right w-24">Total (₹)</th>
                <th className="py-2.5 px-2 text-center w-20">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EFEA]">
              {tilesSectionItems.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center text-[#6B6864] text-xs">
                    Use <strong>Browse Tiles Catalog</strong>, <strong>Quick search</strong>, or <strong>+ Add Item</strong> to add tiles here.
                  </td>
                </tr>
              ) : (
                tilesSectionItems.map((item, idx) => {
                  const calc = calculateTileItemTotals(item);
                  const discPct = item.mrp > 0 ? Math.round(((item.mrp - item.offerPrice) / item.mrp) * 100) : 0;
                  const showCalc = calcOpenRowId === item.id;
                  return (
                    <tr key={item.id} className="hover:bg-[#FAFAF9] align-top">
                      <td className="py-2.5 px-2 text-center font-mono text-[#6B6864]">{idx + 1}</td>

                      {/* Compact Photo Cell */}
                      <td
                        className="py-2 px-2"
                        tabIndex={0}
                        onPaste={e => handlePasteRowImage(e, item.id)}
                        title="Click and press Ctrl+V to paste a tile screenshot, or click to upload"
                      >
                        <div className="w-16 mx-auto flex flex-col items-center gap-0.5">
                          <label className="w-16 h-12 rounded-lg border border-[#E7E5E2] bg-[#FAFAF9] flex items-center justify-center overflow-hidden cursor-pointer hover:border-[#1E3A5F]">
                            {item.imageUrl ? (
                              <img src={item.imageUrl} alt="Tile" className="w-full h-full object-contain" />
                            ) : (
                              <Upload className="w-3.5 h-3.5 text-[#94A3B8]" />
                            )}
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={async ev => {
                                const f = ev.target.files?.[0];
                                if (f) await saveRowImage(f, item.id, 'Tile photo');
                              }}
                            />
                          </label>
                          {item.imageUrl && (
                            <button
                              type="button"
                              onClick={() => updateRow(item.id, { imageUrl: undefined })}
                              className="text-[9px] text-[#6B6864] hover:text-red-600 cursor-pointer"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </td>

                      {/* Tile Name + Brand */}
                      <td className="py-2 px-2 space-y-1">
                        <input
                          value={item.designName || ''}
                          onChange={e => updateRow(item.id, { designName: e.target.value })}
                          className="w-full border border-[#E7E5E2] bg-white text-[#1C1B1A] rounded px-2 py-1 text-[11px] font-bold focus:outline-none focus:border-[#1E3A5F]"
                          placeholder="Tile / Design Name"
                        />
                        <div className="flex items-center gap-1">
                          <input
                            list="tile-row-brands"
                            value={item.brand || ''}
                            onChange={e => updateRow(item.id, { brand: e.target.value.toUpperCase() })}
                            className="w-24 border border-transparent hover:border-[#E7E5E2] bg-transparent rounded px-1 py-0.5 text-[10px] text-[#6B6864] uppercase"
                            placeholder="Brand"
                          />
                          {item.skuCode && (
                            <span className="text-[9px] font-mono text-[#94A3B8] truncate max-w-[110px]" title={item.skuCode}>
                              {item.skuCode}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Finish & Size stacked cleanly */}
                      <td className="py-2 px-2 space-y-1">
                        <div className="flex gap-1">
                          <input
                            list="tile-row-finishes"
                            value={item.finish}
                            onChange={e => updateRow(item.id, { finish: e.target.value.toUpperCase() })}
                            className="w-1/2 border border-[#E7E5E2] rounded px-1.5 py-1 text-[10.5px] font-semibold uppercase"
                            placeholder="Finish"
                          />
                          <input
                            list="tile-row-sizes"
                            value={item.size}
                            onChange={e => {
                              const val = e.target.value;
                              const inferred = inferSqftPerBoxFromSize(val);
                              updateRow(item.id, {
                                size: val,
                                ...(item.pricingUnit === 'sqft' && inferred > 0 ? { sqftPerBox: inferred } : {})
                              });
                            }}
                            className="w-1/2 border border-[#E7E5E2] rounded px-1.5 py-1 text-[10.5px] font-mono font-semibold"
                            placeholder="Size"
                          />
                        </div>
                        <div className="flex items-center gap-1 text-[10px]">
                          <select
                            value={item.pricingUnit}
                            onChange={e => {
                              const unit = e.target.value as TilePricingUnit;
                              updateRow(item.id, {
                                pricingUnit: unit,
                                sqftPerBox: unit === 'sqft' ? (item.sqftPerBox || inferSqftPerBoxFromSize(item.size) || 31) : 0
                              });
                            }}
                            className="border border-[#E7E5E2] bg-[#FAFAF9] rounded px-1 py-0.5 text-[10px] font-medium text-[#6B6864]"
                          >
                            <option value="sqft">Sq.Ft</option>
                            <option value="piece">Piece</option>
                            <option value="bag">Bag</option>
                          </select>
                          {item.pricingUnit === 'sqft' ? (
                            <>
                              <input
                                type="number"
                                step="0.01"
                                value={item.sqftPerBox}
                                onChange={e => updateRow(item.id, { sqftPerBox: parseFloat(e.target.value) || 0 })}
                                className="w-12 border border-[#E7E5E2] rounded px-1 py-0.5 text-right font-mono"
                                title="Sq.Ft per box"
                              />
                              <span className="text-[#6B6864]">sf/bx</span>
                            </>
                          ) : (
                            item.pricingUnit === 'piece' && (
                              <input
                                value={item.customSqftLabel ?? item.size.toLowerCase()}
                                onChange={e => updateRow(item.id, { customSqftLabel: e.target.value })}
                                className="flex-1 border border-[#E7E5E2] rounded px-1 py-0.5 text-[10px]"
                                placeholder="Dim."
                              />
                            )
                          )}
                        </div>
                      </td>

                      {/* Area of Application */}
                      <td className="py-2 px-2">
                        <input
                          list="tile-row-areas"
                          value={item.areaOfApplication}
                          onChange={e => updateRow(item.id, { areaOfApplication: e.target.value.toUpperCase() })}
                          className="w-full border border-[#E7E5E2] rounded px-2 py-1 text-[10.5px] font-semibold uppercase"
                          placeholder="e.g. HALL FLOORING"
                        />
                      </td>

                      {/* MRP (₹) */}
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          step="0.01"
                          value={item.mrp || ''}
                          onChange={e => updateRow(item.id, { mrp: parseFloat(e.target.value) || 0 })}
                          className="w-full border border-[#E7E5E2] bg-white rounded px-1.5 py-1 text-right font-mono text-[11px] text-[#6B6864]"
                          placeholder="MRP"
                          title="MRP / MSP"
                        />
                      </td>

                      {/* Offer (₹) */}
                      <td className="py-2 px-2 space-y-0.5">
                        <input
                          type="number"
                          step="0.01"
                          value={item.offerPrice || ''}
                          onChange={e => updateRow(item.id, { offerPrice: parseFloat(e.target.value) || 0 })}
                          className="w-full border border-[#CBD5E1] bg-[#EBF1F7]/40 rounded px-1.5 py-1 text-right font-mono font-bold text-[#1E3A5F] text-[11px]"
                          placeholder="Offer"
                          title="Offer Rate per Sq.Ft"
                        />
                        {discPct > 0 && (
                          <span className="block text-right text-[9.5px] font-semibold text-[#2E5E42]">
                            {discPct}% off
                          </span>
                        )}
                      </td>

                      {/* Boxes / Qty */}
                      <td className="py-2 px-2 space-y-1">
                        <input
                          type="number"
                          step="0.01"
                          value={item.boxesOrQty > 0 ? Number(item.boxesOrQty.toFixed(2)) : ''}
                          placeholder="Qty"
                          onChange={e => updateRow(item.id, { boxesOrQty: parseFloat(e.target.value) || 0 })}
                          className="w-full border border-[#E7E5E2] rounded px-1.5 py-1 text-right font-mono font-bold text-[11px]"
                        />
                        {item.pricingUnit === 'sqft' && (
                          <div className="text-right">
                            <button
                              type="button"
                              onClick={() => setCalcOpenRowId(showCalc ? null : item.id)}
                              className="text-[9.5px] text-[#1E3A5F] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                            >
                              <Calculator className="w-2.5 h-2.5" />
                              <span>Area→Box</span>
                            </button>
                            {showCalc && (
                              <div className="mt-1 p-1.5 bg-[#EBF1F7] border border-[#CBD5E1] rounded text-[10px] space-y-1">
                                <input
                                  type="number"
                                  placeholder="Need SqFt"
                                  value={item.requiredAreaSqft || ''}
                                  onChange={e => {
                                    const need = parseFloat(e.target.value) || 0;
                                    const wast = item.wastagePercent || 0;
                                    const boxes =
                                      item.sqftPerBox > 0
                                        ? Math.ceil((need * (1 + wast / 100)) / item.sqftPerBox)
                                        : item.boxesOrQty;
                                    updateRow(item.id, { requiredAreaSqft: need, boxesOrQty: boxes });
                                  }}
                                  className="w-full border border-[#CBD5E1] bg-white rounded px-1 py-0.5 text-right"
                                />
                                <select
                                  value={item.wastagePercent || 0}
                                  onChange={e => {
                                    const wast = parseFloat(e.target.value) || 0;
                                    const need = item.requiredAreaSqft || 0;
                                    const boxes =
                                      need > 0 && item.sqftPerBox > 0
                                        ? Math.ceil((need * (1 + wast / 100)) / item.sqftPerBox)
                                        : item.boxesOrQty;
                                    updateRow(item.id, { wastagePercent: wast, boxesOrQty: boxes });
                                  }}
                                  className="w-full border border-[#CBD5E1] bg-white rounded px-1 py-0.5"
                                >
                                  <option value={0}>0% Wastage</option>
                                  <option value={5}>+5% Wastage</option>
                                  <option value={10}>+10% Wastage</option>
                                </select>
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Editable Total Sq.Ft (Linked to Boxes / Qty) */}
                      <td className="py-2 px-2 space-y-1">
                        {item.pricingUnit === 'sqft' ? (
                          <>
                            <input
                              type="number"
                              step="0.01"
                              placeholder="Sq.Ft"
                              value={
                                editingSqft?.id === item.id
                                  ? editingSqft.value
                                  : item.boxesOrQty > 0
                                  ? calc.totalSqftDisplay
                                  : ''
                              }
                              onFocus={() =>
                                setEditingSqft({
                                  id: item.id,
                                  value: item.boxesOrQty > 0 ? calc.totalSqftDisplay : ''
                                })
                              }
                              onChange={e => {
                                const raw = e.target.value;
                                setEditingSqft({ id: item.id, value: raw });
                                const sqftVal = parseFloat(raw) || 0;
                                const nextBoxes =
                                  item.sqftPerBox > 0
                                    ? Number((sqftVal / item.sqftPerBox).toFixed(4))
                                    : sqftVal;
                                updateRow(item.id, { boxesOrQty: Math.max(0, nextBoxes) });
                              }}
                              onBlur={() => setEditingSqft(null)}
                              className="w-full border border-[#CBD5E1] bg-white rounded px-1.5 py-1 text-right font-mono font-semibold text-[#1E3A5F] text-[11px] focus:outline-none focus:border-[#1E3A5F]"
                              title="Edit Total Sq.Ft directly — Boxes / Qty updates automatically"
                            />
                            <span className="block text-right text-[9.5px] font-mono text-[#6B6864]">
                              {item.boxesOrQty > 0 ? 'editable' : 'rate only'}
                            </span>
                          </>
                        ) : item.pricingUnit === 'piece' ? (
                          <input
                            value={item.customSqftLabel ?? item.size.toLowerCase()}
                            onChange={e => updateRow(item.id, { customSqftLabel: e.target.value })}
                            className="w-full border border-[#E7E5E2] rounded px-1.5 py-1 text-right text-[10.5px]"
                            placeholder="Dimension"
                          />
                        ) : (
                          <span className="block text-center text-[#94A3B8] pt-1.5">—</span>
                        )}
                      </td>

                      {/* Total */}
                      <td className="py-2.5 px-2 text-right font-mono font-bold text-[#1C1B1A] text-[11px]">
                        {item.boxesOrQty > 0
                          ? `₹${calc.lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
                          : <span className="text-[#94A3B8] font-normal">—</span>}
                      </td>

                      {/* Actions */}
                      <td className="py-2 px-2">
                        <div className="flex items-center justify-center gap-0.5">
                          <button type="button" onClick={() => moveRowById(item.id, -1)} disabled={idx === 0} className="p-1 text-[#6B6864] hover:text-[#1C1B1A] disabled:opacity-25 cursor-pointer" title="Move Up">
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => moveRowById(item.id, 1)} disabled={idx === tilesSectionItems.length - 1} className="p-1 text-[#6B6864] hover:text-[#1C1B1A] disabled:opacity-25 cursor-pointer" title="Move Down">
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => handleSaveRowToCatalog(item)} className="p-1 text-[#1E3A5F] hover:bg-[#EBF1F7] rounded cursor-pointer" title="Save to Tiles Catalog">
                            <BookmarkPlus className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => removeRow(item.id)} className="p-1 text-[#6B6864] hover:text-red-600 hover:bg-red-50 rounded cursor-pointer" title="Remove">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Dedicated Kitchen / Carysil Sections (No Sq.Ft, With Disc % Column) */}
        {kitchenSections.map(sec => {
          const secTotal = sec.items.reduce((sum, it) => sum + calculateTileItemTotals(it).lineTotal, 0);
          return (
            <div key={sec.name} className="border-t-2 border-[#1E3A5F]/20 bg-white">
              <div className="bg-[#FDF6E9]/70 border-b border-[#F2DCB3] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#1E3A5F] text-white text-[10px] font-bold uppercase tracking-wider">
                    Kitchen / Appliances
                  </span>
                  <input
                    value={sec.name}
                    onChange={e => renameKitchenSection(sec.name, e.target.value)}
                    className="font-serif font-bold text-sm text-[#1C1B1A] bg-transparent border-b border-transparent hover:border-[#CBD5E1] focus:border-[#1E3A5F] focus:outline-none px-1"
                    title="Rename section (e.g. Kitchen, Utility)"
                  />
                  <span className="text-[11px] font-mono text-[#6B6864]">
                    ({sec.items.length} item{sec.items.length === 1 ? '' : 's'})
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      addPresetRow({
                        finish: 'STANDARD',
                        size: 'UNIT',
                        sqftPerBox: 0,
                        pricingUnit: 'piece',
                        area: 'KITCHEN',
                        brand: 'CARYSIL',
                        sectionName: sec.name
                      })
                    }
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#EBF1F7] text-[#1E3A5F] border border-[#E7E5E2] text-[11px] font-semibold cursor-pointer"
                  >
                    + Add Carysil Item
                  </button>
                  <span className="text-xs font-bold font-mono text-[#1E3A5F]">
                    Subtotal: ₹{Math.round(secTotal).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#FAFAF9] border-b border-[#E7E5E2] text-[#6B6864] text-[10px] font-bold uppercase tracking-wider">
                      <th className="py-2 px-2 text-center w-8">#</th>
                      <th className="py-2 px-2 text-center w-20">Photo</th>
                      <th className="py-2 px-2 text-left min-w-[180px]">Product / Model &amp; SKU</th>
                      <th className="py-2 px-2 text-left w-40">Category &amp; Finish</th>
                      <th className="py-2 px-2 text-right w-24">MRP (₹)</th>
                      <th className="py-2 px-2 text-right w-20">Disc %</th>
                      <th className="py-2 px-2 text-right w-24">Offer Rate (₹)</th>
                      <th className="py-2 px-2 text-right w-20">Qty (Pc)</th>
                      <th className="py-2 px-2 text-right w-24">Total (₹)</th>
                      <th className="py-2 px-2 text-center w-20">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0EFEA]">
                    {sec.items.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="py-6 text-center text-xs text-[#6B6864]">
                          Search Carysil in Quick Search or Browse Catalog above — items will appear here automatically.
                        </td>
                      </tr>
                    ) : (
                      sec.items.map((item, kIdx) => {
                        const calc = calculateTileItemTotals(item);
                        const computedDisc =
                          item.discountPercent !== undefined
                            ? item.discountPercent
                            : item.mrp > 0
                            ? Number((((item.mrp - item.offerPrice) / item.mrp) * 100).toFixed(2))
                            : 0;
                        return (
                          <tr key={item.id} className="hover:bg-[#FAFAF9] align-top">
                            <td className="py-2.5 px-2 text-center font-mono text-[#6B6864]">{kIdx + 1}</td>

                            <td
                              className="py-2 px-2"
                              tabIndex={0}
                              onPaste={e => handlePasteRowImage(e, item.id)}
                              title="Click and press Ctrl+V to paste image, or click to upload"
                            >
                              <div className="w-16 mx-auto flex flex-col items-center gap-0.5">
                                <label className="w-16 h-12 rounded-lg border border-[#E7E5E2] bg-[#FAFAF9] flex items-center justify-center overflow-hidden cursor-pointer hover:border-[#1E3A5F]">
                                  {item.imageUrl ? (
                                    <img src={item.imageUrl} alt={item.designName} className="w-full h-full object-contain" />
                                  ) : (
                                    <Upload className="w-3.5 h-3.5 text-[#94A3B8]" />
                                  )}
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={async ev => {
                                      const f = ev.target.files?.[0];
                                      if (f) await saveRowImage(f, item.id, 'Product photo');
                                    }}
                                  />
                                </label>
                                {item.imageUrl && (
                                  <button
                                    type="button"
                                    onClick={() => updateRow(item.id, { imageUrl: undefined })}
                                    className="text-[9px] text-[#6B6864] hover:text-red-600 cursor-pointer"
                                  >
                                    Remove
                                  </button>
                                )}
                              </div>
                            </td>

                            <td className="py-2 px-2 space-y-1">
                              <input
                                value={item.designName || ''}
                                onChange={e => updateRow(item.id, { designName: e.target.value })}
                                className="w-full border border-[#E7E5E2] bg-white text-[#1C1B1A] rounded px-2 py-1 text-[11px] font-bold focus:outline-none focus:border-[#1E3A5F]"
                                placeholder="Product / Model Name"
                              />
                              <div className="flex items-center gap-1.5">
                                <input
                                  list="tile-row-brands"
                                  value={item.brand || ''}
                                  onChange={e => updateRow(item.id, { brand: e.target.value.toUpperCase() })}
                                  className="w-24 border border-transparent hover:border-[#E7E5E2] bg-transparent rounded px-1 py-0.5 text-[10px] text-[#6B6864] uppercase font-semibold"
                                  placeholder="Brand"
                                />
                                {item.skuCode && (
                                  <span className="text-[9px] font-mono text-[#94A3B8] truncate max-w-[120px]" title={item.skuCode}>
                                    {item.skuCode}
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="py-2 px-2 space-y-1">
                              <input
                                value={item.size}
                                onChange={e => updateRow(item.id, { size: e.target.value })}
                                className="w-full border border-[#E7E5E2] rounded px-2 py-1 text-[10.5px] font-semibold"
                                placeholder="Category / Dimension"
                              />
                              <input
                                value={item.finish}
                                onChange={e => updateRow(item.id, { finish: e.target.value.toUpperCase() })}
                                className="w-full border border-[#E7E5E2] bg-[#FAFAF9] rounded px-2 py-0.5 text-[10px] uppercase text-[#6B6864]"
                                placeholder="Finish"
                              />
                            </td>

                            {/* MRP */}
                            <td className="py-2 px-2">
                              <input
                                type="number"
                                step="1"
                                value={item.mrp || ''}
                                onChange={e => {
                                  const nextMrp = parseFloat(e.target.value) || 0;
                                  const nextOffer =
                                    computedDisc > 0
                                      ? Math.round(nextMrp * (1 - computedDisc / 100))
                                      : nextMrp;
                                  updateRow(item.id, { mrp: nextMrp, offerPrice: nextOffer });
                                }}
                                className="w-full border border-[#E7E5E2] bg-white rounded px-1.5 py-1 text-right font-mono text-[11px] text-[#6B6864]"
                                placeholder="MRP"
                              />
                            </td>

                            {/* Disc % */}
                            <td className="py-2 px-2">
                              <div className="relative">
                                <input
                                  type="number"
                                  step="0.5"
                                  min="0"
                                  max="99"
                                  value={computedDisc || ''}
                                  onChange={e => {
                                    const d = Math.max(0, Math.min(99, parseFloat(e.target.value) || 0));
                                    const nextOffer = item.mrp > 0 ? Math.round(item.mrp * (1 - d / 100)) : item.offerPrice;
                                    updateRow(item.id, { discountPercent: d, offerPrice: nextOffer });
                                  }}
                                  className="w-full border border-[#CBD5E1] bg-white rounded px-1.5 py-1 text-right font-mono text-[11px] font-semibold text-[#2E5E42]"
                                  placeholder="0%"
                                />
                              </div>
                            </td>

                            {/* Offer Rate */}
                            <td className="py-2 px-2">
                              <input
                                type="number"
                                step="1"
                                value={item.offerPrice || ''}
                                onChange={e => {
                                  const nextOffer = parseFloat(e.target.value) || 0;
                                  const nextDisc =
                                    item.mrp > 0
                                      ? Number((((item.mrp - nextOffer) / item.mrp) * 100).toFixed(2))
                                      : 0;
                                  updateRow(item.id, { offerPrice: nextOffer, discountPercent: Math.max(0, nextDisc) });
                                }}
                                className="w-full border border-[#CBD5E1] bg-[#EBF1F7]/40 rounded px-1.5 py-1 text-right font-mono font-bold text-[#1E3A5F] text-[11px]"
                                placeholder="Offer"
                              />
                            </td>

                            {/* Qty (Pc) */}
                            <td className="py-2 px-2">
                              <input
                                type="number"
                                step="1"
                                min="0"
                                value={item.boxesOrQty || ''}
                                onChange={e => updateRow(item.id, { boxesOrQty: parseFloat(e.target.value) || 0 })}
                                className="w-full border border-[#E7E5E2] bg-white rounded px-1.5 py-1 text-right font-mono font-bold text-[11px]"
                                placeholder="Qty"
                              />
                            </td>

                            {/* Line Total */}
                            <td className="py-2.5 px-2 text-right font-mono font-bold text-[#1C1B1A] text-[11px]">
                              {item.boxesOrQty > 0
                                ? `₹${calc.lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
                                : <span className="text-[#94A3B8] font-normal">—</span>}
                            </td>

                            {/* Actions */}
                            <td className="py-2 px-2">
                              <div className="flex items-center justify-center gap-0.5">
                                <button type="button" onClick={() => moveRowById(item.id, -1)} disabled={kIdx === 0} className="p-1 text-[#6B6864] hover:text-[#1C1B1A] disabled:opacity-25 cursor-pointer" title="Move Up">
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button type="button" onClick={() => moveRowById(item.id, 1)} disabled={kIdx === sec.items.length - 1} className="p-1 text-[#6B6864] hover:text-[#1C1B1A] disabled:opacity-25 cursor-pointer" title="Move Down">
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button type="button" onClick={() => removeRow(item.id)} className="p-1 text-[#6B6864] hover:text-red-600 hover:bg-red-50 rounded cursor-pointer" title="Remove">
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}

        <datalist id="tile-row-finishes">
          {TILE_FINISH_OPTIONS.map(f => <option key={f} value={f} />)}
        </datalist>
        <datalist id="tile-row-brands">
          {DEFAULT_TILE_BRANDS.map(b => <option key={b} value={b} />)}
        </datalist>
        <datalist id="tile-row-sizes">
          {TILE_SIZE_PRESETS.map(p => <option key={p.size} value={p.size} />)}
        </datalist>
        <datalist id="tile-row-areas">
          {TILE_AREA_SUGGESTIONS.map(a => <option key={a} value={a} />)}
        </datalist>

        {/* Bottom Extra Charges & Total Payable */}
        <div className="bg-[#FAFAF9] border-t border-[#E7E5E2] p-4 rounded-b-xl grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#1C1B1A]">Additional Charges</span>
              <button
                type="button"
                onClick={() =>
                  updateDetails({
                    extraCharges: [
                      ...(details.extraCharges || []),
                      { id: `chg_${Date.now()}`, label: 'UNLOADING / EXTRA', amount: 0 }
                    ]
                  })
                }
                className="text-[11px] font-semibold text-[#1E3A5F] hover:underline flex items-center gap-0.5 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Add Charge
              </button>
            </div>
            {(details.extraCharges || []).map((charge, idx) => (
              <div key={charge.id} className="flex items-center gap-2 text-xs">
                <input
                  value={charge.label}
                  onChange={e => {
                    const next = [...(details.extraCharges || [])];
                    next[idx] = { ...charge, label: e.target.value.toUpperCase() };
                    updateDetails({ extraCharges: next });
                  }}
                  className="flex-1 border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-1.5 font-medium"
                  placeholder="FREIGHT WITH UNLOADING"
                />
                <input
                  type="number"
                  value={charge.amount || ''}
                  onChange={e => {
                    const next = [...(details.extraCharges || [])];
                    next[idx] = { ...charge, amount: parseFloat(e.target.value) || 0 };
                    updateDetails({ extraCharges: next });
                  }}
                  className="w-28 border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-1.5 text-right font-mono font-bold"
                  placeholder="0"
                />
                <button
                  type="button"
                  onClick={() =>
                    updateDetails({
                      extraCharges: (details.extraCharges || []).filter(c => c.id !== charge.id)
                    })
                  }
                  className="p-1.5 text-[#6B6864] hover:text-red-600 rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="bg-white rounded-xl border border-[#E7E5E2] p-3.5 space-y-1.5 text-xs">
            <div className="flex justify-between text-[#6B6864]">
              <span>Items Subtotal:</span>
              <span className="font-mono font-semibold text-[#1C1B1A]">
                ₹{totals.totalGrossOffer.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
            {(details.extraCharges || []).map(c =>
              c.amount > 0 ? (
                <div key={c.id} className="flex justify-between text-[#6B6864]">
                  <span>{c.label}:</span>
                  <span className="font-mono font-semibold text-[#1C1B1A]">
                    ₹{c.amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              ) : null
            )}
            <div className="flex justify-between items-center pt-1.5 border-t border-[#E7E5E2]">
              <span className="text-sm font-bold text-[#1C1B1A]">Total Payable:</span>
              <span className="text-lg font-bold font-mono text-[#1E3A5F]">
                ₹{totals.finalNetPayable.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Tiles Selection Sheet PDF Export Modal (Exact Bathware Style) */}
      {showPdfModal && (
        <div className="fixed inset-0 z-50 bg-[#1C1B1A]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-lg w-full border border-[#E7E5E2] overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-[#0F213F] text-white p-4 flex items-center justify-between border-b border-[#1E3A5F]">
              <div className="flex items-center space-x-2.5">
                <FileCheck className="w-5 h-5 text-[#38BDF8]" />
                <div>
                  <h3 className="font-serif font-bold text-sm text-white">Tiles Selection Sheet PDF Export</h3>
                  <p className="text-[10px] text-blue-200">
                    {hasEnteredBoxes
                      ? 'Boxes detected — Quantity & Totals selected automatically'
                      : 'No Box Qty entered — Selection Only selected automatically'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPdfModal(false)}
                className="text-white/70 hover:text-white transition-colors p-1 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Presets */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#6B6864] mr-1">
                  Presets:
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setPdfOptions(p => ({
                      ...p,
                      showSerialNumberColumn: true,
                      showImageColumn: true,
                      showTileNameColumn: false,
                      showBrandColumn: false,
                      showFinishColumn: true,
                      showSizeColumn: true,
                      showAreaColumn: true,
                      showMrpColumn: true,
                      showOfferRateColumn: true,
                      showQtyAndSqftColumns: true,
                      showTotalColumn: true,
                      includeGrandTotalRow: true
                    }))
                  }
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#EBF1F7] hover:bg-[#D5E4F3] text-[#1E3A5F] border border-[#CBDDF0] cursor-pointer"
                >
                  Full Quote
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPdfOptions(p => ({
                      ...p,
                      showTileNameColumn: false,
                      showBrandColumn: false,
                      showMrpColumn: true,
                      showOfferRateColumn: true,
                      showQtyAndSqftColumns: false,
                      showTotalColumn: false,
                      includeGrandTotalRow: false
                    }))
                  }
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#FDF6E9] hover:bg-[#FAECD2] text-[#8C6225] border border-[#F2DCB3] cursor-pointer"
                >
                  Selection Only
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPdfOptions(p => ({
                      ...p,
                      showTileNameColumn: true,
                      showBrandColumn: true
                    }))
                  }
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white hover:bg-[#FAFAF9] text-[#1C1B1A] border border-[#E7E5E2] cursor-pointer"
                >
                  With Name &amp; Brand
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPdfOptions(p => ({
                      ...p,
                      showMrpColumn: false,
                      showOfferRateColumn: false,
                      showTotalColumn: false,
                      includeGrandTotalRow: false
                    }))
                  }
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white hover:bg-[#FAFAF9] text-[#1C1B1A] border border-[#E7E5E2] cursor-pointer"
                >
                  Spec Sheet (No Prices)
                </button>
              </div>

              {/* Filter by Size (mirroring Bathware Filter by Series G3/G4) */}
              {quoteSizeCounts.length > 0 && (
                <div className="bg-[#FAFAF9] p-3.5 rounded-xl border border-[#E7E5E2] space-y-2">
                  <div className="text-[11px] font-semibold text-[#1E3A5F] uppercase tracking-wider">
                    Filter by Size
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPdfOptions(p => ({ ...p, selectedSizes: [] }))}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                        !pdfOptions.selectedSizes?.length
                          ? 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                          : 'bg-white text-[#6B6864] border-[#E7E5E2] hover:text-[#1C1B1A]'
                      }`}
                    >
                      All Sizes
                    </button>
                    {quoteSizeCounts.map(([sz, cnt]) => {
                      const active = pdfOptions.selectedSizes?.includes(sz);
                      return (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => toggleSizeFilter(sz)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                            active
                              ? 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                              : 'bg-white text-[#6B6864] border-[#E7E5E2] hover:text-[#1C1B1A]'
                          }`}
                        >
                          {sz} ({cnt})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Columns to Display in PDF (2-Column Grid Matching Bathware) */}
              <div className="bg-[#FAFAF9] p-3.5 rounded-xl border border-[#E7E5E2] text-xs space-y-2">
                <div className="text-[11px] font-semibold text-[#1E3A5F] uppercase tracking-wider">
                  Columns to Display in PDF
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { key: 'showSerialNumberColumn', label: 'Serial # (S/R)' },
                    { key: 'showTileNameColumn', label: 'Tile Name / Design' },
                    { key: 'showImageColumn', label: 'Reference Image' },
                    { key: 'showBrandColumn', label: 'Brand Name & Logos' },
                    { key: 'showFinishColumn', label: 'Finish' },
                    { key: 'showSizeColumn', label: 'Size & Pack / Sq.Ft' },
                    { key: 'showAreaColumn', label: 'Area of Application' },
                    { key: 'showMrpColumn', label: 'Unit MRP' },
                    { key: 'showOfferRateColumn', label: 'Offer Rate' },
                    { key: 'showQtyAndSqftColumns', label: 'Boxes / Qty & Sq.Ft' },
                    { key: 'showTotalColumn', label: 'Amount (Line Total)' }
                  ].map(item => (
                    <label key={item.key} className="flex items-center space-x-2 cursor-pointer font-medium text-[#1C1B1A]">
                      <input
                        type="checkbox"
                        checked={Boolean((pdfOptions as any)[item.key])}
                        onChange={e => {
                          const checked = e.target.checked;
                          setPdfOptions(p => ({
                            ...p,
                            [item.key]: checked,
                            ...(item.key === 'showQtyAndSqftColumns' && !checked
                              ? { showTotalColumn: false, includeGrandTotalRow: false }
                              : {})
                          }));
                        }}
                        className="w-4 h-4 rounded text-[#1E3A5F] focus:ring-[#1E3A5F] border-[#E7E5E2]"
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Layout & Summary */}
              <div className="bg-[#FAFAF9] p-3.5 rounded-xl border border-[#E7E5E2] text-xs space-y-2">
                <div className="text-[11px] font-semibold text-[#1E3A5F] uppercase tracking-wider">
                  Layout &amp; Summary
                </div>
                <label className="flex items-center space-x-2.5 cursor-pointer font-medium text-[#1C1B1A]">
                  <input
                    type="checkbox"
                    checked={pdfOptions.includeHeaderFooterLogos}
                    onChange={e => setPdfOptions(p => ({ ...p, includeHeaderFooterLogos: e.target.checked }))}
                    className="w-4 h-4 rounded text-[#1E3A5F] focus:ring-[#1E3A5F] border-[#E7E5E2]"
                  />
                  <span>Include Showroom Header &amp; Partner Footer Logos</span>
                </label>

                <label className="flex items-center space-x-2.5 cursor-pointer font-medium text-[#1C1B1A]">
                  <input
                    type="checkbox"
                    checked={pdfOptions.includeGrandTotalRow}
                    onChange={e => setPdfOptions(p => ({ ...p, includeGrandTotalRow: e.target.checked }))}
                    className="w-4 h-4 rounded text-[#1E3A5F] focus:ring-[#1E3A5F] border-[#E7E5E2]"
                  />
                  <span>Include Overall Grand Total &amp; Extra Charges</span>
                </label>

                <label className="flex items-center space-x-2.5 cursor-pointer font-medium text-[#1C1B1A]">
                  <input
                    type="checkbox"
                    checked={pdfOptions.showTopBanner}
                    onChange={e => setPdfOptions(p => ({ ...p, showTopBanner: e.target.checked }))}
                    className="w-4 h-4 rounded text-[#1E3A5F] focus:ring-[#1E3A5F] border-[#E7E5E2]"
                  />
                  <span>Show Architectural Banner Strip</span>
                </label>

                {pdfOptions.showBrandColumn && (
                  <div className="pt-1 flex items-center gap-2">
                    <span className="text-[11px] font-medium text-[#6B6864] shrink-0">Header Brand:</span>
                    <input
                      list="tiles-pdf-brand-presets"
                      value={pdfOptions.brandHeader || ''}
                      onChange={e => setPdfOptions(p => ({ ...p, brandHeader: e.target.value }))}
                      className="flex-1 border border-[#E7E5E2] bg-white rounded-lg px-2 py-1 text-[11px]"
                      placeholder="QUTONE | Luxuria SURAT"
                    />
                    <datalist id="tiles-pdf-brand-presets">
                      <option value="QUTONE | Luxuria SURAT" />
                      {DEFAULT_TILE_BRANDS.map(b => (
                        <option key={b} value={`${b} | KP STUDIO SURAT`} />
                      ))}
                    </datalist>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-[#E7E5E2]">
                <button
                  type="button"
                  onClick={() => setShowPdfModal(false)}
                  className="px-3.5 py-1.5 bg-white border border-[#E7E5E2] hover:bg-[#FAFAF9] text-[#6B6864] font-semibold rounded-lg text-xs cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={isExportingPdf}
                  onClick={handleGeneratePdf}
                  className="px-4 py-1.5 bg-[#1E3A5F] hover:bg-[#162D4A] disabled:opacity-50 text-white font-semibold rounded-lg text-xs shadow-xs flex items-center space-x-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isExportingPdf ? 'Generating PDF...' : 'Download PDF'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tiles Catalog Modal */}
      {showCatalogModal && (
        <div className="fixed inset-0 z-50 bg-[#1C1B1A]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-6xl w-full max-h-[88vh] overflow-y-auto shadow-2xl border border-[#E7E5E2]">
            <TilesCatalogPanel
              isModal
              onClose={() => setShowCatalogModal(false)}
              onSelectTile={handleAddCatalogProduct}
            />
          </div>
        </div>
      )}

      {/* Reused Bathware Follow-Up & Version History Modals */}
      <FollowUpModal
        isOpen={showFollowUpModal}
        onClose={() => setShowFollowUpModal(false)}
        quoteNumber={quote.quoteNumber}
        customerName={quote.customer.name}
        currentStage={quote.pipelineStatus || 'Draft'}
        currentNextFollowUpDate={quote.nextFollowUpDate || ''}
        onSubmit={handleFollowUpSubmit}
      />

      <QuoteVersionHistoryModal
        quote={quote}
        showroom={showroom}
        isOpen={showVersionHistoryModal}
        onClose={() => setShowVersionHistoryModal(false)}
        onRestoreVersion={handleRestoreVersion}
      />
    </div>
  );
};
