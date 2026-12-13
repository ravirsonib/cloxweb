/**
 * Admin mirror of api/src/modules/carrier/vehicle-units.util.ts — keep in sync.
 * Multi-unit RWC / COI required roles by vehicle class + combination config.
 */

export type VehicleUnitRoleCode = 'POWERED' | 'TRAILER_1' | 'TRAILER_2' | 'TRAILER_3';

export type CombinationConfigCode =
  | 'NONE'
  | 'SEMI'
  | 'BDOUBLE'
  | 'RT_DOUBLE'
  | 'RT_TRIPLE';

export const VEHICLE_UNIT_ROLE_LABELS: Record<VehicleUnitRoleCode, string> = {
  POWERED: 'Prime Mover',
  TRAILER_1: 'Trailer A (Lead)',
  TRAILER_2: 'Trailer B (Rear)',
  TRAILER_3: 'Trailer C',
};

const TWO_UNIT_CLASSES = new Set(['SEMI', 'CONTAINER']);

export function defaultCombinationConfigForClass(
  vehicleClass: string | null | undefined,
): CombinationConfigCode {
  const cls = (vehicleClass ?? '').trim().toUpperCase();
  if (TWO_UNIT_CLASSES.has(cls)) return 'SEMI';
  if (cls === 'BDOUBLE') return 'BDOUBLE';
  if (cls === 'ROAD_TRAIN') return 'RT_DOUBLE';
  return 'NONE';
}

export function requiredUnitsForVehicle(
  vehicleClass: string | null | undefined,
  combinationConfig?: CombinationConfigCode | null,
): VehicleUnitRoleCode[] {
  const cls = (vehicleClass ?? '').trim().toUpperCase();
  const config =
    combinationConfig && combinationConfig !== 'NONE'
      ? combinationConfig
      : defaultCombinationConfigForClass(cls);

  switch (config) {
    case 'SEMI':
      return ['POWERED', 'TRAILER_1'];
    case 'BDOUBLE':
      return ['POWERED', 'TRAILER_1', 'TRAILER_2'];
    case 'RT_DOUBLE':
      return ['POWERED', 'TRAILER_1', 'TRAILER_2'];
    case 'RT_TRIPLE':
      return ['POWERED', 'TRAILER_1', 'TRAILER_2', 'TRAILER_3'];
    case 'NONE':
    default:
      return ['POWERED'];
  }
}

export function isArticulatedClass(vehicleClass: string | null | undefined): boolean {
  const cls = (vehicleClass ?? '').trim().toUpperCase();
  return cls === 'SEMI' || cls === 'CONTAINER' || cls === 'BDOUBLE' || cls === 'ROAD_TRAIN';
}

const LIGHT_VEHICLE_CLASSES = new Set(['CAR', 'UTE', 'VAN_SWB', 'VAN_MWB', 'VAN']);

/**
 * Under Australia's ADG Code 7.9, heavy DG vehicle licences apply to heavy/bulk
 * transport vehicles — not standard light commercial utes or vans (< 4.5 t GVM).
 */
export function supportsDgVehicleLicence(vehicleClass: string | null | undefined): boolean {
  const cls = (vehicleClass ?? '').trim().toUpperCase();
  if (!cls) return false;
  return !LIGHT_VEHICLE_CLASSES.has(cls);
}

/**
 * Unit RWC/COI still needs a (re)upload from the carrier.
 * Includes PENDING (e.g. stuck UPLOAD_PENDING) — not only MISSING/EXPIRED.
 */
export function unitRwcNeedsUpload(state: string | null | undefined): boolean {
  return !state || state === 'MISSING' || state === 'EXPIRED' || state === 'PENDING';
}
