import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { EmptyBlock, LoadingBlock } from '@/components/status-blocks';
import {
  ActionGroup,
  Button,
  DataCardList,
  DataTable,
  EmailLink,
  IconButton,
  IconButtonLink,
  Notice,
  PaginationBar,
  PhoneLink,
  RefCodeBadge,
  ResponsiveDataView,
  Select,
  StatusPill,
  ViewModeToggle,
  dataCardClassName,
  useConfirm,
  useDataViewMode,
  useToast,
} from '@/components/ui';
import { Ban, Eye, RotateCcw, Trash2, UserCheck } from 'lucide-react';
import {
  deleteCompany,
  disableCompany,
  getCompanyReferrer,
  getErrorDetail,
  listCompanies,
  listLocalBdesForReassign,
  reactivateCompany,
  reassignCompanyReferrer,
  type CompanyListItem,
} from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/leads';
import { companyStatusTone, complianceCaseStatusTone } from '@/lib/status-tone';
import {
  COMPANY_STATUS_KEYS,
  CompanyStatus,
  CompanyType,
  type AdminCompanyListQuery,
} from '@/shared/types';

const REGION_OPTIONS = ['VIC', 'NSW', 'QLD', 'SA', 'WA', 'TAS', 'NT', 'ACT'] as const;

function parseCustomerType(value: string | null): 'SENDER' | 'CARRIER' {
  if (value === CompanyType.SENDER || value === CompanyType.CARRIER) return value;
  return CompanyType.CARRIER;
}

function parseCompanyStatus(value: string): AdminCompanyListQuery['status'] {
  return (COMPANY_STATUS_KEYS as readonly string[]).includes(value)
    ? (value as CompanyStatus)
    : undefined;
}

export function CompaniesPage() {
  return <CustomersPage />;
}

/** Super Admin → Customers (marketplace senders / carriers). */
export function CustomersPage() {
  const { t } = useTranslation('common');
  const confirm = useConfirm();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchDraft, setSearchDraft] = useState(searchParams.get('q') || '');
  const [disableTarget, setDisableTarget] = useState<CompanyListItem | null>(null);
  const [disableReason, setDisableReason] = useState('');
  const [disableNote, setDisableNote] = useState('');
  const [reassignTarget, setReassignTarget] = useState<CompanyListItem | null>(null);
  const [reassignLocalId, setReassignLocalId] = useState<string>('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useDataViewMode('customers', 'list');

  const page = Number(searchParams.get('page') || '1') || 1;
  const q = searchParams.get('q') || '';
  const type = parseCustomerType(searchParams.get('type'));
  const status = searchParams.get('status') || '';
  const regionCode = searchParams.get('regionCode') || '';
  const hasCustomPolicy = searchParams.get('hasCustomPolicy') === '1';

  // Keep URL + server filter aligned (default carriers).
  useEffect(() => {
    const raw = searchParams.get('type');
    if (raw === CompanyType.SENDER || raw === CompanyType.CARRIER) return;
    const next = new URLSearchParams(searchParams);
    next.set('type', CompanyType.CARRIER);
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const query = useMemo(
    (): Partial<AdminCompanyListQuery> => ({
      page,
      pageSize: 20,
      q: q || undefined,
      type,
      status: parseCompanyStatus(status),
      regionCode: regionCode || undefined,
      hasCustomPolicy: hasCustomPolicy || undefined,
    }),
    [page, q, type, status, regionCode, hasCustomPolicy],
  );

  const companiesQuery = useQuery({
    queryKey: ['admin', 'customers', query],
    queryFn: ({ signal }) => listCompanies(query, { signal }),
  });

  const localBdesQuery = useQuery({
    queryKey: ['ops', 'growth', 'local-bdes'],
    queryFn: listLocalBdesForReassign,
    enabled: Boolean(reassignTarget),
  });

  const referrerQuery = useQuery({
    queryKey: ['ops', 'growth', 'referrer', reassignTarget?.id],
    queryFn: () => getCompanyReferrer(reassignTarget!.id),
    enabled: Boolean(reassignTarget),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ['admin', 'customers'] });

  const disableMutation = useMutation({
    mutationFn: () =>
      disableCompany(disableTarget!.id, {
        reason: disableReason.trim(),
        note: disableNote.trim() || undefined,
      }),
    onSuccess: async () => {
      setDisableTarget(null);
      setDisableReason('');
      setDisableNote('');
      setActionError(null);
      toast.success(t('companies.disableSuccess'));
      await invalidate();
    },
    onError: (error) => setActionError(getErrorDetail(error)),
  });

  const reactivateMutation = useMutation({
    mutationFn: (id: string) => reactivateCompany(id),
    onSuccess: async () => {
      setActionError(null);
      toast.success(t('companies.reactivateSuccess'));
      await invalidate();
    },
    onError: (error) => setActionError(getErrorDetail(error)),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteCompany(id),
    onSuccess: async () => {
      setActionError(null);
      toast.success(t('companies.deleteSuccess'));
      await invalidate();
    },
    onError: (error) => setActionError(getErrorDetail(error)),
  });

  const reassignMutation = useMutation({
    mutationFn: () =>
      reassignCompanyReferrer(
        reassignTarget!.id,
        reassignLocalId ? reassignLocalId : null,
      ),
    onSuccess: async () => {
      setReassignTarget(null);
      setReassignLocalId('');
      setActionError(null);
      toast.success(t('growth.reassignSuccess'));
      await invalidate();
    },
    onError: (error) => setActionError(getErrorDetail(error)),
  });

  const items = companiesQuery.data?.items ?? [];
  const totalPages = companiesQuery.data?.totalPages ?? 1;
  const total = companiesQuery.data?.total ?? 0;
  const busy =
    disableMutation.isPending ||
    reactivateMutation.isPending ||
    deleteMutation.isPending ||
    reassignMutation.isPending;

  function updateFilter(key: string, value: string) {
    const next = new URLSearchParams(searchParams);
    if (key === 'type') {
      next.set('type', parseCustomerType(value));
    } else if (value) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
    // Always keep a customer kind in the URL for server filtering.
    if (!next.get('type')) next.set('type', CompanyType.CARRIER);
    if (key !== 'page') next.delete('page');
    setSearchParams(next);
  }

  function applySearch() {
    updateFilter('q', searchDraft.trim());
  }

  async function onDisable(row: CompanyListItem) {
    setActionError(null);
    setDisableReason('');
    setDisableNote('');
    setDisableTarget(row);
  }

  async function onReactivate(row: CompanyListItem) {
    const ok = await confirm({
      title: t('companies.reactivateTitle'),
      description: t('companies.reactivateBody', { name: row.legalName }),
      confirmLabel: t('companies.reactivateConfirm'),
      tone: 'default',
    });
    if (!ok) return;
    reactivateMutation.mutate(row.id);
  }

  async function onDelete(row: CompanyListItem) {
    const ok = await confirm({
      title: t('companies.deleteTitle'),
      description: t('companies.deleteBody', { name: row.legalName }),
      confirmLabel: t('companies.deleteConfirm'),
      tone: 'destructive',
    });
    if (!ok) return;
    deleteMutation.mutate(row.id);
  }

  function revenuePolicyLabel(row: CompanyListItem): string | null {
    const policy = row.revenuePolicy;
    if (!policy?.hasCustomPolicy) return null;
    if (row.type === CompanyType.CARRIER) {
      const bonus = policy.bonusPercent ?? 0;
      const effective = policy.effectiveCarrierPercent ?? policy.nationalCarrierPercent;
      return t('companies.listUpliftBadge', {
        defaultValue: `Custom share · ${effective}% (+${bonus}%)`,
        effective,
        bonus,
      });
    }
    const fee = policy.feePercent ?? 0;
    return t('companies.listFeeBadge', {
      defaultValue: fee === 0 ? 'Fee 0% · exempt' : `Custom fee ${fee}%`,
      fee,
    });
  }

  function renderRevenuePolicyBadge(row: CompanyListItem) {
    const label = revenuePolicyLabel(row);
    if (!label) return null;
    return <StatusPill tone="info">{label}</StatusPill>;
  }

  function renderRevenueCornerBadge(row: CompanyListItem) {
    const label = revenuePolicyLabel(row);
    if (!label) return null;
    return (
      <span
        className="pointer-events-none absolute right-3 top-0 z-[1] max-w-[calc(100%-1.5rem)] truncate rounded-b-md bg-[var(--status-info)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow-sm"
        title={label}
      >
        {label}
      </span>
    );
  }

  function renderActions(row: CompanyListItem) {
    const isDraft = row.status === CompanyStatus.DRAFT;
    const isSuspended = row.status === CompanyStatus.SUSPENDED;

    return (
      <ActionGroup>
        <IconButtonLink
          to={`/customers/${row.id}`}
          icon={Eye}
          label={t('companies.viewDetails')}
          tooltip={t('companies.viewDetails')}
          variant="secondary"
          size="sm"
        />
        <IconButton
          icon={UserCheck}
          label={t('growth.reassignConfirm')}
          tooltip={t('growth.reassignConfirm')}
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => {
            setActionError(null);
            setReassignLocalId('');
            setReassignTarget(row);
          }}
        />
        {isDraft ? (
          <IconButton
            icon={Trash2}
            label={t('companies.delete')}
            tooltip={t('companies.delete')}
            variant="destructive"
            size="sm"
            disabled={busy}
            onClick={() => void onDelete(row)}
          />
        ) : isSuspended ? (
          <IconButton
            icon={RotateCcw}
            label={t('companies.reactivate')}
            tooltip={t('companies.reactivate')}
            variant="success"
            size="sm"
            disabled={busy}
            onClick={() => void onReactivate(row)}
          />
        ) : (
          <IconButton
            icon={Ban}
            label={t('companies.disable')}
            tooltip={t('companies.disable')}
            variant="destructive"
            size="sm"
            disabled={busy}
            onClick={() => void onDisable(row)}
          />
        )}
      </ActionGroup>
    );
  }

  function renderCompanyCard(row: CompanyListItem) {
    const hasPolicy = Boolean(row.revenuePolicy?.hasCustomPolicy);
    return (
      <div
        className={cn(
          dataCardClassName,
          'relative h-full flex flex-col justify-between overflow-hidden',
          hasPolicy &&
            'ring-1 ring-[var(--status-info)]/35 bg-[color-mix(in_srgb,var(--status-info-bg)_40%,var(--clox-surface,white))]',
        )}
      >
        {renderRevenueCornerBadge(row)}
        <div className={cn(hasPolicy && 'pt-5')}>
          <div className="min-w-0 space-y-1">
            <Link
              to={`/customers/${row.id}`}
              className="block break-words font-medium leading-snug text-clox-ink hover:text-clox-orange hover:underline [overflow-wrap:anywhere]"
              title={row.legalName}
            >
              {row.legalName}
            </Link>
            <div className="mt-1">
              <RefCodeBadge
                code={(row as { refCode?: string | null }).refCode}
                fallbackId={row.id}
              />
            </div>
            {row.tradingName ? (
              <p
                className="break-words text-xs leading-snug text-clox-faint [overflow-wrap:anywhere]"
                title={row.tradingName}
              >
                {row.tradingName}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <StatusPill tone={companyStatusTone(row.status)}>
                {t(`companyStatuses.${row.status}`, { defaultValue: row.status })}
              </StatusPill>
              {row.type === 'CARRIER' && typeof row.reliabilityScore === 'number' ? (
                <StatusPill tone="info">
                  {t('companies.reliabilityScore', { score: row.reliabilityScore })}
                </StatusPill>
              ) : null}
            </div>
            <div className="mt-1.5 flex min-w-0 flex-col gap-1">
              {row.phone ? <PhoneLink phone={row.phone} /> : null}
              {row.email ? (
                <EmailLink email={row.email} maxWidthClassName="max-w-full" />
              ) : null}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-clox-mute">
            {row.homeRegion?.code ? (
              <span className="rounded bg-clox-surface-alt px-1.5 py-0.5 font-mono font-medium text-clox-ink">
                {row.homeRegion.code}
              </span>
            ) : null}
            {row.abn ? <span className="font-mono">ABN {row.abn}</span> : null}
            <span>
              {row.type === 'CARRIER'
                ? t('companies.fleetCounts', {
                    vehicles: row.counts.vehicles,
                    drivers: row.counts.drivers,
                  })
                : t('companies.fleetCountsSender', {
                    users: row.counts.users,
                  })}
            </span>
            <span>{formatDateTime(row.createdAt)}</span>
          </div>
          {row.status === CompanyStatus.SUSPENDED && row.suspendedReason ? (
            <p className="mt-2 text-xs text-clox-mute bg-clox-surface-alt/70 p-2 rounded border border-clox-border-soft">
              <strong className="text-clox-danger">{t('companies.suspendedReasonLabel')}:</strong>{' '}
              {row.suspendedReason}
            </p>
          ) : null}
          {row.openCase ? (
            <Link
              to={`/compliance/${row.openCase.id}`}
              className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-clox-orange hover:underline"
            >
              <StatusPill tone={complianceCaseStatusTone(row.openCase.status)}>
                Case {row.openCase.status}
              </StatusPill>
            </Link>
          ) : null}
        </div>
        <div className="mt-4 flex items-center justify-between border-t border-clox-border-soft pt-3">
          <span className="text-xs text-clox-mute">{t('companies.colActions')}:</span>
          {renderActions(row)}
        </div>
      </div>
    );
  }

  const typeLabel =
    type === CompanyType.CARRIER
      ? t('companies.typeCarrier')
      : t('companies.typeSender');

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-clox-ink sm:text-3xl">
            {t('companies.title')}
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-clox-mute">
            {t('companies.subtitle')}
          </p>
          <p className="mt-1 text-xs text-clox-faint">
            {t('companies.showingCount', {
              type: typeLabel,
              count: total,
              defaultValue: `Showing {{count}} {{type}}`,
            })}
          </p>
        </div>
        {items.length > 0 ? (
          <ViewModeToggle value={viewMode} onChange={setViewMode} />
        ) : null}
      </div>

      <div
        className="mt-6 inline-flex flex-wrap rounded-clox-sm border border-clox-border bg-clox-surface p-0.5"
        role="tablist"
        aria-label={t('companies.customerKindNav', { defaultValue: 'Customer type' })}
      >
        {(
          [
            { value: CompanyType.CARRIER, label: t('companies.tabCarriers') },
            { value: CompanyType.SENDER, label: t('companies.tabSenders') },
          ] as const
        ).map((tab) => {
          const active = type === tab.value;
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={active}
              className={cn(
                'rounded-[5px] px-4 py-2 text-sm font-semibold transition',
                active
                  ? 'bg-clox-navy-ink text-white shadow-sm'
                  : 'text-clox-mute hover:bg-clox-surface-alt hover:text-clox-ink',
              )}
              onClick={() => updateFilter('type', tab.value)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5 sm:items-end">
        <label className="mb-0 block sm:col-span-2">
          <span className="mb-1.5 block text-[12.5px] font-semibold text-clox-ink">
            {t('search')}
          </span>
          <input
            className="clox-field-control"
            placeholder={t('companies.searchPlaceholder')}
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') applySearch();
            }}
          />
        </label>
        <Select
          className="mb-0"
          label={t('companies.colStatus')}
          value={status}
          onChange={(event) => updateFilter('status', event.target.value)}
        >
          <option value="">{t('companies.allStatuses')}</option>
          {COMPANY_STATUS_KEYS.map((value) => (
            <option key={value} value={value}>
              {t(`companyStatuses.${value}`, { defaultValue: value })}
            </option>
          ))}
        </Select>
        <Select
          className="mb-0"
          label={t('companies.policyFilter', { defaultValue: 'Revenue policy' })}
          value={hasCustomPolicy ? 'custom' : ''}
          onChange={(event) =>
            updateFilter('hasCustomPolicy', event.target.value === 'custom' ? '1' : '')
          }
        >
          <option value="">
            {t('companies.policyFilterAll', { defaultValue: 'All companies' })}
          </option>
          <option value="custom">
            {type === CompanyType.CARRIER
              ? t('companies.policyFilterUplift', { defaultValue: 'Custom payout share only' })
              : t('companies.policyFilterFee', { defaultValue: 'Has custom fee only' })}
          </option>
        </Select>
        <div className="flex flex-wrap items-end gap-2">
          <Select
            className="mb-0 min-w-0 flex-1"
            label={t('companies.colRegion')}
            value={regionCode}
            onChange={(event) => updateFilter('regionCode', event.target.value)}
          >
            <option value="">{t('companies.allRegions')}</option>
            {REGION_OPTIONS.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </Select>
          <Button variant="primary" className="mb-0 shrink-0" onClick={applySearch}>
            {t('search')}
          </Button>
        </div>
      </div>

      {actionError ? (
        <Notice tone="error" className="mt-4">
          {actionError}
        </Notice>
      ) : null}

      {companiesQuery.isLoading ? (
        <div className="mt-8">
          <LoadingBlock label={t('loading')} />
        </div>
      ) : null}

      {companiesQuery.isError ? (
        <Notice tone="error" className="mt-8">
          {getErrorDetail(companiesQuery.error)}
        </Notice>
      ) : null}

      {!companiesQuery.isLoading && !companiesQuery.isError ? (
        <>
          {items.length === 0 ? (
            <div className="mt-6">
              <EmptyBlock
                title={t('companies.emptyTitle')}
                description={t('companies.emptyHint')}
              />
            </div>
          ) : viewMode === 'grid' ? (
            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {items.map((row) => (
                <div key={row.id} className="min-w-0 h-full">
                  {renderCompanyCard(row)}
                </div>
              ))}
            </div>
          ) : (
            <ResponsiveDataView
              className="mt-6"
              cards={
                <DataCardList
                  items={items}
                  getKey={(row) => row.id}
                  mode="list"
                  renderItem={renderCompanyCard}
                />
              }
              table={
                <DataTable
                  minWidthClassName="min-w-[64rem]"
                  headers={[
                    t('companies.colCompany'),
                    t('companies.colStatus'),
                    ...(type === CompanyType.CARRIER
                      ? [t('companies.colReliability')]
                      : []),
                    t('companies.colRegion'),
                    t('companies.colAbn'),
                    t('companies.colFleet'),
                    t('companies.colCreated'),
                    t('companies.colCase'),
                    t('companies.colActions'),
                  ]}
                  headerClassNames={[
                    undefined,
                    undefined,
                    ...(type === CompanyType.CARRIER ? [undefined] : []),
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    'text-right',
                  ]}
                >
                  {items.map((row) => (
                    <tr
                      key={row.id}
                      className={cn(
                        'border-t border-clox-border-soft hover:bg-clox-surface-alt/60',
                        row.revenuePolicy?.hasCustomPolicy &&
                          'bg-[color-mix(in_srgb,var(--status-info-bg)_45%,transparent)]',
                      )}
                    >
                      <td className="px-4 py-3">
                        <Link
                          to={`/customers/${row.id}`}
                          className="font-medium text-clox-ink hover:text-clox-orange hover:underline block"
                        >
                          {row.legalName}
                        </Link>
                        <div className="mt-1">
                          <RefCodeBadge
                            code={(row as { refCode?: string | null }).refCode}
                            fallbackId={row.id}
                          />
                        </div>
                        {row.tradingName ? (
                          <div className="text-xs text-clox-faint">{row.tradingName}</div>
                        ) : null}
                        <div className="mt-0.5 flex flex-col gap-0.5">
                          {row.phone ? <PhoneLink phone={row.phone} /> : null}
                          {row.email ? <EmailLink email={row.email} maxWidthClassName="max-w-[200px]" /> : (
                            <span className="text-xs text-clox-faint">{t('dash')}</span>
                          )}
                        </div>
                        <div className="mt-1">{renderRevenuePolicyBadge(row)}</div>
                        {row.status === CompanyStatus.SUSPENDED && row.suspendedReason ? (
                          <div className="mt-1 text-xs text-clox-mute">
                            {t('companies.suspendedReasonLabel')}: {row.suspendedReason}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill tone={companyStatusTone(row.status)}>
                          {t(`companyStatuses.${row.status}`, { defaultValue: row.status })}
                        </StatusPill>
                      </td>
                      {type === CompanyType.CARRIER ? (
                        <td className="px-4 py-3">
                          {typeof row.reliabilityScore === 'number' ? (
                            <StatusPill tone="info">
                              {t('companies.reliabilityScore', { score: row.reliabilityScore })}
                            </StatusPill>
                          ) : (
                            <span className="text-sm text-clox-faint">{t('dash')}</span>
                          )}
                        </td>
                      ) : null}
                      <td className="px-4 py-3 text-clox-mute">
                        {row.homeRegion?.code ?? t('dash')}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-clox-mute">
                        {row.abn ?? t('dash')}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-clox-mute">
                        {row.type === 'CARRIER'
                          ? t('companies.fleetCounts', {
                              vehicles: row.counts.vehicles,
                              drivers: row.counts.drivers,
                            })
                          : t('companies.fleetCountsSender', {
                              users: row.counts.users,
                            })}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-clox-mute">
                        {formatDateTime(row.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        {row.openCase ? (
                          <Link
                            to={`/compliance/${row.openCase.id}`}
                            className="inline-flex items-center hover:opacity-85"
                          >
                            <StatusPill tone={complianceCaseStatusTone(row.openCase.status)}>
                              {row.openCase.status}
                            </StatusPill>
                          </Link>
                        ) : (
                          <span className="text-clox-faint">{t('dash')}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">{renderActions(row)}</td>
                    </tr>
                  ))}
                </DataTable>
              }
            />
          )}
        </>
      ) : null}

      {items.length > 0 ? (
        <PaginationBar
          page={page}
          totalPages={totalPages}
          totalCount={total}
          disabled={busy}
          onPageChange={(p) => updateFilter('page', String(p))}
        />
      ) : null}

      {disableTarget ? (
        <div
          className="clox-dialog-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !disableMutation.isPending) {
              setDisableTarget(null);
            }
          }}
        >
          <div className="clox-dialog" role="dialog" aria-modal="true">
            <h2 className="font-display text-lg font-semibold text-clox-ink">
              {t('companies.disableTitle')}
            </h2>
            <p className="mt-2 text-sm text-clox-mute">
              {t('companies.disableBody', { name: disableTarget.legalName })}
            </p>
            <label className="mt-4 block">
              <span className="mb-1.5 block text-[12.5px] font-semibold text-clox-ink">
                {t('companies.disableReason')}
              </span>
              <textarea
                className="clox-field-control min-h-[4.5rem]"
                value={disableReason}
                onChange={(event) => setDisableReason(event.target.value)}
                placeholder={t('companies.disableReasonPlaceholder')}
                maxLength={500}
                required
              />
            </label>
            <label className="mt-3 block">
              <span className="mb-1.5 block text-[12.5px] font-semibold text-clox-ink">
                {t('companies.disableNote')}
              </span>
              <textarea
                className="clox-field-control min-h-[3.5rem]"
                value={disableNote}
                onChange={(event) => setDisableNote(event.target.value)}
                placeholder={t('companies.disableNotePlaceholder')}
                maxLength={2000}
              />
            </label>
            {disableMutation.isError ? (
              <Notice tone="error" className="mt-3">
                {getErrorDetail(disableMutation.error)}
              </Notice>
            ) : null}
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={disableMutation.isPending}
                onClick={() => setDisableTarget(null)}
              >
                {t('confirm.cancel')}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={disableMutation.isPending || disableReason.trim().length < 3}
                onClick={() => disableMutation.mutate()}
              >
                {disableMutation.isPending ? t('loading') : t('companies.disableConfirm')}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {reassignTarget ? (
        <div
          className="clox-dialog-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !reassignMutation.isPending) {
              setReassignTarget(null);
            }
          }}
        >
          <div className="clox-dialog" role="dialog" aria-modal="true">
            <h2 className="font-display text-lg font-semibold text-clox-ink">
              {t('growth.reassignTitle')}
            </h2>
            <p className="mt-2 text-sm text-clox-mute">
              {t('growth.reassignBody', { name: reassignTarget.legalName })}
            </p>
            <p className="mt-3 text-sm text-clox-ink">
              {t('growth.currentOwner')}:{' '}
              {referrerQuery.data?.referredByAdminUser
                ? `${referrerQuery.data.referredByAdminUser.name ?? ''} (${referrerQuery.data.referredByAdminUser.email})`
                : t('growth.hqOwner')}
            </p>
            <Select
              className="mt-4"
              label={t('growth.pickLocal')}
              value={reassignLocalId}
              onChange={(event) => setReassignLocalId(event.target.value)}
            >
              <option value="">{t('growth.hqOwner')}</option>
              {(localBdesQuery.data?.items ?? []).map((local) => (
                <option key={local.id} value={local.id}>
                  {[local.name, local.email, local.territoryCode].filter(Boolean).join(' · ')}
                </option>
              ))}
            </Select>
            {reassignMutation.isError ? (
              <Notice tone="error" className="mt-3">
                {getErrorDetail(reassignMutation.error)}
              </Notice>
            ) : null}
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={reassignMutation.isPending}
                onClick={() => setReassignTarget(null)}
              >
                {t('confirm.cancel')}
              </Button>
              <Button
                type="button"
                disabled={reassignMutation.isPending}
                onClick={() => reassignMutation.mutate()}
              >
                {reassignMutation.isPending ? t('loading') : t('growth.reassignConfirm')}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
