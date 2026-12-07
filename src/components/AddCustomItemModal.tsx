import React, { useEffect, useRef, useState } from 'react';
import { X, PlusCircle, Upload, Image as ImageIcon, Cloud, PackagePlus } from 'lucide-react';
import { GroheProduct } from '../types';
import { optimizeProductImage } from '../utils/imageOptimizer';
import { blobToDataUrl, uploadSkuPhoto } from '../services/productPhotoService';
import { syncProductsToFirestore } from '../services/productStorage';
import { useAuth } from '../context/AuthContext';

interface AddCustomItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialQuery?: string;
  targetSectionName: string;
  defaultDiscount: number;
  onAddProduct: (product: GroheProduct, quantity: number, customDiscount?: number) => void;
}

const BRAND_PRESETS = ['GROHE', 'American Standard', 'Astral', 'QUTONE', 'CARYSIL', 'Other'];

export const AddCustomItemModal: React.FC<AddCustomItemModalProps> = ({
  isOpen,
  onClose,
  initialQuery = '',
  targetSectionName,
  defaultDiscount,
  onAddProduct
}) => {
  const { currentUser } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [skuCode, setSkuCode] = useState('');
  const [brandChoice, setBrandChoice] = useState('GROHE');
  const [customBrand, setCustomBrand] = useState('');
  const [description, setDescription] = useState('');
  const [mrpInput, setMrpInput] = useState('');
  const [quantityInput, setQuantityInput] = useState('1');
  const [discountInput, setDiscountInput] = useState('');
  const [designGroup, setDesignGroup] = useState('');
  const [productType, setProductType] = useState('Sanitaryware');
  const [priceSegment, setPriceSegment] = useState('');
  const [saveToCatalog, setSaveToCatalog] = useState(true);

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const trimmed = initialQuery.trim();
    const looksLikeSku = trimmed.length > 0 && !trimmed.includes(' ');

    setSkuCode(looksLikeSku ? trimmed.toUpperCase() : '');
    setDescription(!looksLikeSku && trimmed ? trimmed : '');
    setBrandChoice('GROHE');
    setCustomBrand('');
    setMrpInput('');
    setQuantityInput('1');
    setDiscountInput('');
    setDesignGroup('');
    setProductType('Sanitaryware');
    setPriceSegment('');
    setSaveToCatalog(true);
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    setError(null);
    setIsSubmitting(false);
  }, [isOpen, initialQuery]);

  if (!isOpen) return null;

  const resolvedBrand =
    brandChoice === 'Other' ? customBrand.trim() || 'Custom' : brandChoice;

  const handlePhotoSelected = async (file: File) => {
    try {
      const optimized = await optimizeProductImage(file, {
        maxWidth: 800,
        maxHeight: 800,
        quality: 0.82,
        format: 'image/jpeg',
        backgroundColor: '#FFFFFF'
      });
      const preview = await blobToDataUrl(optimized.blob);
      setPhotoFile(file);
      setPhotoPreviewUrl(preview);
    } catch (err) {
      console.warn('Photo preview error:', err);
      setError('Could not read the selected image file.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const cleanSku = skuCode.trim().toUpperCase();
    const cleanDesc = description.trim();
    const mrpVal = parseFloat(mrpInput);
    const qtyVal = Math.max(1, parseInt(quantityInput, 10) || 1);
    const discVal =
      discountInput.trim() !== '' && !isNaN(parseFloat(discountInput))
        ? Math.min(100, Math.max(0, parseFloat(discountInput)))
        : undefined;

    if (!cleanSku) {
      setError('Please enter a SKU Code or Model Number.');
      return;
    }
    if (!cleanDesc) {
      setError('Please enter the product description.');
      return;
    }
    if (isNaN(mrpVal) || mrpVal < 0) {
      setError('Please enter a valid MRP amount (0 or greater).');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const defaultSeg =
        resolvedBrand === 'Astral'
          ? 'AST'
          : resolvedBrand === 'American Standard'
            ? 'AS'
            : 'G3';

      const newProduct: GroheProduct = {
        skuCode: cleanSku,
        brand: resolvedBrand,
        description: cleanDesc,
        designGroup: designGroup.trim() || `${resolvedBrand} Collection`,
        productType: productType.trim() || 'Sanitaryware',
        priceSegment: priceSegment.trim() || defaultSeg,
        mrp: Math.round(mrpVal),
        dp: Math.round(mrpVal * 0.65),
        status: 'Active',
        countryOfOrigin: resolvedBrand === 'GROHE' ? 'Germany' : 'India',
        hasPhoto: !!photoPreviewUrl,
        ...(photoPreviewUrl && !saveToCatalog ? { imageUrl: photoPreviewUrl } : {}),
        updatedAt: new Date().toISOString(),
        uploadedBy: currentUser?.email || 'team'
      };

      if (saveToCatalog) {
        await syncProductsToFirestore([newProduct]);
        if (photoFile && currentUser) {
          const uploadRes = await uploadSkuPhoto(cleanSku, photoFile, newProduct);
          if (uploadRes.success && uploadRes.imageUrl) {
            newProduct.imageUrl = uploadRes.imageUrl;
            newProduct.hasPhoto = true;
          } else if (photoPreviewUrl) {
            newProduct.imageUrl = photoPreviewUrl;
          }
        } else if (photoPreviewUrl) {
          newProduct.imageUrl = photoPreviewUrl;
        }
      }

      onAddProduct(newProduct, qtyVal, discVal);
      onClose();
    } catch (err: any) {
      console.error('Failed to add custom item:', err);
      setError(err?.message || 'Could not add item. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const previewOfferMrp = parseFloat(mrpInput) || 0;
  const previewDisc =
    discountInput.trim() !== '' && !isNaN(parseFloat(discountInput))
      ? parseFloat(discountInput)
      : defaultDiscount;
  const previewUnitOffer = Math.round(previewOfferMrp * (1 - previewDisc / 100));

  return (
    <div className="fixed inset-0 z-[60] bg-[#1C1B1A]/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full border border-[#E7E5E2] overflow-hidden animate-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="bg-[#1E3A5F] text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center">
              <PackagePlus className="w-4 h-4 text-white" />
            </div>
            <div>
              <h3 className="font-serif font-bold text-sm text-white">
                Add New / Custom Item to Quote
              </h3>
              <p className="text-[11px] text-white/75">
                Adding directly into <strong className="text-white">{targetSectionName}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/70 hover:text-white p-1 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="p-2.5 rounded-lg bg-[#FDF0F0] border border-[#F8B4B4] text-[#9B1C1C] text-xs font-medium">
              {error}
            </div>
          )}

          {/* Row 1: SKU Code & Brand */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6B6864] mb-1">
                SKU Code / Model # <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={skuCode}
                onChange={(e) => setSkuCode(e.target.value)}
                placeholder="e.g. 38732000 or CUST-101"
                className="w-full px-3 py-2 bg-[#FAFAF9] border border-[#E7E5E2] rounded-xl text-xs font-mono font-bold text-[#1C1B1A] uppercase focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
                autoFocus
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6B6864] mb-1">
                Brand
              </label>
              <select
                value={brandChoice}
                onChange={(e) => setBrandChoice(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAF9] border border-[#E7E5E2] rounded-xl text-xs font-medium text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] focus:bg-white cursor-pointer"
              >
                {BRAND_PRESETS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
              {brandChoice === 'Other' && (
                <input
                  type="text"
                  value={customBrand}
                  onChange={(e) => setCustomBrand(e.target.value)}
                  placeholder="Enter brand name..."
                  className="mt-1.5 w-full px-3 py-1.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
                />
              )}
            </div>
          </div>

          {/* Row 2: Product Description */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6B6864] mb-1">
              Product Description &amp; Finish <span className="text-rose-600">*</span>
            </label>
            <textarea
              rows={2}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g., Essence Single-Lever Basin Mixer, Brushed Hard Graphite"
              className="w-full px-3 py-2 bg-[#FAFAF9] border border-[#E7E5E2] rounded-xl text-xs text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
            />
          </div>

          {/* Row 3: MRP, Qty, Discount */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6B6864] mb-1">
                MRP (₹) <span className="text-rose-600">*</span>
              </label>
              <input
                type="number"
                required
                min={0}
                step="1"
                value={mrpInput}
                onChange={(e) => setMrpInput(e.target.value)}
                placeholder="e.g. 14500"
                className="w-full px-3 py-2 bg-[#FAFAF9] border border-[#E7E5E2] rounded-xl text-xs font-mono font-bold text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6B6864] mb-1">
                Quantity
              </label>
              <input
                type="number"
                min={1}
                step="1"
                value={quantityInput}
                onChange={(e) => setQuantityInput(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAF9] border border-[#E7E5E2] rounded-xl text-xs font-mono font-bold text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6B6864] mb-1">
                Disc % (Def {defaultDiscount}%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value)}
                placeholder={`${defaultDiscount}`}
                className="w-full px-3 py-2 bg-[#FAFAF9] border border-[#E7E5E2] rounded-xl text-xs font-mono text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
              />
            </div>
          </div>

          {previewOfferMrp > 0 && (
            <div className="bg-[#EBF1F7]/60 border border-[#CBDDF0] rounded-xl px-3.5 py-2 flex items-center justify-between text-xs">
              <span className="text-[#1E3A5F] font-medium">
                Offer Price Preview ({previewDisc}% off):
              </span>
              <span className="font-mono font-bold text-[#1E3A5F]">
                ₹{previewUnitOffer.toLocaleString('en-IN')} / unit • Total ₹
                {(previewUnitOffer * Math.max(1, parseInt(quantityInput, 10) || 1)).toLocaleString('en-IN')}
              </span>
            </div>
          )}

          {/* Row 4: Optional Collection, Category, Segment */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#6B6864] mb-1">
                Collection / Series
              </label>
              <input
                type="text"
                value={designGroup}
                onChange={(e) => setDesignGroup(e.target.value)}
                placeholder="e.g. Essence"
                className="w-full px-2.5 py-1.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#6B6864] mb-1">
                Category
              </label>
              <input
                type="text"
                value={productType}
                onChange={(e) => setProductType(e.target.value)}
                placeholder="Sanitaryware"
                className="w-full px-2.5 py-1.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#6B6864] mb-1">
                Price Segment
              </label>
              <input
                type="text"
                value={priceSegment}
                onChange={(e) => setPriceSegment(e.target.value)}
                placeholder="G3 / AS / AST"
                className="w-full px-2.5 py-1.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-mono text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
              />
            </div>
          </div>

          {/* Optional Photo Upload */}
          <div className="flex items-center gap-3 p-3 bg-[#FAFAF9] border border-[#E7E5E2] rounded-xl">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handlePhotoSelected(file);
              }}
              className="hidden"
            />
            <div className="w-12 h-12 rounded-lg bg-white border border-[#E7E5E2] flex items-center justify-center overflow-hidden shrink-0">
              {photoPreviewUrl ? (
                <img
                  src={photoPreviewUrl}
                  alt="Preview"
                  className="w-full h-full object-contain"
                />
              ) : (
                <ImageIcon className="w-5 h-5 text-[#9A9792]" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-[#1C1B1A]">
                Product Photo (Optional)
              </p>
              <p className="text-[11px] text-[#6B6864]">
                Appears in the quote, PDF proposal, and Excel export
              </p>
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-[#F0EFEA] text-[#1E3A5F] border border-[#E7E5E2] flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{photoPreviewUrl ? 'Change' : 'Upload'}</span>
            </button>
          </div>

          {/* Save to Catalog Checkbox */}
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#EAF3ED]/50 border border-[#CBE2D4] cursor-pointer">
            <input
              type="checkbox"
              checked={saveToCatalog}
              onChange={(e) => setSaveToCatalog(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded text-[#2E5E42] border-[#CBE2D4]"
            />
            <div className="text-xs">
              <span className="font-bold text-[#1E6B38] flex items-center gap-1">
                <Cloud className="w-3.5 h-3.5" />
                Save this item to Showroom Catalog for future quotes
              </span>
              <span className="text-[11px] text-[#2E5E42]/80 block mt-0.5">
                Syncs to your team&apos;s cloud catalog so everyone can search &amp; reuse it automatically.
              </span>
            </div>
          </label>

          {/* Footer Buttons */}
          <div className="pt-3 border-t border-[#E7E5E2] flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold text-[#6B6864] bg-[#FAFAF9] hover:bg-[#F0EFEA] border border-[#E7E5E2] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#1E3A5F] hover:bg-[#162D4A] disabled:opacity-50 flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              {isSubmitting ? (
                <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <PlusCircle className="w-3.5 h-3.5" />
              )}
              <span>{isSubmitting ? 'Adding...' : `Add to ${targetSectionName}`}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
