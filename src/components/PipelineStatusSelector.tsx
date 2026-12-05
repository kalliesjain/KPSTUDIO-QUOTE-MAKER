import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check, Flame, Clock, Snowflake, Trophy, XCircle, FileEdit } from 'lucide-react';
import { PipelineStatus } from '../types';
import { PIPELINE_STATUSES, getPipelineStatusConfig, normalizePipelineStatus } from '../utils/pipelineUtils';

interface PipelineStatusSelectorProps {
  status?: PipelineStatus | string | null;
  onChange: (status: PipelineStatus) => void | Promise<void>;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  stopPropagation?: boolean;
}

export const PipelineStatusSelector: React.FC<PipelineStatusSelectorProps> = ({
  status,
  onChange,
  disabled = false,
  size = 'sm',
  className = '',
  stopPropagation = true
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const currentConfig = getPipelineStatusConfig(status);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const handleSelect = async (newStatus: PipelineStatus, e: React.MouseEvent) => {
    if (stopPropagation) {
      e.stopPropagation();
    }
    setIsOpen(false);
    if (normalizePipelineStatus(status) === newStatus) return;

    try {
      setIsUpdating(true);
      await onChange(newStatus);
    } catch (err) {
      console.error('Failed to update pipeline status:', err);
    } finally {
      setIsUpdating(false);
    }
  };

  const getStatusIcon = (st: PipelineStatus) => {
    switch (st) {
      case 'Hot Lead':
        return <Flame className="w-3.5 h-3.5 text-[#EA580C]" />;
      case 'Warm Lead':
        return <Clock className="w-3.5 h-3.5 text-[#D97706]" />;
      case 'Cold Lead':
        return <Snowflake className="w-3.5 h-3.5 text-[#64748B]" />;
      case 'Won':
        return <Trophy className="w-3.5 h-3.5 text-[#16A34A]" />;
      case 'Lost':
        return <XCircle className="w-3.5 h-3.5 text-[#DC2626]" />;
      case 'Draft':
      default:
        return <FileEdit className="w-3.5 h-3.5 text-[#8C8883]" />;
    }
  };

  const isSmall = size === 'sm';

  return (
    <div 
      ref={dropdownRef} 
      className={`relative inline-block text-left ${className}`}
      onClick={(e) => stopPropagation && e.stopPropagation()}
    >
      <button
        type="button"
        disabled={disabled || isUpdating}
        onClick={(e) => {
          if (stopPropagation) e.stopPropagation();
          setIsOpen(!isOpen);
        }}
        className={`inline-flex items-center justify-between gap-1.5 font-medium rounded-md border transition-all cursor-pointer shadow-2xs select-none disabled:opacity-50 disabled:cursor-not-allowed ${
          currentConfig.badgeClass
        } ${
          isSmall ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
        } ${isOpen ? 'ring-2 ring-[#1E3A5F]/30' : ''}`}
        title="Click to update quotation pipeline stage"
      >
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${currentConfig.dotColor} ${isUpdating ? 'animate-ping' : ''}`}></span>
          <span className="font-semibold">{currentConfig.label}</span>
        </span>
        <ChevronDown className={`w-3 h-3 transition-transform text-current opacity-70 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div className="absolute left-0 mt-1 w-56 rounded-xl bg-white shadow-xl border border-[#E7E5E2] py-1.5 z-50 text-xs focus:outline-none animate-in fade-in zoom-in-95 duration-100 divide-y divide-[#F5F4F0]">
          <div className="px-3 py-1.5 text-[10px] font-bold text-[#6B6864] uppercase tracking-wider bg-[#FAFAF9]">
            Change Pipeline Stage
          </div>
          
          <div className="py-1">
            {PIPELINE_STATUSES.map((option) => {
              const isSelected = normalizePipelineStatus(status) === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={(e) => handleSelect(option.value, e)}
                  className={`w-full text-left px-3 py-2 flex items-start gap-2.5 hover:bg-[#FAFAF9] transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#F0EFEA]/60 font-semibold' : 'text-[#1C1B1A]'
                  }`}
                >
                  <div className="mt-0.5 shrink-0">
                    {getStatusIcon(option.value)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <span className={`text-xs font-semibold ${isSelected ? 'text-[#1C1B1A]' : 'text-[#1C1B1A]'}`}>
                        {option.label}
                      </span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-[#1E3A5F] shrink-0 ml-1.5" />}
                    </div>
                    <p className="text-[10px] text-[#6B6864] line-clamp-1 mt-0.5 leading-tight">
                      {option.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
