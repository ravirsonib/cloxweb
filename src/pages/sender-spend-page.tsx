import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  DollarSign,
  Download,
  FileText,
  Package,
  Receipt,
  RefreshCw,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { LoadingBlock } from '@/components/status-blocks';
import {
  Button,
  DataTable,
  InfoHint,
  InteractiveChart,
  Notice,
  RefCodeBadge,
  useTableSort,
  useToast,
  type ChartDataItem,
} from '@/components/ui';
import {
  downloadBlob,
  exportSenderFinanceCsv,
  fetchTripDocumentBlob,
  getErrorDetail,
  getSenderFinance,
  type TripDocumentKind,
} from '@/lib/api';
import { cn } from '@/lib/cn';
import { CURRENCY_SYMBOL, formatDollars } from '@/lib/currency';
import { formatDate } from '@/lib/datetime';
import { AppRole, type FinanceQuery } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';

type PeriodOption = 'today' | 'week' | 'month' | 'quarter' | 'year' | 'all';

export function SenderSpendPage() {
  const { t } = useTranslation();
  const toast = useToast();
  const role = useAuthStore((s) => s.role);
  const displayName = useAuthStore((s) => s.displayName);
  const isSender = role === AppRole.SENDER;

  const [period, setPeriod] = useState<PeriodOption>('month');
  const [exportingCsv, setExportingCsv] = useState(false);
  const [downloadingDocKey, setDownloadingDocKey] = useState<string | null>(null);

  async function handleDownloadDoc(tripId: string, kind: TripDocumentKind) {
    const key = `${tripId}:${kind}`;
    if (downloadingDocKey) return;
    setDownloadingDocKey(key);
    try {
      const blob = await fetchTripDocumentBlob(tripId, kind);
      downloadBlob(blob, `${kind}-${tripId.slice(0, 8)}.pdf`);
    } catch (err) {
      toast.error(getErrorDetail(err), t('finance.downloadFailed', { defaultValue: 'Download failed' }));
    } finally {
      setDownloadingDocKey(null);
    }
  }

  const queryParams: FinanceQuery = useMemo(() => {
    return { period };
  }, [period]);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['sender-finance', queryParams],
    queryFn: ({ signal }) => getSenderFinance(queryParams, { signal }),
    enabled: isSender,
  });

  async function handleExportCsv() {
    if (exportingCsv) return;
    setExportingCsv(true);
    try {
      await exportSenderFinanceCsv(queryParams);
    } catch (err) {
      toast.error(getErrorDetail(err), t('finance.exportFailed', { defaultValue: 'Export failed' }));
    } finally {
      setExportingCsv(false);
    }
  }

  const spendRows = useMemo(() => data?.jobSpendHistory ?? [], [data?.jobSpendHistory]);
  const spendSort = useTableSort(spendRows, {
    job: (r) => r.jobTitle,
    bookedAt: (r) => new Date(r.createdAt).getTime(),
    baseFare: (r) => r.baseFareIncGstCents,
    surcharges: (r) => r.surchargesIncGstCents,
    totalPaid: (r) => r.totalPaidCents,
    status: (r) => r.paymentStatus,
  });

  // Chart data: Spend breakdown by shipment (chronological oldest -> newest left-to-right)
  const spendChartItems: ChartDataItem[] = useMemo(() => {
    if (!data?.jobSpendHistory || data.jobSpendHistory.length === 0) {
      return [];
    }
    return [...data.jobSpendHistory.slice(0, 10)].reverse().map((j, idx) => ({
      id: j.jobId || `job-${idx}`,
      label: j.jobTitle.length > 18 ? `${j.jobTitle.substring(0, 18)}…` : j.jobTitle,
      value: Math.round(j.totalPaidCents / 100),
    }));
  }, [data?.jobSpendHistory]);

  if (!isSender) return <Navigate to="/" replace />;

  return (
    <div className="space-y-6 pb-12">
      {/* ─── Top Header & Controls ─── */}
      <div className="flex flex-col gap-4 border-b border-clox-border pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-2.5 py-0.5 text-xs font-semibold text-clox-orange ring-1 ring-inset ring-orange-600/20">
              <Package className="h-3.5 w-3.5" />
              <span>{data?.companyName || displayName || t('finance.sender.freightSender', { defaultValue: 'Freight Sender' })}</span>
            </span>
            {data?.gstRegistered ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{t('finance.sender.gstRegistered', { defaultValue: 'GST Registered' })}</span>
              </span>
            ) : null}
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-clox-ink sm:text-3xl">
            {t('finance.sender.title', { defaultValue: 'Freight Spend & Tax Invoices' })}
          </h1>
          <p className="mt-0.5 text-xs text-clox-mute sm:text-sm">
            {t('finance.sender.subtitle', {
              gstPercent:
                typeof data?.gstPercent === 'number' && Number.isFinite(data.gstPercent)
                  ? Math.max(0, data.gstPercent)
                  : 10,
              defaultValue:
                'Gross freight outlay, {{gstPercent}}% Australian GST input tax credits, surcharges, and live payment holds',
            })}
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex max-w-full flex-wrap rounded-clox-sm border border-clox-border bg-clox-surface p-1 shadow-clox-1">
            {(
              [
                ['today', t('finance.periods.today', { defaultValue: 'Today' })],
                ['week', t('finance.periods.week', { defaultValue: 'Week' })],
                ['month', t('finance.periods.month', { defaultValue: 'Month' })],
                ['quarter', t('finance.periods.quarter', { defaultValue: 'Quarter' })],
                ['year', t('finance.periods.year', { defaultValue: 'Year' })],
                ['all', t('finance.periods.all', { defaultValue: 'All' })],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPeriod(key)}
                className={cn(
                  'rounded-[4px] px-2.5 py-1 text-xs font-semibold transition',
                  period === key
                    ? 'bg-clox-navy-ink text-white shadow-sm'
                    : 'text-clox-mute hover:text-clox-ink',
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="gap-1.5"
            disabled={exportingCsv}
            onClick={() => {
              void handleExportCsv();
            }}
            title={t('finance.exportCsvTitle', {
              defaultValue: 'Download ledger CSV for the selected period (AUD cents)',
            })}
          >
            <Download className={cn('h-3.5 w-3.5', exportingCsv && 'animate-pulse')} aria-hidden />
            <span className="sr-only sm:not-sr-only sm:inline">
              {exportingCsv
                ? t('finance.exporting', { defaultValue: 'Exporting…' })
                : t('finance.exportCsv', { defaultValue: 'Export CSV' })}
            </span>
          </Button>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => refetch()}
            disabled={isFetching}
            className="gap-1.5"
            title={t('finance.refresh', { defaultValue: 'Refresh' })}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isFetching && 'animate-spin')} aria-hidden />
            <span className="sr-only sm:not-sr-only sm:inline">{t('finance.refresh', { defaultValue: 'Refresh' })}</span>
          </Button>
        </div>
      </div>

      {/* Error Notice */}
      {isError ? (
        <Notice
          tone="error"
          title={t('finance.errorTitle', { defaultValue: 'Unable to load freight spend data' })}
        >
          {getErrorDetail(error)}
        </Notice>
      ) : null}

      {/* Loading Block */}
      {isLoading ? (
        <LoadingBlock
          label={t('finance.loading', { defaultValue: 'Aggregating freight spend and GST totals...' })}
        />
      ) : null}

      {/* ─── 4 KPI Metrics Row ─── */}
      {data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* 1. Gross Freight Spend */}
          <div className="rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1 transition hover:shadow-clox-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-clox-mute">
                {(data.gstPercent ?? 10) > 0
                  ? t('finance.sender.grossSpend', { defaultValue: 'Gross Spend (Inc GST)' })
                  : t('finance.sender.grossSpendNoGst', { defaultValue: 'Total Spend (No GST)' })}
                <InfoHint
                  label="Gross spend explanation"
                  text={t('finance.sender.grossSpendHint', {
                    defaultValue:
                      'Total amount billed to your card across booked freight, platform service fees, and paid surcharges (after any refunds).',
                  })}
                />
              </span>
              <div className="rounded-full bg-orange-50 p-2 text-clox-orange">
                <Receipt className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 font-display text-2xl font-bold text-clox-ink sm:text-3xl">
              {formatDollars(data.summary.totalSpendIncGstCents)}
            </div>
            <div className="mt-2 flex items-center justify-between text-xs text-clox-mute">
              <span>
                {t('finance.sender.grossSpendSub', {
                  count: data.summary.completedJobsCount,
                  defaultValue: `${data.summary.completedJobsCount} completed loads`,
                })}
              </span>
              <span className="font-semibold text-clox-orange">
                {t('finance.sender.allFreight', { defaultValue: 'All booked freight' })}
              </span>
            </div>
          </div>

          {/* 2. Net Freight (Ex GST) */}
          <div className="rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1 transition hover:shadow-clox-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-clox-mute">
                {(data.gstPercent ?? 10) > 0
                  ? t('finance.sender.netFreight', { defaultValue: 'Net Freight (Ex GST)' })
                  : t('finance.sender.netFreightNoGst', { defaultValue: 'Base Freight' })}
                <InfoHint
                  label="Net freight explanation"
                  text={t('finance.sender.netFreightHint', {
                    defaultValue:
                      'Your pre-tax freight outlay before GST (Gross Spend minus the GST component). Used as your freight expense figure on BAS / profit-and-loss reports.',
                  })}
                />
              </span>
              <div className="rounded-full bg-blue-50 p-2 text-blue-600">
                <DollarSign className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 font-display text-2xl font-bold text-clox-ink sm:text-3xl">
              {formatDollars(data.summary.totalSpendExGstCents)}
            </div>
            <div className="mt-2 flex items-center justify-between text-xs text-clox-mute">
              <span>{t('finance.sender.netFreightSub', { defaultValue: 'Tax-exclusive base' })}</span>
              <span className="font-semibold text-blue-700">
                {t('finance.sender.preTax', { defaultValue: 'Pre-tax outlay' })}
              </span>
            </div>
          </div>

          {/* 3. GST Component */}
          {(() => {
            const gstRate =
              typeof data.gstPercent === 'number' && Number.isFinite(data.gstPercent)
                ? Math.max(0, data.gstPercent)
                : 10;
            return (
              <div className="rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1 transition hover:shadow-clox-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-clox-mute">
                    {t('finance.sender.gst', {
                      gstPercent: gstRate,
                      defaultValue: `GST Component (${gstRate}%)`,
                    })}
                    <InfoHint
                      label="GST component explanation"
                      text={t('finance.sender.gstHint', {
                        defaultValue:
                          'GST charged by CLOX on your Tax Invoices under the Australian Principal model. GST-registered senders can claim this as Input Tax Credits on their BAS.',
                      })}
                    />
                  </span>
                  <div className="rounded-full bg-emerald-50 p-2 text-emerald-600">
                    <FileText className="h-4 w-4" />
                  </div>
                </div>
                <div className="mt-3 font-display text-2xl font-bold text-emerald-800 sm:text-3xl">
                  {formatDollars(data.summary.totalGstCents)}
                </div>
                <div className="mt-2 flex items-center justify-between text-xs text-clox-mute">
                  {gstRate <= 0 ? (
                    <span>
                      {t('finance.sender.gstExemptNote', {
                        defaultValue: 'No GST applied (0%)',
                      })}
                    </span>
                  ) : data.gstRegistered ? (
                    <>
                      <span>{t('finance.sender.gstSub', { defaultValue: 'Claimable Input Credits' })}</span>
                      <span className="font-semibold text-emerald-700">
                        {t('finance.sender.atoCompliant', { defaultValue: 'ATO Compliant' })}
                      </span>
                    </>
                  ) : (
                    <span>
                      {t('finance.sender.gstNotRegisteredNote', {
                        gstPercent: gstRate,
                        defaultValue: `${gstRate}% AU GST included (not GST-registered)`,
                      })}
                    </span>
                  )}
                </div>
              </div>
            );
          })()}

          {/* 4. Active Payment Holds */}
          <div className="rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1 transition hover:shadow-clox-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-clox-mute">
                {t('finance.sender.inEscrow', { defaultValue: 'Protected Payment Hold (In Transit)' })}
              </span>
              <div className="rounded-full bg-sky-50 p-2 text-sky-600">
                <Clock className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 font-display text-2xl font-bold text-clox-ink sm:text-3xl">
              {formatDollars(data.summary.inEscrowCents)}
            </div>
            <div className="mt-2 flex items-center justify-between text-xs text-clox-mute">
              <span>
                {data.summary.activeJobsCount === 1
                  ? t('finance.sender.inEscrowSubOne', { defaultValue: '1 load on road' })
                  : t('finance.sender.inEscrowSub', {
                      count: data.summary.activeJobsCount,
                      defaultValue: `${data.summary.activeJobsCount} loads on road`,
                    })}
              </span>
              <span className="font-semibold text-sky-700">
                {t('finance.sender.protectedEscrow', { defaultValue: 'Protected payment hold' })}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {/* ─── Surcharges Breakdown & Gate Audits ─── */}
      {data?.surchargesBreakdown ? (
        <div className="rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-clox-border-soft pb-4">
            <div>
              <h2 className="font-display text-base font-bold text-clox-ink">
                {t('finance.sender.surchargesTitle', { defaultValue: 'Surcharges & Operational Adjustments' })}
              </h2>
              <p className="mt-0.5 text-xs text-clox-mute">
                {t('finance.sender.surchargesSubtitle', {
                  defaultValue: 'Automated gate scale adjustments and waiting detention fees applied to shipments',
                })}
              </p>
            </div>
            <Link
              to="/surcharges"
              className="clox-btn clox-btn-secondary inline-flex items-center gap-1.5 text-xs font-semibold"
            >
              <span>{t('finance.sender.viewSurchargeInvoices', { defaultValue: 'View Surcharge Invoices' })}</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/40 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-clox-mute">
                <Scale className="h-4 w-4 text-clox-orange" />
                <span>{t('finance.sender.massTitle', { defaultValue: 'Weighbridge Mass Adjustments' })}</span>
              </div>
              <div className="mt-2 font-display text-xl font-bold text-clox-ink">
                {formatDollars(data.surchargesBreakdown.massCents)}
              </div>
              <p className="mt-1 text-[11px] text-clox-mute">
                {t('finance.sender.massDesc', {
                  defaultValue: 'Discrepancies where actual weighbridge scale exceeded declared weight',
                })}
              </p>
            </div>

            <div className="rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/40 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-clox-mute">
                <Clock className="h-4 w-4 text-blue-600" />
                <span>{t('finance.sender.waitingTitle', { defaultValue: 'Waiting Time Detention' })}</span>
              </div>
              <div className="mt-2 font-display text-xl font-bold text-clox-ink">
                {formatDollars(data.surchargesBreakdown.waitingCents)}
              </div>
              <p className="mt-1 text-[11px] text-clox-mute">
                {t('finance.sender.waitingDesc', {
                  defaultValue: 'Loading or unloading delays exceeding the included standard window',
                })}
              </p>
            </div>

            <div className="rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/40 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-clox-mute">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <span>{t('finance.sender.pendingTitle', { defaultValue: 'Pending Surcharge Balance' })}</span>
              </div>
              <div className="mt-2 font-display text-xl font-bold text-amber-800">
                {formatDollars(data.surchargesBreakdown.pendingCents)}
              </div>
              <p className="mt-1 text-[11px] text-clox-mute">
                {t('finance.sender.pendingDesc', {
                  defaultValue: 'Incurred charges currently awaiting payment settlement',
                })}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {/* ─── Interactive Chart: Spend History ─── */}
      <div className="rounded-clox-md border border-clox-border bg-clox-surface p-6 shadow-clox-1">
        <InteractiveChart
          title={t('finance.sender.chartTitle', { defaultValue: 'Freight Outlay per Shipment' })}
          subtitle={t('finance.sender.chartSubtitle', {
            defaultValue: 'Recent full-load freight bookings (inclusive of GST)',
          })}
          items={spendChartItems}
          defaultVisual="area"
          allowedVisuals={['area', 'line', 'bar']}
          valuePrefix={CURRENCY_SYMBOL}
          formatValue={(v: number) => `${CURRENCY_SYMBOL}${v.toLocaleString()}`}
        />
      </div>

      {/* ─── Job Spend History & Tax Invoices Table ─── */}
      <div className="rounded-clox-md border border-clox-border bg-clox-surface p-6 shadow-clox-1">
        <div className="flex items-center justify-between border-b border-clox-border-soft pb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-clox-ink">
              {t('finance.sender.ledgerTitle', { defaultValue: 'Tax Invoice & Freight History' })}
            </h2>
            <p className="mt-0.5 text-xs text-clox-mute">
              {t('finance.sender.ledgerSubtitle', {
                defaultValue: 'Itemized charges, base freight, surcharges, and payment receipts',
              })}
            </p>
          </div>
          <Link
            to="/jobs"
            className="clox-btn clox-btn-secondary inline-flex items-center gap-1.5 text-xs font-semibold"
          >
            <span>{t('finance.sender.viewAllJobs', { defaultValue: 'View All Jobs' })}</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="mt-4">
          <DataTable
            minWidthClassName="min-w-[52rem]"
            headers={[
              t('finance.carrier.trip', { defaultValue: 'Shipment / Job' }),
              t('finance.sender.bookedDate', { defaultValue: 'Booked Date' }),
              t('finance.sender.baseFare', { defaultValue: 'Base Fare (Inc GST)' }),
              t('finance.sender.surchargesCol', { defaultValue: 'Surcharges' }),
              t('finance.sender.totalPaid', { defaultValue: 'Total Paid' }),
              t('finance.sender.paymentStatus', { defaultValue: 'Payment Status' }),
              t('finance.sender.documentsCol', { defaultValue: 'Documents' }),
            ]}
            headerClassNames={[
              undefined,
              undefined,
              'text-right',
              'text-right',
              'text-right',
              'text-right',
              'text-right',
            ]}
            sortKeys={['job', 'bookedAt', 'baseFare', 'surcharges', 'totalPaid', 'status', null]}
            sort={spendSort}
          >
            {spendSort.sortedRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-xs text-clox-mute">
                  {t('finance.sender.noTransactions', { defaultValue: 'No freight transactions found for the selected period.' })}
                </td>
              </tr>
            ) : (
              spendSort.sortedRows.map((row) => (
                <tr key={row.jobId} className="border-t border-clox-border-soft text-xs transition hover:bg-clox-surface-alt/40">
                  <td className="px-4 py-3 font-semibold text-clox-ink">
                    <Link
                      to={`/jobs/${row.jobId}`}
                      className="text-clox-ink hover:text-clox-orange hover:underline"
                    >
                      {row.jobTitle}
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] font-normal text-clox-mute">
                      <RefCodeBadge code={row.jobRefCode} fallbackId={row.jobId} />
                      {row.poReference ? <span>· PO: {row.poReference}</span> : null}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-clox-mute">
                    {formatDate(row.createdAt)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-clox-ink">
                    {formatDollars(row.baseFareIncGstCents)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-clox-mute">
                    {row.surchargesIncGstCents > 0
                      ? formatDollars(row.surchargesIncGstCents)
                      : formatDollars(0)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-clox-ink">
                    {formatDollars(row.totalPaidCents)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {row.paymentStatus === 'SUCCEEDED' ||
                    row.paymentStatus === 'PAID' ||
                    row.paymentStatus === 'CONFIRMED' ? (
                      row.status === 'COMPLETED' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" />
                          {t('finance.sender.paid', { defaultValue: 'Paid' })}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                          <Clock className="h-3 w-3" />
                          {t('finance.sender.inEscrowStatus', { defaultValue: 'Payment Held' })}
                        </span>
                      )
                    ) : row.paymentStatus === 'FAILED' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                        {t('finance.sender.paymentFailed', { defaultValue: 'Payment Failed' })}
                      </span>
                    ) : row.paymentStatus === 'CANCELLED' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                        {t('finance.sender.paymentCancelled', { defaultValue: 'Cancelled' })}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                        <Clock className="h-3 w-3" />
                        {t('finance.sender.paymentPending', { defaultValue: 'Pending Payment' })}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {row.tripId && (row.hasTaxInvoice || row.hasPod) ? (
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {row.hasTaxInvoice ? (
                          <button
                            type="button"
                            disabled={downloadingDocKey !== null}
                            onClick={() => void handleDownloadDoc(row.tripId!, 'tax-invoice')}
                            className="inline-flex items-center gap-1 rounded-clox-sm border border-clox-border bg-clox-surface px-2 py-1 text-[11px] font-medium text-clox-ink transition hover:border-clox-orange hover:text-clox-orange disabled:opacity-50"
                          >
                            <Receipt className="h-3 w-3" aria-hidden />
                            {downloadingDocKey === `${row.tripId}:tax-invoice` ? '…' : 'Tax Invoice'}
                          </button>
                        ) : null}
                        {row.hasPod ? (
                          <button
                            type="button"
                            disabled={downloadingDocKey !== null}
                            onClick={() => void handleDownloadDoc(row.tripId!, 'pod')}
                            className="inline-flex items-center gap-1 rounded-clox-sm border border-clox-border bg-clox-surface px-2 py-1 text-[11px] font-medium text-clox-ink transition hover:border-clox-orange hover:text-clox-orange disabled:opacity-50"
                          >
                            <FileText className="h-3 w-3" aria-hidden />
                            {downloadingDocKey === `${row.tripId}:pod` ? '…' : 'POD'}
                          </button>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-clox-faint">—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </DataTable>
        </div>
      </div>
    </div>
  );
}
