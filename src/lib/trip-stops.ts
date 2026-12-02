import type { TripSummary } from '@/lib/api/trips';

export type TripStopItem = NonNullable<NonNullable<TripSummary['job']>['stops']>[number];
export type TripStopProgressItem = NonNullable<TripSummary['stopsProgress']>[number];

export type RunSheetStopState = 'completed' | 'at_stop' | 'en_route' | 'upcoming';

export type RunSheetStop = {
  key: string;
  stop: TripStopItem;
  progress: TripStopProgressItem | null;
  /** 1-based stop number across the entire run (matches RouteMap pins & Run Sheet PDF). */
  stopNumber: number;
  totalStops: number;
  /** 1-based index within this stopType (e.g. Pickup 1, Pickup 2, Drop-off 1). */
  typeIndex: number;
  typeTotal: number;
  isPickup: boolean;
  isDropoff: boolean;
  /** Human-readable role label: "Pickup" / "Pickup 1" / "Drop-off" / "Drop-off 2". */
  roleLabel: string;
  /** Full heading: "Stop 1 of 4 · Pickup 1" or "Stop 1 of 2 · Pickup". */
  heading: string;
  /** Formatted address line + suburb + state + postcode. */
  addressSummary: string;
  /** Short place name: suburb + state, or label, or fallback. */
  placeLabel: string;
  state: RunSheetStopState;
  isActive: boolean;
};

/** Convert 0-based DB sequence to 1-based human stop number (matching RouteMap & Run Sheet PDF). */
export function formatStopNumber(sequence?: number | null, fallbackIndex = 0): number {
  return sequence != null && Number.isFinite(sequence) ? sequence + 1 : fallbackIndex + 1;
}

/** Convert raw stopType enum to AUS driver-friendly label. */
export function formatStopTypeLabel(stopType?: string | null): string {
  const upper = String(stopType ?? '').toUpperCase();
  if (upper === 'PICKUP') return 'Pickup';
  if (upper === 'DROPOFF') return 'Drop-off';
  if (upper === 'WAYPOINT') return 'Waypoint';
  return stopType?.trim() || 'Stop';
}

/** Build a compact place string from stop fields. */
export function formatStopPlace(stop: {
  suburb?: string | null;
  state?: string | null;
  postcode?: string | null;
  label?: string | null;
  addressLine?: string | null;
}): string {
  const parts: string[] = [];
  if (stop.suburb?.trim()) parts.push(stop.suburb.trim());
  const statePost = [stop.state?.trim(), stop.postcode?.trim()].filter(Boolean).join(' ');
  if (statePost) parts.push(statePost);
  if (parts.length > 0) return parts.join(', ');
  if (stop.addressLine?.trim()) return stop.addressLine.trim();
  if (stop.label?.trim()) return stop.label.trim();
  return '';
}

/** Build a full address summary for the Current Stop card and timeline. */
export function formatStopAddress(stop: {
  addressLine?: string | null;
  suburb?: string | null;
  state?: string | null;
  postcode?: string | null;
  label?: string | null;
}): string {
  const place = formatStopPlace(stop);
  const line = stop.addressLine?.trim();
  if (line && place && !place.includes(line)) {
    return `${line}, ${place}`;
  }
  return line || place || stop.label?.trim() || '';
}

/**
 * Build a strictly sequence-ordered Run Sheet combining planned `job.stops` with
 * live `stopsProgress`. Works cleanly for both single-stop (1P → 1D) and
 * multi-stop (Multi-P / Multi-D) jobs.
 */
export function buildOrderedRunSheet(
  stops: TripStopItem[] | null | undefined,
  stopsProgress: TripStopProgressItem[] | null | undefined,
  options?: { tripCompleted?: boolean },
): RunSheetStop[] {
  const sortedStops = [...(stops ?? [])].sort((a, b) => a.sequence - b.sequence);
  const progressList = stopsProgress ?? [];
  const progressByStopId = new Map<string, TripStopProgressItem>();
  const progressBySeq = new Map<number, TripStopProgressItem>();

  for (const row of progressList) {
    if (row.jobStopId) progressByStopId.set(row.jobStopId, row);
    if (row.stop?.sequence != null) progressBySeq.set(row.stop.sequence, row);
  }

  const totalStops = sortedStops.length;
  const typeTotals = new Map<string, number>();
  for (const s of sortedStops) {
    const key = String(s.stopType ?? '').toUpperCase();
    typeTotals.set(key, (typeTotals.get(key) ?? 0) + 1);
  }

  const typeCounters = new Map<string, number>();
  let foundActive = false;

  return sortedStops.map((stop, idx) => {
    const upperType = String(stop.stopType ?? '').toUpperCase();
    const isPickup = upperType === 'PICKUP';
    const isDropoff = upperType === 'DROPOFF';
    const typeIndex = (typeCounters.get(upperType) ?? 0) + 1;
    typeCounters.set(upperType, typeIndex);
    const typeTotal = typeTotals.get(upperType) ?? 1;

    const progress =
      (stop.id ? progressByStopId.get(stop.id) : undefined) ??
      progressBySeq.get(stop.sequence) ??
      null;

    const stopNumber = formatStopNumber(stop.sequence, idx);
    const baseRole = formatStopTypeLabel(stop.stopType);
    const roleLabel = typeTotal > 1 ? `${baseRole} ${typeIndex}` : baseRole;
    const heading =
      totalStops > 0
        ? `Stop ${stopNumber} of ${totalStops} · ${roleLabel}`
        : `Stop ${stopNumber} · ${roleLabel}`;

    const isDone =
      Boolean(options?.tripCompleted) ||
      Boolean(progress?.arrivalRecorded && progress?.exitedAt);
    const isDwelling = !isDone && Boolean(progress?.enteredAt && !progress?.exitedAt);

    let state: RunSheetStopState;
    if (isDone) {
      state = 'completed';
    } else if (isDwelling) {
      state = 'at_stop';
      foundActive = true;
    } else if (!foundActive) {
      state = 'en_route';
      foundActive = true;
    } else {
      state = 'upcoming';
    }

    return {
      key: stop.id ?? `stop-${stop.sequence}-${idx}`,
      stop,
      progress,
      stopNumber,
      totalStops,
      typeIndex,
      typeTotal,
      isPickup,
      isDropoff,
      roleLabel,
      heading,
      addressSummary: formatStopAddress(stop),
      placeLabel: formatStopPlace(stop),
      state,
      isActive: state === 'at_stop' || state === 'en_route',
    };
  });
}

/**
 * Returns true if any PICKUP stop earlier in the sequence than `target` is not yet completed.
 * Used to prevent premature "Notify approaching" for drop-offs while pickups remain.
 */
export function hasUnfinishedPriorPickup(
  runSheet: RunSheetStop[],
  target: RunSheetStop | null | undefined,
): boolean {
  if (!target) return false;
  return runSheet.some(
    (entry) =>
      entry.isPickup &&
      entry.stop.sequence < target.stop.sequence &&
      entry.state !== 'completed',
  );
}
