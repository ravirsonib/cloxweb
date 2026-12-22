import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { SuperAdminAtoExportsPanel } from '@/components/ato-exports-panel';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  DollarSign,
  Download,
  Eye,
  Play,
  RefreshCw,
  Scale,
  ShieldCheck,
  TrendingUp,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { LoadingBlock } from '@/components/status-blocks';
import {
  AnimatedNumber,
  Button,
  DataTable,
  InteractiveChart,
  Notice,
  RefCodeBadge,
  StatusPill,
  useConfirm,
  useTableSort,
  useToast,
  type ChartDataItem,
} from '@/components/ui';
import {
  exportSuperFinanceCsv,
  getActiveSettlementCycle,
  getErrorDetail,
  getReconciliationReport,
  getRevenueSplitSettings,
  getSettlementCycleDetail,
  getSuperFinance,
  listSettlementCycles,
  runSettlementDisbursement,
  type RunDisbursementResult,
  type SettlementCycleStatus,
} from '@/lib/api';
import { cn } from '@/lib/cn';
import { CURRENCY_SYMBOL, formatDollars } from '@/lib/currency';
import { formatDate, formatDateTime } from '@/lib/datetime';
import { AdminRole, type FinanceQuery } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';

type PeriodOption = 'today' | 'week' | 'month' | '30d' | 'quarter' | 'year' | 'all' | 'custom';
type MainTab = 'overview' | 'cycles' | 'reconciliation';

export function FinancePage() {
  const { t } = useTranslation('common');
  const role = useAuthStore((s) => s.role);
  const toast = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();

  const [mainTab, setMainTab] = useState<MainTab>('overview');
  const [period, setPeriod] = useState<PeriodOption>('month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [appliedCustomDates, setAppliedCustomDates] = useState<{ from?: string; to?: string }>({});
  const [leaderboardTab, setLeaderboardTab] = useState<'senders' | 'carriers'>('senders');
  const [exportingCsv, setExportingCsv] = useState(false);

  // Cycles state
  const [cyclesPage, setCyclesPage] = useState(1);
  const [selectedCycleId, setSelectedCycleId] = useState<string | null>(null);
  const [runModalOpen, setRunModalOpen] = useState(false);
  const [isDryRun, setIsDryRun] = useState(true);
  const [runNotes, setRunNotes] = useState('');
  const [lastRunResult, setLastRunResult] = useState<RunDisbursementResult | null>(null);

  useEffect(() => {
    if (!runModalOpen && !selectedCycleId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (selectedCycleId) setSelectedCycleId(null);
        else if (runModalOpen) setRunModalOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [runModalOpen, selectedCycleId]);

  const query: FinanceQuery = useMemo(() => {
    if (period === 'custom') {
      return {
        from: appliedCustomDates.from || undefined,
        to: appliedCustomDates.to || undefined,
      };
    }
    return {
      period: period === '30d' ? '30d' : period,
    };
  }, [period, appliedCustomDates]);

  // Query 1: Super Finance Global
  const financeQuery = useQuery({
    queryKey: ['settlements', 'finance', 'super', query],
    queryFn: ({ signal }) => getSuperFinance(query, { signal }),
    enabled: role === AdminRole.SUPER_ADMIN,
  });

  const revenueSplitQuery = useQuery({
    queryKey: ['admin', 'revenue-split'],
    queryFn: ({ signal }) => getRevenueSplitSettings({ signal }),
    enabled: role === AdminRole.SUPER_ADMIN,
  });
  const nationalCarrierPercent =
    revenueSplitQuery.data?.carrierPercent ??
    revenueSplitQuery.data?.effective.percents.carrierPercent ??
    70;
  const nationalCloxPoolPercent = Math.max(0, 100 - nationalCarrierPercent);
  const nationalCloxPool =
    revenueSplitQuery.data?.cloxPool ??
    revenueSplitQuery.data?.effective.cloxPool ??
    (revenueSplitQuery.data?.effective.percents.cloxSuperPercent != null
      ? {
          cloxSuperPercent: revenueSplitQuery.data.effective.percents.cloxSuperPercent,
          cloxStatePercent: revenueSplitQuery.data.effective.percents.cloxStatePercent ?? 30,
          cloxLocalPercent: revenueSplitQuery.data.effective.percents.cloxLocalPercent ?? 20,
        }
      : { cloxSuperPercent: 50, cloxStatePercent: 30, cloxLocalPercent: 20 });
  // Gross-equivalent admin shares (for money-chart context only)
  const nationalSuperPercent =
    revenueSplitQuery.data?.effective.percents.superPercent ??
    Math.round((nationalCloxPoolPercent * nationalCloxPool.cloxSuperPercent) / 100);
  const nationalStatePercent =
    revenueSplitQuery.data?.effective.percents.statePercent ??
    Math.round((nationalCloxPoolPercent * nationalCloxPool.cloxStatePercent) / 100);
  const nationalLocalPercent =
    revenueSplitQuery.data?.effective.percents.localPercent ??
    Math.max(0, nationalCloxPoolPercent - nationalSuperPercent - nationalStatePercent);

  // Query 2: Fortnightly Settlement Cycles
  const cyclesQuery = useQuery({
    queryKey: ['settlements', 'cycles', cyclesPage],
    queryFn: ({ signal }) => listSettlementCycles({ page: cyclesPage, limit: 10 }, { signal }),
    enabled: role === AdminRole.SUPER_ADMIN && mainTab === 'cycles',
  });

  // Query 3: Active Open Cycle
  const activeCycleQuery = useQuery({
    queryKey: ['settlements', 'cycles', 'active'],
    queryFn: ({ signal }) => getActiveSettlementCycle({ signal }),
    enabled: role === AdminRole.SUPER_ADMIN && mainTab === 'cycles',
  });

  // Query 4: Daily Reconciliation Report
  const reconcileQuery = useQuery({
    queryKey: ['settlements', 'reconcile'],
    queryFn: ({ signal }) => getReconciliationReport(undefined, { signal }),
    enabled: role === AdminRole.SUPER_ADMIN && mainTab === 'reconciliation',
  });

  // Query 5: Selected Cycle Detail
  const cycleDetailQuery = useQuery({
    queryKey: ['settlements', 'cycles', selectedCycleId],
    queryFn: ({ signal }) => getSettlementCycleDetail(selectedCycleId!, { signal }),
    enabled: Boolean(selectedCycleId),
  });

  // Mutation: Run Disbursement
  const runMutation = useMutation({
    mutationFn: (payload: { cycleId?: string; dryRun?: boolean; notes?: string }) =>
      runSettlementDisbursement(payload),
    onSuccess: (res) => {
      setLastRunResult(res);
      if (!res.dryRun) {
        toast.success(
          t('finance.cycles.disbursementCompleted', {
            amount: ((res.totalDisbursedCents ?? 0) / 100).toFixed(2),
            count: res.lineCount,
            defaultValue: 'Disbursement completed: A${{amount}} AUD across {{count}} lines.',
          }),
          t('finance.cycles.cycleDisbursed', { defaultValue: 'Cycle Disbursed' }),
        );
        void queryClient.invalidateQueries({ queryKey: ['settlements'] });
      } else {
        toast.info(
          t('finance.cycles.dryRunPreview', {
            amount: (res.totalAccruedCents / 100).toFixed(2),
            count: res.lineCount,
            defaultValue: 'Dry run preview: A${{amount}} AUD eligible across {{count}} lines.',
          }),
          t('finance.cycles.dryRunSimulated', { defaultValue: 'Dry Run Simulated' }),
        );
      }
    },
    onError: (err) => {
      toast.error(
        getErrorDetail(err),
        t('finance.cycles.disbursementFailed', { defaultValue: 'Disbursement Failed' }),
      );
    },
  });

  const canExportCsv =
    period !== 'custom' || Boolean(appliedCustomDates.from || appliedCustomDates.to);

  async function handleExportCsv() {
    if (!canExportCsv || exportingCsv) return;
    setExportingCsv(true);
    try {
      await exportSuperFinanceCsv(query);
    } catch (err) {
      toast.error(getErrorDetail(err), t('finance.exportFailed', { defaultValue: 'Export failed' }));
    } finally {
      setExportingCsv(false);
    }
  }

  const topSenderRows = useMemo(
    () => financeQuery.data?.companies?.topSenders ?? [],
    [financeQuery.data?.companies?.topSenders],
  );
  const topCarrierRows = useMemo(
    () => financeQuery.data?.companies?.topCarriers ?? [],
    [financeQuery.data?.companies?.topCarriers],
  );
  const regionalRows = useMemo(
    () => financeQuery.data?.regionalBreakdown ?? [],
    [financeQuery.data?.regionalBreakdown],
  );
  const cycleRows = useMemo(() => cyclesQuery.data?.items ?? [], [cyclesQuery.data?.items]);
  const discrepancyRows = useMemo(
    () => reconcileQuery.data?.discrepancies ?? [],
    [reconcileQuery.data?.discrepancies],
  );
  const cycleLineRows = useMemo(
    () => cycleDetailQuery.data?.settlementLines ?? cycleDetailQuery.data?.lines ?? [],
    [cycleDetailQuery.data?.settlementLines, cycleDetailQuery.data?.lines],
  );

  const sendersSort = useTableSort(topSenderRows, {
    name: (s) => s.name,
    jobs: (s) => s.jobsCount,
    spend: (s) => s.spendCents,
    surcharges: (s) => s.surchargesCents,
    avgSpend: (s) => (s.jobsCount > 0 ? Math.round(s.spendCents / s.jobsCount) : 0),
  });
  const carriersSort = useTableSort(topCarrierRows, {
    name: (c) => c.name,
    trips: (c) => c.tripsCount,
    earnings: (c) => c.earningsCents,
    paid: (c) => c.paidCents,
    clearing: (c) => c.clearingCents,
  });
  const regionalSort = useTableSort(regionalRows, {
    code: (r) => r.regionCode,
    name: (r) => r.regionName,
    jobs: (r) => r.jobsCount,
    gmv: (r) => r.gmvCents,
    platform: (r) => r.platformRevenueCents,
    stateShare: (r) => r.stateShareCents,
    localShare: (r) => r.localShareCents,
  });
  const cyclesSort = useTableSort(cycleRows, {
    cycleNumber: (c) => c.cycleNumber,
    periodStart: (c) => new Date(c.periodStart).getTime(),
    scheduledAt: (c) => new Date(c.scheduledDisburseAt).getTime(),
    total: (c) => (c.status === 'COMPLETED' ? c.totalDisbursedCents : c.totalAccruedCents),
    carrier: (c) => c.carrierPayoutCents,
    admin: (c) => c.adminPayoutCents,
    hq: (c) => c.hqHoldingCents,
    status: (c) => c.status,
  });
  const discrepanciesSort = useTableSort(discrepancyRows, {
    severity: (d) => d.severity,
    kind: (d) => d.kind,
    entityType: (d) => d.entityType,
    entityId: (d) => d.entityRefCode ?? d.entityId,
    variance: (d) =>
      d.expectedCents !== undefined && d.actualCents !== undefined
        ? Math.abs(d.actualCents - d.expectedCents)
        : null,
    message: (d) => d.message,
  });
  const resolveCycleLineRecipient = (l: (typeof cycleLineRows)[number]) => {
    if (l.recipientType === 'CARRIER' || l.recipientType === 'CARRIER_COMPANY') {
      return (
        l.carrierName ??
        l.job?.assignment?.carrierCompany?.legalName ??
        t('finance.cycles.carrierCompanyFallback', { defaultValue: 'Carrier Company' })
      );
    }
    if (
      l.recipientType === 'STATE_MASTER' ||
      l.recipientType === 'LOCAL_BDE' ||
      l.recipientType === 'ADMIN_PARTNER'
    ) {
      return (
        l.adminName ??
        l.adminUser?.name ??
        l.adminUser?.email ??
        t('finance.cycles.adminPartnerFallback', { defaultValue: 'Admin Partner' })
      );
    }
    return t('finance.cycles.hqHoldingFallback', { defaultValue: 'Clox HQ Platform Holding' });
  };

  const cycleLinesSort = useTableSort(cycleLineRows, {
    jobTitle: (l) =>
      l.job?.title ??
      l.jobTitle ??
      t('finance.cycles.shipmentFallback', { defaultValue: 'Shipment' }),
    recipientType: (l) => l.recipientType,
    recipientName: (l) => resolveCycleLineRecipient(l),
    gross: (l) => l.grossFareCents ?? null,
    sharePercent: (l) => l.sharePercent,
    amount: (l) => l.amountCents,
    status: (l) => l.status,
  });

  if (role !== AdminRole.SUPER_ADMIN) return <Navigate to="/" replace />;
  if (financeQuery.isLoading && mainTab === 'overview') {
    return <LoadingBlock label={t('finance.loading', { defaultValue: 'Loading finance & settlements…' })} />;
  }

  const data = financeQuery.data;
  const clearingDays = data?.clearingDays ?? 7;

  const formatExactDollars = (v: number) =>
    v.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  // Chart 1: Revenue Timeline (GMV vs Clox Revenue)
  const timelineGmvItems: ChartDataItem[] =
    data?.timeline?.map((item, idx) => ({
      id: `gmv-${item.date}-${idx}`,
      label: item.label,
      value: item.gmvCents / 100,
      color: '#f97316',
    })) ?? [];

  // Chart 2: Surcharges Breakdown by Kind
  const surchargesItems: ChartDataItem[] = data?.surcharges
    ? [
        {
          id: 'sur-mass-paid',
          label: t('finance.surcharges.massPaid', { defaultValue: 'Mass Check (Paid)' }),
          value: data.surcharges.byKind.mass.paidCents / 100,
          color: '#0284c7',
        },
        {
          id: 'sur-mass-pending',
          label: t('finance.surcharges.massPending', { defaultValue: 'Mass Check (Pending)' }),
          value:
            (data.surcharges.byKind.mass.amountCents - data.surcharges.byKind.mass.paidCents) / 100,
          color: '#38bdf8',
        },
        {
          id: 'sur-wait-paid',
          label: t('finance.surcharges.waitPaid', { defaultValue: 'Detention Wait (Paid)' }),
          value: data.surcharges.byKind.waiting.paidCents / 100,
          color: '#ea580c',
        },
        {
          id: 'sur-wait-pending',
          label: t('finance.surcharges.waitPending', { defaultValue: 'Detention Wait (Pending)' }),
          value:
            (data.surcharges.byKind.waiting.amountCents - data.surcharges.byKind.waiting.paidCents) / 100,
          color: '#fb923c',
        },
      ]
    : [];

  // Chart 3: Revenue split distribution (labels follow national policy; values are ledger cents)
  const splitItems: ChartDataItem[] = data?.summary
    ? [
        {
          id: 'split-carrier',
          label: t('finance.charts.splitCarrier', {
            defaultValue: `Carriers (~${nationalCarrierPercent}%)`,
            percent: nationalCarrierPercent,
          }),
          value: data.summary.carrierPayoutsCents / 100,
          color: '#2563eb',
        },
        {
          id: 'split-hq',
          label: t('finance.charts.splitHq', {
            defaultValue: `Clox HQ (~${nationalSuperPercent}%)`,
            percent: nationalSuperPercent,
          }),
          value: data.summary.hqShareCents / 100,
          color: '#f97316',
        },
        {
          id: 'split-state',
          label: t('finance.charts.splitState', {
            defaultValue: `State masters (~${nationalStatePercent}%)`,
            percent: nationalStatePercent,
          }),
          value: data.summary.stateCommissionsCents / 100,
          color: '#0284c7',
        },
        {
          id: 'split-local',
          label: t('finance.charts.splitLocal', {
            defaultValue: `Local partners (~${nationalLocalPercent}%)`,
            percent: nationalLocalPercent,
          }),
          value: data.summary.localCommissionsCents / 100,
          color: '#fb923c',
        },
      ]
    : [];

  const getCycleStatusTone = (status: SettlementCycleStatus) => {
    switch (status) {
      case 'COMPLETED':
        return 'ok';
      case 'PROCESSING':
        return 'warn';
      case 'FAILED':
        return 'danger';
      case 'OPEN':
      default:
        return 'info';
    }
  };

  const getDiscrepancySeverityTone = (sev: 'CRITICAL' | 'WARN' | 'INFO') => {
    switch (sev) {
      case 'CRITICAL':
        return 'danger';
      case 'WARN':
        return 'warn';
      case 'INFO':
      default:
        return 'info';
    }
  };

  return (
    <div className="space-y-6">
      {/* ─── Header ─── */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-2xl font-bold text-clox-ink sm:text-3xl">
              {t('finance.title', { defaultValue: 'Finance & Settlements' })}
            </h1>
            <span className="flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-500/20">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              {t('finance.liveLedger', { defaultValue: 'Live figures' })}
            </span>
          </div>
          <p className="mt-1 max-w-3xl text-sm text-clox-mute">
            {t('finance.subtitle', {
              defaultValue:
                'See what shippers paid, what carriers and partners earn, and what still needs to go to the bank.',
            })}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to="/revenue-split"
            className="clox-btn clox-btn-secondary inline-flex items-center gap-1.5 text-xs font-semibold"
          >
            <Scale className="h-3.5 w-3.5" />
            {t('nav.revenueSplit', { defaultValue: 'Revenue Split Policy' })}
          </Link>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              void financeQuery.refetch();
              if (mainTab === 'cycles') {
                void cyclesQuery.refetch();
                void activeCycleQuery.refetch();
              }
              if (mainTab === 'reconciliation') {
                void reconcileQuery.refetch();
              }
            }}
            disabled={financeQuery.isFetching || cyclesQuery.isFetching || reconcileQuery.isFetching}
          >
            <RefreshCw
              className={cn(
                'h-3.5 w-3.5',
                (financeQuery.isFetching || cyclesQuery.isFetching || reconcileQuery.isFetching) &&
                  'animate-spin',
              )}
            />
          </Button>
        </div>
      </div>

      {/* ─── Main Sub-Navigation Tabs ─── */}
      <div className="flex border-b border-clox-border pb-px">
        <nav className="-mb-px flex space-x-6">
          <button
            type="button"
            onClick={() => setMainTab('overview')}
            className={cn(
              'flex items-center gap-2 border-b-2 py-3 text-sm font-semibold transition',
              mainTab === 'overview'
                ? 'border-clox-orange text-clox-orange'
                : 'border-transparent text-clox-mute hover:border-clox-border hover:text-clox-ink',
            )}
          >
            <TrendingUp className="h-4 w-4" />
            <span>{t('finance.tabs.overview', { defaultValue: 'Overview' })}</span>
          </button>
          <button
            type="button"
            onClick={() => setMainTab('cycles')}
            className={cn(
              'flex items-center gap-2 border-b-2 py-3 text-sm font-semibold transition',
              mainTab === 'cycles'
                ? 'border-clox-orange text-clox-orange'
                : 'border-transparent text-clox-mute hover:border-clox-border hover:text-clox-ink',
            )}
          >
            <Clock className="h-4 w-4" />
            <span>{t('finance.tabs.cycles', { defaultValue: 'Payout cycles' })}</span>
          </button>
          <button
            type="button"
            onClick={() => setMainTab('reconciliation')}
            className={cn(
              'flex items-center gap-2 border-b-2 py-3 text-sm font-semibold transition',
              mainTab === 'reconciliation'
                ? 'border-clox-orange text-clox-orange'
                : 'border-transparent text-clox-mute hover:border-clox-border hover:text-clox-ink',
            )}
          >
            <ShieldCheck className="h-4 w-4" />
            <span>{t('finance.tabs.reconciliation', { defaultValue: 'Daily bank check' })}</span>
          </button>
        </nav>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════════
          TAB 1: OVERVIEW & MATRIX
          ═══════════════════════════════════════════════════════════════════════ */}
      {mainTab === 'overview' ? (
        <div className="space-y-6">
          {/* Period Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-clox-md border border-clox-border bg-clox-surface p-3 shadow-clox-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: 'today', label: 'Today' },
                  { key: 'week', label: 'This Week' },
                  { key: 'month', label: 'This Month' },
                  { key: '30d', label: 'Last 30 Days' },
                  { key: 'quarter', label: 'This Quarter' },
                  { key: 'year', label: 'This Year' },
                  { key: 'all', label: 'All Time' },
                  { key: 'custom', label: 'Custom' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setPeriod(opt.key)}
                  className={cn(
                    'rounded-clox-sm px-3 py-1.5 text-xs font-semibold transition-all',
                    period === opt.key
                      ? 'bg-clox-orange text-white shadow-sm'
                      : 'text-clox-mute hover:bg-clox-surface-alt hover:text-clox-ink',
                  )}
                >
                  {t(`finance.periods.${opt.key}`, { defaultValue: opt.label })}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {period === 'custom' ? (
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="clox-field-control py-1 text-xs"
                  />
                  <span className="text-xs text-clox-mute">{t('finance.to', { defaultValue: 'to' })}</span>
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="clox-field-control py-1 text-xs"
                  />
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => setAppliedCustomDates({ from: customFrom, to: customTo })}
                  >
                    {t('finance.apply', { defaultValue: 'Apply' })}
                  </Button>
                </div>
              ) : null}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="gap-1.5"
                disabled={!canExportCsv || exportingCsv}
                onClick={() => {
                  void handleExportCsv();
                }}
                title={t('finance.exportCsvTitle', {
                  defaultValue: 'Download ledger CSV for the selected period (AUD cents)',
                })}
              >
                <Download className={cn('h-3.5 w-3.5', exportingCsv && 'animate-pulse')} />
                <span>
                  {exportingCsv
                    ? t('finance.exporting', { defaultValue: 'Exporting…' })
                    : t('finance.exportCsv', { defaultValue: 'Export CSV' })}
                </span>
              </Button>
            </div>
          </div>

          {financeQuery.isError ? (
            <Notice tone="error">{getErrorDetail(financeQuery.error)}</Notice>
          ) : null}

          {/* Master KPI Cards */}
          {data?.summary ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {/* 1. Total freight paid */}
                <div className="rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1 transition hover:shadow-clox-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-clox-mute">
                      {t('finance.kpi.gmv', { defaultValue: 'Total freight paid' })}
                    </span>
                    <div className="rounded-full bg-orange-50 p-2 text-clox-orange">
                      <DollarSign className="h-4 w-4" />
                    </div>
                  </div>
                  <div className="mt-3 font-display text-2xl font-bold text-clox-ink sm:text-3xl">
                    <AnimatedNumber
                      value={data.summary.gmvCents / 100}
                      prefix={CURRENCY_SYMBOL}
                      formatter={formatExactDollars}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-clox-mute">
                    <span>
                      {t('finance.kpi.gmvSub', {
                        count: data.summary.completedJobsCount,
                        defaultValue: `${data.summary.completedJobsCount} deliveries completed`,
                      })}
                    </span>
                    <span className="font-semibold text-emerald-700">
                      {t('finance.kpi.gmvTag', { defaultValue: 'Marketplace total' })}
                    </span>
                  </div>
                </div>

                {/* 2. Clox share */}
                <div className="rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1 transition hover:shadow-clox-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-clox-mute">
                      {t('finance.kpi.platformRevenue', { defaultValue: "Clox's share" })}
                    </span>
                    <div className="rounded-full bg-sky-50 p-2 text-sky-600">
                      <TrendingUp className="h-4 w-4" />
                    </div>
                  </div>
                  <div className="mt-3 font-display text-2xl font-bold text-sky-900 sm:text-3xl">
                    <AnimatedNumber
                      value={data.summary.platformRevenueCents / 100}
                      prefix={CURRENCY_SYMBOL}
                      formatter={formatExactDollars}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2 text-xs text-clox-mute">
                    <span>
                      {t('finance.kpi.platformRevenueSub', {
                        percent: data.summary.netMarginPercent,
                        defaultValue: `About ${data.summary.netMarginPercent}% of freight paid`,
                      })}
                    </span>
                    <span className="shrink-0 font-semibold text-clox-orange">
                      {t('finance.kpi.hqShare', {
                        amount: formatDollars(data.summary.hqShareCents),
                        defaultValue: `HQ ${formatDollars(data.summary.hqShareCents)}`,
                      })}
                      {data.summary.hqHoldingCents > 0
                        ? ` · ${t('finance.kpi.hqHold', {
                            amount: formatDollars(data.summary.hqHoldingCents),
                            defaultValue: `Holding ${formatDollars(data.summary.hqHoldingCents)}`,
                          })}`
                        : ''}
                    </span>
                  </div>
                </div>

                {/* 3. Carrier payouts */}
                <div className="rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1 transition hover:shadow-clox-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-clox-mute">
                      {t('finance.kpi.carrierOutflows', {
                        defaultValue: 'Paid / owed to carriers',
                      })}
                    </span>
                    <div className="rounded-full bg-blue-50 p-2 text-blue-600">
                      <Truck className="h-4 w-4" />
                    </div>
                  </div>
                  <div className="mt-3 font-display text-2xl font-bold text-clox-ink sm:text-3xl">
                    <AnimatedNumber
                      value={data.summary.carrierPayoutsCents / 100}
                      prefix={CURRENCY_SYMBOL}
                      formatter={formatExactDollars}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2 text-xs text-clox-mute">
                    <span>
                      {t('finance.kpi.carrierPaid', {
                        amount: formatDollars(data.summary.carrierPaidCents),
                        defaultValue: `Paid to bank: ${formatDollars(data.summary.carrierPaidCents)}`,
                      })}
                    </span>
                    <span className="shrink-0 font-semibold text-amber-700">
                      {t('finance.kpi.carrierPending', {
                        amount: formatDollars(data.summary.carrierPendingCents),
                        defaultValue: `Waiting payout: ${formatDollars(data.summary.carrierPendingCents)}`,
                      })}
                    </span>
                  </div>
                </div>

                {/* 4. Partner earnings */}
                <div className="rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1 transition hover:shadow-clox-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-clox-mute">
                      {t('finance.kpi.partnerCommissions', {
                        defaultValue: 'Partner earnings',
                      })}
                    </span>
                    <div className="rounded-full bg-purple-50 p-2 text-purple-600">
                      <Users className="h-4 w-4" />
                    </div>
                  </div>
                  <div className="mt-3 font-display text-2xl font-bold text-clox-ink sm:text-3xl">
                    <AnimatedNumber
                      value={data.summary.partnerCommissionsCents / 100}
                      prefix={CURRENCY_SYMBOL}
                      formatter={formatExactDollars}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2 text-xs text-clox-mute">
                    <span>
                      {t('finance.kpi.stateShare', {
                        amount: formatDollars(data.summary.stateCommissionsCents),
                        defaultValue: `State masters: ${formatDollars(data.summary.stateCommissionsCents)}`,
                      })}
                    </span>
                    <span>
                      {t('finance.kpi.localShare', {
                        amount: formatDollars(data.summary.localCommissionsCents),
                        defaultValue: `Local partners: ${formatDollars(data.summary.localCommissionsCents)}`,
                      })}
                    </span>
                  </div>
                </div>
              </div>
              <p className="rounded-clox-md border border-clox-border-soft bg-clox-surface-alt/50 px-4 py-3 text-xs leading-relaxed text-clox-mute">
                {t('finance.kpi.moneyFlowHelp', {
                  defaultValue:
                    'Where the money goes: most of each freight payment goes to the carrier; the rest is shared by Clox and partners. Carrier payouts may wait a few days before reaching their bank.',
                })}
              </p>
            </div>
          ) : null}

          {/* Cashflow Pipeline Status Banner */}
          {data?.cashflowPipeline ? (
            <div className="grid grid-cols-2 gap-3 rounded-clox-md border border-clox-border bg-clox-surface p-4 shadow-clox-1 sm:grid-cols-4">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs text-clox-mute">
                  <Clock className="h-3.5 w-3.5 text-amber-500" />
                  <span>
                    {t('finance.pipeline.escrow', {
                      defaultValue: 'Money held for trips in progress',
                    })}
                  </span>
                </div>
                <div className="font-display text-lg font-bold text-clox-ink">
                  {formatDollars(data.cashflowPipeline.escrowCents)}
                </div>
              </div>
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs text-clox-mute">
                  <CreditCard className="h-3.5 w-3.5 text-sky-500" />
                  <span>
                    {clearingDays === 0
                      ? t('finance.carrier.clearingImmediate', {
                          defaultValue: 'Immediate Settlement',
                        })
                      : t('finance.pipeline.clearing', {
                          days: clearingDays,
                          defaultValue: `Waiting before bank payout (${clearingDays} days)`,
                        })}
                  </span>
                </div>
                <div className="font-display text-lg font-bold text-sky-900">
                  {formatDollars(data.cashflowPipeline.clearingCents)}
                </div>
              </div>
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs text-clox-mute">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                  <span>
                    {t('finance.pipeline.disbursed', {
                      defaultValue: 'Already paid to bank',
                    })}
                  </span>
                </div>
                <div className="font-display text-lg font-bold text-emerald-800">
                  {formatDollars(data.cashflowPipeline.disbursedCents)}
                </div>
              </div>
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs text-clox-mute">
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-500" />
                  <span>
                    {t('finance.pipeline.refunds', {
                      defaultValue: 'Refunds & adjustments',
                    })}
                  </span>
                </div>
                <div className="font-display text-lg font-bold text-rose-700">
                  {formatDollars(data.cashflowPipeline.refundedCents)}
                </div>
              </div>
            </div>
          ) : null}

          {/* Interactive Charts Row */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <InteractiveChart
              title={t('finance.charts.gmvTrendTitle', {
                defaultValue: 'Freight paid over time',
              })}
              subtitle={t('finance.charts.gmvTrendSubtitle', {
                defaultValue:
                  'How much shippers paid across the marketplace in this period',
              })}
              items={timelineGmvItems}
              defaultVisual="area"
              allowedVisuals={['area', 'line', 'bar']}
              valuePrefix={CURRENCY_SYMBOL}
              formatValue={(v: number) => `${CURRENCY_SYMBOL}${v.toLocaleString()}`}
            />
            <InteractiveChart
              title={t('finance.charts.splitTitle', {
                defaultValue: 'How freight money is shared',
              })}
              subtitle={t('finance.charts.splitSubtitle', {
                defaultValue: `Carrier ${nationalCarrierPercent}% · CLOX ${nationalCloxPoolPercent}% of gross; CLOX pool Super ${nationalCloxPool.cloxSuperPercent}% / State ${nationalCloxPool.cloxStatePercent}% / Local ${nationalCloxPool.cloxLocalPercent}% (≈ ${nationalSuperPercent}/${nationalStatePercent}/${nationalLocalPercent}% of gross)`,
                carrier: nationalCarrierPercent,
                clox: nationalCloxPoolPercent,
                cloxSuper: nationalCloxPool.cloxSuperPercent,
                cloxState: nationalCloxPool.cloxStatePercent,
                cloxLocal: nationalCloxPool.cloxLocalPercent,
                super: nationalSuperPercent,
                state: nationalStatePercent,
                local: nationalLocalPercent,
              })}
              items={splitItems}
              defaultVisual="pie"
              allowedVisuals={['pie', 'bar', 'line']}
              valuePrefix={CURRENCY_SYMBOL}
              formatValue={(v: number) => `${CURRENCY_SYMBOL}${v.toLocaleString()}`}
            />
          </div>

          {/* Surcharges Section */}
          {data?.surcharges ? (
            <div className="rounded-clox-md border border-clox-border bg-clox-surface p-6 shadow-clox-1">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-clox-border-soft pb-4">
                <div>
                  <h2 className="font-display text-lg font-bold text-clox-ink">
                    {t('finance.surcharges.title', {
                      defaultValue: 'Extra fees & weight checks',
                    })}
                  </h2>
                  <p className="mt-0.5 text-xs text-clox-mute">
                    {t('finance.surcharges.subtitle', {
                      defaultValue:
                        'Fees for overweight loads and waiting time at pickup or drop-off',
                    })}
                  </p>
                </div>
                <Link
                  to="/surcharges"
                  className="clox-btn clox-btn-secondary inline-flex items-center gap-1.5 text-xs font-semibold"
                >
                  <span>{t('finance.surcharges.manage', { defaultValue: 'Manage Surcharges' })}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
                <div className="lg:col-span-2">
                  <InteractiveChart
                    title={t('finance.charts.surchargesTitle', {
                      defaultValue: 'Extra fees by type',
                    })}
                    subtitle={t('finance.charts.surchargesSubtitle', {
                      defaultValue: 'Collected vs still unpaid',
                    })}
                    items={surchargesItems}
                    defaultVisual="bar"
                    allowedVisuals={['bar', 'pie']}
                    valuePrefix={CURRENCY_SYMBOL}
                    formatValue={(v: number) => `${CURRENCY_SYMBOL}${v.toLocaleString()}`}
                  />
                </div>

                <div className="flex flex-col justify-between space-y-4 rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/40 p-4">
                  <div className="space-y-3">
                    <span className="text-xs font-semibold uppercase tracking-wider text-clox-mute">
                      {t('finance.surcharges.collectionRates', { defaultValue: 'Collection Rates' })}
                    </span>
                    <div className="flex items-center justify-between gap-4 border-b border-clox-border-soft pb-2 text-sm">
                      <span className="min-w-0 text-clox-mute">{t('finance.surcharges.totalIncurred', { defaultValue: 'Total Incurred' })}</span>
                      <span className="shrink-0 whitespace-nowrap font-bold text-clox-ink">{formatDollars(data.surcharges.totalAmountCents)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-4 border-b border-clox-border-soft pb-2 text-sm">
                      <span className="flex min-w-0 items-center gap-1.5 text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        {t('finance.surcharges.paidCleared', { defaultValue: 'Paid & Cleared' })}
                      </span>
                      <span className="shrink-0 whitespace-nowrap font-bold text-emerald-700">{formatDollars(data.surcharges.paidAmountCents)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-4 border-b border-clox-border-soft pb-2 text-sm">
                      <span className="flex min-w-0 items-center gap-1.5 text-amber-700">
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                        {t('finance.surcharges.pendingPayment', { defaultValue: 'Pending Payment' })}
                      </span>
                      <span className="shrink-0 whitespace-nowrap font-bold text-amber-700">{formatDollars(data.surcharges.pendingAmountCents)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-4 text-sm">
                      <span className="min-w-0 text-clox-faint">{t('finance.surcharges.waivedAdmin', { defaultValue: 'Waived by Admin' })}</span>
                      <span className="shrink-0 whitespace-nowrap font-medium text-clox-faint">{formatDollars(data.surcharges.waivedAmountCents)}</span>
                    </div>
                  </div>

                  <div className="rounded bg-sky-50 p-3 text-xs text-sky-900 ring-1 ring-sky-200">
                    <p className="font-semibold">
                      {t('finance.surcharges.gateBNoticeTitle', {
                        defaultValue: 'Automatic weight check',
                      })}
                    </p>
                    <p className="mt-1 text-sky-800">
                      {t('finance.surcharges.gateBNoticeDesc', {
                        defaultValue:
                          'When the actual scale weight is higher than declared, an extra fee is charged before the trip can start.',
                      })}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {/* Company Matrix Leaderboard */}
          <div className="rounded-clox-md border border-clox-border bg-clox-surface p-6 shadow-clox-1">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-clox-border-soft pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-clox-ink">
                  {t('finance.leaderboard.title', { defaultValue: 'Top companies' })}
                </h2>
                <p className="mt-0.5 text-xs text-clox-mute">
                  {t('finance.leaderboard.subtitle', {
                    defaultValue:
                      'Who spent the most (shippers) and who earned the most (carriers)',
                  })}
                </p>
              </div>

              <div className="inline-flex rounded-clox-sm border border-clox-border bg-clox-surface p-0.5">
                <button
                  type="button"
                  onClick={() => setLeaderboardTab('senders')}
                  className={cn(
                    'rounded-[5px] px-3 py-1.5 text-xs font-semibold transition',
                    leaderboardTab === 'senders' ? 'bg-clox-navy-ink text-white' : 'text-clox-mute hover:text-clox-ink',
                  )}
                >
                  {t('finance.leaderboard.topSenders', { defaultValue: 'Top Senders (Spend)' })}
                </button>
                <button
                  type="button"
                  onClick={() => setLeaderboardTab('carriers')}
                  className={cn(
                    'rounded-[5px] px-3 py-1.5 text-xs font-semibold transition',
                    leaderboardTab === 'carriers' ? 'bg-clox-navy-ink text-white' : 'text-clox-mute hover:text-clox-ink',
                  )}
                >
                  {t('finance.leaderboard.topCarriers', { defaultValue: 'Top Carriers (Earnings)' })}
                </button>
              </div>
            </div>

            <div className="mt-4">
              {leaderboardTab === 'senders' ? (
                <DataTable
                  minWidthClassName="min-w-[44rem]"
                  headers={[
                    t('finance.leaderboard.rank', { defaultValue: 'Rank' }),
                    t('finance.leaderboard.senderOrg', { defaultValue: 'Sender Organization' }),
                    t('finance.leaderboard.jobs', { defaultValue: 'Deliveries' }),
                    t('finance.leaderboard.grossSpend', { defaultValue: 'Freight Spend (Gross)' }),
                    t('finance.leaderboard.surcharges', { defaultValue: 'Surcharges' }),
                    t('finance.leaderboard.avgSpend', { defaultValue: 'Average Spend' }),
                  ]}
                  headerClassNames={[
                    undefined,
                    undefined,
                    'text-right',
                    'text-right',
                    'text-right',
                    'text-right',
                  ]}
                  sortKeys={[null, 'name', 'jobs', 'spend', 'surcharges', 'avgSpend']}
                  sort={sendersSort}
                >
                  {sendersSort.sortedRows.length > 0 ? (
                    sendersSort.sortedRows.map((s, idx) => {
                      const avgSpend = s.jobsCount > 0 ? Math.round(s.spendCents / s.jobsCount) : 0;
                      return (
                        <tr key={s.id} className="border-t border-clox-border-soft hover:bg-clox-surface-alt/50 transition">
                          <td className="px-4 py-3 font-bold text-clox-mute">#{idx + 1}</td>
                          <td className="px-4 py-3 font-semibold text-clox-ink">
                            <div className="flex items-center gap-2">
                              <Building2 className="h-4 w-4 text-clox-orange shrink-0" />
                              <span>{s.name}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-clox-mute">
                            {s.jobsCount} {t('finance.leaderboard.jobs', { defaultValue: 'jobs' })}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-clox-ink">
                            {formatDollars(s.spendCents)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-clox-mute">
                            {formatDollars(s.surchargesCents)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-clox-faint">
                            {formatDollars(avgSpend)}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-sm text-clox-faint">
                        {t('finance.leaderboard.noSenders', { defaultValue: 'No sender spending recorded for this period.' })}
                      </td>
                    </tr>
                  )}
                </DataTable>
              ) : (
                <DataTable
                  minWidthClassName="min-w-[46rem]"
                  headers={[
                    t('finance.leaderboard.rank', { defaultValue: 'Rank' }),
                    t('finance.leaderboard.carrierOrg', { defaultValue: 'Transport Carrier' }),
                    t('finance.leaderboard.trips', { defaultValue: 'Completed Trips' }),
                    t('finance.leaderboard.netEarned', { defaultValue: 'Net earnings (carrier share)' }),
                    t('finance.carrier.paidOut', { defaultValue: 'Paid via Stripe' }),
                    clearingDays === 0
                      ? t('finance.carrier.clearingImmediate', { defaultValue: 'Immediate Clearing' })
                      : t('finance.carrier.clearingHold', {
                          days: clearingDays,
                          defaultValue: `${clearingDays}-Day Clearing`,
                        }),
                  ]}
                  headerClassNames={[
                    undefined,
                    undefined,
                    'text-right',
                    'text-right',
                    'text-right',
                    'text-right',
                  ]}
                  sortKeys={[null, 'name', 'trips', 'earnings', 'paid', 'clearing']}
                  sort={carriersSort}
                >
                  {carriersSort.sortedRows.length > 0 ? (
                    carriersSort.sortedRows.map((c, idx) => (
                      <tr key={c.id} className="border-t border-clox-border-soft hover:bg-clox-surface-alt/50 transition">
                        <td className="px-4 py-3 font-bold text-clox-mute">#{idx + 1}</td>
                        <td className="px-4 py-3 font-semibold text-clox-ink">
                          <div className="flex items-center gap-2">
                            <Truck className="h-4 w-4 text-blue-600 shrink-0" />
                            <span>{c.name}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-clox-mute">
                          {c.tripsCount} {t('finance.leaderboard.trips', { defaultValue: 'trips' })}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-clox-ink">
                          {formatDollars(c.earningsCents)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-emerald-700">
                          {formatDollars(c.paidCents)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-700 font-medium">
                          {formatDollars(c.clearingCents)}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-sm text-clox-faint">
                        {t('finance.leaderboard.noCarriers', { defaultValue: 'No carrier payouts recorded for this period.' })}
                      </td>
                    </tr>
                  )}
                </DataTable>
              )}
            </div>
          </div>

          {/* Regional Performance Matrix */}
          <div className="rounded-clox-md border border-clox-border bg-clox-surface p-6 shadow-clox-1">
            <h2 className="font-display text-lg font-bold text-clox-ink">
              {t('finance.regional.title', { defaultValue: 'Results by state' })}
            </h2>
            <p className="mt-0.5 text-xs text-clox-mute">
              {t('finance.regional.subtitle', {
                defaultValue:
                  'Freight paid, partner shares, and active partners in each state',
              })}
            </p>

            <div className="mt-4">
              <DataTable
                minWidthClassName="min-w-[48rem]"
                headers={[
                  t('finance.regional.stateCode', { defaultValue: 'State code' }),
                  t('finance.regional.state', { defaultValue: 'State' }),
                  t('finance.regional.jobs', { defaultValue: 'Deliveries' }),
                  t('finance.regional.gmv', { defaultValue: 'Freight paid' }),
                  t('finance.regional.platformShare', { defaultValue: "Clox's share" }),
                  t('finance.regional.stateShare', { defaultValue: 'State master share' }),
                  t('finance.regional.localShare', { defaultValue: 'Local partner share' }),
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
                sortKeys={['code', 'name', 'jobs', 'gmv', 'platform', 'stateShare', 'localShare']}
                sort={regionalSort}
              >
                {regionalSort.sortedRows.length > 0 ? (
                  regionalSort.sortedRows.map((reg) => (
                    <tr key={reg.regionCode} className="border-t border-clox-border-soft hover:bg-clox-surface-alt/50 transition">
                      <td className="px-4 py-3">
                        <span className="rounded bg-clox-surface-alt px-2.5 py-1 font-mono text-xs font-bold text-clox-ink">
                          {reg.regionCode}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-medium text-clox-ink">{reg.regionName}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-clox-mute">
                        {reg.jobsCount}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-clox-ink">
                        {formatDollars(reg.gmvCents)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-sky-900">
                        {formatDollars(reg.platformRevenueCents)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-clox-mute">
                        {formatDollars(reg.stateShareCents)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-clox-mute">
                        {formatDollars(reg.localShareCents)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-sm text-clox-faint">
                      {t('finance.regional.empty', { defaultValue: 'No regional data recorded.' })}
                    </td>
                  </tr>
                )}
              </DataTable>
            </div>
          </div>
        </div>
      ) : null}

      {/* ═══════════════════════════════════════════════════════════════════════
          TAB 2: FORTNIGHTLY CYCLES & DISBURSEMENT
          ═══════════════════════════════════════════════════════════════════════ */}
      {mainTab === 'cycles' ? (
        <div className="space-y-6">
          {/* Active Open Cycle Card */}
          {activeCycleQuery.data ? (
            <div className="rounded-clox-md border border-clox-border bg-gradient-to-r from-clox-surface via-clox-surface to-orange-50/30 p-6 shadow-clox-1">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-clox-border-soft pb-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-full bg-orange-100 p-3 text-clox-orange">
                    <Clock className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-clox-orange uppercase">
                        {t('finance.cycles.activeRollingCycle', {
                          defaultValue: 'Active Rolling Cycle',
                        })}
                      </span>
                      <StatusPill tone="info">{activeCycleQuery.data.status}</StatusPill>
                    </div>
                    <h2 className="font-display text-xl font-bold text-clox-ink">
                      {activeCycleQuery.data.cycleNumber}
                    </h2>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <Button
                    type="button"
                    variant="primary"
                    onClick={() => {
                      setIsDryRun(true);
                      setLastRunResult(null);
                      setRunModalOpen(true);
                    }}
                    className="inline-flex items-center gap-2"
                  >
                    <Play className="h-4 w-4" />
                    <span>
                      {t('finance.cycles.runDisbursementEngine', {
                        defaultValue: 'Run Disbursement Engine',
                      })}
                    </span>
                  </Button>
                </div>
              </div>

              {/* Cycle Metrics Grid */}
              <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div className="rounded-clox-sm bg-clox-surface-alt/50 p-3">
                  <span className="text-xs text-clox-mute">
                    {t('finance.cycles.cycleWindow', { defaultValue: 'Cycle Window' })}
                  </span>
                  <div className="mt-1 font-semibold text-clox-ink text-xs">
                    {formatDate(activeCycleQuery.data.periodStart)} – {formatDate(activeCycleQuery.data.periodEnd)}
                  </div>
                </div>
                <div className="rounded-clox-sm bg-clox-surface-alt/50 p-3">
                  <span className="text-xs text-clox-mute">
                    {t('finance.cycles.scheduled4thNight', { defaultValue: 'Scheduled 4th Night' })}
                  </span>
                  <div className="mt-1 font-semibold text-sky-900 text-xs">
                    {formatDateTime(activeCycleQuery.data.scheduledDisburseAt)}
                  </div>
                </div>
                <div className="rounded-clox-sm bg-clox-surface-alt/50 p-3">
                  <span className="text-xs text-clox-mute">
                    {t('finance.cycles.totalAccrued', { defaultValue: 'Total Accrued' })}
                  </span>
                  <div className="mt-1 font-display text-base font-bold text-clox-ink">
                    {formatDollars(activeCycleQuery.data.totalAccruedCents)}
                  </div>
                </div>
                <div className="rounded-clox-sm bg-clox-surface-alt/50 p-3">
                  <span className="text-xs text-clox-mute">
                    {t('finance.cycles.carrierPayout', { defaultValue: 'Carrier payout' })}
                  </span>
                  <div className="mt-1 font-display text-base font-bold text-blue-700">
                    {formatDollars(activeCycleQuery.data.carrierPayoutCents)}
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-clox-mute border-t border-clox-border-soft pt-3">
                <div className="flex items-center gap-4">
                  <span>
                    {t('finance.cycles.adminCommissionsLabel', {
                      defaultValue: 'State/Local Admin Commissions:',
                    })}{' '}
                    <strong className="text-clox-ink">{formatDollars(activeCycleQuery.data.adminPayoutCents)}</strong>
                  </span>
                  <span>
                    {t('finance.cycles.vacantHoldingLedgerLabel', {
                      defaultValue: 'Vacant Holding Ledger:',
                    })}{' '}
                    <strong className="text-clox-orange">{formatDollars(activeCycleQuery.data.hqHoldingCents)}</strong>
                  </span>
                </div>
                <span>
                  {t('finance.cycles.linesReadyLabel', {
                    defaultValue: 'Lines ready for clearing:',
                  })}{' '}
                  <strong>{activeCycleQuery.data.lineCount}</strong>
                </span>
              </div>
            </div>
          ) : activeCycleQuery.isLoading ? (
            <LoadingBlock
              label={t('finance.cycles.findingActive', {
                defaultValue: 'Finding active rolling cycle…',
              })}
            />
          ) : null}

          {/* Historical Settlement Cycles Table */}
          <div className="rounded-clox-md border border-clox-border bg-clox-surface p-6 shadow-clox-1">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-clox-border-soft pb-4">
              <div>
                <h3 className="font-display text-lg font-bold text-clox-ink">
                  {t('finance.cycles.historyTitle', {
                    defaultValue: 'Fortnightly Settlement Cycles History',
                  })}
                </h3>
                <p className="mt-0.5 text-xs text-clox-mute">
                  {t('finance.cycles.historySubtitle', {
                    defaultValue:
                      'All 14-day rolling disbursement runs, aggregate line items, and Stripe transfer outcomes.',
                  })}
                </p>
              </div>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void cyclesQuery.refetch()}
                disabled={cyclesQuery.isFetching}
              >
                <RefreshCw className={cn('h-3.5 w-3.5', cyclesQuery.isFetching && 'animate-spin')} />
              </Button>
            </div>

            <div className="mt-4">
              <DataTable
                minWidthClassName="min-w-[56rem]"
                headers={[
                  t('finance.cycles.colCycleNumber', { defaultValue: 'Cycle Number' }),
                  t('finance.cycles.colPeriodWindow', { defaultValue: 'Period Window' }),
                  t('finance.cycles.colScheduledPayout', { defaultValue: 'Scheduled Payout' }),
                  t('finance.cycles.colAccruedDisbursed', { defaultValue: 'Accrued / Disbursed' }),
                  t('finance.cycles.colCarrierShare', { defaultValue: 'Carrier share' }),
                  t('finance.cycles.colPartnerAdmin', { defaultValue: 'Partner / admin' }),
                  t('finance.cycles.colHqHolding', { defaultValue: 'HQ Holding' }),
                  t('finance.cycles.colStatus', { defaultValue: 'Status' }),
                  t('finance.cycles.colActions', { defaultValue: 'Actions' }),
                ]}
                headerClassNames={[
                  undefined,
                  undefined,
                  undefined,
                  'text-right',
                  'text-right',
                  'text-right',
                  'text-right',
                  undefined,
                  'text-right',
                ]}
                sortKeys={[
                  'cycleNumber',
                  'periodStart',
                  'scheduledAt',
                  'total',
                  'carrier',
                  'admin',
                  'hq',
                  'status',
                  null,
                ]}
                sort={cyclesSort}
              >
                {cyclesSort.sortedRows.length > 0 ? (
                  cyclesSort.sortedRows.map((c) => (
                    <tr key={c.id} className="border-t border-clox-border-soft hover:bg-clox-surface-alt/50 transition">
                      <td className="px-4 py-3 font-mono font-bold text-xs text-clox-ink">
                        {c.cycleNumber}
                      </td>
                      <td className="px-4 py-3 text-xs text-clox-mute">
                        {formatDate(c.periodStart)} – {formatDate(c.periodEnd)}
                      </td>
                      <td className="px-4 py-3 text-xs text-clox-mute">
                        {formatDateTime(c.scheduledDisburseAt)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-clox-ink">
                        {c.status === 'COMPLETED'
                          ? formatDollars(c.totalDisbursedCents)
                          : formatDollars(c.totalAccruedCents)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-blue-700">
                        {formatDollars(c.carrierPayoutCents)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-clox-mute">
                        {formatDollars(c.adminPayoutCents)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-clox-orange">
                        {formatDollars(c.hqHoldingCents)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill tone={getCycleStatusTone(c.status)}>
                          {c.status}
                        </StatusPill>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setSelectedCycleId(c.id)}
                          className="inline-flex items-center gap-1 text-xs"
                        >
                          <Eye className="h-3 w-3" />
                          <span>{t('finance.cycles.viewLines', { defaultValue: 'Lines' })}</span>
                        </Button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-sm text-clox-faint">
                      {cyclesQuery.isLoading
                        ? t('finance.cycles.loading', { defaultValue: 'Loading settlement cycles…' })
                        : t('finance.cycles.empty', { defaultValue: 'No settlement cycles found.' })}
                    </td>
                  </tr>
                )}
              </DataTable>
            </div>

            {/* Pagination */}
            {cyclesQuery.data && cyclesQuery.data.totalPages > 1 ? (
              <div className="mt-4 flex items-center justify-between border-t border-clox-border-soft pt-3">
                <span className="text-xs text-clox-mute">
                  {t('finance.cycles.pagination', {
                    page: cyclesQuery.data.page,
                    totalPages: cyclesQuery.data.totalPages,
                    total: cyclesQuery.data.total,
                    defaultValue: 'Page {{page}} of {{totalPages}} ({{total}} total)',
                  })}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={cyclesPage <= 1}
                    onClick={() => setCyclesPage((p) => Math.max(1, p - 1))}
                  >
                    {t('finance.cycles.previous', { defaultValue: 'Previous' })}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={cyclesPage >= cyclesQuery.data.totalPages}
                    onClick={() => setCyclesPage((p) => p + 1)}
                  >
                    {t('finance.cycles.next', { defaultValue: 'Next' })}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* ═══════════════════════════════════════════════════════════════════════
          TAB 3: DAILY LEDGER RECONCILIATION
          ═══════════════════════════════════════════════════════════════════════ */}
      {mainTab === 'reconciliation' ? (
        <div className="space-y-6">
          {reconcileQuery.data ? (
            <>
              {/* Reconciliation Status Health Banner */}
              <div
                className={cn(
                  'rounded-clox-md border p-6 shadow-clox-1 flex flex-wrap items-center justify-between gap-4',
                  reconcileQuery.data.status === 'HEALTHY'
                    ? 'border-emerald-200 bg-emerald-50/60 text-emerald-950'
                    : reconcileQuery.data.status === 'WARNING'
                    ? 'border-amber-200 bg-amber-50/60 text-amber-950'
                    : 'border-rose-200 bg-rose-50/60 text-rose-950',
                )}
              >
                <div className="flex items-center gap-4">
                  <div
                    className={cn(
                      'rounded-full p-3',
                      reconcileQuery.data.status === 'HEALTHY'
                        ? 'bg-emerald-100 text-emerald-700'
                        : reconcileQuery.data.status === 'WARNING'
                        ? 'bg-amber-100 text-amber-700'
                        : 'bg-rose-100 text-rose-700',
                    )}
                  >
                    {reconcileQuery.data.status === 'HEALTHY' ? (
                      <CheckCircle2 className="h-7 w-7" />
                    ) : reconcileQuery.data.status === 'WARNING' ? (
                      <AlertTriangle className="h-7 w-7" />
                    ) : (
                      <AlertOctagon className="h-7 w-7" />
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold uppercase tracking-wider">
                        {t('finance.reconciliation.statusLabel', {
                          defaultValue: 'Reconciliation Status',
                        })}
                      </span>
                      <StatusPill
                        tone={
                          reconcileQuery.data.status === 'HEALTHY'
                            ? 'ok'
                            : reconcileQuery.data.status === 'WARNING'
                            ? 'warn'
                            : 'danger'
                        }
                      >
                        {reconcileQuery.data.status}
                      </StatusPill>
                    </div>
                    <h2 className="mt-1 font-display text-xl font-bold">
                      {reconcileQuery.data.status === 'HEALTHY'
                        ? t('finance.reconciliation.healthyHeadline', {
                            defaultValue: 'Protected Payment Hold & Internal Ledger in 100% Balance',
                          })
                        : reconcileQuery.data.status === 'WARNING'
                        ? t('finance.reconciliation.warningHeadline', {
                            defaultValue: 'Ledger Warnings or Delayed Transfers Detected',
                          })
                        : t('finance.reconciliation.criticalHeadline', {
                            defaultValue: 'Critical Discrepancies Detected Across Settlement Lines',
                          })}
                    </h2>
                    <p className="mt-1 text-xs opacity-80">
                      {t('finance.reconciliation.generatedPeriod', {
                        generatedAt: formatDateTime(reconcileQuery.data.generatedAt),
                        from: formatDate(reconcileQuery.data.period.from),
                        to: formatDate(reconcileQuery.data.period.to),
                        defaultValue: 'Generated at {{generatedAt}} across period {{from}} to {{to}}.',
                      })}
                    </p>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void reconcileQuery.refetch()}
                  disabled={reconcileQuery.isFetching}
                >
                  <RefreshCw className={cn('h-3.5 w-3.5', reconcileQuery.isFetching && 'animate-spin')} />
                </Button>
              </div>

              {/* Metric Breakdown Cards */}
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-clox-md border border-clox-border bg-clox-surface p-4 shadow-clox-1">
                  <span className="text-xs font-medium text-clox-mute">
                    {t('finance.reconciliation.marketplaceGmv', {
                      defaultValue: 'Marketplace GMV',
                    })}
                  </span>
                  <div className="mt-1 font-display text-lg font-bold text-clox-ink">
                    {formatDollars(reconcileQuery.data.metrics.totalGmvCents)}
                  </div>
                </div>
                <div className="rounded-clox-md border border-clox-border bg-clox-surface p-4 shadow-clox-1">
                  <span className="text-xs font-medium text-clox-mute">
                    {t('finance.reconciliation.stripeCollected', {
                      defaultValue: 'Stripe Collected',
                    })}
                  </span>
                  <div className="mt-1 font-display text-lg font-bold text-emerald-800">
                    {formatDollars(reconcileQuery.data.metrics.totalCollectedCents)}
                  </div>
                </div>
                <div className="rounded-clox-md border border-clox-border bg-clox-surface p-4 shadow-clox-1">
                  <span className="text-xs font-medium text-clox-mute">
                    {t('finance.reconciliation.disbursedFunds', {
                      defaultValue: 'Disbursed Funds',
                    })}
                  </span>
                  <div className="mt-1 font-display text-lg font-bold text-sky-900">
                    {formatDollars(reconcileQuery.data.metrics.totalDisbursedCents)}
                  </div>
                </div>
                <div className="rounded-clox-md border border-clox-border bg-clox-surface p-4 shadow-clox-1">
                  <span className="text-xs font-medium text-clox-mute">
                    {clearingDays === 0
                      ? t('finance.reconciliation.immediateSettlement', {
                          defaultValue: 'Immediate Settlement',
                        })
                      : t('finance.reconciliation.clearingHoldDays', {
                          days: clearingDays,
                          defaultValue: '{{days}}-Day Clearing Hold',
                        })}
                  </span>
                  <div className="mt-1 font-display text-lg font-bold text-amber-700">
                    {formatDollars(reconcileQuery.data.metrics.totalPendingClearingCents)}
                  </div>
                </div>
                <div className="rounded-clox-md border border-clox-border bg-clox-surface p-4 shadow-clox-1">
                  <span className="text-xs font-medium text-clox-mute">
                    {t('finance.reconciliation.hqVacantHolding', {
                      defaultValue: 'HQ Vacant Holding',
                    })}
                  </span>
                  <div className="mt-1 font-display text-lg font-bold text-clox-orange">
                    {formatDollars(reconcileQuery.data.metrics.totalHqHoldingCents)}
                  </div>
                </div>
                <div className="rounded-clox-md border border-clox-border bg-clox-surface p-4 shadow-clox-1">
                  <span className="text-xs font-medium text-clox-mute">
                    {t('finance.reconciliation.auditDiscrepancies', {
                      defaultValue: 'Audit Discrepancies',
                    })}
                  </span>
                  <div className="mt-1 font-display text-lg font-bold text-rose-700">
                    {reconcileQuery.data.metrics.discrepancyCount}
                  </div>
                </div>
              </div>

              {/* Discrepancies List */}
              <div className="rounded-clox-md border border-clox-border bg-clox-surface p-6 shadow-clox-1">
                <div className="flex items-center justify-between border-b border-clox-border-soft pb-4">
                  <div>
                    <h3 className="font-display text-lg font-bold text-clox-ink">
                      {t('finance.reconciliation.discrepanciesTitle', {
                        defaultValue: 'Audit Discrepancies & Ledger Anomalies',
                      })}
                    </h3>
                    <p className="mt-0.5 text-xs text-clox-mute">
                      {t('finance.reconciliation.discrepanciesSubtitle', {
                        defaultValue:
                          'Automated 3-pillar checks: Stripe charges vs Job fares, clearing period limits, and surcharge spike volatility (>20%).',
                      })}
                    </p>
                  </div>
                  <span className="shrink-0 whitespace-nowrap rounded-full bg-clox-surface-alt px-3 py-1 text-xs font-bold text-clox-ink">
                    {reconcileQuery.data.discrepancies.length}{' '}
                    {reconcileQuery.data.discrepancies.length === 1
                      ? t('finance.reconciliation.issueSingular', { defaultValue: 'issue' })
                      : t('finance.reconciliation.issuePlural', { defaultValue: 'issues' })}
                  </span>
                </div>

                <div className="mt-4">
                  {discrepanciesSort.sortedRows.length > 0 ? (
                    <DataTable
                      minWidthClassName="min-w-[46rem]"
                      headers={[
                        t('finance.reconciliation.colSeverity', { defaultValue: 'Severity' }),
                        t('finance.reconciliation.colKind', { defaultValue: 'Anomaly Kind' }),
                        t('finance.reconciliation.colEntityType', { defaultValue: 'Entity Type' }),
                        t('finance.reconciliation.colEntityId', { defaultValue: 'Entity ID' }),
                        t('finance.reconciliation.colVariance', { defaultValue: 'Variance (AUD)' }),
                        t('finance.reconciliation.colDescription', { defaultValue: 'Description' }),
                      ]}
                      sortKeys={['severity', 'kind', 'entityType', 'entityId', 'variance', 'message']}
                      sort={discrepanciesSort}
                    >
                      {discrepanciesSort.sortedRows.map((d) => (
                        <tr key={d.id} className="border-t border-clox-border-soft hover:bg-clox-surface-alt/50 transition">
                          <td className="px-4 py-3">
                            <StatusPill tone={getDiscrepancySeverityTone(d.severity)}>
                              {d.severity}
                            </StatusPill>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs font-semibold text-clox-ink">
                            {d.kind}
                          </td>
                          <td className="px-4 py-3 text-xs text-clox-mute">{d.entityType}</td>
                          <td className="px-4 py-3">
                            {d.entityId === 'global' ? (
                              <span className="font-mono text-xs text-clox-faint">global</span>
                            ) : (
                              <RefCodeBadge code={d.entityRefCode} fallbackId={d.entityId} />
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs font-mono tabular-nums">
                            {d.expectedCents !== undefined && d.actualCents !== undefined ? (
                              <div className="space-y-0.5">
                                <div>
                                  {t('finance.reconciliation.expectedShort', {
                                    amount: formatDollars(d.expectedCents),
                                    defaultValue: 'Exp: {{amount}}',
                                  })}
                                </div>
                                <div className="font-bold text-rose-700">
                                  {t('finance.reconciliation.actualShort', {
                                    amount: formatDollars(d.actualCents),
                                    defaultValue: 'Act: {{amount}}',
                                  })}
                                </div>
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-clox-mute max-w-md">{d.message}</td>
                        </tr>
                      ))}
                    </DataTable>
                  ) : (
                    <div className="py-10 text-center">
                      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                        <CheckCircle2 className="h-6 w-6" />
                      </div>
                      <h4 className="mt-3 text-sm font-bold text-clox-ink">
                        {t('finance.reconciliation.zeroDiscrepanciesTitle', {
                          defaultValue: 'Zero Discrepancies Detected',
                        })}
                      </h4>
                      <p className="mt-1 text-xs text-clox-mute">
                        {t('finance.reconciliation.zeroDiscrepanciesBody', {
                          defaultValue:
                            'All platform gross volume, carrier accruals, partner shares, and Stripe payment transfers reconcile perfectly.',
                        })}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : reconcileQuery.isLoading ? (
            <LoadingBlock
              label={t('finance.reconciliation.loading', {
                defaultValue: 'Executing automated ledger reconciliation cross-checks…',
              })}
            />
          ) : reconcileQuery.isError ? (
            <Notice tone="error">{getErrorDetail(reconcileQuery.error)}</Notice>
          ) : null}
        </div>
      ) : null}

      {/* ═══════════════════════════════════════════════════════════════════════
          MODAL: RUN DISBURSEMENT ENGINE
          ═══════════════════════════════════════════════════════════════════════ */}
      {runModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setRunModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('finance.disburseModal.title', {
              defaultValue: 'Fortnightly Settlement Disbursement Engine',
            })}
            className="w-full max-w-xl rounded-clox-lg border border-clox-border bg-clox-surface p-6 shadow-clox-3"
          >
            <div className="flex items-center justify-between border-b border-clox-border-soft pb-3">
              <div className="flex items-center gap-2">
                <div className="rounded-full bg-orange-100 p-2 text-clox-orange">
                  <Play className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-display text-lg font-bold text-clox-ink">
                    {t('finance.disburseModal.title', {
                      defaultValue: 'Fortnightly Settlement Disbursement Engine',
                    })}
                  </h3>
                  <p className="text-xs text-clox-mute">
                    {t('finance.disburseModal.subtitle', {
                      defaultValue:
                        'Executes automated sweeps of eligible accrued carrier and partner lines.',
                    })}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRunModalOpen(false)}
                className="text-clox-mute hover:text-clox-ink transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {/* Dry Run Toggle */}
              <div className="flex items-start gap-3 rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/40 p-3">
                <input
                  type="checkbox"
                  id="dryRunCheck"
                  checked={isDryRun}
                  onChange={(e) => setIsDryRun(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-clox-border text-clox-orange focus:ring-clox-orange"
                />
                <label htmlFor="dryRunCheck" className="text-xs text-clox-ink cursor-pointer">
                  <strong className="block font-semibold">
                    {t('finance.disburseModal.dryRunTitle', {
                      defaultValue: 'Dry Run Mode (Simulate Only)',
                    })}
                  </strong>
                  <span className="text-clox-mute">
                    {t('finance.disburseModal.dryRunDesc', {
                      defaultValue:
                        'Calculate eligible amounts, line counts, and allocations without calling Stripe Transfers or mutating ledger statuses.',
                    })}
                  </span>
                </label>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-semibold text-clox-ink mb-1">
                  {t('finance.disburseModal.notesLabel', {
                    defaultValue: 'Disbursement Run Notes (Optional)',
                  })}
                </label>
                <textarea
                  rows={2}
                  value={runNotes}
                  onChange={(e) => setRunNotes(e.target.value)}
                  placeholder={t('finance.disburseModal.notesPlaceholder', {
                    defaultValue: 'e.g. Fortnightly cycle 2026-11 run after 4th night',
                  })}
                  className="clox-field-control w-full text-xs"
                />
              </div>

              {/* Simulation / Result Summary */}
              {lastRunResult ? (
                <div
                  className={cn(
                    'rounded-clox-sm border p-4 text-xs space-y-2',
                    lastRunResult.dryRun
                      ? 'border-sky-200 bg-sky-50 text-sky-950'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-950',
                  )}
                >
                  <div className="flex items-center justify-between font-bold">
                    <span>
                      {lastRunResult.dryRun
                        ? t('finance.disburseModal.resultSimulatedTitle', {
                            defaultValue: 'Dry Run Simulation Result',
                          })
                        : t('finance.disburseModal.resultExecutedTitle', {
                            defaultValue: 'Disbursement Run Succeeded',
                          })}
                    </span>
                    <StatusPill tone={lastRunResult.dryRun ? 'info' : 'ok'}>
                      {lastRunResult.dryRun
                        ? t('finance.disburseModal.badgeSimulated', { defaultValue: 'SIMULATED' })
                        : t('finance.disburseModal.badgeExecuted', { defaultValue: 'LIVE EXECUTED' })}
                    </StatusPill>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-clox-border-soft">
                    <div>
                      {t('finance.disburseModal.resultCycle', { defaultValue: 'Cycle:' })}{' '}
                      <strong>{lastRunResult.cycleNumber}</strong>
                    </div>
                    <div>
                      {t('finance.disburseModal.resultLinesMatched', {
                        defaultValue: 'Lines Matched:',
                      })}{' '}
                      <strong>{lastRunResult.lineCount}</strong>
                    </div>
                    <div>
                      {t('finance.disburseModal.resultCarrierPayout', {
                        defaultValue: 'Carrier payout:',
                      })}{' '}
                      <strong>{formatDollars(lastRunResult.carrierPayoutCents)}</strong>
                    </div>
                    <div>
                      {t('finance.disburseModal.resultAdminPayout', {
                        defaultValue: 'Admin / partner payout:',
                      })}{' '}
                      <strong>{formatDollars(lastRunResult.adminPayoutCents)}</strong>
                    </div>
                    <div>
                      {t('finance.disburseModal.resultHqHolding', {
                        defaultValue: 'HQ Holding Ledger:',
                      })}{' '}
                      <strong>{formatDollars(lastRunResult.hqHoldingCents)}</strong>
                    </div>
                    <div>
                      {lastRunResult.dryRun
                        ? t('finance.disburseModal.resultTotalEligible', {
                            defaultValue: 'Total Eligible:',
                          })
                        : t('finance.disburseModal.resultTotalDisbursed', {
                            defaultValue: 'Total Disbursed:',
                          })}{' '}
                      <strong className="font-bold">
                        {formatDollars(
                          lastRunResult.dryRun
                            ? lastRunResult.totalAccruedCents
                            : lastRunResult.totalDisbursedCents ?? lastRunResult.totalAccruedCents,
                        )}
                      </strong>
                    </div>
                  </div>
                </div>
              ) : null}

              {runMutation.isError ? (
                <Notice tone="error">{getErrorDetail(runMutation.error)}</Notice>
              ) : null}
            </div>

            <div className="mt-6 flex items-center justify-end gap-3 border-t border-clox-border-soft pt-4">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setRunModalOpen(false)}
              >
                {t('finance.disburseModal.close', { defaultValue: 'Close' })}
              </Button>
              {isDryRun ? (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => runMutation.mutate({ dryRun: true, notes: runNotes })}
                  disabled={runMutation.isPending}
                >
                  {runMutation.isPending
                    ? t('finance.disburseModal.simulating', { defaultValue: 'Simulating…' })
                    : t('finance.disburseModal.simulateDryRun', {
                        defaultValue: 'Simulate Dry Run',
                      })}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    void (async () => {
                      const ok = await confirm({
                        title: t('finance.disburseModal.confirmLiveTitle', {
                          defaultValue: 'Execute live settlement disbursement?',
                        }),
                        description: t('finance.disburseModal.confirmLiveDesc', {
                          defaultValue:
                            'This will execute real Stripe transfers to carriers and partners for all payable lines in this cycle. Run a Dry Run first if you have not verified the figures.',
                        }),
                        confirmLabel: t('finance.disburseModal.confirmLiveButton', {
                          defaultValue: 'Execute Live Disbursement',
                        }),
                        tone: 'destructive',
                      });
                      if (ok) runMutation.mutate({ dryRun: false, notes: runNotes });
                    })();
                  }}
                  disabled={runMutation.isPending}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  {runMutation.isPending
                    ? t('finance.disburseModal.executingTransfers', {
                        defaultValue: 'Executing Transfers…',
                      })
                    : t('finance.disburseModal.executeLiveButton', {
                        defaultValue: 'Confirm & Execute Live Disbursement',
                      })}
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* ═══════════════════════════════════════════════════════════════════════
          MODAL: CYCLE LINE ITEMS DETAIL
          ═══════════════════════════════════════════════════════════════════════ */}
      {selectedCycleId ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSelectedCycleId(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('finance.cycleDetailModal.ariaLabel', {
              defaultValue: 'Cycle Details and Settlement Lines',
            })}
            className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-clox-lg border border-clox-border bg-clox-surface p-6 shadow-clox-3"
          >
            <div className="flex items-center justify-between border-b border-clox-border-soft pb-3">
              <div>
                <h3 className="font-display text-lg font-bold text-clox-ink">
                  {t('finance.cycleDetailModal.title', {
                    defaultValue: 'Cycle Details & Settlement Lines',
                  })}
                </h3>
                {cycleDetailQuery.data ? (
                  <p className="text-xs text-clox-mute">
                    {t('finance.cycleDetailModal.subtitle', {
                      cycleNumber: cycleDetailQuery.data.cycleNumber,
                      count: cycleLineRows.length,
                      defaultValue: '{{cycleNumber}} ({{count}} lines)',
                    })}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setSelectedCycleId(null)}
                className="text-clox-mute hover:text-clox-ink transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 flex-1 overflow-y-auto space-y-4 pr-1">
              {cycleDetailQuery.isLoading ? (
                <LoadingBlock
                  label={t('finance.cycleDetailModal.loading', {
                    defaultValue: 'Loading cycle lines…',
                  })}
                />
              ) : cycleDetailQuery.isError ? (
                <Notice tone="error">{getErrorDetail(cycleDetailQuery.error)}</Notice>
              ) : cycleDetailQuery.data ? (
                <>
                  {/* Summary row */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 rounded-clox-sm bg-clox-surface-alt/40 p-3 text-xs">
                    <div>
                      <span className="text-clox-mute">
                        {t('finance.cycleDetailModal.statusLabel', { defaultValue: 'Status:' })}
                      </span>{' '}
                      <StatusPill tone={getCycleStatusTone(cycleDetailQuery.data.status)}>
                        {cycleDetailQuery.data.status}
                      </StatusPill>
                    </div>
                    <div>
                      <span className="text-clox-mute">
                        {t('finance.cycleDetailModal.carrierPayoutLabel', {
                          defaultValue: 'Carrier Payout:',
                        })}
                      </span>{' '}
                      <strong>{formatDollars(cycleDetailQuery.data.carrierPayoutCents)}</strong>
                    </div>
                    <div>
                      <span className="text-clox-mute">
                        {t('finance.cycleDetailModal.adminPartnersLabel', {
                          defaultValue: 'Admin Partners:',
                        })}
                      </span>{' '}
                      <strong>{formatDollars(cycleDetailQuery.data.adminPayoutCents)}</strong>
                    </div>
                    <div>
                      <span className="text-clox-mute">
                        {t('finance.cycleDetailModal.hqHoldingLabel', {
                          defaultValue: 'HQ Holding:',
                        })}
                      </span>{' '}
                      <strong className="text-clox-orange">{formatDollars(cycleDetailQuery.data.hqHoldingCents)}</strong>
                    </div>
                  </div>

                  {/* Lines table */}
                  <DataTable
                    minWidthClassName="min-w-[44rem]"
                    headers={[
                      t('finance.cycleDetailModal.colJobTitle', { defaultValue: 'Job Title' }),
                      t('finance.cycleDetailModal.colRecipientType', {
                        defaultValue: 'Recipient Type',
                      }),
                      t('finance.cycleDetailModal.colRecipientName', {
                        defaultValue: 'Recipient Name',
                      }),
                      t('finance.cycleDetailModal.colGrossFare', { defaultValue: 'Gross Fare' }),
                      t('finance.cycleDetailModal.colSharePercent', { defaultValue: 'Share %' }),
                      t('finance.cycleDetailModal.colDisbursedAmount', {
                        defaultValue: 'Disbursed Amount',
                      }),
                      t('finance.cycleDetailModal.colStatus', { defaultValue: 'Status' }),
                    ]}
                    headerClassNames={[
                      undefined,
                      undefined,
                      undefined,
                      'text-right',
                      'text-right',
                      'text-right',
                      undefined,
                    ]}
                    sortKeys={[
                      'jobTitle',
                      'recipientType',
                      'recipientName',
                      'gross',
                      'sharePercent',
                      'amount',
                      'status',
                    ]}
                    sort={cycleLinesSort}
                  >
                    {cycleLinesSort.sortedRows.length > 0 ? (
                      cycleLinesSort.sortedRows.map((line) => {
                        const recipientName = resolveCycleLineRecipient(line);
                        const jobTitle =
                          line.job?.title ??
                          line.jobTitle ??
                          t('finance.cycles.shipmentFallback', { defaultValue: 'Shipment' });

                        return (
                          <tr key={line.id} className="border-t border-clox-border-soft text-xs hover:bg-clox-surface-alt/40 transition">
                            <td className="px-4 py-2.5 font-medium text-clox-ink max-w-xs truncate">
                              {jobTitle}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-clox-mute">
                              {line.recipientType}
                            </td>
                            <td className="px-4 py-2.5 text-clox-ink font-semibold">
                              {recipientName}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums text-clox-mute">
                              {line.grossFareCents != null ? formatDollars(line.grossFareCents) : '—'}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                              {line.sharePercent}%
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-clox-ink">
                              {formatDollars(line.amountCents)}
                            </td>
                            <td className="px-4 py-2.5">
                              <StatusPill
                                tone={
                                  line.status === 'PAID'
                                    ? 'ok'
                                    : line.status === 'PAYABLE'
                                    ? 'info'
                                    : 'neutral'
                                }
                              >
                                {line.status}
                              </StatusPill>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={7} className="px-4 py-6 text-center text-xs text-clox-faint">
                          {t('finance.cycleDetailModal.empty', {
                            defaultValue: 'No settlement lines recorded for this cycle yet.',
                          })}
                        </td>
                      </tr>
                    )}
                  </DataTable>
                </>
              ) : null}
            </div>

            <div className="mt-4 flex justify-end border-t border-clox-border-soft pt-3">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setSelectedCycleId(null)}
              >
                {t('finance.cycleDetailModal.close', { defaultValue: 'Close' })}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <SuperAdminAtoExportsPanel />
    </div>
  );
}
