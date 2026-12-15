import { z } from 'zod';

/** Keep in sync with api/src/shared/job-cargo.limits.ts */
export const MAX_JOB_DEAD_WEIGHT_KG = 50_000;
export const MAX_JOB_CHARGEABLE_WEIGHT_KG = 50_000;
export const MAX_JOB_LENGTH_CM = 2_000;
export const MAX_JOB_WIDTH_CM = 500;
export const MAX_JOB_HEIGHT_CM = 500;

/** Chargeable kg = max(dead, L×W×Hcm / 4000). */
export function chargeableWeightKg(params: {
  deadWeightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
}): number {
  const volumetric = (params.lengthCm * params.widthCm * params.heightCm) / 4000;
  return Math.max(params.deadWeightKg, volumetric);
}

export function isChargeableOverLimit(chargeableKg: number): boolean {
  return chargeableKg > MAX_JOB_CHARGEABLE_WEIGHT_KG;
}

export const AU_STATES = ['NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'NT', 'ACT'] as const;

export const AU_STATE_NAMES: Record<(typeof AU_STATES)[number], string> = {
  NSW: 'New South Wales',
  VIC: 'Victoria',
  QLD: 'Queensland',
  SA: 'South Australia',
  WA: 'Western Australia',
  TAS: 'Tasmania',
  NT: 'Northern Territory',
  ACT: 'Australian Capital Territory',
};

export const AU_STATE_OPTIONS: ReadonlyArray<{
  code: (typeof AU_STATES)[number];
  name: string;
  label: string;
}> = AU_STATES.map((code) => ({
  code,
  name: AU_STATE_NAMES[code],
  label: `${code} — ${AU_STATE_NAMES[code]}`,
}));

export type StateStopDefaults = {
  pickupAddressLine: string;
  pickupSuburb: string;
  pickupPostcode: string;
  dropoffAddressLine: string;
  dropoffSuburb: string;
  dropoffPostcode: string;
  lat: number;
  lng: number;
};

export const STATE_STOP_DEFAULTS: Record<string, StateStopDefaults> = {
  VIC: {
    pickupAddressLine: '1 Collins St',
    pickupSuburb: 'Melbourne',
    pickupPostcode: '3000',
    dropoffAddressLine: '100 Airport Dr',
    dropoffSuburb: 'Tullamarine',
    dropoffPostcode: '3045',
    lat: -37.8136,
    lng: 144.9631,
  },
  NSW: {
    pickupAddressLine: '1 Martin Pl',
    pickupSuburb: 'Sydney',
    pickupPostcode: '2000',
    dropoffAddressLine: '10 Keith Smith Ave',
    dropoffSuburb: 'Mascot',
    dropoffPostcode: '2020',
    lat: -33.8688,
    lng: 151.2093,
  },
  QLD: {
    pickupAddressLine: '100 Queen St',
    pickupSuburb: 'Brisbane City',
    pickupPostcode: '4000',
    dropoffAddressLine: '11 The Circuit',
    dropoffSuburb: 'Brisbane Airport',
    dropoffPostcode: '4008',
    lat: -27.4705,
    lng: 153.026,
  },
  SA: {
    pickupAddressLine: '1 King William St',
    pickupSuburb: 'Adelaide',
    pickupPostcode: '5000',
    dropoffAddressLine: '1 James Schofield Dr',
    dropoffSuburb: 'Adelaide Airport',
    dropoffPostcode: '5950',
    lat: -34.9285,
    lng: 138.6007,
  },
  WA: {
    pickupAddressLine: '100 St Georges Tce',
    pickupSuburb: 'Perth',
    pickupPostcode: '6000',
    dropoffAddressLine: '2 George Wiencke Dr',
    dropoffSuburb: 'Perth Airport',
    dropoffPostcode: '6105',
    lat: -31.9523,
    lng: 115.8613,
  },
  TAS: {
    pickupAddressLine: '1 Elizabeth St',
    pickupSuburb: 'Hobart',
    pickupPostcode: '7000',
    dropoffAddressLine: '60 Holyman Ave',
    dropoffSuburb: 'Cambridge',
    dropoffPostcode: '7170',
    lat: -42.8821,
    lng: 147.3272,
  },
  NT: {
    pickupAddressLine: '1 Smith St',
    pickupSuburb: 'Darwin City',
    pickupPostcode: '0800',
    dropoffAddressLine: '1 Fenton Ct',
    dropoffSuburb: 'Eaton',
    dropoffPostcode: '0820',
    lat: -12.4634,
    lng: 130.8456,
  },
  ACT: {
    pickupAddressLine: '1 London Cct',
    pickupSuburb: 'Canberra',
    pickupPostcode: '2601',
    dropoffAddressLine: '21 Brindabella Cct',
    dropoffSuburb: 'Pialligo',
    dropoffPostcode: '2609',
    lat: -35.2809,
    lng: 149.13,
  },
};

export function getStateStopDefaults(stateCode?: string | null): StateStopDefaults {
  const normalized = String(stateCode ?? '').trim().toUpperCase();
  return STATE_STOP_DEFAULTS[normalized] ?? STATE_STOP_DEFAULTS.VIC!;
}

const AU_STATE_POSTCODE_RANGES: Record<string, ReadonlyArray<[number, number]>> = {
  NSW: [
    [1000, 2599],
    [2619, 2899],
    [2921, 2999],
  ],
  ACT: [
    [200, 299],
    [2600, 2618],
    [2900, 2920],
  ],
  VIC: [
    [3000, 3999],
    [8000, 8999],
  ],
  QLD: [
    [4000, 4999],
    [9000, 9999],
  ],
  SA: [[5000, 5999]],
  WA: [
    [6000, 6797],
    [6800, 6999],
  ],
  TAS: [[7000, 7999]],
  NT: [[800, 999]],
};

export const AU_STATE_POSTCODE_HINTS: Record<string, string> = {
  NSW: '1000–2599, 2619–2899, 2921–2999',
  ACT: '0200–0299, 2600–2618, 2900–2920',
  VIC: '3000–3999, 8000–8999',
  QLD: '4000–4999, 9000–9999',
  SA: '5000–5999',
  WA: '6000–6797, 6800–6999',
  TAS: '7000–7999',
  NT: '0800–0999',
};

/** Validates 4-digit numeric Australian postcode within valid Australia Post ranges (0200–9999). */
export function isValidAuPostcode(postcode: string | null | undefined): boolean {
  const trimmed = String(postcode ?? '').trim();
  if (!/^\d{4}$/.test(trimmed)) return false;
  const num = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(num) || num < 200) return false;
  return Object.values(AU_STATE_POSTCODE_RANGES).some((ranges) =>
    ranges.some(([min, max]) => num >= min && num <= max),
  );
}

/** Validates 4-digit Australian postcode against the selected Australian state's postcode range. */
export function isValidAuPostcodeForState(
  postcode: string | null | undefined,
  state: string | null | undefined,
): boolean {
  const trimmed = String(postcode ?? '').trim();
  if (!/^\d{4}$/.test(trimmed)) return false;
  const num = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(num) || num < 200) return false;
  const st = String(state ?? '').trim().toUpperCase();
  const ranges = AU_STATE_POSTCODE_RANGES[st];
  if (!ranges) return isValidAuPostcode(trimmed);
  return ranges.some(([min, max]) => num >= min && num <= max);
}

export function auPostcodeErrorForState(state: string | null | undefined): string {
  const st = String(state ?? '').trim().toUpperCase();
  const hint = AU_STATE_POSTCODE_HINTS[st];
  if (hint) {
    return `Enter a valid 4-digit postcode for ${st} (${hint})`;
  }
  return 'Enter a valid 4-digit Australian postcode (e.g. 3000)';
}

export const LICENCE_CLASSES = ['C', 'LR', 'MR', 'HR', 'HC', 'MC'] as const;

/** Keep in sync with api LICENCE_CLASS_RANK. */
export const LICENCE_CLASS_RANK: Record<string, number> = {
  C: 1,
  LR: 2,
  MR: 3,
  HR: 4,
  HC: 5,
  MC: 6,
};

export function licenceClassRank(licenceClass: string | null | undefined): number {
  if (!licenceClass) return 0;
  return LICENCE_CLASS_RANK[licenceClass.toUpperCase()] ?? 0;
}

export function isDriverLicenceExpiryValid(
  licenceExpiry: string | Date | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!licenceExpiry) return false;
  const expiry =
    typeof licenceExpiry === 'string' ? new Date(licenceExpiry) : licenceExpiry;
  if (Number.isNaN(expiry.getTime())) return false;
  return expiry.getTime() > now.getTime();
}

/** Phase 1 selectable fleet codes (G0-12: no motorbike/car). Mirrors active API defaults. */
export const VEHICLE_CLASSES = [
  'UTE',
  'VAN_SWB',
  'VAN_MWB',
  'VAN',
  'RIGID_1_2T',
  'RIGID_3T',
  'RIGID_3_4T',
  'RIGID_4_6T',
  'RIGID_8_10T',
  'RIGID_12_14',
  'FLATBED',
  'REEFER',
  'CRANE',
  'SEMI',
  'CONTAINER',
  'BDOUBLE',
  'ROAD_TRAIN',
] as const;

export type VehicleClass = (typeof VEHICLE_CLASSES)[number];

export type VehicleClassSpec = {
  code: VehicleClass;
  name: string;
  subTitle: string;
  rank: number;
  maxChargeableWeightKg: number;
  maxLengthCm: number;
  maxWidthCm: number;
  maxHeightCm: number;
  minLicence: string;
  /** Legacy class retained only for historical records / existing fleet vehicles (hidden from new pickers). */
  isLegacy?: boolean;
};

export const CLOX_VEHICLE_SPECS: readonly VehicleClassSpec[] = [
  {
    code: 'UTE',
    name: 'Ute',
    subTitle: 'Up to 1.0t',
    rank: 3,
    maxChargeableWeightKg: 1000,
    maxLengthCm: 240,
    maxWidthCm: 180,
    maxHeightCm: 150,
    minLicence: 'C',
  },
  {
    code: 'VAN_SWB',
    name: 'Small Van SWB',
    subTitle: 'Up to 1.0t',
    rank: 4,
    maxChargeableWeightKg: 1000,
    maxLengthCm: 250,
    maxWidthCm: 150,
    maxHeightCm: 150,
    minLicence: 'C',
  },
  {
    code: 'VAN_MWB',
    name: 'Medium Van MWB',
    subTitle: 'Up to 1.2t',
    rank: 5,
    maxChargeableWeightKg: 1200,
    maxLengthCm: 300,
    maxWidthCm: 170,
    maxHeightCm: 170,
    minLicence: 'C',
  },
  {
    code: 'VAN',
    name: 'Large Van LWB',
    subTitle: 'Up to 1.5t',
    rank: 6,
    maxChargeableWeightKg: 1500,
    maxLengthCm: 340,
    maxWidthCm: 180,
    maxHeightCm: 190,
    minLicence: 'C',
  },
  {
    code: 'RIGID_1_2T',
    name: 'Rigid 1–2T',
    subTitle: 'Up to 2.5t',
    rank: 7,
    maxChargeableWeightKg: 2500,
    maxLengthCm: 450,
    maxWidthCm: 220,
    maxHeightCm: 220,
    minLicence: 'LR',
  },
  {
    code: 'RIGID_3T',
    name: 'Rigid 3T',
    subTitle: 'Up to 3.0t',
    rank: 8,
    maxChargeableWeightKg: 3000,
    maxLengthCm: 520,
    maxWidthCm: 230,
    maxHeightCm: 230,
    minLicence: 'MR',
  },
  {
    code: 'RIGID_3_4T',
    name: 'Rigid 3–4T',
    subTitle: 'Up to 5.0t',
    rank: 9,
    maxChargeableWeightKg: 5000,
    maxLengthCm: 650,
    maxWidthCm: 245,
    maxHeightCm: 250,
    minLicence: 'MR',
  },
  {
    code: 'RIGID_4_6T',
    name: 'Rigid 4–6T',
    subTitle: 'Up to 6.0t',
    rank: 10,
    maxChargeableWeightKg: 6000,
    maxLengthCm: 700,
    maxWidthCm: 245,
    maxHeightCm: 250,
    minLicence: 'MR',
  },
  {
    code: 'RIGID_8_10T',
    name: 'Rigid 8–10T',
    subTitle: 'Up to 10.0t',
    rank: 11,
    maxChargeableWeightKg: 10000,
    maxLengthCm: 850,
    maxWidthCm: 245,
    maxHeightCm: 260,
    minLicence: 'HR',
  },
  {
    code: 'RIGID_12_14',
    name: 'Rigid 12–14 pallet',
    subTitle: 'Up to 12.0t',
    rank: 12,
    maxChargeableWeightKg: 12000,
    maxLengthCm: 1000,
    maxWidthCm: 245,
    maxHeightCm: 270,
    minLicence: 'HR',
  },
  {
    code: 'FLATBED',
    name: 'Flatbed / Tray',
    subTitle: 'Up to 12.0t',
    rank: 13,
    maxChargeableWeightKg: 12000,
    maxLengthCm: 1200,
    maxWidthCm: 250,
    maxHeightCm: 300,
    minLicence: 'HR',
  },
  {
    code: 'REEFER',
    name: 'Refrigerated',
    subTitle: 'Up to 12.0t',
    rank: 14,
    maxChargeableWeightKg: 12000,
    maxLengthCm: 1000,
    maxWidthCm: 245,
    maxHeightCm: 270,
    minLicence: 'HR',
  },
  {
    code: 'CRANE',
    name: 'Crane / Hiab',
    subTitle: 'Up to 12.0t',
    rank: 15,
    maxChargeableWeightKg: 12000,
    maxLengthCm: 1000,
    maxWidthCm: 250,
    maxHeightCm: 300,
    minLicence: 'HR',
  },
  {
    code: 'SEMI',
    name: 'Prime Mover / Semi-Trailer',
    subTitle: 'Up to 24.0t',
    rank: 16,
    maxChargeableWeightKg: 24000,
    maxLengthCm: 1360,
    maxWidthCm: 250,
    maxHeightCm: 270,
    minLicence: 'HC',
  },
  {
    code: 'CONTAINER',
    name: 'Container (legacy — use Prime Mover + Skel Trailer)',
    subTitle: 'Up to 28.0t',
    rank: 17,
    maxChargeableWeightKg: 28000,
    maxLengthCm: 1220,
    maxWidthCm: 250,
    maxHeightCm: 290,
    minLicence: 'HC',
    isLegacy: true,
  },
  {
    code: 'BDOUBLE',
    name: 'B-Double',
    subTitle: 'Up to 38.0t',
    rank: 18,
    maxChargeableWeightKg: 38000,
    maxLengthCm: 2000,
    maxWidthCm: 250,
    maxHeightCm: 430,
    minLicence: 'MC',
  },
  {
    code: 'ROAD_TRAIN',
    name: 'Road Train',
    subTitle: 'Up to 120.0t',
    rank: 19,
    maxChargeableWeightKg: 120000,
    maxLengthCm: 3500,
    maxWidthCm: 250,
    maxHeightCm: 430,
    minLicence: 'MC',
  },
] as const;

export const SELECTABLE_VEHICLE_SPECS: readonly VehicleClassSpec[] =
  CLOX_VEHICLE_SPECS.filter((s) => !s.isLegacy);

/**
 * Build `<option>` entries for carrier fleet/onboarding vehicle-class dropdowns.
 * Hides legacy `CONTAINER` for new vehicles, normalizes legacy `SEMI` label to
 * `Prime Mover / Semi-Trailer (up to 24t)`, and preserves a legacy class only
 * when editing an existing vehicle that already uses it.
 */
export function buildVehicleClassOptions(
  apiClasses: ReadonlyArray<{ code: string; name?: string | null }> | undefined,
  currentValue?: string | null,
): Array<{ code: string; name: string }> {
  const current = currentValue?.trim().toUpperCase() || '';
  const source =
    apiClasses && apiClasses.length > 0
      ? apiClasses.map((c) => ({
          code: c.code,
          name:
            c.code === 'SEMI' &&
            (!c.name || c.name === 'Semi-Trailer (up to 24t)' || c.name === 'Semi-Trailer')
              ? 'Prime Mover / Semi-Trailer (up to 24t)'
              : c.name || c.code,
        }))
      : SELECTABLE_VEHICLE_SPECS.map((s) => ({
          code: s.code,
          name: `${s.name} (${s.subTitle.toLowerCase()})`,
        }));

  const filtered = source.filter((c) => c.code !== 'CONTAINER' || current === 'CONTAINER');
  if (current === 'CONTAINER' && !filtered.some((c) => c.code === 'CONTAINER')) {
    filtered.push({
      code: 'CONTAINER',
      name: 'Container (legacy — use Prime Mover + Skel Trailer)',
    });
  }
  return filtered;
}

export const VEHICLE_CLASS_RANK: Record<string, number> = Object.fromEntries(
  CLOX_VEHICLE_SPECS.map((s) => [s.code, s.rank]),
);

/** Default min licence per vehicle class (overridden by /jobs/meta/vehicle-classes). */
export const VEHICLE_MIN_LICENCE: Record<string, string> = Object.fromEntries(
  CLOX_VEHICLE_SPECS.map((c) => [c.code, c.minLicence]),
);

/** True if driver licence covers the vehicle class (same rule as API assignment gates). */
export function licenceCoversVehicleClass(
  licenceClass: string | null | undefined,
  vehicleClass: string | null | undefined,
  minLicenceMap?: Record<string, string>,
): boolean {
  if (!vehicleClass) return Boolean(licenceClass);
  const map = minLicenceMap
    ? { ...VEHICLE_MIN_LICENCE, ...minLicenceMap }
    : VEHICLE_MIN_LICENCE;
  const minLicence = map[vehicleClass.toUpperCase()];
  if (!minLicence) return false;
  return licenceClassRank(licenceClass) >= licenceClassRank(minLicence);
}

export type {
  LoadTypeParentMeta as CloxLoadTypeMeta,
  LoadTypeSubtypeMeta,
  LoadTypeBadgeTone,
} from './load-types';
export {
  CLOX_LOAD_TYPES,
  CLOX_LOAD_TYPE_CODES,
  normalizeLoadTypesSelection,
  nextLoadTypesOnParentToggle,
  nextLoadTypeSubtypesOnToggle,
  pruneLoadTypeSubtypes,
  ensureDefaultSubtypesForParents,
  parentsMissingRequiredSubtype,
  subtypeParentCode,
  parentByCode,
} from './load-types';

/**
 * Indicative GVM (kg) by class for form defaults only — carrier must confirm
 * against the vehicle’s compliance plate / registration papers.
 * Keep in sync with api DEFAULT_VEHICLE_CLASSES suggestedGvmKg.
 */
const SUGGESTED_GVM_KG: Record<VehicleClass, number> = {
  UTE: 3500,
  VAN_SWB: 3500,
  VAN_MWB: 4000,
  VAN: 4500,
  RIGID_1_2T: 8000,
  RIGID_3T: 10_000,
  RIGID_3_4T: 15_000,
  RIGID_4_6T: 16_000,
  RIGID_8_10T: 22_000,
  RIGID_12_14: 26_000,
  FLATBED: 26_000,
  REEFER: 26_000,
  CRANE: 28_000,
  SEMI: 42_500,
  CONTAINER: 45_000,
  BDOUBLE: 62_500,
  ROAD_TRAIN: 140_000,
};

/** Indicative tare (kg) defaults paired with suggested GVM. Keep in sync with api suggestedTareKg. */
const SUGGESTED_TARE_KG: Record<VehicleClass, number> = {
  UTE: 2000,
  VAN_SWB: 2000,
  VAN_MWB: 2200,
  VAN: 2500,
  RIGID_1_2T: 3500,
  RIGID_3T: 4500,
  RIGID_3_4T: 7000,
  RIGID_4_6T: 7500,
  RIGID_8_10T: 10_000,
  RIGID_12_14: 12_000,
  FLATBED: 11_000,
  REEFER: 13_000,
  CRANE: 14_000,
  SEMI: 15_000,
  CONTAINER: 16_000,
  BDOUBLE: 20_000,
  ROAD_TRAIN: 40_000,
};

export function suggestedGvmKgForClass(
  vehicleClass: string | null | undefined,
  map?: Record<string, number>,
): number {
  const key = String(vehicleClass ?? '').toUpperCase();
  if (map && map[key] != null) return map[key];
  return (SUGGESTED_GVM_KG as Record<string, number>)[key] ?? SUGGESTED_GVM_KG.RIGID_1_2T;
}

export function suggestedTareKgForClass(
  vehicleClass: string | null | undefined,
  map?: Record<string, number>,
): number {
  const key = String(vehicleClass ?? '').toUpperCase();
  if (map && map[key] != null) return map[key];
  return (SUGGESTED_TARE_KG as Record<string, number>)[key] ?? SUGGESTED_TARE_KG.RIGID_1_2T;
}

export function vehicleClassRank(
  vehicleClass: string | null | undefined,
  ranks?: Record<string, number>,
): number {
  if (!vehicleClass) return 0;
  const map = ranks ? { ...VEHICLE_CLASS_RANK, ...ranks } : VEHICLE_CLASS_RANK;
  return map[vehicleClass.toUpperCase()] ?? 0;
}

/** Keep in sync with api VEHICLE_CLASS_MAX_CHARGEABLE_KG / recommendVehicleClass. */
const VEHICLE_CLASS_MAX_CHARGEABLE_KG: Record<string, number> = {
  UTE: 1000,
  VAN: 1500,
  RIGID_1_2T: 2500,
  RIGID_3_4T: 5000,
  SEMI: 15_000,
  BDOUBLE: 50_000,
};

export function recommendVehicleClass(
  chargeableKg: number,
  maxChargeableMap?: Record<string, number>,
  ranks?: Record<string, number>,
): string {
  if (maxChargeableMap && Object.keys(maxChargeableMap).length > 0) {
    const mergedMax = { ...VEHICLE_CLASS_MAX_CHARGEABLE_KG, ...maxChargeableMap };
    const mergedRank = { ...VEHICLE_CLASS_RANK, ...ranks };
    const sorted = Object.entries(mergedMax).sort(
      (a, b) => (mergedRank[a[0]] ?? 99) - (mergedRank[b[0]] ?? 99),
    );
    for (const [code, maxKg] of sorted) {
      if (chargeableKg <= maxKg) return code;
    }
    return sorted[sorted.length - 1]?.[0] ?? 'BDOUBLE';
  }
  if (chargeableKg <= 1000) return 'UTE';
  if (chargeableKg <= 1500) return 'VAN';
  if (chargeableKg <= 2500) return 'RIGID_1_2T';
  if (chargeableKg <= 5000) return 'RIGID_3_4T';
  if (chargeableKg <= 15_000) return 'SEMI';
  return 'BDOUBLE';
}

/** True if offered class is same or larger than required minimum. */
export function isVehicleClassAdequate(
  offeredClass: string | null | undefined,
  minClass: string | null | undefined,
  ranks?: Record<string, number>,
): boolean {
  if (!minClass) return true;
  return vehicleClassRank(offeredClass, ranks) >= vehicleClassRank(minClass, ranks);
}

/** Board/bid: rank adequate, or UTE/etc. payload covers chargeable kg for near minClass. */
export function isVehicleAdequateForJob(
  offeredClass: string | null | undefined,
  minClass: string | null | undefined,
  chargeableKg: number | null | undefined,
  ranks?: Record<string, number>,
  maxChargeableMap?: Record<string, number>,
): boolean {
  if (isVehicleClassAdequate(offeredClass, minClass, ranks)) return true;
  if (chargeableKg == null || chargeableKg <= 0 || !offeredClass) return false;
  const maxMap = maxChargeableMap
    ? { ...VEHICLE_CLASS_MAX_CHARGEABLE_KG, ...maxChargeableMap }
    : VEHICLE_CLASS_MAX_CHARGEABLE_KG;
  const offeredMax = maxMap[offeredClass.toUpperCase()];
  if (offeredMax == null || chargeableKg > offeredMax) return false;
  const weightMin = recommendVehicleClass(chargeableKg, maxChargeableMap, ranks);
  if (!minClass) return isVehicleClassAdequate(offeredClass, weightMin, ranks);
  if (vehicleClassRank(minClass, ranks) > vehicleClassRank(weightMin, ranks) + 1) return false;
  return isVehicleClassAdequate(offeredClass, weightMin, ranks);
}

const ABN_MOD89_WEIGHTS = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19] as const;

/** Official ATO Mod-89 ABN checksum validation. */
export function isValidAbnChecksum(raw: string): boolean {
  const digits = raw.replace(/\s/g, '');
  if (!/^\d{11}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 11; i += 1) {
    const d = Number(digits[i]) - (i === 0 ? 1 : 0);
    sum += d * ABN_MOD89_WEIGHTS[i]!;
  }
  return sum % 89 === 0;
}

/** Align with API carrier/sender ABN: strip spaces, require 11 digits & valid ATO Mod-89 checksum. */
export function abnSchema(requiredMessage: string, invalidMessage: string) {
  return z
    .string()
    .trim()
    .transform((value) => value.replace(/\s/g, ''))
    .pipe(
      z
        .string()
        .min(1, requiredMessage)
        .regex(/^\d{11}$/, invalidMessage)
        .refine(
          isValidAbnChecksum,
          'Enter a valid 11-digit Australian Business Number (ABN checksum invalid).',
        ),
    );
}

/** Optional AU phone — empty OK; rejects letters/junk; +61 or 0… digits. */
export function optionalPhoneSchema(invalidMessage: string) {
  return z
    .string()
    .trim()
    .optional()
    .superRefine((value, ctx) => {
      if (!value) return;
      if (!/^[+\d\s().\-]+$/.test(value)) {
        ctx.addIssue({ code: 'custom', message: invalidMessage });
        return;
      }
      const digits = value.replace(/\D/g, '');
      if (!/^61\d{8,10}$/.test(digits) && !/^0\d{8,10}$/.test(digits)) {
        ctx.addIssue({ code: 'custom', message: invalidMessage });
      }
    });
}

/** Required AU phone — same digit rules as optionalPhoneSchema. */
export function requiredPhoneSchema(requiredMessage: string, invalidMessage: string) {
  return z
    .string()
    .trim()
    .min(1, requiredMessage)
    .superRefine((value, ctx) => {
      if (!/^[+\d\s().\-]+$/.test(value)) {
        ctx.addIssue({ code: 'custom', message: invalidMessage });
        return;
      }
      const digits = value.replace(/\D/g, '');
      if (!/^61\d{8,10}$/.test(digits) && !/^0\d{8,10}$/.test(digits)) {
        ctx.addIssue({ code: 'custom', message: invalidMessage });
      }
    });
}

/** Date-only (`YYYY-MM-DD`) must be today or later (past dates rejected). */
export function futureDateSchema(requiredMessage: string, futureMessage: string) {
  return z
    .string()
    .min(1, requiredMessage)
    .refine((value) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return false;
      const today = new Date();
      const yyyy = today.getFullYear();
      const mm = String(today.getMonth() + 1).padStart(2, '0');
      const dd = String(today.getDate()).padStart(2, '0');
      return value.trim() >= `${yyyy}-${mm}-${dd}`;
    }, futureMessage);
}

/**
 * HTML `<input type="number">` with `valueAsNumber` yields `NaN` when empty.
 * Accepts undefined / NaN as “unset”; otherwise a positive int up to `max`.
 * Uses `union` (not `preprocess`) so `zodResolver` stays typed for `useForm`.
 */
export function optionalNumberFromInputSchema(max: number): z.ZodType<number | undefined> {
  return z.union([
    z.undefined(),
    z.nan().transform(() => undefined),
    z.number().int().positive().max(max),
  ]);
}

/**
 * Same empty/NaN handling as {@link optionalNumberFromInputSchema} but allows
 * non-negative decimals (e.g. $/km rates, AUD amounts) instead of positive ints.
 */
export function optionalDecimalFromInputSchema(max: number): z.ZodType<number | undefined> {
  return z.union([
    z.undefined(),
    z.nan().transform(() => undefined),
    z.number().min(0).max(max),
  ]);
}

/**
 * Required positive decimal from `<input type="number" valueAsNumber>`.
 * Maps empty/NaN to a clear required error instead of Zod’s “received NaN”.
 */
export function positiveNumberFromInputSchema(
  max: number,
  messages: { required: string; positive: string; max: string },
): z.ZodType<number> {
  return z.preprocess((v) => {
    if (v === '' || v == null) return undefined;
    if (typeof v === 'number' && Number.isNaN(v)) return undefined;
    if (typeof v === 'string' && v.trim() === '') return undefined;
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? n : undefined;
  }, z.number({ message: messages.required }).positive(messages.positive).max(max, messages.max));
}
