import {
  RISK_RULES,
  STRONG_MATCHES,
  riskBand,
  type RiskBand,
  type RiskReason,
  type RiskRuleId,
  type StoreMatch,
  type WebsiteCheck,
} from '@zewarhub/contracts';

export interface ScreeningFacts {
  /** Other stores sharing identifiers, with whether the same person owns them. */
  matches: (StoreMatch & { sameOwner: boolean })[];
  website: WebsiteCheck | null;
}

export interface Assessment {
  score: number;
  band: RiskBand;
  reasons: RiskReason[];
}

const RECENT_DAYS = 90;

/**
 * The plan's rules, applied to facts already gathered. Pure, so every rule is tested on its own.
 * Each reason carries the evidence a reviewer needs to judge it, never a verdict.
 */
export function assess(facts: ScreeningFacts): Assessment {
  const reasons: RiskReason[] = [];
  const add = (rule: RiskRuleId, evidence: Record<string, unknown>) => {
    reasons.push({ rule, points: RISK_RULES[rule].points, evidence });
  };
  const stores = (list: typeof facts.matches) =>
    list.map((m) => ({
      storeId: m.storeId,
      storeName: m.storeName,
      status: m.status,
      kinds: m.kinds,
    }));

  // A person's own stores share their identity by design. Only what they say about each other's
  // decisions counts against them.
  const others = facts.matches.filter((m) => !m.sameOwner);

  const identity = others.filter((m) =>
    m.kinds.some((k) => k === 'DOCUMENT_FILE' || k === 'DOCUMENT_IMAGE' || k === 'CNIC'),
  );
  if (identity.length) add('IDENTITY_DOCUMENT_SHARED', { stores: stores(identity) });

  const bank = others.filter((m) => m.kinds.includes('IBAN'));
  if (bank.length) add('BANK_ACCOUNT_SHARED', { stores: stores(bank) });

  const closed = facts.matches.filter(
    (m) =>
      (m.status === 'REJECTED' || m.status === 'SUSPENDED') &&
      (m.sameOwner || m.kinds.some((k) => STRONG_MATCHES.includes(k))),
  );
  if (closed.length) {
    add('LINKED_TO_CLOSED_STORE', {
      stores: stores(closed),
      sameOwner: closed.some((m) => m.sameOwner),
    });
  }

  // Wholesalers may share photos, so this is weaker than a shared identity.
  const images = others.filter((m) => m.kinds.includes('PRODUCT_IMAGE'));
  if (images.length) add('IMAGES_MATCH_OTHER_STORE', { stores: stores(images) });

  const phone = others.filter((m) =>
    m.kinds.some((k) => k === 'OWNER_PHONE' || k === 'BUSINESS_PHONE'),
  );
  if (phone.length) add('PHONE_SHARED', { stores: stores(phone) });

  const site = facts.website;
  if (site) {
    if (!site.proven) add('DOMAIN_NOT_PROVEN', { domain: site.domain });
    if (site.age.state === 'known' && site.age.days < RECENT_DAYS) {
      add('DOMAIN_RECENTLY_REGISTERED', {
        domain: site.domain,
        registeredAt: site.age.registeredAt,
        days: site.age.days,
      });
    }
    if (site.https !== 'valid') add('NO_VALID_HTTPS', { domain: site.domain, https: site.https });
  }

  const score = Math.min(
    100,
    reasons.reduce((sum, reason) => sum + reason.points, 0),
  );
  return { score, band: riskBand(score), reasons };
}
