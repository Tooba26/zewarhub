import { z } from 'zod';

export const apiMetaSchema = z.object({
  service: z.literal('zewarhub-api'),
  apiVersion: z.literal('v1'),
  release: z.string(),
});
export type ApiMeta = z.infer<typeof apiMetaSchema>;
