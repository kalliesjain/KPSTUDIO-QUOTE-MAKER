import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  X, 
  Search, 
  Plus, 
  Check, 
  Layers, 
  Globe, 
  Tag, 
  Sparkles, 
  Upload, 
  Bath, 
  UploadCloud, 
  RefreshCw 
} from 'lucide-react';
import { GroheProduct, QuoteSection } from '../types';
import { searchMatchProduct } from '../utils/productSearch';
import { formatInrPrice } from '../utils/productSanitizer';
import { 
  getBathwareProducts, 
  saveImportedProducts, 
  getImportedProducts, 
  parseCsvProductList,
  parseProductFile,
  syncProductsToFirestore,
  clearAndReimportFirestoreCatalog,
  subscribeToProductsUpdate
} from '../services/productStorage';
import { ProductPhotoUploader } from './ProductPhotoUploader';
import { AddCustomItemModal } from './AddCustomItemModal';


interface ProductCatalogModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddItem: (product: GroheProduct, quantity: number, targetSectionIdOrName?: string, customDiscount?: number) => void;
  defaultDiscount: number;
  sections?: QuoteSection[];
  initialTargetSectionId?: string;
}

export const ProductCatalogModal: React.FC<ProductCatalogModalProps> = ({
  isOpen,
  onClose,
  onAddItem,
  defaultDiscount,
  sections = [],
  initialTargetSectionId
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 36;
  const [selectedBrand, setSelectedBrand] = useState<string>('ALL');
  const [selectedGroup, setSelectedGroup] = useState<string>('ALL');
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [addedSkus, setAddedSkus] = useState<Set<string>>(new Set());
  const [importCountMsg, setImportCountMsg] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [showCustomItemModal, setShowCustomItemModal] = useState(false);
  const [catalogProducts, setCatalogProducts] = useState<GroheProduct[]>(getBathwareProducts);
  const [targetSectionId, setTargetSectionId] = useState<string>(
    initialTargetSectionId || (sections[0]?.id ?? '')
  );

  // Subscribe to real-time updates from Firestore or local cache
  useEffect(() => {
    const unsub = subscribeToProductsUpdate(() => {
      setCatalogProducts(getBathwareProducts());
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (initialTargetSectionId) {
      setTargetSectionId(initialTargetSectionId);
    } else if (sections.length > 0 && !targetSectionId) {
      setTargetSectionId(sections[0].id);
    }
  }, [initialTargetSectionId, sections]);

  useEffect(() => {
    if (!searchTerm) {
      setDebouncedSearchTerm('');
      return;
    }
    const timer = setTimeout(() => setDebouncedSearchTerm(searchTerm), 180);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearchTerm, selectedBrand, selectedGroup, selectedType]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const allProducts = catalogProducts;

  const availableBrands = useMemo(() => {
    const set = new Set<string>();
    set.add('GROHE');
    set.add('American Standard');
    set.add('Astral');
    allProducts.forEach(p => { 
      if (p.brand) set.add(p.brand); 
    });
    return Array.from(set).sort();
  }, [allProducts]);

  const availableGroups = useMemo(() => {
    const set = new Set<string>();
    allProducts.forEach(p => { 
      if (selectedBrand === 'ALL' || (p.brand || 'GROHE') === selectedBrand) {
        if (p.designGroup) set.add(p.designGroup); 
      }
    });
    return Array.from(set).sort();
  }, [allProducts, selectedBrand]);

  const availableTypes = useMemo(() => {
    const set = new Set<string>();
    allProducts.forEach(p => { 
      if (selectedBrand === 'ALL' || (p.brand || 'GROHE') === selectedBrand) {
        const t = p.productTypeGroup || p.productType;
        if (t) set.add(t); 
      }
    });
    return Array.from(set).sort();
  }, [allProducts, selectedBrand]);

  const filteredProducts = useMemo(() => {
    return allProducts.filter(p => {
      if (selectedBrand !== 'ALL' && (p.brand || 'GROHE') !== selectedBrand) return false;
      if (selectedGroup !== 'ALL' && p.designGroup !== selectedGroup) return false;
      if (selectedType !== 'ALL' && p.productTypeGroup !== selectedType && p.productType !== selectedType) return false;
      if (!debouncedSearchTerm.trim()) return true;

      return searchMatchProduct(p, debouncedSearchTerm);
    });
  }, [allProducts, selectedBrand, selectedGroup, selectedType, debouncedSearchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedProducts = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredProducts.slice(start, start + PAGE_SIZE);
  }, [filteredProducts, safePage]);

  if (!isOpen) return null;


  const handleAdd = (product: GroheProduct) => {
    onAddItem(product, 1, targetSectionId);
    setAddedSkus(prev => new Set(prev).add(product.skuCode));
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsSyncing(true);
      setImportCountMsg(`Reading spreadsheet "${file.name}"...`);
      const { products, count, errors } = await parseProductFile(file);
      if (count > 0) {
        setImportCountMsg(`Syncing ${count} products to Cloud Database...`);
        try {
          const res = await clearAndReimportFirestoreCatalog(products, (saved, total) => {
            setImportCountMsg(`Saving to Cloud: ${saved}/${total} (${Math.round((saved / total) * 100)}%)...`);
          });
          setImportCountMsg(`✅ Saved ${res.count} products to Cloud Database!`);
        } catch (err) {
          const existing = getImportedProducts();
          saveImportedProducts([...products, ...existing]);
          setImportCountMsg(`Imported ${count} products locally`);
        } finally {
          setIsSyncing(false);
          setTimeout(() => setImportCountMsg(null), 5000);
        }
      } else {
        alert(errors.length > 0 ? errors.join('\n') : 'No valid product rows detected in this file.');
        setIsSyncing(false);
      }
    } catch (err: any) {
      console.error('File parse error:', err);
      alert(`Error reading file: ${err.message}`);
      setIsSyncing(false);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSaveToDatabase = async () => {
    if (allProducts.length === 0) return;
    setIsSyncing(true);
    setImportCountMsg(`Preparing ${allProducts.length} products...`);
    try {
      const res = await syncProductsToFirestore(allProducts, (saved, total) => {
        setImportCountMsg(`Saving to Cloud: ${saved}/${total} (${Math.round((saved / total) * 100)}%)...`);
      });
      setImportCountMsg(`✅ Synced ${res.count} products to Cloud Database!`);
    } catch (e: any) {
      setImportCountMsg(`Sync failed: ${e.message}`);
    } finally {
      setIsSyncing(false);
      setTimeout(() => setImportCountMsg(null), 5000);
    }
  };

  const currentSectionName = sections.find(s => s.id === targetSectionId)?.name || 'Active Bathroom';

  return (
    <div className="fixed inset-0 z-50 bg-[#1C1B1A]/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-hidden">
      <div className="bg-white rounded-xl w-full max-w-5xl h-[85vh] flex flex-col shadow-xl border border-[#E7E5E2] overflow-hidden">
        
        {/* Hidden File Input for Excel/CSV */}
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileUpload}
          accept=".xlsx,.xls,.csv,.txt,.tsv"
          className="hidden"
        />

        {/* Modal Header */}
        <div className="p-4 sm:p-5 bg-[#1E3A5F] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#162D4A]">
          <div>
            <div className="flex items-center space-x-2">
              <span className="bg-white/15 text-white text-[10px] font-mono font-medium px-2 py-0.5 rounded">
                {selectedBrand !== 'ALL' ? selectedBrand.toUpperCase() : 'PRODUCT'} CATALOG ({filteredProducts.length} of {allProducts.length} ITEMS)
              </span>
              {importCountMsg && (
                <span className="bg-[#3F7D58] text-white text-[10px] font-mono px-2 py-0.5 rounded animate-pulse">
                  {importCountMsg}
                </span>
              )}
            </div>
            <h2 className="text-base sm:text-lg font-serif font-bold text-white mt-1">
              Explore {selectedBrand !== 'ALL' ? selectedBrand : 'Showroom'} Product Range
            </h2>
            <p className="text-xs text-white/70">
              Adding fittings directly into: <span className="text-white font-semibold">{currentSectionName}</span>
            </p>
          </div>

          <div className="flex items-center space-x-2">
            {/* Scoped Section Badge */}
            <div className="flex items-center bg-white/10 border border-white/15 rounded-lg px-3 py-1.5 space-x-1.5 text-xs text-white">
              <Bath className="w-3.5 h-3.5 text-white/80 shrink-0" />
              <span className="text-white/70 text-[11px] hidden sm:inline">Adding to:</span>
              <span className="font-semibold text-white max-w-[140px] truncate">{currentSectionName}</span>
            </div>

            <button
              type="button"
              onClick={() => setShowCustomItemModal(true)}
              className="px-3 py-1.5 bg-[#EAF3ED] hover:bg-[#D5E9DC] text-[#1E6B38] border border-[#CBE2D4] rounded-lg text-xs font-bold flex items-center space-x-1 transition-all cursor-pointer"
              title="Add an item that is not present in the catalog database"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Item</span>
            </button>

            <button
              onClick={() => fileInputRef.current?.click()}
              className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white border border-white/15 rounded-lg text-xs font-medium flex items-center space-x-1 transition-all cursor-pointer"
              title="Upload custom Excel (.xlsx) or CSV price list to catalog"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Import Excel / CSV</span>
            </button>

            <button
              onClick={handleSaveToDatabase}
              disabled={isSyncing}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center space-x-1 transition-all cursor-pointer ${
                isSyncing ? 'bg-[#9C7A3C] text-white animate-pulse' : 'bg-white text-[#1E3A5F] hover:bg-[#FAFAF9]'
              }`}
              title="Save entire catalog to Firestore cloud database"
            >
              {isSyncing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isSyncing ? 'Saving...' : 'Save to Cloud'}</span>
            </button>

            <button
              onClick={onClose}
              className="text-white/70 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filters Bar */}
        <div className="p-3 sm:p-4 bg-[#FAFAF9] border-b border-[#E7E5E2] grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-4 relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#9A9792]" />
            <input
              type="text"
              placeholder="Search SKU code, collection, name..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-8.5 pr-3 py-1.5 bg-white border border-[#E7E5E2] rounded-lg text-xs font-medium text-[#1C1B1A] placeholder-[#9A9792] focus:outline-none focus:border-[#1E3A5F]"
            />
          </div>

          <div className="sm:col-span-3">
            <select
              value={selectedBrand}
              onChange={(e) => {
                setSelectedBrand(e.target.value);
                setSelectedGroup('ALL');
                setSelectedType('ALL');
              }}
              className="w-full h-8 px-2 bg-white border border-[#E7E5E2] rounded-lg text-xs font-medium text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] cursor-pointer"
            >
              <option value="ALL">All Brands ({availableBrands.length || 1})</option>
              {availableBrands.map(b => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3">
            <select
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
              className="w-full h-8 px-2 bg-white border border-[#E7E5E2] rounded-lg text-xs font-medium text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] cursor-pointer"
            >
              <option value="ALL">All Collections ({availableGroups.length})</option>
              {availableGroups.map(g => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <select
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              className="w-full h-8 px-2 bg-white border border-[#E7E5E2] rounded-lg text-xs font-medium text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] cursor-pointer"
            >
              <option value="ALL">All Types ({availableTypes.length})</option>
              {availableTypes.map(t => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Product Cards Grid */}
        <div className="flex-1 p-4 sm:p-5 overflow-y-auto bg-[#FAFAF9]">
          {paginatedProducts.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-8 bg-white rounded-xl border border-dashed border-[#E7E5E2]">
              <p className="text-sm font-serif font-bold text-[#1C1B1A]">
                {searchTerm.trim()
                  ? `No catalog items found for "${searchTerm.trim()}"`
                  : 'No catalog items match your filters'}
              </p>
              <p className="text-xs text-[#6B6864] mt-1 max-w-md">
                If this item is not in your database yet, you can add its SKU, description, MRP, and photo directly to {currentSectionName} (and optionally save it to your team catalog).
              </p>
              <button
                type="button"
                onClick={() => setShowCustomItemModal(true)}
                className="mt-4 px-4 py-2 bg-[#1E3A5F] hover:bg-[#162D4A] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {searchTerm.trim()
                    ? `Add "${searchTerm.trim()}" as New Item`
                    : 'Add New / Custom Item'}
                </span>
              </button>
            </div>
          ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {paginatedProducts.map((product) => {
            const offerPrice = Math.round(product.mrp * (1 - defaultDiscount / 100));
            const isAdded = addedSkus.has(product.skuCode);

            return (
              <div 
                key={product.skuCode}
                className="bg-white border border-[#E7E5E2] rounded-xl p-3.5 flex flex-col justify-between hover:border-[#1E3A5F]/40 hover:shadow-xs transition-all group"
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-mono text-xs font-semibold text-[#1E3A5F] bg-[#EBF1F7] px-2 py-0.5 rounded border border-[#D5E2EE]">
                      {product.skuCode}
                    </span>
                    <div className="flex items-center space-x-1 flex-wrap gap-y-0.5 justify-end">
                      {product.brand && (
                        <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded border ${
                          product.brand.toUpperCase().includes('AMERICAN')
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : product.brand.toUpperCase().includes('ASTRAL')
                            ? 'bg-[#EAF3ED] text-[#2E5E42] border-[#CBE2D4]'
                            : product.brand.toUpperCase().includes('GROHE')
                            ? 'bg-blue-50 text-blue-800 border-blue-200'
                            : 'bg-purple-50 text-purple-800 border-purple-200'
                        }`}>
                          {product.brand}
                        </span>
                      )}
                      {product.priceSegment && (
                        <span className="bg-[#FAFAF9] text-[#6B6864] border border-[#E7E5E2] font-mono text-[9px] font-medium px-1.5 py-0.2 rounded" title="Price Segment (Reference only)">
                          {product.priceSegment}
                        </span>
                      )}
                      <span className="text-[10px] text-[#6B6864] bg-[#FAFAF9] px-2 py-0.5 rounded border border-[#E7E5E2]">
                        {product.designGroup}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-start space-x-3 mb-2">
                    <div className="shrink-0 pt-0.5">
                      <ProductPhotoUploader
                        skuCode={product.skuCode}
                        currentImageUrl={product.imageUrl}
                        productMeta={product}
                        size="md"
                        showLabel={false}
                        skipAutoFetchIfNoFlag={true}
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-semibold text-[#1C1B1A] text-xs line-clamp-2 group-hover:text-[#1E3A5F] transition-colors leading-snug">
                        {product.description}
                      </h3>
                      <div className="text-[11px] text-[#6B6864] mt-1 flex items-center justify-between">
                        <span>{product.productType || 'Sanitaryware'}</span>
                        {product.countryOfOrigin && (
                          <span className="text-slate-400 text-[10px]">{product.countryOfOrigin}</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-3 pt-2.5 border-t border-[#E7E5E2] flex items-center justify-between">
                  <div>
                    <div className="text-[10px] text-[#9A9792] font-mono line-through">
                      MRP ₹{formatInrPrice(product.mrp)}
                    </div>
                    <div className="text-xs font-mono font-bold text-[#1C1B1A]">
                      ₹{formatInrPrice(offerPrice)}
                      <span className="text-[10px] text-[#3F7D58] font-medium ml-1">(-{defaultDiscount}%)</span>
                    </div>
                  </div>

                  <button
                    onClick={() => handleAdd(product)}
                    className={`h-7 px-2.5 rounded-lg text-xs font-medium flex items-center space-x-1 transition-all cursor-pointer ${
                      isAdded 
                        ? 'bg-[#3F7D58] text-white' 
                        : 'bg-[#1E3A5F] hover:bg-[#162D4A] text-white shadow-xs'
                    }`}
                  >
                    {isAdded ? (
                      <>
                        <Check className="w-3 h-3" />
                        <span>Added (+1)</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3 h-3" />
                        <span>Add to {currentSectionName.split(' ')[0]}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
          </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-3.5 bg-[#FAFAF9] border-t border-[#E7E5E2] flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-[#6B6864] font-mono">
            {filteredProducts.length > 0
              ? `Showing ${(safePage - 1) * PAGE_SIZE + 1}–${Math.min(safePage * PAGE_SIZE, filteredProducts.length)} of ${filteredProducts.length.toLocaleString('en-IN')} items`
              : '0 matching items'}{' '}
            • Disc: {defaultDiscount}%
          </span>
          <div className="flex items-center gap-2">
            {filteredProducts.length > PAGE_SIZE && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  className="px-2.5 py-1 rounded-lg border border-[#E7E5E2] bg-white hover:bg-[#F5F4F0] disabled:opacity-40 text-xs font-semibold text-[#1C1B1A] cursor-pointer"
                >
                  Prev
                </button>
                <span className="text-[11px] font-mono px-1.5 text-[#6B6864]">
                  {safePage}/{totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  className="px-2.5 py-1 rounded-lg border border-[#E7E5E2] bg-white hover:bg-[#F5F4F0] disabled:opacity-40 text-xs font-semibold text-[#1C1B1A] cursor-pointer"
                >
                  Next
                </button>
              </div>
            )}
            <button
              onClick={onClose}
              className="px-4 py-1.5 bg-[#1E3A5F] hover:bg-[#162D4A] text-white text-xs font-medium rounded-lg shadow-xs transition-all cursor-pointer"
            >
              Done Selecting
            </button>
          </div>
        </div>

      </div>

      <AddCustomItemModal
        isOpen={showCustomItemModal}
        onClose={() => setShowCustomItemModal(false)}
        initialQuery={searchTerm}
        targetSectionName={currentSectionName}
        defaultDiscount={defaultDiscount}
        onAddProduct={(product, quantity, customDiscount) => {
          onAddItem(product, quantity, targetSectionId, customDiscount);
          setAddedSkus(prev => new Set(prev).add(product.skuCode));
        }}
      />
    </div>
  );
};

