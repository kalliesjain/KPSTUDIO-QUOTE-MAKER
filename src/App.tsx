import React, { useState, useEffect, Suspense, lazy } from 'react';
import { FileText, History, PlusCircle } from 'lucide-react';
import { Navbar } from './components/Navbar';
import { WelcomePage } from './components/WelcomePage';
import { ProductSearch } from './components/ProductSearch';
import { QuotationBuilder } from './components/QuotationBuilder';
import { BrandLogosFooter } from './components/BrandLogosFooter';

const TilesBuilder = lazy(() => import('./components/TilesBuilder').then(m => ({ default: m.TilesBuilder })));
const TilesCatalogPanel = lazy(() => import('./components/TilesCatalogPanel').then(m => ({ default: m.TilesCatalogPanel })));
const QuoteHistory = lazy(() => import('./components/QuoteHistory').then(m => ({ default: m.QuoteHistory })));
const ProductCatalogModal = lazy(() => import('./components/ProductCatalogModal').then(m => ({ default: m.ProductCatalogModal })));
const ShowroomSettingsModal = lazy(() => import('./components/ShowroomSettingsModal').then(m => ({ default: m.ShowroomSettingsModal })));
const UserManagement = lazy(() => import('./components/UserManagement').then(m => ({ default: m.UserManagement })));
const PaymentsDashboard = lazy(() => import('./components/PaymentsDashboard').then(m => ({ default: m.PaymentsDashboard })));
const DeliveriesDashboard = lazy(() => import('./components/DeliveriesDashboard').then(m => ({ default: m.DeliveriesDashboard })));

const TabLoadingFallback = () => (
  <div className="py-16 text-center text-xs font-mono text-[#6B6864]">
    <div className="inline-block w-5 h-5 border-2 border-[#1E3A5F] border-t-transparent rounded-full animate-spin mb-2" />
    <div>Loading workspace...</div>
  </div>
);
import { Quotation, QuoteItem, GroheProduct, ShowroomInfo, QuoteVersionRecord, QuoteDivision, PipelineStatus } from './types';
import { 
  getDraftQuote, 
  saveDraftQuote,
  getDraftTilesQuote,
  saveDraftTilesQuote,
  saveQuotation, 
  getShowroomInfo, 
  saveShowroomInfo,
  createNewQuotation,
  loadFullQuotation,
  restoreQuoteVersion,
  updateQuotationPipelineStatus as updateQuotationPipelineStatusLocal
} from './services/storage';
import { 
  saveQuotationToFirestore, 
  loadQuotationFromFirestore,
  getShowroomInfoFromFirestore,
  syncProductsDeltaFromFirestore,
  updateQuotationPipelineStatusInFirestore
} from './services/firestoreService';
import { setFirestoreProductsCache, cleanupStorageQuota, setCatalogSyncState } from './services/productStorage';
import { normalizeQuote, getAllQuoteItems, getQuoteTotalItemCount } from './utils/quoteUtils';
import { useAuth } from './context/AuthContext';


export function App() {
  const { currentUser, userProfile } = useAuth();
  const [activeTab, setActiveTab] = useState<'welcome' | 'builder' | 'catalog' | 'history' | 'payments' | 'deliveries' | 'settings' | 'users'>('welcome');
  const [activeDivision, setActiveDivision] = useState<QuoteDivision>('bathware');

  const [quote, setQuote] = useState<Quotation>(() => normalizeQuote(getDraftQuote()));
  const [tilesQuote, setTilesQuote] = useState<Quotation>(() => normalizeQuote(getDraftTilesQuote()));

  const currentDraft = activeDivision === 'tiles' ? tilesQuote : quote;
  const setCurrentDraft = activeDivision === 'tiles' ? setTilesQuote : setQuote;
  const [showroom, setShowroom] = useState<ShowroomInfo>(getShowroomInfo);
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [targetCatalogSectionId, setTargetCatalogSectionId] = useState<string | undefined>(undefined);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [showNewQuoteModal, setShowNewQuoteModal] = useState(false);

  // Safely purge oversized legacy local storage caches on startup without touching Firestore SDK internal keys
  useEffect(() => {
    cleanupStorageQuota();
  }, []);

  // Sync Showroom config & incremental product catalog delta when user logs in
  useEffect(() => {
    if (currentUser) {
      setCatalogSyncState('syncing');
      syncProductsDeltaFromFirestore((cloudProducts) => {
        setFirestoreProductsCache(cloudProducts);
        if (cloudProducts.length > 0) {
          setCatalogSyncState('ready');
        }
      })
        .then((res) => {
          setCatalogSyncState(res.mode === 'quota' ? 'quota_exceeded' : 'ready');
        })
        .catch((e) => {
          console.warn('Catalog delta sync warning:', e);
          setCatalogSyncState('error');
        });

      getShowroomInfoFromFirestore().then((cloudInfo) => {
        if (cloudInfo && cloudInfo.name) {
          setShowroom(cloudInfo);
        }
      });
    }
  }, [currentUser]);

  // Keep draft quote attribution in sync with logged-in user profile
  useEffect(() => {
    const realName = userProfile?.displayName?.trim() || currentUser?.displayName?.trim();
    if (realName) {
      const syncExec = (prev: Quotation) => {
        const curExec = (prev.salesExecutive || '').trim();
        if (!curExec || curExec === 'Showroom Manager' || curExec === 'Showroom Executive') {
          return { ...prev, salesExecutive: realName, userId: currentUser?.uid, userEmail: currentUser?.email || prev.userEmail };
        }
        return prev;
      };
      setQuote(syncExec);
      setTilesQuote(syncExec);
    }
  }, [userProfile, currentUser]);

  // Auto-persist separate drafts per division
  useEffect(() => {
    saveDraftQuote(quote);
  }, [quote]);

  useEffect(() => {
    saveDraftTilesQuote(tilesQuote);
  }, [tilesQuote]);

  // Toast notification trigger
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  // Add Item to Quotation into a specific Bathroom Section
  const handleAddItem = (
    product: GroheProduct, 
    quantity: number = 1, 
    targetSectionIdOrName?: string, 
    customDiscount?: number
  ) => {
    setQuote(prev => {
      const norm = normalizeQuote(prev);
      let sections = [...norm.sections];

      if (sections.length === 0) {
        sections = [{
          id: `sec_${Date.now()}`,
          name: 'Master Bathroom',
          items: []
        }];
      }

      // Find target section
      let targetSecIdx = -1;
      if (targetSectionIdOrName) {
        targetSecIdx = sections.findIndex(s => s.id === targetSectionIdOrName || s.name.toLowerCase() === targetSectionIdOrName.toLowerCase());
      }
      if (targetSecIdx < 0) {
        targetSecIdx = 0; // Default to first bathroom
      }

      const targetSection = sections[targetSecIdx];
      const existingItemIdx = targetSection.items.findIndex(it => it.product.skuCode === product.skuCode);

      if (existingItemIdx >= 0) {
        const updatedSectionItems = [...targetSection.items];
        updatedSectionItems[existingItemIdx] = {
          ...updatedSectionItems[existingItemIdx],
          quantity: updatedSectionItems[existingItemIdx].quantity + quantity,
          customDiscountPercent: customDiscount !== undefined ? customDiscount : updatedSectionItems[existingItemIdx].customDiscountPercent
        };
        sections[targetSecIdx] = {
          ...targetSection,
          items: updatedSectionItems
        };
      } else {
        const newItem: QuoteItem = {
          id: `item_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          product,
          quantity,
          roomZone: targetSection.name,
          customDiscountPercent: customDiscount
        };
        sections[targetSecIdx] = {
          ...targetSection,
          items: [...targetSection.items, newItem]
        };
      }

      const updatedQuote: Quotation = {
        ...norm,
        sections,
        items: getAllQuoteItems({ ...norm, sections }),
        updatedAt: new Date().toISOString()
      };

      return updatedQuote;
    });

    const targetName = quote.sections.find(s => s.id === targetSectionIdOrName)?.name || targetSectionIdOrName || 'Quote';
    showToast(`Added ${product.skuCode} to ${targetName}`);
  };

  // Open catalog modal targeting a specific bathroom section
  const handleOpenCatalog = (targetSectionId?: string) => {
    const secId = targetSectionId || quote.sections[0]?.id;
    if (!secId && quote.sections.length === 0) {
      showToast("Please add a bathroom section before browsing catalog");
      return;
    }
    setTargetCatalogSectionId(secId);
    setCatalogModalOpen(true);
  };

  // Handle Save Quote (with cloud Firestore sync & version increment support)
  const handleSaveQuote = async (createNewVersion: boolean = false, revisionNote?: string) => {
    const targetQuote = currentDraft;
    const authorName = userProfile?.displayName?.trim() || currentUser?.displayName?.trim() || currentUser?.email?.split('@')[0] || targetQuote.salesExecutive || '';
    const authorEmail = currentUser?.email || targetQuote.userEmail || '';

    try {
      if (currentUser) {
        const savedCloud = await saveQuotationToFirestore(targetQuote, createNewVersion, authorName, authorEmail, revisionNote);
        saveQuotation(savedCloud, false, authorName, authorEmail);
        setCurrentDraft(savedCloud);
        showToast(`Saved to Cloud: Quote #${savedCloud.quoteNumber} (v${savedCloud.version})`);
      } else {
        const saved = saveQuotation(targetQuote, createNewVersion, authorName, authorEmail, revisionNote);
        setCurrentDraft(saved);
        showToast(`Saved Locally: Quote #${saved.quoteNumber} (v${saved.version})`);
      }
    } catch (err) {
      console.warn('Save quote notice:', err);
      const saved = saveQuotation(targetQuote, createNewVersion, authorName, authorEmail, revisionNote);
      setCurrentDraft(saved);
      showToast(`Saved Locally: Quote #${saved.quoteNumber} (v${saved.version})`);
    }
  };

  const handleUpdatePipelineStatus = async (status: PipelineStatus) => {
    const updated = { ...currentDraft, pipelineStatus: status, updatedAt: new Date().toISOString() };
    setCurrentDraft(updated);
    if (currentUser) {
      await updateQuotationPipelineStatusInFirestore(currentDraft.id, status).catch(() => {});
    } else {
      updateQuotationPipelineStatusLocal(currentDraft.id, status);
    }
    showToast(`Pipeline stage updated to ${status}`);
  };

  // Start fresh quote explicitly
  const startFreshQuote = (divisionOverride?: QuoteDivision) => {
    const div = divisionOverride || activeDivision;
    const authorName = userProfile?.displayName?.trim() || currentUser?.displayName?.trim() || currentUser?.email?.split('@')[0] || '';
    const freshQuote = createNewQuotation(authorName, div);
    if (currentUser) {
      freshQuote.userId = currentUser.uid;
      freshQuote.userEmail = currentUser.email || '';
    }
    setActiveDivision(div);
    if (div === 'tiles') {
      setTilesQuote(normalizeQuote(freshQuote));
    } else {
      setQuote(normalizeQuote(freshQuote));
    }
    setActiveTab('builder');
    setShowNewQuoteModal(false);
    showToast(`New ${div === 'tiles' ? 'Tiles' : 'Bathware'} Quote #${freshQuote.quoteNumber} initialized`);
  };

  // Handle Create/New Quote button click
  const totalItemCount = getQuoteTotalItemCount(currentDraft);

  const handleNewQuoteClick = () => {
    if (totalItemCount > 0) {
      setShowNewQuoteModal(true);
    } else {
      startFreshQuote(activeDivision);
    }
  };

  // Handle Load Quote from History
  const handleLoadQuote = (loadedQuote: Quotation) => {
    const norm = normalizeQuote(loadedQuote);
    const div: QuoteDivision = norm.quoteDivision === 'tiles' ? 'tiles' : 'bathware';
    setActiveDivision(div);
    if (div === 'tiles') setTilesQuote(norm);
    else setQuote(norm);
    setActiveTab('builder');
    showToast(`Loaded ${div === 'tiles' ? 'Tiles' : 'Bathware'} Quote #${norm.quoteNumber} (v${norm.version})`);
  };

  // Handle Edit Quote from Welcome Page or History
  const handleEditQuote = async (quoteId: string) => {
    let target: Quotation | null = null;
    if (currentUser) {
      target = await loadQuotationFromFirestore(quoteId);
    }
    if (!target) {
      target = loadFullQuotation(quoteId);
    }
    if (target) {
      const norm = normalizeQuote(target);
      const div: QuoteDivision = norm.quoteDivision === 'tiles' ? 'tiles' : 'bathware';
      setActiveDivision(div);
      if (div === 'tiles') setTilesQuote(norm);
      else setQuote(norm);
      setActiveTab('builder');
      showToast(`Loaded Quote #${norm.quoteNumber} (v${norm.version}) - Edit & Save as Rev v${norm.version + 1}`);
    }
  };

  // Handle Restore past quote version snapshot
  const handleRestoreQuoteVersion = async (versionRecord: QuoteVersionRecord) => {
    const authorName = userProfile?.displayName?.trim() || currentUser?.displayName?.trim() || currentUser?.email?.split('@')[0] || quote.salesExecutive || '';
    const authorEmail = currentUser?.email || quote.userEmail || '';
    
    const restoredQuote = restoreQuoteVersion(quote, versionRecord, authorName, authorEmail);
    
    try {
      if (currentUser) {
        await saveQuotationToFirestore(restoredQuote, false, authorName, authorEmail);
      }
      saveQuotation(restoredQuote, false, authorName, authorEmail);
    } catch (err) {
      console.warn("Restore firestore save warning:", err);
      saveQuotation(restoredQuote, false, authorName, authorEmail);
    }
    
    setQuote(restoredQuote);
    showToast(`Restored v${versionRecord.version} -> New Active Rev v${restoredQuote.version}`);
  };

  // Save Showroom info
  const handleSaveShowroom = (info: ShowroomInfo) => {
    setShowroom(info);
    saveShowroomInfo(info);
    showToast("Showroom details updated");
  };

  return (
    <div className="min-h-screen bg-[#FAFAF9] flex flex-col font-sans text-[#1C1B1A]">
      
      {/* Global Toast */}
      {toastMessage && (
        <div className="fixed top-20 right-6 z-50 bg-[#1C1B1A] text-white px-4 py-3 rounded-xl shadow-lg border border-[#3D3B39] flex items-center space-x-2.5 text-xs font-medium animate-in fade-in slide-in-from-top-4 duration-150">
          <span className="w-2 h-2 rounded-full bg-[#3F7D58]"></span>
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Navigation Header */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        activeDivision={activeDivision}
        setActiveDivision={setActiveDivision}
        itemCount={totalItemCount}
        quoteNumber={currentDraft.quoteNumber}
        onNewQuote={handleNewQuoteClick}
      />

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        
        {/* Welcome Page Tab View */}
        {activeTab === 'welcome' && (
          <WelcomePage
            showroom={showroom}
            onCreateNewQuote={() => {
              setActiveDivision('bathware');
              if (getQuoteTotalItemCount(quote) === 0) {
                startFreshQuote('bathware');
              } else {
                setActiveTab('builder');
              }
            }}
            onCreateNewTilesQuote={() => {
              setActiveDivision('tiles');
              if (getQuoteTotalItemCount(tilesQuote) === 0) {
                startFreshQuote('tiles');
              } else {
                setActiveTab('builder');
              }
            }}
            onViewHistory={() => setActiveTab('history')}
            onEditQuote={handleEditQuote}
            onOpenCatalog={() => handleOpenCatalog()}
            onOpenSettings={() => setActiveTab('settings')}
          />
        )}

        {/* Quotations Section (Quotation Editor & Saved Quotes Library) */}
        {(activeTab === 'builder' || activeTab === 'history') && (
          <div className="space-y-4">
            {/* Quotations View Switcher Sub-nav */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 bg-white px-4 py-2.5 rounded-xl border border-[#E7E5E2] shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
              <div className="flex items-center space-x-2">
                <button
                  id="tab-quotation-editor"
                  onClick={() => setActiveTab('builder')}
                  className={`flex items-center space-x-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    activeTab === 'builder'
                      ? activeDivision === 'tiles'
                        ? 'bg-teal-700 text-white shadow-xs'
                        : 'bg-[#1E3A5F] text-white shadow-xs'
                      : 'text-[#6B6864] hover:text-[#1C1B1A] hover:bg-[#F5F4F0]'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{activeDivision === 'tiles' ? 'Tiles Selection Editor' : 'Bathware Quotation Editor'}</span>
                  <span className="font-mono text-[11px] opacity-80">(#{currentDraft.quoteNumber})</span>
                  {totalItemCount > 0 && (
                    <span className="bg-[#EBF1F7] text-[#1E3A5F] text-[10px] font-mono font-bold px-1.5 py-0.2 rounded-full ml-1">
                      {totalItemCount}
                    </span>
                  )}
                </button>

                <button
                  id="tab-saved-quotes-library"
                  onClick={() => setActiveTab('history')}
                  className={`flex items-center space-x-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    activeTab === 'history'
                      ? 'bg-[#1E3A5F] text-white shadow-xs'
                      : 'text-[#6B6864] hover:text-[#1C1B1A] hover:bg-[#F5F4F0]'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>Saved Quotes Library</span>
                </button>
              </div>

              <div className="hidden sm:flex items-center space-x-2">
                <button
                  onClick={handleNewQuoteClick}
                  className="bg-white hover:bg-[#F5F4F0] text-[#1C1B1A] border border-[#E7E5E2] font-semibold px-3 py-1.5 rounded-lg text-xs flex items-center space-x-1.5 transition-all cursor-pointer shadow-xs"
                  title="Initialize a new blank quotation"
                >
                  <PlusCircle className="w-3.5 h-3.5 text-[#1E3A5F]" />
                  <span>New {activeDivision === 'tiles' ? 'Tiles' : 'Bathware'} Quote</span>
                </button>
              </div>
            </div>

            {/* Active Sub-tab View */}
            {activeTab === 'builder' ? (
              activeDivision === 'tiles' ? (
                <Suspense fallback={<TabLoadingFallback />}>
                  <TilesBuilder
                    quote={tilesQuote}
                    showroom={showroom}
                    onChange={setTilesQuote}
                    onSaveQuote={handleSaveQuote}
                    onUpdatePipelineStatus={handleUpdatePipelineStatus}
                    onShowToast={showToast}
                  />
                </Suspense>
              ) : (
                <QuotationBuilder
                  quote={quote}
                  setQuote={setQuote}
                  showroom={showroom}
                  onSaveQuote={handleSaveQuote}
                  onRestoreVersion={handleRestoreQuoteVersion}
                  onOpenCatalog={handleOpenCatalog}
                />
              )
            ) : (
              <Suspense fallback={<TabLoadingFallback />}>
                <QuoteHistory
                  onLoadQuote={handleLoadQuote}
                  showroom={showroom}
                />
              </Suspense>
            )}
          </div>
        )}

        {/* Catalog Tab View */}
        {activeTab === 'catalog' && (
          <div className="space-y-6">
            {activeDivision === 'tiles' ? (
              <Suspense fallback={<TabLoadingFallback />}>
                <TilesCatalogPanel />
              </Suspense>
            ) : (
              <ProductSearch
                defaultDiscount={quote.defaultDiscountPercent}
              />
            )}
          </div>
        )}

        {/* Payments Tab View */}
        {activeTab === 'payments' && (
          <Suspense fallback={<TabLoadingFallback />}>
            <PaymentsDashboard showroom={showroom} />
          </Suspense>
        )}

        {/* Deliveries & Challans Tab View */}
        {activeTab === 'deliveries' && (
          <Suspense fallback={<TabLoadingFallback />}>
            <DeliveriesDashboard showroom={showroom} />
          </Suspense>
        )}

        {/* Settings View */}
        {activeTab === 'settings' && (
          <Suspense fallback={<TabLoadingFallback />}>
            <ShowroomSettingsModal
              showroom={showroom}
              onSaveShowroom={handleSaveShowroom}
            />
          </Suspense>
        )}

        {/* User Management & Approvals View */}
        {activeTab === 'users' && (
          <Suspense fallback={<TabLoadingFallback />}>
            <UserManagement />
          </Suspense>
        )}

      </main>


      {/* Floating Catalog Selection Modal */}
      {catalogModalOpen && (
        <Suspense fallback={null}>
          <ProductCatalogModal
            isOpen={catalogModalOpen}
            onClose={() => setCatalogModalOpen(false)}
            onAddItem={handleAddItem}
            defaultDiscount={quote.defaultDiscountPercent}
            sections={quote.sections}
            initialTargetSectionId={targetCatalogSectionId}
          />
        </Suspense>
      )}

      {/* New Quote Confirmation / Choice Modal */}
      {showNewQuoteModal && (
        <div className="fixed inset-0 z-50 bg-[#1C1B1A]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full border border-[#E7E5E2] overflow-hidden p-6 space-y-4">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-lg bg-[#EBF1F7] text-[#1E3A5F] flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-serif font-bold text-base text-[#1C1B1A]">
                  {activeDivision === 'tiles' ? 'Tiles Selection In Progress' : 'Quotation In Progress'}
                </h3>
                <p className="text-xs text-[#6B6864]">
                  Quote <span className="font-mono font-semibold">#{currentDraft.quoteNumber}</span> has {totalItemCount} item(s)
                </p>
              </div>
            </div>

            <p className="text-xs text-[#6B6864] leading-relaxed bg-[#FAFAF9] p-3.5 rounded-lg border border-[#E7E5E2]">
              You currently have an active {activeDivision === 'tiles' ? 'Tiles' : 'Bathware'} quotation with {totalItemCount} item(s). Would you like to continue editing it or start a fresh quotation?
            </p>

            <div className="flex flex-col gap-2 pt-2">
              <button
                onClick={() => {
                  setActiveTab('builder');
                  setShowNewQuoteModal(false);
                }}
                className="w-full bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-semibold py-2 px-4 rounded-lg text-xs transition-colors flex items-center justify-center space-x-2 cursor-pointer shadow-xs"
              >
                <span>Continue Current Quote (#{currentDraft.quoteNumber})</span>
              </button>

              <button
                onClick={() => startFreshQuote(activeDivision)}
                className="w-full bg-white hover:bg-[#F5F4F0] text-[#1C1B1A] border border-[#E7E5E2] font-semibold py-2 px-4 rounded-lg text-xs transition-colors flex items-center justify-center space-x-2 cursor-pointer shadow-xs"
              >
                <span>Start Fresh {activeDivision === 'tiles' ? 'Tiles' : 'Bathware'} Quotation</span>
              </button>

              <button
                onClick={() => setShowNewQuoteModal(false)}
                className="text-xs text-[#6B6864] hover:text-[#1C1B1A] font-medium py-1 text-center cursor-pointer transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer Branding */}
      <BrandLogosFooter showroom={showroom} />

    </div>
  );
}

export default App;
