import { z } from 'zod';

export const PLATFORM_ROLES = ['NONE', 'REVIEWER', 'ADMIN'] as const;
export const platformRoleSchema = z.enum(PLATFORM_ROLES);
export type PlatformRole = z.infer<typeof platformRoleSchema>;

export const meSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  name: z.string(),
  platformRole: platformRoleSchema,
  twoFactorEnabled: z.boolean(),
  phoneNumber: z.string().nullable(),
  phoneNumberVerified: z.boolean(),
  locale: z.enum(['en', 'ur']),
  /** True when the user belongs to a store, so sign-in lands in the seller area. */
  hasStores: z.boolean(),
});
export type Me = z.infer<typeof meSchema>;
