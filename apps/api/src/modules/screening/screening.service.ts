import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  RISK_RULE_VERSION,
  type MatchKind,
  type StoreMatch,
  type WebsiteCheck,
} from '@zewarhub/contracts';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';
import { SAME_IMAGE_BITS } from './dhash.js';
import {
  normaliseEmail,
  normaliseHandle,
  normaliseName,
  normalisePhone,
  registrableDomain,
} from './normalise.js';
import { assess, type ScreeningFacts } from './rules.js';
import { WEBSITE_PROBE, type WebsiteProbe } from './website-probe.js';

type Found = Map<string, Set<MatchKind>>;

const note = (found: Found, storeId: string, kind: MatchKind) => {
  const kinds = found.get(storeId) ?? new Set<MatchKind>();
  kinds.add(kind);
  found.set(storeId, kinds);
};

/**
 * Gathers what a store shares with other stores, checks its website, and records a scored
 * assessment. It only ever writes assessments: it has no access to the status workflow, and a lint
 * rule and a test keep it that way. Raw details of other stores are never copied into findings,
 * only which store matched and on what kind of identifier.
 */
@Injectable()
export class ScreeningService {
  private readonly logger = new Logger(ScreeningService.name);

  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    @Inject(WEBSITE_PROBE) private readonly probe: WebsiteProbe,
  ) {}

  async screen(
    storeId: string,
    trigger: string,
  ): Promise<{ version: number; score: number } | null> {
    // Network checks happen outside any database transaction.
    const website = await this.checkWebsite(storeId);

    return this.tenantDb.system(`screening: ${trigger}`, async (tx) => {
      const store = await tx.store.findUnique({ where: { id: storeId } });
      if (!store) return null;
      const matches = await this.findMatches(tx, storeId);
      const facts: ScreeningFacts = { matches, website };
      const result = assess(facts);
      const version = (await tx.riskAssessment.count({ where: { storeId } })) + 1;
      await tx.riskAssessment.create({
        data: {
          storeId,
          version,
          ruleVersion: RISK_RULE_VERSION,
          score: result.score,
          band: result.band,
          trigger,
          matches: matches.map(({ sameOwner, ...m }) => ({ ...m, sameOwner })),
          website: (website ?? undefined) as Prisma.InputJsonValue | undefined,
          reasons: {
            create: result.reasons.map((r) => ({
              ruleId: r.rule,
              points: r.points,
              evidence: r.evidence as Prisma.InputJsonValue,
            })),
          },
        },
      });
      await this.audit.record(
        {
          action: 'screening.completed',
          outcome: 'success',
          metadata: { storeId, version, score: result.score, trigger },
        },
        tx,
      );
      this.logger.log({ storeId, version, score: result.score }, 'Screened store');
      return { version, score: result.score };
    });
  }

  private async checkWebsite(storeId: string): Promise<WebsiteCheck | null> {
    const { website, verification } = await this.tenantDb.run({ storeId }, async (tx) => ({
      website: (await tx.storeApplication.findUnique({ where: { storeId } }))?.website ?? null,
      verification: await tx.domainVerification.findUnique({ where: { storeId } }),
    }));
    const domain = website ? registrableDomain(website) : null;
    if (!domain) return null;
    const [https, age] = await Promise.all([this.probe.https(domain), this.probe.age(domain)]);
    return {
      domain,
      https,
      age,
      proven: Boolean(verification?.verifiedAt && verification.domain === domain),
      checkedAt: new Date().toISOString(),
    };
  }

  private async findMatches(
    tx: TenantTx,
    storeId: string,
  ): Promise<(StoreMatch & { sameOwner: boolean })[]> {
    const found: Found = new Map();
    const owner = await tx.storeMembership.findFirst({
      where: { storeId, role: 'OWNER' },
      include: { user: true },
    });
    const app = await tx.storeApplication.findUnique({ where: { storeId } });
    const store = await tx.store.findUniqueOrThrow({ where: { id: storeId } });
    const notThis = { not: storeId };

    // Identity documents: the same file anywhere, or the same picture re-saved.
    const hashes = (
      await tx.storedFile.findMany({
        where: { storeId, sha256: { not: null }, purpose: 'VERIFICATION_DOCUMENT' },
        select: { sha256: true },
      })
    ).flatMap((f) => (f.sha256 ? [f.sha256] : []));
    if (hashes.length) {
      for (const f of await tx.storedFile.findMany({
        where: { sha256: { in: hashes }, storeId: notThis },
        select: { storeId: true },
      })) {
        note(found, f.storeId, 'DOCUMENT_FILE');
      }
    }
    // Pictures are compared only with their own kind: an identity photo with identity photos,
    // a product photo with product photos.
    const similar = await tx.$queryRaw<{ store_id: string; kind: 'DOCUMENT' | 'PRODUCT' }[]>`
      SELECT DISTINCT b.store_id::text AS store_id, a.kind::text AS kind
      FROM image_fingerprints a
      JOIN image_fingerprints b
        ON b.store_id <> a.store_id
       AND b.kind = a.kind
       AND bit_count((a.dhash # b.dhash)::bit(64)) <= ${SAME_IMAGE_BITS}
      WHERE a.store_id = ${storeId}::uuid`;
    for (const row of similar) {
      note(found, row.store_id, row.kind === 'PRODUCT' ? 'PRODUCT_IMAGE' : 'DOCUMENT_IMAGE');
    }

    // Encrypted numbers, compared by blind index only.
    const sensitive = await tx.storeSensitiveField.findMany({ where: { storeId } });
    if (sensitive.length) {
      for (const m of await tx.storeSensitiveField.findMany({
        where: {
          storeId: notThis,
          OR: sensitive.map((s) => ({ field: s.field, blindIndex: s.blindIndex })),
        },
        select: { storeId: true, field: true },
      })) {
        note(found, m.storeId, m.field === 'CNIC' ? 'CNIC' : 'NTN');
      }
    }

    // Phones: the owner's verified mobile and the business number, against both elsewhere.
    const ownerPhone = normalisePhone(owner?.user.phoneNumber);
    const businessPhone = normalisePhone(app?.contactPhone);
    const phones = [ownerPhone, businessPhone].filter((p): p is string => Boolean(p));
    if (phones.length) {
      const kindFor = (phone: string | null): MatchKind[] => [
        ...(phone && phone === ownerPhone ? (['OWNER_PHONE'] as const) : []),
        ...(phone && phone === businessPhone ? (['BUSINESS_PHONE'] as const) : []),
      ];
      for (const m of await tx.storeMembership.findMany({
        where: { role: 'OWNER', storeId: notThis, user: { phoneNumber: { in: phones } } },
        select: { storeId: true, user: { select: { phoneNumber: true } } },
      })) {
        for (const kind of kindFor(m.user.phoneNumber)) note(found, m.storeId, kind);
      }
      for (const a of await tx.storeApplication.findMany({
        where: { storeId: notThis, contactPhone: { in: phones } },
        select: { storeId: true, contactPhone: true },
      })) {
        for (const kind of kindFor(a.contactPhone)) note(found, a.storeId, kind);
      }
    }

    const email = normaliseEmail(app?.contactEmail);
    if (email) {
      for (const a of await tx.storeApplication.findMany({
        where: { storeId: notThis, contactEmail: { equals: email, mode: 'insensitive' } },
        select: { storeId: true },
      })) {
        note(found, a.storeId, 'EMAIL');
      }
      for (const m of await tx.storeMembership.findMany({
        where: { role: 'OWNER', storeId: notThis, user: { email } },
        select: { storeId: true },
      })) {
        note(found, m.storeId, 'EMAIL');
      }
    }

    const domain = app?.website ? registrableDomain(app.website) : null;
    if (domain) {
      for (const a of await tx.storeApplication.findMany({
        where: { storeId: notThis, website: { contains: domain, mode: 'insensitive' } },
        select: { storeId: true, website: true },
      })) {
        if (a.website && registrableDomain(a.website) === domain) note(found, a.storeId, 'DOMAIN');
      }
    }

    const handle = normaliseHandle(app?.instagram);
    if (handle) {
      for (const a of await tx.storeApplication.findMany({
        where: { storeId: notThis, instagram: { equals: handle, mode: 'insensitive' } },
        select: { storeId: true },
      })) {
        note(found, a.storeId, 'INSTAGRAM');
      }
    }

    const names = [store.name, app?.legalName].filter((n): n is string => Boolean(n));
    const wanted = new Set(names.map(normaliseName).filter(Boolean));
    if (wanted.size) {
      const candidates = await tx.store.findMany({
        where: {
          id: notThis,
          OR: names.flatMap((name) => [
            { name: { equals: name, mode: 'insensitive' as const } },
            { application: { legalName: { equals: name, mode: 'insensitive' as const } } },
          ]),
        },
        select: { id: true, name: true, application: { select: { legalName: true } } },
      });
      for (const c of candidates) {
        if ([c.name, c.application?.legalName].some((n) => wanted.has(normaliseName(n)))) {
          note(found, c.id, 'NAME');
        }
      }
    }

    // Every store owned by the same person is linked, whatever it shares.
    if (owner) {
      for (const m of await tx.storeMembership.findMany({
        where: { role: 'OWNER', userId: owner.userId, storeId: notThis },
        select: { storeId: true },
      })) {
        if (!found.has(m.storeId)) found.set(m.storeId, new Set());
      }
    }

    if (found.size === 0) return [];
    const others = await tx.store.findMany({
      where: { id: { in: [...found.keys()] } },
      select: {
        id: true,
        name: true,
        status: true,
        memberships: { where: { role: 'OWNER' }, select: { userId: true }, take: 1 },
      },
    });
    return others
      .map((other) => ({
        storeId: other.id,
        storeName: other.name,
        status: other.status,
        kinds: [...(found.get(other.id) ?? [])].sort(),
        sameOwner: Boolean(owner && other.memberships[0]?.userId === owner.userId),
      }))
      .sort((a, b) => b.kinds.length - a.kinds.length);
  }
}
