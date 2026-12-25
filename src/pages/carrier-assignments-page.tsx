import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router-dom';
import { LoadingBlock } from '@/components/status-blocks';
import {
  Button,
  DataCard,
  DataCardList,
  Notice,
  PaginationBar,
  Select,
  StatusFilterChips,
  StatusPill,
  ViewModeToggle,
  useClientPagination,
  useDataViewMode,
  useToast,
} from '@/components/ui';
import {
  downloadBlob,
  fetchTripDocumentBlob,
  getCarrierAssignments,
  getErrorDetail,
  getTripPod,
  getVehicleClassesMeta,
  listCarrierDrivers,
  listCarrierExceptions,
  listCarrierVehicles,
  reassignCarrierAssignment,
  type CarrierAssignment,
} from '@/lib/api';
import type { SurchargeRow } from '@/lib/api/surcharges';
import type { TripDocumentKind } from '@/lib/api/trips';
import { cn } from '@/lib/cn';
import { formatDollars } from '@/lib/currency';
import { formatDateTime } from '@/lib/datetime';
import { driverScopeShortLabel } from '@/lib/driver-scope';
import { inductionStatusLabel, inductionStatusTone } from '@/lib/site-induction';
import {
  carrierDriverSelectLabel,
  carrierVehicleSelectLabel,
} from '@/lib/fleet-select-labels';
import { isPodAwaitingDriverExit } from '@/lib/pod-phase';
import {
  countByBucket,
  filterAndSortByBucket,
  statusAccentClass,
  type ListStatusTone,
} from '@/lib/status-list';
import { formatEnumLabel, formatVehicleClassLabel } from '@/lib/status-tone';
import { isVehicleClassAdequate } from '@/lib/validation';
import { AppRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';

type AssignmentBucket = 'awaiting_payment' | 'open' | 'completed' | 'cancelled';
type AssignmentFilter = 'all' | AssignmentBucket;

const ASSIGNMENT_FILTERS = [
  'all',
  'open',
  'awaiting_payment',
  'completed',
  'cancelled',
] as const satisfies readonly AssignmentFilter[];

const ASSIGNMENT_SORT: Record<AssignmentBucket, number> = {
  awaiting_payment: 0,
  open: 1,
  completed: 2,
  cancelled: 3,
};

const ASSIGNMENT_TONE: Record<AssignmentBucket, ListStatusTone> = {
  awaiting_payment: 'warn',
  open: 'info',
  completed: 'ok',
  cancelled: 'danger',
};

function assignmentBucket(a: CarrierAssignment): AssignmentBucket {
  const tripStatus = a.trip?.status;
  if (
    a.status === 'CANCELLED' ||
    tripStatus === 'CANCELLED' ||
    a.job.status === 'CANCELLED'
  ) {
    return 'cancelled';
  }
  if (
    a.status === 'COMPLETED' ||
    tripStatus === 'COMPLETED' ||
    a.job.status === 'COMPLETED'
  ) {
    return 'completed';
  }
  if (a.status === 'PENDING' || !a.paidAndConfirmed) {
    return 'awaiting_payment';
  }
  return 'open';
}

function ExceptionBadge({ exc }: { exc: SurchargeRow }) {
  const { t } = useTranslation('common');
  const label = exc.kind === 'WAITING' ? t('surcharges.kindWaiting') : t('surcharges.kindMass');
  const isPending = exc.status === 'PENDING_PAYMENT';
  return (
    <StatusPill tone={isPending ? 'warn' : 'neutral'}>
      {label} {formatDollars(exc.amountIncGstCents)}
    </StatusPill>
  );
}

function AssignmentPodPanel({ tripId }: { tripId: string }) {
  const { t } = useTranslation('common');
  const toast = useToast();
  const pod = useQuery({
    queryKey: ['trips', 'pod', tripId],
    queryFn: () => getTripPod(tripId),
    staleTime: 30_000,
  });

  const downloadDoc = useMutation({
    mutationFn: async (kind: TripDocumentKind) => {
      const blob = await fetchTripDocumentBlob(tripId, kind);
      const names: Record<TripDocumentKind, string> = {
        pod: `CLOX-pod-${tripId.slice(0, 8)}.pdf`,
        'tax-invoice': `CLOX-tax-invoice-${tripId.slice(0, 8)}.pdf`,
        'run-sheet': `CLOX-run-sheet-${tripId.slice(0, 8)}.pdf`,
        ewd: `CLOX-ewd-${tripId.slice(0, 8)}.pdf`,
      };
      downloadBlob(blob, names[kind]);
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const shellClass =
    'mt-auto min-w-0 rounded-clox-md border border-clox-border bg-clox-canvas/40 px-3 py-2';

  if (pod.isLoading) {
    return (
      <div className={shellClass} aria-busy="true">
        <p className="text-xs font-semibold text-clox-ink">{t('trips.podPanelTitle')}</p>
        <p className="mt-1 text-xs text-clox-faint">{t('loading')}</p>
      </div>
    );
  }

  if (pod.isError || !pod.data) return null;

  const drop = pod.data.dropoffs[0];
  const awaitingExit = isPodAwaitingDriverExit({
    tripStatus: pod.data.tripStatus,
    dropoffs: pod.data.dropoffs,
  });
  const docButtons: Array<{ kind: TripDocumentKind; label: string; ready: boolean }> = [
    {
      kind: 'pod',
      label: t('trips.downloadPod'),
      ready: Boolean(pod.data.podStorageKey),
    },
    {
      kind: 'run-sheet',
      label: t('trips.downloadRunSheet'),
      ready: Boolean(pod.data.runSheetStorageKey),
    },
    {
      kind: 'ewd',
      label: t('trips.downloadEwd', { defaultValue: 'Trip EWD' }),
      ready: Boolean(pod.data.ewdStorageKey),
    },
  ];
  const readyDocs = docButtons.filter((d) => d.ready);
  if (!drop && readyDocs.length === 0 && !awaitingExit) return null;

  return (
    <div className={shellClass}>
      <p className="text-xs font-semibold text-clox-ink">{t('trips.podPanelTitle')}</p>
      {awaitingExit ? (
        <div className="mt-1.5 space-y-1">
          <StatusPill tone="info">{t('assignments.podAwaitingExitPill')}</StatusPill>
          <p className="break-words text-xs text-clox-mute">
            {t('assignments.podAwaitingExitHint')}
          </p>
        </div>
      ) : null}
      {drop ? (
        <p className="mt-0.5 break-words text-xs text-clox-mute">
          {t('trips.podStatusLine', { status: formatEnumLabel(drop.podStatus) })}
          {drop.signerName ? ` · ${drop.signerName}` : ''}
        </p>
      ) : null}
      {readyDocs.length > 0 ? (
        <div className="mt-2 grid min-w-0 grid-cols-2 gap-1.5">
          {readyDocs.map((doc) => (
            <Button
              key={doc.kind}
              type="button"
              size="sm"
              variant="secondary"
              className="min-w-0 justify-center whitespace-normal px-2 text-center text-[11px] leading-snug"
              disabled={downloadDoc.isPending}
              onClick={() => downloadDoc.mutate(doc.kind)}
            >
              {doc.label}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function CarrierAssignmentsPage() {
  const { t } = useTranslation('common');
  const toast = useToast();
  const queryClient = useQueryClient();
  const role = useAuthStore((s) => s.role);
  const [viewMode, setViewMode] = useDataViewMode('assignments', 'list');
  const [statusFilter, setStatusFilter] = useState<AssignmentFilter>('open');
  const [reassignTarget, setReassignTarget] = useState<CarrierAssignment | null>(null);
  const [vehicleId, setVehicleId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');

  const list = useQuery({
    queryKey: ['payments', 'assignments'],
    queryFn: () => getCarrierAssignments(),
    enabled: role === AppRole.TRANSPORT_COMPANY,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 10_000,
  });

  const exceptions = useQuery({
    queryKey: ['payments', 'exceptions'],
    queryFn: () => listCarrierExceptions(),
    enabled: role === AppRole.TRANSPORT_COMPANY,
  });

  /** Prefetch so reassign dialog already has full ACTIVE fleet/driver lists. */
  const vehiclesQuery = useQuery({
    queryKey: ['carrier', 'vehicles'],
    queryFn: ({ signal }) => listCarrierVehicles({ signal }),
    enabled: role === AppRole.TRANSPORT_COMPANY,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });

  const driversQuery = useQuery({
    queryKey: ['carrier', 'drivers'],
    queryFn: ({ signal }) => listCarrierDrivers({ signal }),
    enabled: role === AppRole.TRANSPORT_COMPANY,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });

  const vehicleClassesMeta = useQuery({
    queryKey: ['jobs', 'meta', 'vehicle-classes'],
    queryFn: () => getVehicleClassesMeta(),
    enabled: role === AppRole.TRANSPORT_COMPANY,
    staleTime: 60_000,
  });
  const dynamicRanks = vehicleClassesMeta.data?.ranks;

  const reassignMutation = useMutation({
    mutationFn: () =>
      reassignCarrierAssignment(reassignTarget!.id, {
        vehicleId,
        driverId,
        reason: reason.trim(),
        note: note.trim() || undefined,
      }),
    onSuccess: async (result) => {
      setReassignTarget(null);
      setVehicleId('');
      setDriverId('');
      setReason('');
      setNote('');
      toast.success(
        result.safetyReset
          ? t('assignments.reassignSuccessSafetyReset')
          : t('assignments.reassignSuccess'),
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['payments', 'assignments'] }),
        queryClient.invalidateQueries({ queryKey: ['carrier', 'vehicles'] }),
        queryClient.invalidateQueries({ queryKey: ['carrier', 'drivers'] }),
      ]);
    },
  });

  const items = list.data ?? [];
  const filterCounts = countByBucket(items, assignmentBucket, ASSIGNMENT_FILTERS);
  const filteredItems = filterAndSortByBucket(
    items,
    assignmentBucket,
    statusFilter,
    ASSIGNMENT_SORT,
  );
  const {
    page,
    setPage,
    totalPages,
    pagedItems: pagedFilteredItems,
  } = useClientPagination(filteredItems, 10);

  if (role !== AppRole.TRANSPORT_COMPANY) return <Navigate to="/" replace />;
  if (list.isLoading) return <LoadingBlock label={t('assignments.loading')} />;

  const exceptionsByJob = (exceptions.data ?? []).reduce<Record<string, SurchargeRow[]>>(
    (acc, exc) => {
      const key = exc.jobId ?? exc.job?.id;
      if (!key) return acc;
      if (!acc[key]) acc[key] = [];
      acc[key].push(exc);
      return acc;
    },
    {},
  );
  const activeVehicles = (vehiclesQuery.data?.items ?? []).filter((v) => v.status === 'ACTIVE');
  const activeDrivers = (driversQuery.data?.items ?? []).filter((d) => d.status === 'ACTIVE');
  /** Keep current assignment assets visible (and labeled) even before list load / if not ACTIVE. */
  const vehicleOptions: Array<{
    id: string;
    registration: string | null;
    label: string | null;
    vehicleClass: string | null;
  }> = (() => {
    const byId = new Map(
      activeVehicles.map((v) => [
        v.id,
        {
          id: v.id,
          registration: v.registration,
          label: v.label,
          vehicleClass: v.vehicleClass,
        },
      ]),
    );
    const current = reassignTarget?.vehicle;
    if (current && !byId.has(current.id)) {
      byId.set(current.id, {
        id: current.id,
        registration: current.registration,
        label: null,
        vehicleClass: current.vehicleClass,
      });
    }
    return [...byId.values()];
  })();
  const driverOptions: Array<{
    id: string;
    licenceClass: string | null;
    user: { name: string | null; email: string | null };
  }> = (() => {
    const byId = new Map(
      activeDrivers.map((d) => [
        d.id,
        {
          id: d.id,
          licenceClass: d.licenceClass,
          user: { name: d.user.name, email: d.user.email },
        },
      ]),
    );
    const current = reassignTarget?.driver;
    if (current && !byId.has(current.id)) {
      byId.set(current.id, {
        id: current.id,
        licenceClass: null,
        user: { name: current.user.name, email: current.user.email },
      });
    }
    return [...byId.values()];
  })();
  const fleetListsLoading = vehiclesQuery.isLoading || driversQuery.isLoading;
  const fleetListsError = vehiclesQuery.isError || driversQuery.isError;
  const selectedVehicleOk =
    !reassignTarget ||
    !vehicleId ||
    isVehicleClassAdequate(
      vehicleOptions.find((v) => v.id === vehicleId)?.vehicleClass,
      reassignTarget.job.minVehicleClass,
      dynamicRanks,
    );

  const openReassign = (a: CarrierAssignment) => {
    setReassignTarget(a);
    setVehicleId(a.vehicle?.id ?? '');
    setDriverId(a.driver?.id ?? '');
    setReason('');
    setNote('');
    reassignMutation.reset();
  };

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-clox-ink">{t('assignments.title')}</h1>
          <p className="mt-2 text-sm text-clox-mute">{t('assignments.subtitle')}</p>
        </div>
        {items.length > 0 ? <ViewModeToggle value={viewMode} onChange={setViewMode} /> : null}
      </div>
      {list.isError ? (
        <Notice tone="error" className="mt-4">
          {getErrorDetail(list.error)}
        </Notice>
      ) : null}

      {items.length === 0 ? (
        <p className="mt-6 text-sm text-clox-faint">{t('assignments.empty')}</p>
      ) : (
        <>
          <StatusFilterChips
            className="mt-4"
            options={ASSIGNMENT_FILTERS}
            value={statusFilter}
            counts={filterCounts}
            onChange={setStatusFilter}
            getLabel={(key) => t(`assignments.filter.${key}`)}
            aria-label={t('assignments.filterLabel')}
          />

          {filteredItems.length === 0 ? (
            <p className="mt-6 text-sm text-clox-faint">{t('assignments.emptyFilter')}</p>
          ) : (
            <>
              <DataCardList
                className="mt-6"
                items={pagedFilteredItems}
                getKey={(a) => a.id}
                mode={viewMode}
                renderItem={(a) => {
                  const bucket = assignmentBucket(a);
                  const tone = ASSIGNMENT_TONE[bucket];
                  const jobExceptions = exceptionsByJob[a.job.id] ?? [];
                  return (
                    <DataCard
                      className={cn(
                        'flex h-full min-w-0 flex-col gap-2',
                        statusAccentClass(tone),
                      )}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="min-w-0 break-words font-semibold text-clox-ink">
                            {a.job.title ?? a.job.id.slice(0, 8)}
                          </p>
                          <StatusPill tone={tone}>
                            {t(`assignments.bucket.${bucket}`)}
                          </StatusPill>
                        </div>
                        <p className="mt-1 break-words font-mono text-xs text-clox-mute">
                          {formatEnumLabel(a.status)}
                          {a.paidAndConfirmed
                            ? ` · ${t('assignments.paidAndConfirmed')}`
                            : ` · ${t('assignments.awaitingPayment')}`}
                          {a.netToCarrierCents != null
                            ? ` · ${t('assignments.fareNet', {
                                amount: formatDollars(a.netToCarrierCents),
                                defaultValue: 'Your payout {{amount}}',
                              })}`
                            : null}
                          {a.tripBlockedUntilPaid
                            ? ` · ${t('assignments.tripBlocked')}`
                            : ` · ${t('assignments.tripGateOpen')}`}
                        </p>
                        <p className="mt-2 break-words text-xs text-clox-mute">
                          {t('assignments.assetLine', {
                            vehicle:
                              a.vehicle?.registration ??
                              a.vehicle?.id?.slice(0, 8) ??
                              t('dash'),
                            driver: a.driver?.user.name ?? a.driver?.user.email ?? t('dash'),
                            trip: a.trip?.status
                              ? t(`tripStatuses.${a.trip.status}`, {
                                  defaultValue: formatEnumLabel(a.trip.status),
                                })
                              : t('dash'),
                          })}
                        </p>
                        {a.induction ? (
                          <div className="mt-2 rounded-clox-sm border border-clox-border bg-clox-surface-alt p-2.5 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-clox-ink">
                                {t('jobs.induction.driverCardTitle', {
                                  defaultValue: 'Site Induction',
                                })}
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <StatusPill tone={inductionStatusTone(a.induction.status)}>
                                  {inductionStatusLabel(t, a.induction.status)}
                                </StatusPill>
                                {a.induction.status === 'COMPLETED' ? (
                                  <span className="text-[11px] font-medium text-clox-mute">
                                    {t('jobs.induction.declaredByDriver', {
                                      defaultValue: 'Declared by driver',
                                    })}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                            {a.induction.status !== 'COMPLETED' && a.induction.deadlineAt ? (
                              <p className="mt-1 text-clox-mute">
                                {t('jobs.induction.carrierAwardNotice', {
                                  deadline: formatDateTime(a.induction.deadlineAt),
                                  defaultValue:
                                    'Assign a driver to complete the induction by {{deadline}}.',
                                })}
                              </p>
                            ) : null}
                            {a.induction.notes ? (
                              <p className="mt-1 text-clox-mute">{a.induction.notes}</p>
                            ) : null}
                            <div className="mt-1.5 flex flex-wrap items-center gap-2">
                              {a.induction.url ? (
                                <a
                                  href={a.induction.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-semibold text-clox-orange hover:underline"
                                >
                                  {t('jobs.induction.openLink', {
                                    defaultValue: 'Open induction link ↗',
                                  })}
                                </a>
                              ) : a.induction.status !== 'COMPLETED' ? (
                                <span className="text-clox-mute">
                                  {t('jobs.induction.carrierNoLinkYet', {
                                    defaultValue:
                                      'No online link provided yet — driver can complete gatehouse induction or wait for sender link.',
                                  })}
                                </span>
                              ) : null}
                              {a.induction.reference ? (
                                <span className="font-mono text-[11px] text-clox-mute">
                                  {t('jobs.induction.refPrefix', { defaultValue: 'Ref:' })}{' '}
                                  {a.induction.reference}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        ) : null}
                        {a.trip?.status === 'AT_DROPOFF' ? (
                          <p className="mt-1 text-xs text-clox-faint">
                            {t('assignments.tripAtDropoffHint')}
                          </p>
                        ) : null}
                        {jobExceptions.length > 0 ? (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {jobExceptions.map((exc) => (
                              <ExceptionBadge key={exc.id} exc={exc} />
                            ))}
                          </div>
                        ) : null}
                        {a.canReassign ? (
                          <div className="mt-3">
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => openReassign(a)}
                            >
                              {t('assignments.reassign')}
                            </Button>
                          </div>
                        ) : a.openTripExceptionId ? (
                          <div className="mt-3 space-y-2">
                            <p className="text-xs text-clox-mute">
                              {t('assignments.reassignBlockedByException')}
                            </p>
                            <Link
                              to={`/carrier/exceptions/${a.openTripExceptionId}`}
                              className="inline-flex text-sm font-medium text-clox-ink underline underline-offset-2"
                            >
                              {t('assignments.reassignViaException')}
                            </Link>
                          </div>
                        ) : a.status === 'LOCKED' &&
                          (a.trip?.status === 'AT_PICKUP' ||
                            a.trip?.status === 'IN_TRANSIT' ||
                            a.trip?.status === 'AT_DROPOFF') ? (
                          <p className="mt-2 text-xs text-clox-faint">
                            {t('assignments.reassignLockedOnRouteHint', {
                              defaultValue:
                                'Driver is already at pickup/drop-off or in transit — direct crew swap is locked. Open a Trip Exception if a handover is needed.',
                            })}
                          </p>
                        ) : null}
                      </div>
                      {a.trip?.id ? <AssignmentPodPanel tripId={a.trip.id} /> : null}
                    </DataCard>
                  );
                }}
              />
              <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} />
            </>
          )}
        </>
      )}

      {(exceptions.data ?? []).length > 0 ? (
        <section className="mt-8">
          <h2 className="font-display text-lg font-semibold">{t('assignments.exceptionsTitle')}</h2>
          <p className="mt-1 text-sm text-clox-mute">{t('assignments.exceptionsSubtitle')}</p>
          <DataCardList
            className="mt-4"
            items={exceptions.data ?? []}
            getKey={(exc) => exc.id}
            mode="list"
            renderItem={(exc) => (
              <DataCard className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <span className="text-sm font-medium text-clox-ink">
                    {exc.kind === 'WAITING' ? t('surcharges.kindWaiting') : t('surcharges.kindMass')}
                  </span>
                  <span className="ml-2 break-all font-mono text-xs text-clox-mute">
                    {formatDollars(exc.amountIncGstCents)} · {formatEnumLabel(exc.status)}
                  </span>
                </div>
                <span className="text-xs text-clox-faint">
                  {exc.job?.title ?? (exc.jobId ?? exc.job?.id ?? '').slice(0, 8)}
                </span>
              </DataCard>
            )}
          />
        </section>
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
              {t('assignments.reassignTitle')}
            </h2>
            <p className="mt-2 text-sm text-clox-mute">
              {t('assignments.reassignBody', {
                job: reassignTarget.job.title ?? reassignTarget.job.id.slice(0, 8),
              })}
            </p>
            <p className="mt-1 text-xs text-clox-faint">
              {t('market.minClassLine', {
                minClass: formatVehicleClassLabel(
                  reassignTarget.job.minVehicleClass,
                  t('dash'),
                ),
              })}
            </p>
            <p className="mt-1 text-xs text-clox-mute">
              {t('assignments.reassignPickHint', {
                vehicles: activeVehicles.length,
                drivers: activeDrivers.length,
              })}
            </p>

            {fleetListsLoading ? (
              <Notice tone="info" className="mt-3">
                {t('assignments.reassignLoadingFleet')}
              </Notice>
            ) : null}
            {fleetListsError ? (
              <Notice tone="error" className="mt-3">
                {getErrorDetail(vehiclesQuery.error ?? driversQuery.error)}
              </Notice>
            ) : null}

            <Select
              className="mt-4"
              label={t('market.assignVehicle')}
              required
              value={vehicleId}
              disabled={fleetListsLoading}
              onChange={(event) => setVehicleId(event.target.value)}
            >
              <option value="">{t('market.selectVehicle')}</option>
              {vehicleOptions.map((v) => {
                const ok = isVehicleClassAdequate(
                  v.vehicleClass,
                  reassignTarget.job.minVehicleClass,
                  dynamicRanks,
                );
                return (
                  <option key={v.id} value={v.id} disabled={!ok}>
                    {carrierVehicleSelectLabel(v, t('dash'))}
                    {ok ? '' : ` · ${t('market.notEligible')}`}
                  </option>
                );
              })}
            </Select>

            <Select
              className="mt-3"
              label={t('market.assignDriver')}
              required
              value={driverId}
              disabled={fleetListsLoading}
              onChange={(event) => setDriverId(event.target.value)}
            >
              <option value="">{t('market.selectDriver')}</option>
              {driverOptions.map((d) => (
                <option key={d.id} value={d.id}>
                  {carrierDriverSelectLabel(d)}
                  {'operatingScope' in d && typeof d.operatingScope === 'string'
                    ? ` · ${driverScopeShortLabel(t, d.operatingScope)}`
                    : ''}
                </option>
              ))}
            </Select>

            {!fleetListsLoading && activeVehicles.length === 0 ? (
              <Notice tone="warn" className="mt-3">
                {t('assignments.reassignNoActiveVehicles')}
              </Notice>
            ) : null}
            {!fleetListsLoading && activeDrivers.length === 0 ? (
              <Notice tone="warn" className="mt-3">
                {t('assignments.reassignNoActiveDrivers')}
              </Notice>
            ) : null}

            {!selectedVehicleOk ? (
              <Notice tone="warn" className="mt-3">
                {t('market.errorVehicleUndersize')}
              </Notice>
            ) : null}

            {(() => {
              const selVeh = vehicleOptions.find((v) => v.id === vehicleId);
              const selDrv = driverOptions.find((d) => d.id === driverId);
              if (!selVeh?.vehicleClass || !selDrv) return null;
              const drvLic = ('licenceClass' in selDrv ? selDrv.licenceClass : null)?.toUpperCase();
              const LIC_RANK: Record<string, number> = { C: 1, LR: 2, MR: 3, HR: 4, HC: 5, MC: 6 };
              const VEH_MIN_LIC: Record<string, string> = {
                CAR: 'C', UTE: 'C', VAN: 'C', VAN_SWB: 'C', VAN_MWB: 'C',
                LIGHT_RIGID: 'LR', RIGID_LR: 'LR', RIGID_4T: 'LR',
                MEDIUM_RIGID: 'MR', RIGID_MR: 'MR', RIGID_8T: 'MR',
                HEAVY_RIGID: 'HR', RIGID_HR: 'HR', RIGID_12T: 'HR',
                SEMI_TRAILER: 'HC', SEMI: 'HC', HC: 'HC',
                B_DOUBLE: 'MC', BDOUBLE: 'MC', ROAD_TRAIN: 'MC', MC: 'MC',
              };
              const reqLic = VEH_MIN_LIC[selVeh.vehicleClass.toUpperCase()];
              if (!reqLic || !drvLic) return null;
              if ((LIC_RANK[drvLic] ?? 0) < (LIC_RANK[reqLic] ?? 0)) {
                return (
                  <Notice tone="warn" className="mt-3">
                    {t('assignments.reassignDriverLicenceWarn', {
                      driverLic: drvLic,
                      requiredLic: reqLic,
                      defaultValue: `Selected driver holds a ${drvLic} licence, but this vehicle requires at least ${reqLic}. Choose a qualified driver.`,
                    })}
                  </Notice>
                );
              }
              return null;
            })()}

            <label className="mt-4 block">
              <span className="mb-1.5 block text-[12.5px] font-semibold text-clox-ink">
                {t('assignments.reassignReason')}
              </span>
              <textarea
                className="clox-field-control min-h-[4.5rem]"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder={t('assignments.reassignReasonPlaceholder')}
                maxLength={500}
              />
            </label>
            <label className="mt-3 block">
              <span className="mb-1.5 block text-[12.5px] font-semibold text-clox-ink">
                {t('fleet.noteLabel')}
              </span>
              <textarea
                className="clox-field-control min-h-[3.5rem]"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder={t('fleet.notePlaceholder')}
                maxLength={2000}
              />
            </label>

            <Notice tone="info" className="mt-3">
              {t('assignments.reassignSafetyHint')}
            </Notice>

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
                disabled={
                  reassignMutation.isPending ||
                  fleetListsLoading ||
                  fleetListsError ||
                  !vehicleId ||
                  !driverId ||
                  reason.trim().length < 3 ||
                  !selectedVehicleOk ||
                  (vehicleId === reassignTarget.vehicle?.id &&
                    driverId === reassignTarget.driver?.id)
                }
                onClick={() => reassignMutation.mutate()}
              >
                {reassignMutation.isPending ? t('loading') : t('assignments.reassignConfirm')}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
