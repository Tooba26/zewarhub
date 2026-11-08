import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';

type AuditWriter = Pick<Prisma.TransactionClient, 'auditLog'>;

export interface AuditEntry {
  action: string;
  outcome: 'success' | 'failure';
  actorUserId?: string | null | undefined;
  ipAddress?: string | null | undefined;
  userAgent?: string | null | undefined;
  requestId?: string | null | undefined;
  metadata?: Record<string, string | number | boolean | null>;
}

/**
 * Records who did what. Pass the transaction client when the action changes data, so the entry
 * commits or rolls back with it. The database refuses updates and deletes of these rows.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AuditEntry, db: AuditWriter = this.prisma): Promise<void> {
    await db.auditLog.create({
      data: {
        action: entry.action,
        outcome: entry.outcome,
        actorUserId: entry.actorUserId ?? null,
        ipAddress: entry.ipAddress ?? null,
        userAgent: entry.userAgent?.slice(0, 500) ?? null,
        requestId: entry.requestId ?? null,
        metadata: entry.metadata ?? {},
      },
    });
  }
}
