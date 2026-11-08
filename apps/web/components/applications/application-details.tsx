import type { ApplicationValues, DocumentKind } from '@zewarhub/contracts';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

/** The parts of an application, in the order the form asks for them. */
export const SECTIONS = ['business', 'location', 'online', 'identity', 'documents'] as const;
export type Section = (typeof SECTIONS)[number];

export const SECTION_FIELDS = {
  business: ['storeTypes', 'legalName', 'businessKind', 'description', 'yearsInBusiness'],
  location: ['province', 'city', 'addressLine', 'hasPhysicalShop', 'contactPhone', 'contactEmail'],
  online: ['website', 'instagram', 'facebook'],
  identity: [],
  documents: [],
} as const satisfies Record<Section, readonly (keyof ApplicationValues)[]>;

/** Which section an issue or a reviewer's request item belongs to. */
export function sectionOf(item: string): Section | null {
  if (item === 'cnic' || item === 'ntn') return 'identity';
  if (item.startsWith('documents')) return 'documents';
  for (const section of SECTIONS) {
    if ((SECTION_FIELDS[section] as readonly string[]).includes(item)) return section;
  }
  return null;
}

/** Values in Latin script (numbers, emails, links) keep their direction inside Urdu text. */
const LATIN = new Set(['contactPhone', 'contactEmail', 'website', 'instagram', 'facebook']);

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-1">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-end">{children}</dd>
    </div>
  );
}

/** A label for any issue or request item: a field, a document or a special check. */
export function useItemLabel() {
  const t = useTranslations('application');
  return (item: string): string => {
    if (item.startsWith('documents.')) {
      return t(`documentKinds.${item.slice('documents.'.length) as DocumentKind}`);
    }
    if (item === 'documentsChecking' || item === 'phoneVerified') return t(`special.${item}`);
    if (item === 'cnic' || item === 'ntn') return t(`fields.${item}`);
    return t(`fields.${item as keyof ApplicationValues}`);
  };
}

/** One section of an application, read-only. Shared by the seller's review step and staff. */
export function SectionDetails({
  section,
  values,
  cnicLast4,
  ntnLast4,
  documents,
  documentExtra,
  cnicExtra,
}: {
  section: Section;
  values: ApplicationValues;
  cnicLast4: string | null;
  ntnLast4: string | null;
  documents: { kind: DocumentKind; fileName: string; fileId: string }[];
  documentExtra?: (fileId: string) => ReactNode;
  cnicExtra?: ReactNode;
}) {
  const t = useTranslations('application');
  const separator = useLocale() === 'ur' ? '، ' : ', ';
  const empty = <span className="text-muted">{t('notGiven')}</span>;

  if (section === 'identity') {
    return (
      <dl className="flex flex-col">
        <Row label={t('fields.cnic')}>
          {cnicLast4 ? <span>{t('endingIn', { last4: cnicLast4 })}</span> : empty}
          {cnicExtra}
        </Row>
        <Row label={t('fields.ntn')}>
          {ntnLast4 ? <span>{t('endingIn', { last4: ntnLast4 })}</span> : empty}
        </Row>
      </dl>
    );
  }

  if (section === 'documents') {
    return (
      <dl className="flex flex-col">
        {(['CNIC_FRONT', 'CNIC_BACK', 'PROOF_OF_ADDRESS', 'TAX_REGISTRATION'] as const).map(
          (kind) => {
            const doc = documents.find((d) => d.kind === kind);
            return (
              <Row key={kind} label={t(`documentKinds.${kind}`)}>
                {doc ? (
                  <span className="inline-flex flex-wrap items-center justify-end gap-2">
                    <span className="break-all">{doc.fileName}</span>
                    {documentExtra?.(doc.fileId)}
                  </span>
                ) : (
                  empty
                )}
              </Row>
            );
          },
        )}
      </dl>
    );
  }

  return (
    <dl className="flex flex-col">
      {SECTION_FIELDS[section].map((key) => {
        const value = values[key];
        let shown: ReactNode = empty;
        if (key === 'storeTypes' && Array.isArray(value) && value.length) {
          shown = value.map((type) => t(`storeTypes.${type}`)).join(separator);
        } else if (key === 'businessKind' && typeof value === 'string') {
          shown = t(`businessKinds.${value as 'COMPANY'}`);
        } else if (key === 'province' && typeof value === 'string') {
          shown = t(`provinces.${value as 'PUNJAB'}`);
        } else if (key === 'hasPhysicalShop' && typeof value === 'boolean') {
          shown = value ? t('yes') : t('no');
        } else if (typeof value === 'number') {
          shown = String(value);
        } else if (typeof value === 'string' && value) {
          shown = LATIN.has(key) ? <bdi dir="ltr">{value}</bdi> : value;
        }
        return (
          <Row key={key} label={t(`fields.${key}`)}>
            {shown}
          </Row>
        );
      })}
    </dl>
  );
}
