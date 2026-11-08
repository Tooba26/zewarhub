import { z } from 'zod';

export const STORE_TYPES = ['FINE_JEWELLERY', 'ARTIFICIAL_JEWELLERY', 'HANDMADE_ART'] as const;
export const storeTypeSchema = z.enum(STORE_TYPES);
export type StoreType = z.infer<typeof storeTypeSchema>;

export const STORE_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'MORE_INFO_REQUIRED',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
] as const;
export const storeStatusSchema = z.enum(STORE_STATUSES);
export type StoreStatus = z.infer<typeof storeStatusSchema>;

export const STORE_ROLES = ['OWNER', 'MANAGER', 'CATALOG_STAFF', 'ANALYST'] as const;
export const storeRoleSchema = z.enum(STORE_ROLES);
export type StoreRole = z.infer<typeof storeRoleSchema>;

/** Every action a store member can be allowed. Roles are fixed presets over this list. */
export const PERMISSIONS = [
  'store.read',
  'store.update',
  'staff.read',
  'staff.manage',
  'bank.manage',
  'catalog.write',
  'inventory.write',
  'analytics.read',
  // Verification documents identify the owner, so only owners see or add them.
  'documents.read',
  'documents.manage',
  // The application holds identity and tax details, so it is owner-only too.
  'application.read',
  'application.manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Record<StoreRole, readonly Permission[]> = {
  OWNER: PERMISSIONS,
  MANAGER: [
    'store.read',
    'store.update',
    'staff.read',
    'catalog.write',
    'inventory.write',
    'analytics.read',
  ],
  CATALOG_STAFF: ['store.read', 'catalog.write', 'inventory.write'],
  ANALYST: ['store.read', 'analytics.read'],
};

export function roleAllows(role: StoreRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export const createStoreSchema = z.object({
  name: z.string().trim().min(2).max(80),
  storeType: storeTypeSchema,
});
export type CreateStore = z.infer<typeof createStoreSchema>;

export const updateStoreSchema = z.object({
  name: z.string().trim().min(2).max(80),
});
export type UpdateStore = z.infer<typeof updateStoreSchema>;

export const storeSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  storeType: storeTypeSchema,
  status: storeStatusSchema,
  role: storeRoleSchema,
});
export type StoreSummary = z.infer<typeof storeSummarySchema>;

export const memberSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  name: z.string(),
  email: z.email(),
  role: storeRoleSchema,
  joinedAt: z.iso.datetime(),
});
export type Member = z.infer<typeof memberSchema>;

/** Owners are made by creating a store, never by invitation. */
export const INVITABLE_ROLES = ['MANAGER', 'CATALOG_STAFF', 'ANALYST'] as const;

export const createInvitationSchema = z.object({
  email: z.email().trim().toLowerCase(),
  role: z.enum(INVITABLE_ROLES),
});
export type CreateInvitation = z.infer<typeof createInvitationSchema>;

export const invitationSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  role: storeRoleSchema,
  expiresAt: z.iso.datetime(),
});
export type Invitation = z.infer<typeof invitationSchema>;

export const acceptInvitationSchema = z.object({
  token: z.string().min(20).max(200),
});
