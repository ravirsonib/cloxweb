import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  getErrorDetail,
  getSenderOnboarding,
  listSenderJobs,
  type JobSummary,
} from '@/lib/api';
import {
  DataCardList,
  DataTable,
  Notice,
  PaginationBar,
  RefCodeBadge,
  ResponsiveDataView,
  StatusFilterChips,
  StatusPill,
  ViewModeToggle,
  useClientPagination,
  useDataViewMode,
} from '@/components/ui';
import { EmptyBlock, LoadingBlock } from '@/components/status-blocks';
import { cn } from '@/lib/cn';
import { formatDollars } from '@/lib/currency';
import { formatEnumLabel } from '@/lib/status-tone';
import {
  countByBucket,
  filterAndSortByBucket,
  statusAccentClass,
} from '@/lib/status-list';
import { resolveSenderJobLifecycleDisplay } from '@/lib/sender-job-lifecycle';
import { AppRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';
import {
  SENDER_JOB_FILTERS,
  SENDER_JOB_SORT,
  SENDER_JOB_TONE,
  canRepeatOrRepostJob,
  formatPickupWhen,
  formatWhen,
  senderJobBucket,
  type SenderJobFilter,
} from './job-helpers';

export function JobsListPage() {
  const { t } = useTranslation('common');
  const navigate = useNavigate();
  const role = useAuthStore((s) => s.role);
  const [viewMode, setViewMode] = useDataViewMode('jobs', 'list');
  const [statusFilter, setStatusFilter] = useState<SenderJobFilter>('all');
  const jobs = useQuery({
    queryKey: ['jobs', 'list'],
    queryFn: () => listSenderJobs(),
    enabled: role === AppRole.SENDER,
  });
  const senderOnboarding = useQuery({
    queryKey: ['sender', 'onboarding'],
    queryFn: getSenderOnboarding,
    enabled: role === AppRole.SENDER,
    staleTime: 30_000,
  });
  const canPublishLive = Boolean(
    senderOnboarding.data?.goNoGo.canPublishLive ??
      senderOnboarding.data?.goNoGo.canBook,
  );

  const [searchQuery, setSearchQuery] = useState('');
  const items = jobs.data ?? [];
  const filterCounts = useMemo(
    () => countByBucket(items, senderJobBucket, SENDER_JOB_FILTERS),
    [items],
  );
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const searched = q
      ? items.filter((j) => {
          const haystack = [
            j.refCode,
            j.poReference,
            j.title,
            j.id,
            j.minVehicleClass,
            j.pricingModel,
            ...(j.stops ?? []).flatMap((s) => [s.suburb, s.state, s.postcode]),
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return haystack.includes(q);
        })
      : items;
    const sorted = filterAndSortByBucket(
      searched,
      senderJobBucket,
      statusFilter,
      SENDER_JOB_SORT,
    );
    // Within the same status bucket, jobs with open bids float first.
    return [...sorted].sort((a, b) => {
      const bucketDiff =
        SENDER_JOB_SORT[senderJobBucket(a)] - SENDER_JOB_SORT[senderJobBucket(b)];
      if (bucketDiff !== 0) return bucketDiff;
      const aBids = a.openProposalCount ?? 0;
      const bBids = b.openProposalCount ?? 0;
      if (aBids > 0 !== bBids > 0) return aBids > 0 ? -1 : 1;
      return bBids - aBids;
    });
  }, [items, searchQuery, statusFilter]);

  const {
    page,
    setPage,
    totalPages,
    pagedItems: pagedFilteredItems,
  } = useClientPagination(filteredItems, 10);

  if (role !== AppRole.SENDER) return <Navigate to="/" replace />;
  if (jobs.isLoading) return <LoadingBlock label={t('jobs.loadingList')} />;

  const jobCard = (j: JobSummary) => {
    const bucket = senderJobBucket(j);
    const lifecycle = resolveSenderJobLifecycleDisplay(j, {
      isSenderVerified: canPublishLive,
    });
    const created = formatWhen(j.createdAt);
    const completed = formatWhen(j.completedAt);
    const pickup = formatPickupWhen(j.pickupAt);
    const openBids = j.openProposalCount ?? 0;
    const hasOpenBids = openBids > 0;
    const accentTone = lifecycle.isPendingPayment
      ? 'warn'
      : lifecycle.isPaidAndLocked
        ? 'ok'
        : SENDER_JOB_TONE[bucket];
    return (
      <Link
        to={`/jobs/${j.id}`}
        className={cn(
          'block h-full rounded-clox-md border p-4 shadow-clox-1 transition hover:border-clox-orange',
          statusAccentClass(accentTone),
          hasOpenBids && 'ring-1 ring-[var(--status-warn)]/50',
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-semibold text-clox-ink">
              {j.title ?? j.refCode ?? j.id.slice(0, 8)}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-clox-faint">
              <RefCodeBadge code={j.refCode} fallbackId={j.id} />
              <span className="font-sans">
                {formatEnumLabel(j.pricingModel)}
                {j.minVehicleClass ? ` · min ${formatEnumLabel(j.minVehicleClass)}` : ''}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <StatusPill tone={lifecycle.tone}>
              {t(lifecycle.labelKey, { defaultValue: lifecycle.defaultLabel })}
            </StatusPill>
            {hasOpenBids ? (
              <StatusPill tone="warn">
                {t('jobs.bidsWaiting', { count: openBids })}
              </StatusPill>
            ) : bucket === 'bidding' ? (
              <StatusPill tone="neutral">{t('jobs.noBidsYetShort')}</StatusPill>
            ) : null}
          </div>
        </div>
        <p className="mt-2 text-sm text-clox-mute">
          {j.estimate.incGstCents != null
            ? formatDollars(j.estimate.incGstCents)
            : t('dash')}
        </p>
        <div className="mt-2 space-y-0.5 text-[11px] text-clox-faint">
          {pickup ? (
            <p>{t('jobs.pickupAtLine', { when: pickup })}</p>
          ) : null}
          {created ? (
            <p>{t('jobs.createdAt', { when: created })}</p>
          ) : null}
          {completed ? (
            <p>{t('jobs.completedAt', { when: completed })}</p>
          ) : null}
        </div>
        {(() => {
          const repeatAction = canRepeatOrRepostJob(j.status);
          const isInTransit = j.status === 'IN_TRANSIT';
          const canTrack = Boolean(
            isInTransit || j.assignment?.paidAndConfirmed || j.trip?.id,
          );
          if (!repeatAction && !canTrack) return null;
          return (
            <div className="mt-2.5 flex flex-wrap items-center justify-end gap-3 border-t border-clox-border-soft pt-2">
              {canTrack ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    navigate(`/jobs/${j.id}/track`);
                  }}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-clox-sm px-2.5 py-1 text-xs font-semibold transition',
                    isInTransit
                      ? 'bg-clox-orange text-white hover:bg-clox-orange-hover'
                      : 'border border-clox-border bg-clox-surface-alt text-clox-ink hover:border-clox-orange hover:text-clox-orange',
                  )}
                >
                  {isInTransit ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-300 animate-pulse" aria-hidden />
                  ) : null}
                  {isInTransit
                    ? t('jobs.trackLiveCta', { defaultValue: 'Track live →' })
                    : t('jobs.trackShort', { defaultValue: 'Track →' })}
                </button>
              ) : null}
              {repeatAction ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    navigate(`/jobs/new?cloneFrom=${j.id}`);
                  }}
                  className="text-xs font-semibold text-clox-orange hover:underline"
                >
                  {repeatAction === 'book_again'
                    ? t('jobs.bookAgain', { defaultValue: 'Book again' })
                    : t('jobs.repostJob', { defaultValue: 'Repost job' })}
                </button>
              ) : null}
            </div>
          );
        })()}
      </Link>
    );
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-clox-ink">{t('jobs.listTitle')}</h1>
          <p className="mt-1 text-sm text-clox-mute">{t('jobs.listSubtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ViewModeToggle value={viewMode} onChange={setViewMode} className="hidden sm:inline-flex" />
          <Link to="/jobs/new" className="clox-btn clox-btn-cta">
            {t('jobs.newJob')}
          </Link>
        </div>
      </div>
      {jobs.isError ? (
        <Notice tone="error" className="mt-4">
          {getErrorDetail(jobs.error)}
        </Notice>
      ) : null}
      {senderOnboarding.data && !canPublishLive ? (
        <Notice tone="info" className="mt-4">
          {t('jobs.draftFirstBanner', {
            defaultValue:
              'You can draft jobs now. Live marketplace publish needs Ops verification and a complete invoice profile.',
          })}{' '}
          <Link
            to="/sender/onboarding"
            className="font-semibold text-clox-orange hover:underline"
          >
            {t('jobs.continueVerification', { defaultValue: 'Continue verification' })}
          </Link>
        </Notice>
      ) : null}

      <div className="mt-4 sm:hidden">
        <ViewModeToggle value={viewMode} onChange={setViewMode} />
      </div>

      {items.length > 0 ? (
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <StatusFilterChips
            options={SENDER_JOB_FILTERS}
            value={statusFilter}
            counts={filterCounts}
            onChange={setStatusFilter}
            getLabel={(key) => t(`jobs.filter.${key}`)}
            aria-label={t('jobs.filterLabel')}
          />
          <div className="w-full sm:w-64">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              aria-label={t('jobs.searchLabel', { defaultValue: 'Search jobs' })}
              placeholder={t('jobs.searchPlaceholder', {
                defaultValue: 'Search suburb, title, or ID…',
              })}
              className="clox-field-control py-1.5 text-xs"
            />
          </div>
        </div>
      ) : null}

      {items.length === 0 ? (
        <div className="mt-6">
          <EmptyBlock title={t('jobs.emptyTitle')} description={t('jobs.emptyHint')} />
        </div>
      ) : filteredItems.length === 0 ? (
        <p className="mt-6 text-sm text-clox-faint">{t('jobs.emptyFilter')}</p>
      ) : viewMode === 'grid' ? (
        <>
          <DataCardList
            className="mt-6"
            items={pagedFilteredItems}
            getKey={(j) => j.id}
            mode="grid"
            renderItem={jobCard}
          />
          <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} />
        </>
      ) : (
        <>
          <ResponsiveDataView
            className="mt-6"
            cards={
              <DataCardList
                items={pagedFilteredItems}
                getKey={(j) => j.id}
                mode="list"
                renderItem={jobCard}
              />
            }
            table={
              <DataTable
                minWidthClassName="min-w-[56rem]"
                headers={[
                  t('jobs.colTitle'),
                  t('jobs.colStatus'),
                  t('jobs.colPricing'),
                  t('jobs.colClass'),
                  t('jobs.colEstimate'),
                  t('jobs.colBids'),
                  t('jobs.colCreated'),
                  t('jobs.colCompleted'),
                  t('jobs.colActions', { defaultValue: 'Actions' }),
                ]}
              >
                {pagedFilteredItems.map((j) => {
                  const openBids = j.openProposalCount ?? 0;
                  const hasOpenBids = openBids > 0;
                  const bucket = senderJobBucket(j);
                  const lifecycle = resolveSenderJobLifecycleDisplay(j, {
      isSenderVerified: canPublishLive,
    });
                  const accentTone = lifecycle.isPendingPayment
                    ? 'warn'
                    : lifecycle.isPaidAndLocked
                      ? 'ok'
                      : SENDER_JOB_TONE[bucket];
                  return (
                    <tr
                      key={j.id}
                      className={cn(
                        'border-t border-clox-border-soft hover:bg-clox-surface-alt/60',
                        statusAccentClass(accentTone),
                        hasOpenBids &&
                          'bg-[color-mix(in_srgb,var(--status-warn-bg)_35%,transparent)]',
                      )}
                    >
                      <td className="px-4 py-3">
                        <Link
                          to={`/jobs/${j.id}`}
                          className="font-medium text-clox-ink hover:text-clox-orange"
                        >
                          {j.title ?? j.refCode ?? j.id.slice(0, 8)}
                        </Link>
                        <div className="mt-1">
                          <RefCodeBadge code={j.refCode} fallbackId={j.id} />
                        </div>
                        {formatPickupWhen(j.pickupAt) ? (
                          <p className="mt-0.5 text-[11px] text-clox-mute">
                            {t('jobs.pickupAtLine', {
                              when: formatPickupWhen(j.pickupAt),
                            })}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill tone={lifecycle.tone}>
                          {t(lifecycle.labelKey, { defaultValue: lifecycle.defaultLabel })}
                        </StatusPill>
                      </td>
                      <td className="px-4 py-3 text-clox-mute">
                        {formatEnumLabel(j.pricingModel)}
                      </td>
                      <td className="px-4 py-3 text-xs text-clox-ink">
                        {j.minVehicleClass ? formatEnumLabel(j.minVehicleClass) : t('dash')}
                      </td>
                      <td className="px-4 py-3 text-clox-mute">
                        {j.estimate.incGstCents != null ? (
                          <span className="whitespace-nowrap">
                            {formatDollars(j.estimate.incGstCents)}{' '}
                            <span className="text-[11px] text-clox-faint">
                              {j.estimate.exGstCents != null &&
                              j.estimate.incGstCents === j.estimate.exGstCents
                                ? '(no GST)'
                                : 'inc GST'}
                            </span>
                          </span>
                        ) : (
                          t('dash')
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {hasOpenBids ? (
                          <StatusPill tone="warn">
                            {t('jobs.bidsWaiting', { count: openBids })}
                          </StatusPill>
                        ) : bucket === 'bidding' ? (
                          <span className="text-xs text-clox-faint">
                            {t('jobs.noBidsYetShort')}
                          </span>
                        ) : (
                          <span className="text-xs text-clox-faint">{t('dash')}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-clox-mute">
                        {formatWhen(j.createdAt) ?? t('dash')}
                      </td>
                      <td className="px-4 py-3 text-xs text-clox-mute">
                        {formatWhen(j.completedAt) ?? t('dash')}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {(() => {
                          const repeatAction = canRepeatOrRepostJob(j.status);
                          const isInTransit = j.status === 'IN_TRANSIT';
                          const canTrack = Boolean(
                            isInTransit || j.assignment?.paidAndConfirmed || j.trip?.id,
                          );
                          if (!repeatAction && !canTrack) {
                            return <span className="text-clox-faint">{t('dash')}</span>;
                          }
                          return (
                            <div className="flex flex-wrap items-center gap-2">
                              {canTrack ? (
                                <Link
                                  to={`/jobs/${j.id}/track`}
                                  className={cn(
                                    'inline-flex items-center gap-1.5 rounded-clox-sm px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition',
                                    isInTransit
                                      ? 'bg-clox-orange text-white hover:bg-clox-orange-hover'
                                      : 'border border-clox-border bg-clox-surface-alt text-clox-ink hover:border-clox-orange hover:text-clox-orange',
                                  )}
                                >
                                  {isInTransit ? (
                                    <span
                                      className="h-1.5 w-1.5 rounded-full bg-emerald-300 animate-pulse"
                                      aria-hidden
                                    />
                                  ) : null}
                                  {isInTransit
                                    ? t('jobs.trackLiveCta', { defaultValue: 'Track live →' })
                                    : t('jobs.trackShort', { defaultValue: 'Track →' })}
                                </Link>
                              ) : null}
                              {repeatAction ? (
                                <Link
                                  to={`/jobs/new?cloneFrom=${j.id}`}
                                  className="font-semibold text-clox-orange whitespace-nowrap hover:underline"
                                >
                                  {repeatAction === 'book_again'
                                    ? t('jobs.bookAgain', { defaultValue: 'Book again' })
                                    : t('jobs.repostJob', { defaultValue: 'Repost job' })}
                                </Link>
                              ) : null}
                            </div>
                          );
                        })()}
                      </td>
                    </tr>
                  );
                })}
              </DataTable>
            }
          />
          <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}

