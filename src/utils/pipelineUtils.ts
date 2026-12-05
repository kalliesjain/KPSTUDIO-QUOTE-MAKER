import { PipelineStatus } from '../types';

export interface PipelineStatusConfig {
  value: PipelineStatus;
  label: string;
  badgeClass: string;
  badgeActiveRing: string;
  pillBg: string;
  pillText: string;
  pillBorder: string;
  dotColor: string;
  description: string;
}

export const PIPELINE_STATUSES: PipelineStatusConfig[] = [
  {
    value: 'Draft',
    label: 'Draft',
    badgeClass: 'bg-[#F0EFEA] text-[#55524E] border-[#DCDAD5] hover:bg-[#E7E5E0]',
    badgeActiveRing: 'ring-2 ring-[#55524E]',
    pillBg: 'bg-[#F0EFEA]',
    pillText: 'text-[#55524E]',
    pillBorder: 'border-[#DCDAD5]',
    dotColor: 'bg-[#8C8883]',
    description: 'Under draft / proposal in progress'
  },
  {
    value: 'Hot Lead',
    label: 'Hot Lead',
    badgeClass: 'bg-[#FFF4EC] text-[#B94A14] border-[#FCD2B8] hover:bg-[#FFE8D6]',
    badgeActiveRing: 'ring-2 ring-[#B94A14]',
    pillBg: 'bg-[#FFF4EC]',
    pillText: 'text-[#B94A14]',
    pillBorder: 'border-[#FCD2B8]',
    dotColor: 'bg-[#EA580C]',
    description: 'Client actively engaged, high closure probability'
  },
  {
    value: 'Warm Lead',
    label: 'Warm Lead',
    badgeClass: 'bg-[#FEF8E7] text-[#976008] border-[#FCE5A4] hover:bg-[#FEF1CD]',
    badgeActiveRing: 'ring-2 ring-[#976008]',
    pillBg: 'bg-[#FEF8E7]',
    pillText: 'text-[#976008]',
    pillBorder: 'border-[#FCE5A4]',
    dotColor: 'bg-[#D97706]',
    description: 'Interested client, regular follow-up'
  },
  {
    value: 'Cold Lead',
    label: 'Cold Lead',
    badgeClass: 'bg-[#F1F5F9] text-[#475569] border-[#CBD5E1] hover:bg-[#E2E8F0]',
    badgeActiveRing: 'ring-2 ring-[#475569]',
    pillBg: 'bg-[#F1F5F9]',
    pillText: 'text-[#475569]',
    pillBorder: 'border-[#CBD5E1]',
    dotColor: 'bg-[#64748B]',
    description: 'Proposal sent, client currently quiet'
  },
  {
    value: 'Won',
    label: 'Won',
    badgeClass: 'bg-[#EBF7EE] text-[#1E6B38] border-[#BDE7C7] hover:bg-[#DBF2DF]',
    badgeActiveRing: 'ring-2 ring-[#1E6B38]',
    pillBg: 'bg-[#EBF7EE]',
    pillText: 'text-[#1E6B38]',
    pillBorder: 'border-[#BDE7C7]',
    dotColor: 'bg-[#16A34A]',
    description: 'Order confirmed & won'
  },
  {
    value: 'Lost',
    label: 'Lost',
    badgeClass: 'bg-[#FDF0F0] text-[#9B1C1C] border-[#F8B4B4] hover:bg-[#FCE2E2]',
    badgeActiveRing: 'ring-2 ring-[#9B1C1C]',
    pillBg: 'bg-[#FDF0F0]',
    pillText: 'text-[#9B1C1C]',
    pillBorder: 'border-[#F8B4B4]',
    dotColor: 'bg-[#DC2626]',
    description: 'Client declined or chose elsewhere'
  }
];

export function getPipelineStatusConfig(status?: string | null): PipelineStatusConfig {
  if (!status) return PIPELINE_STATUSES[0];
  const found = PIPELINE_STATUSES.find(
    s => s.value.toLowerCase() === status.toLowerCase()
  );
  return found || PIPELINE_STATUSES[0];
}

export function normalizePipelineStatus(status?: string | null): PipelineStatus {
  if (!status) return 'Draft';
  const found = PIPELINE_STATUSES.find(
    s => s.value.toLowerCase() === status.toLowerCase()
  );
  return found ? found.value : 'Draft';
}
