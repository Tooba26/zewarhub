import { resolveTxt } from 'node:dns/promises';
import { Logger } from '@nestjs/common';
import type { DomainAge, WebsiteCheck } from '@zewarhub/contracts';
import { topLevel } from './normalise.js';
import { safeGet } from './safe-fetch.js';

export const WEBSITE_PROBE = Symbol('WEBSITE_PROBE');

export const txtName = (domain: string) => `_zewarhub.${domain}`;
export const txtValue = (token: string) => `zewarhub-verify=${token}`;
export const wellKnownUrl = (domain: string) => `https://${domain}/.well-known/zewarhub-verify.txt`;

/** Looks at a seller's website from the outside. Every call can fail; failures are reported, not thrown. */
export interface WebsiteProbe {
  https(domain: string): Promise<WebsiteCheck['https']>;
  age(domain: string): Promise<DomainAge>;
  /** Which method, if any, shows the store's token. */
  proof(domain: string, token: string): Promise<'DNS' | 'FILE' | null>;
}

const DAY = 24 * 60 * 60 * 1000;
const lookupUrlFor = (domain: string) =>
  topLevel(domain) === 'pk'
    ? 'https://pknic.net.pk/'
    : `https://lookup.icann.org/en/lookup?name=${encodeURIComponent(domain)}`;

const known = (registeredAt: Date, now = Date.now()): DomainAge => ({
  state: 'known',
  registeredAt: registeredAt.toISOString(),
  days: Math.floor((now - registeredAt.getTime()) / DAY),
});

/**
 * The real checks. Domain age comes from RDAP, found through IANA's bootstrap file; `.pk` is not in
 * it, so its age is reported as unknown with a link for the reviewer, and never penalised.
 */
export class LiveWebsiteProbe implements WebsiteProbe {
  private readonly logger = new Logger(LiveWebsiteProbe.name);
  private bootstrap: { at: number; services: [string[], string[]][] } | null = null;

  async https(domain: string): Promise<WebsiteCheck['https']> {
    try {
      const response = await safeGet(`https://${domain}/`);
      return response.status > 0 ? 'valid' : 'unreachable';
    } catch (error) {
      const code = (error as { code?: string }).code ?? '';
      // Certificate problems mean the site answers, but without valid HTTPS.
      if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS|HOSTNAME/.test(code)) return 'invalid';
      return 'unreachable';
    }
  }

  async age(domain: string): Promise<DomainAge> {
    try {
      const base = await this.rdapBase(topLevel(domain));
      if (!base) return { state: 'unknown', lookupUrl: lookupUrlFor(domain) };
      const response = await safeGet(new URL(`domain/${domain}`, base).toString());
      if (response.status !== 200) return { state: 'unknown', lookupUrl: lookupUrlFor(domain) };
      const data = JSON.parse(response.body) as {
        events?: { eventAction?: string; eventDate?: string }[];
      };
      const registered = data.events?.find((e) => e.eventAction === 'registration')?.eventDate;
      const date = registered ? new Date(registered) : null;
      return date && !Number.isNaN(date.getTime())
        ? known(date)
        : { state: 'unknown', lookupUrl: lookupUrlFor(domain) };
    } catch (error) {
      this.logger.warn({ err: error, domain }, 'Domain age lookup failed');
      return { state: 'unknown', lookupUrl: lookupUrlFor(domain) };
    }
  }

  async proof(domain: string, token: string): Promise<'DNS' | 'FILE' | null> {
    try {
      const records = await resolveTxt(txtName(domain));
      if (records.some((parts) => parts.join('') === txtValue(token))) return 'DNS';
    } catch {
      // No record: try the file.
    }
    try {
      const response = await safeGet(wellKnownUrl(domain));
      if (response.status === 200 && response.body.trim() === token) return 'FILE';
    } catch {
      // Unreachable: not proven.
    }
    return null;
  }

  private async rdapBase(tld: string): Promise<string | null> {
    if (!this.bootstrap || Date.now() - this.bootstrap.at > DAY) {
      const response = await safeGet('https://data.iana.org/rdap/dns.json');
      const data = JSON.parse(response.body) as { services: [string[], string[]][] };
      this.bootstrap = { at: Date.now(), services: data.services };
    }
    const service = this.bootstrap.services.find(([tlds]) => tlds.includes(tld));
    return service?.[1][0] ?? null;
  }
}

/**
 * Deterministic answers for development and tests, chosen by the domain's first label:
 * `fresh…` was registered 10 days ago, `nohttps…` has no valid certificate, `offline…` does not
 * answer, `proven…` shows its token, and `.pk` names have unknown age. Everything else is an
 * established site with valid HTTPS. Results from it are "verified with mock".
 */
export class FixtureWebsiteProbe implements WebsiteProbe {
  https(domain: string): Promise<WebsiteCheck['https']> {
    if (domain.startsWith('nohttps')) return Promise.resolve('invalid');
    if (domain.startsWith('offline')) return Promise.resolve('unreachable');
    return Promise.resolve('valid');
  }

  age(domain: string): Promise<DomainAge> {
    if (topLevel(domain) === 'pk') {
      return Promise.resolve({ state: 'unknown', lookupUrl: lookupUrlFor(domain) });
    }
    const days = domain.startsWith('fresh') ? 10 : 2000;
    return Promise.resolve(known(new Date(Date.now() - days * DAY)));
  }

  proof(domain: string): Promise<'DNS' | 'FILE' | null> {
    return Promise.resolve(domain.startsWith('proven') ? 'DNS' : null);
  }
}
