import React, { useState, useRef, useEffect, useCallback } from 'react';
import { 
  Camera, 
  Image as ImageIcon, 
  Upload, 
  Loader2, 
  Check, 
  X, 
  RefreshCw, 
  ZoomIn, 
  Zap, 
  AlertCircle,
  RotateCcw
} from 'lucide-react';
import { GroheProduct } from '../types';
import { 
  uploadSkuPhoto, 
  getCachedSkuPhoto, 
  fetchSkuPhoto,
  deleteSkuPhoto, 
  UploadProgressInfo 
} from '../services/productPhotoService';

interface ProductPhotoUploaderProps {
  skuCode: string;
  currentImageUrl?: string;
  productMeta?: Partial<GroheProduct>;
  size?: 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  allowDelete?: boolean;
  skipAutoFetchIfNoFlag?: boolean;
  onPhotoUpdated?: (newUrl: string | undefined) => void;
  className?: string;
}

export const ProductPhotoUploader: React.FC<ProductPhotoUploaderProps> = ({
  skuCode,
  currentImageUrl,
  productMeta,
  size = 'md',
  showLabel = true,
  allowDelete = true,
  skipAutoFetchIfNoFlag = false,
  onPhotoUpdated,
  className = ''
}) => {
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(
    currentImageUrl || getCachedSkuPhoto(skuCode)
  );
  const [isUploading, setIsUploading] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'uploading' | 'success' | 'error'>('idle');
  const [statusMessage, setStatusMessage] = useState('');
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [compressionStats, setCompressionStats] = useState<{
    originalSize: string;
    optimizedSize: string;
    reductionPercentage: number;
  } | null>(null);
  const [pendingFile, setPendingFile] = useState<File | Blob | null>(null);
  const [tempPreviewUrl, setTempPreviewUrl] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync state when props or cache changes, or lazy fetch from Cloud
  useEffect(() => {
    const cached = getCachedSkuPhoto(skuCode);
    if (currentImageUrl) {
      setPhotoUrl(currentImageUrl);
    } else if (cached) {
      setPhotoUrl(cached);
    } else if (skuCode) {
      setPhotoUrl(undefined);
      // In large catalog lists, only auto-fetch from Firestore if product is flagged hasPhoto: true
      if (!skipAutoFetchIfNoFlag || productMeta?.hasPhoto === true) {
        fetchSkuPhoto(skuCode).then((url) => {
          if (url) setPhotoUrl(url);
        });
      }
    } else {
      setPhotoUrl(undefined);
    }
  }, [skuCode, currentImageUrl, skipAutoFetchIfNoFlag, productMeta?.hasPhoto]);

  // Listen for global photo updates (real-time sync across all components for this SKU)
  useEffect(() => {
    const handleGlobalUpdate = (e: any) => {
      const detail = e.detail;
      if (
        detail &&
        skuCode &&
        detail.skuCode?.toUpperCase() === skuCode.trim().toUpperCase()
      ) {
        setPhotoUrl(detail.imageUrl);
        if (onPhotoUpdated) {
          onPhotoUpdated(detail.imageUrl);
        }
      }
    };

    window.addEventListener('sku-photo-updated', handleGlobalUpdate);
    return () => window.removeEventListener('sku-photo-updated', handleGlobalUpdate);
  }, [skuCode, onPhotoUpdated]);

  const handleProcessFile = useCallback(async (file: File | Blob) => {
    if (!file) return;

    // Create immediate local object URL for instant UI preview
    const instantPreview = URL.createObjectURL(file);
    setTempPreviewUrl(instantPreview);
    setPendingFile(file);

    setIsUploading(true);
    setUploadStatus('uploading');
    setProgressPercent(10);
    setStatusMessage('Optimizing screenshot for fast upload...');
    setCompressionStats(null);

    try {
      const res = await uploadSkuPhoto(
        skuCode, 
        file, 
        productMeta,
        (progress: UploadProgressInfo) => {
          setProgressPercent(progress.percent);
          setStatusMessage(progress.message);
          if (progress.stats) {
            setCompressionStats(progress.stats);
          }
        }
      );

      if (res.success && res.imageUrl) {
        setPhotoUrl(res.imageUrl);
        setUploadStatus('success');
        setProgressPercent(100);
        setStatusMessage('Photo saved & linked to SKU!');
        if (res.stats) {
          setCompressionStats(res.stats);
        }
        if (onPhotoUpdated) {
          onPhotoUpdated(res.imageUrl);
        }

        // Auto close after brief success acknowledgment
        setTimeout(() => {
          setShowModal(false);
          setUploadStatus('idle');
          setTempPreviewUrl(null);
          setPendingFile(null);
        }, 1200);
      } else {
        setUploadStatus('error');
        setStatusMessage(res.error || 'Failed to upload photo');
      }
    } catch (err: any) {
      setUploadStatus('error');
      setStatusMessage(err.message || 'Upload error');
    } finally {
      setIsUploading(false);
    }
  }, [skuCode, productMeta, onPhotoUpdated]);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      handleProcessFile(e.target.files[0]);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleProcessFile(e.dataTransfer.files[0]);
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    if (e.clipboardData && e.clipboardData.items) {
      const items = Array.from(e.clipboardData.items);
      for (const item of items) {
        if (item.type.indexOf('image') !== -1) {
          const file = item.getAsFile();
          if (file) {
            handleProcessFile(file);
            break;
          }
        }
      }
    }
  };

  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm(`Are you sure you want to remove the photo for SKU ${skuCode}?`)) return;
    setIsUploading(true);
    await deleteSkuPhoto(skuCode);
    setPhotoUrl(undefined);
    setIsUploading(false);
    if (onPhotoUpdated) {
      onPhotoUpdated(undefined);
    }
  };

  const handleRetry = () => {
    if (pendingFile) {
      handleProcessFile(pendingFile);
    } else if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  // Dimensions based on size prop
  const sizeClasses = {
    sm: 'w-8 h-8 rounded-md text-[10px]',
    md: 'w-11 h-11 rounded-lg text-xs',
    lg: 'w-16 h-16 rounded-xl text-sm'
  }[size];

  const imgSizeClasses = {
    sm: 'w-8 h-8 rounded-md',
    md: 'w-11 h-11 rounded-lg',
    lg: 'w-16 h-16 rounded-xl'
  }[size];

  return (
    <div className={`inline-flex items-center gap-1.5 ${className}`}>
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileInputChange}
        accept="image/*"
        className="hidden"
      />

      {/* Photo Box / Thumbnail Trigger */}
      <div className="relative group shrink-0">
        {photoUrl ? (
          <div 
            className={`relative overflow-hidden bg-white border border-[#E7E5E2] shadow-2xs hover:border-[#1E3A5F] cursor-pointer ${imgSizeClasses} flex items-center justify-center transition-colors`}
            onClick={() => setShowPreview(true)}
            title="Click to view full photo"
          >
            <img
              src={photoUrl}
              alt={`SKU ${skuCode}`}
              className="w-full h-full object-contain p-0.5"
              referrerPolicy="no-referrer"
              onError={() => {
                console.warn(`Failed to render photo for SKU ${skuCode}`);
              }}
            />
            {/* Hover overlay with zoom */}
            <div className="absolute inset-0 bg-[#1C1B1A]/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
              <span className="p-1 bg-white/20 hover:bg-white/40 text-white rounded text-xs" title="Preview Photo">
                <ZoomIn className="w-3.5 h-3.5" />
              </span>
            </div>
          </div>
        ) : (
          /* No Photo Placeholder */
          <div
            onClick={() => {
              setShowModal(true);
              setUploadStatus('idle');
              setStatusMessage('');
              setProgressPercent(0);
              setCompressionStats(null);
            }}
            className={`bg-[#FAFAF9] border border-dashed border-[#E7E5E2] hover:border-[#1E3A5F] hover:bg-[#EBF1F7]/50 text-[#9A9792] hover:text-[#1E3A5F] cursor-pointer flex flex-col items-center justify-center transition-all ${sizeClasses}`}
            title={`Add photo for SKU ${skuCode}`}
          >
            {isUploading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1E3A5F]" />
            ) : (
              <Camera className={size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
            )}
          </div>
        )}
      </div>

      {/* Text Action Trigger */}
      {showLabel && (
        <div className="flex flex-col">
          {photoUrl ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setShowModal(true);
                  setUploadStatus('idle');
                  setStatusMessage('');
                  setProgressPercent(0);
                  setCompressionStats(null);
                }}
                className="text-[11px] font-medium text-[#6B6864] hover:text-[#1E3A5F] hover:underline flex items-center gap-0.5 cursor-pointer"
                title="Change or replace this photo"
              >
                <RefreshCw className="w-2.5 h-2.5" />
                <span>Change</span>
              </button>
              {allowDelete && (
                <button
                  type="button"
                  onClick={handleDelete}
                  className="text-[10px] text-[#9A9792] hover:text-[#A8443A] hover:underline ml-0.5 cursor-pointer"
                  title="Remove photo"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setShowModal(true);
                setUploadStatus('idle');
                setStatusMessage('');
                setProgressPercent(0);
                setCompressionStats(null);
              }}
              className="text-[11px] font-medium text-[#1E3A5F] hover:text-[#162D4A] bg-[#EBF1F7] hover:bg-[#D5E2EE] border border-[#D5E2EE] px-1.5 py-0.5 rounded flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
              title="Add photo from screenshot or file"
            >
              <Camera className="w-3 h-3 text-[#1E3A5F]" />
              <span>Add Photo</span>
            </button>
          )}
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* FULL PHOTO PREVIEW MODAL */}
      {/* ------------------------------------------------------------- */}
      {showPreview && photoUrl && (
        <div 
          className="fixed inset-0 z-50 bg-[#1C1B1A]/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowPreview(false)}
        >
          <div 
            className="bg-white rounded-xl max-w-lg w-full overflow-hidden shadow-xl border border-[#E7E5E2] animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-3.5 bg-[#1E3A5F] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-white text-xs tracking-wider">{skuCode}</span>
                <span className="text-xs text-white/70">· Product Specification Photo</span>
              </div>
              <button
                type="button"
                onClick={() => setShowPreview(false)}
                className="p-1 text-white/70 hover:text-white rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 bg-[#FAFAF9] flex items-center justify-center min-h-[280px] max-h-[420px]">
              <img
                src={photoUrl}
                alt={`SKU ${skuCode}`}
                className="max-h-[360px] w-auto max-w-full object-contain rounded-lg bg-white p-3 border border-[#E7E5E2] shadow-xs"
                referrerPolicy="no-referrer"
              />
            </div>

            <div className="p-3.5 bg-white border-t border-[#E7E5E2] flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => {
                  setShowPreview(false);
                  setShowModal(true);
                  setUploadStatus('idle');
                  setStatusMessage('');
                  setProgressPercent(0);
                  setCompressionStats(null);
                }}
                className="px-3 py-1.5 bg-white hover:bg-[#FAFAF9] border border-[#E7E5E2] text-[#1C1B1A] font-medium rounded-lg flex items-center gap-1.5 shadow-2xs cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#6B6864]" />
                <span>Replace Photo</span>
              </button>

              <button
                type="button"
                onClick={() => setShowPreview(false)}
                className="px-4 py-1.5 bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-medium rounded-lg shadow-2xs cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* PHOTO UPLOAD & PASTE MODAL */}
      {/* ------------------------------------------------------------- */}
      {showModal && (
        <div 
          className="fixed inset-0 z-50 bg-[#1C1B1A]/40 backdrop-blur-xs flex items-center justify-center p-4"
          onPaste={handlePaste}
          onClick={() => !isUploading && setShowModal(false)}
        >
          <div 
            className="bg-white rounded-xl max-w-md w-full overflow-hidden shadow-xl border border-[#E7E5E2] animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-4 bg-[#1E3A5F] text-white flex items-center justify-between">
              <div>
                <h3 className="font-serif font-bold text-sm flex items-center gap-2 text-white">
                  <Camera className="w-4 h-4 text-white" />
                  <span>{photoUrl ? 'Replace Product Photo' : 'Add Product Photo'}</span>
                </h3>
                <p className="text-xs text-white/70 font-mono mt-0.5">
                  SKU: <span className="text-white font-semibold">{skuCode}</span>
                </p>
              </div>

              <button
                type="button"
                disabled={isUploading}
                onClick={() => setShowModal(false)}
                className="p-1 text-white/70 hover:text-white rounded-lg hover:bg-white/10 disabled:opacity-50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body: Drag & Drop / Paste Area */}
            <div className="p-5 space-y-4 bg-[#FAFAF9]">
              
              {/* Dropzone */}
              <div
                onDragEnter={(e) => { e.preventDefault(); setDragActive(true); }}
                onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
                onDragLeave={(e) => { e.preventDefault(); setDragActive(false); }}
                onDrop={handleDrop}
                onClick={() => !isUploading && fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-xl p-6 text-center transition-all bg-white relative overflow-hidden ${
                  isUploading ? 'cursor-wait border-[#1E3A5F]/40' : 'cursor-pointer'
                } ${
                  dragActive 
                    ? 'border-[#1E3A5F] bg-[#EBF1F7]' 
                    : 'border-[#E7E5E2] hover:border-[#1E3A5F]/60'
                }`}
              >
                {/* Visual Preview if uploading or previously selected */}
                {tempPreviewUrl && isUploading ? (
                  <div className="flex flex-col items-center space-y-3">
                    <div className="relative w-20 h-20 rounded-lg overflow-hidden bg-white border border-[#E7E5E2] p-1 shadow-xs flex items-center justify-center">
                      <img 
                        src={tempPreviewUrl} 
                        alt="Uploading preview" 
                        className="w-full h-full object-contain" 
                      />
                      <div className="absolute inset-0 bg-[#1E3A5F]/30 backdrop-blur-[1px] flex items-center justify-center">
                        <Loader2 className="w-6 h-6 animate-spin text-white" />
                      </div>
                    </div>
                    <div className="text-xs font-semibold text-[#1C1B1A]">
                      Fast-Syncing Screenshot...
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center space-y-2">
                    <div className="w-11 h-11 rounded-full bg-[#EBF1F7] flex items-center justify-center text-[#1E3A5F] mb-1">
                      {isUploading ? (
                        <Loader2 className="w-5 h-5 animate-spin" />
                      ) : (
                        <Upload className="w-5 h-5" />
                      )}
                    </div>

                    <p className="text-xs font-semibold text-[#1C1B1A]">
                      {isUploading ? 'Uploading & Syncing...' : 'Click to Browse or Drag Screenshot Here'}
                    </p>

                    <p className="text-[11px] text-[#6B6864] max-w-xs">
                      Supports JPG, PNG, WEBP. You can also press <kbd className="px-1.5 py-0.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded font-mono text-[10px] font-semibold text-[#1C1B1A]">Ctrl + V</kbd> or <kbd className="px-1.5 py-0.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded font-mono text-[10px] font-semibold text-[#1C1B1A]">⌘ + V</kbd> to paste!
                    </p>
                  </div>
                )}
              </div>

              {/* Live Progress Bar during active upload */}
              {isUploading && (
                <div className="bg-white border border-[#E7E5E2] rounded-xl p-3 space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#1C1B1A] flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-[#C49A45]" />
                      <span>{statusMessage}</span>
                    </span>
                    <span className="font-mono font-bold text-[#1E3A5F]">{progressPercent}%</span>
                  </div>

                  {/* Progress track */}
                  <div className="w-full h-2 bg-[#E7E5E2] rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-gradient-to-r from-[#1E3A5F] to-[#2D5A8E] rounded-full transition-all duration-200"
                      style={{ width: `${Math.max(8, progressPercent)}%` }}
                    />
                  </div>

                  {/* Compression stats notice */}
                  {compressionStats && (
                    <div className="text-[10px] text-[#6B6864] flex items-center justify-between pt-0.5">
                      <span>Client Optimization:</span>
                      <span className="font-mono font-medium text-[#2E5E42]">
                        {compressionStats.originalSize} → {compressionStats.optimizedSize} ({compressionStats.reductionPercentage}% smaller)
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Status Banner when complete or error */}
              {!isUploading && statusMessage && (
                <div className={`p-3 rounded-xl text-xs font-medium flex items-start gap-2.5 ${
                  uploadStatus === 'success' 
                    ? 'bg-[#EAF3ED] text-[#2E5E42] border border-[#CBE2D4]' 
                    : uploadStatus === 'error'
                    ? 'bg-[#FDF2F0] text-[#A8443A] border border-[#F3CCC7]'
                    : 'bg-[#EBF1F7] text-[#1E3A5F] border border-[#D5E2EE]'
                }`}>
                  {uploadStatus === 'success' && <Check className="w-4 h-4 text-[#3F7D58] shrink-0 mt-0.5" />}
                  {uploadStatus === 'error' && <AlertCircle className="w-4 h-4 text-[#A8443A] shrink-0 mt-0.5" />}
                  <div className="flex-1">
                    <p className="font-semibold">{statusMessage}</p>
                    {compressionStats && uploadStatus === 'success' && (
                      <p className="text-[11px] opacity-80 mt-0.5 font-mono">
                        Instant upload: {compressionStats.originalSize} compressed to {compressionStats.optimizedSize} ({compressionStats.reductionPercentage}% reduction)
                      </p>
                    )}
                  </div>
                  {uploadStatus === 'error' && (
                    <button
                      type="button"
                      onClick={handleRetry}
                      className="px-2 py-1 bg-white hover:bg-[#FDF2F0] text-[#A8443A] border border-[#F3CCC7] rounded text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              )}

              {/* Feature info note */}
              <div className="bg-white border border-[#E7E5E2] rounded-xl p-3 text-[11px] text-[#6B6864] space-y-1.5">
                <div className="flex items-center gap-1.5 font-semibold text-[#1C1B1A]">
                  <Zap className="w-3.5 h-3.5 text-[#1E3A5F]" />
                  <span>Instant Client Optimization</span>
                </div>
                <p>
                  High-DPI screenshots are automatically compressed in-browser before upload, keeping file sizes under ~100KB for lightning-fast sync across all showroom quotations and PDF exports.
                </p>
              </div>

            </div>

            {/* Modal Footer */}
            <div className="p-3.5 bg-white border-t border-[#E7E5E2] flex items-center justify-between">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                className="px-3.5 py-1.5 bg-white hover:bg-[#FAFAF9] border border-[#E7E5E2] text-[#1C1B1A] font-medium rounded-lg text-xs flex items-center gap-1.5 shadow-2xs disabled:opacity-50 cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5 text-[#6B6864]" />
                <span>Browse Files</span>
              </button>

              <button
                type="button"
                onClick={() => setShowModal(false)}
                disabled={isUploading}
                className="px-4 py-1.5 bg-[#1E3A5F] hover:bg-[#162D4A] disabled:opacity-50 text-white font-medium rounded-lg text-xs shadow-2xs cursor-pointer"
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
