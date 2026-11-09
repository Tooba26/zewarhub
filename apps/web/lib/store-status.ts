import type { StoreStatus } from '@zewarhub/contracts';
import type { Gem } from '@/components/ui/content';
import type { ApplicationStatus } from '@/components/ui/feedback';

/** Message keys for each status, shared by sellers and staff. */
export const STATUS_KEYS = {
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
  UNDER_REVIEW: 'underReview',
  MORE_INFO_REQUIRED: 'moreInfo',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  SUSPENDED: 'suspended',
} as const satisfies Record<StoreStatus, ApplicationStatus>;

/** Each status has its own gem tone, so a glance at a card says where a store stands. */
export const STATUS_GEM = {
  DRAFT: 'amethyst',
  SUBMITTED: 'sapphire',
  UNDER_REVIEW: 'sapphire',
  MORE_INFO_REQUIRED: 'gold',
  APPROVED: 'emerald',
  REJECTED: 'ruby',
  SUSPENDED: 'ruby',
} as const satisfies Record<StoreStatus, Gem>;
