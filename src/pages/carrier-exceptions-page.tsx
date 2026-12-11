import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useParams } from 'react-router-dom';
import { EmptyBlock, LoadingBlock } from '@/components/status-blocks';
import { TranslatedUgc } from '@/components/translated-ugc';
import {
  Button,
  DataCardList,
  Notice,
  PaginationBar,
  RadioCardGroup,
  Select,
  StatusPill,
  dataCardClassName,
  useClientPagination,
  useConfirm,
  useToast,
  type RadioCardOption,
} from '@/components/ui';
import {
  continueTripException,
  escalateTripException,
  getErrorDetail,
  getTripException,
  listCarrierDrivers,
  listCarrierVehicles,
  listExceptionCandidates,
  listTripExceptions,
  openDocumentContent,
  reassignTripException,
  releaseTripException,
  type TripExceptionRow,
} from '@/lib/api';
import {
  carrierDriverSelectLabel,
  carrierVehicleSelectLabel,
} from '@/lib/fleet-select-labels';
import { driverScopeShortLabel } from '@/lib/driver-scope';
import { AppRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';

function exceptionTone(status: string): 'ok' | 'warn' | 'danger' | 'info' | 'neutral' {
  if (status.startsWith('RESOLVED') || status === 'CLOSED') return 'ok';
  if (status === 'ESCALATED') return 'danger';
  if (status === 'AWAITING_SENDER_APPROVAL') return 'info';
  if (status === 'AWAITING_CARRIER' || status === 'OPEN') return 'warn';
  return 'info';
}

type ExceptionResolvePath = 'reassign' | 'continue' | 'escalate' | 'release';

function replacementRequirements(kind: TripExceptionRow['kind']): {
  mustReplaceVehicle: boolean;
  mustReplaceDriver: boolean;
  mustChangeAtLeastOne: boolean;
} {
  switch (kind) {
    case 'VEHICLE_BREAKDOWN':
      return {
        mustReplaceVehicle: true,
        mustReplaceDriver: false,
        mustChangeAtLeastOne: false,
      };
    case 'DRIVER_UNAVAILABLE':
      return {
        mustReplaceVehicle: false,
        mustReplaceDriver: true,
        mustChangeAtLeastOne: false,
      };
    case 'ACCIDENT':
      return {
        mustReplaceVehicle: true,
        mustReplaceDriver: true,
        mustChangeAtLeastOne: false,
      };
    default:
      return {
        mustReplaceVehicle: false,
        mustReplaceDriver: false,
        mustChangeAtLeastOne: true,
      };
  }
}

export function CarrierExceptionsPage() {
  const { t } = useTranslation('common');
  const role = useAuthStore((s) => s.role);
  const list = useQuery({
    queryKey: ['exceptions', 'carrier'],
    queryFn: ({ signal }) => listTripExceptions({ signal }),
    enabled: role === AppRole.TRANSPORT_COMPANY,
  });

  const items = list.data?.items ?? [];
  const {
    page,
    setPage,
    totalPages,
    pagedItems: pagedExceptions,
  } = useClientPagination(items, 10);

  if (role !== AppRole.TRANSPORT_COMPANY) return <Navigate to="/" replace />;
  if (list.isLoading) return <LoadingBlock label={t('exceptions.loading')} />;

  return (
    <div>
      <h1 className="font-display text-2xl font-bold text-clox-ink">{t('exceptions.title')}</h1>
      <p className="mt-2 text-sm text-clox-mute">{t('exceptions.subtitle')}</p>
      {list.isError ? (
        <Notice tone="error" className="mt-4">
          {getErrorDetail(list.error)}
        </Notice>
      ) : null}
      {items.length === 0 ? (
        <div className="mt-6">
          <EmptyBlock title={t('exceptions.emptyTitle')} description={t('exceptions.emptyHint')} />
        </div>
      ) : (
        <>
          <DataCardList
            className="mt-6"
            items={pagedExceptions}
            getKey={(row) => row.id}
            renderItem={(row) => <ExceptionCard row={row} />}
          />
          <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}

function ExceptionCard({ row }: { row: TripExceptionRow }) {
  const { t } = useTranslation('common');
  return (
    <Link to={`/carrier/exceptions/${row.id}`} className={`block h-full ${dataCardClassName}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium text-clox-ink">
            {row.job?.title ?? row.jobId.slice(0, 8)}
          </p>
          <p className="mt-0.5 text-xs text-clox-faint">
            {t(`trips.exceptionKinds.${row.kind}`, { defaultValue: row.kind })} · {row.phase}
          </p>
        </div>
        <StatusPill tone={exceptionTone(row.status)}>{row.status}</StatusPill>
      </div>
      {row.note ? <p className="mt-2 line-clamp-2 text-xs text-clox-mute">{row.note}</p> : null}
      <p className="mt-2 text-xs text-clox-faint">
        {t('exceptions.openedAt', { time: new Date(row.openedAt).toLocaleString() })}
      </p>
    </Link>
  );
}

export function CarrierExceptionDetailPage() {
  const { t } = useTranslation('common');
  const { id = '' } = useParams();
  const role = useAuthStore((s) => s.role);
  const toast = useToast();
  const qc = useQueryClient();
  const [vehicleId, setVehicleId] = useState('');
  const [driverId, setDriverId] = useState('');
  const confirm = useConfirm();
  const [note, setNote] = useState('');
  const [continueNote, setContinueNote] = useState('');
  const [etaNote, setEtaNote] = useState('');
  const [escalateNote, setEscalateNote] = useState('');
  const [releaseNote, setReleaseNote] = useState('');
  const [prefilledSuggested, setPrefilledSuggested] = useState(false);
  const [resolvePath, setResolvePath] = useState<ExceptionResolvePath>('reassign');

  const detail = useQuery({
    queryKey: ['exceptions', id],
    queryFn: () => getTripException(id),
    enabled: role === AppRole.TRANSPORT_COMPANY && Boolean(id),
    refetchInterval: (q) =>
      q.state.data?.status === 'AWAITING_CARRIER' ? 15_000 : false,
  });

  const [slaNowMs, setSlaNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (detail.data?.status !== 'AWAITING_CARRIER') return;
    setSlaNowMs(Date.now());
    const timer = window.setInterval(() => setSlaNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [detail.data?.status, detail.data?.openedAt]);

  const openStatus =
    detail.data?.status === 'OPEN' ||
    detail.data?.status === 'AWAITING_CARRIER' ||
    detail.data?.status === 'REASSIGN_IN_PROGRESS' ||
    detail.data?.status === 'AWAITING_SENDER_APPROVAL' ||
    detail.data?.status === 'ESCALATED';

  const candidates = useQuery({
    queryKey: ['exceptions', id, 'candidates'],
    queryFn: () => listExceptionCandidates(id),
    enabled: role === AppRole.TRANSPORT_COMPANY && Boolean(id) && openStatus,
  });

  const vehicles = useQuery({
    queryKey: ['carrier', 'vehicles'],
    queryFn: ({ signal }) => listCarrierVehicles({ signal }),
    enabled: role === AppRole.TRANSPORT_COMPANY && Boolean(detail.data),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
  const drivers = useQuery({
    queryKey: ['carrier', 'drivers'],
    queryFn: ({ signal }) => listCarrierDrivers({ signal }),
    enabled: role === AppRole.TRANSPORT_COMPANY && Boolean(detail.data),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    if (detail.data?.status === 'AWAITING_SENDER_APPROVAL') {
      setResolvePath('reassign');
    }
  }, [detail.data?.status]);

  useEffect(() => {
    if (prefilledSuggested || !detail.data) return;
    const recommended = candidates.data?.recommended;
    if (recommended) {
      setVehicleId(recommended.vehicleId);
      setDriverId(recommended.driverId);
      setPrefilledSuggested(true);
      return;
    }
    if (candidates.isLoading || candidates.isFetching) return;
    const req = replacementRequirements(detail.data.kind);
    if (!req.mustReplaceVehicle && detail.data.vehicle?.id) {
      setVehicleId(detail.data.vehicle.id);
    }
    if (!req.mustReplaceDriver && detail.data.driver?.id) {
      setDriverId(detail.data.driver.id);
    }
    setPrefilledSuggested(true);
  }, [
    candidates.data,
    candidates.isFetching,
    candidates.isLoading,
    detail.data,
    prefilledSuggested,
  ]);

  async function refreshExceptionQueries() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['exceptions'] }),
      qc.invalidateQueries({ queryKey: ['payments', 'assignments'] }),
      qc.invalidateQueries({ queryKey: ['carrier', 'vehicles'] }),
      qc.invalidateQueries({ queryKey: ['carrier', 'drivers'] }),
      qc.invalidateQueries({ queryKey: ['matching', 'board'] }),
    ]);
  }

  const reassign = useMutation({
    mutationFn: () =>
      reassignTripException(id, {
        vehicleId,
        driverId,
        note: note.trim() || undefined,
      }),
    onSuccess: async () => {
      toast.success(t('exceptions.reassignSuccess'));
      await refreshExceptionQueries();
    },
  });

  const continueMut = useMutation({
    mutationFn: () =>
      continueTripException(id, {
        note: continueNote.trim(),
        etaNote: etaNote.trim() || undefined,
      }),
    onSuccess: async () => {
      toast.success(t('exceptions.continueSuccess'));
      setContinueNote('');
      setEtaNote('');
      await refreshExceptionQueries();
    },
  });

  const escalateMut = useMutation({
    mutationFn: () => {
      const note = escalateNote.trim();
      return escalateTripException(id, {
        note: note.length >= 3 ? note : undefined,
      });
    },
    onSuccess: async (res) => {
      toast.success(
        res.alreadyEscalated
          ? t('exceptions.escalateAlready')
          : t('exceptions.escalateSuccess'),
      );
      setEscalateNote('');
      await refreshExceptionQueries();
    },
  });

  const releaseMut = useMutation({
    mutationFn: () => releaseTripException(id, { note: releaseNote.trim() }),
    onSuccess: async () => {
      toast.success(t('exceptions.releaseSuccess'));
      setReleaseNote('');
      await refreshExceptionQueries();
    },
  });

  if (role !== AppRole.TRANSPORT_COMPANY) return <Navigate to="/" replace />;
  if (detail.isLoading) return <LoadingBlock label={t('exceptions.loadingDetail')} />;
  if (detail.isError || !detail.data) {
    return (
      <Notice tone="error" className="mt-4">
        {getErrorDetail(detail.error)}
      </Notice>
    );
  }

  const row = detail.data;
  const awaitingSender = row.status === 'AWAITING_SENDER_APPROVAL';
  const open =
    row.status === 'OPEN' ||
    row.status === 'AWAITING_CARRIER' ||
    row.status === 'REASSIGN_IN_PROGRESS' ||
    row.status === 'ESCALATED' ||
    awaitingSender;
  const canActWithoutSender = open && !awaitingSender;
  const canEscalate = canActWithoutSender && row.status !== 'ESCALATED';
  const canPropose = open;
  const activeVehicles = (vehicles.data?.items ?? []).filter((v) => v.status === 'ACTIVE');
  const activeDrivers = (drivers.data?.items ?? []).filter((d) => d.status === 'ACTIVE');
  const actionBusy =
    reassign.isPending ||
    continueMut.isPending ||
    escalateMut.isPending ||
    releaseMut.isPending;
  const recommended = candidates.data?.recommended ?? null;
  const replaceReq = replacementRequirements(row.kind);
  const excludedVehicleId = replaceReq.mustReplaceVehicle ? (row.vehicle?.id ?? null) : null;
  const excludedDriverId = replaceReq.mustReplaceDriver ? (row.driver?.id ?? null) : null;
  const vehicleOptions: Array<{
    id: string;
    registration: string | null;
    label: string | null;
    vehicleClass: string | null;
  }> = (() => {
    const byId = new Map(
      activeVehicles
        .filter((v) => v.id !== excludedVehicleId)
        .map((v) => [
          v.id,
          {
            id: v.id,
            registration: v.registration,
            label: v.label,
            vehicleClass: v.vehicleClass,
          },
        ]),
    );
    if (
      row.vehicle &&
      !replaceReq.mustReplaceVehicle &&
      !byId.has(row.vehicle.id)
    ) {
      byId.set(row.vehicle.id, {
        id: row.vehicle.id,
        registration: row.vehicle.registration,
        label: null,
        vehicleClass: row.vehicle.vehicleClass,
      });
    }
    for (const c of candidates.data?.items ?? []) {
      if (c.vehicleId === excludedVehicleId) continue;
      if (!byId.has(c.vehicleId)) {
        byId.set(c.vehicleId, {
          id: c.vehicleId,
          registration: c.vehicle.registration,
          label: null,
          vehicleClass: c.vehicle.vehicleClass,
        });
      }
    }
    return [...byId.values()];
  })();
  type DriverOption = {
    id: string;
    licenceClass: string | null;
    operatingScope?: string | null;
    user: { name: string | null; email: string | null };
  };
  const driverOptions: DriverOption[] = (() => {
    const byId = new Map<string, DriverOption>(
      activeDrivers
        .filter((d) => d.id !== excludedDriverId)
        .map((d) => [
          d.id,
          {
            id: d.id,
            licenceClass: d.licenceClass,
            operatingScope: d.operatingScope,
            user: { name: d.user.name, email: d.user.email },
          },
        ]),
    );
    if (row.driver && !replaceReq.mustReplaceDriver && !byId.has(row.driver.id)) {
      byId.set(row.driver.id, {
        id: row.driver.id,
        licenceClass: null,
        user: { name: row.driver.name, email: row.driver.email },
      });
    }
    for (const c of candidates.data?.items ?? []) {
      if (c.driverId === excludedDriverId) continue;
      if (!byId.has(c.driverId)) {
        byId.set(c.driverId, {
          id: c.driverId,
          licenceClass: c.driver.licenceClass,
          user: { name: c.driver.name, email: c.driver.email },
        });
      }
    }
    return [...byId.values()];
  })();
  const reassignHintKey =
    row.kind === 'VEHICLE_BREAKDOWN'
      ? 'exceptions.reassignHintVehicle'
      : row.kind === 'DRIVER_UNAVAILABLE'
        ? 'exceptions.reassignHintDriver'
        : row.kind === 'ACCIDENT'
          ? 'exceptions.reassignHintAccident'
          : 'exceptions.reassignHintFlexible';
  const sameCrewSelected =
    Boolean(row.vehicle?.id) &&
    Boolean(row.driver?.id) &&
    vehicleId === row.vehicle?.id &&
    driverId === row.driver?.id;
  const reassignBlocked =
    !vehicleId ||
    !driverId ||
    actionBusy ||
    (replaceReq.mustReplaceVehicle && vehicleId === row.vehicle?.id) ||
    (replaceReq.mustReplaceDriver && driverId === row.driver?.id) ||
    (replaceReq.mustChangeAtLeastOne && sameCrewSelected);

  return (
    <div>
      <Link
        to="/carrier/exceptions"
        className="text-sm font-semibold text-clox-orange hover:underline"
      >
        ← {t('exceptions.back')}
      </Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-clox-ink">
            {row.job?.title ?? row.jobId.slice(0, 8)}
          </h1>
          <p className="mt-1 text-sm text-clox-mute">
            {t(`trips.exceptionKinds.${row.kind}`, { defaultValue: row.kind })} · {row.phase}
          </p>
        </div>
        <StatusPill tone={exceptionTone(row.status)}>{row.status}</StatusPill>
      </div>

      {row.status === 'AWAITING_CARRIER' && row.phase === 'PRE_TRIP' ? (
        <Notice tone="warn" className="mt-4">
          {(() => {
            const slaMs = row.marketplaceRelistSlaMs ?? 300_000;
            const deadline = new Date(row.openedAt).getTime() + slaMs;
            const remainingSec = Math.max(0, Math.floor((deadline - slaNowMs) / 1000));
            if (remainingSec <= 0) return t('exceptions.slaElapsed');
            const m = Math.floor(remainingSec / 60);
            const s = remainingSec % 60;
            return t('exceptions.slaCountdown', {
              remaining: `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`,
            });
          })()}
        </Notice>
      ) : null}

      <ul className="mt-4 space-y-1 text-sm text-clox-mute">
        <li>
          {t('exceptions.currentCrew', {
            vehicle: row.vehicle?.registration ?? t('dash'),
            driver: row.driver?.name ?? row.driver?.email ?? t('dash'),
          })}
        </li>
        {row.reasonCode ? <li>{t('exceptions.reasonCode')}: {row.reasonCode}</li> : null}
        {row.note ? (
          <li>
            <TranslatedUgc text={row.note} />
          </li>
        ) : null}
        {row.photoDocumentId ? (
          <li className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-mono">
              {t('exceptions.photoAttached')}: {row.photoDocumentId.slice(0, 8)}…
            </span>
            <button
              type="button"
              onClick={() => {
                void openDocumentContent(row.photoDocumentId!).catch((err) => {
                  toast.error(getErrorDetail(err));
                });
              }}
              className="font-semibold text-clox-orange hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clox-orange rounded-xs"
            >
              {t('exceptions.viewPhoto', { defaultValue: 'View photo' })}
            </button>
          </li>
        ) : null}
        {row.gpsLat != null && row.gpsLng != null ? (
          <li className="font-mono text-xs">
            GPS {row.gpsLat.toFixed(4)}, {row.gpsLng.toFixed(4)}
          </li>
        ) : null}
        {row.resolutionNote ? (
          <li>
            {t('exceptions.resolution')}: {row.resolutionNote}
          </li>
        ) : null}
      </ul>

      <Notice tone="info" className="mt-4">
        {t('exceptions.notifyHint')}
      </Notice>

      {open && recommended ? (
        <Notice
          tone={candidates.data?.unambiguous ? 'success' : 'info'}
          className="mt-4"
          title={
            candidates.data?.unambiguous
              ? t('exceptions.suggestUnambiguousTitle')
              : t('exceptions.suggestTitle')
          }
        >
          <p className="text-sm">
            {t('exceptions.suggestLine', {
              vehicle:
                recommended.vehicle.registration?.trim() ||
                recommended.vehicle.vehicleClass ||
                'Fleet vehicle',
              vehicleClass: recommended.vehicle.vehicleClass ?? t('dash'),
              driver: carrierDriverSelectLabel(recommended.driver),
              score: recommended.score,
            })}
          </p>
          {(candidates.data?.items.length ?? 0) > 1 ? (
            <ul className="mt-2 space-y-1 text-xs text-clox-mute">
              {candidates.data!.items.slice(0, 5).map((c) => (
                <li key={`${c.vehicleId}-${c.driverId}`}>
                  <button
                    type="button"
                    className="text-left font-semibold text-clox-orange hover:underline"
                    onClick={() => {
                      setVehicleId(c.vehicleId);
                      setDriverId(c.driverId);
                    }}
                  >
                    {c.score} · {carrierVehicleSelectLabel(c.vehicle, t('dash'))} ·{' '}
                    {carrierDriverSelectLabel(c.driver)}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </Notice>
      ) : null}

      {awaitingSender ? (
        <Notice tone="info" className="mt-6" title={t('exceptions.awaitingSenderTitle')}>
          <p className="text-sm font-medium text-clox-ink">
            {t('exceptions.awaitingSenderStatusLine', {
              exceptionStatus: row.status,
              tripStatus: row.tripStatus ?? t('dash'),
            })}
          </p>
          <p className="mt-1 text-sm text-clox-mute">
            {t('exceptions.awaitingSenderHint', {
              tripStatus: row.tripStatus ?? t('dash'),
            })}
          </p>
          {row.proposedVehicle || row.proposedDriver ? (
            <p className="mt-1 text-sm font-medium text-clox-ink">
              {t('exceptions.awaitingSenderCrew', {
                vehicle:
                  row.proposedVehicle?.registration ??
                  row.proposedVehicle?.label ??
                  t('dash'),
                driver:
                  row.proposedDriver?.name ??
                  row.proposedDriver?.email ??
                  t('dash'),
              })}
            </p>
          ) : null}
        </Notice>
      ) : null}

      {open ? (
        <div className="mt-6 grid max-w-3xl gap-4">
          {(() => {
            const pathOptions: RadioCardOption<ExceptionResolvePath>[] = [
              {
                value: 'reassign',
                title: t('exceptions.resolvePathReassign'),
                description: t('exceptions.resolvePathReassignDesc'),
              },
            ];
            if (canActWithoutSender) {
              pathOptions.push({
                value: 'continue',
                title: t('exceptions.resolvePathContinue'),
                description: t('exceptions.resolvePathContinueDesc'),
              });
              if (canEscalate) {
                pathOptions.push({
                  value: 'escalate',
                  title: t('exceptions.resolvePathEscalate'),
                  description: t('exceptions.resolvePathEscalateDesc'),
                });
              }
              pathOptions.push({
                value: 'release',
                title: t('exceptions.resolvePathRelease'),
                description: t('exceptions.resolvePathReleaseDesc'),
              });
            }
            const activePath = pathOptions.some((o) => o.value === resolvePath)
              ? resolvePath
              : 'reassign';

            return (
              <>
                <div className="clox-card space-y-3 p-4">
                  <RadioCardGroup
                    label={t('exceptions.resolvePathLabel')}
                    hint={t('exceptions.resolvePathHint')}
                    name={`exception-resolve-${row.id}`}
                    value={activePath}
                    onChange={setResolvePath}
                    options={pathOptions}
                    columns={2}
                  />
                </div>

                {canPropose && activePath === 'reassign' ? (
                  <form
                    className="clox-card space-y-3 p-4"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (reassignBlocked) return;
                      reassign.mutate();
                    }}
                    noValidate
                  >
                    <h2 className="font-display text-lg font-semibold text-clox-ink">
                      {t('exceptions.reassignTitle')}
                    </h2>
                    <p className="text-sm text-clox-mute">{t(reassignHintKey)}</p>
                    <Select
                      label={t('market.assignVehicle')}
                      required
                      value={vehicleId}
                      onChange={(event) => setVehicleId(event.target.value)}
                    >
                      <option value="">{t('market.selectVehicle')}</option>
                      {vehicleOptions.map((v) => (
                        <option key={v.id} value={v.id}>
                          {carrierVehicleSelectLabel(v, t('dash'))}
                        </option>
                      ))}
                    </Select>
                    <Select
                      label={t('market.assignDriver')}
                      required
                      value={driverId}
                      onChange={(event) => setDriverId(event.target.value)}
                    >
                      <option value="">{t('market.selectDriver')}</option>
                      {driverOptions.map((d) => (
                        <option key={d.id} value={d.id}>
                          {carrierDriverSelectLabel(d)}
                          {d.operatingScope
                            ? ` · ${driverScopeShortLabel(t, d.operatingScope)}`
                            : ''}
                        </option>
                      ))}
                    </Select>
                    <label className="block">
                      <span className="mb-1.5 block text-[12.5px] font-semibold text-clox-ink">
                        {t('exceptions.reassignNote')}
                      </span>
                      <textarea
                        className="clox-field-control min-h-[3.5rem]"
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                        maxLength={2000}
                      />
                    </label>
                    {reassign.isError ? (
                      <Notice tone="error">{getErrorDetail(reassign.error)}</Notice>
                    ) : null}
                    <Button type="submit" variant="cta" disabled={reassignBlocked}>
                      {reassign.isPending ? t('loading') : t('exceptions.reassignConfirm')}
                    </Button>
                  </form>
                ) : null}

                {canActWithoutSender && activePath === 'continue' ? (
                  <form
                    className="clox-card space-y-3 p-4"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (continueNote.trim().length < 3 || actionBusy) return;
                      continueMut.mutate();
                    }}
                    noValidate
                  >
                    <h2 className="font-display text-lg font-semibold text-clox-ink">
                      {t('exceptions.continueTitle')}
                    </h2>
                    <p className="text-sm text-clox-mute">{t('exceptions.continueHint')}</p>
                    <label className="block">
                      <span className="mb-1.5 block text-[12.5px] font-semibold text-clox-ink">
                        {t('exceptions.continueNote')}
                      </span>
                      <textarea
                        className="clox-field-control min-h-[3.5rem]"
                        value={continueNote}
                        onChange={(event) => setContinueNote(event.target.value)}
                        maxLength={2000}
                        required
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1.5 block text-[12.5px] font-semibold text-clox-ink">
                        {t('exceptions.continueEta')}
                      </span>
                      <input
                        className="clox-field-control"
                        value={etaNote}
                        onChange={(event) => setEtaNote(event.target.value)}
                        placeholder={t('exceptions.continueEtaPlaceholder')}
                        maxLength={500}
                      />
                    </label>
                    {continueMut.isError ? (
                      <Notice tone="error">{getErrorDetail(continueMut.error)}</Notice>
                    ) : null}
                    <Button
                      type="submit"
                      variant="secondary"
                      disabled={continueNote.trim().length < 3 || actionBusy}
                    >
                      {continueMut.isPending ? t('loading') : t('exceptions.continueConfirm')}
                    </Button>
                  </form>
                ) : null}

                {canActWithoutSender && canEscalate && activePath === 'escalate' ? (
                  <form
                    className="clox-card space-y-3 p-4"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (actionBusy) return;
                      void (async () => {
                        const ok = await confirm({
                          title: t('exceptions.escalateTitle'),
                          description: t('exceptions.escalateHint'),
                          confirmLabel: t('exceptions.escalateConfirm'),
                          tone: 'destructive',
                        });
                        if (ok) escalateMut.mutate();
                      })();
                    }}
                    noValidate
                  >
                    <h2 className="font-display text-lg font-semibold text-clox-ink">
                      {t('exceptions.escalateTitle')}
                    </h2>
                    <p className="text-sm text-clox-mute">{t('exceptions.escalateHint')}</p>
                    <label className="block">
                      <span className="mb-1.5 block text-[12.5px] font-semibold text-clox-ink">
                        {t('exceptions.escalateNote')}
                      </span>
                      <textarea
                        className="clox-field-control min-h-[3.5rem]"
                        value={escalateNote}
                        onChange={(event) => setEscalateNote(event.target.value)}
                        maxLength={2000}
                      />
                    </label>
                    {escalateMut.isError ? (
                      <Notice tone="error">{getErrorDetail(escalateMut.error)}</Notice>
                    ) : null}
                    <Button type="submit" variant="destructive" disabled={actionBusy}>
                      {escalateMut.isPending ? t('loading') : t('exceptions.escalateConfirm')}
                    </Button>
                  </form>
                ) : null}

                {canActWithoutSender && activePath === 'release' ? (
                  <form
                    className="clox-card space-y-3 p-4"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (releaseNote.trim().length < 3 || actionBusy) return;
                      void (async () => {
                        const ok = await confirm({
                          title: t('exceptions.releaseTitle'),
                          description: t('exceptions.releaseHint'),
                          confirmLabel: t('exceptions.releaseConfirm'),
                          tone: 'destructive',
                        });
                        if (ok) releaseMut.mutate();
                      })();
                    }}
                    noValidate
                  >
                    <h2 className="font-display text-lg font-semibold text-clox-ink">
                      {t('exceptions.releaseTitle')}
                    </h2>
                    <p className="text-sm text-clox-mute">{t('exceptions.releaseHint')}</p>
                    <label className="block">
                      <span className="mb-1.5 block text-[12.5px] font-semibold text-clox-ink">
                        {t('exceptions.releaseNote')}
                      </span>
                      <textarea
                        className="clox-field-control min-h-[3.5rem]"
                        value={releaseNote}
                        onChange={(event) => setReleaseNote(event.target.value)}
                        maxLength={2000}
                        required
                      />
                    </label>
                    {releaseMut.isError ? (
                      <Notice tone="error">{getErrorDetail(releaseMut.error)}</Notice>
                    ) : null}
                    <Button
                      type="submit"
                      variant="destructive"
                      disabled={releaseNote.trim().length < 3 || actionBusy}
                    >
                      {releaseMut.isPending ? t('loading') : t('exceptions.releaseConfirm')}
                    </Button>
                  </form>
                ) : null}
              </>
            );
          })()}
        </div>
      ) : null}
    </div>
  );
}
