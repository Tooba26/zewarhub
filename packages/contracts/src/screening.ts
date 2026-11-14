import { z } from 'zod';
import type { StoreStatus } from './stores.js';

// ---- Risk rules ---------------------------------------------------------------------------------

/**
 * The plan's starting rules (section 6). Points order the review queue and explain themselves to
 * reviewers. They never change a store's status: screening has no access to the workflow.
 */
export const RISK_RULES = {
  IDENTITY_DOCUMENT_SHARED: { points: 40 },
  BANK_ACCOUNT_SHARED: { points: 35 },
  LINKED_TO_CLOSED_STORE: { points: 30 },
  PHONE_SHARED: { points: 20 },
  IMAGES_MATCH_OTHER_STORE: { points: 20 },
  DOMAIN_NOT_PROVEN: { points: 15 },
  DOMAIN_RECENTLY_REGISTERED: { points: 15 },
  NO_VALID_HTTPS: { points: 5 },
  IMAGES_FOUND_ONLINE: { points: 10 },
} as const;
export type RiskRuleId = keyof typeof RISK_RULES;
export const RISK_RULE_IDS = Object.keys(RISK_RULES) as RiskRuleId[];

/** Bumped whenever rules or points change, and stored with every assessment. */
export const RISK_RULE_VERSION = 2;

export const RISK_BANDS = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type RiskBand = (typeof RISK_BANDS)[number];

export function riskBand(score: number): RiskBand {
  if (score >= 40) return 'HIGH';
  if (score >= 15) return 'MEDIUM';
  return 'LOW';
}

/** What two stores were found to share. Never shown to either store, only to staff. */
export const MATCH_KINDS = [
  'DOCUMENT_FILE',
  'DOCUMENT_IMAGE',
  'PRODUCT_IMAGE',
  'CNIC',
  'NTN',
  'IBAN',
  'OWNER_PHONE',
  'BUSINESS_PHONE',
  'EMAIL',
  'DOMAIN',
  'INSTAGRAM',
  'NAME',
] as const;
export type MatchKind = (typeof MATCH_KINDS)[number];

/** Strong identifiers point to the same person or business; the others can be coincidence. */
export const STRONG_MATCHES: readonly MatchKind[] = [
  'DOCUMENT_FILE',
  'DOCUMENT_IMAGE',
  'CNIC',
  'NTN',
  'IBAN',
  'OWNER_PHONE',
  'BUSINESS_PHONE',
];

export interface StoreMatch {
  storeId: string;
  storeName: string;
  status: StoreStatus;
  kinds: MatchKind[];
}

export type DomainAge =
  | { state: 'known'; registeredAt: string; days: number }
  | { state: 'unknown'; lookupUrl: string | null };

export interface WebsiteCheck {
  domain: string;
  https: 'valid' | 'invalid' | 'unreachable';
  age: DomainAge;
  proven: boolean;
  checkedAt: string;
}

export interface RiskReason {
  rule: RiskRuleId;
  points: number;
  /** Plain facts for the reviewer: matched stores, dates, what was checked. */
  evidence: Record<string, unknown>;
}

export interface RiskAssessment {
  id: string;
  version: number;
  ruleVersion: number;
  score: number;
  band: RiskBand;
  reasons: RiskReason[];
  matches: StoreMatch[];
  website: WebsiteCheck | null;
  createdAt: string;
}

// ---- Domain verification ------------------------------------------------------------------------

export interface DomainVerification {
  domain: string;
  /** Put this in a TXT record at `_zewarhub.<domain>`, or in the well-known file. */
  token: string;
  txtName: string;
  txtValue: string;
  fileUrl: string;
  verifiedAt: string | null;
  method: 'DNS' | 'FILE' | null;
  lastCheckedAt: string | null;
}

// ---- Reports from the public --------------------------------------------------------------------

export const REPORT_CATEGORIES = [
  'COUNTERFEIT',
  'MISLEADING_PURITY',
  'NOT_DELIVERED',
  'IMPERSONATION',
  'PROHIBITED_ITEMS',
  'OTHER',
] as const;
export const reportCategorySchema = z.enum(REPORT_CATEGORIES);
export type ReportCategory = z.infer<typeof reportCategorySchema>;

export const createReportSchema = z
  .object({
    category: reportCategorySchema,
    details: z.string().trim().min(20).max(2000),
    reporterEmail: z.email().trim().toLowerCase().max(254).optional(),
    /** The CAPTCHA token from the form. */
    captcha: z.string().min(1).max(4096),
  })
  .strict();
export type CreateReport = z.infer<typeof createReportSchema>;

export const REPORT_STATUSES = ['OPEN', 'ACTIONED', 'DISMISSED'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const resolveReportSchema = z
  .object({
    outcome: z.enum(['ACTIONED', 'DISMISSED']),
    note: z.string().trim().min(5).max(2000),
  })
  .strict();
export type ResolveReport = z.infer<typeof resolveReportSchema>;

export interface StoreReport {
  id: string;
  storeId: string;
  storeName: string;
  storeStatus: StoreStatus;
  category: ReportCategory;
  details: string;
  /** Staff only. */
  reporterEmail: string | null;
  status: ReportStatus;
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

// ---- Appeals ------------------------------------------------------------------------------------

export const createAppealSchema = z
  .object({ message: z.string().trim().min(20).max(4000) })
  .strict();
export type CreateAppeal = z.infer<typeof createAppealSchema>;

export const APPEAL_STATUSES = ['OPEN', 'GRANTED', 'DENIED'] as const;
export type AppealStatus = (typeof APPEAL_STATUSES)[number];

export const decideAppealSchema = z
  .object({
    outcome: z.enum(['GRANTED', 'DENIED']),
    response: z.string().trim().min(5).max(2000),
  })
  .strict();
export type DecideAppeal = z.infer<typeof decideAppealSchema>;

export interface Appeal {
  id: string;
  storeId: string;
  /** The status being appealed: REJECTED or SUSPENDED. */
  against: StoreStatus;
  message: string;
  status: AppealStatus;
  response: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface StaffAppeal extends Appeal {
  storeName: string;
  storeStatus: StoreStatus;
  decisionReason: string | null;
}

// ---- Public store page --------------------------------------------------------------------------

export interface PublicStore {
  id: string;
  name: string;
  storeTypes: string[];
  city: string | null;
  /** Suspended stores read as "currently unavailable", with no accusation. */
  available: boolean;
}
