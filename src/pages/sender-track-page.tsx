import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useParams } from 'react-router-dom';
import {
  downloadBlob,
  fetchTripDocumentBlob,
  getErrorDetail,
  getSenderTrack,
  listSenderJobs,
} from '@/lib/api';
import type { TripDocumentKind } from '@/lib/api/trips';
import { LoadingBlock } from '@/components/status-blocks';
import { Button, Notice, RefCodeBadge, StatusPill, useToast } from '@/components/ui';
import { RouteMap, useTrackingSocket, type MapStopPin, type MapTruckPosition } from '@/features/maps';
import { formatDollars } from '@/lib/currency';
import { formatDateTime } from '@/lib/datetime';
import { formatEnumLabel, tripStatusTone } from '@/lib/status-tone';
import { formatStopNumber, formatStopTypeLabel } from '@/lib/trip-stops';
import { AppRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';

export function SenderTrackPage() {
  const { t } = useTranslation('common');
  const toast = useToast();
  const { jobId = '' } = useParams();
  const role = useAuthStore((s) => s.role);

  const [wsConnected, setWsConnected] = useState(false);

  const track = useQuery({
    queryKey: ['trips', 'track', jobId],
    queryFn: () => getSenderTrack(jobId),
    enabled: role === AppRole.SENDER && Boolean(jobId),
    // Stop polling once trip is terminal; otherwise 20s sync when WS connected, 5s fallback when disconnected
    refetchInterval: (query) => {
      const status = query.state.data?.tripStatus;
      if (status === 'COMPLETED' || status === 'CANCELLED') return false;
      return wsConnected ? 20_000 : 5_000;
    },
  });

  const data = track.data;
  const isTerminalTrip =
    data?.tripStatus === 'COMPLETED' || data?.tripStatus === 'CANCELLED';
  const isLiveTracking = Boolean(data?.visible && data?.tripId && !isTerminalTrip);

  const socket = useTrackingSocket({
    tripId: data?.tripId ?? null,
    jobId: jobId || null,
    enabled: role === AppRole.SENDER && isLiveTracking,
  });

  useEffect(() => {
    setWsConnected(socket.connected);
  }, [socket.connected]);

  const effectiveOnBreak = useMemo(() => {
    if (socket.breakEvent && socket.breakEvent.tripId === data?.tripId) {
      return socket.breakEvent.onBreak;
    }
    return Boolean(data?.onBreak);
  }, [socket.breakEvent, data?.tripId, data?.onBreak]);

  const downloadDoc = useMutation({
    mutationFn: async (kind: TripDocumentKind) => {
      const tripId = track.data?.tripId;
      if (!tripId) throw new Error('No trip');
      const blob = await fetchTripDocumentBlob(tripId, kind);
      const names: Record<TripDocumentKind, string> = {
        pod: `CLOX-pod-${jobId.slice(0, 8)}.pdf`,
        'tax-invoice': `CLOX-tax-invoice-${jobId.slice(0, 8)}.pdf`,
        'run-sheet': `CLOX-run-sheet-${jobId.slice(0, 8)}.pdf`,
        ewd: `CLOX-ewd-${jobId.slice(0, 8)}.pdf`,
      };
      downloadBlob(blob, names[kind]);
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const effectiveEtaMinutes = useMemo(() => {
    if (!data?.visible || effectiveOnBreak) return null;
    if (socket.latestEta && typeof socket.latestEta.etaMinutes === 'number') {
      return socket.latestEta.etaMinutes;
    }
    return data.etaMinutes ?? null;
  }, [data?.visible, effectiveOnBreak, data?.etaMinutes, socket.latestEta]);

  const effectiveNextStopId = useMemo(() => {
    if (!data?.visible || effectiveOnBreak) return null;
    return socket.latestEta?.nextStopId ?? data.nextStopId ?? null;
  }, [data?.visible, effectiveOnBreak, data?.nextStopId, socket.latestEta]);

  const effectiveLatest = useMemo(() => {
    if (!data?.visible || effectiveOnBreak) return null;
    const wsLoc = socket.latestLocation;
    const restLoc = data.latest;
    if (wsLoc) {
      const wsTime = Date.parse(wsLoc.timestamp);
      const restTime = restLoc ? Date.parse(restLoc.recordedAt) : 0;
      if (!Number.isNaN(wsTime) && wsTime >= restTime) {
        return {
          lat: wsLoc.snappedLat ?? wsLoc.lat,
          lng: wsLoc.snappedLng ?? wsLoc.lng,
          heading: wsLoc.heading ?? null,
          recordedAt: wsLoc.timestamp,
        };
      }
    }
    if (restLoc) {
      return {
        lat: restLoc.lat,
        lng: restLoc.lng,
        heading: null,
        recordedAt: restLoc.recordedAt,
      };
    }
    return null;
  }, [data?.visible, effectiveOnBreak, data?.latest, socket.latestLocation]);

  const effectiveNextStop = useMemo(() => {
    if (!effectiveNextStopId || !data?.job?.stops?.length) return null;
    return data.job.stops.find((s) => s.id === effectiveNextStopId) ?? null;
  }, [effectiveNextStopId, data?.job?.stops]);

  const isMultiStopJob = (data?.job?.stops?.length ?? 0) > 2;

  const mapStops = useMemo<MapStopPin[]>(() => {
    const stops = data?.job?.stops ?? [];
    return stops
      .filter(
        (s): s is typeof s & { lat: number; lng: number } =>
          typeof s.lat === 'number' && typeof s.lng === 'number',
      )
      .map((s) => ({
        id: s.id,
        sequence: s.sequence,
        stopType: s.stopType,
        suburb: s.suburb,
        lat: s.lat,
        lng: s.lng,
        isNext: Boolean(effectiveNextStopId && s.id === effectiveNextStopId),
      }));
  }, [data?.job?.stops, effectiveNextStopId]);

  const mapTruck = useMemo<MapTruckPosition | null>(() => {
    if (!effectiveLatest || effectiveOnBreak) return null;
    return {
      lat: effectiveLatest.lat,
      lng: effectiveLatest.lng,
      heading: effectiveLatest.heading,
      paused: effectiveOnBreak,
    };
  }, [effectiveLatest, effectiveOnBreak]);

  if (role !== AppRole.SENDER) return <Navigate to="/" replace />;
  if (track.isLoading) return <LoadingBlock label={t('track.loading')} />;

  const hasDocs =
    Boolean(data?.podStorageKey) ||
    Boolean(data?.taxInvoiceStorageKey) ||
    Boolean(data?.runSheetStorageKey);

  const hasMapContent =
    Boolean(data?.visible) &&
    (Boolean(data?.route?.encodedPolyline) || mapStops.length > 0 || Boolean(mapTruck));

  return (
    <div>
      <div className="flex flex-wrap items-center gap-4">
        <Link to={`/jobs/${jobId}`} className="text-sm font-semibold text-clox-orange hover:underline">
          ← {t('jobs.backToJob', { defaultValue: 'Back to job' })}
        </Link>
        <Link to="/jobs" className="text-sm text-clox-mute hover:text-clox-ink hover:underline">
          {t('track.backToJobs')}
        </Link>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-bold text-clox-ink">{t('track.title')}</h1>
        {data?.visible && !isTerminalTrip ? (
          <div className="flex items-center gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-medium ${
                effectiveOnBreak
                  ? 'border-amber-300 bg-amber-50 text-amber-800'
                  : socket.connected
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-clox-border bg-clox-surface text-clox-mute'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  effectiveOnBreak
                    ? 'bg-amber-500'
                    : socket.connected
                      ? 'bg-emerald-500'
                      : 'bg-slate-400'
                }`}
              />
              {effectiveOnBreak
                ? t('track.driverOnBreak')
                : socket.connected
                  ? t('track.liveConnected', { defaultValue: 'Live' })
                  : t('track.pollingFallback', { defaultValue: 'Updating every 5s' })}
            </span>
          </div>
        ) : null}
      </div>

      {track.isError ? (
        <Notice tone="error" className="mt-4">
          {getErrorDetail(track.error)}
        </Notice>
      ) : null}

      {data?.job ? (
        <section className="clox-card mt-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-bold text-clox-ink sm:text-lg">
                  {data.job.title ?? t('jobs.fallbackTitle', { defaultValue: 'Freight shipment' })}
                </h2>
                <RefCodeBadge
                  code={data.job.refCode}
                  fallbackId={data.job.id}
                  label={t('track.jobBadge', { defaultValue: 'Job' })}
                />
                {data.tripId ? (
                  <RefCodeBadge
                    code={data.tripRefCode}
                    fallbackId={data.tripId}
                    label={t('track.tripBadge', { defaultValue: 'Trip' })}
                  />
                ) : null}
              </div>
              {data.job.poReference ? (
                <p className="mt-1 font-mono text-xs text-clox-mute">
                  {t('track.poReference', { defaultValue: 'PO / Consignment:' })}{' '}
                  <span className="font-semibold text-clox-ink">{data.job.poReference}</span>
                </p>
              ) : null}
            </div>
            {data.tripStatus ? (
              <StatusPill tone={tripStatusTone(data.tripStatus)}>
                {formatEnumLabel(data.tripStatus)}
              </StatusPill>
            ) : null}
          </div>

          <div className="mt-4 grid gap-4 border-t border-clox-border-soft pt-3.5 text-xs sm:grid-cols-3">
            {/* 1. Pickup → Drop-off stops */}
            <div className="sm:col-span-2 space-y-2">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-clox-faint">
                {t('track.routeStopsHeading', { defaultValue: 'Pickup & Drop-off' })}
              </p>
              <ol className="space-y-1.5">
                {data.job.stops.map((stop, idx) => {
                  const isPickup = String(stop.stopType).toUpperCase() === 'PICKUP';
                  const placeParts = [
                    stop.addressLine?.trim(),
                    [stop.suburb, stop.state, stop.postcode].filter(Boolean).join(' '),
                  ].filter(Boolean);
                  return (
                    <li key={stop.id ?? `${stop.stopType}-${idx}`} className="flex items-start gap-2">
                      <span
                        className={`mt-1 h-2 w-2 shrink-0 rounded-full ${
                          isPickup ? 'bg-emerald-500' : 'bg-clox-orange'
                        }`}
                        aria-hidden
                      />
                      <div className="min-w-0">
                        <span className="font-semibold text-clox-ink">
                          {formatStopTypeLabel(stop.stopType)}
                          {data.job!.stops.length > 2 && stop.sequence != null
                            ? ` #${formatStopNumber(stop.sequence)}`
                            : ''}
                          :
                        </span>{' '}
                        <span className="text-clox-mute">
                          {placeParts.length > 0 ? placeParts.join(', ') : '—'}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ol>
              {data.job.pickupAt ? (
                <p className="text-[11px] text-clox-faint">
                  {t('track.scheduledPickup', { defaultValue: 'Scheduled pickup:' })}{' '}
                  {formatDateTime(data.job.pickupAt)}
                </p>
              ) : null}
            </div>

            {/* 2. Cargo, Vehicle & Receiver */}
            <div className="space-y-2">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-clox-faint">
                {t('track.shipmentMetaHeading', { defaultValue: 'Load & Truck' })}
              </p>
              <div className="space-y-1 text-clox-mute">
                {data.job.deadWeightKg != null ? (
                  <p>
                    <span className="font-semibold text-clox-ink">
                      {t('track.weightLabel', { defaultValue: 'Weight:' })}
                    </span>{' '}
                    {data.job.deadWeightKg.toLocaleString()} kg
                  </p>
                ) : null}
                {data.vehicle ? (
                  <p>
                    <span className="font-semibold text-clox-ink">
                      {t('track.truckLabel', { defaultValue: 'Truck:' })}
                    </span>{' '}
                    {[data.vehicle.registration, data.vehicle.vehicleClass]
                      .filter(Boolean)
                      .join(' · ') ||
                      data.vehicle.label ||
                      t('track.assignedFallback', { defaultValue: 'Assigned' })}
                  </p>
                ) : null}
                {data.job.receiverName ? (
                  <p>
                    <span className="font-semibold text-clox-ink">
                      {t('track.receiverLabel', { defaultValue: 'Receiver:' })}
                    </span>{' '}
                    {data.job.receiverName}
                  </p>
                ) : null}
                {(data.job.loadTypes?.length || data.job.requiresDg || data.job.requiresReefer) ? (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {(data.job.loadTypes ?? []).map((lt) => (
                      <span
                        key={lt}
                        className="rounded bg-clox-surface-alt px-1.5 py-0.5 text-[10px] font-medium text-clox-ink"
                      >
                        {formatEnumLabel(lt)}
                      </span>
                    ))}
                    {data.job.requiresDg ? (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                        DG
                      </span>
                    ) : null}
                    {data.job.requiresReefer ? (
                      <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-900">
                        Reefer
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {data && !data.visible ? (
        <Notice tone="warn" className="mt-6">
          {data.code === 'TRACKING_NOT_LIVE'
            ? t('track.notLiveYetFriendly', {
                defaultValue:
                  'Live tracking will appear automatically once the driver passes pre-trip checks and starts the trip.',
              })
            : (data.message ?? t('track.notLiveYet'))}
        </Notice>
      ) : null}

      {data?.visible ? (
        <div className="mt-4 space-y-3">
          {effectiveOnBreak ? (
            <Notice tone="warn">
              {t('track.onBreakPausedHint', {
                defaultValue:
                  'Driver is currently on a rest break. Live location and ETA updates are paused until the break ends.',
              })}
            </Notice>
          ) : null}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-clox-mute">
            <span>
              {t('track.statusLabel', {
                status: data.tripStatus ? formatEnumLabel(data.tripStatus) : '',
              })}
            </span>
            {effectiveEtaMinutes != null && !effectiveOnBreak && !isTerminalTrip ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-clox-ink">
                  {isMultiStopJob && effectiveNextStop?.suburb
                    ? t('track.etaNextStopSummary', {
                        defaultValue: 'Next stop ({{suburb}}) · ETA ~{{min}} min',
                        suburb: effectiveNextStop.suburb,
                        min: effectiveEtaMinutes,
                      })
                    : t('track.etaSummary', {
                        defaultValue: 'ETA ~{{min}} min',
                        min: effectiveEtaMinutes,
                      })}
                  {isMultiStopJob &&
                  typeof data.totalRemainingEtaMinutes === 'number' &&
                  data.totalRemainingEtaMinutes > effectiveEtaMinutes
                    ? ` · ${t('track.etaTotalRoute', {
                        defaultValue: 'Total route ~{{min}} min',
                        min: data.totalRemainingEtaMinutes,
                      })}`
                    : ''}
                  {data.distanceKmRemaining != null
                    ? ` (${data.distanceKmRemaining} km)`
                    : ''}
                </span>
                <span className="text-xs text-clox-faint">
                  {t('track.etaDisclaimer', {
                    defaultValue: 'Road estimate — excludes live traffic & mandatory rest breaks',
                  })}
                </span>
              </div>
            ) : null}
          </div>

          {hasMapContent ? (
            <RouteMap
              encodedPolyline={data.route?.encodedPolyline ?? null}
              stops={mapStops}
              truck={mapTruck}
              followTruck={!effectiveOnBreak && !isTerminalTrip}
              className="h-80 sm:h-96"
              ariaLabel={t('track.title')}
            />
          ) : null}

          {!effectiveOnBreak && effectiveLatest ? (
            <Notice tone="success">
              {t('track.latest', {
                lat: effectiveLatest.lat.toFixed(5),
                lng: effectiveLatest.lng.toFixed(5),
                time: new Date(effectiveLatest.recordedAt).toLocaleTimeString('en-AU'),
              })}
            </Notice>
          ) : !effectiveOnBreak ? (
            <p className="text-sm text-clox-faint">{t('track.noPingsYet')}</p>
          ) : null}
        </div>
      ) : null}

      {data?.stopsProgress && data.stopsProgress.length > 0 ? (
        <div className="mt-6">
          <h2 className="font-display font-semibold text-clox-ink">{t('trips.stopsProgressTitle')}</h2>
          <ul className="mt-2 space-y-1.5">
            {[...data.stopsProgress]
              .sort(
                (a, b) =>
                  (a.stop?.sequence ?? Number.MAX_SAFE_INTEGER) -
                  (b.stop?.sequence ?? Number.MAX_SAFE_INTEGER),
              )
              .map((row, idx) => {
                const stop = row.stop;
                const overage = row.waitOverageMinutes > 0;
                const isDropoff = stop?.stopType === 'DROPOFF';
                return (
                  <li
                    key={row.id}
                    className="rounded-clox-md border border-clox-border bg-clox-surface px-3 py-2 text-xs text-clox-mute"
                  >
                    <span className="font-medium text-clox-ink">
                      Stop {formatStopNumber(stop?.sequence, idx)} · {formatStopTypeLabel(stop?.stopType)}
                      {stop?.suburb ? ` · ${stop.suburb}` : ''}
                    </span>
                  {row.enteredAt ? (
                    <span className="ml-2">
                      {t('trips.stopEntered', {
                        time: new Date(row.enteredAt).toLocaleTimeString(),
                      })}
                    </span>
                  ) : null}
                  {isDropoff && row.podStatus ? (
                    <span className="ml-2 font-mono text-clox-ink">
                      {t('trips.podStatus')}: {row.podStatus}
                      {row.signerName ? ` · ${row.signerName}` : ''}
                    </span>
                  ) : null}
                  {overage ? (
                    <span className="ml-2 text-clox-orange">
                      {t('trips.stopOverage', { min: row.waitOverageMinutes })}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {data?.stopsProgress?.some((r) => r.podStatus === 'FINALIZED') || hasDocs ? (
        <Notice tone="success" className="mt-4" title={t('trips.podFinalized')}>
          {data?.tripId && hasDocs ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {data.podStorageKey ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={downloadDoc.isPending}
                  onClick={() => downloadDoc.mutate('pod')}
                >
                  {t('trips.downloadPod')}
                </Button>
              ) : null}
              {data.taxInvoiceStorageKey ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={downloadDoc.isPending}
                  onClick={() => downloadDoc.mutate('tax-invoice')}
                >
                  {t('trips.downloadTaxInvoice')}
                </Button>
              ) : null}
              {data.runSheetStorageKey ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={downloadDoc.isPending}
                  onClick={() => downloadDoc.mutate('run-sheet')}
                >
                  {t('trips.downloadRunSheet')}
                </Button>
              ) : null}
            </div>
          ) : null}
        </Notice>
      ) : null}

      {data?.surcharges && data.surcharges.some((s) => s.status === 'PENDING_PAYMENT') ? (
        <Notice tone="warn" className="mt-4" title={t('trips.pendingSurchargesTitle')}>
          <ul className="mt-1 space-y-1 font-mono text-xs">
            {data.surcharges
              .filter((s) => s.status === 'PENDING_PAYMENT')
              .map((s) => (
                <li key={s.id}>
                  {s.kind === 'WAITING' ? t('surcharges.kindWaiting') : t('surcharges.kindMass')} —{' '}
                  {formatDollars(s.amountIncGstCents)} inc GST
                </li>
              ))}
          </ul>
          <Link to="/surcharges" className="mt-2 inline-block text-xs font-semibold text-clox-orange hover:underline">
            {t('nav.surcharges')} →
          </Link>
        </Notice>
      ) : null}

      {data?.visible && !effectiveOnBreak && (data.locations?.length ?? 0) > 0 ? (
        <details className="mt-4 rounded-clox-md border border-clox-border bg-clox-surface px-3 py-2 text-xs text-clox-mute">
          <summary className="cursor-pointer font-medium text-clox-ink">
            {t('track.recentPings', {
              defaultValue: 'Recent GPS pings ({{count}})',
              count: Math.min(8, data.locations?.length ?? 0),
            })}
          </summary>
          <ul className="mt-2 space-y-0.5 font-mono text-clox-faint">
            {(data.locations ?? []).slice(0, 8).map((l, i) => (
              <li key={`${l.recordedAt}-${i}`}>
                {l.lat.toFixed(4)}, {l.lng.toFixed(4)} ·{' '}
                {new Date(l.recordedAt).toLocaleTimeString()}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

/** Helper link list from jobs that may have trips */
export function SenderJobsTrackLinks() {
  const { t } = useTranslation('common');
  const role = useAuthStore((s) => s.role);
  const jobs = useQuery({
    queryKey: ['jobs', 'list'],
    queryFn: () => listSenderJobs(),
    enabled: role === AppRole.SENDER,
  });
  if (role !== AppRole.SENDER) return null;
  const assigned = (jobs.data ?? []).filter(
    (j) => j.status === 'ASSIGNED' || j.status === 'IN_TRANSIT' || j.status === 'COMPLETED',
  );
  if (assigned.length === 0) return null;
  return (
    <div className="mt-4">
      <p className="text-sm text-clox-mute">{t('track.trackAfterStart')}</p>
      <ul className="mt-2 space-y-1">
        {assigned.map((j) => (
          <li key={j.id}>
            <Link to={`/jobs/${j.id}/track`} className="font-semibold text-clox-orange hover:underline">
              {j.title ?? j.id.slice(0, 8)}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
