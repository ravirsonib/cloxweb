import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useParams } from 'react-router-dom';
import {
  downloadBlob,
  fetchTripDocumentBlob,
  fetchTripPodArtifactBlob,
  getDriverTrip,
  getErrorDetail,
  getIdentityMe,
  listDriverTrips,
  logDriverTripFuel,
  openTripException,
  confirmTripInduction,
  reportDriverTripDefect,
  tripBreak,
  tripLocation,
  tripMassCheck,
  tripNotifyApproaching,
  tripPodFinalize,
  tripPodPhoto,
  tripPodSignature,
  tripSafetyCheck,
  tripStart,
  uploadAndConfirmDocument,
  type TripDocumentKind,
  type TripExceptionKind,
} from '@/lib/api';
import {
  Button,
  ChoiceCheck,
  DataCardList,
  Field,
  FileInput,
  LockedCta,
  Notice,
  PaginationBar,
  RefCodeBadge,
  useToast,
  Select,
  StatusPill,
  dataCardClassName,
  useClientPagination,
  useConfirm,
} from '@/components/ui';
import { LoadingBlock } from '@/components/status-blocks';
import { RouteMap, type MapStopPin } from '@/features/maps';
import { CurrentStopCard, RunSheetTimeline } from '@/features/trips/DriverRunSheet';
import { cn } from '@/lib/cn';
import { formatDollars } from '@/lib/currency';
import { formatDateTime } from '@/lib/datetime';
import { formatEnumLabel } from '@/lib/status-tone';
import { inductionStatusLabel, inductionStatusTone } from '@/lib/site-induction';
import { fileToCompressedJpegDataUrl } from '@/lib/image-data-url';
import {
  enqueueOfflineMutation,
  flushOfflineMutationQueue,
  isOfflineNetworkError,
  listQueuedOfflineMutations,
  withOfflineReadCache,
  type OfflineMutationKind,
} from '@/lib/offline-trip-store';
import { useOnlineStatus, useWakeLock } from '@/lib/use-wake-lock';
import {
  NHVR_FATIGUE_GUIDE_URL,
  NHVR_VEHICLE_SAFETY_GUIDE_URL,
  TRIP_SAFETY_CHECK_ITEMS,
  hasAllTripSafetyCheckItems,
  type TripSafetyCheckItemId,
} from '@/lib/trip-safety-checklist';
import {
  arriveAtDropoffViaGeofence,
  formatGpsUnavailableMessage,
  isMockGpsEnabled,
  pingLocationTwice,
  readDevicePositionResult,
} from '@/lib/trip-arrive-dropoff';
import {
  buildOrderedRunSheet,
  hasUnfinishedPriorPickup,
  type RunSheetStop,
} from '@/lib/trip-stops';
import { AppRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';
import { ExternalLink } from 'lucide-react';

/** Rough distance in metres (WGS84); enough for “near stop?” checks. */
function distanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function formatDistanceShort(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

const EXCEPTION_KINDS: TripExceptionKind[] = [
  'DRIVER_UNAVAILABLE',
  'VEHICLE_BREAKDOWN',
  'ACCIDENT',
  'TRAFFIC',
  'OTHER',
];

export function DriverTripsPage() {
  const { t } = useTranslation('common');
  const role = useAuthStore((s) => s.role);
  const toast = useToast();
  const [downloadingTripId, setDownloadingTripId] = useState<string | null>(null);
  const [offlineListCachedAt, setOfflineListCachedAt] = useState<string | null>(null);
  const isOnline = useOnlineStatus();
  const trips = useQuery({
    queryKey: ['trips', 'mine'],
    queryFn: () =>
      withOfflineReadCache(
        '__trips_list__',
        async () => {
          const data = await listDriverTrips();
          setOfflineListCachedAt(null);
          return data;
        },
        (cachedAt) => setOfflineListCachedAt(cachedAt),
      ),
    enabled: role === AppRole.DRIVER,
    refetchInterval: (q) =>
      isOnline && (q.state.data ?? []).some((item) => isPreStartGatesPhase(item)) ? 10_000 : false,
  });

  const handleQuickTripDoc = async (
    tripId: string,
    jobId: string,
    kind: 'run-sheet' | 'ewd',
  ) => {
    setDownloadingTripId(tripId);
    try {
      const blob = await fetchTripDocumentBlob(tripId, kind);
      downloadBlob(blob, `CLOX-${kind}-${jobId.slice(0, 8)}.pdf`);
    } catch (err) {
      toast.error(getErrorDetail(err));
    } finally {
      setDownloadingTripId(null);
    }
  };

  const items = trips.data ?? [];
  const {
    page,
    setPage,
    totalPages,
    pagedItems: pagedTrips,
  } = useClientPagination(items, 10);

  if (role !== AppRole.DRIVER) return <Navigate to="/" replace />;
  if (trips.isLoading) return <LoadingBlock label={t('trips.loadingList')} />;

  return (
    <div>
      <h1 className="font-display text-2xl font-bold text-clox-ink">{t('trips.listTitle')}</h1>
      <p className="mt-2 text-sm text-clox-mute">{t('trips.subtitle')}</p>
      {!isOnline || offlineListCachedAt ? (
        <Notice tone="warn" className="mt-4">
          {t('trips.offlineCachedList', {
            defaultValue:
              'Offline mode — showing saved trips from this device. Updates will sync automatically when signal returns.',
          })}
        </Notice>
      ) : null}
      {trips.isError ? (
        <Notice tone="error" className="mt-4">
          {getErrorDetail(trips.error)}
        </Notice>
      ) : null}
      {items.length === 0 ? (
        <p className="mt-6 text-sm text-clox-faint">{t('trips.empty')}</p>
      ) : (
        <>
          <DataCardList
            className="mt-6"
            items={pagedTrips}
            getKey={(tripItem) => tripItem.id}
            renderItem={(tripItem) => (
              <Link to={`/trips/${tripItem.id}`} className={`block h-full ${dataCardClassName}`}>
                <p className="font-semibold text-clox-ink">
                  {tripItem.job?.title ?? tripItem.jobId.slice(0, 8)}
                </p>
                <p className="mt-1 font-mono text-xs text-clox-mute">
                  {formatEnumLabel(tripItem.status)}
                  {tripItem.startedAt &&
                  tripItem.status !== 'COMPLETED' &&
                  tripItem.status !== 'CANCELLED'
                    ? ` ${t('trips.startedSuffix')}`
                    : ''}
                  {tripItem.gates.canStart ? ` · ${t('trips.readyToStart')}` : ''}
                </p>
                {isPreStartGatesPhase(tripItem) ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <StatusPill tone={tripItem.gates.paid ? 'ok' : 'warn'} className="shrink-0">
                      {t('trips.gateLabelPaid')}
                    </StatusPill>
                    <StatusPill
                      tone={tripItem.gates.safetyOk ? 'ok' : 'warn'}
                      className="shrink-0"
                    >
                      {t('trips.gateLabelSafety')}
                    </StatusPill>
                    <StatusPill tone={tripItem.gates.massOk ? 'ok' : 'warn'} className="shrink-0">
                      {t('trips.gateLabelMass')}
                    </StatusPill>
                    <StatusPill
                      tone={tripItem.gates.complianceOk === false ? 'warn' : 'ok'}
                      className="shrink-0"
                    >
                      {t('trips.gateLabelCompliance')}
                    </StatusPill>
                    {tripItem.gates.inductionRequired ? (
                      <StatusPill
                        tone={tripItem.gates.inductionOk ? 'ok' : 'warn'}
                        className="shrink-0"
                      >
                        {t('trips.gateLabelInduction', { defaultValue: 'Site induction' })}
                      </StatusPill>
                    ) : null}
                  </div>
                ) : null}
                {tripItem.status === 'COMPLETED' &&
                (tripItem.runSheetStorageKey || tripItem.ewdStorageKey) ? (
                  <div className="mt-3 flex flex-wrap gap-3 border-t border-clox-border-soft pt-2">
                    {tripItem.runSheetStorageKey ? (
                      <button
                        type="button"
                        disabled={downloadingTripId === tripItem.id}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          void handleQuickTripDoc(tripItem.id, tripItem.jobId, 'run-sheet');
                        }}
                        className="text-xs font-semibold text-clox-orange hover:underline disabled:opacity-50"
                      >
                        {downloadingTripId === tripItem.id
                          ? t('loading')
                          : `📄 ${t('trips.downloadRunSheetShort', { defaultValue: 'Download Run Sheet (PDF)' })}`}
                      </button>
                    ) : null}
                    {tripItem.ewdStorageKey ? (
                      <button
                        type="button"
                        disabled={downloadingTripId === tripItem.id}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          void handleQuickTripDoc(tripItem.id, tripItem.jobId, 'ewd');
                        }}
                        className="text-xs font-semibold text-clox-orange hover:underline disabled:opacity-50"
                      >
                        {downloadingTripId === tripItem.id
                          ? t('loading')
                          : `📄 ${t('trips.downloadEwdShort', { defaultValue: 'Download EWD Log (PDF)' })}`}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </Link>
            )}
          />
          <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}

function startLockReason(
  gates: {
    paid: boolean;
    safetyOk: boolean;
    massOk: boolean;
    complianceOk?: boolean;
    inductionRequired?: boolean;
    inductionOk?: boolean;
  },
  t: (key: string, opts?: Record<string, unknown>) => string,
): string {
  const missing: string[] = [];
  if (!gates.paid) missing.push(t('trips.gatePaid'));
  if (!gates.safetyOk) missing.push(t('trips.gateSafety'));
  if (!gates.massOk) missing.push(t('trips.gateMass'));
  if (gates.complianceOk === false) missing.push(t('trips.gateCompliance'));
  if (gates.inductionRequired && gates.inductionOk === false) {
    missing.push(t('trips.gateInduction', { defaultValue: 'site induction' }));
  }
  return missing.join(', ');
}

/** Pre-start phase: prefer trip status as source of truth (UI-UX Gate A/B). */
function isPreStartGatesPhase(trip: {
  status: string;
  startedAt: string | null;
}): boolean {
  if (trip.status === 'PENDING_GATES') return true;
  if (trip.status === 'COMPLETED' || trip.status === 'CANCELLED') return false;
  return !trip.startedAt;
}

type TripGates = {
  paid: boolean;
  safetyOk: boolean;
  massOk: boolean;
  complianceOk?: boolean;
  inductionRequired?: boolean;
  inductionOk?: boolean;
  canStart: boolean;
};

/** Stacked gate board — avoids cab overflow-x clipping of header StatusPills on mobile. */
function TripGatesBoard({
  gates,
  t,
}: {
  gates: TripGates;
  t: (key: string, opts?: Record<string, unknown>) => string;
}) {
  const complianceOk = gates.complianceOk !== false;
  const rows: Array<{ key: string; label: string; ok: boolean }> = [
    { key: 'paid', label: t('trips.gateLabelPaid'), ok: gates.paid },
    { key: 'safety', label: t('trips.gateLabelSafety'), ok: gates.safetyOk },
    { key: 'mass', label: t('trips.gateLabelMass'), ok: gates.massOk },
    { key: 'compliance', label: t('trips.gateLabelCompliance'), ok: complianceOk },
    ...(gates.inductionRequired
      ? [
          {
            key: 'induction',
            label: t('trips.gateLabelInduction', { defaultValue: 'Site induction' }),
            ok: gates.inductionOk === true,
          },
        ]
      : []),
  ];
  return (
    <div className="mt-4 rounded-clox-md border border-clox-border bg-clox-surface p-3.5">
      <h2 className="font-display text-base font-semibold text-clox-ink">
        {t('trips.gatesTitle')}
      </h2>
      <p className="mt-0.5 text-xs text-clox-mute">{t('trips.gatesSubtitle')}</p>
      <ul className="mt-3 space-y-2">
        {rows.map((row) => (
          <li
            key={row.key}
            className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-clox-sm border border-clox-border bg-clox-surface-alt px-2.5 py-2"
          >
            <span className="min-w-0 text-sm font-medium text-clox-ink">{row.label}</span>
            <StatusPill tone={row.ok ? 'ok' : 'warn'} className="shrink-0">
              {row.ok ? t('trips.gateStatusPassed') : t('trips.gateStatusPending')}
            </StatusPill>
          </li>
        ))}
      </ul>
      {gates.complianceOk === false ? (
        <Notice tone="warn" className="mt-3">
          {t('trips.gateComplianceBlocked')}
        </Notice>
      ) : null}
    </div>
  );
}

export function DriverTripDetailPage() {
  const { t } = useTranslation('common');
  const { tripId = '' } = useParams();
  const role = useAuthStore((s) => s.role);
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [msg, setMsg] = useState<string | null>(null);
  const [inductionRef, setInductionRef] = useState('');
  const [stopInductionRefs, setStopInductionRefs] = useState<Record<string, string>>({});
  const [pendingOfflineInductions, setPendingOfflineInductions] = useState<
    Array<{ jobStopId: string | null; inductionReference: string | null; queuedAt: string }>
  >(() => {
    if (!tripId) return [];
    try {
      const raw = localStorage.getItem(`clox.trip.induction.pending.${tripId}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [massKg, setMassKg] = useState('');
  const [odometerStartKm, setOdometerStartKm] = useState('');
  const [odometerEndKm, setOdometerEndKm] = useState('');
  const [safetyChecked, setSafetyChecked] = useState<
    Partial<Record<TripSafetyCheckItemId, boolean>>
  >({});
  const [showReport, setShowReport] = useState(false);
  const [showFuelForm, setShowFuelForm] = useState(false);
  const [fuelLiters, setFuelLiters] = useState('');
  const [fuelAmountAud, setFuelAmountAud] = useState('');
  const [fuelOdometerKm, setFuelOdometerKm] = useState('');
  const [fuelNotes, setFuelNotes] = useState('');
  const [showDefectForm, setShowDefectForm] = useState(false);
  const [defectSummary, setDefectSummary] = useState('');
  const [defectSeverity, setDefectSeverity] = useState<'ADVISORY' | 'UNSAFE'>('ADVISORY');
  const [defectOdometerKm, setDefectOdometerKm] = useState('');
  const [reportKind, setReportKind] = useState<TripExceptionKind>('DRIVER_UNAVAILABLE');
  const [reportReason, setReportReason] = useState('');
  const [reportNote, setReportNote] = useState('');
  const [photoDocumentId, setPhotoDocumentId] = useState<string | null>(null);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [signerName, setSignerName] = useState('');
  const [attestPresent, setAttestPresent] = useState(false);
  const [podStopId, setPodStopId] = useState<string | null>(null);
  const [localSignaturePreview, setLocalSignaturePreview] = useState<string | null>(null);
  const [localPhotoPreviews, setLocalPhotoPreviews] = useState<string[]>([]);
  const [remoteSignatureUrl, setRemoteSignatureUrl] = useState<string | null>(null);
  const [remotePhotoUrls, setRemotePhotoUrls] = useState<string[]>([]);
  const activeBlobUrlsRef = useRef<string[]>([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [hasSignatureStroke, setHasSignatureStroke] = useState(false);
  const toast = useToast();
  const isOnline = useOnlineStatus();
  const [offlineCachedAt, setOfflineCachedAt] = useState<string | null>(null);
  const [queuedOfflineCount, setQueuedOfflineCount] = useState(0);
  const [syncingOfflineQueue, setSyncingOfflineQueue] = useState(false);

  const TRIP_OFFLINE_KINDS: OfflineMutationKind[] = [
    'TRIP_LOCATION_PING',
    'TRIP_ARRIVE_PICKUP',
    'TRIP_DEPART_STOP',
    'TRIP_ARRIVE_DROPOFF',
    'TRIP_POD_SIGN',
    'TRIP_POD_PHOTO',
    'TRIP_POD_FINALIZE',
    'TRIP_LEAVE_DROPOFF',
  ];

  const refreshQueuedCount = async () => {
    if (!tripId) return;
    const rows = await listQueuedOfflineMutations({ tripId, kinds: TRIP_OFFLINE_KINDS });
    setQueuedOfflineCount(rows.length);
  };

  const reportTripError = (err: unknown, fallback?: string) => {
    const detail = getErrorDetail(err) || fallback || t('errorGeneric', { defaultValue: 'Action failed' });
    setMsg(detail);
    toast.error(detail);
  };

  const tripQuery = useQuery({
    queryKey: ['trips', tripId],
    queryFn: () =>
      withOfflineReadCache(
        `trip:${tripId}`,
        async () => {
          const data = await getDriverTrip(tripId);
          setOfflineCachedAt(null);
          return data;
        },
        (cachedAt) => setOfflineCachedAt(cachedAt),
      ),
    enabled: role === AppRole.DRIVER && Boolean(tripId),
    refetchOnWindowFocus: true,
    refetchInterval: (q) => {
      if (!isOnline) return false;
      const data = q.state.data;
      if (!data) return false;
      if (isPreStartGatesPhase(data)) return 10_000;
      if (data.onBreak) return 15_000;
      return false;
    },
  });

  const [breakNowMs, setBreakNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!tripQuery.data?.onBreak) return;
    setBreakNowMs(Date.now());
    const id = window.setInterval(() => setBreakNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [tripQuery.data?.onBreak, tripQuery.data?.breakStartedAt]);

  // Hands-free background GPS watchPosition while trip is actively running (not on break/terminal).
  // Throttled (>= 15s, or >= 50m movement after >= 8s) so live drivers auto-trigger geofence
  // arrival/departure without touching the phone while driving.
  const lastWatchPingRef = useRef<{ atMs: number; lat: number; lng: number } | null>(null);
  const watchInFlightRef = useRef(false);
  const activeTripStatus = tripQuery.data?.status ?? '';
  const shouldWatchGps = Boolean(
    role === AppRole.DRIVER &&
      tripId &&
      tripQuery.data?.startedAt &&
      !tripQuery.data?.onBreak &&
      activeTripStatus !== 'COMPLETED' &&
      activeTripStatus !== 'CANCELLED',
  );
  const wakeLock = useWakeLock(shouldWatchGps);

  const flushTripOfflineQueue = async (notify = false) => {
    if (!tripId || syncingOfflineQueue || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return;
    }
    setSyncingOfflineQueue(true);
    try {
      const { flushed, remaining } = await flushOfflineMutationQueue(
        async (item) => {
          const p = item.payload;
          switch (item.kind) {
            case 'TRIP_LOCATION_PING':
              await tripLocation(tripId, Number(p.lat), Number(p.lng));
              break;
            case 'TRIP_ARRIVE_PICKUP':
            case 'TRIP_DEPART_STOP':
            case 'TRIP_ARRIVE_DROPOFF':
            case 'TRIP_LEAVE_DROPOFF':
              await pingLocationTwice(tripId, Number(p.lat), Number(p.lng));
              break;
            case 'TRIP_POD_SIGN':
              await tripPodSignature(tripId, {
                jobStopId: String(p.jobStopId),
                signerName: String(p.signerName),
                signatureDataUrl: String(p.signatureDataUrl),
                receiverPresentAttested: Boolean(p.receiverPresentAttested),
              });
              break;
            case 'TRIP_POD_PHOTO':
              await tripPodPhoto(tripId, {
                jobStopId: String(p.jobStopId),
                photoDataUrl: String(p.photoDataUrl),
              });
              break;
            case 'TRIP_POD_FINALIZE':
              await tripPodFinalize(tripId, String(p.jobStopId), {
                odometerEndKm:
                  typeof p.odometerEndKm === 'number' ? p.odometerEndKm : undefined,
              });
              break;
            default:
              break;
          }
        },
        { tripId, kinds: TRIP_OFFLINE_KINDS },
      );
      setQueuedOfflineCount(remaining);
      if (flushed > 0) {
        await qc.invalidateQueries({ queryKey: ['trips', tripId] });
        await qc.invalidateQueries({ queryKey: ['trips', 'mine'] });
        if (notify) {
          toast.success(
            t('trips.offlineSyncComplete', {
              defaultValue: 'Synced {{count}} offline update(s) successfully.',
              count: flushed,
            }),
          );
        }
      }
    } finally {
      setSyncingOfflineQueue(false);
    }
  };

  useEffect(() => {
    void refreshQueuedCount();
    if (isOnline && tripId) {
      void flushTripOfflineQueue(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline, tripId]);

  useEffect(() => {
    if (!shouldWatchGps) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (watchInFlightRef.current) return;
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const now = Date.now();
        const prev = lastWatchPingRef.current;
        if (prev) {
          const elapsedMs = now - prev.atMs;
          const movedM = distanceMeters({ lat: prev.lat, lng: prev.lng }, { lat, lng });
          if (elapsedMs < 8_000) return;
          if (elapsedMs < 15_000 && movedM < 50) return;
        }
        watchInFlightRef.current = true;
        lastWatchPingRef.current = { atMs: now, lat, lng };
        void tripLocation(tripId, lat, lng)
          .then((res) => {
            const gf = (res as {
              geofence?: { entered?: boolean; exited?: boolean; inside?: boolean };
            })?.geofence;
            if (gf?.entered || gf?.exited) {
              void qc.invalidateQueries({ queryKey: ['trips', tripId] });
              void qc.invalidateQueries({ queryKey: ['trips', 'mine'] });
            }
          })
          .catch(async (err) => {
            // Buffer failed GPS pings during rural signal drops instead of swallowing (QA-UX-03).
            if (isOfflineNetworkError(err)) {
              await enqueueOfflineMutation({
                tripId,
                kind: 'TRIP_LOCATION_PING',
                payload: { lat, lng },
              });
              await refreshQueuedCount();
            }
          })
          .finally(() => {
            watchInFlightRef.current = false;
          });
      },
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 },
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [shouldWatchGps, tripId, qc]);

  const me = useQuery({
    queryKey: ['identity', 'me'],
    queryFn: () => getIdentityMe(),
    enabled: role === AppRole.DRIVER && showReport,
  });

  const previewStopId =
    podStopId ||
    tripQuery.data?.stopsProgress?.find((p) => p.podStatus !== 'FINALIZED')?.jobStopId ||
    tripQuery.data?.stopsProgress?.[0]?.jobStopId ||
    tripQuery.data?.job?.stops?.find((s) => String(s.stopType).toUpperCase() === 'DROPOFF')?.id ||
    null;
  const previewStopProgress = previewStopId
    ? tripQuery.data?.stopsProgress?.find((p) => p.jobStopId === previewStopId) ?? null
    : null;
  const previewHasSignature = Boolean(
    previewStopProgress?.hasSignature || previewStopProgress?.signedAt,
  );
  const previewPhotoCount = previewStopProgress?.goodsPhotoCount ?? 0;

  useEffect(() => {
    setLocalSignaturePreview(null);
    setLocalPhotoPreviews([]);
    setRemoteSignatureUrl(null);
    setRemotePhotoUrls([]);
    setSignerName('');
    setAttestPresent(false);
    setOdometerEndKm('');
    setHasSignatureStroke(false);
    for (const url of activeBlobUrlsRef.current) URL.revokeObjectURL(url);
    activeBlobUrlsRef.current = [];
  }, [tripId, previewStopId]);

  useEffect(() => {
    setSafetyChecked({});
  }, [tripId]);

  useEffect(() => {
    return () => {
      for (const url of activeBlobUrlsRef.current) URL.revokeObjectURL(url);
      activeBlobUrlsRef.current = [];
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const nextBlobUrls: string[] = [];

    async function loadPreviews() {
      if (!tripId || !previewStopId) {
        setRemoteSignatureUrl(null);
        setRemotePhotoUrls([]);
        return;
      }

      let nextSignatureUrl: string | null = null;
      if (previewHasSignature) {
        try {
          const blob = await fetchTripPodArtifactBlob(tripId, previewStopId, 'signature');
          if (cancelled) return;
          const url = URL.createObjectURL(blob);
          nextBlobUrls.push(url);
          nextSignatureUrl = url;
        } catch {
          // Keep local signature preview if remote fetch fails.
        }
      }

      const nextPhotoUrls: string[] = [];
      for (let i = 0; i < previewPhotoCount; i += 1) {
        try {
          const blob = await fetchTripPodArtifactBlob(tripId, previewStopId, 'photo', i);
          if (cancelled) return;
          const url = URL.createObjectURL(blob);
          nextBlobUrls.push(url);
          nextPhotoUrls.push(url);
        } catch {
          // Skip missing individual photos; keep ones that loaded.
        }
      }

      if (cancelled) {
        for (const url of nextBlobUrls) URL.revokeObjectURL(url);
        return;
      }

      const previousUrls = activeBlobUrlsRef.current;
      activeBlobUrlsRef.current = nextBlobUrls;
      setRemoteSignatureUrl(previewHasSignature ? nextSignatureUrl : null);
      setRemotePhotoUrls(previewPhotoCount > 0 ? nextPhotoUrls : []);
      for (const url of previousUrls) URL.revokeObjectURL(url);
    }

    void loadPreviews();
    return () => {
      cancelled = true;
      // Only revoke URLs created by this run if they were not committed to activeBlobUrlsRef.
      for (const url of nextBlobUrls) {
        if (!activeBlobUrlsRef.current.includes(url)) {
          URL.revokeObjectURL(url);
        }
      }
    };
  }, [tripId, previewStopId, previewHasSignature, previewPhotoCount]);

  async function refresh() {
    await qc.invalidateQueries({ queryKey: ['trips', tripId] });
    await qc.invalidateQueries({ queryKey: ['trips', 'mine'] });
  }

  async function refreshTripStatus(): Promise<string | undefined> {
    await refresh();
    const fresh = await qc.fetchQuery({
      queryKey: ['trips', tripId],
      queryFn: () => getDriverTrip(tripId),
    });
    return fresh.status;
  }

  async function uploadBreakdownPhoto(file: File) {
    const companyId = me.data?.company?.id;
    if (!companyId) {
      setPhotoError(t('documentsUpload.errorNoCompany'));
      return;
    }
    if (file.type === 'application/pdf') {
      setPhotoError(t('trips.reportPhotoHint'));
      return;
    }
    setPhotoUploading(true);
    setPhotoError(null);
    setPhotoDocumentId(null);
    try {
      const uploaded = await uploadAndConfirmDocument({
        companyId,
        docType: 'OTHER',
        file,
        filenameFallback: 'breakdown',
      });
      setPhotoDocumentId(uploaded.id);
    } catch (err) {
      setPhotoError(getErrorDetail(err));
    } finally {
      setPhotoUploading(false);
    }
  }

  const report = useMutation({
    mutationFn: () =>
      openTripException({
        tripId,
        kind: reportKind,
        reasonCode: reportReason.trim() || undefined,
        note: reportNote.trim(),
        gpsLat: tripQuery.data?.latestLocation?.lat,
        gpsLng: tripQuery.data?.latestLocation?.lng,
        photoDocumentId: photoDocumentId ?? undefined,
      }),
    onSuccess: async (res) => {
      setShowReport(false);
      setReportNote('');
      setReportReason('');
      setPhotoDocumentId(null);
      setPhotoError(null);
      setMsg(
        res.forceOffline
          ? t('trips.reportSuccessOffline')
          : t('trips.reportSuccess'),
      );
      await refresh();
    },
    onError: (e) => reportTripError(e),
  });

  const safetyCheckedIds = TRIP_SAFETY_CHECK_ITEMS.map((item) => item.id).filter(
    (id) => safetyChecked[id],
  );
  const allSafetyItemsChecked = hasAllTripSafetyCheckItems(safetyCheckedIds);

  const safety = useMutation({
    mutationFn: (passed: boolean) =>
      tripSafetyCheck(tripId, passed, {
        checkedItemIds: safetyCheckedIds,
      }),
    onSuccess: async (_data, passed) => {
      setMsg(t('trips.msgSafetyUpdated'));
      if (passed) setSafetyChecked({});
      await refresh();
    },
    onError: (e) => reportTripError(e),
  });

  const mass = useMutation({
    mutationFn: () => tripMassCheck(tripId, Number(massKg)),
    onSuccess: async () => {
      setMsg(t('trips.msgMassOk'));
      await refresh();
    },
    onError: (e) => reportTripError(e),
  });

  const start = useMutation({
    mutationFn: () => tripStart(tripId, Number(odometerStartKm)),
    onSuccess: async () => {
      setMsg(t('trips.msgTripStarted'));
      await refresh();
    },
    onError: (e) => reportTripError(e),
  });

  const brk = useMutation({
    mutationFn: (onBreak: boolean) => tripBreak(tripId, onBreak),
    onSuccess: async () => {
      await refresh();
      await qc.invalidateQueries({ queryKey: ['driver', 'ewd'] });
    },
    onError: (e) => reportTripError(e),
  });

  const loc = useMutation({
    mutationFn: async () => {
      if (!isMockGpsEnabled()) {
        throw new Error('Mock GPS is disabled in production.');
      }
      const stops = tripQuery.data?.job?.stops ?? [];
      const progress = tripQuery.data?.stopsProgress ?? [];
      // Match server evaluateGeofence active-stop rules (dwell until exit).
      const active =
        stops.find((s) => {
          const p = progress.find(
            (sp) => sp.jobStopId === s.id || sp.stop?.sequence === s.sequence,
          );
          if (!p?.arrivalRecorded) return true;
          if (p.enteredAt && !p.exitedAt) return true;
          return false;
        }) ??
        stops.find((s) => s.lat != null && s.lng != null) ??
        stops[0];
      const lat = active?.lat ?? -37.82;
      const lng = active?.lng ?? 144.97;
      const progressRow = active?.id
        ? progress.find((sp) => sp.jobStopId === active.id)
        : undefined;
      const isDropoff = String(active?.stopType ?? '').toUpperCase() === 'DROPOFF';
      const dwelling = Boolean(progressRow?.enteredAt && !progressRow?.exitedAt);
      // Still at pickup/drop dwell → mock "drive away" (outside) so the next stop unlocks.
      if (dwelling) {
        return tripLocation(tripId, lat + 0.01, lng + 0.01); // ~1km outside
      }
      // Dropoff before approaching notify: stay outside so Notify approaching stays available.
      const keepOutsideForNotify =
        isDropoff && !progressRow?.approachingNotifiedAt && !progressRow?.enteredAt;
      if (keepOutsideForNotify) {
        return tripLocation(tripId, lat + 0.006, lng + 0.006); // ~600m outside
      }
      // Enter geofence: antiBounceSamples default is 2 — send two inside samples in one tap.
      const insideLat = lat + 0.00005;
      const insideLng = lng + 0.00005;
      await tripLocation(tripId, insideLat, insideLng);
      return tripLocation(tripId, insideLat, insideLng);
    },
    onSuccess: async (result) => {
      const geofence = (result as { geofence?: { entered?: boolean; stopType?: string } })
        ?.geofence;
      setMsg(
        geofence?.entered && String(geofence.stopType ?? '').toUpperCase() === 'DROPOFF'
          ? t('trips.msgLocationAtDropoff')
          : t('trips.msgLocationPingSent'),
      );
      await refresh();
    },
    onError: (e) => reportTripError(e),
  });

  const arriveAtPickup = useMutation({
    mutationFn: async (entry: RunSheetStop) => {
      if (entry.stop.lat == null || entry.stop.lng == null) {
        throw new Error(t('trips.arriveAtDropoffNoCoords'));
      }
      const stopPoint = { lat: Number(entry.stop.lat), lng: Number(entry.stop.lng) };
      const { coords: device, errorCode } = await readDevicePositionResult();
      const allowMock = isMockGpsEnabled();
      let point: { lat: number; lng: number };
      if (allowMock) {
        const useDevice =
          device != null && distanceMeters(device, stopPoint) <= 200;
        point = useDevice && device
          ? device
          : { lat: stopPoint.lat + 0.00005, lng: stopPoint.lng + 0.00005 };
      } else {
        if (!device) {
          throw new Error(formatGpsUnavailableMessage(errorCode));
        }
        point = device;
      }
      try {
        const result = await pingLocationTwice(tripId, point.lat, point.lng);
        if (!allowMock) {
          if (
            entry.stop.id &&
            result?.geofence?.activeStopId &&
            result.geofence.activeStopId !== entry.stop.id
          ) {
            throw new Error(
              t('trips.wrongActiveStopPickup', {
                defaultValue: 'Complete the earlier active stop before marking arrival at this stop.',
              }),
            );
          }
          if (!result?.geofence?.entered && !result?.geofence?.inside) {
            const dist = formatDistanceShort(distanceMeters(point, stopPoint));
            throw new Error(
              t('trips.outsideGeofencePickup', {
                defaultValue: `Your GPS shows you are ~${dist} from the pickup site. Drive inside the site boundary and tap again.`,
                distance: dist,
              }),
            );
          }
        }
      } catch (err) {
        if (isOfflineNetworkError(err)) {
          await enqueueOfflineMutation({
            tripId,
            kind: 'TRIP_ARRIVE_PICKUP',
            payload: { lat: point.lat, lng: point.lng, jobStopId: entry.stop.id ?? null },
          });
          await refreshQueuedCount();
          return { ...entry, offlineQueued: true as const };
        }
        throw err;
      }
      return entry;
    },
    onSuccess: async (entry) => {
      if ('offlineQueued' in entry && entry.offlineQueued) {
        setMsg(
          t('trips.offlineQueuedAction', {
            defaultValue: 'Saved offline — will sync automatically when signal returns.',
          }),
        );
        return;
      }
      setMsg(
        t('trips.msgArrivedAtPickup', {
          defaultValue: 'Arrived at {{role}} — free-wait timer started.',
          role: entry.roleLabel,
        }),
      );
      await refresh();
    },
    onError: (e) => reportTripError(e),
  });

  const departStop = useMutation({
    mutationFn: async (entry: RunSheetStop) => {
      if (entry.stop.lat == null || entry.stop.lng == null) {
        throw new Error(t('trips.leaveDropoffNoDwell'));
      }
      const stopPoint = { lat: Number(entry.stop.lat), lng: Number(entry.stop.lng) };
      const { coords: device, errorCode } = await readDevicePositionResult();
      const allowMock = isMockGpsEnabled();
      const farEnough =
        device != null && distanceMeters(device, stopPoint) >= 200;
      let point: { lat: number; lng: number };
      if (allowMock) {
        point = farEnough && device
          ? device
          : { lat: stopPoint.lat + 0.01, lng: stopPoint.lng + 0.01 };
      } else {
        if (!device) {
          throw new Error(formatGpsUnavailableMessage(errorCode));
        }
        if (!farEnough) {
          throw new Error(
            t('trips.stillInsideSite', {
              defaultValue:
                'Your GPS is still inside the site (<200 m). Pull clear of the site gate, stop safely, and tap again.',
            }),
          );
        }
        point = device;
      }
      try {
        const result = await pingLocationTwice(tripId, point.lat, point.lng);
        if (!allowMock && result?.geofence?.inside) {
          throw new Error(
            t('trips.stillInsideSite', {
              defaultValue:
                'Your GPS is still inside the site boundary. Pull clear of the site gate, stop safely, and tap again.',
            }),
          );
        }
      } catch (err) {
        if (isOfflineNetworkError(err)) {
          await enqueueOfflineMutation({
            tripId,
            kind: 'TRIP_DEPART_STOP',
            payload: { lat: point.lat, lng: point.lng, jobStopId: entry.stop.id ?? null },
          });
          await refreshQueuedCount();
          return { ...entry, offlineQueued: true as const };
        }
        throw err;
      }
      return entry;
    },
    onSuccess: async (entry) => {
      if ('offlineQueued' in entry && entry.offlineQueued) {
        setMsg(
          t('trips.offlineQueuedAction', {
            defaultValue: 'Saved offline — will sync automatically when signal returns.',
          }),
        );
        return;
      }
      await refresh();
      setMsg(
        t('trips.msgDepartedPickup', {
          defaultValue: 'Departed {{role}} — proceeding to next stop.',
          role: entry.roleLabel,
        }),
      );
    },
    onError: (e) => reportTripError(e),
  });

  const notifyApproaching = useMutation({
    mutationFn: (jobStopId?: string) => tripNotifyApproaching(tripId, jobStopId),
    onSuccess: async () => {
      setMsg(t('trips.notifyApproachingDone'));
      await refresh();
    },
    onError: (e) => reportTripError(e),
  });

  /**
   * “I’ve arrived”: in dev/QA (`isMockGpsEnabled`), closes unfinished prior stops
   * and falls back to drop pin; in production, requires real device GPS and prior
   * stops completed in order.
   */
  const arriveAtDropoff = useMutation({
    mutationFn: async () => {
      const { coords: device, errorCode } = await readDevicePositionResult();
      try {
        return await arriveAtDropoffViaGeofence(tripId, device, distanceMeters);
      } catch (err) {
        const code = err instanceof Error ? err.message : String(err);
        if (code === 'GPS_UNAVAILABLE') {
          throw new Error(formatGpsUnavailableMessage(errorCode));
        }
        if (code === 'NO_DROPOFF') {
          throw new Error(t('trips.arriveAtDropoffNoDropHint'));
        }
        if (code === 'DROPOFF_NO_COORDS') {
          throw new Error(t('trips.arriveAtDropoffNoCoords'));
        }
        if (code.startsWith('PRIOR_STOP_INCOMPLETE:')) {
          const place = code.slice('PRIOR_STOP_INCOMPLETE:'.length);
          throw new Error(
            t('trips.arriveAtDropoffPriorIncomplete', {
              defaultValue:
                'Complete arrival and departure at earlier stop ({{place}}) before marking drop-off arrival.',
              place,
            }),
          );
        }
        if (code.startsWith('ARRIVAL_OUTSIDE_GEOFENCE:')) {
          const meters = Number(code.slice('ARRIVAL_OUTSIDE_GEOFENCE:'.length)) || 0;
          const dist = formatDistanceShort(meters);
          throw new Error(
            t('trips.outsideGeofenceDropoff', {
              defaultValue: `Your GPS shows you are ~${dist} from the drop-off site. Drive inside the site boundary and tap again.`,
              distance: dist,
            }),
          );
        }
        if (code.startsWith('PRIOR_STOP_NO_COORDS:')) {
          const place = code.slice('PRIOR_STOP_NO_COORDS:'.length);
          throw new Error(
            t('trips.arriveAtDropoffPriorNoCoords', {
              defaultValue:
                'Earlier stop {{place}} has no map coordinates, so drop-off arrival is blocked. Ask Ops to fix stop coordinates.',
              place,
            }),
          );
        }
        if (code.startsWith('ARRIVAL_NOT_DROPOFF:')) {
          const stopType = code.slice('ARRIVAL_NOT_DROPOFF:'.length);
          throw new Error(
            t('trips.arriveAtDropoffStillBlocked', {
              defaultValue:
                'Still recorded on {{stopType}}, not At drop-off. Tap I’ve arrived again (earlier stops are closed first), or use Update GPS / I’ve left on the earlier stop.',
              stopType,
            }),
          );
        }
        if (isOfflineNetworkError(err) && device) {
          await enqueueOfflineMutation({
            tripId,
            kind: 'TRIP_ARRIVE_DROPOFF',
            payload: { lat: device.lat, lng: device.lng },
          });
          await refreshQueuedCount();
          return { offlineQueued: true as const };
        }
        throw err;
      }
    },
    onSuccess: async (res) => {
      if (res && typeof res === 'object' && 'offlineQueued' in res) {
        setMsg(
          t('trips.offlineQueuedAction', {
            defaultValue: 'Saved offline — will sync automatically when signal returns.',
          }),
        );
        return;
      }
      setMsg(t('trips.msgLocationAtDropoff'));
      await refresh();
    },
    onError: (e) => reportTripError(e, t('trips.arriveAtDropoffFailed')),
  });

  const podSign = useMutation({
    mutationFn: async (payload: {
      jobStopId: string;
      signerName: string;
      signatureDataUrl: string;
      receiverPresentAttested: boolean;
    }) => {
      try {
        return await tripPodSignature(tripId, payload);
      } catch (err) {
        if (isOfflineNetworkError(err)) {
          await enqueueOfflineMutation({
            tripId,
            kind: 'TRIP_POD_SIGN',
            payload: { ...payload },
          });
          await refreshQueuedCount();
          return { offlineQueued: true as const };
        }
        throw err;
      }
    },
    onSuccess: async (data, payload) => {
      setLocalSignaturePreview(payload.signatureDataUrl);
      if (data && typeof data === 'object' && 'offlineQueued' in data) {
        setMsg(
          t('trips.podSignatureQueuedOffline', {
            defaultValue: 'Signature saved offline on device — will upload automatically when online.',
          }),
        );
        return;
      }
      setMsg(t('trips.podSignatureSaved'));
      await refresh();
    },
    onError: (e) => reportTripError(e),
  });

  const podPhoto = useMutation({
    mutationFn: async (payload: { jobStopId: string; photoDataUrl: string }) => {
      try {
        return await tripPodPhoto(tripId, payload);
      } catch (err) {
        if (isOfflineNetworkError(err)) {
          await enqueueOfflineMutation({
            tripId,
            kind: 'TRIP_POD_PHOTO',
            payload: { ...payload },
          });
          await refreshQueuedCount();
          return { offlineQueued: true as const };
        }
        throw err;
      }
    },
    onSuccess: async (data, payload) => {
      setLocalPhotoPreviews((prev) => [...prev, payload.photoDataUrl]);
      if (data && typeof data === 'object' && 'offlineQueued' in data) {
        setMsg(
          t('trips.podPhotoQueuedOffline', {
            defaultValue: 'POD photo saved offline on device — will upload automatically when online.',
          }),
        );
        return;
      }
      setMsg(t('trips.podPhotoUploaded'));
      await refresh();
    },
    onError: (e) => reportTripError(e),
  });

  const persistOfflineQueue = (
    next: Array<{ jobStopId: string | null; inductionReference: string | null; queuedAt: string }>,
  ) => {
    setPendingOfflineInductions(next);
    if (!tripId) return;
    try {
      if (next.length === 0) {
        localStorage.removeItem(`clox.trip.induction.pending.${tripId}`);
      } else {
        localStorage.setItem(`clox.trip.induction.pending.${tripId}`, JSON.stringify(next));
      }
    } catch {
      // ignore storage errors
    }
  };

  // Client spec (#7): auto-sync queued offline induction confirmations when signal returns
  useEffect(() => {
    if (!tripId || pendingOfflineInductions.length === 0) return;
    const flush = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const remaining: typeof pendingOfflineInductions = [];
      let syncedCount = 0;
      let droppedInvalid = false;
      for (const item of pendingOfflineInductions) {
        try {
          await confirmTripInduction(tripId, {
            jobStopId: item.jobStopId,
            inductionReference: item.inductionReference,
          });
          syncedCount += 1;
        } catch (err) {
          const status =
            err && typeof err === 'object' && 'response' in err
              ? (err as { response?: { status?: number } }).response?.status
              : undefined;
          if (status != null && status >= 400 && status < 500) {
            droppedInvalid = true;
            reportTripError(err);
          } else {
            remaining.push(item);
          }
        }
      }
      if (syncedCount > 0 || droppedInvalid) {
        persistOfflineQueue(remaining);
        if (syncedCount > 0) {
          setMsg(
            t('jobs.induction.offlineSynced', {
              defaultValue: 'Offline site induction confirmation synced.',
            }),
          );
          await qc.invalidateQueries({ queryKey: ['trips', tripId] });
          await qc.invalidateQueries({ queryKey: ['trips', 'mine'] });
        }
      }
    };
    void flush();
    window.addEventListener('online', flush);
    return () => window.removeEventListener('online', flush);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- flush reacts to queue & tripId
  }, [tripId, pendingOfflineInductions.length]);

  const confirmInductionMut = useMutation({
    mutationFn: async (vars?: { jobStopId?: string | null; inductionReference?: string | null }) => {
      const payload = {
        jobStopId: vars?.jobStopId ?? null,
        inductionReference: (vars?.inductionReference ?? inductionRef).trim() || null,
      };
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const next = [
          ...pendingOfflineInductions.filter((x) => x.jobStopId !== payload.jobStopId),
          { ...payload, queuedAt: new Date().toISOString() },
        ];
        persistOfflineQueue(next);
        return { queuedOffline: true as const };
      }
      try {
        await confirmTripInduction(tripId, payload);
        return { queuedOffline: false as const };
      } catch (err) {
        const isNetworkError =
          !(err && typeof err === 'object' && 'response' in err && (err as { response?: unknown }).response);
        if (isNetworkError) {
          const next = [
            ...pendingOfflineInductions.filter((x) => x.jobStopId !== payload.jobStopId),
            { ...payload, queuedAt: new Date().toISOString() },
          ];
          persistOfflineQueue(next);
          return { queuedOffline: true as const };
        }
        throw err;
      }
    },
    onSuccess: async (res, vars) => {
      if (vars?.jobStopId) {
        setStopInductionRefs((prev) => {
          const next = { ...prev };
          delete next[vars.jobStopId!];
          return next;
        });
      } else {
        setInductionRef('');
      }
      if (res.queuedOffline) {
        setMsg(
          t('jobs.induction.queuedOfflineNotice', {
            defaultValue: 'Saved offline — will sync automatically when signal returns.',
          }),
        );
        return;
      }
      setMsg(
        t('jobs.induction.confirmSuccess', {
          defaultValue: 'Site induction marked as completed.',
        }),
      );
      await qc.invalidateQueries({ queryKey: ['trips', tripId] });
      await qc.invalidateQueries({ queryKey: ['trips', 'mine'] });
    },
    onError: (e) => reportTripError(e),
  });

  const podFinalize = useMutation({
    mutationFn: async (payload: { jobStopId: string; odometerEndKm?: number }) => {
      try {
        return await tripPodFinalize(tripId, payload.jobStopId, {
          odometerEndKm: payload.odometerEndKm,
        });
      } catch (err) {
        if (isOfflineNetworkError(err)) {
          await enqueueOfflineMutation({
            tripId,
            kind: 'TRIP_POD_FINALIZE',
            payload: { ...payload },
          });
          await refreshQueuedCount();
          return { offlineQueued: true as const };
        }
        throw err;
      }
    },
    onSuccess: async (result) => {
      if (result && typeof result === 'object' && 'offlineQueued' in result) {
        setMsg(
          t('trips.podFinalizeQueuedOffline', {
            defaultValue:
              'POD finalization queued offline — will submit in order as soon as signal returns.',
          }),
        );
        return;
      }
      const status =
        (result as { status?: string } | undefined)?.status ??
        (await refreshTripStatus());
      if (status !== 'COMPLETED') {
        setPodStopId(null);
        setSignerName('');
        setAttestPresent(false);
        setLocalSignaturePreview(null);
        setLocalPhotoPreviews([]);
      }
      setMsg(
        status === 'COMPLETED'
          ? t('trips.podFinalizedTripComplete', {
              defaultValue:
                'POD finalized and confirmation emails sent successfully. Trip completed!',
            })
          : t('trips.podFinalizedLeaveHint', {
              defaultValue:
                'POD finalized and confirmation emails sent successfully. Tap I’ve left drop-off to finish the trip.',
            }),
      );
    },
    onError: (e) => reportTripError(e),
  });

  /**
   * After POD (or while dwelling): send outside samples so geofence sets exitedAt
   * and completeTripIfReady can finish the trip when all gates clear.
   */
  const leaveDropoff = useMutation({
    mutationFn: async () => {
      const stops = tripQuery.data?.job?.stops ?? [];
      const progress = tripQuery.data?.stopsProgress ?? [];
      const dwelling =
        stops.find((s) => {
          const p = s.id
            ? progress.find((sp) => sp.jobStopId === s.id)
            : progress.find((sp) => sp.stop?.sequence === s.sequence);
          return Boolean(p?.enteredAt && !p?.exitedAt);
        }) ?? null;
      if (!dwelling || dwelling.lat == null || dwelling.lng == null) {
        throw new Error(t('trips.leaveDropoffNoDwell'));
      }
      const stopPoint = { lat: Number(dwelling.lat), lng: Number(dwelling.lng) };
      const { coords: device, errorCode } = await readDevicePositionResult();
      const allowMock = isMockGpsEnabled();
      const farEnough =
        device != null && distanceMeters(device, stopPoint) >= 200;
      let point: { lat: number; lng: number };
      if (allowMock) {
        // ~1 km outside when GPS still near/unavailable (dev/QA) — clear of typical radius.
        point = farEnough && device
          ? device
          : { lat: stopPoint.lat + 0.01, lng: stopPoint.lng + 0.01 };
      } else {
        if (!device) {
          throw new Error(formatGpsUnavailableMessage(errorCode));
        }
        if (!farEnough) {
          throw new Error(
            t('trips.stillInsideSite', {
              defaultValue:
                'Your GPS is still inside the site (<200 m). Pull clear of the site gate, stop safely, and tap again.',
            }),
          );
        }
        point = device;
      }
      try {
        const result = await pingLocationTwice(tripId, point.lat, point.lng);
        if (!allowMock && result?.geofence?.inside) {
          throw new Error(
            t('trips.stillInsideSite', {
              defaultValue:
                'Your GPS is still inside the site boundary. Pull clear of the site gate, stop safely, and tap again.',
            }),
          );
        }
        return result;
      } catch (err) {
        if (isOfflineNetworkError(err)) {
          await enqueueOfflineMutation({
            tripId,
            kind: 'TRIP_LEAVE_DROPOFF',
            payload: { lat: point.lat, lng: point.lng },
          });
          await refreshQueuedCount();
          return { offlineQueued: true as const };
        }
        throw err;
      }
    },
    onSuccess: async (res) => {
      if (res && typeof res === 'object' && 'offlineQueued' in res) {
        setMsg(
          t('trips.offlineQueuedAction', {
            defaultValue: 'Saved offline — will sync automatically when signal returns.',
          }),
        );
        return;
      }
      const status = await refreshTripStatus();
      setMsg(
        status === 'COMPLETED'
          ? t('trips.msgLeftDropoffTripComplete')
          : t('trips.msgLeftDropoff'),
      );
    },
    onError: (e) => reportTripError(e, t('trips.leaveDropoffFailed')),
  });

  const fuelLogMutation = useMutation({
    mutationFn: () => {
      const liters = Number(fuelLiters);
      const amountAud = Number(fuelAmountAud);
      const odo = fuelOdometerKm.trim() ? Math.round(Number(fuelOdometerKm)) : undefined;
      if (!Number.isFinite(liters) || liters <= 0) {
        throw new Error(t('trips.fuelLitersInvalid', { defaultValue: 'Enter valid fuel litres.' }));
      }
      if (!Number.isFinite(amountAud) || amountAud <= 0) {
        throw new Error(t('trips.fuelAmountInvalid', { defaultValue: 'Enter valid total amount (AUD).' }));
      }
      return logDriverTripFuel(tripId, {
        liters,
        amountAud,
        ...(odo && Number.isFinite(odo) && odo > 0 ? { odometerKm: odo } : {}),
        ...(fuelNotes.trim() ? { notes: fuelNotes.trim() } : {}),
      });
    },
    onSuccess: () => {
      toast.success(
        t('trips.fuelLoggedSuccess', {
          defaultValue: 'Fuel fill-up logged and sent to your carrier’s fleet records.',
        }),
      );
      setShowFuelForm(false);
      setFuelLiters('');
      setFuelAmountAud('');
      setFuelOdometerKm('');
      setFuelNotes('');
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const defectMutation = useMutation({
    mutationFn: () => {
      const summary = defectSummary.trim();
      const odo = defectOdometerKm.trim() ? Math.round(Number(defectOdometerKm)) : undefined;
      if (summary.length < 3) {
        throw new Error(
          t('trips.defectSummaryRequired', {
            defaultValue: 'Describe the vehicle defect (at least 3 characters).',
          }),
        );
      }
      return reportDriverTripDefect(tripId, {
        summary,
        severity: defectSeverity,
        ...(odo && Number.isFinite(odo) && odo > 0 ? { odometerKm: odo } : {}),
      });
    },
    onSuccess: (res) => {
      toast.success(
        res.vehicleGrounded
          ? t('trips.defectUnsafeSuccess', {
              defaultValue: 'Unsafe defect reported — carrier notified and truck placed in maintenance.',
            })
          : t('trips.defectAdvisorySuccess', {
              defaultValue: 'Defect reported and added to your carrier’s maintenance queue.',
            }),
      );
      setShowDefectForm(false);
      setDefectSummary('');
      setDefectSeverity('ADVISORY');
      setDefectOdometerKm('');
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const downloadDocMutation = useMutation({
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
    onError: (err) => setMsg(getErrorDetail(err)),
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#10192b';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
  }, [podStopId]);

  // Phase 3: cache site induction link locally so the driver can still open it with poor signal on site
  useEffect(() => {
    if (!tripId) return;
    const status = tripQuery.data?.status;
    if (status === 'COMPLETED' || status === 'CANCELLED') {
      try {
        localStorage.removeItem(`clox.trip.induction.${tripId}`);
      } catch {
        // ignore storage errors
      }
      return;
    }
    const url = tripQuery.data?.siteAccess?.inductionUrl;
    if (!url) return;
    try {
      localStorage.setItem(
        `clox.trip.induction.${tripId}`,
        JSON.stringify({
          url,
          notes: tripQuery.data?.siteAccess?.inductionNotes ?? null,
          deadlineAt: tripQuery.data?.inductionDeadlineAt ?? null,
        }),
      );
    } catch {
      // ignore storage quota / private-mode errors
    }
  }, [
    tripId,
    tripQuery.data?.status,
    tripQuery.data?.siteAccess?.inductionUrl,
    tripQuery.data?.siteAccess?.inductionNotes,
    tripQuery.data?.inductionDeadlineAt,
  ]);

  if (role !== AppRole.DRIVER) return <Navigate to="/" replace />;
  if (tripQuery.isLoading) return <LoadingBlock label={t('trips.loadingDetail')} />;
  if (tripQuery.isError || !tripQuery.data) {
    let cachedInduction: { url: string; notes: string | null; deadlineAt: string | null } | null =
      null;
    try {
      const raw = tripId ? localStorage.getItem(`clox.trip.induction.${tripId}`) : null;
      if (raw) {
        const parsed = JSON.parse(raw) as {
          url?: unknown;
          notes?: unknown;
          deadlineAt?: unknown;
        };
        if (typeof parsed.url === 'string' && parsed.url.startsWith('https://')) {
          cachedInduction = {
            url: parsed.url,
            notes: typeof parsed.notes === 'string' ? parsed.notes : null,
            deadlineAt: typeof parsed.deadlineAt === 'string' ? parsed.deadlineAt : null,
          };
        }
      }
    } catch {
      cachedInduction = null;
    }
    return (
      <div className="space-y-4">
        <Notice tone="error">{getErrorDetail(tripQuery.error)}</Notice>
        {cachedInduction ? (
          <div className="rounded-clox-md border border-clox-border bg-clox-surface p-3.5">
            <p className="text-sm font-semibold text-clox-ink">
              {t('jobs.induction.driverCardTitle', { defaultValue: 'Site Induction' })}
            </p>
            <p className="mt-0.5 text-xs text-clox-mute">
              {t('jobs.induction.cachedOfflineHint', {
                defaultValue: 'Saved locally for weak-signal access on site.',
              })}
            </p>
            {cachedInduction.notes ? (
              <p className="mt-1 text-xs text-clox-mute">{cachedInduction.notes}</p>
            ) : null}
            <div className="mt-2">
              <a
                href={cachedInduction.url}
                target="_blank"
                rel="noopener noreferrer"
                className="clox-btn clox-btn-secondary clox-btn-sm inline-flex items-center"
              >
                {t('jobs.induction.openLink', { defaultValue: 'Open induction link ↗' })}
              </a>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  const tripData = tripQuery.data;
  const declared =
    tripData.declaredMassKg ?? tripData.job?.chargeableWeightKg ?? tripData.job?.deadWeightKg ?? 0;
  const startLocked = !tripData.gates.canStart;
  const runSheet = buildOrderedRunSheet(tripData.job?.stops, tripData.stopsProgress, {
    tripCompleted: tripData.status === 'COMPLETED',
  });
  const activeRunSheetStop = runSheet.find((s) => s.isActive) ?? null;
  const isLastRunSheetStop =
    Boolean(activeRunSheetStop) &&
    runSheet.length > 0 &&
    activeRunSheetStop?.key === runSheet[runSheet.length - 1]?.key;
  const dropoffStops = (tripData.job?.stops ?? []).filter(
    (s) => String(s.stopType).toUpperCase() === 'DROPOFF',
  );
  const progressByStop = new Map(
    (tripData.stopsProgress ?? []).map((p) => [p.jobStopId, p] as const),
  );
  const dropoffProgress = (tripData.stopsProgress ?? []).filter(
    (p) =>
      String(p.stop?.stopType ?? '').toUpperCase() === 'DROPOFF' ||
      dropoffStops.some((s) => s.id === p.jobStopId),
  );
  /** Match API: pick next dropoff that is not yet notified and not yet arrived. */
  const eligibleNotifyStop = dropoffStops.find((s) => {
    const p = s.id
      ? progressByStop.get(s.id)
      : dropoffProgress.find((sp) => sp.stop?.sequence === s.sequence);
    if (p?.approachingNotifiedAt) return false;
    if (p?.enteredAt || p?.exitedAt) return false;
    return true;
  });
  const eligibleNotifyRunSheetStop = eligibleNotifyStop
    ? runSheet.find(
        (entry) =>
          (eligibleNotifyStop.id && entry.stop.id === eligibleNotifyStop.id) ||
          entry.stop.sequence === eligibleNotifyStop.sequence,
      ) ?? null
    : null;
  const notifyBlockedByPriorPickup = hasUnfinishedPriorPickup(
    runSheet,
    eligibleNotifyRunSheetStop,
  );
  const notifyDisabledReason = !tripData.startedAt
    ? 'not_started'
    : tripData.status === 'COMPLETED' || tripData.status === 'CANCELLED'
      ? 'finished'
      : dropoffStops.length === 0
        ? 'no_dropoff'
        : notifyBlockedByPriorPickup
          ? 'prior_pickup_pending'
          : dropoffStops.every((s) => {
                const p = s.id
                  ? progressByStop.get(s.id)
                  : dropoffProgress.find((sp) => sp.stop?.sequence === s.sequence);
                return Boolean(p?.approachingNotifiedAt);
              })
            ? 'already_sent'
            : dropoffStops.every((s) => {
                  const p = s.id
                    ? progressByStop.get(s.id)
                    : dropoffProgress.find((sp) => sp.stop?.sequence === s.sequence);
                  return Boolean(p?.enteredAt || p?.exitedAt);
                })
              ? 'already_at_drop'
              : eligibleNotifyStop
                ? null
                : 'unavailable';
  const canNotifyApproaching = notifyDisabledReason === null;

  const dwellingProgress =
    (tripData.stopsProgress ?? []).find((p) => Boolean(p.enteredAt) && !p.exitedAt) ??
    null;
  const dwellingStopMeta = dwellingProgress
    ? (tripData.job?.stops ?? []).find((s) => s.id === dwellingProgress.jobStopId) ??
      dwellingProgress.stop
    : null;
  const dwellingIsDropoff =
    String(
      dwellingStopMeta && 'stopType' in dwellingStopMeta
        ? dwellingStopMeta.stopType
        : dwellingProgress?.stop?.stopType ?? '',
    ).toUpperCase() === 'DROPOFF';

  /** Next dropoff that has not entered geofence yet — target for “I’ve arrived”. */
  const eligibleArriveStop = dropoffStops.find((s) => {
    const p = s.id
      ? progressByStop.get(s.id)
      : dropoffProgress.find((sp) => sp.stop?.sequence === s.sequence);
    if (p?.enteredAt || p?.exitedAt) return false;
    return s.lat != null && s.lng != null;
  });
  const arriveDisabledReason = !tripData.startedAt
    ? 'not_started'
    : tripData.status === 'COMPLETED' || tripData.status === 'CANCELLED'
      ? 'finished'
      : dropoffStops.length === 0
        ? 'no_dropoff'
        : dwellingIsDropoff ||
            dropoffProgress.some((p) => Boolean(p.enteredAt) && !p.exitedAt)
          ? 'already_at_drop'
          : !eligibleArriveStop
            ? dropoffStops.every((s) => {
                  const p = s.id
                    ? progressByStop.get(s.id)
                    : dropoffProgress.find((sp) => sp.stop?.sequence === s.sequence);
                  return Boolean(p?.enteredAt || p?.exitedAt);
                })
              ? 'already_at_drop'
              : 'no_coords'
            : null;
  const canArriveAtDropoff = arriveDisabledReason === null;

  /**
   * Show POD capture ONLY while dwelling at a drop-off (so multi-drop jobs never show
   * Drop-off 2's POD form while still driving from Drop-off 1), or read-only when completed.
   */
  const showPodCapture =
    Boolean(tripData.startedAt) &&
    ((dwellingIsDropoff && Boolean(dwellingProgress)) ||
      (tripData.status === 'COMPLETED' &&
        dropoffProgress.some((p) => Boolean(p.enteredAt) || p.podStatus !== 'PENDING')));

  const activePodStopIdResolved =
    (dwellingIsDropoff && dwellingProgress?.jobStopId) ||
    podStopId ||
    dropoffProgress.find((p) => p.podStatus !== 'FINALIZED')?.jobStopId ||
    dropoffProgress[0]?.jobStopId ||
    dropoffStops.find((s) => {
      if (!s.id) return false;
      const p = progressByStop.get(s.id);
      return !p || p.podStatus !== 'FINALIZED';
    })?.id ||
    dropoffStops[0]?.id ||
    null;
  const activePodStop =
    (activePodStopIdResolved
      ? progressByStop.get(activePodStopIdResolved) ?? null
      : null) ??
    dropoffProgress.find((p) => p.podStatus !== 'FINALIZED') ??
    dropoffProgress[0] ??
    null;
  const activePodStopId = activePodStopIdResolved;
  const activePodRunSheetStop =
    (activePodStopId
      ? runSheet.find((entry) => entry.stop.id === activePodStopId) ?? null
      : null) ?? null;
  const activePodStatus = activePodStop?.podStatus ?? 'PENDING';
  const activePhotoCount = activePodStop?.goodsPhotoCount ?? 0;
  const hasPendingSurcharges =
    Boolean(tripData.gates.pendingSurcharges) ||
    (tripData.surcharges ?? []).some((s) => s.status === 'PENDING_PAYMENT');
  const podBlockedBySurcharge = hasPendingSurcharges;
  const isLastDropoffToFinalize =
    Boolean(activePodStopId) &&
    dropoffStops.every((s) => {
      if (!s.id || s.id === activePodStopId) return true;
      return progressByStop.get(s.id)?.podStatus === 'FINALIZED';
    });
  const endOdoOk =
    !isLastDropoffToFinalize ||
    (Boolean(odometerEndKm) && Number(odometerEndKm) > 0);
  const canFinalizePod =
    Boolean(activePodStopId) &&
    !podBlockedBySurcharge &&
    (activePodStatus === 'SIGNED' || Boolean(activePodStop?.signedAt)) &&
    activePhotoCount >= 1 &&
    endOdoOk;

  const allDropoffsPodFinalized =
    dropoffStops.length > 0 &&
    dropoffStops.every((s) => {
      if (!s.id) return false;
      return progressByStop.get(s.id)?.podStatus === 'FINALIZED';
    });
  const dwellingDropoffPodDone =
    dwellingIsDropoff &&
    (dwellingProgress?.podStatus === 'FINALIZED' || allDropoffsPodFinalized);
  /** Show leave CTA when still on site after POD (needed for trip COMPLETED). */
  const canLeaveDropoff =
    Boolean(tripData.startedAt) &&
    tripData.status !== 'COMPLETED' &&
    tripData.status !== 'CANCELLED' &&
    Boolean(dwellingProgress) &&
    (dwellingDropoffPodDone || allDropoffsPodFinalized);

  const phaseBanner: {
    tone: 'success' | 'info' | 'warn';
    title: string;
    body?: string;
  } =
    tripData.status === 'COMPLETED'
      ? { tone: 'success', title: t('trips.completedNotice') }
      : tripData.status === 'CANCELLED'
        ? { tone: 'warn', title: t('trips.cancelledNotice') }
        : canLeaveDropoff
          ? {
              tone: 'info',
              title: t('trips.phasePodDoneLeaveTitle'),
              body: t('trips.phasePodDoneLeaveBody'),
            }
          : dwellingIsDropoff && Boolean(dwellingProgress)
            ? {
                tone: 'info',
                title: t('trips.phaseAtDropoffTitle'),
                body: t('trips.phaseAtDropoffBody'),
              }
            : {
                tone: 'success',
                title: t('trips.inTransit'),
                body: tripData.onBreak ? t('trips.onBreakEtaPaused') : undefined,
              };

  /**
   * Lock break / location / notify while finalize is in flight, or trip ended.
   * After POD finalize, leave-site must stay available (do not lock on FINALIZED).
   */
  const tripActionsLocked =
    podFinalize.isPending ||
    leaveDropoff.isPending ||
    tripData.status === 'COMPLETED' ||
    tripData.status === 'CANCELLED';
  const podCaptureLocked =
    tripActionsLocked || activePodStatus === 'FINALIZED' || podBlockedBySurcharge;
  const signaturePreviewUrl = remoteSignatureUrl ?? localSignaturePreview;
  const photoPreviewUrls =
    remotePhotoUrls.length > 0 ? remotePhotoUrls : localPhotoPreviews;

  return (
    <div>
      <Link to="/trips" className="text-sm font-semibold text-clox-orange hover:underline">
        ← {t('trips.backToTrips')}
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <h1 className="font-display text-2xl font-bold text-clox-ink">
          {tripData.job?.title ?? t('trips.fallbackTitle')}
        </h1>
        <RefCodeBadge code={tripData.refCode} fallbackId={tripData.id} label="Trip" />
        <RefCodeBadge code={tripData.jobRefCode} fallbackId={tripData.jobId} label="Job" />
        {tripData.job?.pricingModel === 'HOURLY' ? (
          <span className="inline-flex items-center rounded-full border border-[var(--status-info-bd)] bg-[var(--status-info-bg)] px-2.5 py-0.5 text-xs font-semibold text-[var(--status-info)]">
            Hourly Basis (Min 4.0 hrs{tripData.job.hourlyPattern ? ` · Pattern ${tripData.job.hourlyPattern}` : ''})
          </span>
        ) : null}
      </div>
      <p className="mt-1 font-mono text-sm text-clox-mute">{tripData.status.replace(/_/g, ' ')}</p>

      {!isOnline || offlineCachedAt || queuedOfflineCount > 0 ? (
        <Notice
          tone={!isOnline ? 'warn' : 'info'}
          className="mt-4"
          title={
            !isOnline
              ? t('trips.offlineBannerTitle', { defaultValue: 'Offline mode — Run Sheet cached locally' })
              : t('trips.offlinePendingTitle', {
                  defaultValue: '{{count}} offline update(s) waiting to sync',
                  count: queuedOfflineCount,
                })
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              {!isOnline
                ? t('trips.offlineBannerBody', {
                    defaultValue:
                      'You can still capture arrival, POD signature, and cargo photos. Queued items ({{count}}) will auto-sync when reception returns.',
                    count: queuedOfflineCount,
                  })
                : t('trips.offlinePendingBody', {
                    defaultValue: 'Reception detected. Tap Sync Now if pending updates have not flushed yet.',
                  })}
            </span>
            {isOnline && queuedOfflineCount > 0 ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={syncingOfflineQueue}
                onClick={() => void flushTripOfflineQueue(true)}
              >
                {syncingOfflineQueue
                  ? t('loading')
                  : t('trips.syncNow', { defaultValue: 'Sync now' })}
              </Button>
            ) : null}
          </div>
        </Notice>
      ) : null}

      {shouldWatchGps ? (
        <p className="mt-2 text-xs text-clox-mute">
          {wakeLock.active
            ? t('trips.wakeLockActiveHint', {
                defaultValue:
                  'Live GPS & Screen Wake Lock active. If switching to Google Maps, use manual Arrive / Depart buttons if geofence does not auto-trigger.',
              })
            : t('trips.gpsBackgroundHint', {
                defaultValue:
                  'Live GPS active. Keep CLOX open or tap Arrive / Depart manually after returning from external navigation.',
              })}
        </p>
      ) : null}

      {tripData.openException ? (
        <Notice tone="warn" className="mt-4" title={t('trips.exceptionOpenTitle')}>
          <p className="flex flex-wrap items-center gap-1.5 text-sm">
            <span>{tripData.openException.kind.replace(/_/g, ' ')}</span>
            <span>·</span>
            <span>{tripData.openException.phase.replace(/_/g, ' ')}</span>
            <StatusPill tone="warn">{tripData.openException.status.replace(/_/g, ' ')}</StatusPill>
          </p>
          {tripData.openException.note ? (
            <p className="mt-1 text-xs text-clox-mute">{tripData.openException.note}</p>
          ) : null}
        </Notice>
      ) : null}

      {isPreStartGatesPhase(tripData) ? (
        <TripGatesBoard gates={tripData.gates} t={t} />
      ) : (
        <div className="mt-4 flex flex-wrap gap-1.5">
          <StatusPill tone={tripData.gates.paid ? 'ok' : 'warn'}>
            {tripData.gates.paid ? 'Paid ✓' : 'Payment pending'}
          </StatusPill>
          <StatusPill tone={tripData.gates.safetyOk ? 'ok' : 'warn'}>
            {tripData.gates.safetyOk ? 'Safety ✓' : 'Safety pending'}
          </StatusPill>
          <StatusPill tone={tripData.gates.massOk ? 'ok' : 'warn'}>
            {tripData.gates.massOk ? 'Mass ✓' : 'Mass pending'}
          </StatusPill>
          <StatusPill tone={tripData.gates.complianceOk !== false ? 'ok' : 'warn'}>
            {tripData.gates.complianceOk !== false ? 'Compliance ✓' : 'Compliance check'}
          </StatusPill>
        </div>
      )}

      <ul className="mt-4 space-y-1 text-sm text-clox-mute">
        <li>
          {t('trips.siteLine', {
            maneuverability: tripData.siteAccess?.maneuverability?.replace(/_/g, ' ') ?? t('dash'),
            facility: tripData.siteAccess?.facility?.replace(/_/g, ' ') ?? t('dash'),
          })}
        </li>
        <li>
          {t('trips.vehicleLine', {
            registration: tripData.vehicle?.registration ?? t('dash'),
            vehicleClass: tripData.vehicle?.vehicleClass,
          })}
        </li>
        <li>{t('trips.declaredMass', { kg: declared })}</li>
        {tripData.latestLocation ? (
          <li className="font-mono text-xs">
            {t('trips.lastPing', {
              lat: tripData.latestLocation.lat.toFixed(4),
              lng: tripData.latestLocation.lng.toFixed(4),
            })}
          </li>
        ) : null}
      </ul>

      {tripData.siteAccess?.inductionUrl ||
      tripData.job?.requiresSiteInduction ||
      Boolean(tripData.inductionStatus) ||
      (tripData.job?.stops ?? []).some((s) => Boolean(s.siteInductionUrl)) ? (
        <div className="mt-4 rounded-clox-md border border-clox-border bg-clox-surface p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-clox-ink">
                {t('jobs.induction.driverCardTitle', { defaultValue: 'Site Induction' })}
              </p>
              {tripData.inductionDeadlineAt && !tripData.driverInductionConfirmedAt ? (
                <p className="mt-0.5 text-xs font-medium text-clox-mute">
                  {t('jobs.induction.completeBy', {
                    deadline: formatDateTime(tripData.inductionDeadlineAt),
                    defaultValue: 'Complete by {{deadline}}',
                  })}
                </p>
              ) : null}
              {tripData.siteAccess?.inductionNotes ? (
                <p className="mt-0.5 text-xs text-clox-mute">
                  {tripData.siteAccess.inductionNotes}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {pendingOfflineInductions.length > 0 ? (
                <StatusPill tone="warn">
                  {t('jobs.induction.queuedOfflinePill', {
                    defaultValue: 'Queued offline',
                  })}
                </StatusPill>
              ) : null}
              <StatusPill
                tone={inductionStatusTone(
                  tripData.inductionStatus ??
                    (tripData.driverInductionConfirmedAt ? 'COMPLETED' : 'NOT_STARTED'),
                )}
              >
                {inductionStatusLabel(
                  t,
                  tripData.inductionStatus ??
                    (tripData.driverInductionConfirmedAt ? 'COMPLETED' : 'NOT_STARTED'),
                )}
              </StatusPill>
            </div>
          </div>
          {tripData.siteAccess?.inductionUrl ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <a
                href={tripData.siteAccess.inductionUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="clox-btn clox-btn-secondary clox-btn-sm inline-flex items-center"
              >
                {t('jobs.induction.openLink', { defaultValue: 'Open induction link ↗' })}
              </a>
              {tripData.driverInductionConfirmedAt && tripData.driverInductionReference ? (
                <span className="font-mono text-xs text-clox-mute">
                  {t('jobs.induction.refPrefix', { defaultValue: 'Ref:' })}{' '}
                  {tripData.driverInductionReference}
                </span>
              ) : null}
            </div>
          ) : (tripData.job?.stops ?? []).every((s) => !s.siteInductionUrl) ? (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-clox-mute">
              {!tripData.driverInductionConfirmedAt ? (
                <span>
                  {t('jobs.induction.gateOnlyHint', {
                    defaultValue:
                      'Complete site induction at the gate or as instructed, then mark it done below.',
                  })}
                </span>
              ) : null}
              {tripData.driverInductionConfirmedAt && tripData.driverInductionReference ? (
                <span className="font-mono">
                  {t('jobs.induction.refPrefix', { defaultValue: 'Ref:' })}{' '}
                  {tripData.driverInductionReference}
                </span>
              ) : null}
            </div>
          ) : null}
          {(tripData.job?.stops ?? []).filter((s) => Boolean(s.siteInductionUrl)).length > 0 ? (
            <ul className="mt-3 space-y-2 border-t border-clox-border-soft pt-3">
              {(tripData.job?.stops ?? [])
                .filter((s) => Boolean(s.siteInductionUrl))
                .map((s) => {
                  const stProg = (tripData.stopsProgress ?? []).find((sp) => sp.jobStopId === s.id);
                  const queuedStop = pendingOfflineInductions.some((q) => q.jobStopId === s.id);
                  const stStatus = stProg?.driverInductionConfirmedAt
                    ? 'COMPLETED'
                    : tripData.inductionStatus === 'OVERDUE'
                      ? 'OVERDUE'
                      : 'NOT_STARTED';
                  return (
                    <li
                      key={s.id ?? s.sequence}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt p-2.5 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-clox-ink">
                            {s.stopType} ({s.suburb || s.label || `#${s.sequence + 1}`})
                          </span>
                          <StatusPill tone={queuedStop ? 'warn' : inductionStatusTone(stStatus)}>
                            {queuedStop
                              ? t('jobs.induction.queuedOfflinePill', {
                                  defaultValue: 'Queued offline',
                                })
                              : inductionStatusLabel(t, stStatus)}
                          </StatusPill>
                        </div>
                        {s.siteInductionNotes ? (
                          <p className="text-clox-mute">{s.siteInductionNotes}</p>
                        ) : null}
                        {stProg?.driverInductionConfirmedAt && stProg.driverInductionReference ? (
                          <p className="font-mono text-[11px] text-clox-mute">
                            {t('jobs.induction.refPrefix', { defaultValue: 'Ref:' })}{' '}
                            {stProg.driverInductionReference}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-end">
                        <a
                          href={s.siteInductionUrl!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="clox-btn clox-btn-secondary clox-btn-sm inline-flex items-center"
                        >
                          {t('jobs.induction.openLink', { defaultValue: 'Open induction link ↗' })}
                        </a>
                        {!stProg?.driverInductionConfirmedAt &&
                        !queuedStop &&
                        s.id &&
                        tripData.status !== 'COMPLETED' &&
                        tripData.status !== 'CANCELLED' ? (
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                            <div className="min-w-[12rem] flex-1">
                              <Field
                                className="mb-0"
                                required
                                label={t('jobs.induction.refRequiredLabel', {
                                  defaultValue: 'Induction ID / Card / Reference #',
                                })}
                                placeholder={t('jobs.induction.refPortalPlaceholder', {
                                  defaultValue: 'e.g. RG-12345 / Site card #',
                                })}
                                maxLength={120}
                                value={stopInductionRefs[s.id] ?? ''}
                                onChange={(e) =>
                                  setStopInductionRefs((prev) => ({
                                    ...prev,
                                    [s.id!]: e.target.value,
                                  }))
                                }
                              />
                            </div>
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              disabled={
                                confirmInductionMut.isPending ||
                                (stopInductionRefs[s.id] ?? '').trim().length < 2
                              }
                              onClick={() =>
                                confirmInductionMut.mutate({
                                  jobStopId: s.id,
                                  inductionReference: (stopInductionRefs[s.id!] ?? '').trim(),
                                })
                              }
                            >
                              {t('jobs.induction.markCompletedCta', {
                                defaultValue: 'Mark Induction Completed',
                              })}
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
            </ul>
          ) : !tripData.driverInductionConfirmedAt &&
            !pendingOfflineInductions.some((q) => q.jobStopId === null) &&
            tripData.status !== 'COMPLETED' &&
            tripData.status !== 'CANCELLED' ? (
            (() => {
              const requiresRef = Boolean(tripData.siteAccess?.inductionUrl);
              const canSubmit = !requiresRef || inductionRef.trim().length >= 2;
              return (
                <div className="mt-3 flex flex-col gap-2 border-t border-clox-border-soft pt-3 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <Field
                      className="mb-0"
                      required={requiresRef}
                      label={
                        requiresRef
                          ? t('jobs.induction.refRequiredLabel', {
                              defaultValue: 'Induction ID / Card / Reference #',
                            })
                          : t('jobs.induction.refGateOptionalLabel', {
                              defaultValue: 'Gatehouse sign-in / card # (optional)',
                            })
                      }
                      placeholder={
                        requiresRef
                          ? t('jobs.induction.refPortalPlaceholder', {
                              defaultValue: 'e.g. RG-12345 / Site card #',
                            })
                          : t('jobs.induction.refGatePlaceholder', {
                              defaultValue: 'e.g. Gatehouse sign-in or card #',
                            })
                      }
                      maxLength={120}
                      value={inductionRef}
                      onChange={(e) => setInductionRef(e.target.value)}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={confirmInductionMut.isPending || !canSubmit}
                    onClick={() =>
                      confirmInductionMut.mutate({
                        inductionReference: inductionRef.trim() || null,
                      })
                    }
                  >
                    {confirmInductionMut.isPending
                      ? t('loading')
                      : t('jobs.induction.markCompletedCta', {
                          defaultValue: 'Mark Induction Completed',
                        })}
                  </Button>
                </div>
              );
            })()
          ) : null}
        </div>
      ) : null}

      {(() => {
        const driverStops: MapStopPin[] = (tripData.job?.stops ?? [])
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
            isNext: Boolean(tripData.nextStopId && s.id === tripData.nextStopId),
          }));
        const nextStopPin =
          driverStops.find((s) => s.isNext) ?? driverStops[0] ?? null;
        const hasMap =
          Boolean(tripData.route?.encodedPolyline) ||
          driverStops.length > 0 ||
          Boolean(tripData.latestLocation);
        if (!hasMap) return null;
        return (
          <div className="mt-5">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-clox-mute">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-clox-ink">
                  {t('trips.routeMapTitle', { defaultValue: 'Trip Route Map' })}
                </span>
                {tripData.etaMinutes != null ? (
                  <span className="font-mono">
                    ~{tripData.etaMinutes} min
                    {tripData.distanceKmRemaining != null
                      ? ` · ${tripData.distanceKmRemaining} km`
                      : ''}
                  </span>
                ) : null}
              </div>
              {nextStopPin ? (
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${nextStopPin.lat},${nextStopPin.lng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-clox-orange hover:underline"
                >
                  {t('trips.openInMaps', { defaultValue: 'Navigate to next stop' })}
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                </a>
              ) : null}
            </div>
            <RouteMap
              encodedPolyline={tripData.route?.encodedPolyline ?? null}
              stops={driverStops}
              truck={
                tripData.latestLocation
                  ? {
                      lat: tripData.latestLocation.lat,
                      lng: tripData.latestLocation.lng,
                      paused: tripData.onBreak,
                    }
                  : null
              }
              followTruck={Boolean(tripData.startedAt && !tripData.onBreak)}
              className="h-64 sm:h-80"
              ariaLabel={t('trips.routeMapTitle', { defaultValue: 'Trip Route Map' })}
            />
          </div>
        );
      })()}

      {tripData.surcharges && tripData.surcharges.some((s) => s.status === 'PENDING_PAYMENT') ? (
        <Notice tone="warn" className="mt-4" title={t('trips.pendingSurchargesTitle')}>
          <ul className="mt-1 space-y-1 font-mono text-xs">
            {tripData.surcharges
              .filter((s) => s.status === 'PENDING_PAYMENT')
              .map((s) => (
                <li key={s.id}>
                  {s.kind === 'WAITING' ? t('surcharges.kindWaiting') : t('surcharges.kindMass')} —{' '}
                  {formatDollars(s.amountIncGstCents)} inc GST
                </li>
              ))}
          </ul>
        </Notice>
      ) : null}

      {isPreStartGatesPhase(tripData) ? (
        <div className="mt-6 space-y-4">
          <div className="rounded-clox-md border border-clox-border bg-clox-surface p-3.5">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <h2 className="min-w-0 font-display font-semibold text-clox-ink">
                1. {t('trips.safetyChecklist')}
              </h2>
              {tripData.gates.safetyOk ? (
                <StatusPill tone="ok" className="shrink-0">
                  ✓ {t('trips.gateSafetyPassed')}
                </StatusPill>
              ) : null}
            </div>
            <p className="mt-1 text-xs text-clox-mute">
              {t('trips.safetyChecklistHint', {
                defaultValue:
                  'Confirm each pre-trip heavy vehicle walk-around item. All items are required to pass Gate A.',
              })}
            </p>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <a
                href={NHVR_VEHICLE_SAFETY_GUIDE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-clox-orange hover:underline"
              >
                {t('trips.nhvrVehicleGuide', {
                  defaultValue: 'Heavy vehicle safety guide',
                })}
                <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
              <a
                href={NHVR_FATIGUE_GUIDE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-clox-orange hover:underline"
              >
                {t('trips.nhvrFatigueGuide', {
                  defaultValue: 'Fatigue / work-rest rules',
                })}
                <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
            </div>
            {!tripData.gates.safetyOk ? (
              <div className="mt-3 space-y-2">
                {TRIP_SAFETY_CHECK_ITEMS.map((item) => (
                  <ChoiceCheck
                    key={item.id}
                    checked={Boolean(safetyChecked[item.id])}
                    disabled={safety.isPending}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setSafetyChecked((prev) => ({
                        ...prev,
                        [item.id]: checked,
                      }));
                    }}
                  >
                    <span className="font-medium text-clox-ink">
                      {t(item.labelKey, { defaultValue: item.defaultLabel })}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-clox-mute">
                      {t(item.hintKey, { defaultValue: item.defaultHint })}
                    </span>
                  </ChoiceCheck>
                ))}
                {!allSafetyItemsChecked ? (
                  <p className="text-xs text-clox-mute">
                    {t('trips.safetyItemsRequired', {
                      defaultValue: 'Tick every item before you can pass the safety check.',
                    })}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    variant="cta"
                    disabled={safety.isPending || !allSafetyItemsChecked}
                    onClick={() => safety.mutate(true)}
                  >
                    {t('trips.passSafety')}
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={safety.isPending}
                    onClick={() => {
                      void (async () => {
                        const ok = await confirm({
                          title: t('confirm.safetyFailTitle'),
                          description: t('confirm.safetyFailBody'),
                          confirmLabel: t('trips.failLockVehicle'),
                          tone: 'destructive',
                        });
                        if (ok) safety.mutate(false);
                      })();
                    }}
                  >
                    {t('trips.failLockVehicle')}
                  </Button>
                </div>
              </div>
            ) : (
              <p className="mt-1 text-xs text-clox-mute">
                ✓ {t('trips.safetyPassedHint')}
              </p>
            )}
          </div>

          <div className="rounded-clox-md border border-clox-border bg-clox-surface p-3.5">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <h2 className="min-w-0 font-display font-semibold text-clox-ink">
                2. {t('trips.massCheck')}
              </h2>
              {tripData.gates.massOk ? (
                <StatusPill tone="ok" className="shrink-0">
                  ✓ {t('trips.gateMassCleared')}
                </StatusPill>
              ) : null}
            </div>
            {tripData.gates.massOk ? (
              <div className="mt-2">
                <Notice tone="success" className="text-xs">
                  {t('trips.massClearedNotice', {
                    kg: tripData.actualMassKg ?? declared,
                  })}
                </Notice>
              </div>
            ) : (
              <div className="mt-2">
                <Field
                  type="number"
                  label={t('trips.placeholderActualKg', { declared })}
                  value={massKg}
                  onChange={(e) => setMassKg(e.target.value)}
                />
                <Button
                  type="button"
                  variant="cta"
                  disabled={mass.isPending || !massKg}
                  onClick={() => mass.mutate()}
                >
                  {t('trips.submitMass')}
                </Button>
              </div>
            )}
          </div>

          <div className="space-y-3 rounded-clox-md border border-clox-border bg-clox-surface p-3.5">
            <h2 className="mb-2 font-display font-semibold text-clox-ink">
              3. {t('trips.startTripHeading')}
            </h2>
            <Field
              type="number"
              label={t('trips.odometerStartLabel')}
              hint={t('trips.odometerStartHint')}
              value={odometerStartKm}
              onChange={(e) => setOdometerStartKm(e.target.value)}
            />
            <LockedCta
              locked={startLocked || !odometerStartKm || Number(odometerStartKm) <= 0}
              reason={
                startLocked
                  ? t('trips.startLockedReason', {
                      missing: startLockReason(tripData.gates, t),
                    })
                  : !odometerStartKm || Number(odometerStartKm) <= 0
                    ? t('trips.odometerStartRequired')
                    : undefined
              }
              variant="cta"
              size="block"
              disabled={start.isPending}
              onClick={() => {
                void (async () => {
                  const ok = await confirm({
                    title: t('confirm.startTripTitle'),
                    description: t('confirm.startTripBody'),
                    confirmLabel: t('trips.startTrip'),
                  });
                  if (ok) start.mutate();
                })();
              }}
            >
              {start.isPending ? t('loading') : t('trips.startTrip')}
            </LockedCta>
          </div>
        </div>
      ) : tripData.status === 'COMPLETED' || tripData.status === 'CANCELLED' ? (
        <Notice tone={phaseBanner.tone} className="mt-6" title={phaseBanner.title}>
          {phaseBanner.body}
        </Notice>
      ) : (
        <div className="mt-6 space-y-3">
          <Notice tone={phaseBanner.tone} title={phaseBanner.title}>
            {phaseBanner.body}
          </Notice>
          {tripData.onBreak ? (
            <div className="clox-card space-y-2 p-4">
              <h2 className="font-display text-lg font-semibold text-clox-ink">
                {t('trips.breakPanelTitle')}
              </h2>
              <p className="text-sm text-clox-mute">
                {t('trips.breakGuidance', {
                  minutes: tripData.suggestedBreakMinutes ?? 15,
                })}
              </p>
              {(() => {
                const suggested = tripData.suggestedBreakMinutes ?? 15;
                const started = tripData.breakStartedAt
                  ? new Date(tripData.breakStartedAt).getTime()
                  : breakNowMs;
                const elapsedSec = Math.max(0, Math.floor((breakNowMs - started) / 1000));
                const targetSec = suggested * 60;
                const remainingSec = Math.max(0, targetSec - elapsedSec);
                const fmt = (sec: number) => {
                  const m = Math.floor(sec / 60);
                  const s = sec % 60;
                  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
                };
                const met = remainingSec === 0;
                return (
                  <>
                    <p className="font-mono text-sm text-clox-ink">
                      {t('trips.breakElapsed', { elapsed: fmt(elapsedSec) })}
                      {' · '}
                      {met
                        ? t('trips.breakMinimumMet')
                        : t('trips.breakRemaining', { remaining: fmt(remainingSec) })}
                    </p>
                    <p className="text-xs text-clox-faint">{t('trips.breakEndEarlyHint')}</p>
                  </>
                );
              })()}
            </div>
          ) : null}
          {activeRunSheetStop ? (
            <CurrentStopCard
              activeStop={activeRunSheetStop}
              isLastStop={isLastRunSheetStop}
              actionsLocked={tripActionsLocked}
              arrivePickupPending={arriveAtPickup.isPending}
              onArrivePickup={(entry) => arriveAtPickup.mutate(entry)}
              departStopPending={departStop.isPending}
              onDepartStop={(entry) => departStop.mutate(entry)}
              canNotifyApproaching={canNotifyApproaching}
              notifyDisabledReason={notifyDisabledReason}
              notifyPending={notifyApproaching.isPending}
              onNotifyApproaching={(stopId) => notifyApproaching.mutate(stopId)}
              canArriveAtDropoff={canArriveAtDropoff}
              arriveDropoffPending={arriveAtDropoff.isPending}
              onArriveAtDropoff={() => arriveAtDropoff.mutate()}
              canLeaveDropoff={canLeaveDropoff}
              leaveDropoffPending={leaveDropoff.isPending}
              onLeaveDropoff={() => leaveDropoff.mutate()}
            />
          ) : null}
          <Button
            type="button"
            variant="secondary"
            size="block"
            disabled={tripActionsLocked || brk.isPending}
            onClick={() => {
              void (async () => {
                const ok = await confirm({
                  title: t('confirm.breakTitle'),
                  description: t('confirm.breakBodyEwd', {
                    defaultValue: tripData.onBreak
                      ? 'End break resumes tracking and logs WORK in your work diary.'
                      : 'Taking a break pauses tracking and logs REST in your work diary.',
                  }),
                  confirmLabel: tripData.onBreak ? t('trips.endBreak') : t('trips.takingBreak'),
                });
                if (ok) brk.mutate(!tripData.onBreak);
              })();
            }}
          >
            {tripData.onBreak ? t('trips.endBreak') : t('trips.takingBreak')}
          </Button>
          {notifyDisabledReason === 'already_sent' &&
          tripData.status !== 'AT_DROPOFF' &&
          tripData.status !== 'COMPLETED' &&
          canArriveAtDropoff ? (
            <Notice tone="info" title={t('trips.notifyApproachingNextTitle')}>
              {t('trips.notifyApproachingNextBody')}
            </Notice>
          ) : null}

          {showPodCapture && activePodStopId ? (
            <div className="clox-card space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display font-semibold text-clox-ink">
                  {t('trips.podTitle')}
                  {activePodRunSheetStop
                    ? ` — ${activePodRunSheetStop.heading}`
                    : ''}
                </h2>
                {activePodRunSheetStop?.placeLabel ? (
                  <StatusPill tone="info">{activePodRunSheetStop.placeLabel}</StatusPill>
                ) : null}
              </div>
              <p className="text-sm text-clox-mute">{t('trips.podHint')}</p>
              <p className="text-xs text-clox-mute">
                {t('trips.podStatus')}:{' '}
                <span className="font-mono text-clox-ink">{activePodStatus}</span>
                {' · '}
                {t('trips.podPhotosCount', { count: activePhotoCount })}
                {activePodStop?.stop?.suburb
                  ? ` · ${activePodStop.stop.suburb}`
                  : dropoffStops.find((s) => s.id === activePodStopId)?.suburb
                    ? ` · ${dropoffStops.find((s) => s.id === activePodStopId)?.suburb}`
                    : ''}
              </p>

              {podBlockedBySurcharge ? (
                <Notice tone="warn" title={t('trips.podBlockedPendingTitle')}>
                  {t('trips.podBlockedPendingBody')}
                </Notice>
              ) : null}

              {activePodStatus !== 'FINALIZED' ? (
                <>
                  <Field
                    label={t('trips.podSignerName')}
                    placeholder={t('trips.podSignerPlaceholder')}
                    value={signerName}
                    onChange={(e) => setSignerName(e.target.value)}
                    disabled={podCaptureLocked}
                  />
                  <label className="flex items-start gap-2 text-sm text-clox-ink">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={attestPresent}
                      disabled={podCaptureLocked}
                      onChange={(e) => setAttestPresent(e.target.checked)}
                    />
                    <span>{t('trips.podAttestPresent')}</span>
                  </label>
                  <p className="text-xs text-clox-mute">{t('trips.podDrawHint')}</p>
                  <canvas
                    ref={canvasRef}
                    width={320}
                    height={140}
                    className={cn(
                      'w-full rounded-clox-sm border border-clox-border bg-white touch-none',
                      podCaptureLocked ? 'pointer-events-none opacity-50' : '',
                    )}
                    onPointerDown={(e) => {
                      if (podCaptureLocked) return;
                      drawingRef.current = true;
                      const canvas = canvasRef.current;
                      const ctx = canvas?.getContext('2d');
                      if (!canvas || !ctx) return;
                      const rect = canvas.getBoundingClientRect();
                      ctx.beginPath();
                      ctx.moveTo(
                        ((e.clientX - rect.left) / rect.width) * canvas.width,
                        ((e.clientY - rect.top) / rect.height) * canvas.height,
                      );
                    }}
                    onPointerMove={(e) => {
                      if (!drawingRef.current) return;
                      const canvas = canvasRef.current;
                      const ctx = canvas?.getContext('2d');
                      if (!canvas || !ctx) return;
                      const rect = canvas.getBoundingClientRect();
                      ctx.lineTo(
                        ((e.clientX - rect.left) / rect.width) * canvas.width,
                        ((e.clientY - rect.top) / rect.height) * canvas.height,
                      );
                      ctx.stroke();
                      if (!hasSignatureStroke) setHasSignatureStroke(true);
                    }}
                    onPointerUp={() => {
                      drawingRef.current = false;
                    }}
                    onPointerCancel={() => {
                      drawingRef.current = false;
                    }}
                    onPointerLeave={() => {
                      drawingRef.current = false;
                    }}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={podCaptureLocked}
                      onClick={() => {
                        const canvas = canvasRef.current;
                        const ctx = canvas?.getContext('2d');
                        if (!canvas || !ctx) return;
                        ctx.fillStyle = '#ffffff';
                        ctx.fillRect(0, 0, canvas.width, canvas.height);
                        setHasSignatureStroke(false);
                      }}
                    >
                      {t('trips.podClearSignature')}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={
                        podCaptureLocked ||
                        podSign.isPending ||
                        !attestPresent ||
                        !hasSignatureStroke ||
                        signerName.trim().length < 2 ||
                        !activePodStopId
                      }
                      onClick={() => {
                        if (!activePodStopId || !canvasRef.current) return;
                        setPodStopId(activePodStopId);
                        podSign.mutate({
                          jobStopId: activePodStopId,
                          signerName: signerName.trim(),
                          signatureDataUrl: canvasRef.current.toDataURL('image/png'),
                          receiverPresentAttested: attestPresent,
                        });
                      }}
                    >
                      {t('trips.podCaptureSignature')}
                    </Button>
                  </div>
                </>
              ) : (
                <Notice tone="success">
                  {t('trips.podFinalizedSuccessMessage', {
                    defaultValue:
                      'POD finalized and confirmation emails sent successfully with proof of delivery attached.',
                  })}
                </Notice>
              )}

              {signaturePreviewUrl ? (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-clox-ink">
                    {t('trips.podSignaturePreview')}
                    {activePodStop?.signerName ? ` — ${activePodStop.signerName}` : ''}
                  </p>
                  <img
                    src={signaturePreviewUrl}
                    alt={t('trips.podSignaturePreview')}
                    className="max-h-36 w-full rounded-clox-sm border border-clox-border bg-white object-contain"
                  />
                </div>
              ) : null}

              {activePodStatus !== 'FINALIZED' ? (
                <div className="space-y-2 border-t border-clox-border-soft pt-3">
                  <FileInput
                    className="mb-0"
                    label={t('trips.podPhotosPreview')}
                    hint={t('trips.podPhotoHint')}
                    fileName={null}
                    actionLabel={
                      podPhoto.isPending
                        ? t('trips.podPhotoUploading')
                        : t('trips.podAddPhoto')
                    }
                    actionHint={t('trips.podPhotosCount', { count: activePhotoCount })}
                    accept="image/*"
                    capture="environment"
                    disabled={
                      podCaptureLocked || podPhoto.isPending || !activePodStopId
                    }
                    onChange={(e) => {
                      const input = e.currentTarget;
                      const file = input.files?.[0];
                      input.value = '';
                      if (!file || !activePodStopId) return;
                      setPodStopId(activePodStopId);
                      void (async () => {
                        try {
                          const photoDataUrl = await fileToCompressedJpegDataUrl(file);
                          podPhoto.mutate({
                            jobStopId: activePodStopId,
                            photoDataUrl,
                          });
                        } catch (err) {
                          setMsg(
                            getErrorDetail(err) || t('trips.podPhotoCompressFailed'),
                          );
                        }
                      })();
                    }}
                  />
                </div>
              ) : null}

              {photoPreviewUrls.length > 0 ? (
                <div className="space-y-1.5">
                  {activePodStatus === 'FINALIZED' ? (
                    <p className="text-xs font-medium text-clox-ink">
                      {t('trips.podPhotosPreview')}
                    </p>
                  ) : null}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {photoPreviewUrls.map((url, index) => (
                      <img
                        key={`${url}-${index}`}
                        src={url}
                        alt={t('trips.podPhotoPreviewAlt', { index: index + 1 })}
                        className="aspect-square w-full rounded-clox-sm border border-clox-border object-cover"
                      />
                    ))}
                  </div>
                </div>
              ) : null}

              {activePodStatus !== 'FINALIZED' ? (
                <div className="space-y-3 border-t border-clox-border-soft pt-3">
                  {isLastDropoffToFinalize ? (
                    <Field
                      type="number"
                      label={t('trips.odometerEndLabel')}
                      hint={t('trips.odometerEndHint')}
                      value={odometerEndKm}
                      onChange={(e) => setOdometerEndKm(e.target.value)}
                    />
                  ) : null}
                  <Button
                    type="button"
                    variant="cta"
                    size="block"
                    disabled={podFinalize.isPending || !canFinalizePod}
                    onClick={() => {
                      if (!activePodStopId || podFinalize.isPending) return;
                      podFinalize.mutate({
                        jobStopId: activePodStopId,
                        odometerEndKm: isLastDropoffToFinalize
                          ? Number(odometerEndKm)
                          : undefined,
                      });
                    }}
                  >
                    {podFinalize.isPending ? t('loading') : t('trips.podFinalize')}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          {canLeaveDropoff && (!activeRunSheetStop || !activeRunSheetStop.isDropoff) ? (
            <div className="space-y-2">
              <Button
                type="button"
                variant="cta"
                size="block"
                disabled={leaveDropoff.isPending}
                onClick={() => leaveDropoff.mutate()}
              >
                {leaveDropoff.isPending
                  ? t('loading')
                  : dwellingIsDropoff
                    ? t('trips.leaveDropoff')
                    : t('trips.leaveStop')}
              </Button>
              <p className="text-xs text-clox-mute">
                {dwellingIsDropoff
                  ? t('trips.leaveDropoffHint')
                  : t('trips.leaveStopHint')}
              </p>
            </div>
          ) : null}

          {isMockGpsEnabled() ? (
            <div className="pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={tripActionsLocked || loc.isPending}
                onClick={() => loc.mutate()}
              >
                {t('trips.sendMockLocation')}
              </Button>
            </div>
          ) : null}

        </div>
      )}

      <RunSheetTimeline stops={runSheet} tripStarted={Boolean(tripData.startedAt)} />

      {tripData.runSheetStorageKey || tripData.ewdStorageKey || tripData.podStorageKey ? (
        <Notice
          tone="info"
          className="mt-6"
          title={t('trips.driverRunSheetTitle', {
            defaultValue: 'My Run Sheet & Trip Proof',
          })}
        >
          <p className="text-xs text-clox-mute">
            {t('trips.driverRunSheetHint', {
              defaultValue:
                'Download your official CLOX Run Sheet (stop timestamps, odometer, waiting time, breaks & POD) for your pay and work/rest records.',
            })}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {tripData.runSheetStorageKey ? (
              <Button
                type="button"
                variant="cta"
                size="sm"
                className="text-xs"
                disabled={downloadDocMutation.isPending}
                onClick={() => downloadDocMutation.mutate('run-sheet')}
              >
                📄 {t('trips.downloadRunSheet', { defaultValue: 'Download Official Run Sheet (PDF)' })}
              </Button>
            ) : null}
            {tripData.ewdStorageKey ? (
              <Button
                type="button"
                variant="cta"
                size="sm"
                className="text-xs"
                disabled={downloadDocMutation.isPending}
                onClick={() => downloadDocMutation.mutate('ewd')}
              >
                📄 {t('trips.downloadEwd', { defaultValue: 'Download EWD Work Diary (PDF)' })}
              </Button>
            ) : null}
            {tripData.podStorageKey ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="text-xs"
                disabled={downloadDocMutation.isPending}
                onClick={() => downloadDocMutation.mutate('pod')}
              >
                ✅ {t('trips.downloadPod', { defaultValue: 'Download Proof of Delivery (PDF)' })}
              </Button>
            ) : null}
          </div>
        </Notice>
      ) : null}

      {tripData.status !== 'CANCELLED' ? (
        <div className="mt-6 rounded-clox-md border border-clox-border bg-clox-surface p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-clox-ink">
                {t('trips.truckCareTitle', { defaultValue: 'Truck Log — Fuel & Defects' })}
              </h2>
              <p className="mt-0.5 text-xs text-clox-mute">
                {t('trips.truckCareHint', {
                  defaultValue:
                    'Log a roadside fuel fill-up or report a mechanical defect straight to your carrier.',
                })}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant={showFuelForm ? 'cta' : 'secondary'}
                size="sm"
                onClick={() => {
                  setShowFuelForm((v) => !v);
                  setShowDefectForm(false);
                }}
              >
                ⛽ {t('trips.logFuelBtn', { defaultValue: 'Log Fuel' })}
              </Button>
              <Button
                type="button"
                variant={showDefectForm ? 'cta' : 'secondary'}
                size="sm"
                onClick={() => {
                  setShowDefectForm((v) => !v);
                  setShowFuelForm(false);
                }}
              >
                🔧 {t('trips.reportDefectBtn', { defaultValue: 'Report Defect' })}
              </Button>
            </div>
          </div>

          {showFuelForm ? (
            <form
              className="space-y-3 border-t border-clox-border-soft pt-3"
              onSubmit={(e) => {
                e.preventDefault();
                fuelLogMutation.mutate();
              }}
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <Field
                  type="number"
                  step="0.1"
                  min={0.1}
                  label={t('trips.fuelLitersLabel', { defaultValue: 'Litres' })}
                  required
                  value={fuelLiters}
                  onChange={(e) => setFuelLiters(e.target.value)}
                />
                <Field
                  type="number"
                  step="0.01"
                  min={0.01}
                  label={t('trips.fuelAmountLabel', { defaultValue: 'Total Cost (AUD)' })}
                  required
                  value={fuelAmountAud}
                  onChange={(e) => setFuelAmountAud(e.target.value)}
                />
                <Field
                  type="number"
                  min={1}
                  label={t('trips.fuelOdometerLabel', { defaultValue: 'Odometer (km, optional)' })}
                  value={fuelOdometerKm}
                  onChange={(e) => setFuelOdometerKm(e.target.value)}
                />
              </div>
              <Field
                label={t('trips.fuelNotesLabel', { defaultValue: 'Station / receipt note (optional)' })}
                placeholder={t('trips.fuelNotesPlaceholder', {
                  defaultValue: 'e.g. BP Hume Hwy, Receipt #4821',
                })}
                value={fuelNotes}
                onChange={(e) => setFuelNotes(e.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="cta" size="sm" disabled={fuelLogMutation.isPending}>
                  {fuelLogMutation.isPending
                    ? t('saving')
                    : t('trips.saveFuelBtn', { defaultValue: 'Save Fuel Log' })}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowFuelForm(false)}
                >
                  {t('cancel')}
                </Button>
              </div>
            </form>
          ) : null}

          {showDefectForm ? (
            <form
              className="space-y-3 border-t border-clox-border-soft pt-3"
              onSubmit={(e) => {
                e.preventDefault();
                defectMutation.mutate();
              }}
            >
              <Field
                label={t('trips.defectSummaryLabel', { defaultValue: 'What is the defect?' })}
                placeholder={t('trips.defectSummaryPlaceholder', {
                  defaultValue: 'e.g. Left steer tyre wearing, trailer air leak, cracked mirror',
                })}
                required
                value={defectSummary}
                onChange={(e) => setDefectSummary(e.target.value)}
              />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="block text-xs font-medium text-clox-ink">
                  <span className="mb-1 block">
                    {t('trips.defectSeverityLabel', { defaultValue: 'Severity' })}
                  </span>
                  <select
                    value={defectSeverity}
                    onChange={(e) => setDefectSeverity(e.target.value as 'ADVISORY' | 'UNSAFE')}
                    className="clox-field-control w-full"
                  >
                    <option value="ADVISORY">
                      {t('trips.defectSeverityAdvisory', {
                        defaultValue: 'Advisory — book service soon',
                      })}
                    </option>
                    <option value="UNSAFE">
                      {t('trips.defectSeverityUnsafe', {
                        defaultValue: 'Unsafe — ground truck for maintenance',
                      })}
                    </option>
                  </select>
                </label>
                <Field
                  type="number"
                  min={1}
                  label={t('trips.fuelOdometerLabel', { defaultValue: 'Odometer (km, optional)' })}
                  value={defectOdometerKm}
                  onChange={(e) => setDefectOdometerKm(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="cta" size="sm" disabled={defectMutation.isPending}>
                  {defectMutation.isPending
                    ? t('submitting')
                    : t('trips.submitDefectBtn', { defaultValue: 'Submit Defect Report' })}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowDefectForm(false)}
                >
                  {t('cancel')}
                </Button>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}

      {tripData.status !== 'COMPLETED' && tripData.status !== 'CANCELLED' ? (
        <div className="mt-8 border-t border-clox-border-soft pt-6">
          <h2 className="font-display font-semibold text-clox-ink">{t('trips.reportIssueTitle')}</h2>
          <p className="mt-1 text-sm text-clox-mute">{t('trips.reportIssueHint')}</p>
          {!tripData.openException && !showReport ? (
            <Button
              type="button"
              variant="destructive"
              className="mt-3"
              disabled={tripActionsLocked}
              onClick={() => setShowReport(true)}
            >
              {t('trips.reportIssue')}
            </Button>
          ) : null}
          {showReport && !tripData.openException ? (
            <form
              className="clox-card mt-4 space-y-3 p-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (reportNote.trim().length < 3 || report.isPending) return;
                report.mutate();
              }}
              noValidate
            >
              <Select
                label={t('trips.reportKind')}
                value={reportKind}
                disabled={tripActionsLocked || report.isPending}
                onChange={(event) => {
                  const next = event.target.value as TripExceptionKind;
                  setReportKind(next);
                  if (next !== 'VEHICLE_BREAKDOWN') {
                    setPhotoDocumentId(null);
                    setPhotoError(null);
                  }
                }}
              >
                {EXCEPTION_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`trips.exceptionKinds.${kind}`, { defaultValue: kind })}
                  </option>
                ))}
              </Select>
              <Field
                label={t('trips.reportReasonCode')}
                value={reportReason}
                onChange={(event) => setReportReason(event.target.value)}
                placeholder={t('trips.reportReasonPlaceholder')}
                disabled={tripActionsLocked || report.isPending}
              />
              <label className="block">
                <span className="mb-1.5 block text-[12.5px] font-semibold text-clox-ink">
                  {t('trips.reportNote')}
                </span>
                <textarea
                  className="clox-field-control min-h-[4.5rem]"
                  value={reportNote}
                  onChange={(event) => setReportNote(event.target.value)}
                  placeholder={t('trips.reportNotePlaceholder')}
                  maxLength={2000}
                  required
                  disabled={tripActionsLocked || report.isPending}
                />
              </label>
              {reportKind === 'VEHICLE_BREAKDOWN' ? (
                <div className="mb-0 space-y-2">
                  <Notice tone="warn">{t('trips.reportPhotoRequired')}</Notice>
                  <p className="text-xs text-clox-mute">{t('trips.reportPhotoHint')}</p>
                  <FileInput
                    className="mb-0"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={tripActionsLocked || photoUploading || report.isPending}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void uploadBreakdownPhoto(file);
                    }}
                  />
                  {photoUploading ? (
                    <p className="text-xs text-clox-mute">{t('trips.reportPhotoUploading')}</p>
                  ) : null}
                  {photoDocumentId ? (
                    <Notice tone="success">{t('trips.reportPhotoReady')}</Notice>
                  ) : null}
                  {photoError ? <Notice tone="error">{photoError}</Notice> : null}
                </div>
              ) : null}
              {reportKind === 'DRIVER_UNAVAILABLE' ? (
                <Notice tone="warn">{t('trips.reportOfflineHint')}</Notice>
              ) : null}
              {report.isError ? (
                <Notice tone="error">{getErrorDetail(report.error)}</Notice>
              ) : null}
              <div className="clox-form-actions">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={tripActionsLocked || report.isPending || photoUploading}
                  onClick={() => setShowReport(false)}
                >
                  {t('cancel')}
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={
                    tripActionsLocked ||
                    report.isPending ||
                    photoUploading ||
                    reportNote.trim().length < 3 ||
                    (reportKind === 'VEHICLE_BREAKDOWN' && !photoDocumentId)
                  }
                >
                  {report.isPending ? t('loading') : t('trips.reportSubmit')}
                </Button>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}

      {msg ? (
        <Notice tone="info" className="mt-4">
          {msg}
        </Notice>
      ) : null}
    </div>
  );
}
