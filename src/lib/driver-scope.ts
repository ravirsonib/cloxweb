/**
 * Single choke-point for Australian driver operating scope (Local ≤100 km / Linehaul 100 km+ / Both).
 * Used across Carrier Invite, Driver Management, Bidding, Reassignment, and Driver Onboarding.
 *
 * Note: Under NHVR (HVNL), Work Diary / EWD legality is always governed by actual trip distance
 * (>100 km radius) and vehicle GVM — operatingScope is for dispatch convenience, onboarding UX,
 * and non-blocking soft warnings.
 */

export const DRIVER_OPERATING_SCOPES = ['BOTH', 'LOCAL', 'LINEHAUL'] as const;

export type DriverOperatingScope = (typeof DRIVER_OPERATING_SCOPES)[number];

export const NHVR_LOCAL_RADIUS_KM = 100;

export type DriverScopeTone = 'info' | 'ok' | 'neutral';

export function normalizeDriverScope(scope?: string | null): DriverOperatingScope {
  if (scope === 'LOCAL' || scope === 'LINEHAUL' || scope === 'BOTH') return scope;
  return 'BOTH';
}

export function driverScopeTone(scope?: string | null): DriverScopeTone {
  switch (normalizeDriverScope(scope)) {
    case 'LOCAL':
      return 'info';
    case 'LINEHAUL':
      return 'ok';
    case 'BOTH':
    default:
      return 'neutral';
  }
}

export function driverScopeLabel(
  t: (key: string, opts?: Record<string, unknown>) => string,
  scope?: string | null,
): string {
  const normalized = normalizeDriverScope(scope);
  switch (normalized) {
    case 'LOCAL':
      return t('drivers.scope.LOCAL', { defaultValue: 'Local (≤100 km)' });
    case 'LINEHAUL':
      return t('drivers.scope.LINEHAUL', { defaultValue: 'Linehaul & Interstate (100 km+)' });
    case 'BOTH':
    default:
      return t('drivers.scope.BOTH', { defaultValue: 'Both (Local & Linehaul)' });
  }
}

export function driverScopeShortLabel(
  t: (key: string, opts?: Record<string, unknown>) => string,
  scope?: string | null,
): string {
  const normalized = normalizeDriverScope(scope);
  switch (normalized) {
    case 'LOCAL':
      return t('drivers.scopeShort.LOCAL', { defaultValue: 'Local ≤100 km' });
    case 'LINEHAUL':
      return t('drivers.scopeShort.LINEHAUL', { defaultValue: 'Linehaul 100 km+' });
    case 'BOTH':
    default:
      return t('drivers.scopeShort.BOTH', { defaultValue: 'Local & Linehaul' });
  }
}

/** True when a Local-only driver is selected for a >100 km trip (non-blocking soft warning). */
export function isLocalDriverOnLongHaulJob(
  scope?: string | null,
  routeDistanceKm?: number | null,
): boolean {
  return (
    normalizeDriverScope(scope) === 'LOCAL' &&
    typeof routeDistanceKm === 'number' &&
    Number.isFinite(routeDistanceKm) &&
    routeDistanceKm > NHVR_LOCAL_RADIUS_KM
  );
}

/**
 * Sort drivers so scope-matching drivers appear first for a given job distance
 * without hiding any driver (preserving manual override flexibility).
 */
export function sortDriversForJobDistance<T extends { operatingScope?: string | null }>(
  drivers: readonly T[],
  routeDistanceKm?: number | null,
): T[] {
  if (typeof routeDistanceKm !== 'number' || !Number.isFinite(routeDistanceKm)) {
    return [...drivers];
  }
  const isLongHaul = routeDistanceKm > NHVR_LOCAL_RADIUS_KM;
  const rank = (scope?: string | null): number => {
    const s = normalizeDriverScope(scope);
    if (isLongHaul) {
      if (s === 'LINEHAUL') return 0;
      if (s === 'BOTH') return 1;
      return 2;
    }
    if (s === 'LOCAL') return 0;
    if (s === 'BOTH') return 1;
    return 2;
  };
  return [...drivers].sort((a, b) => rank(a.operatingScope) - rank(b.operatingScope));
}
