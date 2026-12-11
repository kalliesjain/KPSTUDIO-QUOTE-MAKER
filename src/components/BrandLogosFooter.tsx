import React from 'react';
import { ShieldCheck, Award, MapPin, Phone, Mail } from 'lucide-react';
import { ShowroomInfo } from '../types';

interface BrandLogosFooterProps {
  showroom: ShowroomInfo;
}

export const BrandLogosFooter: React.FC<BrandLogosFooterProps> = ({ showroom }) => {
  return (
    <footer className="bg-slate-900 text-slate-400 py-8 px-4 mt-12 border-t border-slate-800 text-xs">
      <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-6 items-center justify-between">
        
        {/* Left Column */}
        <div>
          <div className="flex items-center space-x-2 text-white font-bold text-base">
            <div className="w-8 h-8 rounded-lg bg-white p-0.5 flex items-center justify-center">
              <img 
                src="/logos/logo_2_row1_col5.png?v=2" 
                alt="KP Studio Logo" 
                className="w-full h-full object-contain"
              />
            </div>
            <span>KP STUDIO SURAT</span>
          </div>
          <p className="mt-1 text-slate-400 text-xs">
            {showroom.tagline}
          </p>
          <p className="text-[11px] text-slate-500 mt-2">
            © {new Date().getFullYear()} KP Studio. All rights reserved. Authorised GROHE & LIXIL Partner.
          </p>
        </div>

        {/* Center Badges */}
        <div className="flex items-center justify-center space-x-6 text-center">
          <div className="flex flex-col items-center">
            <ShieldCheck className="w-6 h-6 text-sky-400 mb-1" />
            <span className="font-bold text-white text-[11px]">100% Genuine GROHE</span>
            <span className="text-[10px] text-slate-500">Official Warranty</span>
          </div>

          <div className="flex flex-col items-center">
            <Award className="w-6 h-6 text-amber-400 mb-1" />
            <span className="font-bold text-white text-[11px]">Luxury Showroom</span>
            <span className="text-[10px] text-slate-500">Surat, Gujarat</span>
          </div>
        </div>

        {/* Right Info */}
        <div className="md:text-right space-y-1 text-xs">
          <div className="text-white font-semibold flex items-center md:justify-end gap-1">
            <MapPin className="w-3.5 h-3.5 text-sky-400" />
            <span>B1,2 Rotliwala Compound, Komal Circle, Bamroli Rd, Surat</span>
          </div>
          <div className="flex items-center md:justify-end gap-1">
            <Phone className="w-3.5 h-3.5 text-sky-400" />
            <span>{showroom.phone}</span>
          </div>
          <div className="flex items-center md:justify-end gap-1">
            <Mail className="w-3.5 h-3.5 text-sky-400" />
            <span>{showroom.email}</span>
          </div>
        </div>

      </div>
    </footer>
  );
};
