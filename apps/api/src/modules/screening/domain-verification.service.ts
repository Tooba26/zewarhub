import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { EDITABLE_STATUSES, type DomainVerification } from '@zewarhub/contracts';
import type { Principal, StoreAccess } from '../../platform/auth/access.decorators.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';
import { registrableDomain } from './normalise.js';
import {
  txtName,
  txtValue,
  wellKnownUrl,
  WEBSITE_PROBE,
  type WebsiteProbe,
} from './website-probe.js';

const RECHECK_SECONDS = 10;

type Row = NonNullable<Awaited<ReturnType<TenantTx['domainVerification']['findUnique']>>>;

function view(row: Row): DomainVerification {
  return {
    domain: row.domain,
    token: row.token,
    txtName: txtName(row.domain),
    txtValue: txtValue(row.token),
    fileUrl: wellKnownUrl(row.domain),
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    method: (row.method as 'DNS' | 'FILE' | null) ?? null,
    lastCheckedAt: row.lastCheckedAt?.toISOString() ?? null,
  };
}

/**
 * Lets a seller prove they control the website they submitted. A website is optional: stores
 * without one have nothing to prove and are never marked down for it.
 */
@Injectable()
export class DomainVerificationService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    @Inject(WEBSITE_PROBE) private readonly probe: WebsiteProbe,
  ) {}

  /** The token for the store's current website, made on first use and renewed if the domain changes. */
  async get(principal: Principal, access: StoreAccess): Promise<DomainVerification | null> {
    return this.tenantDb.run({ userId: principal.userId, storeId: access.storeId }, (tx) =>
      this.current(tx, access.storeId),
    );
  }

  async check(principal: Principal, access: StoreAccess): Promise<DomainVerification> {
    const { storeId } = access;
    const row = await this.tenantDb.run({ userId: principal.userId, storeId }, (tx) =>
      this.current(tx, storeId, true),
    );
    if (!row) throw new AppException('CONFLICT', 409, 'No website', 'Add a website first.');
    if (row.verifiedAt) return view(row);
    if (row.lastCheckedAt && Date.now() - row.lastCheckedAt.getTime() < RECHECK_SECONDS * 1000) {
      throw new AppException('RATE_LIMITED', 429, 'Checked just now', 'Wait a few seconds.');
    }
    const method = await this.probe.proof(row.domain, row.token);
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const updated = await tx.domainVerification.update({
        where: { storeId },
        data: {
          lastCheckedAt: new Date(),
          ...(method ? { verifiedAt: new Date(), method } : {}),
        },
      });
      if (method) {
        await this.audit.record(
          {
            action: 'domain.verified',
            outcome: 'success',
            actorUserId: principal.userId,
            metadata: { storeId, domain: row.domain, method },
          },
          tx,
        );
        const store = await tx.store.findUniqueOrThrow({ where: { id: storeId } });
        // Once ZewarHub has the application, its findings are refreshed with the new proof.
        if (!EDITABLE_STATUSES.includes(store.status)) {
          await this.outbox.enqueue(tx, 'store.screen', { storeId, trigger: 'domain-verified' });
        }
      }
      return view(updated);
    });
  }

  private async current(tx: TenantTx, storeId: string): Promise<DomainVerification | null>;
  private async current(tx: TenantTx, storeId: string, raw: true): Promise<Row | null>;
  private async current(tx: TenantTx, storeId: string, raw = false) {
    const app = await tx.storeApplication.findUnique({ where: { storeId } });
    const domain = app?.website ? registrableDomain(app.website) : null;
    if (!domain) return null;
    let row = await tx.domainVerification.findUnique({ where: { storeId } });
    if (!row || row.domain !== domain) {
      const data = {
        domain,
        token: randomBytes(18).toString('base64url'),
        method: null,
        verifiedAt: null,
        lastCheckedAt: null,
      };
      row = await tx.domainVerification.upsert({
        where: { storeId },
        create: { storeId, ...data },
        update: data,
      });
    }
    return raw ? row : view(row);
  }
}
