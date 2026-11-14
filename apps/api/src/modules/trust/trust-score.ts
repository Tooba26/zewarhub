import {
  MIN_POLICY_CHARS,
  TRUST_FULL_DAYS,
  TRUST_POINTS,
  TRUST_RULE_VERSION,
  type TrustCriterion,
  type TrustCriterionKey,
  type TrustScore,
} from '@zewarhub/contracts';
import type { Prisma } from '../../generated/prisma/client.js';
import type { TenantTx } from '../../platform/tenancy/tenant-db.js';

const DAY_MS = 86_400_000;

/** Upheld AI-disclosure disputes older than this no longer count against a store. */
const DISPUTE_MEMORY_DAYS = 365;

interface Facts {
  status: string;
  hasDocuments: boolean;
  emailVerified: boolean;
  phoneVerified: boolean;
  website: string | null;
  domainVerified: boolean;
  returnsChars: number;
  deliveryChars: number;
  hasMedia: boolean;
  upheldDisputes: number;
  approvedAt: Date | null;
}

/**
 * The public score (plan section 12). It starts at 0 and counts only criteria that were actually
 * checked; a criterion that does not apply to the store (a website check for a store without one,
 * AI disclosure for a store with no media) leaves both sides of the fraction. Internal risk
 * findings are never part of it.
 */
export function scoreFrom(facts: Facts, now: Date): Omit<TrustScore, 'computedAt'> {
  const approved = facts.status === 'APPROVED';
  const days = facts.approvedAt ? (now.getTime() - facts.approvedAt.getTime()) / DAY_MS : 0;
  const timePoints =
    days >= TRUST_FULL_DAYS
      ? TRUST_POINTS.timeOnPlatform
      : days >= TRUST_FULL_DAYS / 2
        ? TRUST_POINTS.timeOnPlatform / 2
        : 0;

  const rows: { key: TrustCriterionKey; applies: boolean; met: boolean; points?: number }[] = [
    { key: 'approved', applies: true, met: approved },
    // Staff review the identity and business documents before any approval (ADR 0012).
    { key: 'documentsReviewed', applies: true, met: approved && facts.hasDocuments },
    { key: 'emailVerified', applies: true, met: facts.emailVerified },
    { key: 'phoneVerified', applies: true, met: facts.phoneVerified },
    { key: 'websiteVerified', applies: facts.website !== null, met: facts.domainVerified },
    {
      key: 'policiesPublished',
      applies: true,
      met: facts.returnsChars >= MIN_POLICY_CHARS && facts.deliveryChars >= MIN_POLICY_CHARS,
    },
    { key: 'aiDisclosures', applies: facts.hasMedia, met: facts.upheldDisputes === 0 },
    {
      key: 'timeOnPlatform',
      applies: true,
      met: timePoints === TRUST_POINTS.timeOnPlatform,
      points: timePoints,
    },
  ];
  const criteria: TrustCriterion[] = rows
    .filter((r) => r.applies)
    .map((r) => ({
      key: r.key,
      met: r.met,
      points: r.points ?? (r.met ? TRUST_POINTS[r.key] : 0),
      outOf: TRUST_POINTS[r.key],
    }));
  const earned = criteria.reduce((sum, c) => sum + c.points, 0);
  const possible = criteria.reduce((sum, c) => sum + c.outOf, 0);
  // A store that is not approved has no public score at all.
  const score = approved && possible > 0 ? Math.round((earned / possible) * 100) : 0;
  return { score, criteria, ruleVersion: TRUST_RULE_VERSION };
}

/** Gathers the facts for one store. Runs in that store's scope or on the platform path. */
export async function trustFacts(tx: TenantTx, storeId: string, now: Date): Promise<Facts | null> {
  const [row] = await tx.$queryRaw<
    {
      status: string;
      has_documents: boolean;
      email_verified: boolean | null;
      phone_verified: boolean | null;
      website: string | null;
      domain_verified: boolean;
      returns_chars: number | null;
      delivery_chars: number | null;
      has_media: boolean;
      upheld: bigint;
      approved_at: Date | null;
    }[]
  >`
    SELECT s.status::text AS status,
           EXISTS (SELECT 1 FROM application_documents d WHERE d.store_id = s.id) AS has_documents,
           o.email_verified, o.phone_number_verified AS phone_verified,
           NULLIF(trim(a.website), '') AS website,
           EXISTS (SELECT 1 FROM domain_verifications v
                    WHERE v.store_id = s.id AND v.verified_at IS NOT NULL) AS domain_verified,
           char_length(trim(p.returns_en)) AS returns_chars,
           char_length(trim(p.delivery_en)) AS delivery_chars,
           EXISTS (SELECT 1 FROM media_assets m
                    WHERE m.store_id = s.id AND m.removed_at IS NULL) AS has_media,
           (SELECT COUNT(*) FROM ai_disclosure_disputes x
             WHERE x.store_id = s.id AND x.status = 'UPHELD'
               AND x.resolved_at > ${new Date(now.getTime() - DISPUTE_MEMORY_DAYS * DAY_MS)}) AS upheld,
           (SELECT MIN(e.created_at) FROM store_status_events e
             WHERE e.store_id = s.id AND e.to_status = 'APPROVED') AS approved_at
      FROM stores s
      LEFT JOIN store_applications a ON a.store_id = s.id
      LEFT JOIN store_policies p ON p.store_id = s.id
      LEFT JOIN LATERAL (
        SELECT u.email_verified, u.phone_number_verified
          FROM store_memberships m JOIN users u ON u.id = m.user_id
         WHERE m.store_id = s.id AND m.role = 'OWNER'
         ORDER BY m.created_at LIMIT 1
      ) o ON true
     WHERE s.id = ${storeId}::uuid`;
  if (!row) return null;
  return {
    status: row.status,
    hasDocuments: row.has_documents,
    emailVerified: row.email_verified ?? false,
    phoneVerified: row.phone_verified ?? false,
    website: row.website,
    domainVerified: row.domain_verified,
    returnsChars: row.returns_chars ?? 0,
    deliveryChars: row.delivery_chars ?? 0,
    hasMedia: row.has_media,
    upheldDisputes: Number(row.upheld),
    approvedAt: row.approved_at,
  };
}

/**
 * Field by field: PostgreSQL stores JSON with its keys reordered, so comparing the text would see
 * a change every time.
 */
function sameCriteria(stored: unknown, current: TrustCriterion[]): boolean {
  if (!Array.isArray(stored) || stored.length !== current.length) return false;
  return current.every((c, i) => {
    const s = stored[i] as Partial<TrustCriterion> | undefined;
    return s?.key === c.key && s.met === c.met && s.points === c.points && s.outOf === c.outOf;
  });
}

/** Computes the score and stores a snapshot when it differs from the last one. */
export async function refreshTrust(
  tx: TenantTx,
  storeId: string,
  now = new Date(),
): Promise<TrustScore | null> {
  const facts = await trustFacts(tx, storeId, now);
  if (!facts) return null;
  const result = scoreFrom(facts, now);
  const last = await tx.trustSnapshot.findFirst({
    where: { storeId },
    orderBy: { createdAt: 'desc' },
  });
  const sameAsLast =
    last !== null &&
    last.score === result.score &&
    last.ruleVersion === result.ruleVersion &&
    sameCriteria(last.criteria, result.criteria);
  if (sameAsLast) {
    return { ...result, computedAt: last.createdAt.toISOString() };
  }
  const saved = await tx.trustSnapshot.create({
    data: {
      storeId,
      score: result.score,
      criteria: result.criteria as unknown as Prisma.InputJsonValue,
      ruleVersion: result.ruleVersion,
      createdAt: now,
    },
  });
  return { ...result, computedAt: saved.createdAt.toISOString() };
}
