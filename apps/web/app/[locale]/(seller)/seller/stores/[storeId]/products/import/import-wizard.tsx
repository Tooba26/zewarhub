'use client';

import {
  IMPORT_COLUMNS,
  IMPORT_TEMPLATE_ROWS,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  toCsv,
  type CsvRowStatus,
  type ImportReport,
} from '@zewarhub/contracts';
import {
  CircleCheck,
  CircleSlash,
  Download,
  FileSpreadsheet,
  PackagePlus,
  RotateCcw,
  TriangleAlert,
  UploadCloud,
  type LucideIcon,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useRef, useState, type DragEvent } from 'react';
import { Button, buttonClasses } from '@/components/ui/button';
import { useHydrated } from '@/components/ui/client-form';
import { Case, DataTable, Figure, GemChip, StatTile, Td, Th } from '@/components/ui/content';
import { Alert, Badge, type Tone } from '@/components/ui/feedback';
import { Link } from '@/i18n/navigation';
import { ApiError, apiRequest } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';

const ROW_STYLE: Record<CsvRowStatus, { tone: Tone; icon: LucideIcon }> = {
  VALID: { tone: 'success', icon: CircleCheck },
  INVALID: { tone: 'danger', icon: TriangleAlert },
  EXISTING: { tone: 'neutral', icon: CircleSlash },
  CREATED: { tone: 'success', icon: PackagePlus },
  SKIPPED: { tone: 'warning', icon: CircleSlash },
};

/** Excel reads a CSV as UTF-8, and so shows Urdu correctly, only with a byte-order mark. */
const BOM = String.fromCharCode(0xfeff);
const SHOWN_ROWS = 200;
const PROBLEM_KINDS = [
  'EMPTY',
  'TOO_MANY_ROWS',
  'MISSING_COLUMNS',
  'UNKNOWN_COLUMNS',
  'SYNTAX',
] as const;

/**
 * Check first, then save (plan section 7). The report lists every row with what is wrong, the
 * rows that cannot be imported download as a CSV to fix, and nothing is created until confirmed.
 */
export function ImportWizard({ storeId }: { storeId: string }) {
  const t = useTranslations('catalog.import');
  const tc = useTranslations('catalog');
  const locale = useLocale();
  const hydrated = useHydrated();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState<'check' | 'commit' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [onlyProblems, setOnlyProblems] = useState(false);

  function downloadTemplate() {
    const blob = new Blob([BOM + toCsv(IMPORT_TEMPLATE_ROWS)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'zewarhub-products-template.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  async function check(file: File) {
    setProblem(null);
    setReport(null);
    if (file.size > MAX_IMPORT_BYTES) {
      setProblem(t('tooLarge'));
      return;
    }
    setBusy('check');
    try {
      const text = await file.text();
      const checked = await apiRequest<ImportReport>(
        `/v1/stores/${storeId}/imports?fileName=${encodeURIComponent(file.name)}`,
        { raw: { body: text, contentType: 'text/csv' } },
      );
      setReport(checked);
      setOnlyProblems(checked.counts.INVALID > 0);
    } catch (error) {
      const first = error instanceof ApiError ? error.problem.errors?.[0] : undefined;
      const kind = PROBLEM_KINDS.find((k) => k === first?.path);
      setProblem(
        kind && first ? t(`problems.${kind}`, { detail: first.message }) : t('checkFailed'),
      );
    } finally {
      setBusy(null);
      if (input.current) input.current.value = '';
    }
  }

  async function commit() {
    if (!report) return;
    setBusy('commit');
    setProblem(null);
    try {
      setReport(
        await apiRequest<ImportReport>(`/v1/stores/${storeId}/imports/${report.id}/commit`, {
          body: {},
        }),
      );
    } catch {
      // Saving is safe to repeat: what was created stays, and the rest is tried again.
      setProblem(t('commitFailed'));
    } finally {
      setBusy(null);
    }
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) void check(file);
  }

  const problems = report ? report.counts.INVALID + report.counts.SKIPPED : 0;
  const rows = report
    ? report.rows.filter((r) => !onlyProblems || r.status === 'INVALID' || r.status === 'SKIPPED')
    : [];

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <label
          htmlFor={inputId}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => {
            setDragging(false);
          }}
          onDrop={onDrop}
          className={cn(
            'case case-sheen gem-jade flex min-h-48 cursor-pointer flex-col items-center justify-center gap-3 border-2 border-dashed p-6 text-center transition-colors',
            dragging && 'border-gold',
            (busy !== null || !hydrated) && 'cursor-wait opacity-70',
          )}
        >
          <GemChip icon={UploadCloud} />
          <span className="t-heading">{busy === 'check' ? t('checking') : t('dropTitle')}</span>
          <span className="t-small text-muted">
            {t('dropHint', { rows: formatNumber(MAX_IMPORT_ROWS, locale) })}
          </span>
          <input
            ref={input}
            id={inputId}
            type="file"
            accept=".csv,text/csv"
            disabled={!hydrated || busy !== null}
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void check(file);
            }}
          />
        </label>
        <Case gem="gold" className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <GemChip icon={FileSpreadsheet} />
            <h2 className="t-heading">{t('howTitle')}</h2>
          </div>
          <ol className="t-small text-muted flex list-decimal flex-col gap-1.5 ps-5">
            <li>{t('how1')}</li>
            <li>{t('how2')}</li>
            <li>{t('how3')}</li>
            <li>{t('how4')}</li>
          </ol>
          <Button variant="secondary" size="sm" onClick={downloadTemplate} className="self-start">
            <Download aria-hidden className="size-4" />
            {t('template')}
          </Button>
          <details className="t-small">
            <summary className="hl cursor-pointer rounded-md">{t('columns')}</summary>
            <p className="text-muted mt-2 break-words" dir="ltr">
              {IMPORT_COLUMNS.join(', ')}
            </p>
          </details>
        </Case>
      </div>

      {problem ? <Alert tone="danger" title={problem} /> : null}

      {report ? (
        <section aria-labelledby="import-report" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="import-report" className="t-heading">
                {report.status === 'COMMITTED' ? t('doneTitle') : t('reportTitle')}
              </h2>
              <p className="t-small text-muted">{report.fileName}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {problems > 0 ? (
                <a
                  href={`/api/v1/stores/${storeId}/imports/${report.id}/errors.csv`}
                  download
                  className={buttonClasses('secondary', 'sm')}
                >
                  <Download aria-hidden className="size-4" />
                  {t('errorFile')}
                </a>
              ) : null}
              {report.status === 'VALIDATED' ? (
                <Button
                  onClick={() => void commit()}
                  loading={busy === 'commit'}
                  disabled={report.productsToCreate === 0}
                >
                  <PackagePlus aria-hidden className="size-4" />
                  {t('commit', { count: report.productsToCreate })}
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setReport(null);
                    input.current?.focus();
                  }}
                >
                  <RotateCcw aria-hidden className="size-4" />
                  {t('another')}
                </Button>
              )}
            </div>
          </div>

          {report.status === 'COMMITTED' ? (
            <Alert tone="success" title={t('doneBody', { count: report.createdProducts })}>
              <Link href={`/seller/stores/${storeId}/products?status=DRAFT`} className="link">
                {t('seeDrafts')}
              </Link>
            </Alert>
          ) : report.counts.INVALID > 0 ? (
            <Alert tone="warning" title={t('someInvalid')}>
              {t('someInvalidBody')}
            </Alert>
          ) : null}

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatTile label={t('stats.rows')} value={formatNumber(report.totalRows, locale)} />
            <StatTile
              label={report.status === 'COMMITTED' ? t('stats.created') : t('stats.toCreate')}
              value={formatNumber(
                report.status === 'COMMITTED' ? report.createdProducts : report.productsToCreate,
                locale,
              )}
            />
            <StatTile label={t('stats.problems')} value={formatNumber(problems, locale)} />
            <StatTile
              label={t('stats.existing')}
              value={formatNumber(report.counts.EXISTING, locale)}
            />
          </div>

          <label className="flex min-h-11 items-center gap-2 self-start">
            <input
              type="checkbox"
              className="accent-accent size-5"
              checked={onlyProblems}
              onChange={(event) => {
                setOnlyProblems(event.target.checked);
              }}
            />
            {t('onlyProblems')}
          </label>

          <DataTable caption={t('tableCaption')} scrollLabel={t('tableScroll')}>
            <thead>
              <tr>
                <Th numeric>{t('table.row')}</Th>
                <Th>{t('table.product')}</Th>
                <Th>{t('table.sku')}</Th>
                <Th>{t('table.status')}</Th>
                <Th>{t('table.problems')}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, SHOWN_ROWS).map((row) => {
                const style = ROW_STYLE[row.status];
                return (
                  <tr key={row.rowNumber}>
                    <Td numeric>
                      <Figure>{formatNumber(row.rowNumber, locale)}</Figure>
                    </Td>
                    <Td>
                      {row.productId ? (
                        <Link
                          href={`/seller/stores/${storeId}/products/${row.productId}`}
                          className="link"
                        >
                          {row.title ?? row.productRef}
                        </Link>
                      ) : (
                        (row.title ?? row.productRef)
                      )}
                    </Td>
                    <Td>
                      <span dir="ltr">{row.sku ?? '—'}</span>
                    </Td>
                    <Td>
                      <Badge tone={style.tone} icon={style.icon}>
                        {t(`statuses.${row.status}`)}
                      </Badge>
                    </Td>
                    <Td>
                      {row.errors.length > 0 ? (
                        <ul className="t-small flex flex-col gap-0.5">
                          {row.errors.map((e, i) => (
                            <li key={i}>
                              {e.column ? (
                                <code dir="ltr" className="me-1">
                                  {e.column}
                                </code>
                              ) : null}
                              {t(`errors.${e.code}`)}
                            </li>
                          ))}
                        </ul>
                      ) : row.status === 'SKIPPED' ? (
                        <span className="t-small">{t('skippedNote')}</span>
                      ) : null}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
          {rows.length > SHOWN_ROWS ? (
            <p className="t-small text-muted">
              {t('moreRows', { count: rows.length - SHOWN_ROWS })}
            </p>
          ) : null}
          <p className="t-small text-muted">{tc('import.draftsNote')}</p>
        </section>
      ) : null}
    </div>
  );
}
