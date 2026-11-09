import type { MatchKind, RiskAssessment, RiskReason, StoreStatus } from '@zewarhub/contracts';
import { ExternalLink, Globe, Radar, ShieldCheck } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { CSSProperties, ReactNode } from 'react';
import { Case, GemChip, type Gem } from '@/components/ui/content';
import { Badge, StatusBadge } from '@/components/ui/feedback';
import { Link } from '@/i18n/navigation';
import { formatDate } from '@/lib/format';
import { STATUS_KEYS } from '@/lib/store-status';

const BAND_GEM: Record<RiskAssessment['band'], Gem> = {
  LOW: 'emerald',
  MEDIUM: 'gold',
  HIGH: 'ruby',
};

interface EvidenceStore {
  storeId: string;
  storeName: string;
  status: StoreStatus;
  kinds: MatchKind[];
}

/** A ring that fills with the score, in the band's gem colour. Text carries the meaning too. */
function ScoreRing({ score, label }: { score: number; label: string }) {
  return (
    <div
      className="risk-ring relative grid size-24 shrink-0 place-items-center rounded-full"
      style={{ '--score': String(score) } as CSSProperties}
      role="img"
      aria-label={label}
    >
      <span className="bg-solid grid size-[4.6rem] place-items-center rounded-full">
        <span className="t-title leading-none">{score}</span>
      </span>
    </div>
  );
}

/** Long lists stay short: the first few matches show, the rest open on request. */
const SHOWN = 4;

function StoreLinks({ stores, extra }: { stores: EvidenceStore[]; extra?: ReactNode }) {
  const t = useTranslations('screening');
  const rest = stores.slice(SHOWN);
  return (
    <>
      <StoreList stores={stores.slice(0, SHOWN)} extra={rest.length === 0 ? extra : null} />
      {rest.length > 0 ? (
        <details className="group mt-2">
          <summary className="hl link t-small inline-flex min-h-11 cursor-pointer items-center px-2">
            {t('showMore', { count: rest.length })}
          </summary>
          <StoreList stores={rest} extra={extra} />
        </details>
      ) : null}
    </>
  );
}

function StoreList({ stores, extra }: { stores: EvidenceStore[]; extra?: ReactNode }) {
  const t = useTranslations('screening');
  const seller = useTranslations('seller');
  return (
    <ul className="mt-2 grid gap-2 sm:grid-cols-2">
      {stores.map((store) => (
        <li key={store.storeId} className="bg-sunken flex flex-col gap-1 rounded-xl p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/admin/review/${store.storeId}`}
              className="hl rounded-md px-1 font-medium"
            >
              {store.storeName}
            </Link>
            <StatusBadge status={STATUS_KEYS[store.status]}>
              {seller(`status.${STATUS_KEYS[store.status]}`)}
            </StatusBadge>
          </div>
          {store.kinds.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5" aria-label={t('sharedLabel')}>
              {store.kinds.map((kind) => (
                <li key={kind} className="t-small bg-surface rounded-full px-2.5 py-0.5">
                  {t(`kinds.${kind}`)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="t-small text-muted">{t('sameOwnerOnly')}</p>
          )}
        </li>
      ))}
      {extra ? <li className="sm:col-span-2">{extra}</li> : null}
    </ul>
  );
}

function ReasonBody({ reason }: { reason: RiskReason }) {
  const t = useTranslations('screening');
  const locale = useLocale();
  const evidence = reason.evidence;
  if (Array.isArray(evidence['stores'])) {
    return (
      <StoreLinks
        stores={evidence['stores'] as EvidenceStore[]}
        extra={
          evidence['sameOwner'] === true ? (
            <p className="t-small text-muted">{t('sameOwnerNote')}</p>
          ) : null
        }
      />
    );
  }
  if (reason.rule === 'DOMAIN_RECENTLY_REGISTERED') {
    return (
      <p className="t-small text-muted">
        {t('registeredOn', { days: Number(evidence['days']) })}{' '}
        <time dateTime={String(evidence['registeredAt'])}>
          {formatDate(new Date(String(evidence['registeredAt'])), locale)}
        </time>
      </p>
    );
  }
  if (typeof evidence['domain'] === 'string') {
    return (
      <p className="t-small text-muted">
        <bdi dir="ltr">{evidence['domain']}</bdi>
      </p>
    );
  }
  return null;
}

export function RiskPanel({ risk, action }: { risk: RiskAssessment | null; action: ReactNode }) {
  const t = useTranslations('screening');
  const locale = useLocale();
  if (!risk) {
    return (
      <Case gem="sapphire" className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <GemChip icon={Radar} />
          <h2 className="t-heading">{t('title')}</h2>
        </div>
        <p className="text-muted">{t('notYet')}</p>
        {action}
      </Case>
    );
  }
  const website = risk.website;
  return (
    <Case sheen gem={BAND_GEM[risk.band]} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <ScoreRing score={risk.score} label={t('scoreLabel', { score: risk.score })} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="t-heading">{t('title')}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              tone={
                risk.band === 'HIGH' ? 'danger' : risk.band === 'MEDIUM' ? 'warning' : 'success'
              }
            >
              {t(`bands.${risk.band}`)}
            </Badge>
            <span className="t-small text-muted">
              {t('version', { version: risk.version })} ·{' '}
              <time dateTime={risk.createdAt}>{formatDate(new Date(risk.createdAt), locale)}</time>
            </span>
          </div>
          <p className="t-small text-muted">{t('neverDecides')}</p>
        </div>
      </div>

      {risk.reasons.length === 0 ? (
        <p className="flex items-center gap-2">
          <ShieldCheck aria-hidden className="text-success size-5" />
          {t('noReasons')}
        </p>
      ) : (
        <ol className="flex flex-col gap-3">
          {risk.reasons.map((reason) => (
            <li key={reason.rule} className="border-rule rounded-xl border p-3">
              <div className="flex items-start justify-between gap-3">
                <p className="font-medium">{t(`rules.${reason.rule}`)}</p>
                <span className="risk-points t-small shrink-0 rounded-full px-2.5 py-0.5 font-semibold">
                  +{reason.points}
                </span>
              </div>
              <ReasonBody reason={reason} />
            </li>
          ))}
        </ol>
      )}

      {risk.matches.length > 0 ? (
        <details className="border-rule rounded-xl border p-3">
          <summary className="cursor-pointer font-medium">
            {t('allMatches', { count: risk.matches.length })}
          </summary>
          <StoreLinks stores={risk.matches} />
        </details>
      ) : null}

      {website ? (
        <div className="bg-sunken flex flex-col gap-1 rounded-xl p-3">
          <p className="flex items-center gap-2 font-medium">
            <Globe aria-hidden className="size-4" />
            <bdi dir="ltr">{website.domain}</bdi>
          </p>
          <dl className="t-small grid gap-1 sm:grid-cols-3">
            <div>
              <dt className="text-muted">{t('httpsLabel')}</dt>
              <dd>{t(`https.${website.https}`)}</dd>
            </div>
            <div>
              <dt className="text-muted">{t('ageLabel')}</dt>
              <dd>
                {website.age.state === 'known' ? (
                  t('ageDays', { days: website.age.days })
                ) : (
                  <span className="inline-flex flex-wrap items-center gap-1">
                    {t('ageUnknown')}
                    {website.age.lookupUrl ? (
                      <a
                        href={website.age.lookupUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="hl inline-flex items-center gap-1 rounded-md px-1"
                      >
                        {t('lookUp')}
                        <ExternalLink aria-hidden className="size-3.5" />
                      </a>
                    ) : null}
                  </span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-muted">{t('provenLabel')}</dt>
              <dd>{website.proven ? t('proven') : t('notProven')}</dd>
            </div>
          </dl>
        </div>
      ) : (
        <p className="t-small text-muted">{t('noWebsite')}</p>
      )}
      {action}
    </Case>
  );
}
