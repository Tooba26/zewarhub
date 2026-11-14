'use client';

import {
  EXPORT_KINDS,
  type ErrorCode,
  type ExportKind,
  type ReportExport,
} from '@zewarhub/contracts';
import { Download, FileDown, FileSpreadsheet, FileText, LoaderCircle } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { Case, Figure, GemChip } from '@/components/ui/content';
import { RadioGroup } from '@/components/ui/field';
import { Alert, Badge, type Tone } from '@/components/ui/feedback';
import { apiRequest } from '@/lib/api-client';
import { formatDay } from '@/lib/analytics';
import { formatNumber } from '@/lib/format';

const POLL_MS = 2000;

const STATUS_TONE: Record<ReportExport['status'], Tone> = {
  QUEUED: 'info',
  RUNNING: 'info',
  READY: 'success',
  FAILED: 'danger',
  EXPIRED: 'neutral',
};

const KIND_ICON = {
  ORDERS_CSV: FileSpreadsheet,
  DAILY_CSV: FileSpreadsheet,
  SUMMARY_PDF: FileText,
};

const busy = (list: ReportExport[]) =>
  list.some((e) => e.status === 'QUEUED' || e.status === 'RUNNING');

function size(bytes: number | null, locale: string): string {
  if (bytes === null) return '';
  const kb = bytes / 1024;
  return kb < 1024
    ? `${formatNumber(Math.max(1, Math.round(kb)), locale)} KB`
    : `${(kb / 1024).toFixed(1)} MB`;
}

/**
 * Exports are built in the background for the range on screen. The list refreshes itself while
 * anything is still being built, then stops asking.
 */
export function ExportsPanel({
  storeId,
  from,
  to,
  initial,
}: {
  storeId: string;
  from: string;
  to: string;
  initial: ReportExport[];
}) {
  const t = useTranslations('analytics');
  const locale = useLocale();
  const [items, setItems] = useState(initial);
  const [kind, setKind] = useState<ExportKind>('SUMMARY_PDF');
  const [language, setLanguage] = useState<'en' | 'ur'>(locale === 'ur' ? 'ur' : 'en');
  const create = useApiAction();
  const fetchLink = useApiAction();
  const base = `/v1/stores/${storeId}/analytics/exports`;

  useEffect(() => {
    if (!busy(items)) return;
    const timer = setTimeout(() => {
      apiRequest<ReportExport[]>(base)
        .then(setItems)
        .catch(() => {
          // A missed refresh is retried on the next tick; the list stays as it was.
        });
    }, POLL_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [items, base]);

  async function request() {
    const made = await create.run(() =>
      apiRequest<ReportExport>(base, {
        body: { kind, from, to, locale: kind === 'SUMMARY_PDF' ? language : 'en' },
      }),
    );
    if (made) setItems((current) => [made, ...current]);
  }

  async function download(item: ReportExport) {
    const link = await fetchLink.run(() =>
      apiRequest<{ url: string }>(`${base}/${item.id}/link`, { body: {} }),
    );
    // The link always downloads and expires within two minutes, so it is used straight away.
    if (link) window.location.assign(link.url);
  }

  const message = (code: ErrorCode | null) => {
    if (!code) return null;
    if (code === 'RATE_LIMITED') return t('exportBusy');
    if (code === 'EXPORT_EXPIRED') return t('exportExpired');
    if (code === 'EXPORT_NOT_READY') return t('exportNotReady');
    return t('exportFailed');
  };
  const problem = message(create.error) ?? message(fetchLink.error);

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <GemChip icon={FileDown} />
        <div>
          <h2 className="t-heading">{t('exportsTitle')}</h2>
          <p className="t-small text-muted">
            {t('exportsLead', { from: formatDay(from, locale), to: formatDay(to, locale) })}
          </p>
        </div>
      </div>
      <Case gem="rose" className="flex flex-col gap-4">
        <div className="flex flex-col gap-4 md:flex-row md:items-end">
          <RadioGroup
            legend={t('exportKind')}
            name="export-kind"
            value={kind}
            onChange={(value) => {
              setKind(value as ExportKind);
            }}
            options={EXPORT_KINDS.map((k) => ({ value: k, label: t(`kind_${k}`) }))}
          />
          {kind === 'SUMMARY_PDF' ? (
            <RadioGroup
              legend={t('exportLanguage')}
              name="export-language"
              value={language}
              onChange={(value) => {
                setLanguage(value === 'ur' ? 'ur' : 'en');
              }}
              options={[
                { value: 'en', label: 'English' },
                { value: 'ur', label: 'اردو' },
              ]}
            />
          ) : null}
          <Button onClick={() => void request()} loading={create.pending} className="md:ms-auto">
            <FileDown aria-hidden className="size-4" />
            {t('exportCreate')}
          </Button>
        </div>
        {problem ? <Alert tone="danger" title={problem} /> : null}

        {items.length === 0 ? (
          <p className="text-muted t-small">{t('exportsEmpty')}</p>
        ) : (
          <ul className="flex flex-col" aria-live="polite">
            {items.map((item) => {
              const Icon = KIND_ICON[item.kind];
              const working = item.status === 'QUEUED' || item.status === 'RUNNING';
              return (
                <li
                  key={item.id}
                  className="data-row border-rule flex flex-wrap items-center gap-3 border-b py-3 last:border-b-0"
                >
                  <Icon aria-hidden className="text-gold-text size-5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {t(`kind_${item.kind}`)}
                      {item.kind === 'SUMMARY_PDF'
                        ? ` · ${item.locale === 'ur' ? 'اردو' : 'English'}`
                        : ''}
                    </p>
                    <p className="t-small text-muted">
                      {formatDay(item.from, locale)} – {formatDay(item.to, locale)}
                      {item.dataSource === 'SEED' ? ` · ${t('demoShort')}` : ''}
                      {item.sizeBytes !== null ? (
                        <>
                          {' · '}
                          <Figure>{size(item.sizeBytes, locale)}</Figure>
                        </>
                      ) : null}
                      {item.rowCount !== null
                        ? ` · ${t('rows', { count: formatNumber(item.rowCount, locale) })}`
                        : ''}
                    </p>
                  </div>
                  <Badge
                    tone={STATUS_TONE[item.status]}
                    {...(working ? { icon: LoaderCircle } : {})}
                  >
                    {t(`status_${item.status}`)}
                  </Badge>
                  {item.status === 'READY' ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void download(item)}
                      loading={fetchLink.pending}
                      aria-label={`${t('download')}: ${item.fileName ?? t(`kind_${item.kind}`)}`}
                    >
                      <Download aria-hidden className="size-4" />
                      {t('download')}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        <p className="t-small text-muted">{t('exportsExpiry')}</p>
      </Case>
    </section>
  );
}
