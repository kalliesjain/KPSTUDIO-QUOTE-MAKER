import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  Trash2, 
  Plus, 
  ArrowUp, 
  ArrowDown, 
  Copy, 
  Search, 
  Edit2, 
  Check,
  X,
  Sparkles,
  Camera,
  Tag
} from 'lucide-react';
import { QuoteSection, QuoteItem, GroheProduct } from '../types';
import { calculateSectionTotals, getEffectiveItemDiscount } from '../utils/quoteUtils';
import { getAllGroheProducts, subscribeToProductsUpdate } from '../services/productStorage';
import { searchMatchProduct, normalizeCode, getNumericCore } from '../utils/productSearch';
import { formatInrPrice } from '../utils/productSanitizer';
import { ProductPhotoUploader } from './ProductPhotoUploader';
import { AddCustomItemModal } from './AddCustomItemModal';

interface BathroomSectionCardProps {
  section: QuoteSection;
  sectionIndex: number;
  totalSections: number;
  defaultDiscount: number;
  segmentDiscounts?: Record<string, number>;
  allSections: QuoteSection[];
  onUpdateSectionName: (sectionId: string, newName: string) => void;
  onDeleteSection: (sectionId: string) => void;
  onDuplicateSection: (sectionId: string) => void;
  onMoveSection: (fromIndex: number, toIndex: number) => void;
  onAddItem: (sectionId: string, item: QuoteItem) => void;
  onUpdateItem: (sectionId: string, itemId: string, updater: (item: QuoteItem) => QuoteItem) => void;
  onDeleteItem: (sectionId: string, itemId: string) => void;
  onReorderItem: (sectionId: string, fromIndex: number, toIndex: number) => void;
  onMoveItemToSection: (itemId: string, sourceSectionId: string, targetSectionId: string) => void;
  onOpenCatalogForSection: (sectionId: string) => void;
}

export const BathroomSectionCard: React.FC<BathroomSectionCardProps> = ({
  section,
  sectionIndex,
  totalSections,
  defaultDiscount,
  segmentDiscounts,
  allSections,
  onUpdateSectionName,
  onDeleteSection,
  onDuplicateSection,
  onMoveSection,
  onAddItem,
  onUpdateItem,
  onDeleteItem,
  onReorderItem,
  onMoveItemToSection,
  onOpenCatalogForSection
}) => {
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(section.name);

  // Inline Quick Search & Add state
  const [quickQuery, setQuickQuery] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [recentlyAddedSku, setRecentlyAddedSku] = useState<string | null>(null);
  const [showCustomItemModal, setShowCustomItemModal] = useState(false);
  const [customModalInitialQuery, setCustomModalInitialQuery] = useState('');
  const [catalogProducts, setCatalogProducts] = useState<GroheProduct[]>(getAllGroheProducts);

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const totals = calculateSectionTotals(section, defaultDiscount, segmentDiscounts);

  // Keep section quick-search in sync when new custom items or cloud updates arrive
  useEffect(() => {
    const unsub = subscribeToProductsUpdate((updated) => {
      setCatalogProducts(updated);
    });
    return () => unsub();
  }, []);

  // Filter matching products live as user types
  const matchingResults = useMemo(() => {
    const trimmed = quickQuery.trim();
    if (!trimmed) return [];

    const normQuery = normalizeCode(trimmed);
    const queryNum = getNumericCore(trimmed);

    const matches = catalogProducts.filter(p => searchMatchProduct(p, trimmed));

    // Sort to prioritize direct SKU prefix/substring matches at the top
    matches.sort((a, b) => {
      const aNorm = normalizeCode(a.skuCode);
      const bNorm = normalizeCode(b.skuCode);

      const aExact = aNorm === normQuery;
      const bExact = bNorm === normQuery;
      if (aExact && !bExact) return -1;
      if (bExact && !aExact) return 1;

      const aStarts = aNorm.startsWith(normQuery);
      const bStarts = bNorm.startsWith(normQuery);
      if (aStarts && !bStarts) return -1;
      if (bStarts && !aStarts) return 1;

      const aNumMatch = queryNum && aNorm.includes(queryNum);
      const bNumMatch = queryNum && bNorm.includes(queryNum);
      if (aNumMatch && !bNumMatch) return -1;
      if (bNumMatch && !aNumMatch) return 1;

      return 0;
    });

    return matches.slice(0, 10);
  }, [quickQuery, catalogProducts]);

  // Handle clicking outside to dismiss dropdown
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleSaveName = () => {
    const trimmed = nameInput.trim();
    if (trimmed) {
      onUpdateSectionName(section.id, trimmed);
    } else {
      setNameInput(section.name);
    }
    setIsEditingName(false);
  };

  // Instant Add Product from Dropdown
  const handleSelectProduct = (product: GroheProduct) => {
    const newItem: QuoteItem = {
      id: `item_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      product: { ...product },
      quantity: 1,
      roomZone: section.name
    };

    onAddItem(section.id, newItem);
    setQuickQuery('');
    setIsDropdownOpen(false);
    setHighlightedIndex(0);
    setRecentlyAddedSku(product.skuCode);
    setTimeout(() => setRecentlyAddedSku(null), 2500);

    // Keep focus ready for rapid continuous entry
    if (inputRef.current) {
      inputRef.current.focus();
    }
  };

  // Open the Add New / Custom Item form instead of inserting fake stub values
  const openCustomItemModal = (prefillQuery: string = '') => {
    setCustomModalInitialQuery(prefillQuery.trim());
    setIsDropdownOpen(false);
    setShowCustomItemModal(true);
  };

  const handleAddCustomProduct = (
    product: GroheProduct,
    quantity: number,
    customDiscount?: number
  ) => {
    const newItem: QuoteItem = {
      id: `item_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      product: { ...product },
      quantity,
      ...(customDiscount !== undefined ? { customDiscountPercent: customDiscount } : {}),
      roomZone: section.name
    };

    onAddItem(section.id, newItem);
    setQuickQuery('');
    setIsDropdownOpen(false);
    setHighlightedIndex(0);
    setRecentlyAddedSku(product.skuCode);
    setTimeout(() => setRecentlyAddedSku(null), 2500);
  };

  // Keyboard navigation for live dropdown
  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isDropdownOpen || matchingResults.length === 0) {
      if (e.key === 'Enter' && quickQuery.trim()) {
        e.preventDefault();
        openCustomItemModal(quickQuery);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex(prev => Math.min(prev + 1, matchingResults.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex(prev => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (matchingResults[highlightedIndex]) {
        handleSelectProduct(matchingResults[highlightedIndex]);
      } else if (matchingResults[0]) {
        handleSelectProduct(matchingResults[0]);
      } else {
        openCustomItemModal(quickQuery);
      }
    } else if (e.key === 'Escape') {
      setIsDropdownOpen(false);
    }
  };

  const namePresets = [
    'Master Bathroom',
    'Guest Bathroom',
    'Kids Bathroom',
    'Powder Room',
    'Parent Bathroom',
    'Common Bathroom',
    'Living Area Bathroom',
    'Kitchen & Utility'
  ];

  return (
    <div className="bg-white rounded-xl border border-[#E7E5E2] shadow-[0_1px_3px_rgba(0,0,0,0.03)] overflow-hidden transition-all hover:shadow-md mb-6">
      
      {/* Section Top Header Bar */}
      <div className="bg-white text-[#1C1B1A] p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[#E7E5E2]">
        
        {/* Left: Section Index & Editable Name */}
        <div className="flex items-center space-x-3">
          <div className="w-7 h-7 rounded-lg bg-[#EBF1F7] text-[#1E3A5F] flex items-center justify-center font-mono font-bold text-xs shrink-0">
            {sectionIndex + 1}
          </div>

          <div className="flex items-center space-x-2">
            {isEditingName ? (
              <div className="flex items-center space-x-1.5">
                <input
                  type="text"
                  autoFocus
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveName();
                    if (e.key === 'Escape') {
                      setNameInput(section.name);
                      setIsEditingName(false);
                    }
                  }}
                  className="h-8 px-2.5 bg-[#FAFAF9] border border-[#1E3A5F] rounded-lg text-xs font-serif font-bold text-[#1C1B1A] focus:outline-none"
                  placeholder="Type bathroom name..."
                />
                <button
                  type="button"
                  onClick={handleSaveName}
                  className="h-8 px-2.5 bg-[#1E3A5F] hover:bg-[#162D4A] rounded-lg text-white transition-colors flex items-center justify-center cursor-pointer"
                  title="Save Name"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex items-center space-x-2 group cursor-pointer" onClick={() => setIsEditingName(true)}>
                <h3 className="font-serif font-bold text-base text-[#1C1B1A] tracking-tight hover:text-[#1E3A5F] transition-colors">
                  {section.name}
                </h3>
                <span className="text-[#9A9792] group-hover:text-[#1E3A5F] p-1 rounded transition-colors" title="Click to Rename">
                  <Edit2 className="w-3 h-3" />
                </span>
              </div>
            )}

            {/* Quick Preset Names Dropdown */}
            <div className="relative">
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) {
                    onUpdateSectionName(section.id, e.target.value);
                    setNameInput(e.target.value);
                  }
                }}
                className="bg-[#FAFAF9] hover:bg-white text-[#6B6864] text-[11px] font-medium h-7 px-2 rounded-md border border-[#E7E5E2] cursor-pointer focus:outline-none focus:border-[#1E3A5F]"
              >
                <option value="">Presets ▾</option>
                {namePresets.map(preset => (
                  <option key={preset} value={preset}>{preset}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Right: Section Controls & Subtotal Pill */}
        <div className="flex flex-wrap items-center gap-2">
          
          {/* Subtotal Banner Pill */}
          <div className="bg-[#FAFAF9] border border-[#E7E5E2] px-3 py-1 rounded-lg flex items-center space-x-2 text-xs">
            <span className="text-[#6B6864]">Subtotal:</span>
            <span className="font-mono font-bold text-[#1E3A5F]">
              ₹{Math.round(totals.totalOffer).toLocaleString('en-IN')}
            </span>
            <span className="text-[10px] text-[#6B6864] hidden sm:inline font-mono">
              (MRP ₹{Math.round(totals.totalMrp).toLocaleString('en-IN')})
            </span>
            <span className="bg-[#EAF3ED] text-[#2E5E42] border border-[#CBE2D4] text-[10px] font-mono font-semibold px-1.5 py-0.2 rounded">
              {totals.itemCount} items
            </span>
          </div>

          {/* Reorder Section Up/Down */}
          <div className="flex items-center bg-[#FAFAF9] rounded-lg p-0.5 border border-[#E7E5E2]">
            <button
              type="button"
              disabled={sectionIndex === 0}
              onClick={() => onMoveSection(sectionIndex, sectionIndex - 1)}
              className="p-1 text-[#6B6864] hover:text-[#1C1B1A] disabled:opacity-25 transition-colors cursor-pointer"
              title="Move Bathroom Section Up"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={sectionIndex === totalSections - 1}
              onClick={() => onMoveSection(sectionIndex, sectionIndex + 1)}
              className="p-1 text-[#6B6864] hover:text-[#1C1B1A] disabled:opacity-25 transition-colors cursor-pointer"
              title="Move Bathroom Section Down"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Duplicate Section */}
          <button
            type="button"
            onClick={() => onDuplicateSection(section.id)}
            className="h-7 px-2.5 bg-white hover:bg-[#FAFAF9] text-[#6B6864] hover:text-[#1C1B1A] rounded-lg border border-[#E7E5E2] text-xs flex items-center space-x-1 transition-colors cursor-pointer shadow-xs"
            title="Duplicate this Bathroom Section and its products"
          >
            <Copy className="w-3 h-3 text-[#1E3A5F]" />
            <span className="hidden sm:inline font-medium">Duplicate</span>
          </button>

          {/* Delete Section */}
          <button
            type="button"
            onClick={() => {
              if (section.items.length === 0 || confirm(`Are you sure you want to delete "${section.name}" and its ${section.items.length} items?`)) {
                onDeleteSection(section.id);
              }
            }}
            className="h-7 px-2 bg-white hover:bg-[#FDF3F2] text-[#9A9792] hover:text-[#A8443A] rounded-lg border border-[#E7E5E2] hover:border-[#F2D6D3] text-xs flex items-center space-x-1 transition-colors cursor-pointer shadow-xs"
            title="Delete this Bathroom Section"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

        </div>

      </div>

      {/* Section Quick Action Subheader: Browse Catalog Button + Inline Live Search */}
      <div className="bg-[#FAFAF9] px-4 py-2.5 border-b border-[#E7E5E2] flex flex-wrap items-center justify-between gap-3 text-xs">
        
        {/* Left: Browse Catalog & Add Custom Item Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenCatalogForSection(section.id)}
            className="h-8 px-3.5 bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-semibold rounded-lg text-xs flex items-center space-x-1.5 shadow-xs transition-colors cursor-pointer"
            title={`Browse full GROHE catalog with filters/categories for ${section.name}`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>Browse Catalog to {section.name}</span>
          </button>

          <button
            type="button"
            onClick={() => openCustomItemModal(quickQuery)}
            className="h-8 px-3 bg-white hover:bg-[#EBF1F7] text-[#1E3A5F] border border-[#CBDDF0] font-semibold rounded-lg text-xs flex items-center space-x-1 shadow-xs transition-colors cursor-pointer"
            title="Add a new or non-catalog item by filling in SKU, description, and MRP"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New / Custom Item</span>
          </button>
        </div>

        {/* Right: Inline Quick-Search-and-Add Input with Live Autocomplete Dropdown */}
        <div ref={searchContainerRef} className="relative w-full lg:flex-1 lg:max-w-md min-w-[260px]">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-[#9A9792] absolute left-2.5 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              placeholder="Quick search & add (e.g. 2668, Eurosmart, 32824)..."
              value={quickQuery}
              onChange={(e) => {
                setQuickQuery(e.target.value);
                setIsDropdownOpen(true);
                setHighlightedIndex(0);
              }}
              onFocus={() => {
                if (quickQuery.trim()) setIsDropdownOpen(true);
              }}
              onKeyDown={handleInputKeyDown}
              className="h-8 pl-8 pr-7 w-full bg-white border border-[#E7E5E2] focus:border-[#1E3A5F] rounded-lg text-xs font-medium text-[#1C1B1A] placeholder-[#9A9792] shadow-xs focus:outline-none transition-all"
            />
            {quickQuery && (
              <button
                type="button"
                onClick={() => {
                  setQuickQuery('');
                  setIsDropdownOpen(false);
                }}
                className="absolute right-2 text-[#9A9792] hover:text-[#1C1B1A] p-0.5 rounded cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Feedback badge for rapid SKU addition */}
          {recentlyAddedSku && (
            <div className="mt-1 text-[10px] text-[#2E5E42] font-semibold flex items-center space-x-1 animate-fadeIn">
              <Check className="w-3 h-3" />
              <span>Added {recentlyAddedSku} to {section.name}</span>
            </div>
          )}

          {/* Live Matching Dropdown */}
          {isDropdownOpen && quickQuery.trim().length > 0 && (
            <div className="absolute left-0 right-0 top-full mt-1.5 bg-white rounded-xl border border-[#E7E5E2] shadow-2xl z-50 overflow-hidden max-h-96 flex flex-col divide-y divide-[#F5F5F4]">
              
              <div className="bg-[#FAFAF9] px-3 py-1.5 text-[10.5px] font-semibold text-[#6B6864] flex items-center justify-between">
                <span>Matching Products ({matchingResults.length})</span>
                <span className="text-[9.5px] text-[#9A9792]">Click or Enter to add</span>
              </div>

              <div className="overflow-y-auto max-h-64 divide-y divide-[#F5F5F4]">
                {matchingResults.length > 0 ? (
                  matchingResults.map((product, idx) => {
                    const isSelected = idx === highlightedIndex;
                    return (
                      <div
                        key={`${product.skuCode}_${idx}`}
                        onMouseEnter={() => setHighlightedIndex(idx)}
                        onClick={() => handleSelectProduct(product)}
                        className={`p-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#EBF1F7]' : 'hover:bg-[#FAFAF9]'
                        }`}
                      >
                        {/* Thumbnail Image */}
                        <div className="w-8 h-8 rounded bg-[#F5F5F4] border border-[#E7E5E2] flex items-center justify-center shrink-0 overflow-hidden">
                          {product.imageUrl ? (
                            <img 
                              src={product.imageUrl} 
                              alt={product.skuCode} 
                              className="w-full h-full object-contain"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <Camera className="w-4 h-4 text-[#9A9792]" />
                          )}
                        </div>

                        {/* Product Info */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center space-x-1.5">
                            <span className="font-mono font-bold text-xs text-[#1E3A5F]">
                              {product.skuCode}
                            </span>
                            {product.priceSegment && (
                              <span className="text-[9px] font-mono font-bold px-1 rounded bg-[#EBF1F7] text-[#1E3A5F] border border-[#D5E2F0]">
                                {product.priceSegment}
                              </span>
                            )}
                            {product.designGroup && (
                              <span className="text-[10px] text-[#9A9792] truncate max-w-[120px]">
                                • {product.designGroup}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#1C1B1A] font-medium truncate mt-0.5">
                            {product.description}
                          </p>
                        </div>

                        {/* Price & Add Action */}
                        <div className="text-right shrink-0">
                          <div className="font-mono font-bold text-xs text-[#1C1B1A]">
                            ₹{formatInrPrice(product.mrp)}
                          </div>
                          <span className={`text-[10px] font-semibold mt-0.5 inline-block ${
                            isSelected ? 'text-[#1E3A5F]' : 'text-[#9A9792]'
                          }`}>
                            + Add to section
                          </span>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="p-4 text-center">
                    <p className="text-xs text-[#6B6864]">No matching catalog items for &quot;{quickQuery}&quot;</p>
                    <button
                      type="button"
                      onClick={() => openCustomItemModal(quickQuery)}
                      className="mt-2 text-xs font-semibold text-white bg-[#1E3A5F] hover:bg-[#162D4A] px-3 py-1.5 rounded-lg inline-flex items-center space-x-1 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add &quot;{quickQuery.trim()}&quot; as New Item (Fill Details)</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Footer row */}
              {matchingResults.length > 0 && (
                <div className="bg-[#FAFAF9] p-2 text-center border-t border-[#E7E5E2]">
                  <button
                    type="button"
                    onClick={() => openCustomItemModal(quickQuery)}
                    className="text-[10.5px] font-semibold text-[#1E3A5F] hover:underline transition-colors cursor-pointer"
                  >
                    Not in list? + Add &quot;{quickQuery.trim()}&quot; as New Item
                  </button>
                </div>
              )}

            </div>
          )}
        </div>

      </div>

      {/* Spreadsheet Table for this Section */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-[#FAFAF9] text-[#6B6864] font-semibold border-b border-[#E7E5E2]">
              <th className="p-2 border-r border-[#E7E5E2] w-10 text-center">#</th>
              <th className="p-2 border-r border-[#E7E5E2] w-16 text-center">Order</th>
              <th className="p-2 border-r border-[#E7E5E2] w-14 text-center">Photo</th>
              <th className="p-2 border-r border-[#E7E5E2] w-36">SKU Code</th>
              <th className="p-2 border-r border-[#E7E5E2]">Product Description & Details</th>
              <th className="p-2 border-r border-[#E7E5E2] w-16 text-center" title="GROHE Price Segment (Reference info only - no calculation effect)">Seg</th>
              <th className="p-2 border-r border-[#E7E5E2] w-24 text-right">MRP (₹)</th>
              <th className="p-2 border-r border-[#E7E5E2] w-24 text-center">Disc %</th>
              <th className="p-2 border-r border-[#E7E5E2] w-24 text-right">Unit Offer (₹)</th>
              <th className="p-2 border-r border-[#E7E5E2] w-16 text-right">Qty</th>
              <th className="p-2 border-r border-[#E7E5E2] w-24 text-right">Total (₹)</th>
              <th className="p-2 w-10 text-center">Del</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-[#E7E5E2]">
            {(!section.items || section.items.length === 0) ? (
              <tr>
                <td colSpan={12} className="text-center py-8 bg-white">
                  <p className="text-xs font-semibold text-[#1C1B1A]">No products added in {section.name} yet</p>
                  <p className="text-[11px] text-[#6B6864] mt-1">
                    Use the quick search box above to instantly find fittings, or click <button type="button" onClick={() => onOpenCatalogForSection(section.id)} className="text-[#1E3A5F] font-semibold underline cursor-pointer">Browse Catalog</button> to view the full product library.
                  </p>
                </td>
              </tr>
            ) : (
              section.items.map((item, itemIdx) => {
                const isCustomDiscount = item.customDiscountPercent !== undefined && item.customDiscountPercent !== null;
                const seg = (item.product?.priceSegment || 'Other').trim().toUpperCase();
                const hasSegmentDefault = segmentDiscounts?.[seg] !== undefined;
                const inheritedDiscount = hasSegmentDefault ? segmentDiscounts![seg] : defaultDiscount;
                const disc = getEffectiveItemDiscount(item, defaultDiscount, segmentDiscounts);
                const unitOffer = item.unitPriceOverride ?? Math.round(item.product.mrp * (1 - disc / 100));
                const lineTotal = unitOffer * item.quantity;

                return (
                  <tr key={item.id} className={`hover:bg-[#FAFAF9] transition-colors border-b border-[#E7E5E2] ${isCustomDiscount ? 'bg-[#FDF6E9]/20' : ''}`}>
                    
                    {/* Auto-Renumbered S/R Serial # */}
                    <td className="p-2 border-r border-[#E7E5E2] text-center font-mono font-medium text-[#6B6864] select-none">
                      {itemIdx + 1}
                    </td>

                    {/* Up / Down Reorder Buttons */}
                    <td className="p-1 border-r border-[#E7E5E2] text-center">
                      <div className="flex items-center justify-center space-x-1">
                        <button
                          type="button"
                          disabled={itemIdx === 0}
                          onClick={() => onReorderItem(section.id, itemIdx, itemIdx - 1)}
                          className="p-1 text-[#6B6864] hover:text-[#1C1B1A] disabled:opacity-20 hover:bg-[#FAFAF9] rounded transition-colors cursor-pointer"
                          title="Move Item Up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={itemIdx === section.items.length - 1}
                          onClick={() => onReorderItem(section.id, itemIdx, itemIdx + 1)}
                          className="p-1 text-[#6B6864] hover:text-[#1C1B1A] disabled:opacity-20 hover:bg-[#FAFAF9] rounded transition-colors cursor-pointer"
                          title="Move Item Down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>

                    {/* Product Photo Thumbnail / Upload */}
                    <td className="p-1 border-r border-[#E7E5E2] text-center">
                      <div className="flex items-center justify-center">
                        <ProductPhotoUploader
                          skuCode={item.product.skuCode}
                          currentImageUrl={item.product.imageUrl}
                          productMeta={item.product}
                          size="sm"
                          showLabel={false}
                          onPhotoUpdated={(url) => {
                            onUpdateItem(section.id, item.id, it => ({
                              ...it,
                              product: { ...it.product, imageUrl: url }
                            }));
                          }}
                        />
                      </div>
                    </td>

                    {/* SKU Code (editable inline) */}
                    <td className="p-1.5 border-r border-[#E7E5E2] font-mono font-semibold text-[#1C1B1A]">
                      <input
                        type="text"
                        value={item.product.skuCode}
                        onChange={(e) => onUpdateItem(section.id, item.id, it => ({
                          ...it,
                          product: { ...it.product, skuCode: e.target.value.toUpperCase() }
                        }))}
                        className="w-full px-1.5 py-0.5 bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-[#E7E5E2] focus:border-[#1E3A5F] rounded font-mono font-semibold text-[#1C1B1A] focus:outline-none"
                      />
                    </td>

                    {/* Description (editable inline) */}
                    <td className="p-1.5 border-r border-[#E7E5E2]">
                      <input
                        type="text"
                        value={item.product.description}
                        onChange={(e) => onUpdateItem(section.id, item.id, it => ({
                          ...it,
                          product: { ...it.product, description: e.target.value }
                        }))}
                        className="w-full px-1.5 py-0.5 bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-[#E7E5E2] focus:border-[#1E3A5F] rounded font-medium text-[#1C1B1A] focus:outline-none"
                      />
                    </td>

                    {/* Price Segment (Reference Info Only) */}
                    <td className="p-1 border-r border-[#E7E5E2] text-center">
                      <span 
                        className="bg-[#FAFAF9] text-[#6B6864] font-mono font-bold text-[10px] px-1.5 py-0.5 rounded border border-[#E7E5E2] inline-block"
                        title={`Price Segment: ${item.product.priceSegment || 'G3'} (Reference only - no automatic calculation effect)`}
                      >
                        {item.product.priceSegment || 'G3'}
                      </span>
                    </td>

                    {/* MRP (Right-aligned numeric) */}
                    <td className="p-1.5 border-r border-[#E7E5E2] text-right font-mono font-medium">
                      <input
                        type="number"
                        value={item.product.mrp}
                        onChange={(e) => onUpdateItem(section.id, item.id, it => ({
                          ...it,
                          product: { ...it.product, mrp: Math.max(0, parseFloat(e.target.value) || 0) }
                        }))}
                        className="w-full px-1.5 py-0.5 text-right bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-[#E7E5E2] focus:border-[#1E3A5F] rounded font-mono font-medium text-[#1C1B1A] focus:outline-none"
                      />
                    </td>

                    {/* Disc % with Manual Override Indicator */}
                    <td className="p-1.5 border-r border-[#E7E5E2] text-center">
                      <div className="flex flex-col items-center justify-center gap-1">
                        <div className="flex items-center justify-center space-x-1">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="any"
                            value={disc}
                            onChange={(e) => {
                              const rawVal = e.target.value;
                              if (rawVal === '') {
                                onUpdateItem(section.id, item.id, it => {
                                  const { customDiscountPercent, ...rest } = it;
                                  return {
                                    ...rest,
                                    customDiscountPercent: undefined,
                                    unitPriceOverride: undefined
                                  };
                                });
                              } else {
                                const parsed = parseFloat(rawVal);
                                const newDisc = isNaN(parsed) ? inheritedDiscount : Math.min(100, Math.max(0, parsed));
                                onUpdateItem(section.id, item.id, it => ({
                                  ...it,
                                  customDiscountPercent: newDisc,
                                  unitPriceOverride: undefined
                                }));
                              }
                            }}
                            className={`w-12 text-center px-1 py-0.5 font-mono font-bold text-xs rounded transition-all focus:bg-white focus:outline-none ${
                              isCustomDiscount
                                ? 'bg-[#FDF6E9] text-[#8C6225] border border-[#F2DCB3]'
                                : 'bg-[#FAFAF9] text-[#1E3A5F] border border-[#E7E5E2] hover:border-[#1E3A5F]'
                            }`}
                            title={
                              isCustomDiscount
                                ? `Manually edited discount: ${disc}%. Stays fixed when segment/quote default changes.`
                                : hasSegmentDefault
                                  ? `Following ${seg} segment default (${inheritedDiscount}%).`
                                  : `Following quote-level default discount (${inheritedDiscount}%).`
                            }
                          />
                          {isCustomDiscount && (
                            <button
                              type="button"
                              onClick={() => onUpdateItem(section.id, item.id, it => {
                                const { customDiscountPercent, ...rest } = it;
                                return {
                                  ...rest,
                                  customDiscountPercent: undefined,
                                  unitPriceOverride: undefined
                                };
                              })}
                              className="text-[#6B6864] hover:text-[#A8443A] hover:bg-[#FAFAF9] rounded p-0.5 transition-colors cursor-pointer"
                              title={
                                hasSegmentDefault
                                  ? `Reset to ${seg} Segment Default (${inheritedDiscount}%)`
                                  : `Reset to Quote Default (${inheritedDiscount}%)`
                              }
                            >
                              <span className="text-[10px] font-bold">↺</span>
                            </button>
                          )}
                        </div>

                        {/* Visual Status Indicator: Edited / Default */}
                        {isCustomDiscount ? (
                          <span 
                            className="inline-flex items-center gap-1 text-[8.5px] font-mono font-semibold text-[#8C6225] bg-[#FDF6E9] px-1.5 py-0.2 rounded border border-[#F2DCB3] select-none uppercase tracking-tight"
                            title={`Manually overridden to ${disc}%.`}
                          >
                            <span className="w-1 h-1 rounded-full bg-[#B8863B]"></span>
                            Edited
                          </span>
                        ) : (
                          <span 
                            className="text-[8.5px] text-[#9A9792] font-medium select-none uppercase tracking-tight"
                            title="Inheriting Quote Default Trade Discount"
                          >
                            Default
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Unit Offer Price Override (Right-aligned numeric) */}
                    <td className="p-1.5 border-r border-[#E7E5E2] text-right font-mono">
                      <input
                        type="number"
                        value={unitOffer}
                        onChange={(e) => onUpdateItem(section.id, item.id, it => ({
                          ...it,
                          unitPriceOverride: Math.max(0, parseFloat(e.target.value) || 0)
                        }))}
                        className="w-full px-1.5 py-0.5 text-right bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-[#E7E5E2] focus:border-[#1E3A5F] rounded font-mono font-semibold text-[#1C1B1A] focus:outline-none"
                      />
                    </td>

                    {/* Quantity (Right-aligned numeric) */}
                    <td className="p-1.5 border-r border-[#E7E5E2] text-right">
                      <input
                        type="number"
                        min="1"
                        value={item.quantity}
                        onChange={(e) => onUpdateItem(section.id, item.id, it => ({
                          ...it,
                          quantity: Math.max(1, parseInt(e.target.value, 10) || 1)
                        }))}
                        className="w-12 text-right px-1.5 py-0.5 font-mono font-semibold text-[#1C1B1A] bg-[#FAFAF9] border border-[#E7E5E2] rounded focus:bg-white focus:border-[#1E3A5F] focus:outline-none"
                      />
                    </td>

                    {/* Line Total (Right-aligned numeric) */}
                    <td className="p-2 border-r border-[#E7E5E2] text-right font-mono font-bold text-[#1C1B1A]">
                      ₹{lineTotal.toLocaleString('en-IN')}
                    </td>

                    {/* Delete Item */}
                    <td className="p-2 text-center">
                      <button
                        type="button"
                        onClick={() => onDeleteItem(section.id, item.id)}
                        className="text-[#9A9792] hover:text-[#A8443A] p-1 rounded hover:bg-[#FDF3F2] transition-colors cursor-pointer"
                        title="Delete row"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>

                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Section Footer Subtotal Summary Bar */}
      <div className="bg-[#FAFAF9] p-3 px-4 border-t border-[#E7E5E2] flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center space-x-2 text-[#6B6864]">
          <span className="font-semibold text-[#1C1B1A]">Subtotal for {section.name}:</span>
          <span className="font-mono">List Price: ₹{Math.round(totals.totalMrp).toLocaleString('en-IN')}</span>
          <span>•</span>
          <span className="text-[#2E5E42] font-semibold font-mono">
            Savings: ₹{Math.round(totals.savings).toLocaleString('en-IN')} ({totals.savingsPercent}%)
          </span>
        </div>

        <div className="flex items-center space-x-2">
          <span className="text-[#6B6864] text-[11px] font-medium">Section Offer Subtotal:</span>
          <span className="font-mono font-bold text-sm text-[#1E3A5F]">
            ₹{Math.round(totals.totalOffer).toLocaleString('en-IN')}
          </span>
        </div>
      </div>

      {/* Add New / Custom Item Modal */}
      <AddCustomItemModal
        isOpen={showCustomItemModal}
        onClose={() => setShowCustomItemModal(false)}
        initialQuery={customModalInitialQuery}
        targetSectionName={section.name}
        defaultDiscount={defaultDiscount}
        onAddProduct={handleAddCustomProduct}
      />

    </div>
  );
};
