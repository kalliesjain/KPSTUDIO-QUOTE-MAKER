import React, { useState, useEffect } from 'react';
import { X, Calendar, MessageSquarePlus, Clock } from 'lucide-react';
import { FollowUpChannel, PipelineStatus } from '../types';
import { FOLLOW_UP_CHANNELS, addDaysToLocalIso, getLocalDateIso } from '../utils/followUpUtils';
import { PIPELINE_STATUSES } from '../utils/pipelineUtils';

interface FollowUpModalProps {
  isOpen: boolean;
  onClose: () => void;
  quoteNumber: string;
  customerName: string;
  currentStage?: PipelineStatus;
  currentNextFollowUpDate?: string;
  onSubmit: (payload: {
    channel: FollowUpChannel;
    note: string;
    nextFollowUpDate: string;
    newStage?: PipelineStatus;
  }) => Promise<void>;
}

export const FollowUpModal: React.FC<FollowUpModalProps> = ({
  isOpen,
  onClose,
  quoteNumber,
  customerName,
  currentStage = 'Draft',
  currentNextFollowUpDate = '',
  onSubmit
}) => {
  const [channel, setChannel] = useState<FollowUpChannel>('Call');
  const [note, setNote] = useState('');
  const [nextFollowUpDate, setNextFollowUpDate] = useState(currentNextFollowUpDate || addDaysToLocalIso(2));
  const [stage, setStage] = useState<PipelineStatus>(currentStage);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setChannel('Call');
      setNote('');
      setNextFollowUpDate(currentNextFollowUpDate || addDaysToLocalIso(2));
      setStage(currentStage);
      setError(null);
    }
  }, [isOpen, currentStage, currentNextFollowUpDate]);

  if (!isOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) {
      setError('Please enter a short note about this follow-up.');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      await onSubmit({
        channel,
        note: note.trim(),
        nextFollowUpDate: nextFollowUpDate.trim(),
        newStage: stage !== currentStage ? stage : undefined
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save follow-up. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#1C1B1A]/45 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl shadow-xl max-w-lg w-full border border-[#E7E5E2] overflow-hidden animate-in zoom-in-95 duration-150">
        <div className="bg-[#1E3A5F] text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center">
              <MessageSquarePlus className="w-4 h-4 text-white" />
            </div>
            <div>
              <h3 className="font-serif font-bold text-sm text-white">Log Team Follow-Up</h3>
              <p className="text-[11px] text-white/75 font-mono">
                #{quoteNumber} • {customerName || 'Valued Client'}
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

        <form onSubmit={handleSave} className="p-5 space-y-4">
          {error && (
            <div className="p-2.5 rounded-lg bg-[#FDF0F0] border border-[#F8B4B4] text-[#9B1C1C] text-xs font-medium">
              {error}
            </div>
          )}

          {/* Channel Selection */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6B6864] mb-1.5">
              Follow-Up Channel
            </label>
            <div className="flex flex-wrap gap-1.5">
              {FOLLOW_UP_CHANNELS.map((ch) => (
                <button
                  key={ch.value}
                  type="button"
                  onClick={() => setChannel(ch.value)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                    channel === ch.value
                      ? 'bg-[#1E3A5F] text-white border-[#1E3A5F] shadow-xs'
                      : 'bg-[#FAFAF9] text-[#1C1B1A] border-[#E7E5E2] hover:border-[#1E3A5F]/40'
                  }`}
                >
                  {ch.label}
                </button>
              ))}
            </div>
          </div>

          {/* Outcome / Note */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6B6864] mb-1.5">
              Discussion / Outcome Note
            </label>
            <textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g., Shared v2 PDF on WhatsApp; client visiting showroom on Saturday with architect..."
              className="w-full px-3 py-2 bg-[#FAFAF9] border border-[#E7E5E2] rounded-xl text-xs text-[#1C1B1A] placeholder-[#9A9792] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
              autoFocus
            />
          </div>

          {/* Next Follow-Up Date + Quick Chips */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6B6864] mb-1.5 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-[#1E3A5F]" />
              <span>Next Follow-Up Reminder</span>
            </label>
            <div className="flex flex-wrap items-center gap-1.5 mb-2">
              {[
                { label: 'Today', val: getLocalDateIso() },
                { label: 'Tomorrow', val: addDaysToLocalIso(1) },
                { label: '+3 Days', val: addDaysToLocalIso(3) },
                { label: '+7 Days', val: addDaysToLocalIso(7) },
                { label: 'Clear', val: '' }
              ].map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => setNextFollowUpDate(chip.val)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-all cursor-pointer ${
                    nextFollowUpDate === chip.val
                      ? 'bg-[#EBF1F7] text-[#1E3A5F] border-[#1E3A5F]'
                      : 'bg-white text-[#6B6864] border-[#E7E5E2] hover:bg-[#FAFAF9]'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
            <div className="relative">
              <Calendar className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#9A9792] pointer-events-none" />
              <input
                type="date"
                value={nextFollowUpDate}
                onChange={(e) => setNextFollowUpDate(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 bg-[#FAFAF9] border border-[#E7E5E2] rounded-lg text-xs font-mono text-[#1C1B1A] focus:outline-none focus:border-[#1E3A5F] focus:bg-white"
              />
            </div>
          </div>

          {/* Optional Stage Update */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6B6864] mb-1.5">
              Update Pipeline Stage (Optional)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {PIPELINE_STATUSES.map((st) => (
                <button
                  key={st.value}
                  type="button"
                  onClick={() => setStage(st.value)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border flex items-center gap-1.5 transition-all cursor-pointer ${
                    stage === st.value
                      ? `${st.pillBg} ${st.pillText} ${st.pillBorder} ring-1 ring-[#1E3A5F]`
                      : 'bg-[#FAFAF9] text-[#6B6864] border-[#E7E5E2] hover:bg-white'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${st.dotColor}`} />
                  <span>{st.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-[#E7E5E2] flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold text-[#6B6864] bg-[#FAFAF9] hover:bg-[#F0EFEA] border border-[#E7E5E2] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#1E3A5F] hover:bg-[#162D4A] disabled:opacity-50 flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              {isSaving && (
                <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              )}
              <span>{isSaving ? 'Saving...' : 'Save Follow-Up'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
