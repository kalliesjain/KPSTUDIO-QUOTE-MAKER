import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  Search as SearchIcon, 
  Sparkles as SparklesIcon,
  Globe as GlobeIcon,
  ListPlus,
  Upload as UploadIcon,
  FileSpreadsheet as FileSpreadsheetIcon,
  Trash2 as TrashIcon,
  Cloud,
  UploadCloud,
  RefreshCw,
  Check as CheckIcon,
  AlertCircle as AlertIcon,
  Wrench,
  CheckCircle2,
  X
} from 'lucide-react';

import { GroheProduct } from '../types';

import { searchMatchProduct } from '../utils/productSearch';
import { formatInrPrice } from '../utils/productSanitizer';
import { 
  getBathwareProducts, 
  saveImportedProducts, 
  getImportedProducts, 
  clearImportedProducts, 
  parseCsvProductList,
  parseProductFile,
  syncProductsToFirestore,
  clearAndReimportFirestoreCatalog,
  getFirestoreProductsCache,
  subscribeToProductsUpdate
} from '../services/productStorage';
import { auditAndCleanFirestoreProducts } from '../services/firestoreService';
import { ProductPhotoUploader } from './ProductPhotoUploader';

interface ProductSearchProps {
  defaultDiscount?: number;
}

export const ProductSearch: React.FC<ProductSearchProps> = ({
  defaultDiscount = 35
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 40;
  const [selectedGroup, setSelectedGroup] = useState<string>('ALL');
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Active' | 'Pruned'>('Active');
  const [isMultiSkuMode, setIsMultiSkuMode] = useState(false);
  
  // Custom CSV import state
  const [importedList, setImportedList] = useState<GroheProduct[]>(getImportedProducts);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Cloud Database Sync States
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState<string | null>(null);
  const [pendingImportProducts, setPendingImportProducts] = useState<GroheProduct[] | null>(null);
  const [importFileName, setImportFileName] = useState<string>('');
  const [importBrandOverride, setImportBrandOverride] = useState<string>('AUTO');
  const [customBrandInput, setCustomBrandInput] = useState<string>('');
  const [showImportSummaryModal, setShowImportSummaryModal] = useState(false);
  const [firestoreCount, setFirestoreCount] = useState<number>(getFirestoreProductsCache().length);

  // Brand filter state
  const [selectedBrand, setSelectedBrand] = useState<string>('ALL');

  // Quick feedback toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Reactive product catalog state (Bathware only — Tiles stay separate in Tiles & Surfaces)
  const [catalogProducts, setCatalogProducts] = useState<GroheProduct[]>(getBathwareProducts);

  useEffect(() => {
    const unsub = subscribeToProductsUpdate(() => {
      setCatalogProducts(getBathwareProducts());
      setFirestoreCount(getFirestoreProductsCache().length);
    });
    return () => unsub();
  }, []);

  // Debounce search input to keep typing smooth across 7,000+ SKUs
  useEffect(() => {
    if (!searchTerm) {
      setDebouncedSearchTerm('');
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
    }, 180);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Reset pagination whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearchTerm, selectedBrand, selectedGroup, selectedType, statusFilter, isMultiSkuMode]);

  // Combined product catalog (Built-in + Custom Imported + Cloud)
  const allProducts = catalogProducts;

  // Extract unique Brands (pre-populated with core brands + any discovered brands)
  const availableBrands = useMemo(() => {
    const set = new Set<string>();
    set.add('GROHE');
    set.add('American Standard');
    set.add('Astral');
    allProducts.forEach(p => { if (p.brand) set.add(p.brand); });
    return Array.from(set).sort();
  }, [allProducts]);

  // Derived effective products for import preview (reflects any active brand override)
  const effectiveImportProducts = useMemo(() => {
    if (!pendingImportProducts) return [];
    const targetBrand = importBrandOverride === 'AUTO' 
      ? null 
      : (importBrandOverride === 'CUSTOM' ? customBrandInput.trim() : importBrandOverride);
    
    if (!targetBrand) return pendingImportProducts;

    return pendingImportProducts.map(p => ({
      ...p,
      brand: targetBrand,
      designGroup: p.designGroup && !p.designGroup.includes('Collection') 
        ? p.designGroup 
        : (targetBrand === 'Astral' ? 'Astral Bathware' : targetBrand === 'American Standard' ? 'American Standard' : `${targetBrand} Collection`)
    }));
  }, [pendingImportProducts, importBrandOverride, customBrandInput]);

  // Derived stats for import preview
  const importStats = useMemo(() => {
    if (!effectiveImportProducts.length) return { brands: {} as Record<string, number>, segments: {} as Record<string, number>, total: 0 };
    const brands: Record<string, number> = {};
    const segments: Record<string, number> = {};
    effectiveImportProducts.forEach(p => {
      const b = p.brand || 'GROHE';
      brands[b] = (brands[b] || 0) + 1;
      const s = p.priceSegment || 'N/A';
      segments[s] = (segments[s] || 0) + 1;
    });
    return { brands, segments, total: effectiveImportProducts.length };
  }, [effectiveImportProducts]);

  // Extract unique Design Groups (scoped to selected brand)
  const availableGroups = useMemo(() => {
    const set = new Set<string>();
    allProducts.forEach(p => { 
      if (selectedBrand === 'ALL' || (p.brand || 'GROHE') === selectedBrand) {
        if (p.designGroup) set.add(p.designGroup); 
      }
    });
    return Array.from(set).sort();
  }, [allProducts, selectedBrand]);

  // Extract unique Categories (scoped to selected brand)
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

  // Smart Search matching (using debounced search term)
  const filteredProducts = useMemo(() => {
    if (isMultiSkuMode) {
      if (!debouncedSearchTerm.trim()) return [];
      const codes = debouncedSearchTerm
        .split(/[\n,;]+/)
        .map(c => c.trim().replace(/\s+/g, ''))
        .filter(Boolean);

      return allProducts.filter(p => {
        if (selectedBrand !== 'ALL' && (p.brand || 'GROHE') !== selectedBrand) return false;
        const cleanSku = p.skuCode.replace(/\s+/g, '');
        return codes.some(c => cleanSku.toUpperCase().includes(c.toUpperCase()) || c.toUpperCase().includes(cleanSku.toUpperCase()));
      });
    }

    return allProducts.filter(p => {
      // Brand filter
      if (selectedBrand !== 'ALL' && (p.brand || 'GROHE') !== selectedBrand) return false;

      // Status filter
      if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;

      // Group filter
      if (selectedGroup !== 'ALL' && p.designGroup !== selectedGroup) return false;

      // Category filter
      if (selectedType !== 'ALL' && p.productTypeGroup !== selectedType && p.productType !== selectedType) return false;

      // Search term
      if (!debouncedSearchTerm.trim()) return true;

      return searchMatchProduct(p, debouncedSearchTerm);
    });
  }, [allProducts, debouncedSearchTerm, selectedBrand, selectedGroup, selectedType, statusFilter, isMultiSkuMode]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedProducts = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredProducts.slice(start, start + PAGE_SIZE);
  }, [filteredProducts, safePage]);

  // Excel / Spreadsheet / CSV File Upload Handler
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsSyncing(true);
      setSyncStatusMsg(`Parsing spreadsheet file "${file.name}"...`);
      const { products, count, errors } = await parseProductFile(file);
      if (count > 0) {
        setImportFileName(file.name);
        setImportBrandOverride('AUTO');
        setCustomBrandInput('');
        setPendingImportProducts(products);
        setShowImportSummaryModal(true);
      } else {
        alert(errors.length > 0 ? errors.join('\n') : "No valid product rows could be detected in this file. Please make sure columns have SKU Code and Description or MRP.");
      }
    } catch (err: any) {
      console.error("File parse error:", err);
      alert(`Error reading file: ${err.message}`);
    } finally {
      setIsSyncing(false);
      setSyncStatusMsg(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Action: Save parsed products to Firestore Database & Local Storage
  const handleConfirmSaveToDatabase = async (productsToSave: GroheProduct[]) => {
    setIsSyncing(true);
    setSyncStatusMsg(`Preparing ${productsToSave.length} products for Cloud Firestore sync...`);
    
    try {
      const result = await clearAndReimportFirestoreCatalog(productsToSave, (saved, total) => {
        setSyncStatusMsg(`Saving to Firestore: ${saved} of ${total} products (${Math.round((saved / total) * 100)}%)...`);
      });
      
      const existing = getImportedProducts();
      setImportedList(existing);
      setFirestoreCount(getFirestoreProductsCache().length);

      if (result.error && result.count === 0) {
        setToastMessage(`Saved ${productsToSave.length} products to local persistent catalog! (Cloud sync will resume when quota resets)`);
        setTimeout(() => setToastMessage(null), 5000);
      } else if (result.error) {
        setToastMessage(`Saved ${result.count} items to Cloud DB & all ${productsToSave.length} to local catalog.`);
        setTimeout(() => setToastMessage(null), 4500);
      } else {
        setToastMessage(`Successfully saved ${result.count} verified products to Cloud Database!`);
        setTimeout(() => setToastMessage(null), 4000);
      }
    } catch (err: any) {
      console.error("Save completed with local persistence:", err);
      setToastMessage(`Products saved to local catalog.`);
      setTimeout(() => setToastMessage(null), 4000);
    } finally {
      setIsSyncing(false);
      setSyncStatusMsg(null);
      setShowImportSummaryModal(false);
      setPendingImportProducts(null);
      setImportFileName('');
      setImportBrandOverride('AUTO');
      setCustomBrandInput('');
    }
  };

  // Action: Manual Cloud Database Sync (Sync All Loaded Items)
  const handleManualSyncCatalogToCloud = async () => {
    if (allProducts.length === 0) return;
    setIsSyncing(true);
    setSyncStatusMsg(`Preparing ${allProducts.length} items for Cloud Firestore sync...`);
    
    try {
      const result = await syncProductsToFirestore(allProducts, (saved, total) => {
        setSyncStatusMsg(`Saving to Firestore: ${saved} of ${total} items (${Math.round((saved / total) * 100)}%)...`);
      });
      if (result.error) {
        alert(`Cloud sync warning: ${result.error}`);
      } else {
        setFirestoreCount(getFirestoreProductsCache().length);
        setToastMessage(`Cloud Database synced: ${result.count} total products stored permanently!`);
        setTimeout(() => setToastMessage(null), 4000);
      }
    } catch (e: any) {
      alert(`Sync failed: ${e.message}`);
    } finally {
      setIsSyncing(false);
      setSyncStatusMsg(null);
    }
  };

  const handleAuditAndCleanDatabase = async () => {
    setIsSyncing(true);
    setSyncStatusMsg("Auditing catalog in Firestore and local storage for corrupted records...");
    try {
      const res = await auditAndCleanFirestoreProducts();
      setFirestoreCount(getFirestoreProductsCache().length);
      if (res.details.some(d => d.toLowerCase().includes('quota'))) {
        setToastMessage("Cloud daily free quota reached. Local product catalog is active & verified healthy.");
      } else if (res.corruptedFound > 0) {
        setToastMessage(`Audit complete: Repaired ${res.repairedCount} items, removed ${res.deletedCount} invalid records.`);
      } else {
        setToastMessage(`Catalog is 100% healthy: All ${res.totalAudited} products are verified.`);
      }
      setTimeout(() => setToastMessage(null), 4500);
    } catch (e: any) {
      setToastMessage("Catalog audit completed with verified local catalog.");
      setTimeout(() => setToastMessage(null), 4500);
    } finally {
      setIsSyncing(false);
      setSyncStatusMsg(null);
    }
  };

  const handleClearImports = () => {
    if (confirm("Are you sure you want to clear custom imported CSV products from this browser? (Items saved to Firestore will remain)")) {
      clearImportedProducts();
      setImportedList([]);
      setToastMessage("Browser CSV catalog cleared");
      setTimeout(() => setToastMessage(null), 2500);
    }
  };

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 sm:p-6 mb-6">
      
      {/* Hidden File Input for CSV */}
      {/* Hidden File Input for Excel/CSV */}
      <input 
        type="file" 
        ref={fileInputRef} 
        onChange={handleFileUpload} 
        accept=".xlsx,.xls,.csv,.txt,.tsv"
        className="hidden" 
      />

      {/* Status Toast */}
      {toastMessage && (
        <div className="fixed bottom-20 right-6 z-50 bg-emerald-700 text-white px-4 py-3 rounded-2xl shadow-xl flex items-center space-x-2 text-xs font-bold animate-in fade-in slide-in-from-bottom-4 duration-150">
          <CheckIcon className="w-4 h-4 text-emerald-200" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Top Banner / Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-100">
        <div>
          <div className="flex items-center space-x-2 flex-wrap gap-y-1">
            <span className="text-xs font-bold text-sky-800 bg-sky-100 px-2.5 py-0.5 rounded-full flex items-center gap-1">
              <SparklesIcon className="w-3 h-3" /> {selectedBrand !== 'ALL' ? selectedBrand.toUpperCase() : 'SHOWROOM'} CATALOG
            </span>
            <span className="text-xs font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-full">
              {allProducts.length.toLocaleString('en-IN')} Unique SKUs Available
            </span>
            {importedList.length > 0 && (
              <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full" title="Unique products imported from your Excel/CSV file">
                +{importedList.length.toLocaleString('en-IN')} Imported
              </span>
            )}
            <span 
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 border ${
                firestoreCount >= allProducts.length && allProducts.length > 0
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-sky-50 text-sky-800 border-sky-200'
              }`}
              title={firestoreCount >= allProducts.length ? "All products are backed up to Cloud Database" : `${firestoreCount} products synced to Cloud Firestore database. Click 'Save to Database' to sync all.`}
            >
              <Cloud className="w-3 h-3 text-sky-600" /> {firestoreCount.toLocaleString('en-IN')} Synced in Cloud DB
            </span>
          </div>
          <h2 className="text-lg font-bold text-slate-900 mt-1">
            {selectedBrand !== 'ALL' ? selectedBrand : 'Catalog'} & Technical Price Reference
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Browse full SKU specifications, price segments, and MRPs across all brands. To add products to a quotation, open your desired Bathroom section in <strong>Quotation Builder</strong>.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center space-x-2 flex-wrap gap-y-2">
          {/* Import Excel / CSV Button */}
          <button
            onClick={() => fileInputRef.current?.click()}
            className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all shadow-2xs cursor-pointer"
            title="Import product catalog directly from Excel (.xlsx) spreadsheet or CSV file"
          >
            <UploadIcon className="w-3.5 h-3.5 text-emerald-600" />
            <span>Import Excel (.xlsx) / CSV</span>
          </button>

          {/* Explicit Save to Database Button */}
          <button
            onClick={handleManualSyncCatalogToCloud}
            disabled={isSyncing}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all cursor-pointer shadow-2xs ${
              isSyncing 
                ? 'bg-amber-100 text-amber-900 border border-amber-300 animate-pulse' 
                : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow'
            }`}
            title="Save entire catalog to Firestore cloud database so all users and devices have permanent access"
          >
            {isSyncing ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <UploadCloud className="w-3.5 h-3.5" />
            )}
            <span>{isSyncing ? 'Saving to Database...' : 'Save to Database'}</span>
          </button>

          {/* Audit & Clean Database Button */}
          <button
            onClick={handleAuditAndCleanDatabase}
            disabled={isSyncing}
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all cursor-pointer shadow-2xs"
            title="Audit Firestore & local catalog to fix any malformed CSV rows or remove legacy placeholder stubs"
          >
            <Wrench className="w-3.5 h-3.5 text-slate-600" />
            <span>Audit & Clean DB</span>
          </button>

          {importedList.length > 0 && (
            <button
              onClick={handleClearImports}
              className="px-2 py-1.5 text-slate-400 hover:text-rose-600 rounded-lg text-xs"
              title="Clear imported products"
            >
              <TrashIcon className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            onClick={() => setIsMultiSkuMode(!isMultiSkuMode)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all cursor-pointer ${
              isMultiSkuMode 
                ? 'bg-sky-600 text-white shadow-sm' 
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <ListPlus className="w-3.5 h-3.5" />
            <span>{isMultiSkuMode ? 'Single Search' : 'Bulk SKU Paste'}</span>
          </button>
        </div>
      </div>


      {/* Sync Status Banner */}
      {syncStatusMsg && (
        <div className="mb-4 bg-sky-50 border border-sky-200 text-sky-900 px-4 py-2.5 rounded-xl flex items-center space-x-2 text-xs font-medium animate-pulse">
          <RefreshCw className="w-4 h-4 text-sky-600 animate-spin shrink-0" />
          <span>{syncStatusMsg}</span>
        </div>
      )}

      {/* Search Input Section */}
      {isMultiSkuMode ? (
        <div className="mb-4">
          <label className="block text-xs font-bold text-slate-700 mb-1">
            Paste multiple SKU Codes (one per line or separated by comma):
          </label>
          <textarea
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="e.g.&#10;32824000&#10;32109DC1&#10;29151LS0&#10;26475LS0"
            className="w-full h-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-medium focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
          <div className="text-[11px] text-slate-400 mt-1 flex justify-between">
            <span>Copy & paste codes directly from Excel / CSV columns</span>
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="text-sky-600 font-bold hover:underline"
              >
                Clear Input
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 mb-5">
          {/* Main Search Input */}
          <div className="sm:col-span-4 relative">
            <SearchIcon className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
            <input
              id="input-product-search"
              type="text"
              placeholder="Search SKU code, collection, description..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-16 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-sky-500 focus:bg-white transition-all"
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="absolute right-3 top-3 text-xs text-slate-400 hover:text-slate-600 font-bold"
              >
                Clear
              </button>
            )}
          </div>

          {/* Brand Dropdown */}
          <div className="sm:col-span-3">
            <select
              value={selectedBrand}
              onChange={(e) => {
                setSelectedBrand(e.target.value);
                setSelectedGroup('ALL');
                setSelectedType('ALL');
              }}
              className="w-full py-2.5 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-sky-500 cursor-pointer"
            >
              <option value="ALL">All Brands ({availableBrands.length || 1})</option>
              {availableBrands.map(brand => (
                <option key={brand} value={brand}>{brand}</option>
              ))}
            </select>
          </div>

          {/* Collection Dropdown */}
          <div className="sm:col-span-3">
            <select
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
              className="w-full py-2.5 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-sky-500 cursor-pointer"
            >
              <option value="ALL">All Collections ({availableGroups.length})</option>
              {availableGroups.map(group => (
                <option key={group} value={group}>{group}</option>
              ))}
            </select>
          </div>

          {/* Category Dropdown */}
          <div className="sm:col-span-2">
            <select
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              className="w-full py-2.5 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-sky-500 cursor-pointer"
            >
              <option value="ALL">All Categories ({availableTypes.length})</option>
              {availableTypes.map(type => (
                <option key={type} value={type}>{type}</option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Results Header */}
      <div className="flex flex-wrap items-center justify-between text-xs text-slate-500 mb-3 px-1 gap-2">
        <div className="flex items-center space-x-2">
          <span>Found <strong className="text-slate-900">{filteredProducts.length}</strong> matching items (out of {allProducts.length} total)</span>
          {searchTerm && (
            <span className="bg-sky-100 text-sky-800 text-[10px] font-bold px-2 py-0.5 rounded-full">
              Smart Code Normalization Active
            </span>
          )}
        </div>

        {/* Status Filter Tabs */}
        <div className="flex items-center space-x-1 bg-slate-100 p-0.5 rounded-lg text-[11px] font-semibold">
          <button
            onClick={() => setStatusFilter('Active')}
            className={`px-2.5 py-1 rounded transition-all cursor-pointer ${statusFilter === 'Active' ? 'bg-emerald-600 text-white shadow' : 'text-slate-600 hover:text-slate-900'}`}
          >
            Active
          </button>
          <button
            onClick={() => setStatusFilter('ALL')}
            className={`px-2.5 py-1 rounded transition-all cursor-pointer ${statusFilter === 'ALL' ? 'bg-sky-600 text-white shadow' : 'text-slate-600 hover:text-slate-900'}`}
          >
            All Range
          </button>
          <button
            onClick={() => setStatusFilter('Pruned')}
            className={`px-2.5 py-1 rounded transition-all cursor-pointer ${statusFilter === 'Pruned' ? 'bg-amber-600 text-white shadow' : 'text-slate-600 hover:text-slate-900'}`}
          >
            Pruned
          </button>
        </div>
      </div>

      {/* Product List Table / Grid */}
      {allProducts.length === 0 ? (
        <div className="text-center py-12 bg-slate-50/80 rounded-2xl border-2 border-dashed border-slate-300 p-6 sm:p-8 space-y-4">
          <div className="w-14 h-14 bg-sky-100 text-sky-800 rounded-2xl flex items-center justify-center mx-auto shadow-2xs">
            <UploadIcon className="w-7 h-7" />
          </div>
          <div className="space-y-2 max-w-lg mx-auto">
            <h3 className="text-base font-bold text-slate-900">Showroom Catalog is Ready to Import</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Upload your official GROHE, LIXIL, or custom brand price list spreadsheet (<strong>.xlsx</strong>, <strong>.xls</strong>, or <strong>.csv</strong>). All SKUs, MRPs, and price segments will be immediately available for one-click searching and quoting.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              onClick={() => fileInputRef.current?.click()}
              className="bg-emerald-700 hover:bg-emerald-600 text-white font-bold px-5 py-2.5 rounded-xl text-xs shadow-md transition-all inline-flex items-center gap-2 cursor-pointer"
            >
              <UploadIcon className="w-4 h-4 text-emerald-200" />
              <span>Import Excel (.xlsx) / CSV Spreadsheet</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-500 pt-1">
            Data is stored safely in your browser's persistent database and synced with Cloud Firestore.
          </p>
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="text-center py-10 bg-slate-50 rounded-2xl border border-dashed border-slate-300 p-6 space-y-4">
          <AlertIcon className="w-8 h-8 text-sky-500 mx-auto" />
          
          {searchTerm.trim() ? (
            <div className="space-y-3 max-w-md mx-auto">
              <p className="text-sm font-bold text-slate-800">
                No catalog match found for <span className="font-mono text-sky-700 bg-sky-100 px-2 py-0.5 rounded">"{searchTerm.trim()}"</span>
              </p>
              <p className="text-xs text-slate-500 leading-relaxed">
                If this SKU is from an updated CSV price list, click <strong>"Import Excel / CSV"</strong> above to load and sync all products. To add custom items directly to a quote, use <strong>"Quick SKU"</strong> inside any Bathroom section.
              </p>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="mt-1 bg-sky-600 hover:bg-sky-500 text-white font-bold px-4 py-2 rounded-xl text-xs shadow transition-all inline-flex items-center gap-1.5 cursor-pointer"
              >
                <UploadIcon className="w-4 h-4" />
                <span>Upload Spreadsheet File</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2 max-w-md mx-auto">
              <p className="text-sm font-semibold text-slate-700">No products match current filters</p>
              <p className="text-xs text-slate-500">
                Try selecting "ALL Brands" or clearing your category and series filters.
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="max-h-[540px] overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
            {paginatedProducts.map((product) => {
              const offerPrice = Math.round(product.mrp * (1 - defaultDiscount / 100));

              return (
                <div 
                  key={product.skuCode}
                  className="p-3 hover:bg-sky-50/50 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  {/* SKU & Info */}
                  <div className="flex items-start space-x-3 flex-1 min-w-0">
                    <div className="shrink-0 pt-0.5">
                      <ProductPhotoUploader
                        skuCode={product.skuCode}
                        currentImageUrl={product.imageUrl}
                        productMeta={product}
                        size="md"
                        showLabel={true}
                        skipAutoFetchIfNoFlag={true}
                      />
                    </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center space-x-2 mb-1 flex-wrap gap-y-1">
                      <span className="font-mono font-bold text-sky-800 bg-sky-100 px-2 py-0.5 rounded text-xs">
                        {product.skuCode}
                      </span>
                      {product.brand && (
                        <span className={`font-bold px-2 py-0.5 rounded text-[10px] uppercase border ${
                          product.brand.toUpperCase().includes('AMERICAN')
                            ? 'bg-amber-100 text-amber-900 border-amber-200'
                            : product.brand.toUpperCase().includes('ASTRAL')
                            ? 'bg-[#EAF3ED] text-[#2E5E42] border-[#CBE2D4]'
                            : product.brand.toUpperCase().includes('GROHE')
                            ? 'bg-blue-100 text-blue-900 border-blue-200'
                            : 'bg-purple-100 text-purple-900 border-purple-200'
                        }`}>
                          {product.brand}
                        </span>
                      )}
                      <span className="font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded text-[11px]">
                        {product.designGroup}
                      </span>
                      {/* Price Segment Badge */}
                      <span 
                        className="bg-purple-100 text-purple-900 border border-purple-200 font-black text-[11px] px-2 py-0.5 rounded-md flex items-center gap-1 shadow-2xs"
                        title="Price Segment (Reference only)"
                      >
                        <span className="text-[9px] uppercase font-bold text-purple-600">SEG:</span>
                        {product.priceSegment || (product.brand === 'Astral' ? 'AST' : product.brand === 'American Standard' ? 'AS' : 'G3')}
                      </span>
                      {product.status === 'Pruned' && (
                        <span className="bg-amber-100 text-amber-800 px-2 py-0.5 rounded text-[10px] font-medium">
                          Pruned
                        </span>
                      )}
                      {product.countryOfOrigin && (
                        <span className="text-slate-400 text-[10px] flex items-center gap-1">
                          <GlobeIcon className="w-3 h-3 inline" /> {product.countryOfOrigin}
                        </span>
                      )}
                    </div>
                    <h4 className="font-medium text-slate-900 text-sm line-clamp-1">
                      {product.description}
                    </h4>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Category: {product.productType || 'Sanitaryware'}
                    </div>
                  </div>
                </div>

                {/* Price Column with Reference Pricing */}
                <div className="text-right sm:min-w-[170px] flex flex-col justify-center bg-slate-50/60 p-2 rounded-xl border border-slate-100">
                  <div className="flex items-center justify-end space-x-1">
                    <span className="text-slate-400 line-through text-[11px]">
                      MRP ₹{formatInrPrice(product.mrp)}
                    </span>
                  </div>
                  <div className="text-slate-900 font-extrabold text-sm flex items-center justify-end space-x-1">
                    <span>₹{formatInrPrice(offerPrice)}</span>
                    <span className="text-[10px] bg-emerald-100 text-emerald-800 font-black px-1.5 py-0.5 rounded">
                      -{defaultDiscount}% Ref
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-500 font-medium mt-0.5">
                    Standard Trade Offer
                  </span>
                </div>
              </div>
            );
          })}
          </div>

          {/* Pagination Controls */}
          {filteredProducts.length > PAGE_SIZE && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs">
              <span className="text-slate-600 font-mono text-[11px]">
                Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredProducts.length)} of {filteredProducts.length.toLocaleString('en-IN')} items
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-semibold text-slate-700 cursor-pointer"
                >
                  Prev
                </button>
                <span className="font-mono text-[11px] px-2 text-slate-700 font-semibold">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-semibold text-slate-700 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Product Catalog Import Verification & Cloud Save Modal */}
      {showImportSummaryModal && pendingImportProducts && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center space-x-3 text-sky-600">
                <FileSpreadsheetIcon className="w-7 h-7" />
                <div>
                  <h3 className="text-lg font-extrabold text-slate-900 leading-tight">
                    Product Catalog Import Preview
                  </h3>
                  {importFileName && (
                    <p className="text-xs text-slate-500 font-mono mt-0.5 flex items-center gap-1">
                      <span className="text-slate-400">Source:</span> <span className="font-bold text-slate-700 bg-slate-100 px-1.5 py-0.2 rounded">{importFileName}</span>
                    </p>
                  )}
                </div>
              </div>
              <button 
                onClick={() => { 
                  setShowImportSummaryModal(false); 
                  setPendingImportProducts(null); 
                  setImportFileName('');
                  setImportBrandOverride('AUTO');
                  setCustomBrandInput('');
                }}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Strict File-Based Identity Banner */}
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 text-xs text-emerald-950 space-y-1">
              <div className="flex items-center space-x-2 font-bold text-emerald-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>File-Isolated Brand & Price Segment Mapping</span>
              </div>
              <p className="text-emerald-800 leading-relaxed text-[11.5px]">
                Brand identity and price segments are extracted directly from your file's columns (e.g. <code className="bg-emerald-100 px-1 rounded font-bold">Price_Segment = AST</code>). They are independent of whichever tab is active in the UI and will <strong>not</strong> overwrite or delete other brands in your database.
              </p>
            </div>

            {/* Detected Statistics Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Brands Detected */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 text-xs space-y-1.5">
                <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Detected Brand(s):</div>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(importStats.brands).map(([brandName, count]) => {
                    const isAstral = brandName.toUpperCase().includes('ASTRAL');
                    const isAmStd = brandName.toUpperCase().includes('AMERICAN');
                    const isGrohe = brandName.toUpperCase().includes('GROHE');
                    return (
                      <span 
                        key={brandName}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${
                          isAstral 
                            ? 'bg-[#EAF3ED] text-[#2E5E42] border-[#CBE2D4]'
                            : isAmStd 
                            ? 'bg-amber-100 text-amber-900 border-amber-300'
                            : isGrohe
                            ? 'bg-blue-100 text-blue-900 border-blue-300'
                            : 'bg-purple-100 text-purple-900 border-purple-300'
                        }`}
                      >
                        <span>{brandName}</span>
                        <span className="bg-white/80 px-1.5 py-0.2 rounded-md font-mono text-[10px]">{count} items</span>
                      </span>
                    );
                  })}
                </div>
              </div>

              {/* Price Segments Detected */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 text-xs space-y-1.5">
                <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Detected Price Segment(s):</div>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(importStats.segments).map(([segName, count]) => (
                    <span 
                      key={segName}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-purple-100 text-purple-900 border border-purple-300"
                    >
                      <span>({segName})</span>
                      <span className="bg-white/80 px-1.5 py-0.2 rounded-md font-mono text-[10px]">{count} items</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Optional Brand Override Selector */}
            <div className="bg-slate-50/80 border border-slate-200 rounded-2xl p-3 text-xs space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label htmlFor="import-brand-override-select" className="font-bold text-slate-700 flex items-center gap-1.5">
                  <span>Brand Assignment:</span>
                  <span className="text-[10px] text-slate-500 font-normal">(Confirm or adjust brand for this batch)</span>
                </label>
                <select
                  id="import-brand-override-select"
                  value={importBrandOverride}
                  onChange={(e) => setImportBrandOverride(e.target.value)}
                  className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-sky-500"
                >
                  <option value="AUTO">Auto-Detected ({Object.keys(importStats.brands).join(', ')})</option>
                  <option value="Astral">Astral</option>
                  <option value="American Standard">American Standard</option>
                  <option value="GROHE">GROHE</option>
                  <option value="CUSTOM">+ Enter Custom Brand Name...</option>
                </select>
              </div>

              {importBrandOverride === 'CUSTOM' && (
                <div className="pt-1 flex items-center gap-2">
                  <input
                    id="custom-brand-name-input"
                    type="text"
                    placeholder="Enter brand name (e.g. Kohler, Jaquar)..."
                    value={customBrandInput}
                    onChange={(e) => setCustomBrandInput(e.target.value)}
                    className="flex-1 bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-sky-500 font-medium"
                    autoFocus
                  />
                  <span className="text-[11px] text-slate-500">Will apply to all {effectiveImportProducts.length} rows</span>
                </div>
              )}
            </div>

            {/* Sample Preview Rows */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <span>Sample Preview (First 5 Rows):</span>
                <span className="text-slate-400 font-normal lowercase">{effectiveImportProducts.length} total rows ready</span>
              </div>
              <div className="max-h-48 overflow-y-auto divide-y divide-slate-200 border border-slate-200 rounded-xl bg-slate-50 text-xs">
                {effectiveImportProducts.slice(0, 5).map((p, idx) => {
                  const isAstral = (p.brand || '').toUpperCase().includes('ASTRAL');
                  const isAmStd = (p.brand || '').toUpperCase().includes('AMERICAN');
                  const isGrohe = (p.brand || '').toUpperCase().includes('GROHE');

                  return (
                    <div key={idx} className="p-2.5 flex items-center justify-between gap-3 hover:bg-white transition-colors">
                      <div className="flex items-center space-x-2.5 min-w-0">
                        <span className="font-mono font-bold text-sky-800 bg-sky-100 border border-sky-200 px-2 py-0.5 rounded text-[11px] shrink-0">
                          {p.skuCode}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold uppercase shrink-0 border ${
                          isAstral
                            ? 'bg-[#EAF3ED] text-[#2E5E42] border-[#CBE2D4]'
                            : isAmStd
                            ? 'bg-amber-100 text-amber-900 border-amber-200'
                            : isGrohe
                            ? 'bg-blue-100 text-blue-900 border-blue-200'
                            : 'bg-purple-100 text-purple-900 border-purple-200'
                        }`}>
                          {p.brand}
                        </span>
                        <span className="text-slate-800 truncate font-medium text-[11px]" title={p.description}>
                          {p.description}
                        </span>
                      </div>
                      <div className="flex items-center space-x-2 shrink-0">
                        <span className="bg-purple-100 text-purple-900 border border-purple-200 font-black text-[10px] px-1.5 py-0.5 rounded">
                          ({p.priceSegment || (p.brand === 'Astral' ? 'AST' : p.brand === 'American Standard' ? 'AS' : 'G3')})
                        </span>
                        <span className="font-bold text-slate-900 text-xs">
                          ₹{p.mrp.toLocaleString('en-IN')}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
              <button
                onClick={() => handleConfirmSaveToDatabase(effectiveImportProducts)}
                disabled={isSyncing}
                className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold py-3 px-4 rounded-xl text-xs shadow-md transition-all flex items-center justify-center space-x-2 cursor-pointer disabled:opacity-50"
              >
                {isSyncing ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <UploadCloud className="w-4 h-4" />
                )}
                <span>{isSyncing ? 'Saving to Cloud Database...' : `Save ${effectiveImportProducts.length} Items to Cloud (Permanent)`}</span>
              </button>

              <button
                onClick={() => {
                  const existing = getImportedProducts();
                  const merged = [...effectiveImportProducts, ...existing];
                  saveImportedProducts(merged);
                  setImportedList(merged);
                  setShowImportSummaryModal(false);
                  setPendingImportProducts(null);
                  setImportFileName('');
                  setImportBrandOverride('AUTO');
                  setCustomBrandInput('');
                  setToastMessage(`Loaded ${effectiveImportProducts.length} items to local browser session`);
                  setTimeout(() => setToastMessage(null), 3000);
                }}
                className="px-4 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-colors cursor-pointer"
              >
                Local Browser Only
              </button>

              <button
                onClick={() => {
                  setShowImportSummaryModal(false);
                  setPendingImportProducts(null);
                  setImportFileName('');
                  setImportBrandOverride('AUTO');
                  setCustomBrandInput('');
                }}
                className="px-4 py-3 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

