import { z } from 'zod';

/** Background queues required by the plan. Each scales and fails independently. */
export const QUEUE_NAMES = ['system', 'media', 'reports', 'notifications', 'ai'] as const;
export type QueueName = (typeof QUEUE_NAMES)[number];

export const systemPingPayloadSchema = z.object({
  requestedAt: z.iso.datetime(),
  note: z.string().max(200).optional(),
});
export type SystemPingPayload = z.infer<typeof systemPingPayloadSchema>;

/** Every outbox event type, its target queue and its payload schema. */
export const OUTBOX_EVENTS = {
  'system.ping': { queue: 'system', payload: systemPingPayloadSchema },
} as const satisfies Record<string, { queue: QueueName; payload: z.ZodType }>;

export type OutboxEventType = keyof typeof OUTBOX_EVENTS;
export type OutboxPayload<T extends OutboxEventType> = z.infer<
  (typeof OUTBOX_EVENTS)[T]['payload']
>;
