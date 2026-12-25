import { isAxiosError } from 'axios';
import type { SiteInductionStatus } from '@/lib/site-induction';
import { http } from '@/lib/http';

export type TripSummary = {
  id: string;
  refCode?: string | null;
  jobId: string;
  jobRefCode?: string | null;
  status: string;
  safetyPassedAt: string | null;
  driverInductionConfirmedAt?: string | null;
  driverInductionReference?: string | null;
  driverInductionPreviouslyCompleted?: boolean;
  inductionDeadlineAt?: string | null;
  inductionStatus?: SiteInductionStatus | null;
  induction?: {
    required: boolean;
    url: string | null;
    notes: string | null;
    status: SiteInductionStatus | null;
    deadlineAt: string | null;
    confirmedAt: string | null;
    reference: string | null;
    previouslyCompleted: boolean;
  } | null;
  massCheckOk: boolean;
  massOverDeclared: boolean;
  declaredMassKg: number | null;
  actualMassKg: number | null;
  onBreak: boolean;
  breakStartedAt?: string | null;
  suggestedBreakMinutes?: number;
  startedAt: string | null;
  odometerStartKm?: number | null;
  odometerEndKm?: number | null;
  odometerGpsDistanceKm?: number | null;
  odometerDiscrepancyFlag?: boolean;
  taxInvoiceStorageKey?: string | null;
  podStorageKey?: string | null;
  runSheetStorageKey?: string | null;
  ewdStorageKey?: string | null;
  gates: {
    paid: boolean;
    safetyOk: boolean;
    massOk: boolean;
    /** Licence doc + vehicle RWC (assignment compliance). */
    complianceOk?: boolean;
    /** True when job or any stop requires mandatory site induction. */
    inductionRequired?: boolean;
    /** True when site induction is not required or already confirmed by driver. */
    inductionOk?: boolean;
    canStart: boolean;
    /** False while any surcharge is PENDING_PAYMENT (POD blocked). */
    canFinalizePod?: boolean;
    pendingSurcharges?: boolean;
  };
  siteAccess: {
    maneuverability: string | null;
    facility: string | null;
    inductionUrl?: string | null;
    inductionNotes?: string | null;
  } | null;
  job: {
    title: string | null;
    status: string;
    pricingModel?: string;
    hourlyPattern?: string | null;
    requiresSiteInduction?: boolean;
    deadWeightKg: number | null;
    chargeableWeightKg: number | null;
    stops: Array<{
      id?: string;
      sequence: number;
      stopType: string;
      label?: string | null;
      addressLine?: string | null;
      suburb: string | null;
      state?: string | null;
      postcode?: string | null;
      receiverName?: string | null;
      weightKg?: number | null;
      siteInductionUrl?: string | null;
      siteInductionNotes?: string | null;
      lat?: number | null;
      lng?: number | null;
    }>;
  } | null;
  vehicle: { label: string | null; registration: string | null; vehicleClass: string | null } | null;
  latestLocation: { lat: number; lng: number; recordedAt: string } | null;
  route?: {
    encodedPolyline: string;
    distanceKm: number;
    durationMinutes: number;
    source: 'valhalla';
  } | null;
  etaMinutes?: number | null;
  totalRemainingEtaMinutes?: number | null;
  distanceKmRemaining?: number | null;
  nextStopId?: string | null;
  stopsProgress?: Array<{
    id: string;
    jobStopId: string;
    enteredAt: string | null;
    exitedAt?: string | null;
    freeWaitEndsAt: string | null;
    waitOverageMinutes: number;
    arrivalRecorded: boolean;
    currentlyInside: boolean;
    approachingNotifiedAt?: string | null;
    approachingSource?: string | null;
    atDropoffNotifiedAt?: string | null;
    driverInductionConfirmedAt?: string | null;
    driverInductionReference?: string | null;
    driverInductionPreviouslyCompleted?: boolean;
    podStatus?: string;
    signedAt?: string | null;
    signerName?: string | null;
    hasSignature?: boolean;
    receiverPresentAttested?: boolean;
    goodsPhotoCount?: number;
    podFinalizedAt?: string | null;
    podPackageStorageKey?: string | null;
    stop: {
      sequence: number;
      stopType: string;
      suburb: string | null;
    } | null;
  }> | null;
  surcharges?: Array<{
    id: string;
    kind: 'WAITING' | 'MASS';
    status: 'PENDING_PAYMENT' | 'PAID' | 'WAIVED';
    amountIncGstCents: number;
  }> | null;
  openException?: {
    id: string;
    kind: string;
    phase: string;
    status: string;
    reasonCode: string | null;
    note: string | null;
    openedAt: string;
    resolvedAt: string | null;
  } | null;
};

export type SenderTrack = {
  visible: boolean;
  message?: string;
  code?: string;
  tripId?: string;
  tripRefCode?: string | null;
  onBreak?: boolean;
  etaPaused?: boolean;
  tripStatus?: string;
  startedAt?: string;
  vehicle?: {
    label: string | null;
    registration: string | null;
    vehicleClass: string | null;
  } | null;
  latest?: { lat: number; lng: number; recordedAt: string } | null;
  locations?: Array<{ lat: number; lng: number; recordedAt: string }>;
  route?: {
    encodedPolyline: string;
    distanceKm: number;
    durationMinutes: number;
    source: 'valhalla';
  } | null;
  etaMinutes?: number | null;
  totalRemainingEtaMinutes?: number | null;
  distanceKmRemaining?: number | null;
  nextStopId?: string | null;
  job?: {
    id: string;
    refCode?: string | null;
    poReference?: string | null;
    title: string | null;
    pricingModel?: string | null;
    pickupAt?: string | null;
    deadWeightKg?: number | null;
    receiverName?: string | null;
    loadTypes?: string[];
    requiresDg?: boolean;
    requiresReefer?: boolean;
    stops: Array<{
      id?: string;
      addressLine?: string | null;
      suburb: string | null;
      state?: string | null;
      postcode?: string | null;
      stopType: string;
      sequence?: number;
      lat?: number | null;
      lng?: number | null;
    }>;
  };
  stopsProgress?: Array<{
    id: string;
    jobStopId?: string;
    enteredAt: string | null;
    freeWaitEndsAt: string | null;
    waitOverageMinutes: number;
    arrivalRecorded: boolean;
    podStatus?: string;
    signerName?: string | null;
    podFinalizedAt?: string | null;
    podPackageStorageKey?: string | null;
    goodsPhotoCount?: number;
    stop: {
      sequence: number;
      stopType: string;
      suburb: string | null;
    } | null;
  }> | null;
  surcharges?: Array<{
    id: string;
    kind: 'WAITING' | 'MASS';
    status: 'PENDING_PAYMENT' | 'PAID' | 'WAIVED';
    amountIncGstCents: number;
  }> | null;
  taxInvoiceStorageKey?: string | null;
  podStorageKey?: string | null;
  runSheetStorageKey?: string | null;
  ewdStorageKey?: string | null;
};

export type TripPodSummary = {
  tripId: string;
  jobId: string;
  tripStatus: string;
  podStorageKey: string | null;
  taxInvoiceStorageKey: string | null;
  runSheetStorageKey: string | null;
  ewdStorageKey?: string | null;
  requiresNhvrEwd?: boolean;
  dropoffs: Array<{
    jobStopId: string;
    sequence: number;
    suburb: string | null;
    podStatus: string;
    signedAt: string | null;
    signerName: string | null;
    podFinalizedAt: string | null;
    podPackageStorageKey: string | null;
    signaturePdfStorageKey: string | null;
    goodsPhotoCount: number;
  }>;
};

export function listDriverTrips() {
  return http.get<TripSummary[]>('/trips/mine').then((r) => r.data);
}

export function confirmTripInduction(
  tripId: string,
  payload: {
    jobStopId?: string | null;
    inductionReference?: string | null;
    expiresAt?: string | null;
  } = {},
) {
  return http
    .post<TripSummary>(`/trips/${tripId}/induction-confirm`, payload)
    .then((r) => r.data);
}

export function getDriverTrip(tripId: string) {
  return http.get<TripSummary>(`/trips/${tripId}`).then((r) => r.data);
}

export function tripSafetyCheck(
  tripId: string,
  passed: boolean,
  options?: { checkedItemIds?: string[]; notes?: string },
) {
  return http
    .post<TripSummary>(`/trips/${tripId}/safety-check`, {
      passed,
      online: true,
      ...(options?.checkedItemIds ? { checkedItemIds: options.checkedItemIds } : {}),
      ...(options?.notes ? { notes: options.notes } : {}),
    })
    .then((r) => r.data);
}

export function tripMassCheck(tripId: string, actualMassKg: number) {
  return http
    .post<TripSummary>(`/trips/${tripId}/mass-check`, { actualMassKg, online: true })
    .then((r) => r.data);
}

export function tripStart(tripId: string, odometerStartKm: number) {
  return http
    .post<TripSummary>(`/trips/${tripId}/start`, {
      online: true,
      odometerStartKm,
    })
    .then((r) => r.data);
}

export function tripBreak(tripId: string, onBreak: boolean) {
  return http.post<TripSummary>(`/trips/${tripId}/break`, { onBreak }).then((r) => r.data);
}

export function tripLocation(tripId: string, lat: number, lng: number) {
  return http
    .post(
      `/trips/${tripId}/locations`,
      { lat, lng },
      // Geofence exit on final drop-off triggers trip completion PDFs + SMTP emails.
      { timeout: 120_000 },
    )
    .then((r) => r.data);
}

export function tripNotifyApproaching(tripId: string, jobStopId?: string) {
  return http
    .post<TripSummary>(
      `/trips/${tripId}/notify-approaching`,
      {
        ...(jobStopId ? { jobStopId } : {}),
      },
      // Persist-first notify can still send mail; keep under a bounded wait.
      { timeout: 60_000 },
    )
    .then((r) => r.data);
}

export function tripPodSignature(
  tripId: string,
  payload: {
    jobStopId: string;
    signerName: string;
    signatureDataUrl: string;
    receiverPresentAttested: boolean;
  },
) {
  return http
    .post<TripSummary>(`/trips/${tripId}/pod/signature`, payload)
    .then((r) => r.data);
}

export function tripPodPhoto(
  tripId: string,
  payload: { jobStopId: string; photoDataUrl: string },
) {
  return http
    .post<TripSummary>(`/trips/${tripId}/pod/photos`, payload, {
      // Compressed JPEG data URLs can still be multi-MB on slow mobile links.
      timeout: 120_000,
    })
    .then((r) => r.data);
}

export function tripPodFinalize(
  tripId: string,
  jobStopId: string,
  opts?: { odometerEndKm?: number },
) {
  return http
    .post<TripSummary>(
      `/trips/${tripId}/pod/finalize`,
      {
        jobStopId,
        ...(opts?.odometerEndKm != null ? { odometerEndKm: opts.odometerEndKm } : {}),
      },
      // PDF generation + 3 SMTP sends with attachments often exceeds default 30s.
      { timeout: 120_000 },
    )
    .then((r) => r.data);
}

/** Authenticated blob fetch for POD signature / goods photo preview. */
export async function fetchTripPodArtifactBlob(
  tripId: string,
  jobStopId: string,
  kind: 'signature' | 'photo',
  index = 0,
): Promise<Blob> {
  const path =
    kind === 'signature'
      ? `/trips/${tripId}/pod/artifacts/${jobStopId}/signature`
      : `/trips/${tripId}/pod/artifacts/${jobStopId}/photos/${index}`;
  const response = await http.get<Blob>(path, { responseType: 'blob' });
  return response.data;
}

export function getSenderTrack(jobId: string) {
  return http.get<SenderTrack>(`/trips/jobs/${jobId}/track`).then((r) => r.data);
}

export type CarrierFleetLiveTrip = {
  tripId: string;
  jobId: string;
  jobTitle: string | null;
  tripStatus: string;
  onBreak: boolean;
  startedAt: string | null;
  vehicle: {
    id: string;
    label: string | null;
    registration: string | null;
    vehicleClass: string | null;
  } | null;
  driver: {
    id: string;
    name: string | null;
    email: string | null;
    phone?: string | null;
  } | null;
  latest: { lat: number; lng: number; recordedAt: string } | null;
  nextStop: {
    id: string;
    sequence: number;
    stopType: string;
    suburb: string | null;
    lat: number;
    lng: number;
  } | null;
  stops: Array<{
    id: string;
    sequence: number;
    stopType: string;
    suburb: string | null;
    lat: number | null;
    lng: number | null;
  }>;
};

export type CarrierFleetLiveResponse = {
  companyId: string;
  trips: CarrierFleetLiveTrip[];
};

export function getCarrierFleetLive() {
  return http.get<CarrierFleetLiveResponse>('/trips/fleet/live').then((r) => r.data);
}

export function getTripPod(tripId: string) {
  return http.get<TripPodSummary>(`/trips/${tripId}/pod`).then((r) => r.data);
}

export type TripDocumentKind = 'pod' | 'tax-invoice' | 'run-sheet' | 'ewd';
export type TripStopDocumentKind = 'pod-package' | 'signature-pdf';

/** Decode JSON error bodies returned when responseType is 'blob' so UI shows the real API message. */
async function rethrowDecodedBlobError(err: unknown): Promise<never> {
  if (isAxiosError(err) && err.response?.data instanceof Blob) {
    try {
      const text = await err.response.data.text();
      const parsed = JSON.parse(text) as { message?: string | string[] };
      if (parsed && parsed.message != null) {
        err.response.data = parsed;
      }
    } catch {
      // Not JSON — keep original Axios error
    }
  }
  throw err;
}

/** Authenticated PDF download for trip completion docs. */
export async function fetchTripDocumentBlob(
  tripId: string,
  kind: TripDocumentKind,
): Promise<Blob> {
  try {
    const response = await http.get<Blob>(`/trips/${tripId}/documents/${kind}`, {
      responseType: 'blob',
    });
    return response.data;
  } catch (err) {
    return rethrowDecodedBlobError(err);
  }
}

export async function fetchTripStopDocumentBlob(
  tripId: string,
  jobStopId: string,
  kind: TripStopDocumentKind,
): Promise<Blob> {
  try {
    const response = await http.get<Blob>(
      `/trips/${tripId}/documents/stops/${jobStopId}/${kind}`,
      { responseType: 'blob' },
    );
    return response.data;
  } catch (err) {
    return rethrowDecodedBlobError(err);
  }
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
