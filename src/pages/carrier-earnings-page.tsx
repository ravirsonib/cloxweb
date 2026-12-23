import { useMutation, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CarrierStatementsAndRctiPanel } from '@/components/ato-exports-panel';
import {
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  Clock,
  DollarSign,
  Download,
  Landmark,
  RefreshCw,
  Truck,
} from 'lucide-react';
import { LoadingBlock } from '@/components/status-blocks';
import {
  Button,
  DataTable,
  InfoHint,
  InteractiveChart,
  Notice,
  useTableSort,
  useToast,
  type ChartDataItem,
} from '@/components/ui';
import {
  createCarrierConnectManageLink,
  exportCarrierFinanceCsv,
  getCarrierFinance,
  getErrorDetail,
  openCarrierConnectManageLink,
} from '@/lib/api';
import { cn } from '@/lib/cn';
import { CURRENCY_SYMBOL, formatDollars } from '@/lib/currency';
import { formatDate } from '@/lib/datetime';
import { AppRole, type FinanceQuery } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';

type PeriodOption = 'today' | 'week' | 'month' | 'quarter' | 'year' | 'all';

export function CarrierEarningsPage() {
  const { t } = useTranslation();
  const toast = useToast();
  const role = useAuthStore((s) => s.role);
  const displayName = useAuthStore((s) => s.displayName);
  const isCarrier = role === AppRole.TRANSPORT_COMPANY;

  const [period, setPeriod] = useState<PeriodOption>('month');
  const [exportingCsv, setExportingCsv] = useState(false);

  const queryParams: FinanceQuery = useMemo(() => {
    return { period };
  }, [period]);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['carrier-finance', queryParams],
    queryFn: ({ signal }) => getCarrierFinance(queryParams, { signal }),
    enabled: isCarrier,
  });

  const openBankManage = useMutation({
    mutationFn: () => createCarrierConnectManageLink('/carrier/earnings'),
    onSuccess: (link) => {
      const opened = openCarrierConnectManageLink(link);
      if (!opened) {
        toast.info(
          t('account.payoutAccountMockOpened', {
            defaultValue:
              'Practice Stripe mode: in live mode this opens your Stripe Express Dashboard to update your bank account.',
          }),
        );
        void refetch();
      }
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  async function handleExportCsv() {
    if (exportingCsv) return;
    setExportingCsv(true);
    try {
      await exportCarrierFinanceCsv(queryParams);
    } catch (err) {
      toast.error(getErrorDetail(err), t('finance.exportFailed', { defaultValue: 'Export failed' }));
    } finally {
      setExportingCsv(false);
    }
  }

  const carrierPercent = data?.carrierPercent ?? 70;
  const clearingDays = data?.clearingDays ?? 7;
  const clearingPhrase =
    clearingDays === 0
      ? t('finance.carrier.clearingInstant', { defaultValue: 'instant settlement' })
      : t('finance.carrier.clearingDays', {
          count: clearingDays,
          defaultValue: `${clearingDays}-day clearing pipeline`,
        });

  const tripLedgerRows = useMemo(() => data?.tripLedger ?? [], [data?.tripLedger]);
  const transferRows = useMemo(() => data?.recentTransfers ?? [], [data?.recentTransfers]);
  const ledgerSort = useTableSort(tripLedgerRows, {
    trip: (r) => r.jobTitle,
    completedAt: (r) => (r.completedAt ? new Date(r.completedAt).getTime() : null),
    gross: (r) => r.grossFareCents,
    net: (r) => r.carrierNetCents,
    status: (r) => r.status,
  });
  const transfersSort = useTableSort(transferRows, {
    date: (r) => new Date(r.createdAt).getTime(),
    ref: (r) => r.id,
    stripeId: (r) => r.stripeTransferId ?? '',
    amount: (r) => r.amountCents,
  });

  // Chart data: Net earnings per trip (never fabricate placeholder bars when empty)
  const tripChartItems: ChartDataItem[] = useMemo(() => {
    if (!data?.tripLedger || data.tripLedger.length === 0) {
      return [];
    }
    return data.tripLedger.slice(0, 10).map((t, idx) => ({
      id: t.tripId || `trip-${idx}`,
      label: t.jobTitle.length > 18 ? `${t.jobTitle.substring(0, 18)}…` : t.jobTitle,
      value: Math.round(t.carrierNetCents / 100),
    }));
  }, [data?.tripLedger]);

  if (!isCarrier) return <Navigate to="/" replace />;

  return (
    <div className="space-y-6 pb-12">
      {/* ─── Top Header & Controls ─── */}
      <div className="flex flex-col gap-4 border-b border-clox-border pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700 ring-1 ring-inset ring-blue-700/10">
              <Truck className="h-3.5 w-3.5" />
              <span>{data?.companyName || displayName || t('finance.carrier.carrierFleet', { defaultValue: 'Carrier Fleet' })}</span>
            </span>
            {data?.payoutsEnabled ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{t('finance.carrier.payoutsActive', { defaultValue: 'Stripe Payouts Active' })}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700 ring-1 ring-inset ring-amber-600/20">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>{t('finance.carrier.payoutsPending', { defaultValue: 'Payout Verification Pending' })}</span>
              </span>
            )}
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-clox-ink sm:text-3xl">
            {t('finance.carrier.title', { defaultValue: 'Carrier Earnings & Payouts' })}
          </h1>
          <p className="mt-0.5 text-xs text-clox-mute sm:text-sm">
            {t('finance.carrier.subtitle', {
              percent: carrierPercent,
              clearing: clearingPhrase,
              defaultValue: `Guaranteed ${carrierPercent}% net freight payouts with ${clearingPhrase} and direct bank transfers`,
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
            onClick={() => openBankManage.mutate()}
            disabled={openBankManage.isPending}
            className="gap-1.5"
            title={t('finance.carrier.manageBankTitle', {
              defaultValue: 'View or change your payout bank account on Stripe',
            })}
          >
            <Landmark className="h-3.5 w-3.5" />
            <span>
              {openBankManage.isPending
                ? t('account.payoutAccountOpening', { defaultValue: 'Opening Stripe…' })
                : t('finance.carrier.manageBank', { defaultValue: 'Manage Bank Account' })}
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
            <RefreshCw className={cn('h-3.5 w-3.5', isFetching && 'animate-spin')} />
            <span className="hidden sm:inline">{t('finance.refresh', { defaultValue: 'Refresh' })}</span>
          </Button>
        </div>
      </div>

      {/* Stripe Connect Warning if not enabled */}
      {data && !data.payoutsEnabled ? (
        <Notice
          tone="warn"
          title={t('finance.carrier.payoutsHoldTitle', { defaultValue: 'Bank Payouts On Hold' })}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {t('finance.carrier.payoutsHoldBody', {
                defaultValue:
                  'Your Stripe Connect account requires bank account details or identity verification before earnings can be disbursed to your bank. Please update your account details.',
              })}
            </span>
            <Button
              type="button"
              variant="cta"
              size="sm"
              disabled={openBankManage.isPending}
              onClick={() => openBankManage.mutate()}
            >
              {openBankManage.isPending
                ? t('account.payoutAccountOpening', { defaultValue: 'Opening Stripe…' })
                : t('account.payoutAccountRepairCta', {
                    defaultValue: 'Update bank & verification on Stripe',
                  })}
            </Button>
          </div>
        </Notice>
      ) : null}

      {/* Error Notice */}
      {isError ? (
        <Notice
          tone="error"
          title={t('finance.errorTitle', { defaultValue: 'Unable to load earnings data' })}
        >
          {getErrorDetail(error)}
        </Notice>
      ) : null}

      {/* Loading Block */}
      {isLoading ? (
        <LoadingBlock
          label={t('finance.loading', { defaultValue: 'Calculating carrier disbursements...' })}
        />
      ) : null}

      {/* ─── 4 KPI Metrics Row ─── */}
      {data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* 1. Total Net Earned */}
          <div className="rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1 transition hover:shadow-clox-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-clox-mute">
                {t('finance.carrier.netEarned', {
                  percent: carrierPercent,
                  defaultValue: `Total Net Earned (${carrierPercent}%)`,
                })}
                <InfoHint
                  label="Carrier net earned explanation"
                  text={t('finance.carrier.netEarnedHint', {
                    defaultValue:
                      'Your net carrier share across completed trips. GST-registered carriers receive ex-GST + GST on an RCTI; non-GST carriers receive ex-GST with A$0 GST on a Payment Statement.',
                  })}
                />
              </span>
              <div className="rounded-full bg-blue-50 p-2 text-blue-600">
                <DollarSign className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 font-display text-2xl font-bold text-clox-ink sm:text-3xl">
              {formatDollars(data.summary.totalEarnedCents)}
            </div>
            <p className="mt-1 text-[11px] text-clox-mute">
              {(() => {
                const gstRate =
                  data.gstRegistered === false
                    ? 0
                    : typeof data.gstPercent === 'number' && Number.isFinite(data.gstPercent)
                      ? Math.max(0, data.gstPercent)
                      : 10;
                if (gstRate <= 0) {
                  return t('finance.carrier.noGstBreakdown', {
                    defaultValue: 'No GST (0%)',
                  });
                }
                const exGstCents = Math.round(
                  data.summary.totalEarnedCents / (1 + gstRate / 100),
                );
                const gstCents = data.summary.totalEarnedCents - exGstCents;
                return t('finance.carrier.gstBreakdown', {
                  exGst: formatDollars(exGstCents),
                  gst: formatDollars(gstCents),
                  gstPercent: gstRate,
                  defaultValue: `Ex-GST ${formatDollars(exGstCents)} + ${gstRate}% GST ${formatDollars(gstCents)}`,
                });
              })()}
            </p>
            <div className="mt-2 flex items-center justify-between text-xs text-clox-mute">
              <span>
                {t('finance.carrier.netEarnedSub', {
                  count: data.summary.completedTripsCount,
                  defaultValue: `${data.summary.completedTripsCount} delivered trips`,
                })}
              </span>
              <span className="font-semibold text-emerald-700">
                {t('finance.carrier.netShare', {
                  percent: carrierPercent,
                  defaultValue: `${carrierPercent}% Net Share`,
                })}
              </span>
            </div>
          </div>

          {/* 2. Clearing Balance */}
          <div className="rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1 transition hover:shadow-clox-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-clox-mute">
                {clearingDays === 0
                  ? t('finance.carrier.clearingImmediate', { defaultValue: 'Immediate Settlement' })
                  : t('finance.carrier.clearingHold', {
                      days: clearingDays,
                      defaultValue: `${clearingDays}-Day Clearing Hold`,
                    })}
              </span>
              <div className="rounded-full bg-amber-50 p-2 text-amber-600">
                <Clock className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 font-display text-2xl font-bold text-amber-800 sm:text-3xl">
              {formatDollars(data.summary.clearingCents)}
            </div>
            <div className="mt-2 flex items-center justify-between text-xs text-clox-mute">
              <span>{t('finance.carrier.clearingSub', { defaultValue: 'Cooling-off buffer' })}</span>
              <span className="font-semibold text-amber-700">
                {t('finance.carrier.clearingSoon', { defaultValue: 'Clearing soon' })}
              </span>
            </div>
          </div>

          {/* 3. Disbursed to Bank */}
          <div className="rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1 transition hover:shadow-clox-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-clox-mute">
                {t('finance.carrier.paidOut', { defaultValue: 'Paid Out to Bank' })}
              </span>
              <div className="rounded-full bg-emerald-50 p-2 text-emerald-600">
                <Banknote className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 font-display text-2xl font-bold text-emerald-800 sm:text-3xl">
              {formatDollars(data.summary.paidOutCents)}
            </div>
            <div className="mt-2 flex items-center justify-between text-xs text-clox-mute">
              <span>{t('finance.carrier.paidOutSub', { defaultValue: 'Direct Stripe Payout' })}</span>
              <span className="font-semibold text-emerald-700">
                {t('finance.carrier.finalized', { defaultValue: 'Finalised' })}
              </span>
            </div>
          </div>

          {/* 4. Active In-Progress Freight */}
          <div className="rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1 transition hover:shadow-clox-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-clox-mute">
                {t('finance.carrier.inTransit', { defaultValue: 'In-Transit Payment Hold' })}
              </span>
              <div className="rounded-full bg-sky-50 p-2 text-sky-600">
                <Truck className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 font-display text-2xl font-bold text-clox-ink sm:text-3xl">
              {formatDollars(data.summary.inProgressCents)}
            </div>
            <div className="mt-2 flex items-center justify-between text-xs text-clox-mute">
              <span>
                {data.summary.activeTripsCount === 1
                  ? t('finance.carrier.inTransitSubOne', { defaultValue: '1 load on road' })
                  : t('finance.carrier.inTransitSub', {
                      count: data.summary.activeTripsCount,
                      defaultValue: `${data.summary.activeTripsCount} loads on road`,
                    })}
              </span>
              <span className="font-semibold text-sky-700">
                {t('finance.sender.inEscrowStatus', { defaultValue: 'Payment Held' })}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {/* ─── Settlement Policy Banner ─── */}
      <CarrierStatementsAndRctiPanel />
      <div className="rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1">
        <h3 className="font-display text-sm font-bold text-clox-ink">
          {t('finance.carrier.howItWorksTitle', {
            percent: carrierPercent,
            defaultValue: `How CLOX ${carrierPercent}% Carrier Payments Work`,
          })}
        </h3>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/40 p-3.5">
            <div className="flex items-center gap-2 text-xs font-bold text-clox-ink">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-100 text-blue-700">
                1
              </span>
              <span>{t('finance.carrier.step1Title', { defaultValue: 'Trip Completed & POD Signed' })}</span>
            </div>
            <p className="mt-1.5 text-xs text-clox-mute">
              {t('finance.carrier.step1Desc', {
                percent: carrierPercent,
                defaultValue: `Upon final Proof of Delivery upload, the ${carrierPercent}% net carrier fare is credited to your account.`,
              })}
            </p>
          </div>

          <div className="rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/40 p-3.5">
            <div className="flex items-center gap-2 text-xs font-bold text-clox-ink">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                2
              </span>
              <span>
                {clearingDays === 0
                  ? t('finance.carrier.step2InstantTitle', { defaultValue: 'Immediate Clearance' })
                  : t('finance.carrier.step2Title', {
                      days: clearingDays,
                      defaultValue: `${clearingDays}-Day Quality & Audit Window`,
                    })}
              </span>
            </div>
            <p className="mt-1.5 text-xs text-clox-mute">
              {clearingDays === 0
                ? t('finance.carrier.step2InstantDesc', {
                    defaultValue:
                      'With 0-day clearing enabled, earnings clear immediately upon delivery confirmation for rapid payout.',
                  })
                : t('finance.carrier.step2Desc', {
                    days: clearingDays,
                    defaultValue: `Funds are held for ${clearingDays} days to reconcile weighbridge mass checks, waiting time detention timers, and sender confirmation.`,
                  })}
            </p>
          </div>

          <div className="rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/40 p-3.5">
            <div className="flex items-center gap-2 text-xs font-bold text-clox-ink">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                3
              </span>
              <span>{t('finance.carrier.step3Title', { defaultValue: 'Automatic Bank Disbursement' })}</span>
            </div>
            <p className="mt-1.5 text-xs text-clox-mute">
              {t('finance.carrier.step3Desc', {
                defaultValue:
                  'Cleared funds are transferred straight into your verified bank account via Stripe Connect with zero manual invoicing.',
              })}
            </p>
          </div>
        </div>
      </div>

      {/* ─── Interactive Chart: Earnings by Trip ─── */}
      <div className="rounded-clox-md border border-clox-border bg-clox-surface p-6 shadow-clox-1">
        <InteractiveChart
          title={t('finance.carrier.chartTitle', { defaultValue: 'Net Earnings per Shipment' })}
          subtitle={t('finance.carrier.chartSubtitle', {
            percent: carrierPercent,
            defaultValue: `Recent completed full-load freight payouts (${carrierPercent}% carrier share)`,
          })}
          items={tripChartItems}
          defaultVisual="bar"
          allowedVisuals={['bar', 'line']}
          valuePrefix={CURRENCY_SYMBOL}
          formatValue={(v: number) => `${CURRENCY_SYMBOL}${v.toLocaleString()}`}
        />
      </div>

      {/* ─── Trip Earnings Ledger Table ─── */}
      <div className="rounded-clox-md border border-clox-border bg-clox-surface p-6 shadow-clox-1">
        <div className="flex items-center justify-between border-b border-clox-border-soft pb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-clox-ink">
              {t('finance.carrier.ledgerTitle', { defaultValue: 'Trip Earnings Ledger' })}
            </h2>
            <p className="mt-0.5 text-xs text-clox-mute">
              {t('finance.carrier.ledgerSubtitle', {
                defaultValue: 'Individual trip payouts, gross rates, and clearing status',
              })}
            </p>
          </div>
          <Link
            to="/assignments"
            className="clox-btn clox-btn-secondary inline-flex items-center gap-1.5 text-xs font-semibold"
          >
            <span>{t('finance.carrier.viewAllAssignments', { defaultValue: 'View All Assignments' })}</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="mt-4">
          <DataTable
            minWidthClassName="min-w-[40rem]"
            headers={[
              t('finance.carrier.trip', { defaultValue: 'Trip / Shipment' }),
              t('finance.carrier.completedDate', { defaultValue: 'Completed Date' }),
              t('finance.carrier.grossFreight', { defaultValue: 'Gross Freight' }),
              t('finance.carrier.netShareHeader', {
                percent: carrierPercent,
                defaultValue: `Net ${carrierPercent}% Share`,
              }),
              t('finance.carrier.status', { defaultValue: 'Settlement Status' }),
            ]}
            headerClassNames={[
              undefined,
              undefined,
              'text-right',
              'text-right',
              'text-right',
            ]}
            sortKeys={['trip', 'completedAt', 'gross', 'net', 'status']}
            sort={ledgerSort}
          >
            {ledgerSort.sortedRows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-xs text-clox-mute">
                  {t('finance.carrier.noTrips', { defaultValue: 'No completed trips found for the selected period.' })}
                </td>
              </tr>
            ) : (
              ledgerSort.sortedRows.map((row) => (
                <tr key={row.tripId} className="border-t border-clox-border-soft text-xs transition hover:bg-clox-surface-alt/40">
                  <td className="px-4 py-3 font-semibold text-clox-ink">
                    <div>{row.jobTitle}</div>
                    <div className="text-[10px] font-normal text-clox-mute">ID: {row.jobId}</div>
                  </td>
                  <td className="px-4 py-3 text-clox-mute">
                    {row.completedAt ? formatDate(row.completedAt) : t('common.active', { defaultValue: 'Active' })}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-clox-ink">
                    {formatDollars(row.grossFareCents)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-blue-700">
                    {formatDollars(row.carrierNetCents)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {row.status === 'PAID' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" />
                        {t('finance.carrier.cleared', { defaultValue: 'Cleared' })}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                        <Clock className="h-3 w-3" />
                        {clearingDays === 0
                          ? t('finance.carrier.inInstantHold', { defaultValue: 'Payout Processing' })
                          : t('finance.carrier.inHold', {
                              days: clearingDays,
                              defaultValue: `In ${clearingDays}-Day Hold`,
                            })}
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </DataTable>
        </div>
      </div>

      {/* ─── Stripe Direct Bank Transfers ─── */}
      {transfersSort.sortedRows.length > 0 ? (
        <div className="rounded-clox-md border border-clox-border bg-clox-surface p-6 shadow-clox-1">
          <div className="border-b border-clox-border-soft pb-4">
            <h2 className="font-display text-lg font-bold text-clox-ink">
              {t('finance.carrier.bankTransfers', { defaultValue: 'Bank Transfers' })}
            </h2>
            <p className="mt-0.5 text-xs text-clox-mute">
              {t('finance.carrier.bankTransfersSub', {
                defaultValue: 'Automated payouts transferred directly to your nominated bank account via Stripe Connect',
              })}
            </p>
          </div>
          <div className="mt-4">
            <DataTable
              minWidthClassName="min-w-[36rem]"
              headers={[
                t('finance.carrier.transferDate', { defaultValue: 'Transfer Date' }),
                t('finance.carrier.reference', { defaultValue: 'Reference' }),
                t('finance.carrier.stripeTransferId', { defaultValue: 'Stripe Transfer ID' }),
                t('finance.carrier.amountDisbursed', { defaultValue: 'Amount Disbursed' }),
              ]}
              headerClassNames={[undefined, undefined, undefined, 'text-right']}
              sortKeys={['date', 'ref', 'stripeId', 'amount']}
              sort={transfersSort}
            >
              {transfersSort.sortedRows.map((tx) => (
                <tr key={tx.id} className="border-t border-clox-border-soft text-xs transition hover:bg-clox-surface-alt/40">
                  <td className="px-4 py-3 text-clox-mute">
                    {formatDate(tx.createdAt)}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-clox-ink">{tx.id}</td>
                  <td className="px-4 py-3 font-mono text-[11px] text-clox-mute">
                    {tx.stripeTransferId || 'Automatic Batch'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-emerald-700">
                    {formatDollars(tx.amountCents)}
                  </td>
                </tr>
              ))}
            </DataTable>
          </div>
        </div>
      ) : null}
    </div>
  );
}
