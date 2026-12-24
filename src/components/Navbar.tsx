import React from 'react';
import { 
  FileText, 
  Search, 
  Settings, 
  PlusCircle, 
  Home, 
  LogOut,
  Users,
  Layers,
  Bath,
  IndianRupee,
  Truck
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { QuoteDivision } from '../types';

interface NavbarProps {
  activeTab: 'welcome' | 'builder' | 'catalog' | 'history' | 'payments' | 'deliveries' | 'settings' | 'users';
  setActiveTab: (tab: 'welcome' | 'builder' | 'catalog' | 'history' | 'payments' | 'deliveries' | 'settings' | 'users') => void;
  activeDivision: QuoteDivision;
  setActiveDivision: (div: QuoteDivision) => void;
  itemCount: number;
  quoteNumber: string;
  onNewQuote: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  activeDivision,
  setActiveDivision,
  itemCount,
  quoteNumber,
  onNewQuote
}) => {
  const { currentUser, userProfile, logout } = useAuth();
  const isAdmin = (currentUser?.email?.toLowerCase().trim() === 'kalliesjn007@gmail.com') || (userProfile?.role === 'admin');

  return (
    <header className="bg-white border-b border-[#E7E5E2] sticky top-0 z-40 shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-3">
          
          {/* Left Brand Identity - Architectural Studio Style */}
          <div 
            className="flex items-center gap-3 cursor-pointer shrink-0" 
            onClick={() => setActiveTab('welcome')}
            title="Go to Home"
          >
            <div className="w-9 h-9 rounded-lg border border-[#E7E5E2] bg-white p-1 flex items-center justify-center shadow-2xs">
              <img 
                src="/logos/logo_2_row1_col5.png?v=2" 
                alt="KP Studio Logo" 
                className="w-full h-full object-contain"
              />
            </div>
            <div className="flex flex-col">
              <div className="flex items-center gap-2">
                <span className="font-serif font-bold text-sm tracking-tight text-[#1C1B1A]">KP STUDIO</span>
                <div className="inline-flex items-center bg-[#F5F4F0] p-0.5 rounded-lg border border-[#E7E5E2]">
                  <button
                    type="button"
                    onClick={() => setActiveDivision('bathware')}
                    className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider cursor-pointer transition-all ${
                      activeDivision === 'bathware'
                        ? 'bg-[#1E3A5F] text-white shadow-2xs'
                        : 'text-[#6B6864] hover:text-[#1C1B1A]'
                    }`}
                    title="Bathware Division (GROHE / LIXIL / Astral)"
                  >
                    <Bath className="w-3 h-3" />
                    <span>Bathware</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveDivision('tiles')}
                    className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider cursor-pointer transition-all ${
                      activeDivision === 'tiles'
                        ? 'bg-[#1E3A5F] text-white shadow-2xs'
                        : 'text-[#6B6864] hover:text-[#1C1B1A]'
                    }`}
                    title="Tiles & Surfaces Division (Qutone / 6 Brands)"
                  >
                    <Layers className="w-3 h-3" />
                    <span>Tiles</span>
                  </button>
                </div>
              </div>
              <span className="text-[10px] text-[#6B6864] hidden sm:inline">
                {activeDivision === 'tiles' ? 'Tiles, Sinks & Adhesives Engine' : 'Bathware Quotation Engine'}
              </span>
            </div>
          </div>

          {/* Center Navigation Tabs - Clean, grouped items */}
          <nav className="hidden md:flex items-center space-x-1 bg-[#FAFAF9] p-1 rounded-xl border border-[#E7E5E2] shrink-0">
            <button
              id="nav-tab-home"
              onClick={() => setActiveTab('welcome')}
              className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'welcome'
                  ? 'bg-[#1E3A5F] text-white shadow-xs'
                  : 'text-[#6B6864] hover:text-[#1C1B1A] hover:bg-[#F5F4F0]'
              }`}
            >
              <Home className="w-3.5 h-3.5" />
              <span>Home</span>
            </button>

            <button
              id="nav-tab-quotations"
              onClick={() => {
                if (activeTab !== 'builder' && activeTab !== 'history') {
                  setActiveTab('builder');
                }
              }}
              className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                (activeTab === 'builder' || activeTab === 'history')
                  ? 'bg-[#1E3A5F] text-white shadow-xs'
                  : 'text-[#6B6864] hover:text-[#1C1B1A] hover:bg-[#F5F4F0]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Quotations</span>
              {itemCount > 0 && (
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                  (activeTab === 'builder' || activeTab === 'history')
                    ? 'bg-white text-[#1E3A5F]'
                    : 'bg-[#EBF1F7] text-[#1E3A5F]'
                }`}>
                  {itemCount}
                </span>
              )}
            </button>

            <button
              id="nav-tab-payments"
              onClick={() => setActiveTab('payments')}
              className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'payments'
                  ? 'bg-[#1E3A5F] text-white shadow-xs'
                  : 'text-[#6B6864] hover:text-[#1C1B1A] hover:bg-[#F5F4F0]'
              }`}
            >
              <IndianRupee className="w-3.5 h-3.5" />
              <span>Payments</span>
            </button>

            <button
              id="nav-tab-deliveries"
              onClick={() => setActiveTab('deliveries')}
              className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'deliveries'
                  ? 'bg-[#1E3A5F] text-white shadow-xs'
                  : 'text-[#6B6864] hover:text-[#1C1B1A] hover:bg-[#F5F4F0]'
              }`}
            >
              <Truck className="w-3.5 h-3.5" />
              <span>Deliveries</span>
            </button>

            <button
              id="nav-tab-catalog"
              onClick={() => setActiveTab('catalog')}
              className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'catalog'
                  ? 'bg-[#1E3A5F] text-white shadow-xs'
                  : 'text-[#6B6864] hover:text-[#1C1B1A] hover:bg-[#F5F4F0]'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              <span>Catalog</span>
            </button>

            {isAdmin && (
              <button
                id="nav-tab-team"
                onClick={() => setActiveTab('users')}
                className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === 'users'
                    ? 'bg-[#1E3A5F] text-white shadow-xs'
                    : 'text-[#6B6864] hover:text-[#1C1B1A] hover:bg-[#F5F4F0]'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Team</span>
              </button>
            )}

            <button
              id="nav-tab-settings"
              onClick={() => setActiveTab('settings')}
              className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'settings'
                  ? 'bg-[#1E3A5F] text-white shadow-xs'
                  : 'text-[#6B6864] hover:text-[#1C1B1A] hover:bg-[#F5F4F0]'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Settings</span>
            </button>
          </nav>

          {/* Right Action Bar */}
          <div className="flex items-center gap-2.5 shrink-0">
            
            {/* Current Quote Tag */}
            <div className="hidden lg:flex items-center gap-1.5 bg-[#FAFAF9] px-3 py-1.5 rounded-lg border border-[#E7E5E2] text-xs">
              <span className="text-[11px] text-[#6B6864]">Active Quote:</span>
              <span className="font-mono font-bold text-[#1E3A5F] text-[11px]">#{quoteNumber}</span>
            </div>

            {/* Cloud User Profile Widget */}
            <div className="flex items-center space-x-2 bg-[#FAFAF9] py-1.5 px-2.5 rounded-lg border border-[#E7E5E2]">
              <div className="w-2 h-2 rounded-full bg-[#3F7D58] shrink-0" title="Connected to Supabase Cloud" />
              <div className="text-xs font-medium text-[#1C1B1A] truncate max-w-[80px] sm:max-w-[120px]">
                {currentUser?.displayName || currentUser?.email?.split('@')[0] || 'Team User'}
              </div>
              <button
                onClick={async () => {
                  if (confirm('Do you want to log out from KP Studio?')) {
                    await logout();
                  }
                }}
                title="Sign Out"
                className="text-[#6B6864] hover:text-[#A8443A] p-0.5 rounded transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* New Quote Button */}
            <button
              id="btn-new-quote"
              onClick={onNewQuote}
              className="bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-semibold px-3.5 py-1.5 rounded-lg text-xs flex items-center space-x-1.5 transition-all shadow-xs active:scale-95 cursor-pointer shrink-0"
              title="Start a new clean quotation"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">New Quote</span>
            </button>
          </div>

        </div>
      </div>

      {/* Mobile Tab Strip */}
      <div className="md:hidden flex items-center justify-around bg-white px-2 py-2 border-t border-[#E7E5E2] text-xs">
        <button
          onClick={() => setActiveTab('welcome')}
          className={`flex flex-col items-center py-1 px-2 rounded-lg ${activeTab === 'welcome' ? 'text-[#1E3A5F] font-bold' : 'text-[#6B6864]'}`}
        >
          <Home className="w-4 h-4" />
          <span className="text-[10px] mt-0.5">Home</span>
        </button>
        <button
          onClick={() => {
            if (activeTab !== 'builder' && activeTab !== 'history') {
              setActiveTab('builder');
            }
          }}
          className={`flex flex-col items-center py-1 px-2 rounded-lg ${(activeTab === 'builder' || activeTab === 'history') ? 'text-[#1E3A5F] font-bold' : 'text-[#6B6864]'}`}
        >
          <FileText className="w-4 h-4" />
          <span className="text-[10px] mt-0.5">Quotes</span>
        </button>
        <button
          onClick={() => setActiveTab('payments')}
          className={`flex flex-col items-center py-1 px-2 rounded-lg ${activeTab === 'payments' ? 'text-[#1E3A5F] font-bold' : 'text-[#6B6864]'}`}
        >
          <IndianRupee className="w-4 h-4" />
          <span className="text-[10px] mt-0.5">Payments</span>
        </button>
        <button
          onClick={() => setActiveTab('deliveries')}
          className={`flex flex-col items-center py-1 px-2 rounded-lg ${activeTab === 'deliveries' ? 'text-[#1E3A5F] font-bold' : 'text-[#6B6864]'}`}
        >
          <Truck className="w-4 h-4" />
          <span className="text-[10px] mt-0.5">Deliveries</span>
        </button>
        <button
          onClick={() => setActiveTab('catalog')}
          className={`flex flex-col items-center py-1 px-2 rounded-lg ${activeTab === 'catalog' ? 'text-[#1E3A5F] font-bold' : 'text-[#6B6864]'}`}
        >
          <Search className="w-4 h-4" />
          <span className="text-[10px] mt-0.5">Catalog</span>
        </button>
        {isAdmin && (
          <button
            onClick={() => setActiveTab('users')}
            className={`flex flex-col items-center py-1 px-2 rounded-lg ${activeTab === 'users' ? 'text-[#1E3A5F] font-bold' : 'text-[#6B6864]'}`}
          >
            <Users className="w-4 h-4" />
            <span className="text-[10px] mt-0.5">Team</span>
          </button>
        )}
        <button
          onClick={() => setActiveTab('settings')}
          className={`flex flex-col items-center py-1 px-2 rounded-lg ${activeTab === 'settings' ? 'text-[#1E3A5F] font-bold' : 'text-[#6B6864]'}`}
        >
          <Settings className="w-4 h-4" />
          <span className="text-[10px] mt-0.5">Settings</span>
        </button>
      </div>
    </header>
  );
};


