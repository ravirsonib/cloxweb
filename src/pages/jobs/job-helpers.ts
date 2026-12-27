import { resolveAuLocality, type JobSummary } from '@/lib/api';
import type { ValidationErrorItem } from '@/components/ui';
import {
  formatDateTime,
  formatLocationDateTime,
  fromDatetimeLocalValue,
} from '@/lib/datetime';
import type { ListStatusTone } from '@/lib/status-list';
import type { SiteInductionMode } from '@/lib/site-induction';
import type { TrailerBodyType } from '@/lib/trailer-equipment';
import { isTrailerEquipmentClass } from '@/lib/trailer-equipment';
import {
  ensureDefaultSubtypesForParents,
  getStateStopDefaults,
} from '@/lib/validation';

export type SenderJobBucket =
  | 'draft'
  | 'bidding'
  | 'assigned'
  | 'in_transit'
  | 'completed'
  | 'closed';
export type SenderJobFilter = 'all' | SenderJobBucket;

export const SENDER_JOB_FILTERS = [
  'all',
  'draft',
  'bidding',
  'assigned',
  'in_transit',
  'completed',
  'closed',
] as const satisfies readonly SenderJobFilter[];

export const SENDER_JOB_SORT: Record<SenderJobBucket, number> = {
  bidding: 0,
  assigned: 1,
  in_transit: 2,
  draft: 3,
  completed: 4,
  closed: 5,
};

export const SENDER_JOB_TONE: Record<SenderJobBucket, ListStatusTone> = {
  draft: 'neutral',
  bidding: 'warn',
  assigned: 'info',
  in_transit: 'info',
  completed: 'ok',
  closed: 'danger',
};

export function senderJobBucket(job: JobSummary): SenderJobBucket {
  switch (job.status) {
    case 'DRAFT':
      return 'draft';
    case 'PUBLISHED':
    case 'BIDDING':
      return 'bidding';
    case 'ASSIGNED':
      return 'assigned';
    case 'IN_TRANSIT':
      return 'in_transit';
    case 'COMPLETED':
      return 'completed';
    case 'CANCELLED':
    case 'EXPIRED':
    default:
      return 'closed';
  }
}

export function canRepeatOrRepostJob(status: string): 'book_again' | 'repost' | null {
  if (status === 'COMPLETED') return 'book_again';
  if (status === 'CANCELLED' || status === 'EXPIRED') return 'repost';
  return null;
}

export function formatWhen(value: string | null | undefined) {
  if (!value) return null;
  const formatted = formatDateTime(value);
  return formatted === '—' ? null : formatted;
}

export function formatPickupWhen(
  value: string | null | undefined,
  state?: string | null,
) {
  if (!value) return null;
  const formatted = formatLocationDateTime(value, state);
  return formatted === '—' ? null : formatted;
}


export function formatAbn(val?: string | null) {
  if (!val) return '';
  const digits = val.replace(/\D/g, '');
  if (digits.length !== 11) return val;
  return `${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5, 8)} ${digits.slice(8, 11)}`;
}

export const STATE_ANCHOR_COORDS: Record<string, { lat: number; lng: number }> = {
  VIC: { lat: -37.8136, lng: 144.9631 },
  NSW: { lat: -33.8688, lng: 151.2093 },
  QLD: { lat: -27.4705, lng: 153.026 },
  WA: { lat: -31.9523, lng: 115.8613 },
  SA: { lat: -34.9285, lng: 138.6007 },
  TAS: { lat: -42.8821, lng: 147.3272 },
  ACT: { lat: -35.2809, lng: 149.13 },
  NT: { lat: -12.4634, lng: 130.8456 },
};

const STATE_CAPITAL_ALIASES: Record<string, { suburbs: string[]; postcodes: string[] }> = {
  VIC: { suburbs: ['MELBOURNE'], postcodes: ['3000'] },
  NSW: { suburbs: ['SYDNEY'], postcodes: ['2000'] },
  QLD: { suburbs: ['BRISBANE', 'BRISBANE CITY'], postcodes: ['4000'] },
  WA: { suburbs: ['PERTH'], postcodes: ['6000'] },
  SA: { suburbs: ['ADELAIDE'], postcodes: ['5000'] },
  TAS: { suburbs: ['HOBART'], postcodes: ['7000'] },
  ACT: { suburbs: ['CANBERRA', 'CITY'], postcodes: ['2600', '2601'] },
  NT: { suburbs: ['DARWIN', 'DARWIN CITY'], postcodes: ['0800'] },
};

/**
 * Returns true if (lat, lng) is merely a generic state-capital fallback anchor
 * attached to a non-capital suburb/postcode (e.g. Aintree 3336 sitting on Melbourne CBD).
 */
export function isStateAnchorFallbackCoord(
  lat: number,
  lng: number,
  suburb?: string | null,
  postcode?: string | null,
): boolean {
  const normSub = (suburb ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
  const normPc = (postcode ?? '').replace(/\D/g, '');
  if (!normSub && !normPc) return false;
  for (const [st, cap] of Object.entries(STATE_ANCHOR_COORDS)) {
    if (Math.abs(lat - cap.lat) <= 0.0005 && Math.abs(lng - cap.lng) <= 0.0005) {
      const alias = STATE_CAPITAL_ALIASES[st];
      const matchesCapitalSuburb = Boolean(normSub && alias?.suburbs.includes(normSub));
      const matchesCapitalPostcode = Boolean(normPc && alias?.postcodes.includes(normPc));
      if (!matchesCapitalSuburb && !matchesCapitalPostcode) {
        return true;
      }
    }
  }
  return false;
}

export type ResolvedStopCoord = {
  lat: number;
  lng: number;
  addressKey: string;
  pinned?: boolean;
};

export type StopCoordsMap = Record<string, ResolvedStopCoord>;

export const localityCoordCache = new Map<string, { lat: number; lng: number }>();

export function makeStopAddressKey(state: string, postcode: string, suburb: string): string {
  return `${state.trim().toUpperCase()}|${postcode.trim()}|${suburb.trim().toUpperCase()}`;
}

export async function resolveLocalityCached(
  state: string,
  postcode: string,
  suburb: string,
): Promise<{ lat: number; lng: number; isFallback?: boolean }> {
  const key = makeStopAddressKey(state, postcode, suburb);
  const cached = localityCoordCache.get(key);
  if (cached) return { ...cached, isFallback: false };
  try {
    const res = await resolveAuLocality({ suburb, state, postcode });
    const pt = { lat: res.lat, lng: res.lng };
    const isFallback =
      res.matchType === 'state_fallback' ||
      isStateAnchorFallbackCoord(pt.lat, pt.lng, suburb, postcode);
    if (!isFallback) {
      localityCoordCache.set(key, pt);
    }
    return { ...pt, isFallback };
  } catch {
    const base = STATE_ANCHOR_COORDS[state.trim().toUpperCase()] ?? STATE_ANCHOR_COORDS.VIC!;
    return { lat: base.lat, lng: base.lng, isFallback: true };
  }
}

export function fallbackStopCoords(state: string, coordsMap?: StopCoordsMap, stopKey?: string) {
  const hit = stopKey ? coordsMap?.[stopKey] : undefined;
  if (hit && Number.isFinite(hit.lat) && Number.isFinite(hit.lng)) {
    return { lat: hit.lat, lng: hit.lng };
  }
  const base = STATE_ANCHOR_COORDS[state.toUpperCase()] ?? STATE_ANCHOR_COORDS.VIC!;
  return { lat: base.lat, lng: base.lng };
}

export function hydrateStopCoordsFromStops(
  pickupStops: Array<{
    suburb?: string | null;
    state?: string | null;
    postcode?: string | null;
    lat?: number | null;
    lng?: number | null;
  }>,
  dropoffStops: Array<{
    suburb?: string | null;
    state?: string | null;
    postcode?: string | null;
    lat?: number | null;
    lng?: number | null;
  }>,
  defaultPickupState: string,
  defaultDropoffState: string,
): StopCoordsMap {
  const map: StopCoordsMap = {};
  const put = (
    key: string,
    stop: {
      suburb?: string | null;
      state?: string | null;
      postcode?: string | null;
      lat?: number | null;
      lng?: number | null;
    },
    fallbackState: string,
  ) => {
    const lat = typeof stop.lat === 'number' ? stop.lat : Number(stop.lat);
    const lng = typeof stop.lng === 'number' ? stop.lng : Number(stop.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return;
    const st = stop.state?.trim() || fallbackState;
    const defs = getStateStopDefaults(st);
    const isDrop = key === 'dropoff' || key.startsWith('extra-dropoff-');
    const pc = stop.postcode?.trim() || (isDrop ? defs.dropoffPostcode : defs.pickupPostcode);
    const sub = stop.suburb?.trim() || (isDrop ? defs.dropoffSuburb : defs.pickupSuburb);
    // Do not lock in corrupted state-capital fallback coordinates for non-capital suburbs;
    // leaving them out lets the editor immediately resolve accurate coordinates on mount.
    if (isStateAnchorFallbackCoord(lat, lng, sub, pc)) return;
    map[key] = {
      lat,
      lng,
      addressKey: makeStopAddressKey(st, pc, sub),
      pinned: true,
    };
  };
  if (pickupStops[0]) put('pickup', pickupStops[0], defaultPickupState);
  pickupStops.slice(1).forEach((s, idx) => put(`extra-pickup-${idx}`, s, defaultPickupState));
  if (dropoffStops[0]) put('dropoff', dropoffStops[0], defaultDropoffState);
  dropoffStops.slice(1).forEach((s, idx) => put(`extra-dropoff-${idx}`, s, defaultDropoffState));
  return map;
}

export type ExtraPickupStopForm = {
  addressLine: string;
  suburb: string;
  state: string;
  postcode: string;
  weightKg?: number;
  pickupContactName?: string;
  pickupContactEmail?: string;
  pickupContactPhone?: string;
};

export type ExtraDropoffStopForm = {
  addressLine: string;
  suburb: string;
  state: string;
  postcode: string;
  weightKg?: number;
  receiverName?: string;
  receiverEmail?: string;
};

export type JobCreateForm = {
  poReference?: string;
  pricingModel: 'PER_KM' | 'HOURLY';
  distanceKm?: number;
  /** Wall-clock `YYYY-MM-DDTHH:mm` for datetime-local; converted with pickup state TZ on submit. */
  pickupAt: string;
  dropoffWindowStart?: string;
  dropoffWindowEnd?: string;
  pickupAddressLine: string;
  pickupSuburb: string;
  pickupState: string;
  pickupPostcode: string;
  pickupWeightKg: number;
  pickupContactName?: string;
  pickupContactEmail?: string;
  pickupContactPhone?: string;
  extraPickups: ExtraPickupStopForm[];
  dropoffAddressLine: string;
  dropoffSuburb: string;
  dropoffState: string;
  dropoffPostcode: string;
  dropoffWeightKg: number;
  extraDropoffs: ExtraDropoffStopForm[];
  deadWeightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  loadDg: boolean;
  loadTypes: string[];
  loadTypeSubtypes: string[];
  minVehicleClass?: string;
  requiredTrailerBodyType?: '' | TrailerBodyType;
  requiresMezzanineFloor?: boolean;
  dgDocumentId?: string | null;
  receiverName: string;
  receiverEmail: string;
  receiverPhone: string;
  receiverAltEmail?: string;
  receiverAltPhone?: string;
  siteManeuverability: 'TIGHT_STREET' | 'STANDARD_INDUSTRIAL' | 'WIDE_YARD';
  siteFacility: 'RAISED_DOCK' | 'GROUND_LEVEL' | 'FORKLIFT_REQUIRED';
  requiresSiteInduction?: boolean;
  siteInductionUrl?: string;
  dropoffInductionUrl?: string;
  siteInductionNotes?: string;
  siteInductionMode?: SiteInductionMode;
  siteInductionDeadlineHours?: number;
  siteDisclaimerAccepted: boolean;
};

export function normalizeManeuverability(
  val?: string | null,
): 'TIGHT_STREET' | 'STANDARD_INDUSTRIAL' | 'WIDE_YARD' {
  if (!val) return 'STANDARD_INDUSTRIAL';
  if (val === 'TIGHT' || val === 'TIGHT_STREET') return 'TIGHT_STREET';
  if (val === 'WIDE' || val === 'WIDE_YARD' || val === 'EASY') return 'WIDE_YARD';
  return 'STANDARD_INDUSTRIAL';
}

export function normalizeFacility(
  val?: string | null,
): 'RAISED_DOCK' | 'GROUND_LEVEL' | 'FORKLIFT_REQUIRED' {
  if (!val) return 'GROUND_LEVEL';
  if (val === 'DOCK' || val === 'RAISED_DOCK') return 'RAISED_DOCK';
  if (val === 'FORKLIFT' || val === 'FORKLIFT_REQUIRED') return 'FORKLIFT_REQUIRED';
  return 'GROUND_LEVEL';
}

export function formatManeuverabilityLabel(val?: string | null): string {
  if (!val) return '—';
  if (val === 'TIGHT_STREET' || val === 'TIGHT') return 'Tight Street';
  if (val === 'STANDARD_INDUSTRIAL' || val === 'MODERATE') return 'Standard Industrial';
  if (val === 'WIDE_YARD' || val === 'WIDE' || val === 'EASY') return 'Wide Yard';
  return val;
}

export function formatFacilityLabel(val?: string | null): string {
  if (!val) return '—';
  if (val === 'RAISED_DOCK' || val === 'DOCK') return 'Raised Loading Dock (1.2–1.3 m)';
  if (val === 'GROUND_LEVEL' || val === 'GROUND') return 'Ground Level';
  if (val === 'FORKLIFT_REQUIRED' || val === 'FORKLIFT') return 'Forklift available on site';
  return val;
}

/** Single-stop routes beyond this distance are locked to Per-km (AU linehaul). */
export const LINEHAUL_LOCK_KM = 250;

/** Form / API default when a stop weight is missing or NaN from empty number inputs. */
export const DEFAULT_STOP_WEIGHT_KG = 800;

export function positiveWeightKg(...candidates: unknown[]): number {
  for (const candidate of candidates) {
    const n = typeof candidate === 'number' ? candidate : Number(candidate);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return DEFAULT_STOP_WEIGHT_KG;
}

export function buildStopsFromForm(
  values: Pick<
    JobCreateForm,
    | 'pricingModel'
    | 'pickupAddressLine'
    | 'pickupSuburb'
    | 'pickupState'
    | 'pickupPostcode'
    | 'pickupWeightKg'
    | 'extraPickups'
    | 'dropoffAddressLine'
    | 'dropoffSuburb'
    | 'dropoffState'
    | 'dropoffPostcode'
    | 'dropoffWeightKg'
    | 'extraDropoffs'
    | 'receiverName'
    | 'receiverEmail'
  > &
    Partial<
      Pick<
        JobCreateForm,
        | 'deadWeightKg'
        | 'siteInductionUrl'
        | 'dropoffInductionUrl'
        | 'pickupContactName'
        | 'pickupContactEmail'
        | 'pickupContactPhone'
      >
    >,
  coordsMap?: StopCoordsMap,
) {
  const pickupState = values.pickupState?.trim() || 'VIC';
  const pickupDefaults = getStateStopDefaults(pickupState);
  const pickupPostcode = values.pickupPostcode?.trim() || pickupDefaults.pickupPostcode;
  const pickupSuburb = values.pickupSuburb?.trim() || pickupDefaults.pickupSuburb;
  const pickupCoords = fallbackStopCoords(pickupState, coordsMap, 'pickup');

  const dropoffState = values.dropoffState?.trim() || pickupState;
  const dropoffDefaults = getStateStopDefaults(dropoffState);
  const dropoffPostcode = values.dropoffPostcode?.trim() || dropoffDefaults.dropoffPostcode;
  const dropoffSuburb = values.dropoffSuburb?.trim() || dropoffDefaults.dropoffSuburb;
  const dropoffCoords = fallbackStopCoords(dropoffState, coordsMap, 'dropoff');

  const rawStops: Array<{
    stopKey: string;
    stopType: 'PICKUP' | 'DROPOFF';
    addressLine: string;
    suburb: string;
    state: string;
    postcode: string;
    lat: number;
    lng: number;
    receiverName?: string;
    receiverEmail?: string;
    pickupContactName?: string;
    pickupContactEmail?: string;
    pickupContactPhone?: string;
    siteInductionUrl?: string;
  }> = [
    {
      stopKey: 'pickup',
      stopType: 'PICKUP',
      addressLine: values.pickupAddressLine?.trim() || pickupDefaults.pickupAddressLine,
      suburb: pickupSuburb,
      state: pickupState,
      postcode: pickupPostcode,
      lat: pickupCoords.lat,
      lng: pickupCoords.lng,
      ...(values.pickupContactName?.trim()
        ? { pickupContactName: values.pickupContactName.trim() }
        : {}),
      ...(values.pickupContactEmail?.trim()
        ? { pickupContactEmail: values.pickupContactEmail.trim() }
        : {}),
      ...(values.pickupContactPhone?.trim()
        ? { pickupContactPhone: values.pickupContactPhone.trim() }
        : {}),
      ...(values.dropoffInductionUrl?.trim() && values.siteInductionUrl?.trim()
        ? { siteInductionUrl: values.siteInductionUrl.trim() }
        : {}),
    },
  ];

  if (Array.isArray(values.extraPickups) && values.extraPickups.length > 0) {
    values.extraPickups.forEach((p, idx) => {
      if (!p.addressLine?.trim() && !p.suburb?.trim()) return;
      const pState = p.state?.trim() || pickupState;
      const pDefaults = getStateStopDefaults(pState);
      const pPostcode = p.postcode?.trim() || pDefaults.pickupPostcode;
      const pSuburb = p.suburb?.trim() || pDefaults.pickupSuburb;
      const stopKey = `extra-pickup-${idx}`;
      const pCoords = fallbackStopCoords(pState, coordsMap, stopKey);
      rawStops.push({
        stopKey,
        stopType: 'PICKUP',
        addressLine: p.addressLine?.trim() || `${idx + 2} Pickup St`,
        suburb: pSuburb,
        state: pState,
        postcode: pPostcode,
        lat: Number(pCoords.lat.toFixed(5)),
        lng: Number(pCoords.lng.toFixed(5)),
        ...(p.pickupContactName?.trim()
          ? { pickupContactName: p.pickupContactName.trim() }
          : {}),
        ...(p.pickupContactEmail?.trim()
          ? { pickupContactEmail: p.pickupContactEmail.trim() }
          : {}),
        ...(p.pickupContactPhone?.trim()
          ? { pickupContactPhone: p.pickupContactPhone.trim() }
          : {}),
      });
    });
  }

  rawStops.push({
    stopKey: 'dropoff',
    stopType: 'DROPOFF',
    addressLine: values.dropoffAddressLine?.trim() || dropoffDefaults.dropoffAddressLine,
    suburb: dropoffSuburb,
    state: dropoffState,
    postcode: dropoffPostcode,
    lat: dropoffCoords.lat,
    lng: dropoffCoords.lng,
    receiverName: values.receiverName?.trim() || undefined,
    receiverEmail: values.receiverEmail?.trim() || undefined,
    ...(values.dropoffInductionUrl?.trim()
      ? { siteInductionUrl: values.dropoffInductionUrl.trim() }
      : {}),
  });

  if (Array.isArray(values.extraDropoffs) && values.extraDropoffs.length > 0) {
    values.extraDropoffs.forEach((d, idx) => {
      if (!d.addressLine?.trim() && !d.suburb?.trim()) return;
      const dState = d.state?.trim() || dropoffState;
      const dDefaults = getStateStopDefaults(dState);
      const dPostcode = d.postcode?.trim() || dDefaults.dropoffPostcode;
      const dSuburb = d.suburb?.trim() || dDefaults.dropoffSuburb;
      const stopKey = `extra-dropoff-${idx}`;
      const dCoords = fallbackStopCoords(dState, coordsMap, stopKey);
      rawStops.push({
        stopKey,
        stopType: 'DROPOFF',
        addressLine: d.addressLine?.trim() || `${idx + 2} Dropoff St`,
        suburb: dSuburb,
        state: dState,
        postcode: dPostcode,
        lat: Number(dCoords.lat.toFixed(5)),
        lng: Number(dCoords.lng.toFixed(5)),
        receiverName:
          d.receiverName?.trim() || values.receiverName?.trim() || undefined,
        receiverEmail:
          d.receiverEmail?.trim() || values.receiverEmail?.trim() || undefined,
      });
    });
  }

  return rawStops.map(({ stopKey: _stopKey, ...s }, idx) => ({
    sequence: idx,
    ...s,
  }));
}

export function buildJobTitle(
  values: JobCreateForm,
  stops: ReturnType<typeof buildStopsFromForm>,
): string {
  const pickups = stops
    .filter((s) => s.stopType === 'PICKUP')
    .map((s) => s.suburb?.trim())
    .filter((s): s is string => Boolean(s));
  const origin =
    pickups.length === 0
      ? 'Pickup'
      : pickups.length === 1
        ? pickups[0]!
        : pickups.join(' / ');
  const dropoffs = stops
    .filter((s) => s.stopType === 'DROPOFF')
    .map((s) => s.suburb?.trim())
    .filter((s): s is string => Boolean(s));
  const destination =
    dropoffs.length === 0
      ? 'Dropoff'
      : dropoffs.length === 1
        ? dropoffs[0]!
        : dropoffs.join(' / ');
  return `${origin} → ${destination} · ${values.deadWeightKg.toLocaleString()} kg`;
}

export function buildJobPayload(values: JobCreateForm, coordsMap?: StopCoordsMap) {
  const loadTypes =
    Array.isArray(values.loadTypes) && values.loadTypes.length > 0
      ? values.loadTypes
      : values.loadDg
        ? ['GENERAL', 'DG']
        : ['GENERAL'];
  const loadTypeSubtypes = ensureDefaultSubtypesForParents(
    loadTypes,
    Array.isArray(values.loadTypeSubtypes) ? values.loadTypeSubtypes : [],
  );
  const requiresDg = loadTypes.includes('DG');
  const stops = buildStopsFromForm(values, coordsMap);
  const deadWeightKg = positiveWeightKg(
    values.pickupWeightKg,
    values.deadWeightKg,
    DEFAULT_STOP_WEIGHT_KG,
  );
  const pickupCount = stops.filter((s) => s.stopType === 'PICKUP').length;
  return {
    title: buildJobTitle({ ...values, deadWeightKg }, stops),
    poReference: values.poReference?.trim() || null,
    pricingModel: values.pricingModel,
    hourlyPattern:
      values.pricingModel === 'HOURLY'
        ? pickupCount > 1
          ? ('B' as const)
          : ('A' as const)
        : undefined,
    pickupAt: fromDatetimeLocalValue(values.pickupAt, values.pickupState),
    dropoffWindowStart: values.dropoffWindowStart?.trim() || null,
    dropoffWindowEnd: values.dropoffWindowEnd?.trim() || null,
    receiverName: values.receiverName.trim(),
    receiverEmail: values.receiverEmail.trim(),
    receiverPhone: values.receiverPhone.trim(),
    receiverAltEmail: values.receiverAltEmail?.trim() || null,
    receiverAltPhone: values.receiverAltPhone?.trim() || null,
    dgDocumentId: requiresDg ? (values.dgDocumentId ?? null) : null,
    minVehicleClass: values.minVehicleClass || undefined,
    requiredTrailerBodyType:
      isTrailerEquipmentClass(values.minVehicleClass) && values.requiredTrailerBodyType
        ? values.requiredTrailerBodyType
        : null,
    requiresMezzanineFloor:
      isTrailerEquipmentClass(values.minVehicleClass) && Boolean(values.requiresMezzanineFloor),
    deadWeightKg,
    lengthCm: values.lengthCm,
    widthCm: values.widthCm,
    heightCm: values.heightCm,
    ...(values.pricingModel === 'PER_KM' && Number.isFinite(values.distanceKm)
      ? { distanceKm: values.distanceKm }
      : {}),
    loadTypes,
    loadTypeSubtypes,
    siteManeuverability: values.siteManeuverability,
    siteFacility: values.siteFacility,
    requiresSiteInduction: Boolean(
      values.requiresSiteInduction ||
        values.siteInductionUrl?.trim() ||
        values.dropoffInductionUrl?.trim(),
    ),
    siteInductionUrl: values.siteInductionUrl?.trim() || null,
    siteInductionNotes: values.siteInductionNotes?.trim() || null,
    siteInductionMode: values.siteInductionMode ?? 'REQUIRED_AFTER_AWARD',
    siteInductionDeadlineHours: values.siteInductionDeadlineHours ?? 24,
    siteDisclaimerAccepted: true as const,
    stops,
  };
}

/** Load-first (AU freight): what you move shapes route, vehicle and price. */
export const DRAFT_WIZARD_STEPS = ['load', 'route', 'truck', 'confirm'] as const;
export type DraftWizardStep = (typeof DRAFT_WIZARD_STEPS)[number];

export const DRAFT_STEP_FIELDS: Record<DraftWizardStep, (keyof JobCreateForm)[]> = {
  route: [
    'pickupAt',
    'pickupAddressLine',
    'pickupSuburb',
    'pickupState',
    'pickupPostcode',
    'extraPickups',
    'dropoffAddressLine',
    'dropoffSuburb',
    'dropoffState',
    'dropoffPostcode',
    'extraDropoffs',
    'distanceKm',
    'siteManeuverability',
    'siteFacility',
    'siteInductionUrl',
    'dropoffInductionUrl',
    'siteInductionNotes',
  ],
  load: [
    'pickupWeightKg',
    'dropoffWeightKg',
    'deadWeightKg',
    'lengthCm',
    'widthCm',
    'heightCm',
    'loadDg',
    'loadTypes',
    'loadTypeSubtypes',
    'dgDocumentId',
  ],
  truck: ['pricingModel', 'minVehicleClass'],
  confirm: [
    'receiverName',
    'receiverEmail',
    'receiverPhone',
    'receiverAltEmail',
    'receiverAltPhone',
    'siteDisclaimerAccepted',
  ],
};

export const JOB_FIELD_LABELS: Partial<Record<keyof JobCreateForm, string>> = {
  pickupAt: 'Pickup time',
  pickupAddressLine: 'Pickup street address',
  pickupSuburb: 'Pickup suburb',
  pickupState: 'Pickup state',
  pickupPostcode: 'Pickup postcode',
  extraPickups: 'Additional pickup stop',
  dropoffAddressLine: 'Dropoff street address',
  dropoffSuburb: 'Dropoff suburb',
  dropoffState: 'Dropoff state',
  dropoffPostcode: 'Dropoff postcode',
  extraDropoffs: 'Additional dropoff stop',
  distanceKm: 'Route distance (km)',
  siteManeuverability: 'Site maneuverability',
  siteFacility: 'Site facility',
  siteInductionUrl: 'Pickup site induction URL',
  dropoffInductionUrl: 'Dropoff site induction URL',
  siteInductionNotes: 'Site induction notes',
  pickupWeightKg: 'Pickup weight (kg)',
  dropoffWeightKg: 'Dropoff weight (kg)',
  deadWeightKg: 'Dead weight (kg)',
  lengthCm: 'Cargo length (cm)',
  widthCm: 'Cargo width (cm)',
  heightCm: 'Cargo height (cm)',
  loadDg: 'Dangerous goods',
  loadTypes: 'Load type',
  loadTypeSubtypes: 'Load subtype',
  dgDocumentId: 'Dangerous goods document',
  pricingModel: 'Pricing model',
  minVehicleClass: 'Minimum vehicle class',
  receiverName: 'Receiver name',
  receiverEmail: 'Receiver email',
  receiverPhone: 'Receiver phone',
  receiverAltEmail: 'Alternate receiver email',
  receiverAltPhone: 'Alternate receiver phone',
  siteDisclaimerAccepted: 'Site access confirmation',
};

export function collectStepValidationErrors(
  errors: Record<string, unknown>,
  stepFields: readonly (keyof JobCreateForm)[],
): ValidationErrorItem[] {
  const items: ValidationErrorItem[] = [];
  const allowed = new Set<string>(stepFields as readonly string[]);

  const pushEntry = (field: string, label: string, message: unknown) => {
    if (typeof message !== 'string' || !message.trim()) return;
    items.push({ field, label, message: message.trim() });
  };

  for (const key of stepFields) {
    const entry = errors[key as string];
    if (!entry || typeof entry !== 'object') continue;
    const baseLabel = JOB_FIELD_LABELS[key] ?? String(key);

    if (Array.isArray(entry)) {
      entry.forEach((row, idx) => {
        if (!row || typeof row !== 'object') return;
        for (const [subKey, subErr] of Object.entries(row as Record<string, unknown>)) {
          if (subErr && typeof subErr === 'object' && 'message' in subErr) {
            pushEntry(
              `${String(key)}.${idx}.${subKey}`,
              `${baseLabel} #${idx + 2} (${subKey})`,
              (subErr as { message?: unknown }).message,
            );
          }
        }
      });
      continue;
    }

    if ('message' in entry) {
      pushEntry(String(key), baseLabel, (entry as { message?: unknown }).message);
    }
  }

  // Catch any nested extraDropoffs receiver errors on the confirm step too.
  if (allowed.has('receiverName') && Array.isArray(errors.extraDropoffs)) {
    (errors.extraDropoffs as unknown[]).forEach((row, idx) => {
      if (!row || typeof row !== 'object') return;
      for (const subKey of ['receiverName', 'receiverEmail'] as const) {
        const subErr = (row as Record<string, unknown>)[subKey];
        if (subErr && typeof subErr === 'object' && 'message' in subErr) {
          pushEntry(
            `extraDropoffs.${idx}.${subKey}`,
            `Dropoff #${idx + 2} ${subKey === 'receiverName' ? 'receiver name' : 'receiver email'}`,
            (subErr as { message?: unknown }).message,
          );
        }
      }
    });
  }

  return items;
}

export const AU_CARGO_PRESETS = [
  { id: 'au_pallet', label: 'AU Pallet (1165×1165)', lengthCm: 116.5, widthCm: 116.5, heightCm: 120, defaultUnitKg: 500 },
  { id: 'euro_pallet', label: 'Euro Pallet (1200×800)', lengthCm: 120, widthCm: 80, heightCm: 120, defaultUnitKg: 400 },
  { id: 'half_skid', label: 'Half Skid (600×600)', lengthCm: 60, widthCm: 60, heightCm: 90, defaultUnitKg: 150 },
  { id: 'carton', label: 'Carton (500×400)', lengthCm: 50, widthCm: 40, heightCm: 40, defaultUnitKg: 20 },
] as const;

const CONTAINER_CAPABLE_CLASSES = new Set(['CONTAINER', 'SEMI', 'BDOUBLE', 'ROAD_TRAIN']);
const REEFER_CAPABLE_CLASSES = new Set(['REEFER', 'SEMI', 'BDOUBLE', 'ROAD_TRAIN']);
const OVERSIZE_CAPABLE_CLASSES = new Set(['FLATBED', 'CRANE', 'SEMI', 'BDOUBLE', 'ROAD_TRAIN']);
const HEAVY_PLANT_CAPABLE_CLASSES = new Set([
  'UTE',
  'FLATBED',
  'CRANE',
  'SEMI',
  'BDOUBLE',
  'ROAD_TRAIN',
]);

/** Keep in sync with api/src/modules/jobs/job-pricing.util.ts isVehicleClassCompatibleWithLoadTypes. */
export function isVehicleClassCompatibleWithLoadTypes(
  classCode: string | null | undefined,
  loadTypes?: readonly string[] | null,
): boolean {
  if (!classCode) return false;
  if (!loadTypes || loadTypes.length === 0) return true;
  const code = classCode.trim().toUpperCase();
  const types = new Set(loadTypes.map((t) => t.trim().toUpperCase()));

  if (types.has('CONTAINERS') && !CONTAINER_CAPABLE_CLASSES.has(code)) {
    return false;
  }
  if (types.has('REEFER') && !REEFER_CAPABLE_CLASSES.has(code)) {
    return false;
  }
  if (types.has('OVERSIZE') && !OVERSIZE_CAPABLE_CLASSES.has(code)) {
    return false;
  }
  if (
    (types.has('HEAVY_MACHINERY') || types.has('VEHICLES_PLANT')) &&
    !HEAVY_PLANT_CAPABLE_CLASSES.has(code)
  ) {
    return false;
  }
  return true;
}

/**
 * Compute aggregate deck footprint (cm) for N identical pallets.
 * 1–4 pallets sit single-file (fits narrow vans/light rigids); 5+ pallets sit 2-wide when 2×width ≤ 250 cm.
 */
export function computePalletFootprint(
  qty: number,
  unitLengthCm: number,
  unitWidthCm: number,
  unitHeightCm: number,
): { lengthCm: number; widthCm: number; heightCm: number } {
  const count = Math.max(1, Math.floor(Number.isFinite(qty) ? qty : 1));
  const twoWide = count >= 5 && unitWidthCm * 2 <= 250;
  const perRow = twoWide ? 2 : 1;
  const rows = Math.ceil(count / perRow);
  return {
    lengthCm: Math.round(rows * unitLengthCm * 10) / 10,
    widthCm: Math.round(perRow * unitWidthCm * 10) / 10,
    heightCm: Math.round(unitHeightCm * 10) / 10,
  };
}

const TAILLIFT_RIGID_CLASSES = new Set([
  'RIGID_1_2T',
  'RIGID_3T',
  'RIGID_3_4T',
  'RIGID_4_6T',
  'RIGID_8_10T',
  'RIGID_12_14',
  'REEFER',
]);

/** Keep in sync with api/src/modules/rate-floor/rate-floor.body.ts inferJobBodyCode. */
export function inferJobBodyCode(input: {
  vehicleClassCode?: string | null;
  loadTypeSubtypes?: readonly string[] | null;
  siteFacility?: string | null;
  deadWeightKg?: number | null;
  requiredTrailerBodyType?: string | null;
}): 'TANKER' | 'TIPPER' | 'TAILLIFT' | undefined {
  const subtypes = new Set((input.loadTypeSubtypes ?? []).map((s) => s.trim().toUpperCase()));
  if (subtypes.has('LIQUID:TANKER')) return 'TANKER';
  if (input.requiredTrailerBodyType?.trim().toUpperCase() === 'TIPPER') return 'TIPPER';
  const klass = input.vehicleClassCode?.trim().toUpperCase() ?? '';
  const facility = input.siteFacility?.trim().toUpperCase() ?? '';
  const isGroundLevel = facility === 'GROUND_LEVEL' || facility === 'GROUND';
  const isHeavyOrPalletised =
    subtypes.has('GENERAL:PALLETISED') || (input.deadWeightKg ?? 0) > 50;
  if (isGroundLevel && TAILLIFT_RIGID_CLASSES.has(klass) && isHeavyOrPalletised) {
    return 'TAILLIFT';
  }
  return undefined;
}

const HEAVY_ACCESS_CLASSES = new Set(['SEMI', 'BDOUBLE', 'ROAD_TRAIN']);
const LOW_DOCK_CLASSES = new Set(['MOTORBIKE', 'CAR', 'UTE', 'VAN_SWB', 'VAN_MWB', 'VAN']);

/**
 * AU site-access & dock-height guardrail warnings (non-blocking).
 * Alerts sender when vehicle class conflicts with tight street access or 1.2–1.3m raised docks.
 */
export function getSiteAccessVehicleWarnings(input: {
  vehicleClassCode?: string | null;
  siteManeuverability?: string | null;
  siteFacility?: string | null;
}): string[] {
  const klass = input.vehicleClassCode?.trim().toUpperCase() ?? '';
  if (!klass) return [];
  const warnings: string[] = [];
  const man = input.siteManeuverability?.trim().toUpperCase() ?? '';
  const fac = input.siteFacility?.trim().toUpperCase() ?? '';
  if ((man === 'TIGHT_STREET' || man === 'TIGHT') && HEAVY_ACCESS_CLASSES.has(klass)) {
    warnings.push(
      'Heavy combinations (Semi / B-Double / Road Train) require wide industrial or approved heavy-vehicle access. Confirm truck entry or arrange a shuttle — futile trip fees may apply if the truck cannot enter.',
    );
  }
  if ((fac === 'RAISED_DOCK' || fac === 'DOCK') && LOW_DOCK_CLASSES.has(klass)) {
    warnings.push(
      'Utes and vans sit well below standard 1.2–1.3 m Australian raised loading docks. Confirm ramp/hand-unload access or select a Rigid truck for level dock loading.',
    );
  }
  return warnings;
}
