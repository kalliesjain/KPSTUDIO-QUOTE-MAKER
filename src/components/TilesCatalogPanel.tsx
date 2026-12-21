import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Search,
  Upload,
  Plus,
  Check,
  Layers,
  Tag,
  Image as ImageIcon,
  RefreshCw,
  X,
  Clipboard
} from 'lucide-react';
import { TileProduct, TilePricingUnit } from '../types';
import {
  getCachedTileProducts,
  parseTileSpreadsheetFile,
  upsertTileProducts,
  subscribeToTileProducts,
  sharedProductToTileProduct
} from '../services/tileProductsService';
import { getSharedProductsForTiles, subscribeToProductsUpdate } from '../services/productStorage';
import { uploadTileImageToStorage } from '../services/productPhotoService';
import {
  DEFAULT_TILE_BRANDS,
  TILE_FINISH_OPTIONS,
  TILE_SIZE_PRESETS,
  inferSqftPerBoxFromSize
} from '../utils/tilePresets';

interface TilesCatalogPanelProps {
  onSelectTile?: (tile: TileProduct) => void;
  isModal?: boolean;
  onClose?: () => void;
}

export const TilesCatalogPanel: React.FC<TilesCatalogPanelProps> = ({
  onSelectTile,
  isModal = false,
  onClose
}) => {
  const [tilesOnly, setTilesOnly] = useState<TileProduct[]>(getCachedTileProducts);
  const [sharedTiles, setSharedTiles] = useState<TileProduct[]>(() =>
    getSharedProductsForTiles().map(sharedProductToTileProduct)
  );
  const tilesProducts = useMemo(() => {
    const map = new Map<string, TileProduct>();
    tilesOnly.forEach(t => map.set(t.skuCode, t));
    sharedTiles.forEach(s => {
      if (!map.has(s.skuCode)) map.set(s.skuCode, s);
    });
    return Array.from(map.values());
  }, [tilesOnly, sharedTiles]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedBrand, setSelectedBrand] = useState<string>('ALL');
  const [selectedSize, setSelectedSize] = useState<string>('ALL');
  const [selectedFinish, setSelectedFinish] = useState<string>('ALL');
  const [visibleCount, setVisibleCount] = useState<number>(60);
  const [importBrand, setImportBrand] = useState<string>('QUTONE');
  const [isSyncing, setIsSyncing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [addedSkus, setAddedSkus] = useState<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Quick Add SKU State
  const [newBrand, setNewBrand] = useState('QUTONE');
  const [newSku, setNewSku] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newFinish, setNewFinish] = useState('POLISH');
  const [newSize, setNewSize] = useState('1200*2400');
  const [newUnit, setNewUnit] = useState<TilePricingUnit>('sqft');
  const [newSqftPerBox, setNewSqftPerBox] = useState<number>(32);
  const [newMrp, setNewMrp] = useState<string>('');
  const [newOfferDp, setNewOfferDp] = useState<string>('');
  const [newImageUrl, setNewImageUrl] = useState<string>('');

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

  const availableBrands = useMemo(() => {
    const set = new Set<string>(DEFAULT_TILE_BRANDS);
    tilesProducts.forEach(p => {
      if (p.brand) set.add(p.brand.toUpperCase());
    });
    return Array.from(set);
  }, [tilesProducts]);

  const availableSizes = useMemo(() => {
    const set = new Set<string>();
    tilesProducts.forEach(p => {
      if (p.size) set.add(p.size.toUpperCase());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [tilesProducts]);

  const availableFinishes = useMemo(() => {
    const set = new Set<string>(TILE_FINISH_OPTIONS);
    tilesProducts.forEach(p => {
      if (p.finish) set.add(p.finish.toUpperCase());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [tilesProducts]);

  useEffect(() => {
    setVisibleCount(60);
  }, [searchTerm, selectedBrand, selectedSize, selectedFinish]);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return tilesProducts.filter(p => {
      if (selectedBrand !== 'ALL' && (p.brand || '').toUpperCase() !== selectedBrand) return false;
      if (selectedSize !== 'ALL' && (p.size || '').toUpperCase() !== selectedSize) return false;
      if (selectedFinish !== 'ALL' && (p.finish || '').toUpperCase() !== selectedFinish) return false;
      if (!q) return true;
      return (
        p.skuCode.toLowerCase().includes(q) ||
        p.designName.toLowerCase().includes(q) ||
        (p.brand || '').toLowerCase().includes(q) ||
        (p.collection || '').toLowerCase().includes(q) ||
        (p.size || '').toLowerCase().includes(q) ||
        (p.finish || '').toLowerCase().includes(q)
      );
    });
  }, [tilesProducts, searchTerm, selectedBrand, selectedSize, selectedFinish]);

  const showNotice = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 4000);
  };

  const handleImportSpreadsheet = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsSyncing(true);
    try {
      const res = await parseTileSpreadsheetFile(file, importBrand);
      if (res.tiles.length === 0) {
        showNotice(res.errors[0] || 'No valid rows found in spreadsheet.');
        return;
      }
      const syncRes = await upsertTileProducts(res.tiles);
      showNotice(
        syncRes.error
          ? `Imported locally; cloud sync error: ${syncRes.error}`
          : `Imported ${res.tiles.length} Tiles SKUs (${syncRes.count} synced to tile_products).`
      );
    } catch (err: any) {
      showNotice(`Import error: ${err?.message || 'Failed'}`);
    } finally {
      setIsSyncing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const compressImageFile = (file: File | Blob): Promise<string> => {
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
          if (!ctx) {
            resolve(String(reader.result || ''));
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.84));
        };
        img.onerror = reject;
        img.src = String(reader.result || '');
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  const handleSaveNewSku = async (e: React.FormEvent) => {
    e.preventDefault();
    const mspNum = parseFloat(newMrp) || 0;
    const costNum = parseFloat(newOfferDp) || mspNum;
    if (!newSku.trim() && !newDesc.trim()) {
      showNotice('Please enter a Design Code / Name.');
      return;
    }
    const tile: TileProduct = {
      skuCode: newSku.trim() || `${newBrand.slice(0, 3)}-${Date.now().toString().slice(-5)}`,
      brand: newBrand.toUpperCase(),
      collection: '',
      designName: newDesc.trim() || `${newBrand} ${newFinish} ${newSize}`,
      finish: newFinish.toUpperCase(),
      size: newSize,
      sqftPerBox: newUnit === 'sqft' ? newSqftPerBox : 0,
      pricingUnit: newUnit,
      msp: mspNum,
      lendingCost: costNum,
      imageUrl: newImageUrl || undefined,
      status: 'Active'
    };

    setIsSyncing(true);
    try {
      await upsertTileProducts([tile]);
      showNotice(`Saved ${tile.designName} (${tile.brand}) to Tiles Catalog!`);
      if (onSelectTile) {
        onSelectTile(tile);
      }
      setNewSku('');
      setNewDesc('');
      setNewMrp('');
      setNewOfferDp('');
      setNewImageUrl('');
      setShowAddForm(false);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSelectItem = (tile: TileProduct) => {
    if (!onSelectTile) return;
    onSelectTile(tile);
    setAddedSkus(prev => {
      const next = new Set(prev);
      next.add(tile.skuCode);
      return next;
    });
  };

  return (
    <div className={isModal ? 'flex flex-col' : 'space-y-4'}>
      {/* Header — Matched to Bathware ProductCatalogModal Navy Header */}
      <div className={`${isModal ? 'rounded-t-2xl' : 'rounded-xl'} bg-[#1E3A5F] text-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-[#162D4A]`}>
        <div className="min-w-0">
          <span className="bg-white/15 text-white text-[10px] font-mono font-medium px-2 py-0.5 rounded uppercase">
            {selectedBrand !== 'ALL' ? selectedBrand : 'TILES'} CATALOG ({filteredProducts.length} of {tilesProducts.length})
          </span>
          <h2 className="text-base sm:text-lg font-serif font-bold text-white mt-1">
            Explore {selectedBrand !== 'ALL' ? selectedBrand : 'Tiles'} Collection
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={importBrand}
            onChange={e => setImportBrand(e.target.value)}
            className="bg-white/10 text-white border border-white/20 rounded-lg px-2.5 py-1.5 text-xs font-semibold focus:outline-none"
            title="Default Brand when importing Excel/CSV without a Brand column"
          >
            {availableBrands.map(b => (
              <option key={b} value={b} className="text-[#1C1B1A]">Import: {b}</option>
            ))}
          </select>

          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleImportSpreadsheet}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isSyncing}
            className="flex items-center gap-1.5 bg-white/10 hover:bg-white/20 text-white border border-white/15 text-xs font-medium px-3 py-1.5 rounded-lg cursor-pointer disabled:opacity-50"
          >
            {isSyncing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            <span>Import Excel / CSV</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAddForm(v => !v)}
            className="flex items-center gap-1.5 bg-[#EAF3ED] hover:bg-[#D5E9DC] text-[#1E6B38] border border-[#CBE2D4] text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Item</span>
          </button>

          {isModal && onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Close Catalog"
              className="text-white/75 hover:text-white p-1.5 rounded-lg hover:bg-white/10 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Filters & Content Area */}
      <div className={`${isModal ? 'p-4' : 'bg-white rounded-xl border border-[#E7E5E2] p-4 shadow-2xs'} space-y-3`}>
        {statusMsg && (
          <div className="bg-[#EAF3ED] border border-[#CBE2D4] text-[#2E5E42] text-xs font-medium px-3 py-2 rounded-lg">
            {statusMsg}
          </div>
        )}

        {/* Quick Add Form */}
        {showAddForm && (
          <form onSubmit={handleSaveNewSku} className="bg-[#FAFAF9] border border-[#E7E5E2] rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 text-xs">
            <div>
              <label className="block font-semibold text-[#6B6864] mb-1">Brand</label>
              <input
                list="tiles-brand-list"
                value={newBrand}
                onChange={e => setNewBrand(e.target.value.toUpperCase())}
                className="w-full border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-1.5 font-semibold"
                placeholder="e.g. QUTONE / SIMPOLO"
              />
              <datalist id="tiles-brand-list">
                {availableBrands.map(b => <option key={b} value={b} />)}
              </datalist>
            </div>

            <div>
              <label className="block font-semibold text-[#6B6864] mb-1">Design Code / SKU</label>
              <input
                value={newSku}
                onChange={e => setNewSku(e.target.value)}
                className="w-full border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-1.5"
                placeholder="e.g. QUT-CALACATTA-01"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#6B6864] mb-1">Finish / Grade</label>
              <input
                list="tiles-finish-list"
                value={newFinish}
                onChange={e => setNewFinish(e.target.value.toUpperCase())}
                className="w-full border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-1.5"
              />
              <datalist id="tiles-finish-list">
                {TILE_FINISH_OPTIONS.map(f => <option key={f} value={f} />)}
              </datalist>
            </div>

            <div>
              <label className="block font-semibold text-[#6B6864] mb-1">Unit Mode</label>
              <select
                value={newUnit}
                onChange={e => setNewUnit(e.target.value as TilePricingUnit)}
                className="w-full border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-1.5 font-semibold"
              >
                <option value="sqft">Per Sq.Ft (Box Conversion)</option>
                <option value="piece">Per Piece (Kitchen Sink / Unit)</option>
                <option value="bag">Per Bag (Adhesive / Grout)</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-[#6B6864] mb-1">Size</label>
              <input
                list="tiles-size-list"
                value={newSize}
                onChange={e => {
                  const val = e.target.value;
                  setNewSize(val);
                  const inferred = inferSqftPerBoxFromSize(val);
                  if (inferred > 0) setNewSqftPerBox(inferred);
                }}
                className="w-full border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-1.5"
              />
              <datalist id="tiles-size-list">
                {TILE_SIZE_PRESETS.map(p => <option key={p.size} value={p.size} />)}
              </datalist>
            </div>

            {newUnit === 'sqft' && (
              <div>
                <label className="block font-semibold text-[#6B6864] mb-1">Sq.Ft / Box</label>
                <input
                  type="number"
                  step="0.01"
                  value={newSqftPerBox}
                  onChange={e => setNewSqftPerBox(parseFloat(e.target.value) || 0)}
                  className="w-full border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-1.5"
                />
              </div>
            )}

            <div>
              <label className="block font-semibold text-[#6B6864] mb-1">
                MSP / MRP ({newUnit === 'sqft' ? '/Sq.Ft' : newUnit === 'bag' ? '/Bag' : '/Pc'})
              </label>
              <input
                type="number"
                step="0.01"
                value={newMrp}
                onChange={e => setNewMrp(e.target.value)}
                className="w-full border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-1.5"
                placeholder="e.g. 161"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#6B6864] mb-1">Landing Cost (Optional)</label>
              <input
                type="number"
                step="0.01"
                value={newOfferDp}
                onChange={e => setNewOfferDp(e.target.value)}
                className="w-full border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-1.5"
                placeholder="e.g. 140"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold text-[#6B6864] mb-1">Product Description / Design Name</label>
              <input
                value={newDesc}
                onChange={e => setNewDesc(e.target.value)}
                className="w-full border border-[#E7E5E2] bg-white rounded-lg px-2.5 py-1.5"
                placeholder="e.g. Statuario Gold Polish 1200x2400 or Type 3 Adhesive 20Kg"
              />
            </div>

            <div className="sm:col-span-2 flex items-end gap-2">
              <label className="flex-1 border border-dashed border-[#CBD5E1] bg-white rounded-lg px-3 py-1.5 flex items-center justify-between cursor-pointer hover:border-[#1E3A5F]">
                <span className="flex items-center gap-1.5 text-[#6B6864] truncate">
                  <ImageIcon className="w-3.5 h-3.5 text-[#1E3A5F] shrink-0" />
                  {newImageUrl ? 'Tile Image Attached' : 'Upload Swatch Photo (optional)'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async ev => {
                    const f = ev.target.files?.[0];
                    if (!f) return;
                    setIsSyncing(true);
                    try {
                      const url = await uploadTileImageToStorage(f, newSku || newDesc || 'tile_swatch');
                      setNewImageUrl(url);
                      showNotice('Swatch photo uploaded to Supabase Storage!');
                    } catch (err: any) {
                      console.warn('Storage swatch upload fallback:', err);
                      setNewImageUrl(await compressImageFile(f));
                      showNotice('Storage upload unavailable; attached locally.');
                    } finally {
                      setIsSyncing(false);
                    }
                  }}
                />
              </label>
              <button
                type="submit"
                disabled={isSyncing}
                className="bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-semibold px-4 py-1.5 rounded-lg cursor-pointer shrink-0"
              >
                Save to Catalog
              </button>
            </div>
          </form>
        )}

        {/* Search & Brand Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-[#6B6864] absolute left-3 top-2.5" />
            <input
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Search tile design, size (1200*2400), finish, brand, adhesive..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#FAFAF9] border border-[#E7E5E2] rounded-xl focus:outline-none focus:border-[#1E3A5F]"
            />
          </div>

          <select
            value={selectedSize}
            onChange={e => setSelectedSize(e.target.value)}
            className="border border-[#E7E5E2] bg-[#FAFAF9] rounded-xl px-3 py-2 text-xs font-semibold text-[#1C1B1A]"
          >
            <option value="ALL">All Sizes</option>
            {availableSizes.map(s => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>

          <select
            value={selectedFinish}
            onChange={e => setSelectedFinish(e.target.value)}
            className="border border-[#E7E5E2] bg-[#FAFAF9] rounded-xl px-3 py-2 text-xs font-semibold text-[#1C1B1A]"
          >
            <option value="ALL">All Finishes</option>
            {availableFinishes.map(f => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedBrand('ALL')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border ${
              selectedBrand === 'ALL'
                ? 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                : 'bg-[#FAFAF9] text-[#6B6864] border-[#E7E5E2] hover:bg-slate-100'
            }`}
          >
            ALL BRANDS ({tilesProducts.length})
          </button>
          {availableBrands
            .map(b => ({
              brand: b,
              count: tilesProducts.filter(p => (p.brand || '').toUpperCase() === b).length
            }))
            .filter(item => item.count > 0)
            .map(({ brand: b, count }) => (
              <button
                key={b}
                type="button"
                onClick={() => setSelectedBrand(b)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border ${
                  selectedBrand === b
                    ? 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                    : 'bg-[#FAFAF9] text-[#6B6864] border-[#E7E5E2] hover:bg-slate-100'
                }`}
              >
                {b} ({count})
              </button>
            ))}
        </div>
      </div>

      {/* Results Grid */}
      {filteredProducts.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-[#CBD5E1] p-10 text-center space-y-2">
          <Layers className="w-8 h-8 text-[#1E3A5F] mx-auto opacity-60" />
          <h3 className="text-sm font-bold text-[#1C1B1A]">
            {tilesProducts.length === 0 ? 'No Tiles Catalog SKUs Uploaded Yet' : 'No matching tiles found'}
          </h3>
          <p className="text-xs text-[#6B6864] max-w-md mx-auto">
            Upload your Excel/CSV price lists for Qutone, Simpolo, Kajaria, Carysil, or adhesives using
            &nbsp;<strong>Import Tiles Excel / CSV</strong> above — or build quotes directly using quick manual rows &amp; <Clipboard className="w-3 h-3 inline" /> paste tile screenshots!
          </p>
        </div>
      ) : (
        <>
        <div className="flex items-center justify-between text-[11px] text-[#6B6864] px-1">
          <span>
            Showing <strong>{Math.min(visibleCount, filteredProducts.length)}</strong> of <strong>{filteredProducts.length}</strong> designs
          </span>
          {(selectedBrand !== 'ALL' || selectedSize !== 'ALL' || selectedFinish !== 'ALL' || searchTerm.trim()) && (
            <button
              type="button"
              onClick={() => {
                setSelectedBrand('ALL');
                setSelectedSize('ALL');
                setSelectedFinish('ALL');
                setSearchTerm('');
              }}
              className="text-[#1E3A5F] font-semibold hover:underline cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredProducts.slice(0, visibleCount).map(tile => {
            const added = addedSkus.has(tile.skuCode);
            const unitSuffix = tile.pricingUnit === 'sqft' ? 'sq.ft' : tile.pricingUnit;
            const hasLowerCost = tile.lendingCost > 0 && tile.msp > 0 && tile.lendingCost < tile.msp;
            const packLabel =
              tile.pricingUnit === 'sqft' && tile.sqftPerBox > 0
                ? `${tile.piecesPerBox ? `${tile.piecesPerBox} pcs • ` : ''}${tile.sqftPerBox} sq.ft/box`
                : `Per ${tile.pricingUnit}`;
            return (
              <div
                key={tile.skuCode}
                className="bg-white rounded-xl border border-[#E7E5E2] p-3 flex gap-3 hover:border-[#1E3A5F]/50 transition-all shadow-2xs"
              >
                <div className="w-20 h-16 rounded-lg bg-[#FAFAF9] border border-[#E7E5E2] flex items-center justify-center overflow-hidden shrink-0">
                  {tile.imageUrl ? (
                    <img src={tile.imageUrl} alt={tile.designName} className="w-full h-full object-contain" />
                  ) : (
                    <span className="text-[10px] text-slate-400 font-semibold">NO IMG</span>
                  )}
                </div>

                <div className="flex-1 min-w-0 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#EBF1F7] text-[#1E3A5F] border border-[#CBDDF0] shrink-0">
                        {tile.brand || 'QUTONE'}
                      </span>
                      <span className="text-[10px] font-mono font-bold text-[#6B6864] truncate">
                        {tile.finish} • {tile.size}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-[#1C1B1A] truncate mt-1" title={tile.designName}>
                      {tile.designName}
                    </p>
                    <p className="text-[10px] text-[#6B6864] font-mono truncate" title={tile.collection || tile.skuCode}>
                      {tile.collection ? `${tile.collection} • ` : ''}
                      {packLabel}
                    </p>
                  </div>

                  <div className="flex items-center justify-between mt-2 pt-1.5 border-t border-[#F5F4F0]">
                    <div className="text-xs flex flex-wrap items-baseline gap-1.5">
                      <span className="font-bold text-[#1E3A5F]">
                        {tile.pricingUnit === 'sqft' ? 'MSP ' : 'MRP '}₹{tile.msp || tile.lendingCost}
                        <span className="text-[10px] font-normal text-[#6B6864]">/{unitSuffix}</span>
                      </span>
                      {hasLowerCost && (
                        <span className="text-[10px] text-[#6B6864] font-mono" title={tile.pricingUnit === 'sqft' ? 'Dealer Landing Cost' : 'Dealer Price (DP)'}>
                          {tile.pricingUnit === 'sqft' ? 'Cost' : 'DP'} ₹{tile.lendingCost}
                        </span>
                      )}
                    </div>
                    {onSelectTile && (
                      <button
                        type="button"
                        onClick={() => handleSelectItem(tile)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0 ${
                          added
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#1E3A5F] hover:bg-[#162D4A] text-white'
                        }`}
                      >
                        {added ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                        <span>{added ? 'Added' : 'Add'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {filteredProducts.length > visibleCount && (
          <div className="text-center pt-2">
            <button
              type="button"
              onClick={() => setVisibleCount(v => v + 60)}
              className="px-4 py-2 rounded-xl bg-white border border-[#E7E5E2] hover:border-[#1E3A5F] text-xs font-bold text-[#1C1B1A] cursor-pointer shadow-2xs"
            >
              Show More ({filteredProducts.length - visibleCount} remaining)
            </button>
          </div>
        )}
        </>
      )}
    </div>
  );
};
