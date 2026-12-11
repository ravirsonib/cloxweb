import { getDriverTrip, tripLocation, type TripSummary } from '@/lib/api/trips';

export type GpsErrorCode =
  | 'PERMISSION_DENIED'
  | 'POSITION_UNAVAILABLE'
  | 'TIMEOUT'
  | 'UNSUPPORTED';

export type DevicePositionResult = {
  coords: { lat: number; lng: number } | null;
  errorCode: GpsErrorCode | null;
};

/**
 * Single choke-point for synthetic/mock GPS coordinates in the Driver UI.
 * Enabled automatically in Vite dev mode (`npm run dev`) or when QA/staging
 * explicitly sets `VITE_ENABLE_MOCK_GPS=true`. Always `false` in production builds
 * unless opted in.
 */
export function isMockGpsEnabled(): boolean {
  return Boolean(
    import.meta.env.DEV || import.meta.env.VITE_ENABLE_MOCK_GPS === 'true',
  );
}

/** Read real device GPS with structured error code for actionable driver prompts. */
export function readDevicePositionResult(): Promise<DevicePositionResult> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve({ coords: null, errorCode: 'UNSUPPORTED' });
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          coords: {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          },
          errorCode: null,
        }),
      (err) => {
        const code: GpsErrorCode =
          err.code === 1
            ? 'PERMISSION_DENIED'
            : err.code === 3
              ? 'TIMEOUT'
              : 'POSITION_UNAVAILABLE';
        resolve({ coords: null, errorCode: code });
      },
      { enableHighAccuracy: true, timeout: 8_000, maximumAge: 15_000 },
    );
  });
}

export function formatGpsUnavailableMessage(errorCode: GpsErrorCode | null): string {
  switch (errorCode) {
    case 'PERMISSION_DENIED':
      return 'Location permission is blocked. Enable GPS access in your browser or phone settings and try again.';
    case 'TIMEOUT':
      return 'GPS signal timed out. Move near the cab window or open air and try again.';
    case 'UNSUPPORTED':
      return 'This device/browser does not support GPS location. Use a GPS-enabled mobile device.';
    default:
      return 'Unable to read your GPS position right now. Check that Location Services are turned on and try again.';
  }
}

export type TripLocationResult = {
  geofence?: {
    activeStopId?: string | null;
    stopType?: string | null;
    inside?: boolean;
    entered?: boolean;
  };
};

type StopRow = NonNullable<NonNullable<TripSummary['job']>['stops']>[number];
type ProgressRow = NonNullable<TripSummary['stopsProgress']>[number];

function progressForStop(
  stop: StopRow,
  progress: ProgressRow[],
): ProgressRow | undefined {
  if (stop.id) {
    return progress.find((p) => p.jobStopId === stop.id);
  }
  return progress.find((p) => p.stop?.sequence === stop.sequence);
}

function isStopGeofenceDone(stop: StopRow, progress: ProgressRow[]): boolean {
  const p = progressForStop(stop, progress);
  return Boolean(p?.arrivalRecorded && p.exitedAt);
}

/** Dual ping — matches server antiBounceSamples default of 2. */
export async function pingLocationTwice(
  tripId: string,
  lat: number,
  lng: number,
): Promise<TripLocationResult> {
  await tripLocation(tripId, lat, lng);
  return tripLocation(tripId, lat, lng) as Promise<TripLocationResult>;
}

export function findNextDropoffTarget(
  trip: TripSummary,
): StopRow | null {
  const stops = [...(trip.job?.stops ?? [])].sort(
    (a, b) => a.sequence - b.sequence,
  );
  const progress = trip.stopsProgress ?? [];
  const dropoffs = stops.filter(
    (s) => String(s.stopType).toUpperCase() === 'DROPOFF',
  );
  return (
    dropoffs.find((s) => {
      const p = progressForStop(s, progress);
      return !p?.enteredAt && !p?.exitedAt;
    }) ??
    dropoffs.find((s) => s.lat != null && s.lng != null) ??
    dropoffs[0] ??
    null
  );
}

/**
 * Close every stop before the target drop-off (enter then leave if needed)
 * so geofence active-stop can advance.
 * In production (`allowMockGps: false`), refuses to fabricate prior stop pings
 * and throws `PRIOR_STOP_INCOMPLETE:<place>` so the driver completes stops in order.
 */
export async function closeStopsBeforeDropoff(
  tripId: string,
  target: StopRow,
  opts?: { allowMockGps?: boolean },
): Promise<TripSummary> {
  const allowMockGps = opts?.allowMockGps ?? isMockGpsEnabled();
  let trip = await getDriverTrip(tripId);
  const stops = [...(trip.job?.stops ?? [])].sort(
    (a, b) => a.sequence - b.sequence,
  );

  for (const stop of stops) {
    if (target.id && stop.id === target.id) break;
    if (stop.sequence >= target.sequence) break;

    trip = await getDriverTrip(tripId);
    const progress = trip.stopsProgress ?? [];
    if (isStopGeofenceDone(stop, progress)) continue;

    if (!allowMockGps) {
      const place = stop.suburb?.trim() || String(stop.stopType);
      throw new Error(`PRIOR_STOP_INCOMPLETE:${place}`);
    }

    if (stop.lat == null || stop.lng == null) {
      const place = stop.suburb?.trim() || String(stop.stopType);
      throw new Error(`PRIOR_STOP_NO_COORDS:${place}`);
    }

    const lat = Number(stop.lat);
    const lng = Number(stop.lng);
    const inside = { lat: lat + 0.00005, lng: lng + 0.00005 };
    const outside = { lat: lat + 0.01, lng: lng + 0.01 };
    const row = progressForStop(stop, progress);

    if (!row?.enteredAt) {
      await pingLocationTwice(tripId, inside.lat, inside.lng);
    }
    await pingLocationTwice(tripId, outside.lat, outside.lng);
  }

  return getDriverTrip(tripId);
}

export function isDropoffArrival(
  result: TripLocationResult | null | undefined,
): boolean {
  const g = result?.geofence;
  if (!g) return false;
  return (
    Boolean(g.entered) && String(g.stopType ?? '').toUpperCase() === 'DROPOFF'
  );
}

/**
 * Ensure prior stops are closed, then dual-ping at the drop-off.
 * In production (`allowMockGps: false`), requires real device GPS and never
 * fabricates stop coordinates. Throws coded errors for the UI to map to i18n.
 */
export async function arriveAtDropoffViaGeofence(
  tripId: string,
  device: { lat: number; lng: number } | null,
  distanceMetersFn: (
    a: { lat: number; lng: number },
    b: { lat: number; lng: number },
  ) => number,
  opts?: { allowMockGps?: boolean },
): Promise<TripLocationResult> {
  const allowMockGps = opts?.allowMockGps ?? isMockGpsEnabled();
  let trip = await getDriverTrip(tripId);
  const target = findNextDropoffTarget(trip);
  if (!target) {
    throw new Error('NO_DROPOFF');
  }
  if (target.lat == null || target.lng == null) {
    throw new Error('DROPOFF_NO_COORDS');
  }

  trip = await closeStopsBeforeDropoff(tripId, target, { allowMockGps });

  const stopPoint = { lat: Number(target.lat), lng: Number(target.lng) };
  let point: { lat: number; lng: number };

  if (allowMockGps) {
    const nearEnough =
      device != null && distanceMetersFn(device, stopPoint) <= 500;
    point =
      nearEnough && device
        ? device
        : { lat: stopPoint.lat + 0.00005, lng: stopPoint.lng + 0.00005 };
  } else {
    if (!device) {
      throw new Error('GPS_UNAVAILABLE');
    }
    point = device;
  }

  const result = await pingLocationTwice(tripId, point.lat, point.lng);
  if (!isDropoffArrival(result)) {
    if (!allowMockGps && device) {
      const meters = Math.round(distanceMetersFn(device, stopPoint));
      throw new Error(`ARRIVAL_OUTSIDE_GEOFENCE:${meters}`);
    }
    const stopType = String(result.geofence?.stopType ?? 'UNKNOWN');
    throw new Error(`ARRIVAL_NOT_DROPOFF:${stopType}`);
  }
  return result;
}
