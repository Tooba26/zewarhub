import { z } from 'zod';
import type { Appeal, RiskAssessment, RiskBand, StoreReport } from './screening.js';
import { storeStatusSchema, storeTypeSchema, type StoreStatus } from './stores.js';

// ---- The status workflow ------------------------------------------------------------------------

/** Who may make a status change. Owners act on their own store; staff act through the admin tools. */
export type TransitionActor = 'OWNER' | 'REVIEWER' | 'ADMIN';

export interface Transition {
  from: StoreStatus;
  to: StoreStatus;
  by: TransitionActor;
  /** A written reason is required, and the seller sees it. */
  reason: boolean;
}

/**
 * Every allowed status change (plan section 6). Anything not listed is refused with 409. Risk
 * scoring never appears here: only a person can change a store's status.
 */
export const TRANSITIONS: readonly Transition[] = [
  { from: 'DRAFT', to: 'SUBMITTED', by: 'OWNER', reason: false },
  { from: 'MORE_INFO_REQUIRED', to: 'SUBMITTED', by: 'OWNER', reason: false },
  { from: 'SUBMITTED', to: 'UNDER_REVIEW', by: 'REVIEWER', reason: false },
  { from: 'UNDER_REVIEW', to: 'MORE_INFO_REQUIRED', by: 'REVIEWER', reason: true },
  { from: 'UNDER_REVIEW', to: 'APPROVED', by: 'ADMIN', reason: true },
  { from: 'UNDER_REVIEW', to: 'REJECTED', by: 'ADMIN', reason: true },
  { from: 'APPROVED', to: 'SUSPENDED', by: 'ADMIN', reason: true },
  { from: 'SUSPENDED', to: 'UNDER_REVIEW', by: 'ADMIN', reason: true },
  { from: 'SUSPENDED', to: 'REJECTED', by: 'ADMIN', reason: true },
  { from: 'REJECTED', to: 'UNDER_REVIEW', by: 'ADMIN', reason: true },
];

export function findTransition(from: StoreStatus, to: StoreStatus): Transition | undefined {
  return TRANSITIONS.find((t) => t.from === from && t.to === to);
}

/** Staff transitions open to someone with this platform role, from this status. */
export function staffTransitions(from: StoreStatus, role: 'REVIEWER' | 'ADMIN'): Transition[] {
  return TRANSITIONS.filter(
    (t) => t.from === from && t.by !== 'OWNER' && (role === 'ADMIN' || t.by === 'REVIEWER'),
  );
}

/** The seller can change the application only while it is with them. */
export const EDITABLE_STATUSES: readonly StoreStatus[] = ['DRAFT', 'MORE_INFO_REQUIRED'];

// ---- Application fields -------------------------------------------------------------------------

export const BUSINESS_KINDS = ['SOLE_PROPRIETOR', 'PARTNERSHIP', 'COMPANY'] as const;
export const businessKindSchema = z.enum(BUSINESS_KINDS);

export const PROVINCES = [
  'PUNJAB',
  'SINDH',
  'KHYBER_PAKHTUNKHWA',
  'BALOCHISTAN',
  'ISLAMABAD',
  'GILGIT_BALTISTAN',
  'AZAD_KASHMIR',
] as const;
export const provinceSchema = z.enum(PROVINCES);

/** Documents a store attaches to its application. One file per kind. */
export const DOCUMENT_KINDS = [
  'CNIC_FRONT',
  'CNIC_BACK',
  'PROOF_OF_ADDRESS',
  'TAX_REGISTRATION',
] as const;
export const documentKindSchema = z.enum(DOCUMENT_KINDS);
export type DocumentKind = z.infer<typeof documentKindSchema>;
export const REQUIRED_DOCUMENT_KINDS: readonly DocumentKind[] = [
  'CNIC_FRONT',
  'CNIC_BACK',
  'PROOF_OF_ADDRESS',
];

/** 13 digits, written with or without the usual dashes: 12345-1234567-1. */
export const CNIC_PATTERN = /^\d{5}-?\d{7}-?\d$/;
/** FBR NTN: 7 digits and an optional check digit, 1234567-8. */
export const NTN_PATTERN = /^\d{7}(-?\d)?$/;
/** Pakistani numbers in international form: mobiles and landlines. */
export const PK_PHONE_PATTERN = /^\+92\d{9,10}$/;
const HANDLE_PATTERN = /^[A-Za-z0-9._]{1,30}$/;

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const httpsUrl = z
  .url()
  .max(300)
  .refine((value) => value.startsWith('https://'), 'must start with https://');

/**
 * The fields of an application. Every field may be empty while it is a draft; submitting checks
 * that the required ones are filled. CNIC and NTN are write-only: they are encrypted at rest and
 * only their last four characters come back.
 */
export const applicationFieldsSchema = z.object({
  storeTypes: z
    .array(storeTypeSchema)
    .min(1)
    .max(3)
    .refine((types) => new Set(types).size === types.length, 'must not repeat'),
  legalName: text(2, 120),
  businessKind: businessKindSchema,
  description: text(20, 1000),
  yearsInBusiness: z.number().int().min(0).max(150),
  province: provinceSchema,
  city: text(2, 80),
  addressLine: text(5, 200),
  hasPhysicalShop: z.boolean(),
  contactPhone: z.string().trim().regex(PK_PHONE_PATTERN, 'must be a +92 number'),
  contactEmail: z.email().trim().toLowerCase().max(254),
  website: httpsUrl,
  instagram: z
    .string()
    .trim()
    .transform((value) => value.replace(/^@/, ''))
    .pipe(z.string().regex(HANDLE_PATTERN, 'must be an Instagram handle')),
  facebook: httpsUrl,
});
export type ApplicationFields = z.infer<typeof applicationFieldsSchema>;
export type ApplicationFieldKey = keyof ApplicationFields;
export const APPLICATION_FIELD_KEYS = Object.keys(
  applicationFieldsSchema.shape,
) as ApplicationFieldKey[];

/** Required to submit. Website and social links stay optional: having no website is not a risk. */
export const REQUIRED_FIELDS: readonly ApplicationFieldKey[] = [
  'storeTypes',
  'legalName',
  'businessKind',
  'description',
  'province',
  'city',
  'addressLine',
  'hasPhysicalShop',
  'contactPhone',
  'contactEmail',
];

export const applicationDocumentInputSchema = z.object({
  kind: documentKindSchema,
  fileId: z.uuid(),
});

/** A partial save. `null` clears a field. `version` guards against two tabs overwriting each other. */
const clearable = <T extends z.ZodType>(schema: T) => schema.nullable().optional();
const f = applicationFieldsSchema.shape;
export const updateApplicationSchema = z
  .object({
    version: z.number().int().min(0),
    storeTypes: clearable(f.storeTypes),
    legalName: clearable(f.legalName),
    businessKind: clearable(f.businessKind),
    description: clearable(f.description),
    yearsInBusiness: clearable(f.yearsInBusiness),
    province: clearable(f.province),
    city: clearable(f.city),
    addressLine: clearable(f.addressLine),
    hasPhysicalShop: clearable(f.hasPhysicalShop),
    contactPhone: clearable(f.contactPhone),
    contactEmail: clearable(f.contactEmail),
    website: clearable(f.website),
    instagram: clearable(f.instagram),
    facebook: clearable(f.facebook),
    cnic: clearable(z.string().trim().regex(CNIC_PATTERN, 'must be 13 digits')),
    ntn: clearable(z.string().trim().regex(NTN_PATTERN, 'must be an NTN')),
    documents: z
      .array(applicationDocumentInputSchema)
      .max(DOCUMENT_KINDS.length)
      .refine(
        (docs) => new Set(docs.map((d) => d.kind)).size === docs.length,
        'one document per kind',
      )
      .optional(),
  })
  .strict();
export type UpdateApplication = z.infer<typeof updateApplicationSchema>;

export const submitApplicationSchema = z
  .object({
    version: z.number().int().min(0),
    /** The owner confirms the details are true and that they may sell what they list. */
    declaration: z.literal(true),
  })
  .strict();
export type SubmitApplication = z.infer<typeof submitApplicationSchema>;

/**
 * What still blocks a submission. Field keys, `cnic`, `phoneVerified`, `documents.<KIND>` for a
 * missing document, and `documentsChecking` while an attached file is still being checked.
 */
export type ApplicationIssue = string;

export const applicationDocumentSchema = z.object({
  kind: documentKindSchema,
  fileId: z.uuid(),
  fileName: z.string(),
  status: z.enum(['AWAITING_UPLOAD', 'SCANNING', 'CLEAN', 'REJECTED']),
});
export type ApplicationDocument = z.infer<typeof applicationDocumentSchema>;

export const statusEventSchema = z.object({
  id: z.uuid(),
  from: storeStatusSchema,
  to: storeStatusSchema,
  reason: z.string().nullable(),
  /** Sellers see "you" or "ZewarHub", never which member of staff acted. */
  by: z.enum(['owner', 'staff']),
  at: z.iso.datetime(),
});
export type StatusEvent = z.infer<typeof statusEventSchema>;

export const informationRequestSchema = z.object({
  id: z.uuid(),
  message: z.string(),
  items: z.array(z.string()),
  createdAt: z.iso.datetime(),
  resolvedAt: z.iso.datetime().nullable(),
});
export type InformationRequest = z.infer<typeof informationRequestSchema>;

export type ApplicationValues = { [K in ApplicationFieldKey]: ApplicationFields[K] | null };

export interface Application {
  storeId: string;
  storeName: string;
  status: StoreStatus;
  version: number;
  editable: boolean;
  fields: ApplicationValues;
  cnicLast4: string | null;
  ntnLast4: string | null;
  documents: ApplicationDocument[];
  /** Empty when the application can be submitted. */
  issues: ApplicationIssue[];
  openRequest: InformationRequest | null;
  history: StatusEvent[];
  submittedAt: string | null;
  /** The appeal against the latest rejection or suspension, if one was made. */
  appeal: Appeal | null;
  canAppeal: boolean;
}

// ---- Staff review -------------------------------------------------------------------------------

export const staffTransitionSchema = z
  .object({
    to: storeStatusSchema,
    reason: z.string().trim().min(5).max(2000).optional(),
    /** For a request for more information: what the seller must fix. */
    items: z.array(z.string().max(60)).max(30).optional(),
    /** For a suspension: the public report that led to it, if any. */
    reportId: z.uuid().optional(),
  })
  .strict();
export type StaffTransition = z.infer<typeof staffTransitionSchema>;

export const reviewNoteInputSchema = z
  .object({ body: z.string().trim().min(2).max(4000) })
  .strict();
export type ReviewNoteInput = z.infer<typeof reviewNoteInputSchema>;

export const SENSITIVE_FIELDS = ['CNIC', 'NTN'] as const;
export const sensitiveFieldSchema = z.enum(SENSITIVE_FIELDS);
export type SensitiveField = z.infer<typeof sensitiveFieldSchema>;

export const revealSchema = z.object({ reason: z.string().trim().min(5).max(200) }).strict();

export const QUEUE_FILTERS = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'MORE_INFO_REQUIRED',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
] as const;
export const queueFilterSchema = z.enum(QUEUE_FILTERS);

export interface StaffMember {
  id: string;
  name: string;
}

export interface ReviewQueueItem {
  storeId: string;
  storeName: string;
  storeTypes: string[];
  status: StoreStatus;
  city: string | null;
  submissionNumber: number | null;
  submittedAt: string | null;
  /** When the store reached its current status. The queue is oldest first. */
  since: string;
  assignee: StaffMember | null;
  risk: { score: number; band: RiskBand } | null;
}

export interface QueueCounts {
  SUBMITTED: number;
  UNDER_REVIEW: number;
  MORE_INFO_REQUIRED: number;
  APPROVED: number;
  REJECTED: number;
  SUSPENDED: number;
}

export interface StaffStatusEvent {
  id: string;
  from: StoreStatus;
  to: StoreStatus;
  reason: string | null;
  actor: StaffMember;
  at: string;
}

export interface ReviewNote {
  id: string;
  body: string;
  author: StaffMember;
  createdAt: string;
}

export interface SubmissionSnapshot {
  fields: ApplicationValues;
  cnicLast4: string | null;
  ntnLast4: string | null;
  documents: { kind: DocumentKind; fileId: string; fileName: string; sha256: string | null }[];
}

export interface ReviewCase {
  store: { id: string; name: string; status: StoreStatus; createdAt: string };
  owner: {
    name: string;
    email: string;
    phoneNumber: string | null;
    phoneVerified: boolean;
    twoFactorEnabled: boolean;
  };
  submission: {
    id: string;
    number: number;
    submittedAt: string;
    snapshot: SubmissionSnapshot;
  } | null;
  /** Current document checks, by file. A removed file is reported as such. */
  documentStatus: Record<string, 'AWAITING_UPLOAD' | 'SCANNING' | 'CLEAN' | 'REJECTED' | 'REMOVED'>;
  history: StaffStatusEvent[];
  requests: InformationRequest[];
  notes: ReviewNote[];
  assignee: StaffMember | null;
  /** The latest screening. Informs reviewers; never decides. */
  risk: RiskAssessment | null;
  reports: StoreReport[];
  appeal: Appeal | null;
  /** Transitions the viewer may make now. */
  actions: { to: StoreStatus; reason: boolean }[];
}
